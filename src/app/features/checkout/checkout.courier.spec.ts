import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { StorefrontApi } from '../../core/api/storefront-api';
import type { Quote, QuoteRequest, ShippingMethod, Store } from '../../core/api/types';
import { CartStore } from '../../core/cart/cart.store';
import { CheckoutStore } from '../../core/checkout/checkout.store';
import { By } from '@angular/platform-browser';
import en from '../../core/i18n/en.json';
import { StoreConfig } from '../../core/store/store-config';
import { TENANT, Tenant } from '../../core/tenant/tenant';
import { CheckoutPage } from './checkout.page';
import { CourierDeliveryComponent } from './courier-delivery.component';

// Courier delivery on the checkout page (loom21 docs/loom21-couriers-plan.md §7, §8): the picker in place of the address
// form, name and phone required, the destination in the quote and the checkout, live and free prices, a courier that
// can't price it, and the confirmation page's delivery.

const tenant: Tenant = {
  id: 'courier-page',
  publishableKey: 'l21_pk_live_x',
  apiBase: 'https://api.test/storefront/v1',
  language: 'en',
  baseUrl: '',
};

const courier = (id: number, deliveryType: 'office' | 'address', extra: Partial<ShippingMethod> = {}): ShippingMethod => ({
  id,
  name: deliveryType === 'office' ? 'Econt office' : 'Econt address',
  price: 4,
  requiresAddress: false,
  allowsCashOnDelivery: false,
  deliveryType,
  courier: 'econt',
  freeOverAmount: null,
  priceIsLive: deliveryType === 'office',
  ...extra,
});
const SOFIA = {
  code: '1127',
  kind: 'office',
  name: 'Sofia Centre',
  city: 'Sofia',
  postcode: '1000',
  address: 'Graf Ignatiev 15',
  lat: null,
  lng: null,
};

/** Quotes as the API: a live office method costs 4 without an office, 4.50 with one; `unavailable`: the courier fails. */
function quoteFor(subtotal: number, unavailable: boolean) {
  return (request: QuoteRequest): ReturnType<StorefrontApi['quote']> => {
    const office = request.shippingMethodId === 3;
    const chosen = !!request.delivery?.officeCode;
    const free = subtotal >= 50;
    const shipping = !office ? 0 : free ? 0 : unavailable && chosen ? 0 : chosen ? 4.5 : 4;
    return of({
      currency: 'EUR',
      lines: [],
      subtotal,
      shipping,
      vat: { rate: 0, amount: 0 },
      total: subtotal + shipping,
      totalSats: null,
      btcRate: null,
      warnings: unavailable && chosen && !free ? [{ code: 'courier_unavailable', productId: null, message: '' }] : [],
      codFee: null,
      cashOnDelivery: null,
      shippingEstimated: office && !chosen && !free,
    } as Quote);
  };
}

function setup(options: { subtotal?: number; unavailable?: boolean; freeOver?: number | null } = {}) {
  sessionStorage.clear();
  localStorage.clear();
  const api = {
    quote: vi.fn(quoteFor(options.subtotal ?? 20, !!options.unavailable)),
    courierOffices: vi.fn(() => of([SOFIA])),
    courierCities: vi.fn(() => of([])),
    createCheckout: vi.fn(() =>
      of({
        checkoutToken: 'chk_1',
        checkoutId: 'c1',
        status: 'awaiting_payment',
        orderNumber: null,
        expiresAt: '2026-12-22T12:15:00Z',
        total: 24.5,
        currency: 'EUR',
        paymentMethods: ['lightning'],
      }),
    ),
    pay: vi.fn(() => of({ method: 'lightning', status: null, hostedPaymentUrl: 'https://pay.test/1', expiresAt: null })),
    cancel: vi.fn(() => of({ status: 'cancelled' })),
    status: vi.fn(() => of({ status: null, etag: null })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [{ provide: TENANT, useValue: tenant }, { provide: StorefrontApi, useValue: api }, provideRouter([])],
  });
  TestBed.inject(StoreConfig).store.set({
    name: 'Bees',
    currency: 'EUR',
    paymentMethods: ['lightning'],
    shippingMethods: [
      {
        id: 1,
        name: 'Pickup',
        price: 0,
        requiresAddress: false,
        allowsCashOnDelivery: false,
        deliveryType: 'flat',
        courier: null,
        freeOverAmount: null,
        priceIsLive: false,
      },
      courier(3, 'office', { freeOverAmount: options.freeOver === undefined ? 50 : options.freeOver }),
      courier(4, 'address', { price: 6 }),
    ],
    bitcoin: { hidePrices: true, bitcoinOnly: false },
    vat: { charged: false, rate: 0 },
    checkoutAvailable: true,
    cashOnDelivery: null,
  } as unknown as Store);
  TestBed.inject(CartStore).add(1, 1);
  const fixture = TestBed.createComponent(CheckoutPage);
  fixture.detectChanges();
  const page = fixture.componentInstance;
  const el = fixture.nativeElement as HTMLElement;
  const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  // The office picked in the picker, as the buyer does (placing the order asks the picker for it).
  const pick = async () => {
    await render();
    fixture.debugElement.query(By.directive(CourierDeliveryComponent)).componentInstance.pickOffice(SOFIA);
  };
  return { page, el, q, api, render, pick };
}

describe('courier delivery on the checkout page', () => {
  it('an office method shows its picker instead of the address form, and the phone and name become required', async () => {
    const { page, q, render } = setup();
    page.form.patchValue({ email: 'b@example.com', shippingMethodId: 3 });
    await render();
    expect(q('courier-office')).not.toBeNull();
    expect(q('address')).toBeNull();
    expect(q('phone-hint')?.textContent).toContain(en['checkout.phoneForCourier']);

    await page.submit();
    expect(page.form.controls.name.hasError('required')).toBe(true);
    expect(page.form.controls.phone.hasError('required')).toBe(true);
    await render();
    expect(q('office-error')).not.toBeNull();
    expect(q('checkout-error')?.textContent).toContain(en['error.validation_failed']);

    const phone = q('phone') as HTMLInputElement;
    phone.value = '12 34';
    phone.dispatchEvent(new Event('input'));
    await render();
    expect(page.form.controls.phone.hasError('phone')).toBe(true);
    expect(q('phone-error')?.textContent).toContain(en['checkout.invalidPhone']);
  });

  it('the address method shows the address picker; pickup asks for neither', async () => {
    const { page, q, render } = setup();
    page.form.patchValue({ shippingMethodId: 4 });
    await render();
    expect(q('courier-address')).not.toBeNull();
    expect(q('courier-office')).toBeNull();
    page.form.patchValue({ shippingMethodId: 1 });
    await render();
    expect(q('courier-address')).toBeNull();
    expect(page.phoneRequired()).toBe(false);
    expect(page.form.controls.name.hasError('required')).toBe(false);
  });

  it('a live method says its price depends on the office until one is chosen, then the quoted price', async () => {
    const { page, q, api, render, pick } = setup();
    page.form.patchValue({ shippingMethodId: 3 });
    await render();
    expect(q('shipping-price-3')?.textContent).toContain(en['checkout.priceOnDestination']);
    expect(q('shipping-price-4')?.textContent).toContain('6.00');
    expect(q('summary-shipping')?.textContent).toContain(en['checkout.estimated']);
    expect(q('free-over-3')?.textContent).toContain('Free over');

    await pick();
    await render();
    expect(api.quote).toHaveBeenLastCalledWith(expect.objectContaining({ shippingMethodId: 3, delivery: { officeCode: '1127' } }));
    expect(q('shipping-price-3')?.textContent).toContain('4.50');
    expect(q('summary-shipping')?.textContent).toContain('4.50');
  });

  it('another delivery method lets the office go, and its quote has no delivery', async () => {
    const { page, api, render, pick } = setup();
    page.form.patchValue({ shippingMethodId: 3 });
    await pick();
    await render();
    page.form.patchValue({ shippingMethodId: 1 });
    await render();
    expect(page.delivery()).toBeNull();
    expect(api.quote.mock.lastCall?.[0]).not.toHaveProperty('delivery');
  });

  it('over the threshold the method says Free', async () => {
    const { page, q, render } = setup({ subtotal: 60 });
    page.form.patchValue({ shippingMethodId: 3 });
    await render();
    expect(q('shipping-price-3')?.textContent).toContain(en['checkout.free']);
    expect(q('free-over-3')).toBeNull();
    expect(q('summary-shipping')?.textContent).toContain(en['checkout.free']);
  });

  it('a courier that can’t price it: the notice, and the order isn’t placed', async () => {
    const { page, q, api, render, pick } = setup({ unavailable: true, freeOver: null });
    page.form.patchValue({ email: 'b@example.com', name: 'Maria', phone: '0888123456', shippingMethodId: 3 });
    await pick();
    await render();
    expect(q('courier-unavailable')?.textContent).toContain(en['checkout.courierUnavailable']);
    expect((q('pay') as HTMLButtonElement).disabled).toBe(true);
    await page.submit();
    expect(api.createCheckout).not.toHaveBeenCalled();
  });

  it('the checkout carries the office, and the confirmation page gets its name and address', async () => {
    const { page, api, render, pick } = setup();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    vi.spyOn(window, 'open').mockReturnValue(null);
    page.form.patchValue({ email: 'b@example.com', name: ' Maria ', phone: '0888 123 456', shippingMethodId: 3 });
    await pick();
    await render();
    await page.submit();

    expect(api.createCheckout).toHaveBeenCalledTimes(1);
    const request = (api.createCheckout.mock.calls[0] as unknown[])[0];
    expect(request).toEqual(
      expect.objectContaining({
        shippingMethodId: 3,
        delivery: { officeCode: '1127' },
        buyer: expect.objectContaining({ name: 'Maria', phone: '0888 123 456', shippingAddress: null }),
      }),
    );
    expect(TestBed.inject(CheckoutStore).checkout()?.delivery).toEqual({
      kind: 'office',
      title: 'Sofia Centre',
      lines: ['Graf Ignatiev 15', '1000 Sofia'],
      locker: false,
    });
  });
});
