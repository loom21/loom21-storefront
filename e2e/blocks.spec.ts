import { APIRequestContext, Page, expect, test } from '@playwright/test';

// The market theme's building blocks (loom21 docs/MARKET_PLAN.md, M3), with the bee shop (4100, no page cache) in the
// market theme: the compact-search header, the collections grid with counts from GET /products/facets, the newest 8,
// bordered cards with stock badges and sats, and the grid switch's columns. e2e/market.spec.ts has the market store
// itself; e2e/visual.spec.ts proves default, gallery and rosha unchanged.
const MOCK = 'http://localhost:5179';
const STORE = 'http://localhost:4100';

const config = (request: APIRequestContext, data: object) => request.post(`${MOCK}/__test/config`, { data });
const columns = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length);

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__test/reset`, { data: {} });
  // 4 products of the bee shop and 10 more: Honey 2 + 5, Candles 1 + 5, the hive inspection in none.
  await config(request, { theme: 'market', extraProducts: 10 });
});

test.describe('compact-search header', () => {
  test('the search form is in the server-rendered bar, with a label, and submits to /search without JavaScript', async ({
    browser,
    request,
  }) => {
    const html = await (await request.get(`${STORE}/`)).text();
    expect(html).toMatch(/<html[^>]* data-theme="market"/);
    expect(html).toContain('data-testid="search-header"');
    expect(html).toMatch(/<form[^>]*action="\/search"[^>]*method="get"/);
    expect(html).toMatch(/<label[^>]*for="header-q"/);

    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await page.goto(`${STORE}/`);
    const field = page.getByRole('searchbox', { name: 'Search products' });
    await expect(field).toBeVisible();
    await field.fill('candle');
    await field.press('Enter');
    await expect(page).toHaveURL(/\/search\?q=candle$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('candle');
    await context.close();
  });

  test('with JavaScript the form navigates in the app and keeps the text on the search page', async ({ page }) => {
    await page.goto(`${STORE}/`);
    const field = page.getByTestId('header-search').getByRole('searchbox');
    await field.fill('honey');
    await field.press('Enter');
    await expect(page).toHaveURL(/\/search\?q=honey$/);
    await expect(field).toHaveValue('honey');
  });

  test('/search has one search field: the header on a desktop, the page on a phone', async ({ page }) => {
    await page.goto(`${STORE}/search?q=honey`);
    await expect(page.getByTestId('header-search')).toBeVisible();
    await expect(page.getByTestId('page-search')).toBeHidden();
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.getByTestId('header-search')).toBeHidden();
    await expect(page.getByTestId('page-search')).toBeVisible();
    await expect(page.getByTestId('page-search').getByRole('searchbox')).toHaveValue('honey');
  });

  test('a search nothing matches: no empty filters, links to all products and the categories', async ({ page }) => {
    await page.goto(`${STORE}/search?q=zzzz`);
    await expect(page.getByText('Nothing matches “zzzz”.')).toBeVisible();
    await expect(page.getByTestId('filtered-catalog')).toHaveCount(0);
    const instead = page.getByTestId('search-instead');
    await expect(instead.getByRole('link')).toHaveText(['All products', 'Honey', 'Candles']);
    await instead.getByRole('link', { name: 'All products' }).click();
    await expect(page).toHaveURL(/\/search$/);
    await expect(page.getByTestId('filtered-catalog')).toBeVisible();
    await expect(page.getByTestId('bordered-card').first()).toBeVisible();

    // Nothing left by the filters is another matter: they stay, to be taken off.
    await page.goto(`${STORE}/search?q=honey&priceMin=9999`);
    await expect(page.getByText('No products match these filters.')).toBeVisible();
    await expect(page.getByTestId('clear-all')).toBeVisible();
    await expect(page.getByTestId('search-instead')).toHaveCount(0);
  });

  test('the collections menu lists every category and opens without JavaScript', async ({ page }) => {
    await page.goto(`${STORE}/`);
    const menu = page.getByTestId('collections-menu');
    await menu.locator('summary').click();
    await expect(menu.getByRole('link', { name: 'Honey' })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Candles' })).toBeVisible();
    await menu.getByRole('link', { name: 'Candles' }).click();
    await expect(page).toHaveURL(/\/c\/candles$/);
    // Closed again after the navigation.
    await expect.poll(() => menu.evaluate(d => (d as HTMLDetailsElement).open)).toBe(false);
  });

  test('below 900px a search icon opens the field and focuses it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${STORE}/`);
    await page.waitForLoadState('networkidle');
    const field = page.getByTestId('header-search').getByRole('searchbox');
    await expect(field).toBeHidden();
    const toggle = page.getByTestId('search-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(field).toBeVisible();
    await expect(field).toBeFocused();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    // The cart stays in the bar.
    await expect(page.getByTestId('cart-link')).toBeVisible();
  });

  test('a long shop name keeps the menu, search and cart icons in one row on a phone', async ({ page }) => {
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`${STORE}/`);
      await page.waitForLoadState('networkidle');
      await page.locator('.sheader__name').evaluate(el => (el.textContent = 'Greyfield Hardware & Home and Garden Supplies'));
      const middles = await page.locator('.sheader__menu, .sheader__open, .sheader__cart').evaluateAll(els =>
        els.map(el => {
          const box = el.getBoundingClientRect();
          return box.top + box.height / 2;
        }),
      );
      expect(middles).toHaveLength(3);
      expect(Math.max(...middles) - Math.min(...middles), `${width}px`).toBeLessThan(4);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px`).toBe(true);
    }
  });

  test('below 900px without JavaScript the icon is a link to the search page', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto(`${STORE}/`);
    await page.getByTestId('search-toggle').click();
    await expect(page).toHaveURL(/\/search$/);
    await context.close();
  });
});

test.describe('home', () => {
  test('a tile per category with its count from the facets, and a placeholder without a picture', async ({ page, request }) => {
    await config(request, { categoryPictures: { honey: `${MOCK}/img/honey/400/300.svg` } });
    await page.goto(`${STORE}/`);
    const tiles = page.getByTestId('collection-tile');
    await expect(tiles).toHaveCount(2);
    await expect(tiles.nth(0)).toContainText('Honey');
    await expect(tiles.nth(0).getByTestId('collection-count')).toHaveText('7 products');
    await expect(tiles.nth(0).locator('img')).toHaveAttribute('src', /\/img\/honey\//);
    await expect(tiles.nth(1).getByTestId('collection-count')).toHaveText('6 products');
    await expect(tiles.nth(1).getByTestId('tile-placeholder')).toBeVisible();
    await tiles.nth(1).click();
    await expect(page).toHaveURL(/\/c\/candles$/);
    const log = (await (await request.get(`${MOCK}/__test/log`)).json()) as { path: string }[];
    expect(log.some(entry => entry.path === '/products/facets')).toBe(true);
    expect(log.some(entry => entry.path.startsWith('/products?') && entry.path.includes('pageSize=8'))).toBe(true);
  });

  test('the newest 8, as bordered cards', async ({ page }) => {
    await page.goto(`${STORE}/`);
    const newest = page.locator('section').filter({ has: page.getByRole('heading', { name: 'New in' }) });
    const cards = newest.getByTestId('bordered-card');
    await expect(cards).toHaveCount(8);
    await expect(cards.first()).toContainText('Extra product 10');
  });

  test("a default store's home makes no facets call and keeps its 12", async ({ page, request }) => {
    await config(request, { theme: 'default' });
    await page.goto(`${STORE}/`);
    await expect(page.getByTestId('collection-tile')).toHaveCount(0);
    await expect(page.locator('.grid .card')).toHaveCount(12);
    await expect(page.getByTestId('bordered-card')).toHaveCount(0);
    const log = (await (await request.get(`${MOCK}/__test/log`)).json()) as { path: string }[];
    expect(log.some(entry => entry.path.startsWith('/products/facets'))).toBe(false);
  });
});

test.describe('bordered card', () => {
  test('photo, name on 2 lines at most, price with sats, and a stock badge by availability', async ({ page }) => {
    await page.goto(`${STORE}/c/honey`);
    const card = (name: string) => page.getByTestId('bordered-card').filter({ hasText: name });
    // Honey has the extras with an even index: product 1 (stock 0), 3 (stock 8) and 5 (stock 2).
    await expect(card('Extra product 1 ').getByTestId('stock-badge')).toHaveText('Sold out');
    await expect(card('Extra product 5 ').getByTestId('stock-badge')).toHaveText('Low stock');
    await expect(card('Extra product 3 ').getByTestId('stock-badge')).toHaveText('In stock');
    await expect(card('Raw Honey').getByTestId('card-price')).toContainText('sats');
    const name = card('Extra product 3 ').locator('.bcard__name');
    const { lines, clamp } = await name.evaluate(el => {
      const style = getComputedStyle(el);
      return { lines: Math.round(el.getBoundingClientRect().height / parseFloat(style.lineHeight)), clamp: style.webkitLineClamp };
    });
    expect(clamp).toBe('2');
    expect(lines).toBeLessThanOrEqual(2);
    await expect(card('Extra product 3 ').locator('img')).toHaveCSS('object-fit', 'contain');
    await expect(card('Extra product 3 ')).toHaveCSS('border-top-width', '1px');
  });

  test('a service has no badge, and (with canQuickAdd) the quick-add button of M4 (e2e/filters.spec.ts)', async ({ page }) => {
    await page.goto(`${STORE}/search?q=hive`);
    const card = page.getByTestId('bordered-card').filter({ hasText: 'Hive inspection' });
    await expect(card).toBeVisible();
    await expect(card.getByTestId('stock-badge')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add Hive inspection to the cart' })).toBeVisible();
  });

  test('in Bulgarian', async ({ page }) => {
    // The Bulgarian bee shop in hosted mode (no page cache); its language comes from the host lookup.
    await page.goto('http://pchelin.localhost:4102/c/honey');
    const badges = page.getByTestId('stock-badge');
    await expect(badges.filter({ hasText: 'Изчерпано' }).first()).toBeVisible();
    await expect(badges.filter({ hasText: 'Малко количество' }).first()).toBeVisible();
    await expect(badges.filter({ hasText: 'Налично' }).first()).toBeVisible();
  });
});

test.describe('grid switch', () => {
  test('4 columns on a desktop, 3 on a tablet, 2 on a phone; compact gap', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${STORE}/c/honey`);
    const grid = page.locator('.grid--cols');
    await expect(grid).toHaveClass(/grid--compact/);
    expect(await columns(page, '.grid--cols')).toBe(4);
    await expect(grid).toHaveCSS('column-gap', '12px');
    // The variable StoreConfig sets from the switch: 5 is a desktop value too.
    await page.evaluate(() => document.documentElement.style.setProperty('--grid-desktop', '5'));
    expect(await columns(page, '.grid--cols')).toBe(5);
    await page.setViewportSize({ width: 800, height: 900 });
    expect(await columns(page, '.grid--cols')).toBe(3);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await columns(page, '.grid--cols')).toBe(2);
    await expect(grid).toHaveCSS('column-gap', '8px');
  });

  test("the default theme's grid keeps filling columns of at least 200px", async ({ page, request }) => {
    await config(request, { theme: 'default' });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${STORE}/c/honey`);
    await expect(page.locator('.grid--cols')).toHaveCount(0);
    await expect(page.locator('html')).not.toHaveAttribute('style', /--grid-desktop/);
  });
});

test('bordered cards in a row are equally tall, sold out (no Add button) or not', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${STORE}/c/honey`);
  const cards = await page.getByTestId('bordered-card').evaluateAll(els =>
    els.map(el => {
      const box = el.getBoundingClientRect();
      return { top: Math.round(box.top), height: Math.round(box.height), soldOut: !!el.textContent?.includes('Sold out') };
    }),
  );
  const row = cards.filter(c => c.top === cards[0].top);
  expect(new Set(row.map(c => c.soldOut)).size).toBe(2);
  expect(new Set(row.map(c => c.height)).size).toBe(1);
});
