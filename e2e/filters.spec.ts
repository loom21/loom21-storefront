import { APIRequestContext, Page, expect, test } from '@playwright/test';

// The filters sidebar and quick-add (loom21 docs/MARKET_PLAN.md, M4), shown by the market theme (collectionFilters
// sidebar, cardAction quick-add) on the bee shop (4100, no page cache); e2e/market.spec.ts has the market store itself.
// With 20 extra products, Honey holds Raw Honey and the extras with an even index i (product i+1): brand Acme when
// floor(i/2) is even, else Hive & Co; size S when i % 4 is 0, else L; stock 0, 2 and 8 by i % 3; price (5 + i) × 1.2
// with VAT (and a second base honey product). So Acme + S in Honey is products 1, 5, 9, 13 and 17, and from €20 only 13 and 17.
const MOCK = 'http://localhost:5179';
const STORE = 'http://localhost:4100';
const SETUP = { theme: 'market', extraProducts: 20, showBrands: true, filterableFields: ['size', 'color'] };

const config = (request: APIRequestContext, data: object) => request.post(`${MOCK}/__test/config`, { data });
const sidebar = (page: Page) => page.getByTestId('filters-sidebar');
const chips = (page: Page) => page.getByTestId('filter-chips').getByRole('link');
const count = (page: Page) => page.getByTestId('count');

test.beforeEach(async ({ request, page }) => {
  await request.post(`${MOCK}/__test/reset`, { data: {} });
  await config(request, SETUP);
  await page.setViewportSize({ width: 1280, height: 900 });
});

test.describe('filters sidebar', () => {
  test('price, brand and a field narrow the list, keep the scroll and live in the URL', async ({ page }) => {
    await page.goto(`${STORE}/c/honey`);
    await expect(count(page)).toHaveText('12 products');
    await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));

    await sidebar(page).getByRole('checkbox', { name: 'Acme' }).check();
    await expect(page).toHaveURL(/\/c\/honey\?brand=acme$/);
    await expect(count(page)).toHaveText('5 products');

    await page.evaluate(() => window.scrollTo(0, 200));
    await sidebar(page).getByTestId('filter-field-size').getByRole('checkbox', { name: 'S' }).check();
    await expect(page).toHaveURL(/f\.size=S/);
    await expect(count(page)).toHaveText('5 products');
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);

    await sidebar(page).getByLabel('From').fill('20');
    await sidebar(page).getByRole('button', { name: 'Apply' }).click();
    await expect(page).toHaveURL(/priceMin=20/);
    await expect(count(page)).toHaveText('2 products');
    await expect(page.getByTestId('bordered-card')).toHaveText([/Extra product 17 /, /Extra product 13 /]);
    // No full reload: the page's own state survived every change.
    expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);

    // The facets are counted with the other filters (a brand's own left out): Acme 2, Hive & Co has no size S.
    await expect(sidebar(page).getByRole('checkbox', { name: 'Acme (2)' })).toBeChecked();
    await expect(sidebar(page).getByRole('checkbox', { name: /Hive/ })).toHaveCount(0);
    const log = (await (await page.request.get(`${MOCK}/__test/log`)).json()) as { path: string }[];
    expect(log.some(e => e.path.startsWith('/products/facets?') && e.path.includes('brand=acme') && e.path.includes('f.size=S'))).toBe(
      true,
    );
  });

  test('a tick takes along a price typed but not applied', async ({ page }) => {
    await page.goto(`${STORE}/c/honey`);
    await expect(count(page)).toHaveText('12 products');
    await sidebar(page).getByLabel('From').fill('20');
    await sidebar(page).getByRole('checkbox', { name: 'Acme' }).check();
    await expect(page).toHaveURL(/priceMin=20/);
    await expect(page).toHaveURL(/brand=acme/);
    // And a chip taken off takes its price out of the field: the next tick doesn't bring it back.
    await chips(page).filter({ hasText: '20' }).click();
    await expect(page).not.toHaveURL(/priceMin/);
    await sidebar(page).getByRole('checkbox', { name: 'Acme' }).uncheck();
    await expect(page).not.toHaveURL(/brand/);
    await expect(page).not.toHaveURL(/priceMin/);
    await expect(count(page)).toHaveText('12 products');
  });

  for (const name of ['цвят', 'цвят=рамка'])
    test(`a field named ${name} filters the list, from a tick and from a link`, async ({ page, request }) => {
      await config(request, { ...SETUP, colorField: name, filterableFields: ['size', name] });
      await page.goto(`${STORE}/c/honey`);
      await expect(count(page)).toHaveText('12 products');
      await sidebar(page).getByRole('checkbox', { name: 'Amber' }).check();
      await expect(chips(page)).toHaveText(['Colour: Amber ×']);
      await expect(count(page)).toHaveText('3 products');
      expect([...new URL(page.url()).searchParams]).toEqual([[`f.${name}`, 'Amber']]);

      // The same address opened afresh, rendered on the server.
      const html = await (await request.get(page.url())).text();
      expect(html).toContain('Colour: Amber');
      await page.reload();
      await expect(count(page)).toHaveText('3 products');
      await expect(sidebar(page).getByRole('checkbox', { name: 'Amber' })).toBeChecked();
      await chips(page).first().click();
      await expect(count(page)).toHaveText('12 products');
    });

  test('chips with ×, and Clear all, take filters off', async ({ page }) => {
    await page.goto(`${STORE}/c/honey?brand=acme&f.size=S&priceMin=20&available=1`);
    await expect(chips(page)).toHaveText(['From €20.00 ×', 'In stock only ×', 'Acme ×', 'Size: S ×']);
    await expect(chips(page).nth(2)).toHaveAttribute('aria-label', 'Remove filter: Acme');
    await chips(page).nth(2).click();
    await expect(page).toHaveURL(/\/c\/honey\?f\.size=S&priceMin=20&available=1$/);
    await expect(chips(page)).toHaveCount(3);
    await expect(sidebar(page).getByRole('checkbox', { name: 'Acme' })).not.toBeChecked();
    await page.getByTestId('clear-all').click();
    await expect(page).toHaveURL(/\/c\/honey$/);
    await expect(page.getByTestId('filter-chips')).toHaveCount(0);
    await expect(count(page)).toHaveText('12 products');
  });

  test('the sort and the other query parameters survive a filter; a filter starts again at page 1', async ({ page }) => {
    await page.goto(`${STORE}/search?q=extra&sort=name&page=2`);
    await sidebar(page).getByRole('checkbox', { name: 'In stock only' }).check();
    await expect(page).toHaveURL(/\/search\?q=extra&sort=name&available=1$/);
  });

  test('on /search the categories are a filter, and a field shows 6 values, the rest behind Show more', async ({ page }) => {
    await page.goto(`${STORE}/search?q=extra`);
    await sidebar(page)
      .getByRole('link', { name: /^Candles/ })
      .click();
    await expect(page).toHaveURL(/\/search\?q=extra&category=candles$/);
    await expect(chips(page)).toHaveText(['Candles ×']);
    await sidebar(page).getByRole('link', { name: 'All categories' }).click();
    await expect(page).toHaveURL(/\/search\?q=extra$/);

    const colours = sidebar(page).getByTestId('filter-field-color');
    await expect(colours.locator('input[type="checkbox"]')).toHaveCount(8);
    await expect(colours.getByRole('checkbox')).toHaveCount(6);
    await expect(colours.locator('input[value="Yellow"]')).toBeHidden();
    await colours.getByText('Show 2 more').click();
    await colours.getByRole('checkbox', { name: 'Yellow' }).check();
    await expect(page).toHaveURL(/f\.color=Yellow/);
    await expect(chips(page)).toHaveText(['Colour: Yellow ×']);
    // A chosen value behind Show more keeps it open.
    await page.reload();
    await expect(colours.getByRole('checkbox', { name: 'Yellow' })).toBeVisible();
  });

  test('a filtered page is noindex,follow with its canonical on the collection; the sitemap stays unfiltered', async ({
    page,
    request,
  }) => {
    const filtered = await (await request.get(`${STORE}/c/honey?brand=acme&page=2`)).text();
    expect(filtered).toContain('<meta name="robots" content="noindex,follow">');
    expect(filtered).toContain(`<link rel="canonical" href="${STORE}/c/honey">`);

    const plain = await (await request.get(`${STORE}/c/honey`)).text();
    expect(plain).not.toContain('name="robots"');
    expect(plain).toContain(`<link rel="canonical" href="${STORE}/c/honey">`);

    // The same in the browser after an in-app change.
    await page.goto(`${STORE}/c/honey`);
    await sidebar(page).getByRole('checkbox', { name: 'In stock only' }).check();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex,follow');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${STORE}/c/honey`);

    const sitemap = await (await request.get(`${STORE}/sitemap.xml`)).text();
    expect(sitemap).toContain(`${STORE}/c/honey</loc>`);
    expect(sitemap).not.toMatch(/<loc>[^<]*\?/);
  });

  test('Clear all empties a price that was typed but not applied', async ({ page }) => {
    await page.goto(`${STORE}/c/honey`);
    await page.waitForLoadState('networkidle');
    const side = sidebar(page);
    await side.getByLabel('From').fill('50');
    await side.getByLabel('To', { exact: true }).fill('60');
    await side.getByRole('checkbox', { name: 'Acme' }).check();
    await expect(chips(page)).toHaveText(['Acme ×']);
    // Another filter leaves what is being typed.
    await expect(side.getByLabel('From')).toHaveValue('50');
    await page.getByTestId('clear-all').click();
    await expect(chips(page)).toHaveCount(0);
    await expect(side.getByLabel('From')).toHaveValue('');
    await expect(side.getByLabel('To', { exact: true })).toHaveValue('');
  });

  test('without JavaScript the form is a GET that the server renders, and the chips are links', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await page.goto(`${STORE}/c/honey?sort=name`);
    const side = sidebar(page);
    await side.getByRole('checkbox', { name: 'Acme' }).check();
    await side.getByTestId('filter-field-size').getByRole('checkbox', { name: 'S' }).check();
    await side.getByLabel('From').fill('20');
    await side.getByRole('button', { name: 'Apply' }).click();
    // The form's fields in order: the kept sort, both prices (To empty), the boxes ticked.
    await expect(page).toHaveURL(/\/c\/honey\?sort=name&priceMin=20&priceMax=&brand=acme&f\.size=S$/);
    await expect(count(page)).toHaveText('2 products');
    await expect(side.getByRole('checkbox', { name: 'Acme' })).toBeChecked();
    await expect(chips(page)).toHaveText(['From €20.00 ×', 'Acme ×', 'Size: S ×']);
    await chips(page).nth(1).click();
    await expect(page).toHaveURL(/\/c\/honey\?sort=name&priceMin=20&f\.size=S$/);
    await expect(chips(page)).toHaveText(['From €20.00 ×', 'Size: S ×']);
    await expect(side.getByRole('checkbox', { name: 'Acme' })).not.toBeChecked();
    // On a phone the filters are on the page (no sheet without JavaScript), and quick-add is a link to the product.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(side).toBeVisible();
    await expect(page.getByTestId('filters-open')).toHaveCount(0);
    await expect(page.getByTestId('quick-add').first()).toHaveAttribute('href', /^\/p\/extra-\d+$/);
    await context.close();
  });

  // By turn, so Honey has the first and the third: 5 products each, the only ones with a size.
  const COMMAS = { ...SETUP, sizes: ['1,5 kg', '1', 'S\\M, 5 kg', '5 kg'] };

  test('a value with a comma (or a backslash) is one value: counted, one chip, also after a reload and with a second one', async ({
    page,
    request,
  }) => {
    await config(request, COMMAS);
    await page.goto(`${STORE}/c/honey`);
    const sizes = sidebar(page).getByTestId('filter-field-size');
    await sizes.getByRole('checkbox', { name: '1,5 kg (5)' }).check();
    await expect(chips(page)).toHaveText(['Size: 1,5 kg ×']);
    await expect(count(page)).toHaveText('5 products');

    await page.reload();
    await expect(chips(page)).toHaveText(['Size: 1,5 kg ×']);
    await expect(count(page)).toHaveText('5 products');
    await expect(sizes.getByRole('checkbox', { name: '1,5 kg (5)' })).toBeChecked();

    await sizes.getByRole('checkbox', { name: 'S\\M, 5 kg (5)' }).check();
    await expect(chips(page)).toHaveText(['Size: 1,5 kg ×', 'Size: S\\M, 5 kg ×']);
    await expect(count(page)).toHaveText('10 products');
    await page.reload();
    await expect(chips(page)).toHaveText(['Size: 1,5 kg ×', 'Size: S\\M, 5 kg ×']);
    await expect(count(page)).toHaveText('10 products');

    await chips(page).first().click();
    await expect(chips(page)).toHaveText(['Size: S\\M, 5 kg ×']);
    await expect(count(page)).toHaveText('5 products');
  });

  test('a value with a comma, without JavaScript: the form and the chips keep it whole', async ({ browser, request }) => {
    await config(request, COMMAS);
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await page.goto(`${STORE}/c/honey`);
    const sizes = sidebar(page).getByTestId('filter-field-size');
    await sizes.getByRole('checkbox', { name: '1,5 kg' }).check();
    await sizes.getByRole('checkbox', { name: 'S\\M, 5 kg' }).check();
    await sidebar(page).getByRole('button', { name: 'Apply' }).click();
    await expect(chips(page)).toHaveText(['Size: 1,5 kg ×', 'Size: S\\M, 5 kg ×']);
    await expect(count(page)).toHaveText('10 products');
    await expect(sizes.getByRole('checkbox', { name: '1,5 kg' })).toBeChecked();
    await chips(page).last().click();
    await expect(chips(page)).toHaveText(['Size: 1,5 kg ×']);
    await expect(count(page)).toHaveText('5 products');
    await context.close();
  });

  test('a shared link with a brand or field the store no longer offers still opens, without them', async ({ page, request }) => {
    await config(request, { ...SETUP, showBrands: false, filterableFields: [] });
    await page.goto(`${STORE}/c/honey?brand=acme&f.size=S&priceMin=20`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Honey');
    await expect(chips(page)).toHaveText(['From €20.00 ×']);
    await expect(sidebar(page).getByText('Brands')).toHaveCount(0);
  });

  test('below 1024px a "Filters (n)" button opens the same filters in a bottom sheet; focus returns to it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${STORE}/c/honey?brand=acme`);
    await expect(sidebar(page)).toBeHidden();
    const open = page.getByTestId('filters-open');
    await expect(open).toHaveText('Filters (1)');
    await open.focus();
    await page.keyboard.press('Enter');
    const sheet = page.getByRole('dialog', { name: 'Filters' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Close' })).toBeFocused();
    await expect(open).toHaveAttribute('aria-expanded', 'true');

    // A choice applies at once behind the sheet; the sheet stays, its button counts the products.
    await sheet.getByRole('checkbox', { name: 'Hive & Co' }).check();
    await expect(page).toHaveURL(/brand=acme,hive-co/);
    await expect(sheet.getByTestId('sheet-show')).toHaveText('Show 10 products');
    await expect(sheet.getByRole('checkbox', { name: 'Hive & Co' })).toBeFocused();
    await sheet.getByTestId('sheet-show').click();
    await expect(sheet).toBeHidden();
    await expect(open).toBeFocused();
    await expect(open).toHaveText('Filters (2)');

    // Clear empties the filters; Escape closes and gives the focus back too.
    await open.click();
    await sheet.getByTestId('sheet-clear').click();
    await expect(page).toHaveURL(/\/c\/honey$/);
    await expect(sheet.getByTestId('sheet-show')).toHaveText('Show 12 products');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(open).toBeFocused();
    await expect(open).toHaveText('Filters');
  });

  test('the sidebar is keyboard-usable: Tab reaches each control in order, Space ticks a box', async ({ page }) => {
    await page.goto(`${STORE}/c/honey`);
    await sidebar(page)
      .getByRole('link', { name: /^Honey/ })
      .focus();
    await expect(sidebar(page).getByRole('link', { name: /^Honey/ })).toHaveAttribute('aria-current', 'page');
    await page.keyboard.press('Tab'); // Candles
    await page.keyboard.press('Tab'); // From
    await expect(sidebar(page).getByLabel('From')).toBeFocused();
    await page.keyboard.type('30');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/priceMin=30/);
    await sidebar(page).getByRole('checkbox', { name: 'In stock only' }).focus();
    await page.keyboard.press('Space');
    await expect(page).toHaveURL(/available=1/);
    // The list's status line tells a screen reader how many are left.
    await expect(page.getByRole('status').filter({ hasText: /products?$/ })).toHaveText(/\d+ products?/);
  });

  test('in Bulgarian', async ({ page }) => {
    await page.goto('http://pchelin.localhost:4102/c/honey?brand=acme');
    await expect(sidebar(page).getByRole('heading', { name: 'Филтри' })).toBeVisible();
    await expect(page.getByTestId('clear-all')).toHaveText('Изчисти всички');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('filters-open')).toHaveText('Филтри (1)');
  });

  test("a default store's collection has no sidebar and asks no facets", async ({ page, request }) => {
    await config(request, { ...SETUP, theme: 'default' });
    await page.goto(`${STORE}/c/honey?brand=acme`);
    await expect(page.getByTestId('filtered-catalog')).toHaveCount(0);
    await expect(page.getByTestId('quick-add')).toHaveCount(0);
    const log = (await (await request.get(`${MOCK}/__test/log`)).json()) as { path: string }[];
    expect(log.some(e => e.path.startsWith('/products/facets'))).toBe(false);
    expect(log.some(e => e.path.startsWith('/products?') && e.path.includes('brand='))).toBe(false);
  });
});

test.describe('quick-add', () => {
  const add = (page: Page, n: number) =>
    page.getByRole('button', { name: `Add Extra product ${n} with a name long enough to need two lines to the cart` });

  test('adds one to the cart, updates the header count and says so politely, with a link to the cart', async ({ page }) => {
    await page.goto(`${STORE}/c/honey`);
    const region = page.getByTestId('toast-region');
    await expect(region).toHaveAttribute('aria-live', 'polite');
    await add(page, 17).click();
    await expect(page.getByTestId('toast')).toContainText('Added to your cart');
    await expect(page.getByTestId('cart-count')).toHaveText('1');
    await expect(page.getByTestId('toast-link')).toHaveText('View cart');
    await page.getByTestId('toast-link').click();
    await expect(page).toHaveURL(/\/cart$/);
    await expect(page.getByText('Extra product 17', { exact: false })).toBeVisible();
  });

  test('only on cards with canQuickAdd: not on sold-out products', async ({ page }) => {
    await page.goto(`${STORE}/c/honey`);
    const card = (n: number) => page.locator('app-bordered-card').filter({ hasText: `Extra product ${n} ` });
    await expect(card(19).getByTestId('stock-badge')).toHaveText('Sold out');
    await expect(card(19).getByTestId('quick-add')).toHaveCount(0);
    await expect(card(17).getByTestId('quick-add')).toBeVisible();
    await expect(card(15).getByTestId('quick-add')).toBeVisible();
  });

  test('explains a failure and offers the product page: sold out since the page loaded, or all already in the cart', async ({
    page,
    request,
  }) => {
    await page.goto(`${STORE}/c/honey`);
    // Product 17 has 2 in stock: two can be added, the third can't.
    await add(page, 17).click();
    await expect(page.getByTestId('cart-count')).toHaveText('1');
    await add(page, 17).click();
    await expect(page.getByTestId('cart-count')).toHaveText('2');
    await add(page, 17).click();
    await expect(page.getByTestId('toast')).toContainText('Your cart already holds all that are available.');
    await expect(page.getByTestId('toast-link')).toHaveText('See the product');
    await expect(page.getByTestId('toast-link')).toHaveAttribute('href', '/p/extra-17');
    await expect(page.getByTestId('cart-count')).toHaveText('2');

    // Product 15 (i = 14, id 214) sells out after the page was rendered.
    await config(request, { ...SETUP, stock: { 214: 0 } });
    await add(page, 15).click();
    await expect(page.getByTestId('toast')).toContainText('Sorry, this product has just sold out.');
    await expect(page.getByTestId('toast-link')).toHaveAttribute('href', '/p/extra-15');
    await expect(page.getByTestId('cart-count')).toHaveText('2');
  });

  test("counts what the buyer's own open checkout holds as theirs", async ({ page, request }) => {
    await config(request, { ...SETUP, stock: { 216: 3 } });
    await page.goto(`${STORE}/c/honey`);
    await add(page, 17).click();
    await expect(page.getByTestId('cart-count')).toHaveText('1');
    await add(page, 17).click();
    await expect(page.getByTestId('cart-count')).toHaveText('2');
    await page.goto(`${STORE}/checkout`);
    await page.getByTestId('email').fill('maria@example.com');
    await page.getByTestId('shipping-1').check();
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('lightning')).toBeVisible();

    // The API says 1 is left (2 are held by this buyer): the third can be added, a fourth can't.
    await page.goto(`${STORE}/c/honey`);
    await add(page, 17).click();
    await expect(page.getByTestId('cart-count')).toHaveText('3');
    await add(page, 17).click();
    await expect(page.getByTestId('toast')).toContainText('Your cart already holds all that are available.');
    await expect(page.getByTestId('cart-count')).toHaveText('3');
  });

  test('in Bulgarian', async ({ page }) => {
    await page.goto('http://pchelin.localhost:4102/c/honey');
    await page.getByRole('button', { name: 'Добави „Extra product 17 with a name long enough to need two lines“ в количката' }).click();
    await expect(page.getByTestId('toast')).toContainText('Добавено в количката');
    await expect(page.getByTestId('toast-link')).toHaveText('Към количката');
  });
});
