import { APIRequestContext, Page, expect, test } from '@playwright/test';

// The gallery theme: the artist's store of the mock API (key l21_pk_live_gallery) on port 4103. Its photos come from
// the mock itself, so every request a page makes goes to the store or the API.
const MOCK = 'http://localhost:5179';
const GALLERY = 'http://localhost:4103';
const DEFAULT = 'http://localhost:4100';

interface Logged {
  method: string;
  path: string;
  origin: string | null;
}

async function log(request: APIRequestContext): Promise<Logged[]> {
  return (await request.get(`${MOCK}/__test/log`)).json();
}

const productCalls = async (request: APIRequestContext) =>
  (await log(request)).filter(c => c.method === 'GET' && c.path.startsWith('/products?')).map(c => c.path);

const tileNames = (page: Page) => page.getByTestId('tile').locator('.tile__name').allTextContents();

/** Every URL a page loads, until the network is quiet. */
async function requestsOf(page: Page, url: string): Promise<string[]> {
  const urls: string[] = [];
  page.on('request', r => urls.push(r.url()));
  await page.goto(url);
  await page.waitForLoadState('networkidle');
  return urls;
}

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__test/reset`, { data: {} });
});

test.describe('gallery theme', () => {
  test('the server renders the theme, the hero, the tagline and the header with content pages', async ({ request }) => {
    const html = await (await request.get(`${GALLERY}/`)).text();
    expect(html).toMatch(/<html[^>]* data-theme="gallery"/);
    expect(html).toContain('data-testid="gallery-header"');
    // The hero is the largest paint: the only image fetched with high priority, with its size given.
    const high = html.match(/<img[^>]*fetchpriority="high"[^>]*>/g) ?? [];
    expect(high).toHaveLength(1);
    expect(high[0]).toContain('src="http://localhost:5179/img/hero/');
    expect(high[0]).toMatch(/width="\d+" height="\d+"/);
    for (const line of ['Pressed flowers from my own garden', 'Cyanotypes and glass', 'Made slowly in Sofia']) expect(html).toContain(line);
    // The tagline's first line is the page title; the other lines are one paragraph under it.
    expect(html).toMatch(/<h1[^>]*>\s*Pressed flowers from my own garden\s*<\/h1>/);
    expect(html).toMatch(/<p class="gintro__text">\s*Cyanotypes and glass · Made slowly in Sofia\s*<\/p>/);
    // One nav row: Shop, Journal and the content pages; no legal pages and no categories (only the phone menu has those).
    const header = html.slice(html.indexOf('data-testid="gallery-header"'), html.indexOf('</header>'));
    const nav = header.slice(header.indexOf('data-testid="header-nav"'), header.indexOf('</nav>'));
    expect(nav).toContain('href="/search"');
    expect(nav).toContain('href="/pages/about"');
    expect(nav).toContain('href="/pages/contact"');
    expect(nav).not.toContain('href="/pages/terms"');
    expect(nav).not.toContain('href="/c/');
  });

  test('desktop header: one nav row in order, no categories, the menu hidden', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${GALLERY}/c/cyanotypes`);
    const header = page.getByTestId('gallery-header');
    await expect(header.getByTestId('header-nav').getByRole('link')).toHaveText(['Shop', 'Journal', 'About', 'Contact', 'Commissions']);
    // Shop is the current item on a collection.
    await expect(header.getByRole('link', { name: 'Shop' })).toHaveAttribute('aria-current', 'page');
    await expect(header.getByTestId('menu')).toBeHidden();
    for (const name of ['Pressed flowers', 'Cyanotypes', 'Prints & cards']) await expect(header.getByRole('link', { name })).toBeHidden();
  });

  test('phone header: the menu opens, lists the links and the collections, and closes on navigation', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${GALLERY}/`);
    const header = page.getByTestId('gallery-header');
    await expect(header.getByTestId('header-nav')).toBeHidden();
    await expect(header.getByTestId('search-link')).toBeVisible();
    await expect(header.getByTestId('cart-link')).toBeVisible();
    const panel = header.getByTestId('menu-panel');
    await expect(panel).toBeHidden();
    await header.getByTestId('menu').locator('summary').click();
    await expect(panel.getByRole('link')).toHaveText([
      'Shop',
      'Journal',
      'About',
      'Contact',
      'Commissions',
      'Pressed flowers',
      'Cyanotypes',
      'Prints & cards',
    ]);
    await panel.getByRole('link', { name: 'Cyanotypes' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cyanotypes');
    await expect(panel).toBeHidden();
  });

  test('phone header: the menu works without JavaScript', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto(`${GALLERY}/`);
    const panel = page.getByTestId('menu-panel');
    await expect(panel).toBeHidden();
    await page.getByTestId('menu').locator('summary').click();
    await expect(panel.getByRole('link', { name: 'About' })).toBeVisible();
    await panel.getByRole('link', { name: 'About' }).click();
    await expect(page).toHaveURL(`${GALLERY}/pages/about`);
    await context.close();
  });

  test('the footer: collections, studio pages and journal, contact, legal pages, the base line', async ({ page }) => {
    await page.goto(`${GALLERY}/`);
    const footer = page.getByTestId('gallery-footer');
    await footer.scrollIntoViewIfNeeded();
    const column = (name: string) => footer.getByRole('heading', { name, exact: true }).locator('..');
    await expect(column('Shop').getByRole('link')).toHaveText(['Pressed flowers', 'Cyanotypes', 'Prints & cards']);
    await expect(column('Studio').getByRole('link')).toHaveText(['About', 'Contact', 'Commissions', 'Journal']);
    await expect(column('Contact').getByRole('link', { name: 'studio@rosha.example' })).toHaveAttribute(
      'href',
      'mailto:studio@rosha.example',
    );
    await expect(column('Information').getByRole('link')).toHaveText(['Terms', 'Delivery']);
    await expect(footer).toContainText('Pressed flowers from my own garden');
    await expect(footer).toContainText(`© ${new Date().getFullYear()} Rosha`);
  });

  test('home shows only work that is available now', async ({ page, request }) => {
    await page.goto(`${GALLERY}/`);
    await expect(page.getByTestId('available-now')).toBeVisible();
    const names = await tileNames(page);
    expect(names).toContain('Pulsatilla vulgaris');
    expect(names).not.toContain('Helleborus');
    expect(names).not.toContain('Papaver rhoeas');
    await expect(page.getByTestId('available-now').getByTestId('sold')).toHaveCount(0);
    expect(await productCalls(request)).toContain('/products?sort=newest&available=true&soldLast=true&pageSize=6');
  });

  test('home: hero, intro, one collections bar, six works, About, then payment and delivery', async ({ page, request }) => {
    const html = await (await request.get(`${GALLERY}/`)).text();
    const at = (id: string) => html.indexOf(`data-testid="${id}"`);
    const order = ['hero', 'intro', 'home-collections', 'available-now', 'home-about', 'home-strip'];
    for (const id of order) expect(at(id), id).toBeGreaterThan(-1);
    expect(order.map(at)).toEqual(order.map(at).sort((a, b) => a - b));

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${GALLERY}/`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('collections-bar')).toHaveCount(1);
    const now = page.getByTestId('available-now');
    await expect(now.getByRole('heading', { level: 2 })).toHaveText('Available now');
    await expect(now.getByRole('link', { name: 'All work →' })).toHaveAttribute('href', '/search');
    // Seven works are available: the six newest, three to a row.
    await expect(now.getByTestId('tile')).toHaveCount(6);
    await expect(now.getByTestId('tile').last().locator('.tile__name')).toHaveText("Queen Anne's lace");
    const columns = await now.locator('.ggrid').evaluate(e => getComputedStyle(e).gridTemplateColumns.split(' ').length);
    expect(columns).toBe(3);

    // About: the About page's first paragraph, its links (no process page in this store); its image isn't https: here.
    const about = page.getByTestId('home-about');
    await expect(about.locator('.eyebrow')).toHaveText('About the artist');
    await expect(about.getByRole('heading', { level: 2 })).toHaveText('Rosha');
    await expect(about).toContainText('Flowers from my own garden.');
    await expect(about.getByRole('link')).toHaveText(['More about me →', 'A piece made for you →']);
    await expect(about.locator('img')).toHaveCount(0);

    const strip = page.getByTestId('home-strip');
    await expect(strip.getByTestId('home-payment')).toHaveText('Pay by card or with Bitcoin (Lightning)');
    await expect(strip.getByRole('link', { name: 'Delivery' })).toHaveAttribute('href', '/pages/shipping');
    // The browser repeats none of the server's calls (the About page included).
    expect((await log(request)).filter(c => c.origin && c.method === 'GET')).toEqual([]);

    await page.setViewportSize({ width: 390, height: 844 });
    expect(await now.locator('.ggrid').evaluate(e => getComputedStyle(e).gridTemplateColumns.split(' ').length)).toBe(2);
  });

  test('home: a store without card payments offers only Bitcoin (Lightning)', async ({ page, request }) => {
    await request.post(`${MOCK}/__test/config`, { data: { bitcoinOnly: true } });
    await page.goto(`${GALLERY}/`);
    await expect(page.getByTestId('home-payment')).toHaveText('Pay with Bitcoin (Lightning)');
  });

  test('home leaves "Available now" out when nothing is available', async ({ page, request }) => {
    await request.post(`${MOCK}/__test/config`, { data: { stock: { 201: 0, 202: 0, 203: 0, 204: 0, 206: 0, 207: 0, 208: 0 } } });
    await page.goto(`${GALLERY}/`);
    await expect(page.getByTestId('tagline')).toBeVisible();
    await expect(page.getByTestId('available-now')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /All work/ })).toBeVisible();
  });

  test('a collection lists sold work last, marked "Sold"', async ({ page, request }) => {
    await page.goto(`${GALLERY}/c/pressed-flowers`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pressed flowers');
    await expect(page.getByTestId('collections-bar').getByRole('link', { name: 'Pressed flowers' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // Newest first, but the two sold originals (the newest ones) after the rest.
    expect(await tileNames(page)).toEqual(['Pulsatilla vulgaris', 'Eschscholzia californica', 'Papaver rhoeas', 'Helleborus']);
    await expect(page.getByTestId('sold')).toHaveCount(2);
    await expect(page.getByTestId('tile').nth(2).getByTestId('sold')).toHaveText('Sold');
    expect(await productCalls(request)).toContain('/products?category=pressed-flowers&sort=newest&page=1&pageSize=24&soldLast=true');
  });

  test('a collection: title block, toolbar with the count, prices in euro only, sold in italics', async ({ page }) => {
    await page.goto(`${GALLERY}/c/pressed-flowers`);
    await expect(page.locator('.title-block .eyebrow')).toHaveText('Collection');
    const bar = page.locator('.list-bar');
    await expect(bar.getByTestId('count')).toHaveText('4 works');
    await expect(bar.getByTestId('available-only')).toBeVisible();
    await expect(bar.getByTestId('sort')).toBeVisible();
    const first = page.getByTestId('tile').first();
    // Euro only, never the sats a store with Lightning shows elsewhere.
    await expect(first.getByTestId('price')).toHaveText('€120.00');
    await expect(page.getByTestId('sold').first()).toHaveCSS('font-style', 'italic');

    await page.goto(`${GALLERY}/search?q=pulsatilla`);
    await expect(page.getByTestId('count')).toHaveText('1 work');
  });

  test('price 0: "Price on request" and no price', async ({ page, request }) => {
    await request.post(`${MOCK}/__test/config`, { data: { price: { 201: 0 } } });
    await page.goto(`${GALLERY}/c/pressed-flowers`);
    const tile = page.getByTestId('tile').filter({ hasText: 'Pulsatilla vulgaris' });
    await expect(tile.getByTestId('on-request')).toHaveText('Price on request');
    await expect(tile.getByTestId('price')).toHaveCount(0);
    await expect(tile).not.toContainText('€');
  });

  test('grids have 3 columns on a desktop and 2 on a 390px phone', async ({ page }) => {
    const columns = async () => {
      const tops = await page
        .getByTestId('tile')
        .evaluateAll(tiles => tiles.slice(0, 4).map(t => Math.round(t.getBoundingClientRect().top)));
      return tops.filter(top => top === tops[0]).length;
    };
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${GALLERY}/c/pressed-flowers`);
    expect(await columns()).toBe(3);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${GALLERY}/c/pressed-flowers`);
    expect(await columns()).toBe(2);
  });

  test('search: title block, collections bar, sold work last', async ({ page, request }) => {
    await page.goto(`${GALLERY}/search`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('All work');
    await expect(page.getByTestId('collections-bar')).toBeVisible();
    const names = await tileNames(page);
    // Every sold original (Papaver rhoeas, Helleborus) comes after every available work.
    expect(names.slice(-2).sort()).toEqual(['Helleborus', 'Papaver rhoeas']);
    await expect(page.getByTestId('tile').last().getByTestId('sold')).toHaveText('Sold');
    expect(await productCalls(request)).toContain('/products?sort=newest&page=1&pageSize=24&soldLast=true');
  });

  test('"Available only" is in the URL: shareable, rendered on the server, and it toggles back', async ({ page, request }) => {
    await page.goto(`${GALLERY}/c/pressed-flowers`);
    await page.waitForLoadState('networkidle');
    await page.getByTestId('available-only').click();
    await expect(page).toHaveURL(/\/c\/pressed-flowers\?available=1$/);
    await expect.poll(() => tileNames(page)).toEqual(['Pulsatilla vulgaris', 'Eschscholzia californica']);
    await expect(page.getByTestId('available-only')).toHaveClass(/is-on/);

    const html = await (await request.get(`${GALLERY}/c/pressed-flowers?available=1`)).text();
    expect(html).toContain('Pulsatilla vulgaris');
    expect(html).not.toContain('Helleborus');

    await page.reload();
    expect(await tileNames(page)).toEqual(['Pulsatilla vulgaris', 'Eschscholzia californica']);
    await page.getByTestId('available-only').click();
    await expect(page).toHaveURL(/\/c\/pressed-flowers$/);
    await expect.poll(() => tileNames(page)).toHaveLength(4);
  });

  test('a sold original: "Sold", no buy box, size and year, its prints, more from its collection', async ({ page }) => {
    await page.goto(`${GALLERY}/p/helleborus`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Helleborus');
    await expect(page.getByTestId('gallery-product').getByTestId('sold').first()).toHaveText('Sold');
    await expect(page.getByTestId('add-to-cart')).toHaveCount(0);
    await expect(page.getByTestId('artwork-meta')).toHaveText('30×40 cm · 2025');
    await expect(page.getByTestId('description')).toContainText('handmade paper');
    // The size and year aren't repeated under Details; the code is.
    await expect(page.locator('.gbuy__details')).toContainText('RH-013');
    await expect(page.locator('.gbuy__details')).not.toContainText('Size');

    const prints = page.getByTestId('prints');
    await expect(prints.locator('.tile__name')).toHaveText(['Helleborus, print']);
    const more = await page.getByTestId('more').locator('.tile__name').allTextContents();
    expect(more).toEqual(['Pulsatilla vulgaris', 'Eschscholzia californica', 'Papaver rhoeas']);
  });

  test('prints link both ways: original → its print → "Print of" the original', async ({ page, request }) => {
    await page.goto(`${GALLERY}/p/helleborus`);
    await page
      .getByTestId('prints')
      .getByRole('link', { name: /Helleborus, print/ })
      .click();
    await expect(page).toHaveURL(`${GALLERY}/p/helleborus-print`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Helleborus, print');
    const printOf = page.getByTestId('print-of').getByRole('link');
    await expect(printOf).toHaveText('Print of Helleborus');
    await printOf.click();
    await expect(page).toHaveURL(`${GALLERY}/p/helleborus`);

    const calls = await productCalls(request);
    expect(calls).toContain('/products?field=original_code:RH-013&pageSize=12');
    expect(calls).toContain('/products?code=RH-013&pageSize=1');
    expect(calls).toContain('/products?category=prints&soldLast=true&pageSize=7');
  });

  test('an available original can be bought, without a quantity stepper', async ({ page }) => {
    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.gbuy__price')).toContainText('€120.00');
    await expect(page.getByRole('group', { name: 'Quantity' })).toHaveCount(0);
    await expect(page.locator('.ggallery__thumb')).toHaveCount(3);
    await page.getByTestId('add-to-cart').click();
    await expect(page.getByText('Added to your cart')).toBeVisible();
    await expect(page.getByTestId('add-to-cart')).toBeDisabled();
    await expect(page.getByTestId('cart-count')).toHaveText('1');
  });

  test("photos carry their own width and height; the boxes are --tile-ratio (square) and don't crop", async ({ page, request }) => {
    // Rendered on the server, so the browser reserves the space before any photo loads.
    const html = await (await request.get(`${GALLERY}/`)).text();
    const tileImg = (alt: string) => html.match(new RegExp(`<img[^>]*alt="${alt}"[^>]*>`))?.[0] ?? '';
    expect(tileImg('Eschscholzia californica')).toMatch(/width="400" height="267"/); // landscape 3:2
    expect(tileImg('Pulsatilla vulgaris')).toMatch(/width="400" height="500"/); // portrait 4:5
    // The hero is still the only high-priority image.
    expect(html.match(/<img[^>]*fetchpriority="high"[^>]*>/g)).toHaveLength(1);

    await page.goto(`${GALLERY}/p/eschscholzia-californica`);
    const main = page.locator('img.ggallery__main');
    await expect(main).toHaveAttribute('width', '800');
    await expect(main).toHaveAttribute('height', '533');
    await expect(main).toHaveCSS('object-fit', 'contain');
    // A square box no taller than min(80vh, 900px), centred in its column: no bands beside a square photo.
    const viewport = page.viewportSize()!;
    const fits = async () => {
      const box = (await main.boundingBox())!;
      const column = (await main.locator('..').boundingBox())!;
      expect(Math.abs(box.width - box.height)).toBeLessThan(2);
      expect(box.height).toBeLessThan(Math.min(viewport.height * 0.8, 900) + 1);
      expect(Math.abs(box.x - column.x - (column.x + column.width - box.x - box.width))).toBeLessThan(2);
      return box;
    };
    const loaded = await fits();
    expect(loaded.height).toBeGreaterThan(Math.min(viewport.height * 0.8, 900) - 2);
    // The box doesn't wait for the photo: the same size before it loads.
    const blocked = await page.context().newPage();
    await blocked.route('**/img/**', route => (route.request().resourceType() === 'image' ? undefined : route.continue()));
    await blocked.goto(`${GALLERY}/p/eschscholzia-californica`, { waitUntil: 'domcontentloaded' });
    const empty = (await blocked.locator('img.ggallery__main').boundingBox())!;
    expect(Math.round(empty.width)).toBe(Math.round(loaded.width));
    expect(Math.round(empty.height)).toBe(Math.round(loaded.height));
    await blocked.close();

    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await expect(page.locator('.ggallery__thumb img').first()).toHaveAttribute('height', '100');
    const tile = (await page.getByTestId('more').locator('.tile__photo').first().boundingBox())!;
    expect(Math.abs(tile.width - tile.height)).toBeLessThan(2);
  });

  test("hydration repeats none of the server's API calls, the related lists included", async ({ page, request }) => {
    await page.goto(`${GALLERY}/p/helleborus`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('prints')).toBeVisible();
    expect((await log(request)).filter(c => c.origin && c.method === 'GET')).toEqual([]);
  });

  test('pages load nothing but the store, its fonts and the API', async ({ page }) => {
    const urls = [
      ...(await requestsOf(page, `${GALLERY}/`)),
      ...(await requestsOf(page, `${GALLERY}/c/cyanotypes`)),
      ...(await requestsOf(page, `${GALLERY}/p/pulsatilla-vulgaris`)),
    ];
    const hosts = new Set(urls.map(u => new URL(u).origin));
    expect([...hosts].sort()).toEqual([GALLERY, MOCK]);
    const fonts = urls.filter(u => u.includes('/fonts/'));
    expect(fonts.length).toBeGreaterThan(0);
    expect(fonts.every(u => u.startsWith(`${GALLERY}/fonts/`) && u.endsWith('.woff2'))).toBe(true);
  });

  test('a content page renders; an image from a non-https address shows its alt text', async ({ page }) => {
    await page.goto(`${GALLERY}/pages/about`);
    await expect(page.getByTestId('page-body').getByRole('heading', { level: 1 })).toHaveText('About');
    await expect(page.getByTestId('page-body')).toContainText('The garden');
    await expect(page.getByTestId('page-body').locator('img')).toHaveCount(0);
  });

  test('a page the browser cannot load is not "Page not found": it says so and offers to try again', async ({ page, request }) => {
    // The API refuses the browser's origin (403 origin_not_allowed) but serves the store server, so the first page
    // renders and the next one, loaded in the browser, fails.
    await request.post(`${MOCK}/__test/config`, { data: { allowedOrigins: ['https://rosha.example'] } });
    await page.goto(`${GALLERY}/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pressed flowers from my own garden');
    await page.getByTestId('collections-bar').getByRole('link', { name: 'Pressed flowers' }).click();
    await expect(page.getByTestId('load-failed')).toBeVisible();
    await expect(page.getByTestId('not-found')).toHaveCount(0);
    // Once the API lets the browser in, "Try again" loads the page.
    await request.post(`${MOCK}/__test/config`, { data: { allowedOrigins: null } });
    await page.getByTestId('load-failed').getByRole('button').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pressed flowers');
  });
});

test.describe('default theme', () => {
  test('looks as before: no gallery markup, no fonts, no gallery-only API calls', async ({ page, request }) => {
    const urls = [
      ...(await requestsOf(page, `${DEFAULT}/`)),
      ...(await requestsOf(page, `${DEFAULT}/c/honey?available=1`)),
      ...(await requestsOf(page, `${DEFAULT}/p/raw-honey`)),
    ];
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'default');
    await expect(page.getByTestId('gallery-header')).toHaveCount(0);
    await expect(page.locator('.header')).toBeVisible();
    expect(urls.filter(u => u.includes('/fonts/'))).toEqual([]);
    // Square photos, cropped to fill, with their sizes from the API (800×800 here, as before).
    const main = page.locator('img.gallery__main');
    await expect(main).toHaveAttribute('width', '800');
    await expect(main).toHaveAttribute('height', '800');
    await expect(main).toHaveCSS('object-fit', 'cover');
    await expect(main).toHaveCSS('aspect-ratio', '1 / 1');

    const calls = await productCalls(request);
    expect(calls).toContain('/products?sort=newest&pageSize=12');
    expect(calls).toContain('/products?category=honey&sort=newest&page=1&pageSize=24');
    expect(calls.filter(c => /soldLast|available|code=|field=/.test(c))).toEqual([]);
    // GET /categories only from the pages that list them, not for the header.
    const categoryCalls = (await log(request)).filter(c => c.path === '/categories' && !c.origin);
    expect(categoryCalls).toHaveLength(2); // home, category page
  });
});
