import { APIRequestContext, Page, expect, test } from '@playwright/test';

// Promo codes in the cart, at checkout and on the confirmation page (loom21 docs/loom21-storefront-promo-codes-plan.md
// §6, §7), against the mock's codes (PROMO_CODES in mock-api.mjs): the whole way to a paid order in all four themes, then
// each reason a code doesn't apply, free delivery with the courier, and the Bulgarian store.

const MOCK = 'http://localhost:5179';
const EN = 'http://localhost:4100';
const BG = 'http://localhost:4101';
const STORES = [
  { theme: 'default', url: EN, slug: 'raw-honey' },
  { theme: 'market', url: 'http://localhost:4106', slug: 'raw-honey' },
  { theme: 'gallery', url: 'http://localhost:4104', slug: 'eschscholzia-californica' },
  { theme: 'rosha', url: 'http://localhost:4103', slug: 'eschscholzia-californica' },
];

async function mock(request: APIRequestContext, path: string, data?: object): Promise<void> {
  await request.post(MOCK + path, { data: data ?? {} });
}

async function log(request: APIRequestContext): Promise<{ method: string; path: string }[]> {
  return (await request.get(`${MOCK}/__test/log`)).json();
}

/** The unknown codes the mock was sent: each one of the IP's wrong tries (promo-failure). */
async function failures(request: APIRequestContext): Promise<number> {
  return ((await (await request.get(`${MOCK}/__test/promo`)).json()) as { failures: number }).failures;
}

/** The carts as the browser keeps them. */
function savedCarts(page: Page): Promise<string> {
  return page.evaluate(() =>
    Object.keys(localStorage)
      .filter(k => k.startsWith('l21:cart:'))
      .map(k => localStorage.getItem(k))
      .filter(cart => cart !== '[]')
      .join(),
  );
}

/**
 * One of the product into the cart, through its page (any theme's Add to cart). Done once the saved cart has changed, not
 * just once it has something in it: with a product there already, the page would be left before this one is saved.
 */
async function addToCart(page: Page, base: string, slug: string): Promise<void> {
  await page.goto(`${base}/p/${slug}`);
  await page.waitForLoadState('networkidle');
  const before = await savedCarts(page);
  await page.getByTestId('add-to-cart').click();
  await expect.poll(() => savedCarts(page)).not.toBe(before);
}

/** Types a code into the cart's or checkout's field and applies it. */
async function applyCode(page: Page, code: string): Promise<void> {
  const have = page.getByTestId('promo-have');
  // The field shows once the cart is priced: the link first, or the field itself after a refused code.
  await expect(have.or(page.getByTestId('promo-input'))).toBeVisible();
  if (await have.isVisible()) await have.click();
  await page.getByTestId('promo-input').fill(code);
  await page.getByTestId('promo-apply').click();
}

test.beforeEach(async ({ request }) => {
  await mock(request, '/__test/reset');
});

for (const store of STORES) {
  test(`${store.theme}: a code from the cart to a paid order, with its discount on the confirmation page`, async ({ page, request }) => {
    await addToCart(page, store.url, store.slug);
    await page.goto(`${store.url}/cart`);
    await applyCode(page, 'save10');
    await expect(page.getByTestId('promo-chip')).toContainText('SAVE10');
    await expect(page.getByTestId('cart-discount')).toBeVisible();

    // The code goes with the cart to checkout, where the order sends it.
    await page.getByTestId('checkout').click();
    await expect(page).toHaveURL(/\/checkout$/);
    await expect(page.getByTestId('promo-chip')).toContainText('SAVE10');
    await expect(page.getByTestId('checkout-discount')).toBeVisible();
    await page.getByTestId('email').fill('maria@example.com');
    if (await page.getByTestId('shipping-1').isVisible()) await page.getByTestId('shipping-1').check();
    await page.getByTestId('method-lightning').check();
    await page.getByTestId('pay').click();
    await expect(page).toHaveURL(/\/checkout\/pay$/);

    await mock(request, '/__test/pay');
    await expect(page).toHaveURL(/\/checkout\/complete$/, { timeout: 10_000 });
    await expect(page.getByTestId('complete-promo')).toContainText('SAVE10');
    // Bought: the cart and its code are gone.
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('l21:promo:')))).toEqual([]);
  });
}

test.describe('the bee shop in English', () => {
  test('the discount comes off the products before VAT, in the totals and the order', async ({ page, request }) => {
    await addToCart(page, EN, 'raw-honey');
    await page.goto(`${EN}/cart`);
    await expect(page.getByTestId('cart-total')).toContainText('€12.00');
    await applyCode(page, 'SAVE10');
    // The product page's price has VAT, the cart's lines don't: the cart says so.
    await expect(page.getByTestId('cart-before-vat')).toHaveText('Prices here are before VAT; the total includes it.');
    await expect(page.getByText('Subtotal (before VAT)')).toBeVisible();
    // 10.00 − 1.00, + 20% VAT.
    await expect(page.getByTestId('cart-discount')).toContainText('€1.00');
    await expect(page.getByTestId('cart-total')).toContainText('€10.80');

    // Kept beside the cart: a reload asks for it again.
    await page.reload();
    await expect(page.getByTestId('cart-total')).toContainText('€10.80');

    await page.goto(`${EN}/checkout`);
    await page.getByTestId('email').fill('maria@example.com');
    await page.getByTestId('shipping-1').check();
    await expect(page.getByTestId('checkout-total')).toContainText('€10.80');
    await expect(page.getByTestId('checkout-before-vat')).toBeVisible();
    await page.getByTestId('pay').click();
    await expect(page).toHaveURL(/\/checkout\/pay$/);
    await expect(page.getByText('€10.80').first()).toBeVisible();
    const created = (await log(request)).filter(c => c.method === 'POST' && c.path === '/checkouts');
    expect(created.length).toBe(1);
  });

  test('an unknown code: says so, stays in the field to fix, and is not sent again', async ({ page, request }) => {
    await addToCart(page, EN, 'raw-honey');
    await page.goto(`${EN}/cart`);
    await applyCode(page, 'NOPE');
    await expect(page.getByTestId('promo-message')).toHaveText("This code isn't valid.");
    await expect(page.getByTestId('promo-input')).toHaveValue('NOPE');
    await expect(page.getByTestId('cart-total')).toContainText('€12.00');

    // Changing the cart asks again without it: an unknown code would use up the wrong tries.
    const before = (await log(request)).filter(c => c.path === '/quotes').length;
    await page.locator('.stepper button').last().click();
    await expect(page.getByTestId('cart-total')).toContainText('€24.00');
    expect((await log(request)).filter(c => c.path === '/quotes').length).toBe(before + 1);
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('l21:promo:')))).toEqual([]);
    expect(await failures(request)).toBe(1);

    // Fixed: applies.
    await applyCode(page, 'SAVE10');
    await expect(page.getByTestId('promo-chip')).toContainText('SAVE10');
  });

  test('an unknown code costs one wrong try, also when the same quote changes the cart', async ({ page, request }) => {
    await addToCart(page, EN, 'raw-honey');
    await addToCart(page, EN, 'beeswax-candle');
    await page.goto(`${EN}/cart`);
    await expect(page.getByTestId('cart-lines')).toContainText('Beeswax');
    // Sold out meanwhile: the quote that refuses the code also takes the candle out of the cart.
    await mock(request, '/__test/config', { stock: { 101: 0 } });
    await applyCode(page, 'NOPE');
    await expect(page.getByTestId('promo-message')).toHaveText("This code isn't valid.");
    await expect(page.getByTestId('cart-lines')).not.toContainText('Beeswax');
    await page.waitForLoadState('networkidle');
    expect(await failures(request)).toBe(1);
  });

  test('at checkout, an unknown code costs one wrong try too', async ({ page, request }) => {
    await addToCart(page, EN, 'raw-honey');
    await page.goto(`${EN}/checkout`);
    await applyCode(page, 'NOPE');
    await expect(page.getByTestId('promo-message')).toHaveText("This code isn't valid.");
    await page.getByTestId('shipping-2').check();
    await expect(page.getByTestId('checkout-total')).toContainText('€18.00');
    await page.waitForLoadState('networkidle');
    expect(await failures(request)).toBe(1);
  });

  test("the store's other tabs take a code only once a quote knows it", async ({ page, context, request }) => {
    await addToCart(page, EN, 'raw-honey');
    const other = await context.newPage();
    await other.goto(`${EN}/cart`);
    await expect(other.getByTestId('cart-total')).toContainText('€12.00');
    await page.goto(`${EN}/cart`);

    await applyCode(page, 'NOPE');
    await expect(page.getByTestId('promo-message')).toBeVisible();
    await other.waitForLoadState('networkidle');
    expect(await failures(request)).toBe(1);
    await expect(other.getByTestId('promo-chip')).toHaveCount(0);

    // A code the quote applied reaches the other tab.
    await applyCode(page, 'SAVE10');
    await expect(page.getByTestId('promo-applied')).toBeVisible();
    await expect(other.getByTestId('promo-chip')).toContainText('SAVE10');
    await expect(other.getByTestId('cart-total')).toContainText('€10.80');
  });

  for (const [code, text] of [
    ['OLD10', 'This code has expired.'],
    ['BIG50', 'This code is for orders with a subtotal of at least €50.00.'],
    ['GONE', 'This code has been used up.'],
    ['ALL100', "This code can't be used for this order: nothing would be left to pay."],
  ]) {
    test(`${code}: kept with its reason, no discount, and × takes it away`, async ({ page }) => {
      await addToCart(page, EN, 'raw-honey');
      await page.goto(`${EN}/cart`);
      await applyCode(page, code);
      await expect(page.getByTestId('promo-chip')).toContainText(code);
      await expect(page.getByTestId('promo-message')).toHaveText(text);
      await expect(page.getByTestId('cart-discount')).toHaveCount(0);
      await expect(page.getByTestId('cart-total')).toContainText('€12.00');

      await page.getByRole('button', { name: `Remove the code ${code}` }).click();
      await expect(page.getByTestId('promo-have')).toBeVisible();
    });
  }

  test('BIG50 applies once the order reaches its minimum', async ({ page, request }) => {
    await mock(request, '/__test/config', { stock: { 100: 10 } });
    await addToCart(page, EN, 'raw-honey');
    await page.goto(`${EN}/cart`);
    await applyCode(page, 'BIG50');
    await expect(page.getByTestId('promo-message')).toBeVisible();
    // 7 jars at the 3-jar tier: 56.00 before VAT.
    await page.locator('.stepper input').fill('7');
    await page.locator('.stepper input').dispatchEvent('change');
    await expect(page.getByTestId('promo-applied')).toBeVisible();
    await expect(page.getByTestId('promo-message')).toHaveCount(0);
    await expect(page.getByTestId('cart-discount')).toContainText('€5.60');
  });

  test('too many wrong tries: every code waits, and the cart still works', async ({ page, request }) => {
    await mock(request, '/__test/config', { promoRateLimited: true });
    await addToCart(page, EN, 'raw-honey');
    await page.goto(`${EN}/cart`);
    await applyCode(page, 'SAVE10');
    await expect(page.getByTestId('promo-message')).toHaveText('Too many tries. Please try again in a little while.');
    await expect(page.getByTestId('cart-total')).toContainText('€12.00');
  });

  test('free delivery: the courier costs nothing at checkout', async ({ page }) => {
    await addToCart(page, EN, 'raw-honey');
    await page.goto(`${EN}/cart`);
    await applyCode(page, 'SHIPFREE');
    await expect(page.getByTestId('promo-applied')).toHaveText('Free delivery');
    await expect(page.getByTestId('cart-free-delivery')).toHaveText('Free delivery');

    await page.goto(`${EN}/checkout`);
    await page.getByTestId('shipping-2').check();
    await expect(page.getByTestId('checkout-free-delivery')).toHaveText('Free delivery');
    // 10.00 + 0 delivery, + 20% VAT (with the courier's 5.00 it would be 18.00).
    await expect(page.getByTestId('checkout-total')).toContainText('€12.00');
  });

  test('refused at checkout for this email (one use per buyer): the reason shows, and without the code it goes through', async ({
    page,
  }) => {
    await addToCart(page, EN, 'raw-honey');
    await page.goto(`${EN}/checkout`);
    await applyCode(page, 'ONCE');
    await expect(page.getByTestId('checkout-discount')).toBeVisible();
    await page.getByTestId('email').fill('used@example.com');
    await page.getByTestId('shipping-1').check();
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('checkout-error')).toHaveText('This code has been used up.');
    await expect(page).toHaveURL(/\/checkout$/);

    await page.getByRole('button', { name: 'Remove the code ONCE' }).click();
    await expect(page.getByTestId('checkout-discount')).toHaveCount(0);
    await page.getByTestId('pay').click();
    await expect(page).toHaveURL(/\/checkout\/pay$/);
  });
});

for (const path of ['/cart', '/checkout']) {
  test(`by keyboard on ${path}: the focus goes to what takes the place of the link, the field and the chip`, async ({ page }) => {
    await addToCart(page, EN, 'raw-honey');
    await page.goto(EN + path);
    const have = page.getByTestId('promo-have');
    const input = page.getByTestId('promo-input');
    const chip = page.getByTestId('promo-chip');
    await have.press('Enter');
    await expect(input).toBeFocused();

    // An unknown code: back in the field, to fix.
    await page.keyboard.type('nope');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('promo-message')).toBeVisible();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('nope');

    await input.fill('SAVE10');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('promo-applied')).toBeVisible();
    await expect(chip).toBeFocused();
    // Tab from the chip is its ×; without the code, the link again.
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Remove the code SAVE10' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(have).toBeFocused();
  });
}

test.describe('the bee shop in Bulgarian', () => {
  test('a Cyrillic code in any case, and the texts in Bulgarian', async ({ page }) => {
    await addToCart(page, BG, 'raw-honey');
    await page.goto(`${BG}/cart`);
    await expect(page.getByTestId('promo-have')).toHaveText('Имате промо код?');
    await applyCode(page, 'лято');
    await expect(page.getByTestId('promo-chip')).toContainText('ЛЯТО');
    await expect(page.getByTestId('promo-applied')).toHaveText('Приложен');
    await expect(page.getByText('Отстъпка (ЛЯТО)')).toBeVisible();
    await expect(page.getByTestId('cart-discount')).toContainText('1,50');

    await page.getByRole('button', { name: 'Премахни кода ЛЯТО' }).click();
    await applyCode(page, 'OLD10');
    await expect(page.getByTestId('promo-message')).toHaveText('Кодът е изтекъл.');
  });
});
