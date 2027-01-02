import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import en from '../../core/i18n/en.json';
import { StorefrontApi } from '../../core/api/storefront-api';
import type { CheckoutRequest, Quote, QuoteRequest, Store, StoreCashOnDelivery } from '../../core/api/types';
import { CartStore } from '../../core/cart/cart.store';
import { CheckoutStore } from '../../core/checkout/checkout.store';
import { StoreConfig } from '../../core/store/store-config';
import { TENANT, Tenant } from '../../core/tenant/tenant';
import { CheckoutPage } from './checkout.page';

const tenant: Tenant = {
  id: 'cod-page',
  publishableKey: 'l21_pk_live_x',
  apiBase: 'https://api.test/storefront/v1',
  language: 'en',
  baseUrl: 'https://shop.test',
};

const COD: StoreCashOnDelivery = {
  fee: 1.5,
  minOrderTotal: null,
  maxOrderTotal: 300,
  requiresPhone: true,
  instructions: 'Pay the courier.',
};

function storeWith(cashOnDelivery: StoreCashOnDelivery | null, paymentMethods: Store['paymentMethods'] = ['lightning', 'card']): Store {
  return {
    name: 'Bees',
    currency: 'EUR',
    paymentMethods,
    shippingMethods: [
      { id: 1, name: 'Pickup', price: 0, requiresAddress: false, allowsCashOnDelivery: false },
      { id: 2, name: 'Courier', price: 5, requiresAddress: false, allowsCashOnDelivery: !!cashOnDelivery },
    ],
    bitcoin: { hidePrices: true, bitcoinOnly: false },
    vat: { charged: false, rate: 0 },
    checkoutAvailable: true,
    cashOnDelivery,
  } as Store;
}

/**
 * Quotes as the API: 36 € before the fee; over the maximum when `total` says so. Like CodEligibility, the delivery
 * method comes before the limits, and none chosen doesn't allow it either.
 */
function quoteFor(total: number) {
  return (request: QuoteRequest): ReturnType<StorefrontApi['quote']> => {
    const courier = request.shippingMethodId === 2;
    const reason = !courier ? 'shipping_method_not_allowed' : total > 300 ? 'above_maximum' : null;
    const codFee = request.paymentMethod === 'cash_on_delivery' && !reason ? 1.5 : null;
    // SAVE10 takes 10% off; any other code is unknown.
    const code = request.promoCode?.trim().toUpperCase();
    const applied = code === 'SAVE10';
    const discount = applied ? total / 10 : 0;
    return of({
      currency: 'EUR',
      lines: request.items.map(i => ({ ...i, name: 'Item ' + i.productId, lineTotal: total, maxQuantity: 10 })),
      subtotal: total,
      shipping: 0,
      vat: { rate: 0, amount: 0 },
      total: total - discount + (codFee ?? 0),
      totalSats: null,
      btcRate: null,
      warnings: code && !applied ? [{ code: 'promo_invalid', productId: null, message: 'No.' }] : [],
      codFee,
      cashOnDelivery: { available: !reason, reason },
      promo: code
        ? {
            code: applied ? 'SAVE10' : code,
            type: applied ? 'percentage' : null,
            amount: discount,
            amountSats: null,
            applied,
            minSubtotal: null,
          }
        : null,
    } as Quote);
  };
}

function quoteOf(request: QuoteRequest): Quote {
  let quote: Quote | undefined;
  quoteFor(36)(request).subscribe(q => (quote = q));
  return quote!;
}

/** The page setup() made last, for fill(). */
let shown: ComponentFixture<CheckoutPage>;

function setup(options: { cod?: StoreCashOnDelivery | null; total?: number; methods?: Store['paymentMethods']; reminders?: boolean } = {}) {
  sessionStorage.clear();
  localStorage.clear();
  const api = {
    quote: vi.fn(quoteFor(options.total ?? 36)),
    createCheckout: vi.fn(() =>
      of({
        checkoutToken: 'chk_1',
        checkoutId: 'c1',
        status: 'awaiting_payment',
        orderNumber: null,
        expiresAt: '2026-12-12T12:15:00Z',
        total: 37.5,
        currency: 'EUR',
        paymentMethods: [],
      }),
    ),
    pay: vi.fn(() =>
      of({
        method: 'cash_on_delivery',
        status: 'confirmed',
        orderNumber: '0000000318',
        codFee: 1.5,
        amountDueOnDelivery: 37.5,
        currency: 'EUR',
        instructions: 'Pay the courier.',
      }),
    ),
    cancel: vi.fn(() => of({ status: 'cancelled' })),
    status: vi.fn(() => of({ status: null, etag: null })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [{ provide: TENANT, useValue: tenant }, { provide: StorefrontApi, useValue: api }, provideRouter([])],
  });
  TestBed.inject(StoreConfig).store.set({
    ...storeWith(options.cod === undefined ? COD : options.cod, options.methods),
    remindersOffered: options.reminders ?? false,
  });
  TestBed.inject(CartStore).add(1, 1);
  const fixture = TestBed.createComponent(CheckoutPage);
  shown = fixture;
  fixture.detectChanges();
  const page = fixture.componentInstance;
  const el = fixture.nativeElement as HTMLElement;
  const q = (id: string) => el.querySelector<HTMLInputElement>(`[data-testid="${id}"]`);
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  return { fixture, page, el, q, api, render };
}

/** Fills the form in, and lets the page ask for its total, as it has before any buyer can click. */
const fill = (page: CheckoutPage, phone = '') => {
  page.form.patchValue({ email: 'buyer@example.com', name: 'Maria Petrova', phone, shippingMethodId: 2, method: 'cash_on_delivery' });
  shown.detectChanges();
};

describe('cash on delivery on the checkout page', () => {
  it('is not offered when the store has none', async () => {
    const { q, render } = setup({ cod: null });
    await render();
    expect(q('cod')).toBeNull();
  });

  it('offers it with its fee; chosen, the quote asks for it and the summary shows the fee and the total on delivery', async () => {
    const { page, q, el, api, render } = setup();
    await render();
    expect(q('cod')?.textContent).toContain(en['checkout.cod.option']);
    expect(q('cod')?.textContent).toContain('1.50');

    fill(page, '0888');
    await render();
    expect(api.quote).toHaveBeenLastCalledWith(expect.objectContaining({ paymentMethod: 'cash_on_delivery', shippingMethodId: 2 }));
    expect(q('cod-fee')?.textContent).toContain('1.50');
    expect(el.textContent).toContain(en['checkout.cod.total']);
    expect(q('checkout-total')?.textContent).toContain('37.50');
    expect(q('cod-instructions')?.textContent).toContain('Pay the courier.');
    expect(q('pay')?.textContent).toContain(en['checkout.cod.place']);
  });

  it('asks for the phone only when cash on delivery is chosen and the store requires it', async () => {
    const { page, render } = setup();
    page.form.patchValue({ email: 'buyer@example.com', shippingMethodId: 2, method: 'card' });
    await render();
    expect(page.phoneRequired()).toBe(false);

    fill(page);
    await render();
    expect(page.phoneRequired()).toBe(true);
    await page.submit();
    expect(page.form.controls.phone.hasError('required')).toBe(true);

    const optional = setup({ cod: { ...COD, requiresPhone: false } });
    fill(optional.page);
    await optional.render();
    expect(optional.page.phoneRequired()).toBe(false);
  });

  it('is greyed out with the reason above the maximum', async () => {
    const { q, render, page } = setup({ total: 320 });
    page.form.patchValue({ shippingMethodId: 2 });
    await render();
    expect(q('method-cash_on_delivery')?.disabled).toBe(true);
    expect(q('cod-note')?.textContent).toContain('Not available for orders over');
    expect(q('cod-note')?.textContent).toContain('300.00');
  });

  it('chosen, a delivery method that does not allow it cannot be picked, and the one that does is picked', async () => {
    const { page, q, render } = setup();
    page.form.patchValue({ shippingMethodId: 1 });
    await render();
    expect(q('method-cash_on_delivery')?.disabled).toBe(false);
    expect(q('cod-note')?.textContent).toContain(en['checkout.cod.reason.shipping_method_not_allowed']);

    page.form.patchValue({ method: 'cash_on_delivery' });
    await render();
    expect(page.form.controls.shippingMethodId.value).toBe(2);
    expect(q('shipping-1')?.disabled).toBe(true);
    expect(q('shipping-2')?.disabled).toBe(false);
  });

  it('a store with cash on delivery alone can take orders', async () => {
    const { page, q, render } = setup({ methods: [] });
    await render();
    expect(page.form.controls.method.value).toBe('cash_on_delivery');
    expect(q('pay')?.disabled).toBe(false);
  });

  it('placing the order confirms it at once and goes to the confirmation page', async () => {
    const { page, api } = setup();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fill(page, '0888 123 456');
    await page.submit();

    expect(api.createCheckout).toHaveBeenCalledTimes(1);
    expect(api.pay).toHaveBeenCalledWith('chk_1', 'cash_on_delivery');
    expect(navigate).toHaveBeenCalledWith(['/checkout/complete'], { replaceUrl: true });
    expect(TestBed.inject(CheckoutStore).completed()?.orderNumber).toBe('0000000318');
  });

  it('the total changed while the page was open: nothing is placed until the buyer has seen the new one', async () => {
    const { page, q, api, render } = setup();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fill(page, '0888');
    await render();
    expect(q('checkout-total')?.textContent).toContain('37.50');

    api.quote.mockImplementation(quoteFor(50));
    await page.submit();
    await render();
    expect(api.createCheckout).not.toHaveBeenCalled();
    expect(page.error()).toBe(en['checkout.cod.totalChanged']);
    expect(q('checkout-total')?.textContent).toContain('51.50');

    await page.submit();
    expect(api.createCheckout).toHaveBeenCalledTimes(1);
    expect(api.pay).toHaveBeenCalledWith('chk_1', 'cash_on_delivery');
  });

  it('the total could not be asked for again: nothing is placed', async () => {
    const { page, api, render } = setup();
    fill(page, '0888');
    await render();
    api.quote.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 0 })) as never);
    await page.submit();
    expect(api.createCheckout).not.toHaveBeenCalled();
    expect(page.error()).toBe(en['error.network']);
  });

  it('no answer to the order: asked for again with its key and let go before the total is, and a new price is still seen first', async () => {
    const { page, api } = setup();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fill(page, '0888');
    api.createCheckout.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 0 })) as never);
    await page.submit();
    expect(page.error()).toBe(en['error.network']);

    // The price went up meanwhile.
    api.quote.mockImplementation(quoteFor(50));
    api.quote.mockClear();
    await page.submit();
    const keys = (api.createCheckout.mock.calls as unknown as [CheckoutRequest, string][]).map(c => c[1]);
    expect(keys.length).toBe(2);
    expect(keys[1]).toBe(keys[0]);
    expect(api.cancel).toHaveBeenCalledWith('chk_1');
    expect(api.cancel.mock.invocationCallOrder[0]).toBeLessThan(api.quote.mock.invocationCallOrder[0]);
    expect(page.error()).toBe(en['checkout.cod.totalChanged']);
    expect(api.pay).not.toHaveBeenCalled();

    await page.submit();
    expect(api.pay).toHaveBeenCalledTimes(1);
  });

  it("refused (no phone): the order is cancelled, so its stock isn't held, and the buyer reads why", async () => {
    const { page, api } = setup({ cod: { ...COD, requiresPhone: false } });
    api.pay.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 422, error: { code: 'cod_not_available', reason: 'phone_required' } })) as never,
    );
    fill(page);
    await page.submit();

    expect(api.cancel).toHaveBeenCalledWith('chk_1');
    expect(page.error()).toBe(en['checkout.cod.reason.phone_required']);
    expect(page.form.controls.phone.hasError('required')).toBe(true);
    expect(TestBed.inject(CheckoutStore).checkout()).toBeNull();
  });

  it('no answer at all: the order stays open and the next try confirms it, without a second order', async () => {
    const { page, api } = setup();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    api.pay.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 0 })) as never);
    fill(page, '0888');
    await page.submit();
    expect(page.error()).toBe(en['error.network']);
    expect(api.cancel).not.toHaveBeenCalled();

    await page.submit();
    expect(api.createCheckout).toHaveBeenCalledTimes(1);
    expect(api.pay).toHaveBeenCalledTimes(2);
  });

  it('no answer, but the order was confirmed: changing a field and trying again goes to that order, never a second one', async () => {
    const { page, api } = setup();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    api.pay.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 0 })) as never);
    fill(page, '0888');
    await page.submit();

    // The server confirmed it: a confirmed order can't be cancelled, and its status says so.
    api.cancel.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409, error: { code: 'checkout_not_awaiting' } })) as never);
    api.status.mockReturnValue(
      of({
        status: {
          status: 'confirmed',
          orderNumber: '0000000318',
          method: 'cash_on_delivery',
          paymentStatus: 'awaiting_cash_on_delivery',
          amountDueOnDelivery: 37.5,
        },
        etag: null,
      }) as never,
    );
    page.form.patchValue({ phone: '0888 999 999' });
    await page.submit();

    expect(api.createCheckout).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(['/checkout/complete'], { replaceUrl: true });
    expect(TestBed.inject(CheckoutStore).completed()?.orderNumber).toBe('0000000318');
  });

  it('refused because a Bitcoin payment waits for confirmation: to the pay page, the order neither cancelled nor made twice', async () => {
    const { page, api } = setup();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    api.pay.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409, error: { code: 'payment_processing' } })) as never);
    fill(page, '0888');
    await page.submit();

    expect(navigate).toHaveBeenCalledWith(['/checkout/pay']);
    expect(api.cancel).not.toHaveBeenCalled();
    expect(api.createCheckout).toHaveBeenCalledTimes(1);
    expect(TestBed.inject(CheckoutStore).checkout()).toMatchObject({ token: 'chk_1', processing: true });
    expect(page.error()).toBeNull();
  });

  it('a phone of spaces alone is no phone: nothing is sent', async () => {
    const { page, api } = setup();
    fill(page, '   ');
    await page.submit();
    expect(page.form.controls.phone.invalid).toBe(true);
    expect(api.createCheckout).not.toHaveBeenCalled();
  });

  it('paying online again drops the phone\'s "Required" at once', async () => {
    const { page, q, render } = setup();
    fill(page);
    await page.submit();
    await render();
    expect(q('phone-error')).not.toBeNull();

    page.form.patchValue({ method: 'card' });
    await render();
    expect(page.form.controls.phone.valid).toBe(true);
    expect(q('phone-error')).toBeNull();
  });

  it('over the maximum with any delivery: greyed out with that reason, though the API names the delivery method first', async () => {
    const { page, q, render } = setup({ total: 320 });
    page.form.patchValue({ shippingMethodId: 1 });
    await render();
    expect(q('method-cash_on_delivery')?.disabled).toBe(true);
    expect(q('cod-note')?.textContent).toContain('Not available for orders over');
    expect(page.form.controls.shippingMethodId.value).toBe(1);
  });

  it('a group of variants in the cart (422 variant_required): it leaves the cart, and the buyer reads why', async () => {
    const { page, api } = setup();
    const cart = TestBed.inject(CartStore);
    cart.add(900, 1);
    api.createCheckout.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 422, error: { code: 'variant_required', productIds: [900] } })) as never,
    );
    fill(page, '0888 123 456');
    await page.submit();

    expect(page.error()).toBe(en['cart.variantRequired']);
    expect(cart.items()).toEqual([{ productId: 1, quantity: 1 }]);
  });

  it('nothing about the delivery method before one is chosen', async () => {
    const { q, render } = setup();
    await render();
    expect(q('method-cash_on_delivery')?.disabled).toBe(false);
    expect(q('cod-note')?.textContent).toContain(en['checkout.cod.optionHint']);
  });
});

describe('delivery prices on the checkout page', () => {
  it('show with VAT, as the buyer pays them; free delivery shows no price', async () => {
    const { q, render } = setup();
    const config = TestBed.inject(StoreConfig);
    config.store.set({ ...config.store()!, vat: { charged: true, rate: 20 } });
    await render();
    expect(q('shipping-price-2')?.textContent).toMatch(/6\.00\s+incl\. 20% VAT/);
    expect(q('shipping-price-1')?.textContent?.trim()).toBe('');
  });

  it('say nothing of VAT in a store that charges none', async () => {
    const { q, render } = setup();
    await render();
    expect(q('shipping-price-2')?.textContent?.trim()).toMatch(/5\.00$/);
    expect(q('checkout-total')).not.toBeNull();
    expect(q('checkout-before-vat')).toBeNull();
  });
});

describe('quote errors on the checkout page', () => {
  const offline = () => throwError(() => new HttpErrorResponse({ status: 0 }));

  it('a quote that failed is forgotten once the next one comes back', async () => {
    const { page, api, render } = setup();
    api.quote.mockReturnValueOnce(offline() as never);
    page.form.patchValue({ shippingMethodId: 1 });
    await render();
    expect(page.error()).toBe(en['error.network']);

    page.form.patchValue({ shippingMethodId: 2 });
    await render();
    expect(page.error()).toBeNull();
  });

  it('an error from placing the order stays when the quote comes back', async () => {
    const { page, api, render } = setup();
    api.createCheckout.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 409, error: { code: 'too_many_open_checkouts' } })) as never,
    );
    fill(page, '0888 123 456');
    await page.submit();
    expect(page.error()).toBe(en['error.too_many_open_checkouts']);

    TestBed.inject(CartStore).add(1, 1);
    await render();
    expect(page.error()).toBe(en['error.too_many_open_checkouts']);
  });
});

describe('the total the buyer agrees to', () => {
  const offline = () => throwError(() => new HttpErrorResponse({ status: 0 }));
  const pay = (q: ReturnType<typeof setup>['q']) => q('pay') as unknown as HTMLButtonElement;

  it('the order waits for any quote on its way', async () => {
    const { page, api, q, render } = setup();
    fill(page, '0888 123 456');
    await render();
    expect(pay(q).disabled).toBe(false);

    const answer = new Subject<Quote>();
    api.quote.mockReturnValue(answer as never);
    TestBed.inject(CartStore).add(1, 1);
    await render();
    expect(pay(q).disabled).toBe(true);
    await page.submit();
    expect(api.createCheckout).not.toHaveBeenCalled();

    quoteFor(72)({ items: [{ productId: 1, quantity: 2 }], shippingMethodId: 2, paymentMethod: 'cash_on_delivery' }).subscribe(quote =>
      answer.next(quote),
    );
    await render();
    expect(pay(q).disabled).toBe(false);
  });

  it('cash on delivery after a failed quote: the click asks for the total again, the next one places the order', async () => {
    const { page, api, q, render } = setup();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    api.quote.mockReturnValue(offline() as never);
    fill(page, '0888 123 456');
    await render();
    expect(q('checkout-total')).toBeNull(); // never the total of another choice
    expect(q('quote-retry')).not.toBeNull();

    api.quote.mockImplementation(quoteFor(36));
    await page.submit();
    await render();
    expect(api.createCheckout).not.toHaveBeenCalled();
    expect(q('checkout-total')?.textContent).toContain('37.50');
    expect(q('quote-retry')).toBeNull();
    expect(page.error()).toBeNull();

    await page.submit();
    expect(api.createCheckout).toHaveBeenCalledTimes(1);
  });
});

describe('what the API refuses about the cart', () => {
  const refuse = (api: ReturnType<typeof setup>['api'], status: number, error: object) =>
    api.createCheckout.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status, error })) as never);

  it('an item gone off sale leaves the cart, and the buyer reads why', async () => {
    const { page, api } = setup();
    const cart = TestBed.inject(CartStore);
    cart.add(7, 2);
    refuse(api, 422, { code: 'validation_failed', errors: { 'items[1].productId': ["This product isn't available."] } });
    fill(page, '0888 123 456');
    await page.submit();
    expect(cart.items()).toEqual([{ productId: 1, quantity: 1 }]);
    expect(page.error()).toBe(en['cart.warning.product_unavailable']);
  });

  it("a quantity over the line's maximum asks for a new quote; the form's own errors still point at the form", async () => {
    const { page, api } = setup();
    fill(page, '0888 123 456');
    refuse(api, 422, { code: 'validation_failed', errors: { 'items[0].quantity': ['At most 1 per line.'] } });
    const quotes = api.quote.mock.calls.length;
    await page.submit();
    expect(page.error()).toBe(en['checkout.cartProblem']);
    expect(api.quote.mock.calls.length).toBeGreaterThan(quotes);

    refuse(api, 422, { code: 'validation_failed', errors: { shippingMethodId: ['Unknown shipping method.'] } });
    await page.submit();
    expect(page.error()).toBe(en['error.validation_failed']);
  });

  it('a sold-out item is never "Only 0 left"', async () => {
    const { page, api, el, render } = setup();
    refuse(api, 409, { code: 'insufficient_stock', lines: [{ productId: 1, requested: 1, available: 0 }] });
    fill(page, '0888 123 456');
    await page.submit();
    await render();
    expect(TestBed.inject(CartStore).items()).toEqual([]);
    // The cart is empty now: the reason still shows.
    expect(el.textContent).toContain('Item 1 is sold out, so it was taken out of your cart.');
  });

  it("a quote's warnings show, and bring the cart to what can be bought", async () => {
    const { page, api, el, render } = setup();
    const cart = TestBed.inject(CartStore);
    const line = (productId: number, name: string, quantity: number, maxQuantity: number) => ({ productId, name, quantity, maxQuantity });
    api.quote.mockImplementationOnce(request =>
      of({
        ...quoteOf(request),
        lines: [line(1, 'Honey', 5, 2), line(2, 'Candle', 1, 0)],
        warnings: [
          { code: 'quantity_over_max', productId: 1, message: '' },
          { code: 'out_of_stock', productId: 2, message: '' },
          { code: 'product_unavailable', productId: 3, message: '' },
          { code: 'some_new_code', productId: 1, message: '' },
        ],
      } as Quote),
    );
    cart.replace([
      { productId: 1, quantity: 5 },
      { productId: 2, quantity: 1 },
      { productId: 3, quantity: 1 },
    ]);
    await render();
    expect(cart.items()).toEqual([{ productId: 1, quantity: 2 }]);
    expect(page.warnings()).toEqual([
      "You can order at most 2 of Honey. We've updated your quantity.",
      'Candle is sold out, so it was taken out of your cart.',
      en['cart.warning.product_unavailable'],
      en['error.unknown'],
    ]);
    expect(el.querySelectorAll('[data-testid="checkout-warning"]').length).toBe(4);
  });
});

describe('address fields', () => {
  it('spaces alone, or too long for the API, are said at the field; nothing is sent', async () => {
    const { page, api } = setup();
    const config = TestBed.inject(StoreConfig);
    config.store.update(s => ({ ...s!, shippingMethods: s!.shippingMethods.map(m => ({ ...m, requiresAddress: true })) }));
    page.form.patchValue({ line1: '   ', city: 'x'.repeat(101), country: 'BG', postcode: 'x'.repeat(21) });
    fill(page, '0888 123 456');
    await page.submit();
    expect(page.fieldError('line1')).toBe(en['checkout.required']);
    expect(page.fieldError('city')).toBe('At most 100 characters');
    expect(page.fieldError('postcode')).toBe('At most 20 characters');
    expect(page.fieldError('email')).toBeNull();
    expect(api.createCheckout).not.toHaveBeenCalled();
  });
});

describe('promo codes on the checkout page', () => {
  it('the order sends the code the quote applied, and keeps it for the confirmation page', async () => {
    const { page, api, el, render } = setup();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    TestBed.inject(CartStore).setPromo(' save10 ');
    await render();
    expect(api.quote).toHaveBeenLastCalledWith(expect.objectContaining({ promoCode: 'save10' }));
    expect(el.querySelector('[data-testid="checkout-discount"]')?.textContent).toContain('3.60');

    fill(page, '0888 123 456');
    await page.submit();
    expect(api.createCheckout).toHaveBeenCalledWith(expect.objectContaining({ promoCode: 'SAVE10' }), expect.any(String));
    expect(TestBed.inject(CheckoutStore).completed()?.promo).toEqual({ code: 'SAVE10', type: 'percentage', amount: 3.6 });
  });

  it('a code the quote refused is not sent: a request without a code is as before promo codes', async () => {
    const { page, api, render } = setup();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    TestBed.inject(CartStore).setPromo('NOPE');
    await render();
    fill(page, '0888 123 456');
    await page.submit();
    expect(api.createCheckout.mock.calls[0]).toEqual([expect.not.objectContaining({ promoCode: expect.anything() }), expect.any(String)]);
  });

  it('refused at checkout (one use per buyer): the buyer reads why, and nothing is placed', async () => {
    const { page, api, render } = setup();
    api.createCheckout.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 422, error: { code: 'promo_invalid', reason: 'promo_used_up' } })) as never,
    );
    TestBed.inject(CartStore).setPromo('SAVE10');
    await render();
    fill(page, '0888 123 456');
    await page.submit();
    expect(page.error()).toBe(en['promo.usedUp']);
    expect(api.pay).not.toHaveBeenCalled();
  });
});

describe('promo codes when a quote fails', () => {
  const offline = () => throwError(() => new HttpErrorResponse({ status: 0 }));

  it('never locks the order: the code still shows with ×, and the order sends it to be checked there', async () => {
    const { page, api, q, render } = setup();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    api.quote.mockReturnValue(offline() as never);
    page.quote.set(null);
    TestBed.inject(CartStore).setPromo('SAVE10');
    await render();

    expect(page.error()).toBe(en['error.network']);
    expect(page.pricing()).toBe(false);
    expect(q('promo-chip')?.textContent).toContain('SAVE10');
    // Paid online: the pay page shows the total before anything is paid.
    page.form.patchValue({ email: 'buyer@example.com', shippingMethodId: 2, method: 'lightning' });
    await render();
    expect((q('pay') as unknown as HTMLButtonElement).disabled).toBe(false);

    await page.submit();
    expect(api.createCheckout).toHaveBeenCalledWith(expect.objectContaining({ promoCode: 'SAVE10' }), expect.any(String));
  });

  it('the checkout refusing it as unknown lets it go, so it is never sent again', async () => {
    const { page, api, render } = setup();
    api.quote.mockReturnValue(offline() as never);
    api.createCheckout.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 422, error: { code: 'promo_invalid', reason: 'promo_invalid' } })) as never,
    );
    page.quote.set(null);
    const cart = TestBed.inject(CartStore);
    cart.setPromo('NOPE');
    await render();
    page.form.patchValue({ email: 'buyer@example.com', shippingMethodId: 2, method: 'lightning' });
    await page.submit();

    expect(page.error()).toBe(en['promo.invalid']);
    expect(cart.promo()).toBeNull();
    expect(cart.promoRefusal()?.code).toBe('NOPE');
  });

  it('waits only while the quote for a new code is on its way', async () => {
    const { page, api, render } = setup();
    const answer = new Subject<Quote>();
    api.quote.mockReturnValue(answer as never);
    TestBed.inject(CartStore).setPromo('SAVE10');
    await render();
    expect(page.pricing()).toBe(true);

    quoteFor(36)({ items: [{ productId: 1, quantity: 1 }], promoCode: 'SAVE10' }).subscribe(quote => answer.next(quote));
    await render();
    expect(page.pricing()).toBe(false);
    expect(page.promo()?.code).toBe('SAVE10');
  });
});

/** The body of the first POST /checkouts. */
const sentRequest = (api: ReturnType<typeof setup>['api']) => (api.createCheckout.mock.calls[0] as unknown as [CheckoutRequest])[0];

describe('the reminder tick box on the checkout page', () => {
  it('is not shown when the store does not offer reminders, and no consent is sent', async () => {
    const { page, q, api, render } = setup();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    await render();
    expect(q('reminder-consent')).toBeNull();

    page.form.patchValue({ reminder: true });
    fill(page, '0888');
    await page.submit();
    const request = sentRequest(api);
    expect(request.reminderConsent).toBeUndefined();
    expect(request).toMatchObject({ language: 'en', source: 'store' });
  });

  it('offered, it is shown unticked; left so, the order sends no consent', async () => {
    const { page, q, api, render } = setup({ reminders: true });
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    await render();
    expect(q('reminder-consent')).not.toBeNull();
    expect(q('reminder-consent')?.checked).toBe(false);
    expect(q('reminder-consent')?.closest('label')?.textContent).toContain(en['checkout.reminderConsent']);

    fill(page, '0888');
    await page.submit();
    const request = sentRequest(api);
    expect(request.reminderConsent).toBeUndefined();
    expect(request.source).toBe('store');
  });

  it('ticked, the order sends the consent with the language and the source', async () => {
    const { page, q, api, render } = setup({ reminders: true });
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    await render();
    q('reminder-consent')!.click();
    await render();

    fill(page, '0888');
    await page.submit();
    expect(api.createCheckout).toHaveBeenCalledWith(
      expect.objectContaining({ reminderConsent: true, language: 'en', source: 'store' }),
      expect.any(String),
    );
  });
});
