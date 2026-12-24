import { APIRequestContext, Page, expect, test } from '@playwright/test';

// Checkout reminders (loom21 docs/loom21-abandoned-cart-plan.md §7, §9): the tick box at checkout only when the store
// offers reminders, what the order sends, and the reminder email's cart link (/cart/restore?t=): it fills the cart,
// which the quote then prices afresh, asks before replacing another cart, and an expired link says so.

const MOCK = 'http://localhost:5179';
const EN = 'http://localhost:4100';
const BG = 'http://localhost:4101';

async function mock(request: APIRequestContext, path: string, data?: object): Promise<void> {
  await request.post(MOCK + path, { data: data ?? {} });
}

type CreatedCheckout = { email: string; reminderConsent: boolean; language: string | null; source: string | null };

async function checkouts(request: APIRequestContext): Promise<CreatedCheckout[]> {
  return (await request.get(`${MOCK}/__test/checkouts`)).json();
}

async function addToCart(page: Page, base: string, slug: string): Promise<void> {
  await page.goto(`${base}/p/${slug}`);
  await page.waitForLoadState('networkidle');
  await page.getByTestId('add-to-cart').click();
  await expect
    .poll(() => page.evaluate(() => Object.keys(localStorage).some(k => k.includes('cart') && (localStorage.getItem(k) ?? '[]') !== '[]')))
    .toBe(true);
}

async function startPaying(page: Page, base: string): Promise<void> {
  await page.goto(`${base}/checkout`);
  await page.getByTestId('email').fill('maria@example.com');
  await page.getByTestId('shipping-1').check();
}

test.beforeEach(async ({ request }) => {
  await mock(request, '/__test/reset');
});

test.describe('the reminder tick box', () => {
  test('not offered: no box, and the order sends no consent', async ({ page, request }) => {
    await addToCart(page, EN, 'raw-honey');
    await startPaying(page, EN);
    await expect(page.getByTestId('pay')).toBeEnabled();
    await expect(page.getByTestId('reminder-consent')).toHaveCount(0);
    await page.getByTestId('pay').click();
    await expect(page).toHaveURL(/\/checkout\/pay$/);
    expect(await checkouts(request)).toEqual([expect.objectContaining({ reminderConsent: false, language: 'en', source: 'store' })]);
  });

  test('offered: unticked above Pay; ticked, the order sends the consent with its language', async ({ page, request }) => {
    await mock(request, '/__test/config', { remindersOffered: true });
    await addToCart(page, EN, 'raw-honey');
    await startPaying(page, EN);
    const box = page.getByTestId('reminder-consent');
    await expect(box).toBeVisible();
    await expect(box).not.toBeChecked();
    await expect(page.getByText('Email me a reminder if I don’t finish this order')).toBeVisible();
    await box.check();
    await page.getByTestId('pay').click();
    await expect(page).toHaveURL(/\/checkout\/pay$/);
    expect(await checkouts(request)).toEqual([expect.objectContaining({ reminderConsent: true, language: 'en', source: 'store' })]);
  });

  test('in Bulgarian, the box reads in Bulgarian and the order says bg', async ({ page, request }) => {
    await mock(request, '/__test/config', { remindersOffered: true });
    await addToCart(page, BG, 'raw-honey');
    await startPaying(page, BG);
    await expect(page.getByText('Изпратете ми напомняне, ако не завърша поръчката')).toBeVisible();
    await page.getByTestId('reminder-consent').check();
    await page.getByTestId('pay').click();
    await expect(page).toHaveURL(/\/checkout\/pay$/);
    expect(await checkouts(request)).toEqual([expect.objectContaining({ reminderConsent: true, language: 'bg' })]);
  });
});

test.describe('the cart link', () => {
  test('fills the cart from the link, priced afresh by the quote, and keeps the token out of the address', async ({ page, request }) => {
    await mock(request, '/__test/config', {
      cartLinks: {
        tok_ok: [
          { productId: 100, quantity: 2 },
          { productId: 101, quantity: 1 },
        ],
      },
      // Price changed since the order was started: the cart shows today's.
      price: { 100: 12.5 },
    });
    await page.goto(`${EN}/cart/restore?t=tok_ok`);
    await expect(page).toHaveURL(`${EN}/cart`);
    await expect(page.getByTestId('restore-notice')).toContainText('Your cart is back');
    await expect(page.getByTestId('cart-lines')).toContainText('Raw Honey 500g');
    await expect(page.getByTestId('cart-lines')).toContainText('Beeswax Candle');
    // Today's prices from the quote: 2 × 12.50 for the honey.
    await expect(page.getByTestId('cart-lines')).toContainText('€25.00');
    // Opened again later, the notice is gone.
    await page.reload();
    await expect(page.getByTestId('cart-lines')).toBeVisible();
    await expect(page.getByTestId('restore-notice')).toHaveCount(0);
  });

  test('asks before replacing another cart: Keep leaves it, Replace takes the link', async ({ page, request }) => {
    await mock(request, '/__test/config', { cartLinks: { tok_ok: [{ productId: 101, quantity: 3 }] } });
    await addToCart(page, EN, 'raw-honey');

    await page.goto(`${EN}/cart/restore?t=tok_ok`);
    await expect(page.getByTestId('restore-question')).toHaveText('Replace your current cart with the items from this link?');
    await page.getByTestId('restore-keep').click();
    await expect(page).toHaveURL(`${EN}/cart`);
    await expect(page.getByTestId('cart-lines')).toContainText('Raw Honey 500g');
    await expect(page.getByTestId('cart-lines')).not.toContainText('Beeswax Candle');

    await page.goto(`${EN}/cart/restore?t=tok_ok`);
    await page.getByTestId('restore-replace').click();
    await expect(page).toHaveURL(`${EN}/cart`);
    await expect(page.getByTestId('cart-lines')).toContainText('Beeswax Candle');
    await expect(page.getByTestId('cart-lines')).not.toContainText('Raw Honey 500g');
  });

  test('an expired link opens the cart with a notice', async ({ page }) => {
    await page.goto(`${EN}/cart/restore?t=tok_gone`);
    await expect(page).toHaveURL(`${EN}/cart`);
    await expect(page.getByTestId('restore-notice')).toHaveText('This link has expired.');
  });

  test('in Bulgarian, the restored cart says so in Bulgarian', async ({ page, request }) => {
    await mock(request, '/__test/config', { cartLinks: { tok_bg: [{ productId: 100, quantity: 1 }] } });
    await page.goto(`${BG}/cart/restore?t=tok_bg`);
    await expect(page.getByTestId('restore-notice')).toContainText('Количката ви е възстановена');
    await expect(page.getByTestId('cart-lines')).toBeVisible();
  });
});
