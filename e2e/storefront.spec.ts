import { APIRequestContext, Page, expect, test } from '@playwright/test';

const MOCK = 'http://localhost:5179';
const BG = 'http://localhost:4101';

interface Logged {
  method: string;
  path: string;
  key: string | null;
  secret: string | null;
  clientIp: string | null;
  origin: string | null;
}

async function mock(request: APIRequestContext, path: string, data?: object): Promise<void> {
  await request.post(MOCK + path, { data: data ?? {} });
}

async function log(request: APIRequestContext): Promise<Logged[]> {
  return (await request.get(`${MOCK}/__test/log`)).json();
}

async function addToCart(page: Page, slug: string, quantity = 1): Promise<void> {
  await page.goto(`/p/${slug}`);
  await page.waitForLoadState('networkidle');
  for (let i = 1; i < quantity; i++) await page.getByRole('button', { name: 'More' }).click();
  await page.getByTestId('add-to-cart').click();
  await expect(page.getByText('Added to your cart')).toBeVisible();
}

test.beforeEach(async ({ request }) => {
  await mock(request, '/__test/reset');
});

test.describe('server rendering', () => {
  test('a product page has its name, price, canonical URL and JSON-LD before any script runs', async ({ request }) => {
    const response = await request.get('/p/raw-honey');
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain('<title>Raw Honey 500g | Bee shop</title>');
    expect(html).toContain('<link rel="canonical" href="http://localhost:4100/p/raw-honey">');
    expect(html).toContain('€12.00'); // 10 before VAT + 20%
    expect(html).toMatch(/<script type="application\/ld\+json"[^>]*>.*"@type":"Product".*"price":"12.00"/);
    expect(html).toContain('"@type":"BreadcrumbList"');
    // The description's <script> is shown as text, never run.
    expect(html).not.toContain('<script>alert(1)</script>');
  });

  test('the server secret never reaches the browser, in the pages or the scripts', async ({ request }) => {
    for (const path of ['/', '/p/raw-honey', '/cart', '/checkout']) {
      const html = await (await request.get(path)).text();
      expect(html, path).not.toContain('l21_ss_');
      for (const src of html.match(/src="[^"]+\.js"/g) ?? []) {
        const js = await (await request.get(src.slice(5, -1))).text();
        expect(js, src).not.toContain('l21_ss_test');
      }
    }
  });

  test("server-side API calls carry the secret and the shopper's IP; browser calls never do", async ({ page, request }) => {
    await page.goto('/cart');
    await page.waitForLoadState('networkidle');
    await page.goto('/p/raw-honey');
    await page.waitForLoadState('networkidle');
    const calls = await log(request);
    const fromServer = calls.filter(c => !c.origin);
    const fromBrowser = calls.filter(c => c.origin);
    expect(fromServer.length).toBeGreaterThan(0);
    expect(fromServer.every(c => c.secret === 'l21_ss_test')).toBe(true);
    expect(fromServer.some(c => c.clientIp)).toBe(true);
    expect(fromBrowser.length).toBeGreaterThan(0); // the client-rendered cart loads the store itself
    expect(fromBrowser.every(c => c.secret === null && c.clientIp === null && c.key === 'l21_pk_live_test')).toBe(true);
  });

  test("hydration repeats none of the server's API calls", async ({ page, request }) => {
    await page.goto('/p/raw-honey');
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('add-to-cart')).toBeEnabled();
    const browserGets = (await log(request)).filter(c => c.origin && c.method === 'GET');
    expect(browserGets).toEqual([]);
  });

  test('an unknown product is a 404 page with a 404 status', async ({ page }) => {
    const response = await page.goto('/p/no-such-thing');
    expect(response?.status()).toBe(404);
    await expect(page.getByTestId('not-found')).toBeVisible();
    expect((await page.request.get('/nowhere/at/all')).status()).toBe(404);
  });

  test('an address with a broken % or extra slashes is the store page or its 404, never "not available"', async ({ page, request }) => {
    const response = await page.goto('/c/100%');
    expect(response?.status()).toBe(404);
    await expect(page.getByTestId('not-found')).toBeVisible();
    for (const path of ['/%E0%A4%A', '/p/%D0%BC%D0']) expect((await request.get(`http://localhost:4100${path}`)).status()).toBe(404);
    const slashes = await request.get('http://localhost:4100//', { maxRedirects: 0 });
    expect(slashes.status()).toBe(302);
    expect(slashes.headers()['location']).toBe('/');
    const other = await request.get('http://localhost:4100//evil.example/%', { maxRedirects: 0 });
    expect(other.headers()['location']).toBe('/evil.example/%25');
    await page.goto('/search?q=honey%');
    await expect(page.locator('input[name="q"]').last()).toHaveValue('honey%');
  });

  test('a collection page past the last one, however far, is a 404', async ({ request }) => {
    expect((await request.get('/c/honey')).status()).toBe(200);
    for (const n of ['2', '999', '99999999999']) expect((await request.get(`/c/honey?page=${n}`)).status()).toBe(404);
  });

  test("products that can't load: the home page says so with a 503, never that nothing is for sale", async ({ request }) => {
    await mock(request, '/__test/config', { failProducts: true });
    for (const port of [4100, 4103, 4106]) {
      const response = await request.get(`http://localhost:${port}/`);
      expect(response.status()).toBe(503);
      const html = await response.text();
      expect(html).toContain('data-testid="load-failed"');
      expect(html).not.toContain('Nothing is for sale');
    }
  });

  test('one optional home section that fails is left out, not the whole page', async ({ request }) => {
    await mock(request, '/__test/config', { failProducts: 'available' });
    const response = await request.get('http://localhost:4106/');
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).not.toContain('data-testid="load-failed"');
    expect(html).not.toContain('data-testid="available-grid"');
    expect(html).toMatch(/href="\/p\//); // the newest products
  });

  test('structured data: plain text, and no offer without a price', async ({ request }) => {
    const product = async (slug: string) => {
      const html = await (await request.get(`/p/${slug}`)).text();
      const json = /<script[^>]*data-l21-ld[^>]*>(.*?)<\/script>/s.exec(html)![1];
      return (JSON.parse(json) as Record<string, unknown>[]).find(x => x['@type'] === 'Product')!;
    };
    const honey = await product('raw-honey');
    expect(honey['offers']).toBeTruthy();
    expect(String(honey['description'] ?? '')).not.toMatch(/\*\*|\]\(/);
    await mock(request, '/__test/config', { price: { 100: 0 } });
    expect((await product('raw-honey'))['offers']).toBeUndefined();
  });

  test('a collection and a store page each have their own description', async ({ request }) => {
    const description = async (path: string) =>
      /<meta name="description" content="([^"]*)"/.exec(await (await request.get(path)).text())?.[1];
    expect(await description('/')).toBe('Honey, candles and hive inspections.');
    expect(await description('/c/honey')).toMatch(/^Honey from Bee shop: .*Raw Honey 500g.*\. Honey, candles and hive inspections\.$/);
    expect(await description('/pages/about')).toBe('Bees since 1990.');
    expect(await description(`${BG}/c/honey`)).toMatch(/^\S+ от /);
  });

  test('one product is "1 product", one item "Cart, 1 item"', async ({ page }) => {
    await page.goto('/c/candles');
    await expect(page.getByTestId('count')).toHaveText('1 product');
    await addToCart(page, 'raw-honey');
    await expect(page.getByTestId('cart-link')).toHaveAttribute('aria-label', 'Cart, 1 item');
  });

  test('a Bulgarian store names its breadcrumb in Bulgarian', async ({ page }) => {
    await page.goto(`${BG}/p/raw-honey`);
    await expect(page.getByRole('navigation', { name: 'Път до страницата' })).toBeVisible();
  });

  test("the unavailable page speaks the visitor's language", async ({ request }) => {
    const text = async (language: string) =>
      (await request.get('http://localhost:4102/', { headers: { 'Accept-Language': language } })).text();
    expect(await text('bg-BG,bg;q=0.9,en;q=0.8')).toContain('Магазинът не е достъпен');
    expect(await text('en-GB,en;q=0.9,bg;q=0.5')).toContain('lang="en"');
    expect(await text('de')).toContain('lang="en"');
  });

  test('a disabled store answers 503 with a neutral page', async ({ request }) => {
    await mock(request, '/__test/config', { storeDisabled: true });
    const response = await request.get('/');
    expect(response.status()).toBe(503);
    expect(await response.text()).toContain("isn't taking orders");
  });

  test("robots.txt and sitemap.xml are the store's", async ({ request }) => {
    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).toContain('Disallow: /checkout');
    expect(robots).toContain('Sitemap: http://localhost:4100/sitemap.xml');
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).toContain('<loc>http://localhost:4100/p/raw-honey</loc>');
    expect(sitemap).toContain('<loc>http://localhost:4100/c/honey</loc>');
    expect(sitemap).toContain('<loc>http://localhost:4100/pages/terms</loc>');
  });

  test('cart, checkout and search are never indexed', async ({ request }) => {
    const search = await (await request.get('/search?q=honey')).text();
    expect(search).toContain('<meta name="robots" content="noindex">');
  });

  test('a page is served from the 30-second cache the second time', async ({ request }) => {
    await request.get(`${BG}/c/honey`);
    const second = await request.get(`${BG}/c/honey`);
    expect(second.headers()['x-cache']).toBe('HIT');
    expect((await request.get(`${BG}/search?q=x`)).headers()['x-cache']).toBeUndefined();
  });

  test('a made-up query is rendered but never cached; one a page reads is', async ({ request }) => {
    await request.get(`${BG}/c/honey?junk=1`);
    const junk = await request.get(`${BG}/c/honey?junk=1`);
    expect(junk.ok()).toBe(true);
    expect(junk.headers()['x-cache']).toBeUndefined();
    await request.get(`${BG}/c/honey?sort=name`);
    expect((await request.get(`${BG}/c/honey?sort=name`)).headers()['x-cache']).toBe('HIT');
  });

  test("a tracked link gets the cached page, and its tags never get into everyone else's", async ({ request }) => {
    await mock(request, '/__test/config', { extraProducts: 60 });
    const first = await request.get(`${BG}/c/honey?utm_source=letter-one&sort=price_desc&pageSize=24&fbclid=abc123`);
    expect(first.ok()).toBe(true);
    const html = await first.text();
    expect(html).toContain('page=2');
    expect(html).not.toContain('letter-one');
    expect(html).not.toContain('abc123');
    const second = await request.get(`${BG}/c/honey?pageSize=24&sort=price_desc&utm_source=letter-two`);
    expect(second.headers()['x-cache']).toBe('HIT');
  });

  test('many visitors asking for the same page at once get one render', async ({ request }) => {
    await request.get(`${BG}/c/honey`); // the store itself is known by now
    await mock(request, '/__test/reset');
    const url = `${BG}/c/honey?sort=price_asc&available=1`;
    const answers = await Promise.all(Array.from({ length: 30 }, () => request.get(url)));
    expect(answers.map(a => a.status())).toEqual(Array(30).fill(200));
    const lists = (await log(request)).filter(call => /\/products\?/.test(call.path));
    expect(lists.length).toBe(1);
  });

  test('a HEAD request gets the cached page, without its body', async ({ request }) => {
    await request.head(`${BG}/c/honey?sort=price_desc`);
    const page = await request.get(`${BG}/c/honey?sort=price_desc`);
    expect(page.headers()['x-cache']).toBe('HIT');
    const head = await request.head(`${BG}/c/honey?sort=price_desc`);
    expect(head.status()).toBe(200);
    expect(head.headers()['x-cache']).toBe('HIT');
    expect(head.headers()['content-type']).toContain('text/html');
    expect((await head.body()).length).toBe(0);
  });

  test("a scanner's address is a plain 404 that asks loom21 nothing", async ({ request }) => {
    await mock(request, '/__test/reset');
    const answer = await request.get(`${BG}/wp-login.php`, { headers: { 'Accept-Language': 'bg' } });
    expect(answer.status()).toBe(404);
    expect(await answer.text()).toContain('<a href="/">Към магазина</a>');
    expect(await log(request)).toEqual([]);
    expect((await request.get(`${BG}/p/no-such-honey`)).status()).toBe(404);
  });
});

test.describe('catalog', () => {
  test('a category sorts and pages; a store page renders its Markdown safely', async ({ page }) => {
    await page.goto('/c/honey');
    await expect(page.getByRole('heading', { level: 1, name: 'Honey' })).toBeVisible();
    await page.getByTestId('sort').selectOption('price_desc');
    await expect(page).toHaveURL(/sort=price_desc/);
    await expect(page.locator('.card__name').first()).toHaveText('Chestnut Honey (sold out)');

    await page.goto('/pages/terms');
    await expect(page.getByTestId('page-body').locator('strong')).toHaveText('14 days');
    await expect(page.getByTestId('page-body').locator('a')).not.toHaveAttribute('href', /^javascript:/);
  });

  test('a Bitcoin-only store shows sats; hidden Bitcoin prices show fiat only', async ({ page, request }) => {
    await mock(request, '/__test/config', { bitcoinOnly: true });
    await page.goto('/p/raw-honey');
    await expect(page.locator('.buy__price .price')).toHaveText(/sats$/);
    await mock(request, '/__test/config', { bitcoinOnly: false, hidePrices: true });
    await page.goto('/p/raw-honey');
    await expect(page.locator('.buy__price .price')).toHaveText('€12.00');
  });

  test('when the store takes no orders, Add to cart is disabled with a neutral message', async ({ page, request }) => {
    await mock(request, '/__test/config', { checkoutAvailable: false });
    await page.goto('/p/raw-honey');
    await expect(page.getByTestId('checkout-unavailable')).toHaveText('Ordering is temporarily unavailable.');
    await expect(page.getByTestId('add-to-cart')).toBeDisabled();
  });

  test('adding to the cart is confirmed by the button and a box with what was added, the cart and the collection', async ({ page }) => {
    await page.goto('/p/raw-honey');
    await page.waitForLoadState('networkidle');
    const button = page.getByTestId('add-to-cart');
    const box = page.getByTestId('added-box');
    const what = page.getByTestId('added-what');
    await expect(box).toHaveCount(0);
    const width = (await button.boundingBox())!.width;
    await page.getByRole('button', { name: 'More' }).click();
    await button.click();
    await expect(button).toHaveText('✓ Added');
    expect((await button.boundingBox())!.width).toBeCloseTo(width, 0);
    await expect(box).toHaveAttribute('role', 'status');
    await expect(what).toHaveText('2 × Raw Honey 500g');
    await expect(button).toHaveText('Add to cart');
    await expect(box).toBeVisible(); // the box stays

    // Again: a new box (so it is announced and seen anew), for what this press added.
    const first = await box.elementHandle();
    await button.click();
    await expect(what).toHaveText('1 × Raw Honey 500g');
    expect(await first!.evaluate(element => element.isConnected)).toBe(false);
    await expect(page.getByTestId('cart-count')).toHaveText('3');

    await expect(page.getByTestId('added-cart')).toHaveAttribute('href', '/cart');
    await page.getByTestId('added-continue').click();
    await expect(page).toHaveURL(/\/c\/honey$/);
  });

  test('pressed again while it says "Added", the button keeps its width', async ({ page }) => {
    await page.goto('/p/raw-honey');
    await page.waitForLoadState('networkidle');
    const button = page.getByTestId('add-to-cart');
    const width = await button.evaluate(element => (element as HTMLElement).offsetWidth);
    // Both presses in the page, so that a slow machine can't let the 2 seconds pass between them.
    const again = await button.evaluate(async element => {
      const el = element as HTMLElement;
      const drawn = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      el.click();
      await drawn();
      const label = el.textContent!.trim();
      el.click();
      await drawn();
      return { label, width: el.offsetWidth };
    });
    expect(again).toEqual({ label: '✓ Added', width });
    await expect(page.getByTestId('cart-count')).toHaveText('2');
    // Once it is over, nothing is left of it.
    await expect(button).toHaveText('Add to cart');
    await expect(button).not.toHaveAttribute('style', /min-width/);
  });

  test('a full cart says so in the box, and nothing was added', async ({ page }) => {
    await page.goto('/p/raw-honey');
    await page.waitForLoadState('networkidle');
    await page.getByTestId('add-to-cart').click();
    await expect(page.getByTestId('cart-count')).toHaveText('1');
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find(k => k.includes('cart'))!;
      const saved = JSON.stringify(Array.from({ length: 50 }, (_, i) => ({ productId: 5000 + i, quantity: 1 })));
      localStorage.setItem(key, saved);
    });
    await page.reload();
    await page.waitForLoadState('networkidle');
    await page.getByTestId('add-to-cart').click();
    await expect(page.getByTestId('added-box')).toContainText('Your cart is full');
    await expect(page.getByTestId('added-continue')).toHaveCount(0);
    await expect(page.getByTestId('add-to-cart')).toHaveText('Add to cart');
    await expect(page.getByTestId('cart-count')).toHaveText('50');
  });

  test('once the cart has all there is, Add to cart is off and says why, also on a later visit', async ({ page }) => {
    await page.goto('/p/beeswax-candle');
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('max-in-cart')).toHaveCount(0);
    // One in stock.
    await page.getByTestId('add-to-cart').click();
    await expect(page.getByText('Added to your cart')).toBeVisible();
    await expect(page.getByTestId('add-to-cart')).toBeDisabled();
    const reason = page.getByTestId('max-in-cart');
    await expect(reason).toContainText('You have the most you can order of this in your cart.');
    await expect(reason.getByRole('link')).toHaveCount(0); // the box it is in has its own

    await page.reload();
    await expect(page.getByText('Added to your cart')).toHaveCount(0);
    await reason.getByRole('link', { name: 'View cart' }).click();
    await expect(page).toHaveURL(/\/cart$/);
    await page.evaluate(() => localStorage.clear());
    await page.goto('/p/beeswax-candle');
    await expect(page.getByTestId('add-to-cart')).toBeEnabled();
    await expect(reason).toHaveCount(0);
  });

  test('a Bulgarian store is in Bulgarian', async ({ page }) => {
    await page.goto(`${BG}/p/raw-honey`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'bg');
    await expect(page.getByTestId('add-to-cart')).toHaveText('Добави в количката');
    await expect(page.locator('.crumbs').getByRole('link', { name: 'Начало' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Bee shop' })).toBeVisible(); // the logo link is named after the store
  });
});

test.describe('cart and checkout', () => {
  test('the cart survives a reload and is priced by the server', async ({ page }) => {
    await addToCart(page, 'raw-honey', 3);
    await page.goto('/cart');
    await expect(page.getByTestId('cart-lines')).toContainText('Raw Honey 500g');
    // 3 jars at the 3-jar tier (8.00) + 20% VAT
    await expect(page.getByTestId('cart-total')).toContainText('€28.80');
    await page.reload();
    await expect(page.getByTestId('cart-total')).toContainText('€28.80');
    await expect(page.getByTestId('cart-count')).toHaveText('3');
  });

  test('a name in the cart opens its product, and the cart stays', async ({ page }) => {
    await addToCart(page, 'raw-honey', 3);
    await page.goto('/cart');
    await page.getByTestId('cart-lines').getByRole('link', { name: 'Raw Honey 500g' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Raw Honey 500g' })).toBeVisible();
    await expect(page.getByTestId('cart-count')).toHaveText('3');
  });

  test('cart → checkout → Lightning → paid: the order number shows and the cart is empty', async ({ page, request }) => {
    await addToCart(page, 'raw-honey');
    await page.goto('/checkout');
    await page.getByTestId('email').fill('maria@example.com');
    await page.getByTestId('shipping-1').check();
    await page.getByTestId('method-lightning').check();
    await page.getByTestId('pay').click();

    await expect(page).toHaveURL(/\/checkout\/pay$/);
    await expect(page.getByTestId('lightning').locator('svg')).toBeVisible();
    await expect(page.getByTestId('open-wallet')).toHaveAttribute('href', /^lightning:lnbc/);

    await mock(request, '/__test/pay');
    await expect(page).toHaveURL(/\/checkout\/complete$/, { timeout: 10_000 });
    await expect(page.getByTestId('order-number')).toContainText('0000000042');
    await expect(page.getByText('m***@example.com')).toBeVisible();
    await page.goto('/cart');
    await expect(page.getByTestId('cart-empty')).toBeVisible();

    const created = (await log(request)).filter(c => c.method === 'POST' && c.path === '/checkouts');
    expect(created.length).toBe(1);
  });

  test('"check the highlighted fields" goes once they are fine, or no longer asked for', async ({ page }) => {
    await addToCart(page, 'raw-honey');
    await page.goto('/checkout');
    await page.getByTestId('shipping-2').check();
    await expect(page.getByTestId('address')).toBeVisible();
    await page.getByTestId('pay').click();
    const error = page.getByTestId('checkout-error');
    await expect(error).toContainText('check the highlighted fields');
    await page.getByTestId('email').fill('maria@example.com');
    await page.getByTestId('name').fill('Maria Petrova');
    await page.locator('[formcontrolname=line1]').fill('1 Rose St');
    await page.locator('[formcontrolname=city]').fill('Sofia');
    await expect(error).toBeVisible();
    await page.locator('[formcontrolname=country]').selectOption('BG');
    await expect(error).toHaveCount(0);

    // The city is missing again, then the buyer picks a delivery without an address.
    await page.locator('[formcontrolname=city]').fill('');
    await page.getByTestId('pay').click();
    await expect(error).toBeVisible();
    await page.getByTestId('shipping-1').check();
    await expect(error).toHaveCount(0);
  });

  test('a delivery that needs an address asks for one', async ({ page }) => {
    await addToCart(page, 'raw-honey');
    await page.goto('/checkout');
    await page.getByTestId('email').fill('maria@example.com');
    // The courier's price as the buyer pays it: 5.00 + 20% VAT.
    await expect(page.getByTestId('shipping-price-2')).toHaveText('€6.00 incl. 20% VAT');
    await page.getByTestId('shipping-2').check();
    await expect(page.getByTestId('address')).toBeVisible();
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('checkout-error')).toContainText('check the highlighted fields');
    await expect(page).toHaveURL(/\/checkout$/);
  });

  test('on a phone, Pay goes to the first field that is missing, each time', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await addToCart(page, 'raw-honey');
    await page.goto('/checkout');
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('email')).toBeFocused();
    await expect(page.getByTestId('email')).toBeInViewport({ ratio: 1 });

    await page.getByTestId('email').fill('maria@example.com');
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('shipping-1')).toBeFocused();
    await expect(page.getByTestId('shipping-1')).toBeInViewport({ ratio: 1 });

    await page.getByTestId('shipping-2').check();
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('name')).toBeFocused();
    await page.getByTestId('name').fill('Maria Petrova');
    await page.getByTestId('pay').click();
    const street = page.locator('[formcontrolname=line1]');
    await expect(street).toBeFocused();
    await expect(street).toBeInViewport({ ratio: 1 });
    // The same field again: the buyer went back down without filling it in.
    await page.getByTestId('pay').click();
    await expect(street).toBeFocused();
  });

  test('not enough stock at checkout: the quantity is corrected with a message', async ({ page, request }) => {
    await addToCart(page, 'raw-honey', 3);
    await page.goto('/checkout');
    await page.getByTestId('email').fill('maria@example.com');
    const priced = page.waitForResponse(/\/quotes$/);
    await page.getByTestId('shipping-1').check();
    await priced;
    // Priced with the old stock: only the order finds out.
    await expect(page.getByTestId('pay')).toBeEnabled();
    await mock(request, '/__test/config', { stock: { 100: 2 } });
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('checkout-error')).toHaveText("Only 2 of Raw Honey 500g left. We've updated your quantity.");
    await page.goto('/cart');
    await expect(page.getByTestId('cart-count')).toHaveText('2');
  });

  test('stock that dropped while in the cart: the quantity and the total come down with it', async ({ page, request }) => {
    await addToCart(page, 'raw-honey', 3);
    await addToCart(page, 'beeswax-candle');
    await mock(request, '/__test/config', { stock: { 100: 2, 101: 0 } });
    await page.goto('/cart');
    await expect(page.getByText('You can order at most 2 of Raw Honey 500g')).toBeVisible();
    await expect(page.getByText(/is sold out, so it was taken out of your cart/)).toBeVisible();
    await expect(page.locator('.stepper input')).toHaveCount(1);
    await expect(page.locator('.stepper input')).toHaveValue('2');
    // 2 jars at 10.00 + 20% VAT.
    await expect(page.getByTestId('cart-total')).toContainText('€24.00');
    await expect(page.getByTestId('cart-count')).toHaveText('2');
  });

  test('quick clicks on + all count, and the quantity field shows only what was taken', async ({ page }) => {
    await addToCart(page, 'raw-honey');
    await page.goto('/cart');
    const field = page.locator('.stepper input');
    await expect(field).toHaveValue('1');
    // Every quote takes half a second: the clicks come before the first answer.
    await page.route('**/storefront/v1/quotes', async route => {
      await new Promise(resolve => setTimeout(resolve, 500));
      await route.continue().catch(() => undefined); // replaced by a newer quote meanwhile
    });
    const more = page.getByRole('button', { name: 'More' });
    for (let i = 0; i < 3; i++) await more.click();
    await expect(field).toHaveValue('4');
    await expect(page.getByTestId('cart-total')).toContainText('€38.40'); // 4 at the 3-jar tier, 8.00 + VAT

    await field.fill('');
    await field.blur();
    await expect(field).toHaveValue('4');
    const max = await field.getAttribute('max');
    for (let i = 0; i < 2; i++) {
      await field.fill('99');
      await field.blur();
      await expect(field).toHaveValue(max!);
    }
  });

  test('prices that could not load can be asked for again', async ({ page }) => {
    await addToCart(page, 'raw-honey');
    await page.route('**/storefront/v1/quotes', route => route.abort());
    await page.goto('/cart');
    await expect(page.getByRole('alert')).toContainText('Connection problem');
    await expect(page.getByText('Updating prices')).toHaveCount(0);
    await page.unroute('**/storefront/v1/quotes');
    await page.getByTestId('cart-retry').click();
    await expect(page.getByTestId('cart-total')).toContainText('€12.00');
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('an item taken off sale during checkout leaves the order with a message, and the next try goes through', async ({
    page,
    request,
  }) => {
    await addToCart(page, 'raw-honey');
    await addToCart(page, 'beeswax-candle');
    await page.goto('/checkout');
    await page.getByTestId('email').fill('maria@example.com');
    const priced = page.waitForResponse(/\/quotes$/);
    await page.getByTestId('shipping-1').check();
    await priced;
    await page.getByTestId('method-lightning').check();
    await expect(page.getByTestId('pay')).toBeEnabled();
    await mock(request, '/__test/config', { unpublished: [101] });
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('checkout-error')).toHaveText('An item in your cart is no longer available, so it was left out.');
    await expect(page.getByTestId('checkout-total')).toContainText('€12.00');
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('lightning')).toBeVisible();
  });

  test('the checkout lines up: totals under the items, and the note as far from both its neighbours', async ({ page }) => {
    // The default theme and the gallery, which has its own form spacing.
    for (const [store, product] of [
      ['', 'raw-honey'],
      ['http://localhost:4104', 'pulsatilla-vulgaris'],
    ]) {
      await page.goto(`${store}/p/${product}`);
      await page.waitForLoadState('networkidle');
      await page.getByTestId('add-to-cart').click();
      await expect(page.getByTestId('cart-count')).toHaveText('1');
      await page.goto(`${store}/checkout`);
      const totals = (await page.locator('.totals').boundingBox())!;
      const items = (await page.locator('.summary-lines').boundingBox())!;
      expect(totals.x).toBeCloseTo(items.x, 0);
      expect(totals.width).toBeCloseTo(items.width, 0);
      const delivery = (await page.getByTestId('shipping').boundingBox())!;
      const note = (await page.locator('.checkout__form > .field').boundingBox())!;
      const methods = (await page.getByTestId('methods').boundingBox())!;
      const above = note.y - (delivery.y + delivery.height);
      expect(above).toBeGreaterThanOrEqual(16);
      expect(methods.y - (note.y + note.height)).toBeCloseTo(above, 0);
    }
  });

  test('a product without a price cannot be put in the cart', async ({ page, request }) => {
    await mock(request, '/__test/config', { price: { 100: 0 } });
    await page.goto('/p/raw-honey');
    await expect(page.getByTestId('not-for-sale')).toBeVisible();
    await expect(page.getByTestId('add-to-cart')).toBeDisabled();
  });

  test('on a phone the totals keep each label on one line', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    for (const [store, product, subtotal] of [
      ['', 'raw-honey', 'Subtotal (before VAT)'],
      [BG, 'raw-honey', 'Междинна сума (без ДДС)'],
      ['http://localhost:4103', 'pulsatilla-vulgaris', 'Subtotal (before VAT)'],
    ]) {
      await page.goto(`${store}/p/${product}`);
      await page.waitForLoadState('networkidle');
      await page.getByTestId('add-to-cart').click();
      await expect(page.getByTestId('cart-count')).toHaveText('1');
      for (const path of ['/cart', '/checkout']) {
        await page.goto(`${store}${path}`);
        const labels = page.locator('.totals dt');
        await expect(labels.first()).toHaveText(subtotal);
        const lines = await labels.evaluateAll(all =>
          all.map(label => {
            const range = document.createRange();
            range.selectNodeContents(label);
            return new Set([...range.getClientRects()].map(r => Math.round(r.top))).size;
          }),
        );
        expect(lines, `${store}${path}`).toEqual(lines.map(() => 1));
      }
    }
  });

  test('a Bitcoin payment waiting for confirmation: nothing offers to pay again, also after a reload', async ({ page }) => {
    await toPayment(page);
    await page.getByTestId('other-way').click();
    await page.route('**/storefront/v1/checkouts/*/payments', route =>
      route.fulfill({
        status: 409,
        contentType: 'application/problem+json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: { status: 409, code: 'payment_processing' },
      }),
    );
    await page.getByTestId('pay-onchain').click();
    await expect(page.getByTestId('pay-processing')).toContainText("Don't pay again");
    await expect(page.getByTestId('pay-lightning')).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('pay-processing')).toBeVisible();
  });

  test('a Bitcoin payment that never confirms: pay again once the API allows it, no second order until then', async ({ page, request }) => {
    await toPayment(page);
    await page.getByTestId('other-way').click();
    await page.route('**/storefront/v1/checkouts/*/payments', route =>
      route.fulfill({
        status: 409,
        contentType: 'application/problem+json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: { status: 409, code: 'payment_processing' },
      }),
    );
    await page.getByTestId('pay-onchain').click();
    // The buyer says it didn't go through: the API still refuses, so the notice is back.
    await page.getByTestId('pay-again').click();
    await page.getByTestId('pay-lightning').click();
    await expect(page.getByTestId('pay-processing')).toBeVisible();

    // The cart still has the items: checking out again leads back here.
    await page.goto('/checkout');
    await page.getByTestId('email').fill('maria@example.com');
    await page.getByTestId('shipping-1').check();
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('pay-processing')).toBeVisible();
    expect(await posts(request, /^\/checkouts$/)).toBe(1);
    expect(await posts(request, /\/cancel$/)).toBe(0);

    // The provider gave the payment up: a new one opens, also after a reload.
    await page.unroute('**/storefront/v1/checkouts/*/payments');
    await page.getByTestId('pay-again').click();
    await page.getByTestId('pay-lightning').click();
    await expect(page.getByTestId('lightning')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('lightning')).toBeVisible();
  });

  test('a Bitcoin payment seen while the buyer went back to the cart: checking out again returns to it, never a second order', async ({
    page,
    context,
    request,
  }) => {
    // The buyer never pressed "Pay another way", so only the API knows about the payment.
    await toPayment(page);
    await expect(page.getByTestId('lightning')).toBeVisible();
    await mock(request, '/__test/processing');

    await page.goto('/cart');
    await page.getByTestId('checkout').click();
    await page.getByTestId('email').fill('maria@example.com');
    await page.getByTestId('shipping-1').check();
    await page.getByTestId('method-card').check();
    const popup = context.waitForEvent('page');
    await page.getByTestId('pay').click();
    const tab = await popup;
    await expect(page).toHaveURL(/\/checkout\/pay$/);
    await expect(page.getByTestId('pay-processing')).toContainText("Don't pay again");
    await expect(page.getByTestId('pay-ended')).toHaveCount(0);
    // The tab opened for the card is closed.
    await expect.poll(() => tab.isClosed()).toBe(true);
    expect(await posts(request, /^\/checkouts$/)).toBe(1);
    expect(await posts(request, /\/cancel$/)).toBe(1);

    await page.reload();
    await expect(page.getByTestId('pay-processing')).toBeVisible();
    // The page goes on asking: the payment confirms.
    await mock(request, '/__test/pay');
    await expect(page).toHaveURL(/\/checkout\/complete$/, { timeout: 10_000 });
    expect(await posts(request, /^\/checkouts$/)).toBe(1);
  });

  test('Cancel order asks in a dialog on screen: focus on keeping the order, Escape keeps it, and cancelling ends it', async ({
    page,
    request,
  }) => {
    // A phone where the link is at the bottom of the screen: the question used to open below it, out of sight.
    await page.setViewportSize({ width: 390, height: 844 });
    await toPayment(page);
    const link = page.getByTestId('cancel');
    const dialog = page.getByRole('alertdialog', { name: 'Cancel this order?' });
    await expect(dialog).toBeHidden();

    await link.click();
    await expect(dialog).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('cancel-no')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(link).toBeFocused();

    await link.click();
    await page.getByTestId('cancel-no').click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('lightning')).toBeVisible();
    expect(await posts(request, /\/cancel$/)).toBe(0);

    await link.click();
    await page.getByTestId('cancel-yes').click();
    await expect(page.getByTestId('pay-ended')).toBeVisible();
    await expect(dialog).toBeHidden();
    expect(await posts(request, /\/cancel$/)).toBe(1);
  });

  test('cancelling on the pay page while a Bitcoin payment waits for confirmation: the notice, never "Order cancelled"', async ({
    page,
    request,
  }) => {
    await toPayment(page);
    await expect(page.getByTestId('lightning')).toBeVisible();
    await mock(request, '/__test/processing');
    await page.getByTestId('cancel').click();
    await page.getByTestId('cancel-yes').click();
    await expect(page.getByTestId('pay-processing')).toContainText("Don't pay again");
    await expect(page.getByTestId('pay-ended')).toHaveCount(0);
    expect(await posts(request, /\/cancel$/)).toBe(1);

    await mock(request, '/__test/pay');
    await expect(page).toHaveURL(/\/checkout\/complete$/, { timeout: 10_000 });
  });

  test('a checkout that runs out with a Bitcoin payment on its way: kept, never "start again", and finished once it confirms', async ({
    page,
    request,
  }) => {
    await toPayment(page);
    await expect(page.getByTestId('lightning')).toBeVisible();
    await mock(request, '/__test/processing');
    await mock(request, '/__test/expire');
    await expect(page.getByTestId('pay-processing')).toContainText("Don't pay again", { timeout: 10_000 });
    await expect(page.getByTestId('pay-ended')).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('pay-processing')).toBeVisible();
    await mock(request, '/__test/pay');
    await expect(page).toHaveURL(/\/checkout\/complete$/, { timeout: 20_000 });
    expect(await posts(request, /^\/checkouts$/)).toBe(1);
  });

  test('a checkout that ran out, its Bitcoin payment given up: the buyer can start again', async ({ page, request }) => {
    await toPayment(page);
    await expect(page.getByTestId('lightning')).toBeVisible();
    await mock(request, '/__test/processing');
    await mock(request, '/__test/expire');
    await expect(page.getByTestId('pay-processing')).toBeVisible({ timeout: 10_000 });
    // Still on its way: no other way to pay is offered.
    const asked = page.waitForResponse(r => r.url().endsWith('/cancel') && r.request().method() === 'POST');
    await page.getByTestId('pay-again').click();
    expect((await asked).status()).toBe(409);
    await expect(page.getByTestId('pay-processing')).toBeVisible();
    await expect(page.getByTestId('pay-card')).toHaveCount(0);

    await mock(request, '/__test/processing', { processing: false });
    await page.getByTestId('pay-again').click();
    await expect(page.getByTestId('pay-ended')).toBeVisible();
    await expect(page.getByTestId('pay-unconfirmed')).toContainText('Check your wallet');
  });

  test('a card chosen while a Bitcoin payment waits: refused, and the warning is kept', async ({ page, request }) => {
    await toPayment(page);
    await expect(page.getByTestId('lightning')).toBeVisible();
    await mock(request, '/__test/processing');
    await page.getByTestId('cancel').click();
    await page.getByTestId('cancel-yes').click();
    await page.getByTestId('pay-again').click();
    const refused = page.waitForResponse(r => r.url().endsWith('/payments') && r.request().method() === 'POST');
    await page.getByTestId('pay-card').click();
    expect((await refused).status()).toBe(409);
    await expect(page.getByTestId('pay-processing')).toContainText("Don't pay again");
    await expect(page.getByTestId('open-page')).toHaveCount(0);
    // The tab opened for the card is closed.
    await expect.poll(() => page.context().pages().length).toBe(1);
    await page.reload();
    await expect(page.getByTestId('pay-processing')).toBeVisible();
    await mock(request, '/__test/expire');
    await page.waitForTimeout(3000);
    await expect(page.getByTestId('pay-processing')).toBeVisible();
    await expect(page.getByTestId('pay-ended')).toHaveCount(0);
  });

  test('an item added after paying stays in the cart when that payment confirms', async ({ page, request }) => {
    await toPayment(page);
    await expect(page.getByTestId('lightning')).toBeVisible();
    await mock(request, '/__test/processing');
    await addToCart(page, 'beeswax-candle');
    await page.goto('/checkout');
    await page.getByTestId('email').fill('maria@example.com');
    await page.getByTestId('shipping-1').check();
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('pay-processing')).toBeVisible();
    await mock(request, '/__test/pay');
    await expect(page).toHaveURL(/\/checkout\/complete$/, { timeout: 10_000 });
    await expect
      .poll(() => page.evaluate(() => Object.entries(localStorage).find(([k]) => k.startsWith('l21:cart:'))?.[1]))
      .toBe('[{"productId":101,"quantity":1}]');
  });

  test('a checkout that ends while its Bitcoin payment is unconfirmed says so', async ({ page, request }) => {
    await toPayment(page);
    await page.getByTestId('other-way').click();
    await page.route('**/storefront/v1/checkouts/*/payments', route =>
      route.fulfill({
        status: 409,
        contentType: 'application/problem+json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: { status: 409, code: 'payment_processing' },
      }),
    );
    await page.getByTestId('pay-onchain').click();
    await expect(page.getByTestId('pay-processing')).toBeVisible();
    await mock(request, '/__test/forget');
    await expect(page.getByTestId('pay-ended')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('pay-unconfirmed')).toContainText('Check your wallet');
    await expect(page.getByTestId('pay-processing')).toHaveCount(0);
  });

  test('going back from the pay page with the last piece: it stays in the cart and can be ordered', async ({ page, request }) => {
    await mock(request, '/__test/config', { stock: { 100: 1 } });
    await toPayment(page);
    await expect(page.getByTestId('lightning')).toBeVisible();
    for (const path of ['/cart', '/checkout']) {
      const quoted = page.waitForResponse(r => r.url().endsWith('/quotes') && r.request().method() === 'POST');
      await page.goto(path);
      const quote = await (await quoted).json();
      // As the API says it: nothing left, because this buyer's own checkout holds it.
      expect(quote.lines[0].maxQuantity).toBe(0);
      await expect(page.getByTestId(path === '/cart' ? 'checkout' : 'pay')).toBeVisible();
      await expect(page.getByText('sold out')).toHaveCount(0);
      expect(await page.evaluate(() => Object.entries(localStorage).find(([k]) => k.startsWith('l21:cart:'))?.[1])).toBe(
        '[{"productId":100,"quantity":1}]',
      );
    }
    await page.getByTestId('email').fill('maria@example.com');
    await page.getByTestId('shipping-1').check();
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('lightning')).toBeVisible();
    expect(await posts(request, /^\/checkouts$/)).toBe(2);
  });

  test('going back to the product after opening a checkout: what it holds can still be ordered', async ({ page, request }) => {
    await mock(request, '/__test/config', { stock: { 100: 5 } });
    await addToCart(page, 'raw-honey', 3);
    await page.goto('/checkout');
    await page.getByTestId('email').fill('maria@example.com');
    await page.getByTestId('shipping-1').check();
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('lightning')).toBeVisible();

    // The API says 2 are left (3 are held by this buyer), and the cart has 3: two more can still be ordered.
    await page.goto('/p/raw-honey');
    await page.waitForLoadState('networkidle');
    const add = page.getByTestId('add-to-cart');
    await expect(add).toBeEnabled();
    await expect(page.getByTestId('max-in-cart')).toHaveCount(0);
    await add.click();
    await expect(page.getByTestId('cart-count')).toHaveText('4');
    await add.click();
    await expect(page.getByTestId('cart-count')).toHaveText('5');
    await expect(add).toBeDisabled();
    await expect(page.getByTestId('max-in-cart')).toBeVisible();
  });

  test('a late status of the checkout before leaves the new one on the pay page', async ({ page }) => {
    let first: string | null = null;
    let letGo = () => {};
    const held = new Promise<void>(resolve => (letGo = resolve));
    await page.route(/\/storefront\/v1\/checkouts\/[^/]+$/, async route => {
      if (route.request().method() !== 'GET') return route.fallback();
      first ??= route.request().url();
      if (route.request().url() === first) await held;
      await route.fallback();
    });
    await toPayment(page);
    await expect.poll(() => first).not.toBeNull();
    await page.goBack();
    await page.getByTestId('email').fill('maria@example.com');
    await page.getByTestId('shipping-1').check();
    const next = page.waitForResponse(r => /\/checkouts\/[^/]+$/.test(r.url()) && r.request().method() === 'GET' && r.url() !== first);
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('lightning')).toBeVisible();
    await next;

    // The API says the first one is cancelled, only now.
    const late = page.waitForResponse(r => r.url() === first && r.request().method() === 'GET');
    letGo();
    expect((await (await late).json()).status).toBe('cancelled');
    await page.waitForResponse(r => /\/checkouts\/[^/]+$/.test(r.url()) && r.request().method() === 'GET' && r.url() !== first);
    await expect(page.getByTestId('lightning')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('lightning')).toBeVisible();
  });

  test('the last piece, held by the own checkout, is not sold out on its page, nor after a reload', async ({ page, request }) => {
    await mock(request, '/__test/config', { stock: { 100: 1 } });
    await toPayment(page);
    await expect(page.getByTestId('lightning')).toBeVisible();

    const errors: string[] = [];
    page.on('console', m => m.type() === 'error' && errors.push(m.text()));
    await page.evaluate(() => Object.keys(localStorage).forEach(k => k.startsWith('l21:cart:') && localStorage.removeItem(k)));
    for (let i = 0; i < 2; i++) {
      await page.goto('/p/raw-honey');
      await expect(page.getByTestId('add-to-cart')).toBeEnabled();
      await expect(page.getByText('Sold out')).toHaveCount(0);
    }
    await page.getByTestId('add-to-cart').click();
    await expect(page.getByTestId('cart-count')).toHaveText('1');
    await expect(page.getByTestId('max-in-cart')).toBeVisible();
    expect(errors).toEqual([]);

    // Anybody else finds it sold out.
    const other = await page.context().browser()!.newContext();
    const theirs = await other.newPage();
    await theirs.goto(new URL('/p/raw-honey', page.url()).href);
    await theirs.waitForLoadState('networkidle');
    await expect(theirs.getByTestId('add-to-cart')).toBeDisabled();
    await other.close();
  });

  test('exact stock: the last piece, held by the own checkout, is "1 left" on its page, never "0 left"', async ({ page, request }) => {
    await mock(request, '/__test/config', { stock: { 100: 1 }, exactStock: true });
    await toPayment(page);
    await expect(page.getByTestId('lightning')).toBeVisible();
    await page.goto('/p/raw-honey');
    await expect(page.locator('app-availability .badge').first()).toHaveText('1 left');
    await expect(page.getByText('0 left')).toHaveCount(0);
  });

  test('a phone whose clock is 20 minutes ahead still gets its invoice', async ({ page }) => {
    await page.clock.install({ time: Date.now() + 20 * 60_000 });
    await toPayment(page);
    await expect(page.getByTestId('lightning')).toBeVisible();
    await expect(page.getByTestId('countdown')).toContainText(/Expires in (10:00|9:\d\d)/);
    await page.clock.runFor(3000);
    await expect(page.getByTestId('lightning')).toBeVisible();
  });

  test('with session storage blocked, a cash-on-delivery order still shows its number and empties the cart', async ({ page, request }) => {
    await mock(request, '/__test/config', { cod: { fee: 0, requiresPhone: false } });
    await page.addInitScript(() => {
      Object.defineProperty(window, 'sessionStorage', {
        get: () => {
          throw new DOMException('blocked', 'SecurityError');
        },
      });
    });
    await addToCart(page, 'raw-honey');
    await page.goto('/checkout');
    await page.getByTestId('email').fill('maria@example.com');
    await page.getByTestId('name').fill('Maria Petrova');
    await page.getByTestId('shipping-2').check();
    await page.locator('input[autocomplete="address-line1"]').fill('ul. Rakovski 1');
    await page.locator('input[autocomplete="address-level2"]').fill('Sofia');
    await page.locator('select[autocomplete="country"]').selectOption('BG');
    await page.getByTestId('method-cash_on_delivery').check();
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('order-number')).toContainText('0000000042');
    await expect(page.getByTestId('cart-count')).toHaveCount(0);
  });

  test('on-chain shows the address QR; paying another way and cancelling work', async ({ page }) => {
    await addToCart(page, 'beeswax-candle');
    await page.goto('/checkout');
    await page.getByTestId('email').fill('maria@example.com');
    await page.getByTestId('shipping-1').check();
    await page.getByTestId('method-onchain').check();
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('onchain').locator('svg')).toBeVisible();

    await page.reload(); // resumes from the session
    await expect(page.getByTestId('onchain')).toBeVisible();

    await page.getByTestId('other-way').click();
    await page.getByTestId('pay-lightning').click();
    await expect(page.getByTestId('lightning')).toBeVisible();

    await page.getByTestId('cancel').click();
    await page.getByTestId('cancel-yes').click();
    await expect(page.getByTestId('pay-ended')).toContainText('Order cancelled');
  });

  test('cancelling an order that had already run out says it expired', async ({ page, request }) => {
    await toPayment(page);
    await expect(page.getByTestId('lightning')).toBeVisible();
    // The page's own polls don't find it out first.
    await page.route(/\/checkouts\/[^/]+$/, route => route.abort());
    await mock(request, '/__test/expire');
    await page.getByTestId('cancel').click();
    await page.getByTestId('cancel-yes').click();
    await expect(page.getByTestId('pay-ended')).toContainText('This checkout expired');
    await expect(page.getByTestId('pay-ended')).not.toContainText('Order cancelled');
    expect(await posts(request, /\/cancel$/)).toBe(1);
  });

  test('a store that shows only sats: the Pay button and the pay page say the total in sats', async ({ page, request }) => {
    await mock(request, '/__test/config', { bitcoinOnly: true });
    await addToCart(page, 'raw-honey');
    await page.goto('/checkout');
    await page.getByTestId('email').fill('maria@example.com');
    await page.getByTestId('shipping-1').check();
    await page.getByTestId('method-lightning').check();
    const total = page.getByTestId('checkout-total');
    await expect(total).toHaveText(/^[\d,]+\ssats$/);
    const sats = (await total.textContent())!.trim();
    await expect(page.getByTestId('pay')).toContainText(sats);
    await expect(page.getByTestId('pay')).not.toContainText('€');
    await page.getByTestId('pay').click();
    await expect(page.locator('.pay__amount')).toHaveText(new RegExp(`^Amount\\s*${sats}$`));
    // Before another payment is opened, the quote's.
    await page.getByTestId('other-way').click();
    await expect(page.getByTestId('pay-total')).toHaveText(sats);
  });

  test('a store that takes no orders: the dimmed checkout link opens nothing, from the keyboard either', async ({ page, request }) => {
    await addToCart(page, 'raw-honey');
    await mock(request, '/__test/config', { checkoutAvailable: false });
    await page.goto('/cart');
    const link = page.getByRole('link', { name: 'Check out' });
    await expect(link).toHaveAttribute('aria-disabled', 'true');
    await expect(link).not.toHaveAttribute('href');
    await link.dispatchEvent('click');
    await expect(page).toHaveURL(/\/cart$/);

    await mock(request, '/__test/config', { checkoutAvailable: true });
    await page.reload();
    await expect(link).toHaveAttribute('href', '/checkout');
  });

  test('a search page past the last one shows the last', async ({ page }) => {
    await page.goto('/search?page=9');
    await expect(page.getByTestId('list-empty')).toHaveCount(0);
    await expect(page.locator('.card').first()).toBeVisible();
  });

  async function toPayment(page: Page): Promise<void> {
    await addToCart(page, 'raw-honey');
    await page.goto('/checkout');
    await page.getByTestId('email').fill('maria@example.com');
    await page.getByTestId('shipping-1').check();
    await page.getByTestId('method-lightning').check();
    await page.getByTestId('pay').click();
    await expect(page).toHaveURL(/\/checkout\/pay$/);
  }
  const posts = async (request: APIRequestContext, path: RegExp) =>
    (await log(request)).filter(c => c.method === 'POST' && path.test(c.path)).length;

  test('a Lightning invoice that runs out before its checkout: choose how to pay again', async ({ page, request }) => {
    await mock(request, '/__test/config', { paymentSeconds: 2 });
    await toPayment(page);
    await expect(page.getByTestId('lightning')).toBeVisible();
    await expect(page.getByTestId('pay-lightning')).toBeVisible(); // the invoice ran out, the order didn't
    await expect(page.getByTestId('lightning')).toHaveCount(0);

    await mock(request, '/__test/config', { paymentSeconds: 600 });
    await page.getByTestId('pay-lightning').click();
    await expect(page.getByTestId('lightning')).toBeVisible();
    expect(await posts(request, /^\/checkouts$/)).toBe(1); // the same order, a new invoice
  });

  test("a payment that can't be opened: the pay page says so, and trying again makes no second order", async ({ page, request }) => {
    await mock(request, '/__test/config', { failPayments: 1 });
    await toPayment(page);
    await expect(page.getByRole('alert')).toBeVisible();
    await page.getByTestId('pay-lightning').click();
    await expect(page.getByTestId('lightning')).toBeVisible();
    // The old error doesn't come back with a reload.
    await page.reload();
    await expect(page.getByTestId('lightning')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(await posts(request, /^\/checkouts$/)).toBe(1);
  });

  test('going back and paying again cancels the first order', async ({ page, request }) => {
    await toPayment(page);
    await page.goto('/checkout');
    await page.getByTestId('email').fill('maria@example.com');
    await page.getByTestId('shipping-1').check();
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('lightning')).toBeVisible();
    expect(await posts(request, /^\/checkouts$/)).toBe(2);
    expect(await posts(request, /\/cancel$/)).toBe(1);
  });

  test('a checkout the API no longer knows ends the wait', async ({ page, request }) => {
    await toPayment(page);
    await mock(request, '/__test/forget');
    await expect(page.getByTestId('pay-ended')).toBeVisible({ timeout: 10_000 });
  });
});

test('readyz says the store is ready, without its key or secret; healthz stays a plain liveness answer', async ({ request }) => {
  const ready = await request.get('/readyz');
  expect(ready.status()).toBe(200);
  const body = await ready.text();
  expect(JSON.parse(body)).toEqual({ ready: true, checks: { store: 'ok' } });
  expect(body).not.toContain('l21_');
  expect(await (await request.get('/healthz')).text()).toBe('ok');
});
