import { APIRequestContext, Page, expect, test } from '@playwright/test';

// Cash on delivery at checkout (loom21 docs/loom21-cash-on-delivery-plan.md §7), on the mock's bee shop in the default
// theme (4100) and in Bulgarian (4101), and on the artist's store in the plain gallery theme (4104) and in rosha (4103).
// The mock offers it with __test/config { cod } (the courier allows it, pickup doesn't) and plays the merchant with
// __test/cod.

const MOCK = 'http://localhost:5179';
const STORES = [
  { theme: 'default', url: 'http://localhost:4100', slug: 'raw-honey' },
  { theme: 'gallery', url: 'http://localhost:4104', slug: 'eschscholzia-californica' },
  { theme: 'rosha', url: 'http://localhost:4103', slug: 'eschscholzia-californica' },
];
const COD = { fee: 1.5, maxOrderTotal: 300, requiresPhone: true, instructions: 'Pay the courier when the parcel arrives.' };

async function mock(request: APIRequestContext, path: string, data?: object): Promise<void> {
  await request.post(MOCK + path, { data: data ?? {} });
}

async function log(request: APIRequestContext): Promise<{ method: string; path: string }[]> {
  return (await request.get(`${MOCK}/__test/log`)).json();
}

/** One of the product into the cart, through its page (any theme's Add to cart). */
async function addToCart(page: Page, base: string, slug: string): Promise<void> {
  await page.goto(`${base}/p/${slug}`);
  await page.waitForLoadState('networkidle');
  await page.getByTestId('add-to-cart').click();
  await expect
    .poll(() => page.evaluate(() => Object.keys(localStorage).some(k => k.includes('cart') && (localStorage.getItem(k) ?? '[]') !== '[]')))
    .toBe(true);
}

async function details(page: Page): Promise<void> {
  await page.getByTestId('email').fill('maria@example.com');
  await page.getByTestId('name').fill('Maria Petrova');
  await page.getByTestId('shipping-2').check();
  await page.locator('input[autocomplete="address-line1"]').fill('ul. Rakovski 1');
  await page.locator('input[autocomplete="address-level2"]').fill('Sofia');
  await page.locator('select[autocomplete="country"]').selectOption('BG');
}

test.beforeEach(async ({ request }) => {
  await mock(request, '/__test/reset');
});

for (const store of STORES) {
  test.describe(`cash on delivery in the ${store.theme} theme`, () => {
    test('chosen: the phone is required, then the order is placed and the confirmation page shows what to pay', async ({
      page,
      request,
    }) => {
      await mock(request, '/__test/config', { cod: COD });
      await addToCart(page, store.url, store.slug);
      await page.goto(`${store.url}/checkout`);
      await details(page);

      // Not chosen yet: the phone is optional and the total is the online one.
      await expect(page.getByTestId('cod')).toContainText('Cash on delivery');
      // The fee as the buyer pays it: with the bee shop's 20% VAT (the artist's store charges none).
      await expect(page.getByTestId('cod')).toContainText(store.theme === 'default' ? '(+€1.80 incl. 20% VAT)' : '(+€1.50)');
      await expect(page.getByTestId('phone-hint')).toHaveCount(0);

      await expect(page.getByTestId('checkout-total')).toContainText('sats');
      await page.getByTestId('method-cash_on_delivery').check();
      await expect(page.getByTestId('cod-fee')).toContainText('€1.50');
      // Cash is paid in euros: no sats.
      await expect(page.getByTestId('checkout-total')).not.toContainText('sats');
      await expect(page.getByText('Total to pay on delivery')).toBeVisible();
      await expect(page.getByTestId('cod-instructions')).toHaveText(COD.instructions);
      await expect(page.getByTestId('shipping-1')).toBeDisabled();
      await expect(page.getByTestId('pay')).toHaveText('Place order: pay on delivery');

      await page.getByTestId('pay').click();
      await expect(page.getByTestId('phone-error')).toBeVisible();
      await expect(page).toHaveURL(/\/checkout$/);
      expect((await log(request)).filter(c => c.method === 'POST' && c.path === '/checkouts').length).toBe(0);

      await page.getByTestId('phone').fill('0888 123 456');
      await page.getByTestId('pay').click();
      await expect(page).toHaveURL(/\/checkout\/complete$/);
      await expect(page.getByTestId('order-number')).toContainText('0000000042');
      await expect(page.getByTestId('order-number')).toContainText('is placed');
      await expect(page.getByTestId('cod-due')).toContainText('€');
      await expect(page.getByTestId('cod-instructions')).toHaveText(COD.instructions);
      await expect(page.getByText('View receipt')).toHaveCount(0);

      const calls = (await log(request)).filter(c => c.method === 'POST');
      expect(calls.filter(c => c.path === '/checkouts').length).toBe(1);
      expect(calls.filter(c => /\/payments$/.test(c.path)).length).toBe(1);
      // No polling: the order is finished.
      expect((await log(request)).filter(c => c.method === 'GET' && /^\/checkouts\/[^/]+$/.test(c.path)).length).toBeLessThanOrEqual(1);
    });

    test('greyed out with the reason above the maximum', async ({ page, request }) => {
      await mock(request, '/__test/config', { cod: { ...COD, maxOrderTotal: 15 } });
      await addToCart(page, store.url, store.slug);
      await page.goto(`${store.url}/checkout`);
      await details(page);

      await expect(page.getByTestId('method-cash_on_delivery')).toBeDisabled();
      await expect(page.getByTestId('cod-note')).toHaveText('Not available for orders over €15.00.');
    });
  });
}

test.describe('cash on delivery, after the order', () => {
  const BASE = STORES[0].url;

  async function place(page: Page, request: APIRequestContext): Promise<void> {
    await mock(request, '/__test/config', { cod: COD });
    await addToCart(page, BASE, 'raw-honey');
    await page.goto(`${BASE}/checkout`);
    await details(page);
    await page.getByTestId('method-cash_on_delivery').check();
    await page.getByTestId('phone').fill('0888 123 456');
    await page.getByTestId('pay').click();
    await expect(page).toHaveURL(/\/checkout\/complete$/);
  }

  test('the cart is empty, and opened again later the page says paid once the merchant collected the cash', async ({ page, request }) => {
    await place(page, request);
    // 1 jar 10.00 + courier 5.00, + 20% VAT = 18.00; the fee 1.50 + VAT = 1.80
    await expect(page.getByTestId('cod-due')).toContainText('€19.80');
    await page.goto(`${BASE}/cart`);
    await expect(page.getByTestId('cart-empty')).toBeVisible();

    await mock(request, '/__test/cod', { paymentStatus: 'paid' });
    await page.goto(`${BASE}/checkout/complete`);
    await expect(page.getByTestId('order-number')).toHaveText('Order 0000000042 is paid. Thank you!');
    await expect(page.getByText('View receipt')).toBeVisible();
  });

  test('a parcel that was not collected says the order is cancelled', async ({ page, request }) => {
    await place(page, request);
    await mock(request, '/__test/cod', { paymentStatus: 'not_collected' });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Order cancelled' })).toBeVisible();
    await expect(page.getByTestId('cod-due')).toHaveCount(0);
  });

  test('credited in full after the cash was collected: cancelled, with nothing to pay the courier', async ({ page, request }) => {
    await place(page, request);
    await expect(page.getByTestId('cod-due')).toBeVisible();
    await mock(request, '/__test/cod', { paymentStatus: 'paid' });
    await mock(request, '/__test/cod', { paymentStatus: null });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Order cancelled' })).toBeVisible();
    await expect(page.getByTestId('order-number')).toContainText('Order 0000000042 is cancelled.');
    await expect(page.getByTestId('cod-due')).toHaveCount(0);
    await expect(page.getByTestId('cod-instructions')).toHaveCount(0);
  });

  test('a store with cash on delivery alone takes orders, and the pay page never offers it', async ({ page, request }) => {
    await mock(request, '/__test/config', { cod: { ...COD, alone: true } });
    await addToCart(page, BASE, 'raw-honey');
    await page.goto(`${BASE}/checkout`);
    await expect(page.getByTestId('method-cash_on_delivery')).toBeChecked();
    await expect(page.getByTestId('method-lightning')).toHaveCount(0);
    await details(page);
    await page.getByTestId('phone').fill('0888 123 456');
    await page.getByTestId('pay').click();
    await expect(page).toHaveURL(/\/checkout\/complete$/);
  });

  test('a price or fee raised while the page is open: the new total shows first, and the next click places the order', async ({
    page,
    request,
  }) => {
    await mock(request, '/__test/config', { cod: COD });
    await addToCart(page, BASE, 'raw-honey');
    await page.goto(`${BASE}/checkout`);
    await details(page);
    await page.getByTestId('method-cash_on_delivery').check();
    await page.getByTestId('phone').fill('0888 123 456');
    await expect(page.getByTestId('checkout-total')).toContainText('€19.80');

    // The jar 20.00 instead of 10.00, then the fee 2.50 instead of 1.50; each with 20% VAT.
    for (const [config, total] of [
      [{ price: { 100: 20 } }, '€31.80'],
      [{ cod: { ...COD, fee: 2.5 } }, '€33.00'],
    ] as const) {
      await mock(request, '/__test/config', config);
      await page.getByTestId('pay').click();
      await expect(page.getByTestId('checkout-error')).toContainText('The total has changed');
      await expect(page.getByTestId('checkout-total')).toContainText(total);
    }
    expect((await log(request)).filter(c => c.method === 'POST' && c.path === '/checkouts').length).toBe(0);

    await page.getByTestId('pay').click();
    await expect(page).toHaveURL(/\/checkout\/complete$/);
    await expect(page.getByTestId('cod-due')).toContainText('€33.00');
  });

  test('the answer to the confirmation is lost: changing a field and trying again finds that order, never a second', async ({
    page,
    request,
  }) => {
    await mock(request, '/__test/config', { cod: COD });
    await addToCart(page, BASE, 'raw-honey');
    await page.goto(`${BASE}/checkout`);
    await details(page);
    await page.getByTestId('method-cash_on_delivery').check();
    await page.getByTestId('phone').fill('0888 123 456');
    // The confirmation reaches the API (the order is confirmed there), and its answer never reaches the browser.
    await page.route(/\/checkouts\/[^/]+\/payments$/, async route => {
      await route.fetch();
      await route.abort('failed');
    });
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('checkout-error')).toBeVisible();
    await page.unroute(/\/checkouts\/[^/]+\/payments$/);

    await page.getByTestId('phone').fill('0888 999 999');
    await page.getByTestId('pay').click();
    await expect(page).toHaveURL(/\/checkout\/complete$/);
    await expect(page.getByTestId('order-number')).toContainText('0000000042');
    expect((await log(request)).filter(c => c.method === 'POST' && c.path === '/checkouts').length).toBe(1);
  });

  test("the answer to the order is lost: trying again keeps the code's last use and its discount", async ({ page, request }) => {
    await mock(request, '/__test/config', { cod: COD, promoCodes: [{ code: 'LAST', type: 'percentage', value: 10, maxUses: 1 }] });
    await addToCart(page, BASE, 'raw-honey');
    await page.goto(`${BASE}/checkout`);
    await details(page);
    await page.getByTestId('method-cash_on_delivery').check();
    await page.getByTestId('phone').fill('0888 123 456');
    await page.getByTestId('promo-have').click();
    await page.getByTestId('promo-input').fill('LAST');
    await page.getByTestId('promo-apply').click();
    await expect(page.getByTestId('promo-applied')).toBeVisible();
    const total = (await page.getByTestId('checkout-total').textContent())!.trim();
    // The order is made (it holds the code's only use), and its answer never reaches the browser.
    await page.route(/\/storefront\/v1\/checkouts$/, async route => {
      if (route.request().method() === 'POST') await route.fetch();
      await route.abort('failed');
    });
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('checkout-error')).toBeVisible();
    await page.unroute(/\/storefront\/v1\/checkouts$/);

    await page.getByTestId('pay').click();
    await expect(page).toHaveURL(/\/checkout\/complete$/);
    await expect(page.getByTestId('cod-due')).toContainText(total.match(/€[\d.]+/)![0]);
    await expect(page.getByText('LAST')).toBeVisible();
  });

  test('refused because a Bitcoin payment of the order waits for confirmation: to the pay page, never cancelled or ordered twice', async ({
    page,
    request,
  }) => {
    await mock(request, '/__test/config', { cod: COD });
    await addToCart(page, BASE, 'raw-honey');
    await page.goto(`${BASE}/checkout`);
    await details(page);
    await page.getByTestId('method-cash_on_delivery').check();
    await page.getByTestId('phone').fill('0888 123 456');
    // The first confirmation never reaches the API: the order stays open, and a payment of it is seen meanwhile.
    await page.route(/\/checkouts\/[^/]+\/payments$/, route => route.abort('failed'));
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('checkout-error')).toBeVisible();
    await page.unroute(/\/checkouts\/[^/]+\/payments$/);
    await mock(request, '/__test/processing');

    await page.getByTestId('pay').click();
    await expect(page).toHaveURL(/\/checkout\/pay$/);
    await expect(page.getByTestId('pay-processing')).toContainText("Don't pay again");
    const sent = (await log(request)).filter(c => c.method === 'POST');
    expect(sent.filter(c => c.path === '/checkouts').length).toBe(1);
    expect(sent.filter(c => c.path.endsWith('/cancel')).length).toBe(0);

    await mock(request, '/__test/pay');
    await expect(page).toHaveURL(/\/checkout\/complete$/, { timeout: 10_000 });
  });

  test('a phone of spaces alone is no phone, and paying by card again drops its "Required"', async ({ page, request }) => {
    await mock(request, '/__test/config', { cod: COD });
    await addToCart(page, BASE, 'raw-honey');
    await page.goto(`${BASE}/checkout`);
    await details(page);
    await page.getByTestId('method-cash_on_delivery').check();
    await page.getByTestId('phone').fill('   ');
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('phone-error')).toBeVisible();
    expect((await log(request)).filter(c => c.method === 'POST' && c.path === '/checkouts').length).toBe(0);

    await page.getByTestId('method-card').check();
    await expect(page.getByTestId('phone-error')).toHaveCount(0);
  });

  test('the name is required for an address and for cash on delivery, not for a pickup', async ({ page, request }) => {
    await mock(request, '/__test/config', { cod: COD });
    await addToCart(page, BASE, 'raw-honey');
    await page.goto(`${BASE}/checkout`);
    await details(page);
    const name = page.getByTestId('name');
    const error = page.getByTestId('name-error');
    await name.fill('   ');
    await page.getByTestId('pay').click();
    await expect(error).toHaveText('Required');
    await expect(name).toHaveAttribute('required', '');
    expect((await log(request)).filter(c => c.method === 'POST' && c.path === '/checkouts').length).toBe(0);

    await page.getByTestId('shipping-1').check();
    await expect(error).toHaveCount(0);
    await page.getByTestId('method-cash_on_delivery').check();
    await expect(error).toHaveText('Required');
    await name.fill('Maria Petrova');
    await expect(error).toHaveCount(0);
  });

  test('over the maximum with pickup chosen: greyed out with the maximum, and the delivery stays pickup', async ({ page, request }) => {
    await mock(request, '/__test/config', { cod: { ...COD, maxOrderTotal: 10 } });
    await addToCart(page, BASE, 'raw-honey');
    await page.goto(`${BASE}/checkout`);
    await page.getByTestId('shipping-1').check();
    await expect(page.getByTestId('method-cash_on_delivery')).toBeDisabled();
    await expect(page.getByTestId('cod-note')).toHaveText('Not available for orders over €10.00.');
    await expect(page.getByTestId('shipping-1')).toBeChecked();
  });

  test('a store without it shows nothing new', async ({ page }) => {
    await addToCart(page, BASE, 'raw-honey');
    await page.goto(`${BASE}/checkout`);
    await expect(page.getByTestId('method-lightning')).toBeVisible();
    await expect(page.getByTestId('cod')).toHaveCount(0);
  });

  test('in Bulgarian', async ({ page, request }) => {
    const BG = 'http://localhost:4101';
    await mock(request, '/__test/config', { cod: { ...COD, instructions: 'Плащате на куриера при получаване.' } });
    await addToCart(page, BG, 'raw-honey');
    await page.goto(`${BG}/checkout`);
    await details(page);
    await page.getByTestId('method-cash_on_delivery').check();
    await expect(page.getByTestId('cod')).toContainText('Наложен платеж');
    await expect(page.getByText('Общо за плащане при доставка')).toBeVisible();
    await expect(page.getByTestId('pay')).toHaveText('Поръчай с наложен платеж');
    await page.getByTestId('phone').fill('0888 123 456');
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('order-number')).toHaveText('Поръчка 0000000042 е приета.');
  });
});
