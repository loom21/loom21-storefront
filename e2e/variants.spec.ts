import { APIRequestContext, Locator, Page, expect, test } from '@playwright/test';

// Product variants (loom21 docs/loom21-variants-plan.md §7): one tile and one page per group, with option pickers, in all
// four themes. The mock has them with __test/config { variants: true }: the bee shop (4100 default, 4101 Bulgarian, 4106
// market) a T-shirt in sizes and colours (M / Black sold out, Black with its own photo) and boots in ten sizes; the
// artist's store (4103 rosha, 4104 gallery) a print in three sizes, 50×70 sold out.

const MOCK = 'http://localhost:5179';
const DEFAULT = 'http://localhost:4100';
const BG = 'http://localhost:4101';
const MARKET = 'http://localhost:4106';
const ARTIST = [
  { theme: 'rosha', url: 'http://localhost:4103' },
  { theme: 'gallery', url: 'http://localhost:4104' },
];

const config = (request: APIRequestContext, data: object) => request.post(`${MOCK}/__test/config`, { data });

async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForLoadState('networkidle');
}

const value = (page: Page, name: string): Locator => page.getByTestId('variant-picker').getByRole('button', { name, exact: true });
const soldOut = (page: Page, name: string): Locator => value(page, `${name} (Sold out)`);
const cartItems = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage)
      .filter(k => k.startsWith('l21:cart:'))
      .flatMap(k => JSON.parse(localStorage.getItem(k) ?? '[]')),
  );

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__test/reset`, { data: {} });
  await config(request, { variants: true });
});

for (const store of [
  { theme: 'default', url: DEFAULT },
  { theme: 'market', url: MARKET },
]) {
  test.describe(`the product page in the ${store.theme} theme`, () => {
    const price = (page: Page) => page.locator('.buy__price .price');
    const badge = (page: Page) => page.locator('app-availability');

    test('size and colour → price, stock, code and photo change → cart → checkout → paid', async ({ page, request }) => {
      await open(page, `${store.url}/p/bee-t-shirt`);
      const add = page.getByTestId('add-to-cart');
      await expect(price(page)).toHaveText(/^from €24\.00/); // 20 + 20% VAT
      await expect(add).toHaveText('Choose Size');

      await value(page, 'S').click();
      await expect(value(page, 'S')).toHaveAttribute('aria-pressed', 'true');
      await expect(add).toHaveText('Choose Colour');
      await expect(page).toHaveURL(`${store.url}/p/bee-t-shirt`);

      await value(page, 'White').click();
      await expect(page).toHaveURL(`${store.url}/p/bee-t-shirt?v=901`);
      await expect(price(page)).toHaveText(/^€24\.00 · 24,000\ssats$/);
      await expect(badge(page)).toHaveText('In stock');
      await expect(page.locator('.details')).toContainText('TS-S-W');
      await expect(page.locator('.gallery__main')).not.toHaveAttribute('src', /bee-t-shirt-black/);

      await value(page, 'Black').click();
      await expect(page).toHaveURL(`${store.url}/p/bee-t-shirt?v=902`);
      await expect(price(page)).toHaveText(/^€28\.80 · 28,800\ssats$/);
      await expect(badge(page)).toHaveText('Low stock');
      await expect(page.locator('.details')).toContainText('TS-S-B');
      await expect(page.locator('.gallery__main')).toHaveAttribute('src', /bee-t-shirt-black/);

      await expect(add).toHaveText('Add to cart');
      await add.click();
      await expect(page.getByText('Added to your cart')).toBeVisible();
      await expect(page.getByTestId('added-what')).toHaveText('1 × Bee T-shirt — S / Black');
      await expect.poll(() => cartItems(page)).toEqual([{ productId: 902, quantity: 1 }]);

      await page.goto(`${store.url}/cart`);
      await expect(page.getByTestId('cart-lines')).toContainText('Bee T-shirt — S / Black');
      await expect(page.getByTestId('cart-total')).toContainText('€28.80');
      // The name opens the group with this variant picked.
      await page.getByTestId('cart-lines').getByRole('link', { name: 'Bee T-shirt — S / Black' }).click();
      await expect(value(page, 'S')).toHaveAttribute('aria-pressed', 'true');
      await expect(value(page, 'Black')).toHaveAttribute('aria-pressed', 'true');
      await page.goto(`${store.url}/cart`);
      await page.getByTestId('checkout').click();
      await page.getByTestId('email').fill('maria@example.com');
      await page.getByTestId('shipping-1').check();
      await page.getByTestId('method-lightning').check();
      await page.getByTestId('pay').click();
      await expect(page).toHaveURL(/\/checkout\/pay$/);
      await request.post(`${MOCK}/__test/pay`, { data: {} });
      await expect(page).toHaveURL(/\/checkout\/complete$/, { timeout: 10_000 });
      await expect(page.getByTestId('order-number')).toContainText('0000000042');
    });

    test('a sold-out combination is shown, disabled; a pick can be taken back', async ({ page }) => {
      await open(page, `${store.url}/p/bee-t-shirt`);
      await expect(page.getByTestId('variant-picker').locator('[aria-disabled]')).toHaveCount(0);
      await value(page, 'M').click();
      await expect(soldOut(page, 'Black')).toBeDisabled();
      await expect(value(page, 'White')).toBeEnabled();

      // M again takes it back, so Black can be had (in S and L).
      await value(page, 'M').click();
      await value(page, 'Black').click();
      await expect(soldOut(page, 'M')).toBeDisabled();
      await expect(value(page, 'L')).toBeEnabled();

      await page.getByTestId('clear-options').click();
      await expect(page.getByTestId('variant-picker').locator('[aria-pressed="true"]')).toHaveCount(0);
      await expect(page.getByTestId('clear-options')).toHaveCount(0);
    });
  });
}

test.describe('the address', () => {
  test("?v= preselects the variant in the server's HTML; the canonical address is the group's", async ({ page, request }) => {
    const html = await (await request.get(`${DEFAULT}/p/bee-t-shirt?v=906`)).text();
    expect(html).toContain('€31.20'); // 26 + 20%
    expect(html).not.toContain('from €');
    expect(html).toContain('<link rel="canonical" href="http://localhost:4100/p/bee-t-shirt">');
    expect(html).toMatch(/"@type":"AggregateOffer","lowPrice":"24.00","highPrice":"31.20","offerCount":6/);

    await open(page, `${DEFAULT}/p/bee-t-shirt?v=906`);
    await expect(value(page, 'L')).toHaveAttribute('aria-pressed', 'true');
    await expect(value(page, 'Black')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('add-to-cart').click();
    await expect.poll(() => cartItems(page)).toEqual([{ productId: 906, quantity: 1 }]);
  });

  test("a variant's own id opens its group with it picked", async ({ page, request }) => {
    // The API gives the variant alone unless asked for its group.
    const api = async (query: string) =>
      (
        await request.get(`${MOCK}/storefront/v1/products/903${query}`, { headers: { 'Loom21-Publishable-Key': 'l21_pk_live_test' } })
      ).json();
    expect(await api('')).toMatchObject({
      id: 903,
      name: 'Bee T-shirt — M / White',
      slug: 'bee-t-shirt',
      variants: [],
      selectedVariantId: null,
    });
    expect(await api('?view=group')).toMatchObject({ id: 900, selectedVariantId: 903 });

    await open(page, `${DEFAULT}/p/903`);
    await expect(page.getByRole('heading', { level: 1, name: 'Bee T-shirt' })).toBeVisible();
    await expect(value(page, 'M')).toHaveAttribute('aria-pressed', 'true');
    await expect(value(page, 'White')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.tiers')).toContainText('From 3: €21.60 each'); // this variant's own tier
  });

  test('a link to a sold-out variant shows it sold out, and another can still be picked', async ({ page }) => {
    await open(page, `${DEFAULT}/p/bee-t-shirt?v=904`);
    await expect(page.locator('app-availability')).toHaveText('Sold out');
    await expect(page.getByTestId('add-to-cart')).toBeDisabled();
    await value(page, 'S').click();
    await expect(page).toHaveURL(/\?v=902$/);
    await expect(page.getByTestId('add-to-cart')).toBeEnabled();
  });

  test('picking keeps the scroll position and the other parameters, and adds nothing to the history', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 500 });
    await open(page, `${DEFAULT}/`);
    await open(page, `${DEFAULT}/p/bee-t-shirt?utm=x`);
    await value(page, 'S').scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => scrollY);
    expect(before).toBeGreaterThan(0);
    await value(page, 'S').click();
    await value(page, 'White').click();
    await expect(page).toHaveURL(`${DEFAULT}/p/bee-t-shirt?utm=x&v=901`);
    expect(await page.evaluate(() => scrollY)).toBeGreaterThanOrEqual(before);
    await page.goBack();
    await expect(page).toHaveURL(`${DEFAULT}/`);
  });
});

test('above 8 values the picker is a drop-down, its sold-out value disabled', async ({ page }) => {
  await open(page, `${DEFAULT}/p/beekeeper-boots`);
  await expect(page.locator('.buy__price .price')).toHaveText(/^€48\.00/); // one price for all: no "from"
  const select = page.getByTestId('variant-picker').getByRole('combobox', { name: 'EU size' });
  await expect(select.locator('option').first()).toHaveText('Choose EU size');
  await expect(select.locator('option', { hasText: '37 (Sold out)' })).toBeDisabled();

  // The main button leads to the choice, and says so under it until one is made.
  const ask = page.getByTestId('choose-first');
  await expect(ask).toHaveCount(0);
  await page.getByTestId('add-to-cart').click();
  await expect(select).toBeFocused();
  await expect(ask).toHaveText('Please choose EU size first.');
  await expect.poll(() => cartItems(page)).toEqual([]);

  await select.selectOption({ label: '42' });
  await expect(ask).toHaveCount(0);
  await expect(page).toHaveURL(/\?v=917$/);
  await expect(page.getByTestId('add-to-cart')).toHaveText('Add to cart');
  await select.selectOption({ label: 'Choose EU size' });
  await expect(page).toHaveURL(/\/p\/beekeeper-boots$/);
  await expect(page.getByTestId('add-to-cart')).toHaveText('Choose EU size');
});

test('a drop-down used before the scripts load keeps its choice', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>(resolve => (release = resolve));
  await page.route('**/*.js', async route => {
    await held;
    await route.continue();
  });
  await page.goto(`${DEFAULT}/p/beekeeper-boots`, { waitUntil: 'commit' });
  const select = page.getByTestId('variant-picker').getByRole('combobox', { name: 'EU size' });
  await select.selectOption({ label: '42' });
  await expect(page.getByTestId('add-to-cart')).toHaveText('Choose EU size'); // the server's: no script has run
  release();
  await expect(page).toHaveURL(/\?v=917$/);
  await expect(select.locator('option:checked')).toHaveText('42');
  await page.waitForLoadState('networkidle');
  await expect(select.locator('option:checked')).toHaveText('42');
  await page.getByTestId('add-to-cart').click();
  await expect.poll(() => cartItems(page)).toEqual([{ productId: 917, quantity: 1 }]);
});

test("the server's page and a choice made in it stay when the page's script comes last, with the footer in view", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>(resolve => (release = resolve));
  await page.route('**/*.js', async route => {
    await held;
    const response = await route.fetch();
    const body = await response.text();
    // The product page's own chunk: late enough for the rest of the app to start, and the footer to hydrate if it could.
    if (body.includes('vpick__select')) await new Promise(resolve => setTimeout(resolve, 1000));
    await route.fulfill({ response, body });
  });
  await page.goto(`${DEFAULT}/p/beekeeper-boots`, { waitUntil: 'commit' });
  await expect(page.locator('app-footer')).toBeInViewport();
  const select = page.getByTestId('variant-picker').getByRole('combobox', { name: 'EU size' });
  await select.selectOption({ label: '42' });
  const rendered = await page.locator('app-product-page').elementHandle();
  release();
  await expect(page).toHaveURL(/\?v=917$/);
  await expect(select.locator('option:checked')).toHaveText('42');
  expect(await rendered!.evaluate(el => el.isConnected)).toBe(true);
  // The footer still hydrates: its links go without a page load.
  await page.evaluate(() => ((window as { stayed?: boolean }).stayed = true));
  await page.waitForLoadState('networkidle');
  await page.locator('app-footer a[href^="/pages/"]').first().click();
  await expect(page).toHaveURL(/\/pages\//);
  expect(await page.evaluate(() => (window as { stayed?: boolean }).stayed)).toBe(true);
});

test.describe('the focus', () => {
  test('stays in the picker after "Clear choice" and after taking back a sold-out pick', async ({ page }) => {
    await open(page, `${DEFAULT}/p/bee-t-shirt?v=904`); // M / Black, sold out
    await soldOut(page, 'M').press('Enter');
    await expect(soldOut(page, 'M')).toHaveAttribute('aria-pressed', 'false');
    await expect(soldOut(page, 'M')).toBeDisabled();
    await expect(soldOut(page, 'M')).toBeFocused();
    // Sold out with Black: pressing it again picks nothing.
    await page.keyboard.press('Enter');
    await expect(soldOut(page, 'M')).toHaveAttribute('aria-pressed', 'false');

    await page.getByTestId('clear-options').press('Enter');
    await expect(page.getByTestId('clear-options')).toHaveCount(0);
    await expect(value(page, 'S')).toBeFocused();
  });

  test('goes to "Clear choice" when every value of the option to pick is sold out', async ({ page, request }) => {
    // S and L in Black sold out too: no Black shirt is left.
    await config(request, { variants: true, stock: { 902: 0, 906: 0 } });
    await open(page, `${DEFAULT}/p/bee-t-shirt?v=904`);
    await soldOut(page, 'M').click();
    for (const size of ['S', 'M', 'L']) await expect(soldOut(page, size)).toBeDisabled();
    await expect(page.getByTestId('add-to-cart')).toHaveText('Choose Size');
    await page.getByTestId('add-to-cart').click();
    await expect(page.getByTestId('clear-options')).toBeFocused();
    await expect(page.getByTestId('clear-options')).toBeInViewport();
    await expect(page.getByTestId('choose-first')).toHaveCount(0);
  });
});

test('market on a phone: the buy bar leads to the pickers, then buys the variant', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await open(page, `${MARKET}/p/bee-t-shirt`);
  const bar = page.getByTestId('buy-bar');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(bar).toHaveClass(/is-shown/);
  await expect(bar).toContainText('from €24.00');
  await expect(bar.getByTestId('bar-pick')).toHaveCount(0);
  await bar.getByRole('button', { name: 'Choose Size' }).click();
  await expect(value(page, 'S')).toBeFocused();
  await expect(value(page, 'S')).toBeInViewport();
  await value(page, 'L').click();
  await value(page, 'White').click();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(bar).toContainText('€26.40');
  await expect(bar.getByTestId('bar-pick')).toHaveText('L / White');
  await bar.getByRole('button', { name: 'Add to cart' }).click();
  await expect.poll(() => cartItems(page)).toEqual([{ productId: 905, quantity: 1 }]);
});

test.describe('tiles', () => {
  test('default: one tile per group, "from" its cheapest variant', async ({ page }) => {
    await page.goto(`${DEFAULT}/c/candles`);
    const shirt = page.locator('a.card', { hasText: 'Bee T-shirt' });
    await expect(shirt).toHaveCount(1);
    await expect(shirt.locator('.price')).toHaveText(/^from €24\.00/);
    await expect(page.locator('a.card', { hasText: 'Beekeeper boots' }).locator('.price')).toHaveText(/^€48\.00/);
    await expect(page.locator('a.card', { hasText: 'Beeswax Candle' }).locator('.price')).toHaveText(/^€7\.20/);
  });

  test('market: "from", and no Add on a group', async ({ page }) => {
    await page.goto(`${MARKET}/c/candles`);
    const item = (name: string) => page.locator('app-product-card', { hasText: name }).first();
    await expect(item('Bee T-shirt').getByTestId('card-price')).toHaveText(/^\s*from €24\.00/);
    await expect(item('Bee T-shirt').getByTestId('quick-add')).toHaveCount(0);
    await expect(item('Beekeeper boots').getByTestId('quick-add')).toHaveCount(0);
    // The simple products beside them keep theirs.
    expect(await page.getByTestId('quick-add').count()).toBeGreaterThan(0);
  });
});

for (const store of ARTIST) {
  test(`${store.theme}: tile, pickers, photo, status and cart`, async ({ page }) => {
    await open(page, `${store.url}/c/prints`);
    const tile = page.getByTestId('tile').filter({ hasText: 'Fern, print' });
    await expect(tile.getByTestId('price')).toHaveText('from €25.00');
    await expect(page.getByTestId('tile').filter({ hasText: 'Helleborus, print' }).getByTestId('price')).toHaveText('€25.00');

    await tile.click();
    await expect(page.getByTestId('product-price')).toContainText('from €25.00');
    await expect(page.getByTestId('sats')).toHaveCount(0);
    await expect(soldOut(page, '50×70')).toBeDisabled();
    // Before a pick: the print's own two photos, then the one of the size that has its own.
    const photos = page.locator('.gphoto__img');
    await expect(photos).toHaveCount(3);
    await expect(photos.last()).toHaveAttribute('src', /fern-print-framed/);
    await expect(photos.last()).toHaveAttribute('alt', 'Fern, print — 30×40');
    await page.locator('.gphoto__thumbs').getByRole('button', { name: '30×40', exact: true }).click();
    await expect(page.getByTestId('photo-next')).toBeDisabled();
    await expect.poll(() => page.locator('.gphoto__track').evaluate(e => Math.round(e.scrollLeft / e.clientWidth))).toBe(2);
    await expect(page).toHaveURL(/\/p\/fern-print$/); // looking is not picking

    await value(page, '30×40').click();
    await expect(page).toHaveURL(/\/p\/fern-print\?v=922$/);
    await expect(page.getByTestId('product-price')).toHaveText(/^\s*€40\.00/);
    await expect(page.getByTestId('sats')).toContainText('40,000');
    await expect(page.locator('.gphoto__img')).toHaveCount(1);
    await expect(page.locator('.gphoto__img')).toHaveAttribute('src', /fern-print-framed/);
    await expect(page.getByTestId('status')).toHaveText('In stock');
    await page.getByTestId('add-to-cart').click();
    await expect.poll(() => cartItems(page)).toEqual([{ productId: 922, quantity: 1 }]);
  });
}

for (const store of ARTIST) {
  test(`${store.theme}: the options and the button come before the description, which leads on a product without options`, async ({
    page,
  }) => {
    const top = async (testId: string) => (await page.getByTestId(testId).boundingBox())!.y;
    await open(page, `${store.url}/p/fern-print`);
    await expect(page.getByTestId('description')).toHaveCount(1);
    expect(await top('variant-picker')).toBeLessThan(await top('add-to-cart'));
    expect(await top('add-to-cart')).toBeLessThan(await top('description'));

    await open(page, `${store.url}/p/fern`);
    await expect(page.getByTestId('description')).toHaveCount(1);
    expect(await top('description')).toBeLessThan(await top('add-to-cart'));
  });
}

for (const store of ARTIST) {
  test(`${store.theme} on a phone: the pick shows its own photo beside the pickers and its name in the buy bar`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, `${store.url}/p/fern-print`);
    const picked = page.getByTestId('picked-photo');
    await value(page, '21×30').click();
    await expect(page).toHaveURL(/\?v=921$/);
    await expect(picked).toHaveCount(0); // it has no photo of its own
    await value(page, '30×40').click();
    await expect(picked).toBeVisible();
    await expect(picked).toContainText('30×40');
    await expect(picked.locator('img')).toHaveAttribute('src', /fern-print-framed/);
    await picked.click();
    await expect(page.getByTestId('zoom-dialog').locator('img')).toHaveAttribute('src', /fern-print-framed/);
    await page.keyboard.press('Escape');
    await expect(picked).toBeFocused();

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.getByTestId('buy-bar').getByTestId('bar-pick')).toHaveText('30×40');

    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(picked).toBeHidden();
  });
}

test("gallery: an original and a variant held by the buyer's own checkout can still be bought", async ({ page, request }) => {
  const gallery = 'http://localhost:4104';
  await request.post(`${MOCK}/__test/config`, { data: { stock: { 206: 1, 921: 0, 922: 1, 923: 0 } } });
  await open(page, `${gallery}/p/fern-print?v=922`);
  await page.getByTestId('add-to-cart').click();
  await open(page, `${gallery}/p/fern`);
  await page.getByTestId('add-to-cart').click();
  await page.goto(`${gallery}/checkout`);
  await page.getByTestId('email').fill('maria@example.com');
  await page.getByTestId('shipping-1').check();
  await page.getByTestId('pay').click();
  await expect(page).toHaveURL(/\/checkout\/pay/);
  await page.evaluate(() => Object.keys(localStorage).forEach(k => k.startsWith('l21:cart:') && localStorage.removeItem(k)));

  for (const path of ['/p/fern', '/p/fern-print?v=922']) {
    await page.goto(gallery + path);
    await expect(page.getByTestId('add-to-cart')).toBeEnabled();
    await page.getByTestId('add-to-cart').click();
  }
  await expect.poll(async () => (await cartItems(page)).map((i: { productId: number }) => i.productId)).toEqual([206, 922]);
});

test('a group in the cart (an old link or button) is left out, with the reason', async ({ page }) => {
  await open(page, `${DEFAULT}/cart`);
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.startsWith('l21:cart:'))!;
    localStorage.setItem(key, JSON.stringify([{ productId: 900, quantity: 1 }]));
  });
  await page.reload();
  await expect(page.getByRole('status')).toContainText('so it was taken out. Choose one on its page');
  await expect(page.getByTestId('cart-empty')).toBeVisible();
});

test('a variant without a price is not one of the offers in the JSON-LD', async ({ request }) => {
  await config(request, { variants: true, price: { 906: 0 } });
  const html = await (await request.get(`${DEFAULT}/p/bee-t-shirt`)).text();
  expect(html).toMatch(/"@type":"AggregateOffer","lowPrice":"24.00","highPrice":"28.80","offerCount":5/);
});

test.describe('message links', () => {
  test('a picked variant is what "Ask about this piece" asks about, under its full name', async ({ page, request }) => {
    await config(request, { variants: true, forms: { contact: true } });
    const gallery = ARTIST.find(s => s.theme === 'gallery')!.url;
    await open(page, `${gallery}/p/fern-print`);
    await expect(page.getByTestId('ask-link')).toHaveAttribute('href', '/pages/contact?product=fern-print');
    await value(page, '30×40').click();
    await expect(page.getByTestId('ask-link')).toHaveAttribute('href', '/pages/contact?product=922');
    await page.getByTestId('ask-link').click();
    await expect(page.getByTestId('form-about')).toContainText('Fern, print — 30×40');
    await expect(page.getByTestId('form-send')).toBeEnabled();
    await page.getByTestId('form-name').fill('Maria Petrova');
    await page.getByTestId('form-email').fill('maria@example.com');
    await page.getByTestId('form-message').fill('Is it framed?');
    await page.getByTestId('form-consent').check();
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-sent')).toBeVisible();
    const [message] = (await (await request.get(`${MOCK}/__test/messages`)).json()) as { body: { productId: number } }[];
    expect(message.body.productId).toBe(922);
  });

  test('default theme: a sold-out variant of a group still in stock is asked about, not commissioned', async ({ page, request }) => {
    await config(request, { variants: true, forms: { contact: true, commission: true }, beeCommissionsPage: true });
    await open(page, `${DEFAULT}/p/bee-t-shirt?v=904`);
    await expect(page.locator('app-availability')).toHaveText('Sold out');
    await expect(page.getByTestId('commission-link')).toHaveCount(0);
    await expect(page.getByTestId('ask-link')).toHaveAttribute('href', '/pages/contact?product=904');
  });
});

test('Bulgarian texts', async ({ page }) => {
  // Its own address, so the 30-second page cache has no page from another test.
  await open(page, `${BG}/p/bee-t-shirt?test=variants`);
  await expect(page.locator('.buy__price .price')).toHaveText(/^от 24,00/);
  await expect(page.getByTestId('add-to-cart')).toHaveText('Изберете размер');
  await page.getByTestId('add-to-cart').click();
  await expect(page.getByTestId('choose-first')).toHaveText('Моля, първо изберете размер.');
  await value(page, 'M').click();
  await expect(value(page, 'Черна (Няма в наличност)')).toBeDisabled();
  await expect(page.getByTestId('clear-options')).toHaveText('Изчисти избора');
});
