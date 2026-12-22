import { APIRequestContext, Page, expect, test } from '@playwright/test';

// Courier delivery at checkout (loom21 docs/loom21-couriers-plan.md §7, §8), with the mock's Econt methods
// (__test/config { couriers }): "Еконт до офис" (3) priced live, each office its own price, and "Еконт до адрес" (4) at a
// fixed €6 before VAT. In all four themes: the bee shop in default (4100) and in market (4106), the artist's store in the
// plain gallery theme (4104) and in rosha (4103); and in Bulgarian (4101).

const MOCK = 'http://localhost:5179';
const STORES = [
  { theme: 'default', url: 'http://localhost:4100', slug: 'raw-honey', vat: true },
  { theme: 'market', url: 'http://localhost:4106', slug: 'raw-honey', vat: true },
  { theme: 'gallery', url: 'http://localhost:4104', slug: 'eschscholzia-californica', vat: false },
  { theme: 'rosha', url: 'http://localhost:4103', slug: 'eschscholzia-californica', vat: false },
];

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

async function contact(page: Page): Promise<void> {
  await page.getByTestId('email').fill('maria@example.com');
  await page.getByTestId('name').fill('Мария Петрова');
  await page.getByTestId('phone').fill('0888 123 456');
}

/** Sofia, then its office 1127 (София Център, €4.50 before VAT). */
async function pickSofiaOffice(page: Page): Promise<void> {
  await page.getByTestId('office-city-search').fill('Соф');
  await page.getByTestId('city-София').click();
  await expect(page.getByTestId('office-city')).toHaveText('София');
  await page.getByTestId('office-1127').check();
}

test.beforeEach(async ({ request }) => {
  await mock(request, '/__test/reset');
});

for (const store of STORES) {
  test.describe(`courier delivery in the ${store.theme} theme`, () => {
    test('to an office, paid with Lightning: the office priced live, then on the confirmation page', async ({ page, request }) => {
      await mock(request, '/__test/config', { couriers: {} });
      await addToCart(page, store.url, store.slug);
      await page.goto(`${store.url}/checkout`);
      await contact(page);

      await page.getByTestId('shipping-3').check();
      await expect(page.getByTestId('address')).toHaveCount(0);
      await expect(page.getByTestId('shipping-price-3')).toHaveText('Priced by destination');
      await expect(page.getByTestId('phone-hint')).toHaveText('The courier calls you about the delivery.');

      await pickSofiaOffice(page);
      // The locker is offered too, after the offices, with its badge.
      await expect(page.getByTestId('courier-office')).toContainText('Еконтомат Mall Sofia');
      await expect(page.getByTestId('courier-office')).toContainText('Locker');
      await expect(page.getByTestId('shipping-price-3')).toHaveText(store.vat ? '€5.40' : '€4.50');
      await expect(page.getByTestId('summary-shipping')).toContainText('€4.50');

      await page.getByTestId('method-lightning').check();
      await page.getByTestId('pay').click();
      await expect(page).toHaveURL(/\/checkout\/pay$/);
      await mock(request, '/__test/pay');
      await expect(page).toHaveURL(/\/checkout\/complete$/, { timeout: 10_000 });
      await expect(page.getByTestId('delivery-to')).toContainText('София Център');
      await expect(page.getByTestId('delivery-to')).toContainText('ул. Граф Игнатиев 15');
      await expect(page.getByTestId('delivery-to')).toContainText('1000 София');
    });

    test('to an address with cash on delivery: city, street and number, on the confirmation page', async ({ page, request }) => {
      await mock(request, '/__test/config', { couriers: {}, cod: { fee: 1.5, requiresPhone: true } });
      await addToCart(page, store.url, store.slug);
      await page.goto(`${store.url}/checkout`);
      await contact(page);

      await page.getByTestId('shipping-4').check();
      await expect(page.getByTestId('shipping-price-4')).toHaveText(store.vat ? '€7.20' : '€6.00');
      await page.getByTestId('address-city-search').fill('плов');
      await page.getByTestId('city-64').click();
      await expect(page.getByTestId('address-city')).toHaveText('4000 Пловдив');
      await page.getByTestId('street').fill('ул. Капитан Райчо');
      await page.getByTestId('number').fill('12');
      await page.getByTestId('details').fill('ет. 3');

      await page.getByTestId('method-cash_on_delivery').check();
      await page.getByTestId('pay').click();
      await expect(page).toHaveURL(/\/checkout\/complete$/);
      await expect(page.getByTestId('order-number')).toContainText('is placed');
      await expect(page.getByTestId('delivery-to')).toContainText('ул. Капитан Райчо 12');
      await expect(page.getByTestId('delivery-to')).toContainText('ет. 3');
      await expect(page.getByTestId('delivery-to')).toContainText('4000 Пловдив');
    });
  });
}

test.describe('courier delivery', () => {
  test('the name, a callable phone and the destination are required before any order is made', async ({ page, request }) => {
    await mock(request, '/__test/config', { couriers: {} });
    await addToCart(page, 'http://localhost:4100', 'raw-honey');
    await page.goto('/checkout');
    await page.getByTestId('email').fill('maria@example.com');
    await page.getByTestId('shipping-3').check();
    await page.getByTestId('method-lightning').check();
    await page.getByTestId('pay').click();

    await expect(page.getByTestId('name-error')).toHaveText('Required');
    await expect(page.getByTestId('phone-error')).toHaveText('Required');
    await expect(page.getByTestId('office-error')).toHaveText('Choose an office or locker');
    await page.getByTestId('phone').fill('12 34');
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('phone-error')).toHaveText('Enter a phone number the courier can call');
    expect((await log(request)).filter(c => c.method === 'POST' && c.path === '/checkouts')).toHaveLength(0);

    // The address method: the street without a city from the courier's list is no address.
    await page.getByTestId('shipping-4').check();
    await page.getByTestId('street').fill('ул. Раковски 1');
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('city-error')).toHaveText('Choose the city from the list');
    expect((await log(request)).filter(c => c.method === 'POST' && c.path === '/checkouts')).toHaveLength(0);
  });

  test('free over the threshold: the cart says how much more, then the methods are free', async ({ page, request }) => {
    // Raw honey before VAT: 2 jars are €20 of the €22 needed, 3 jars €24 (€8 each from 3).
    await mock(request, '/__test/config', { couriers: { freeOver: 22 } });
    await addToCart(page, 'http://localhost:4100', 'raw-honey');
    await page.goto('/cart');
    await page.getByRole('button', { name: 'More' }).click();
    // €2 before VAT more, shown as the buyer pays it.
    await expect(page.getByTestId('free-delivery')).toHaveText('Add €2.40 more for free delivery.');

    await page.goto('/checkout');
    await expect(page.getByTestId('free-over-3')).toHaveText('Free over €26.40');
    await page.goto('/cart');
    await page.getByRole('button', { name: 'More' }).click();
    await expect(page.getByTestId('free-delivery')).toHaveCount(0);

    await page.goto('/checkout');
    await expect(page.getByTestId('shipping-price-3')).toHaveText('Free');
    await expect(page.getByTestId('shipping-price-4')).toHaveText('Free');
    await page.getByTestId('shipping-3').check();
    await pickSofiaOffice(page);
    await expect(page.getByTestId('summary-shipping')).toHaveText('Free');
  });

  test("the courier doesn't answer and the method has no price of its own: it says so, and no order is made", async ({ page, request }) => {
    await mock(request, '/__test/config', { couriers: { unavailable: true, officePrice: 0 } });
    await addToCart(page, 'http://localhost:4100', 'raw-honey');
    await page.goto('/checkout');
    await contact(page);
    await page.getByTestId('shipping-3').check();
    await pickSofiaOffice(page);
    await expect(page.getByTestId('courier-unavailable')).toContainText('The courier can’t price this delivery right now.');
    await expect(page.getByTestId('pay')).toBeDisabled();

    // Another method still works.
    await page.getByTestId('shipping-1').check();
    await expect(page.getByTestId('courier-unavailable')).toHaveCount(0);
    await expect(page.getByTestId('pay')).toBeEnabled();
    expect((await log(request)).filter(c => c.method === 'POST' && c.path === '/checkouts')).toHaveLength(0);
  });

  test('a store without couriers shows nothing new, and the store asks for courier methods', async ({ page, request }) => {
    await addToCart(page, 'http://localhost:4100', 'raw-honey');
    await page.goto('/checkout');
    await expect(page.getByTestId('shipping-3')).toHaveCount(0);
    await expect(page.getByTestId('courier-office')).toHaveCount(0);
    expect((await log(request)).some(c => c.path.startsWith('/store?features=courier'))).toBe(true);
  });

  test('Speedy: the same pickers ask Speedy, and the order goes through', async ({ page, request }) => {
    await mock(request, '/__test/config', { couriers: { courier: 'speedy' } });
    await addToCart(page, 'http://localhost:4100', 'raw-honey');
    await page.goto('/checkout');
    await expect(page.getByTestId('shipping-3')).toBeVisible();
    await expect(page.getByText('Спиди до офис')).toBeVisible();
    await contact(page);
    await page.getByTestId('shipping-3').check();
    await pickSofiaOffice(page);
    await expect(page.getByTestId('shipping-price-3')).toHaveText('€5.40');
    const paths = (await log(request)).map(c => c.path);
    expect(paths.some(p => p.startsWith('/couriers/speedy/'))).toBe(true);
    expect(paths.some(p => p.startsWith('/couriers/econt/'))).toBe(false);
    await page.getByTestId('method-lightning').check();
    await page.getByTestId('pay').click();
    await expect.poll(async () => (await log(request)).filter(c => c.method === 'POST' && c.path === '/checkouts').length).toBe(1);
  });

  test('in Bulgarian', async ({ page, request }) => {
    await mock(request, '/__test/config', { couriers: {} });
    const bg = 'http://localhost:4101';
    await addToCart(page, bg, 'raw-honey');
    await page.goto(`${bg}/checkout`);
    await page.getByTestId('shipping-3').check();
    await expect(page.getByTestId('shipping-price-3')).toHaveText('Според мястото');
    await expect(page.getByTestId('phone-hint')).toHaveText('Куриерът се обажда при доставка.');
    await expect(page.getByTestId('courier-office')).toContainText('Офис или автомат за получаване');
    await pickSofiaOffice(page);
    await expect(page.getByTestId('courier-office')).toContainText('Автомат');
  });
});
