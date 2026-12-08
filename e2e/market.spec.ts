import { APIRequestContext, Page, expect, test } from '@playwright/test';

// The market theme (loom21 docs/MARKET_PLAN.md, M5) on its own store: 4106, key l21_pk_live_market, no page cache. The
// mock gives it the bee shop's catalogue with 116 more products (120 in all: Honey 60, Candles 59 and the hive
// inspection), brands and the size, colour and material filters on, and photos from the mock itself. The building blocks
// themselves are e2e/blocks.spec.ts's and e2e/filters.spec.ts's (the bee shop in this theme); here, the theme as a
// merchant gets it: its look, its settings, its columns, a catalogue that pages by 24 or 48, and the phone buy bar.
const MOCK = 'http://localhost:5179';
const STORE = 'http://localhost:4106';

const config = (request: APIRequestContext, data: object) => request.post(`${MOCK}/__test/config`, { data });
const columns = (page: Page) =>
  page
    .locator('.grid--cols')
    .first()
    .evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length);
const css = (page: Page, selector: string, property: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el, p) => getComputedStyle(el).getPropertyValue(p).trim(), property);

test.beforeEach(async ({ request, page }) => {
  await request.post(`${MOCK}/__test/reset`, { data: {} });
  await page.setViewportSize({ width: 1280, height: 900 });
});

test.describe('market store', () => {
  test('the server renders the market theme with its own stylesheet and nothing but Inter', async ({ page, request }) => {
    const html = await (await request.get(`${STORE}/`)).text();
    expect(html).toMatch(/<html[^>]* data-theme="market"/);
    expect(html).toMatch(/<html[^>]* data-tile-ratio="1\/1"/);
    expect(html).toMatch(/<link[^>]*href="\/theme-market\.css[^"]*"/);
    expect(html).not.toMatch(/<link[^>]*theme-default\.css/);
    expect(html).toContain('data-testid="search-header"');

    const requests: string[] = [];
    page.on('request', r => requests.push(r.url()));
    await page.goto(`${STORE}/`);
    await page.waitForLoadState('networkidle');
    // Nothing from anywhere else, and no font but Inter.
    expect(requests.filter(url => !url.startsWith('http://localhost:'))).toEqual([]);
    const fonts = requests.filter(url => url.endsWith('.woff2'));
    expect(fonts.length).toBeGreaterThan(0);
    for (const font of fonts) expect(font).toMatch(/\/fonts\/inter-/);
    expect(await css(page, 'body', 'font-family')).toMatch(/^Inter/);
    // The default teal accent, white page, 8px corners.
    expect(await css(page, 'html', '--accent')).toBe('#0f766e');
    expect(await css(page, 'html', 'background-color')).toBe('rgb(255, 255, 255)');
    await expect(page.getByTestId('bordered-card').first()).toHaveCSS('border-radius', '8px');
  });

  test('home: a tile per collection with its count, the newest 8, then 12 in stock', async ({ page }) => {
    await page.goto(`${STORE}/`);
    const tiles = page.getByTestId('collection-tile');
    await expect(tiles).toHaveCount(2);
    await expect(tiles.nth(0).getByTestId('collection-count')).toHaveText('60 products');
    await expect(tiles.nth(1).getByTestId('collection-count')).toHaveText('59 products');
    await expect(tiles.nth(0).locator('img')).toHaveAttribute('src', /\/img\/honey\//);

    const newest = page.locator('section').filter({ has: page.getByRole('heading', { name: 'New in' }) });
    await expect(newest.getByTestId('bordered-card')).toHaveCount(8);
    await expect(newest.getByTestId('bordered-card').first()).toContainText('Extra product 116');

    const available = page.getByTestId('available-grid');
    await expect(available.getByRole('heading', { name: 'Available now' })).toBeVisible();
    await expect(available.getByTestId('bordered-card')).toHaveCount(12);
    await expect(available.getByTestId('stock-badge').filter({ hasText: 'Sold out' })).toHaveCount(0);
    await available.getByRole('link', { name: 'All products →' }).click();
    await expect(page).toHaveURL(/\/search\?available=1$/);
    await expect(page.getByTestId('filter-chips')).toContainText('In stock only');
  });

  test('a collection pages by 24, or by 48 from the Per page choice, kept in the URL', async ({ page }) => {
    await page.goto(`${STORE}/c/honey`);
    await expect(page.getByTestId('count')).toHaveText('60 products');
    await expect(page.getByTestId('bordered-card')).toHaveCount(24);
    await page.getByTestId('per-page').selectOption('48');
    await expect(page).toHaveURL(/\/c\/honey\?pageSize=48$/);
    await expect(page.getByTestId('bordered-card')).toHaveCount(48);
    await expect(page.getByText('Page 1 of 2')).toBeVisible();
    // The filters keep it, and start again at page 1.
    await page.getByTestId('filters-sidebar').getByRole('checkbox', { name: 'In stock only' }).check();
    await expect(page).toHaveURL(/pageSize=48/);
    await expect(page).toHaveURL(/available=1/);

    // Rendered on the server too; any other size is 24.
    const html = await (await page.request.get(`${STORE}/c/honey?pageSize=48`)).text();
    expect(html.match(/data-testid="bordered-card"/g)?.length).toBe(48);
    const odd = await (await page.request.get(`${STORE}/c/honey?pageSize=100`)).text();
    expect(odd.match(/data-testid="bordered-card"/g)?.length).toBe(24);
  });

  test('filters, chips and quick-add on the 120-product catalogue', async ({ page }) => {
    await page.goto(`${STORE}/c/candles`);
    const sidebar = page.getByTestId('filters-sidebar');
    await sidebar.getByRole('checkbox', { name: /^Acme/ }).check();
    await expect(page).toHaveURL(/brand=acme/);
    await sidebar.getByTestId('filter-field-size').getByRole('checkbox', { name: /^M/ }).check();
    await expect(page).toHaveURL(/f\.size=M/);
    await expect(page.getByTestId('filter-chips').getByRole('link')).toHaveText(['Acme ×', 'Size: M ×']);
    const count = Number((await page.getByTestId('count').textContent())?.match(/\d+/)?.[0]);
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(59);

    const add = page.getByTestId('quick-add').first();
    await add.click();
    await expect(page.getByTestId('toast')).toContainText('Added to your cart');
    await expect(page.getByTestId('cart-count')).toHaveText('1');
  });

  test('2 columns on a phone, 3 on a tablet, 4 on a desktop and 5 from 1440px', async ({ page }) => {
    await page.goto(`${STORE}/c/honey`);
    await expect(page.locator('.grid--cols')).toHaveClass(/grid--compact/);
    expect(await columns(page)).toBe(4);
    await page.setViewportSize({ width: 1500, height: 900 });
    expect(await columns(page)).toBe(5);
    await page.setViewportSize({ width: 800, height: 900 });
    expect(await columns(page)).toBe(3);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await columns(page)).toBe(2);
  });

  test('its settings: comfortable grid, no sats on cards, portrait photos, a merchant accent', async ({ page, request }) => {
    await config(request, {
      themeSettings: { gridDensity: 'comfortable', showSatsInGrid: false, tileRatio: '4/5', accent: '#7a1f2b' },
    });
    await page.goto(`${STORE}/c/honey`);
    const grid = page.locator('.grid--cols');
    await expect(grid).not.toHaveClass(/grid--compact/);
    await expect(grid).toHaveCSS('column-gap', '24px');
    await expect(page.getByTestId('card-price').first()).not.toContainText('sats');
    await expect(page.locator('html')).toHaveAttribute('data-tile-ratio', '4/5');
    const box = await page.locator('.bcard__photo').first().boundingBox();
    expect(box!.width / box!.height).toBeCloseTo(0.8, 1);
    expect(await css(page, 'html', '--accent')).toBe('#7a1f2b');
    // The derived roles (as the gallery's): a deeper button hover.
    expect(await css(page, 'html', '--store-accent-deep')).toContain('#7a1f2b');

    // The defaults: compact, sats, square.
    await config(request, { themeSettings: {} });
    await page.goto(`${STORE}/c/honey`);
    await expect(grid).toHaveClass(/grid--compact/);
    await expect(page.getByTestId('card-price').first()).toContainText('sats');
  });

  test('dark mode follows the device unless colorScheme is light', async ({ page, request }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(`${STORE}/`);
    expect(await css(page, 'html', 'background-color')).toBe('rgb(17, 19, 22)');
    await config(request, { themeSettings: { colorScheme: 'light' } });
    await page.goto(`${STORE}/`);
    await expect(page.locator('html')).toHaveAttribute('data-scheme', 'light');
    expect(await css(page, 'html', 'background-color')).toBe('rgb(255, 255, 255)');
  });

  test('on a phone the product page has the buy bar once the main button has scrolled away', async ({ page }) => {
    // A short screen, so the page scrolls the main button away under the header.
    await page.setViewportSize({ width: 390, height: 500 });
    await page.goto(`${STORE}/p/raw-honey`);
    await page.waitForLoadState('networkidle');
    const bar = page.getByTestId('buy-bar');
    await expect(bar).toBeAttached();
    await expect(bar).not.toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(bar).toBeInViewport();
    await bar.getByRole('button', { name: 'Add to cart' }).click();
    await expect(page.getByTestId('cart-count')).toHaveText('1');
    // Not on a desktop.
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(bar).toBeHidden();
  });

  test('the default theme has no buy bar, per-page choice or available grid', async ({ page, request }) => {
    // The bee shop (4100) in the default theme, as before.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('http://localhost:4100/p/raw-honey');
    await expect(page.getByTestId('buy-bar')).toHaveCount(0);
    await page.goto('http://localhost:4100/c/honey');
    await expect(page.getByTestId('per-page')).toHaveCount(0);
    await page.goto('http://localhost:4100/');
    await expect(page.getByTestId('available-grid')).toHaveCount(0);
    const log = (await (await request.get(`${MOCK}/__test/log`)).json()) as { path: string }[];
    expect(log.some(e => e.path.includes('available=true') && e.path.includes('pageSize=12'))).toBe(false);
  });
});
