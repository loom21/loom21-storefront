import { APIRequestContext, Page, expect, test } from '@playwright/test';

// Small things a review of the shop found: the cart says why a quantity came down and shows photos, the checkout says why
// the delivery changed and ties errors to their fields, and no page is a dead end.
const MOCK = 'http://localhost:5179';
const STORE = 'http://localhost:4100';
const MARKET = 'http://localhost:4106';
const GALLERY = 'http://localhost:4104';

const config = (request: APIRequestContext, data: object) => request.post(`${MOCK}/__test/config`, { data });

async function addToCart(page: Page, base: string, slug: string): Promise<void> {
  await page.goto(`${base}/p/${slug}`);
  await page.waitForLoadState('networkidle');
  await page.getByTestId('add-to-cart').click();
  await expect(page.getByTestId('cart-count').first()).toHaveText('1');
}

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__test/reset`, { data: {} });
});

test.describe('skip to content', () => {
  for (const [name, base] of [
    ['default', STORE],
    ['gallery', GALLERY],
    ['market', MARKET],
  ]) {
    test(`${name}: moves the focus to the content and stays on the page`, async ({ page }) => {
      await page.goto(`${base}/search?q=a`);
      await page.waitForLoadState('networkidle');
      const address = page.url();
      await page.keyboard.press('Tab');
      await expect(page.locator('a.skip')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('main#main')).toBeFocused();
      expect(page.url()).toBe(address);
      // The next Tab goes on inside the content, not back to the header.
      await page.keyboard.press('Tab');
      await expect(page.locator('main#main :focus')).toHaveCount(1);
    });
  }

  test('keeps what was typed in the checkout', async ({ page }) => {
    await addToCart(page, STORE, 'raw-honey');
    await page.goto(`${STORE}/checkout`);
    const email = page.locator('input[type=email]').first();
    await email.fill('buyer@example.com');
    await page.locator('a.skip').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('main#main')).toBeFocused();
    await expect(page).toHaveURL(`${STORE}/checkout`);
    await expect(email).toHaveValue('buyer@example.com');
  });

  test('follows the page after a navigation in the app', async ({ page }) => {
    await page.goto(`${STORE}/p/raw-honey`);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('a.skip')).toHaveAttribute('href', '/p/raw-honey#main');
    await page.getByTestId('cart-link').click();
    await expect(page.locator('a.skip')).toHaveAttribute('href', '/cart#main');
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('stays on the same page', async ({ page }) => {
      await page.goto(`${STORE}/search?q=honey`);
      await page.locator('a.skip').focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(`${STORE}/search?q=honey#main`);
    });
  });
});

test.describe('cart', () => {
  test('a quantity over the most that can be ordered comes down and says so, until the next change', async ({ page }) => {
    await addToCart(page, STORE, 'raw-honey');
    await page.goto(`${STORE}/cart`);
    const quantity = page.getByRole('spinbutton', { name: 'Quantity' });
    const note = page.getByTestId('line-max');
    await quantity.fill('3');
    await quantity.press('Tab');
    await expect(quantity).toHaveValue('3');
    await expect(note).toHaveCount(0);
    // Twice: the second changes nothing in the cart, and is still answered.
    for (let i = 0; i < 2; i++) {
      await quantity.fill('99999');
      await quantity.press('Tab');
      await expect(quantity).toHaveValue('5');
      await expect(note).toHaveText('You can order at most 5.');
    }
    await page.getByRole('button', { name: 'Fewer' }).or(page.locator('.stepper button').first()).first().click();
    await expect(quantity).toHaveValue('4');
    await expect(note).toHaveCount(0);
  });

  test('each line has its photo, asked for once; one that fails or is missing leaves the icon and a working cart', async ({
    page,
    request,
  }) => {
    await addToCart(page, MARKET, 'raw-honey');
    await page.goto(`${MARKET}/cart`);
    const photo = page.getByTestId('line-photo');
    await expect(photo.locator('img')).toHaveAttribute('src', /\/img\//);
    await page.locator('.stepper button').last().click();
    await expect(page.getByRole('spinbutton')).toHaveValue('2');
    await page.waitForLoadState('networkidle');
    const log: { path: string }[] = await (await request.get(`${MOCK}/__test/log`)).json();
    expect(log.filter(e => /^\/products\/\d+$/.test(e.path))).toHaveLength(1);

    // Another visit to the cart shows it without asking.
    let asked = 0;
    page.on('request', r => (asked += /\/storefront\/v1\/products\/\d+$/.test(r.url()) ? 1 : 0));
    await page.locator('.line__name').click();
    await expect(page.getByTestId('add-to-cart')).toBeVisible();
    await page.goBack();
    await expect(photo.locator('img')).toHaveAttribute('src', /\/img\//);
    await page.waitForLoadState('networkidle');
    expect(asked).toBe(0);

    await page.route(/\/storefront\/v1\/products\/\d+/, route => route.abort());
    await page.reload();
    await expect(photo.getByTestId('no-photo')).toBeVisible();
    await expect(page.getByTestId('cart-total')).toBeVisible();
  });

  test('on a phone Check out is above Continue shopping; on a desktop beside it', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await addToCart(page, STORE, 'raw-honey');
    await page.goto(`${STORE}/cart`);
    const box = async (name: string) => (await page.locator('.actions').getByRole('link', { name }).boundingBox())!;
    await expect(page.getByTestId('checkout')).toBeVisible();
    expect((await box('Check out')).y).toBeLessThan((await box('Continue shopping')).y);
    await page.setViewportSize({ width: 1280, height: 800 });
    expect((await box('Check out')).x).toBeGreaterThan((await box('Continue shopping')).x);
  });
});

test.describe('checkout', () => {
  test('cash on delivery that changes the delivery says so, with its price; the buyer’s own pick says nothing', async ({
    page,
    request,
  }) => {
    await config(request, { cod: { fee: 1.5 } });
    await addToCart(page, STORE, 'raw-honey');
    await page.goto(`${STORE}/checkout`);
    const note = page.getByTestId('cod-steered');
    await page.getByTestId('shipping-1').check();
    await page.getByTestId('method-cash_on_delivery').check();
    await expect(page.getByTestId('shipping-2')).toBeChecked();
    await expect(note).toHaveText("Delivery changed to Courier (€6.00 incl. 20% VAT): Pickup isn't available with cash on delivery.");
    await page.getByTestId('method-lightning').check();
    await expect(note).toHaveCount(0);

    await page.reload();
    await page.getByTestId('shipping-2').check();
    await page.getByTestId('method-cash_on_delivery').check();
    await expect(page.getByTestId('cod')).toBeVisible();
    await expect(note).toHaveCount(0);
  });

  test('each error is its field’s description, beside its hint', async ({ page }) => {
    await addToCart(page, STORE, 'raw-honey');
    await page.goto(`${STORE}/checkout`);
    const email = page.getByTestId('email');
    await expect(email).toHaveAccessibleDescription('For the order details and your receipt');
    await page.getByTestId('shipping-2').check();
    await page.getByTestId('pay').click();
    await expect(email).toHaveAccessibleDescription('For the order details and your receipt Required');
    await expect(page.locator('input[autocomplete="address-line1"]')).toHaveAccessibleDescription('Required');
    await expect(page.locator('select[autocomplete="country"]')).toHaveAccessibleDescription('Required');
    await email.fill('nobody');
    await expect(email).toHaveAccessibleDescription('For the order details and your receipt Enter a valid email address');
    await email.fill('maria@example.com');
    await expect(email).toHaveAccessibleDescription('For the order details and your receipt');
  });
});

test.describe('no dead ends', () => {
  test('default theme: a search that finds nothing links to all products and the categories; the gallery has its own bar', async ({
    page,
  }) => {
    await page.goto(`${STORE}/search?q=zzzz`);
    await expect(page.getByTestId('search-instead').getByRole('link')).toHaveText(['All products', 'Honey', 'Candles']);
    await page.goto(`${GALLERY}/search?q=zzzz`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByTestId('search-instead')).toHaveCount(0);
  });

  for (const base of [STORE, MARKET])
    test(`${base}: a sold-out product leads to its category, one in stock doesn't`, async ({ page }) => {
      await page.goto(`${base}/p/sold-out-jar`);
      const link = page.getByTestId('sold-out-link');
      await expect(link).toHaveText('More from Honey →');
      await expect(link).toHaveAttribute('href', '/c/honey');
      await page.goto(`${base}/p/raw-honey`);
      await expect(page.getByTestId('add-to-cart')).toBeVisible();
      await expect(link).toHaveCount(0);
    });

  test('a product without a photo shows an icon in its card and on its page', async ({ page }) => {
    await page.goto(`${STORE}/`);
    await expect(page.locator('.card', { hasText: 'Hive inspection' }).getByTestId('no-photo')).toBeVisible();
    await expect(page.getByTestId('no-photo')).toHaveCount(1);
    await page.goto(`${STORE}/p/hive-inspection`);
    await expect(page.locator('.gallery__empty').getByTestId('no-photo')).toBeVisible();
  });
});

test('market on a phone: no empty strip under the footer while the buy bar is hidden, room for it once shown', async ({ page }) => {
  // A short screen, so the page scrolls the main button away.
  await page.setViewportSize({ width: 390, height: 500 });
  await page.goto(`${MARKET}/p/raw-honey`);
  await page.waitForLoadState('networkidle');
  const room = () => page.evaluate(() => parseFloat(getComputedStyle(document.body).paddingBottom));
  await expect(page.locator('.buybar')).not.toHaveClass(/is-shown/);
  expect(await room()).toBe(0);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.locator('.buybar')).toHaveClass(/is-shown/);
  expect(await room()).toBeGreaterThanOrEqual(68);
});
