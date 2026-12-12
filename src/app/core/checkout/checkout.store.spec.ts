import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { StorefrontApi } from '../api/storefront-api';
import type { Checkout, CheckoutStatus, Payment } from '../api/types';
import { TENANT, Tenant } from '../tenant/tenant';
import { CheckoutStore } from './checkout.store';

const tenant: Tenant = {
  id: 'cod-shop',
  publishableKey: 'l21_pk_live_x',
  apiBase: 'https://api.test/storefront/v1',
  language: 'en',
  baseUrl: 'https://shop.test',
};

const created: Checkout = {
  checkoutToken: 'chk_1',
  checkoutId: 'c1',
  status: 'awaiting_payment',
  orderNumber: null,
  expiresAt: '2026-12-12T12:15:00Z',
  total: 37.5,
  currency: 'EUR',
  paymentMethods: ['lightning', 'card'],
};

const confirmed: Payment = {
  paymentId: 'cod_1',
  method: 'cash_on_delivery',
  processor: 'cash_on_delivery',
  amountSats: null,
  bolt11: null,
  onchainAddress: null,
  bip21: null,
  expiresAt: null,
  hostedPaymentUrl: null,
  status: 'confirmed',
  orderNumber: '0000000318',
  codFee: 1.5,
  amountDueOnDelivery: 39.3,
  currency: 'EUR',
  instructions: 'Pay the courier.',
};

const status = (over: Partial<CheckoutStatus>): CheckoutStatus => ({
  status: 'confirmed',
  orderNumber: '0000000318',
  expiresAt: '2026-12-12T12:15:00Z',
  paidAt: null,
  method: 'cash_on_delivery',
  total: 39.3,
  currency: 'EUR',
  buyerEmail: 'b***@example.com',
  receiptUrl: null,
  hostedPaymentUrl: null,
  paymentStatus: 'awaiting_cash_on_delivery',
  amountDueOnDelivery: 39.3,
  ...over,
});

function setup(statusAnswer: CheckoutStatus = status({})) {
  sessionStorage.clear();
  const api = {
    createCheckout: vi.fn(() => of(created)),
    pay: vi.fn(() => of(confirmed)),
    status: vi.fn(() => of({ status: statusAnswer, etag: null })),
    cancel: vi.fn(() => of(status({ status: 'cancelled' }))),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      { provide: TENANT, useValue: tenant },
      { provide: StorefrontApi, useValue: api },
    ],
  });
  return { store: TestBed.inject(CheckoutStore), api };
}

const request = { items: [{ productId: 1, quantity: 1 }], buyer: { email: 'b@example.com', phone: '0888 123 456' } };

describe('cash on delivery in the checkout store', () => {
  it('confirms the open checkout as a finished order: kept for the confirmation page, nothing left to pay or poll', async () => {
    const { store, api } = setup();
    await store.start(request);
    const order = await store.confirmCashOnDelivery();

    expect(api.pay).toHaveBeenCalledWith('chk_1', 'cash_on_delivery');
    expect(order).toEqual({
      orderNumber: '0000000318',
      buyerEmail: null,
      receiptUrl: null,
      method: 'cash_on_delivery',
      token: 'chk_1',
      paymentStatus: 'awaiting_cash_on_delivery',
      amountDueOnDelivery: 39.3,
      codFee: 1.5,
      instructions: 'Pay the courier.',
    });
    expect(store.completed()).toEqual(order);
    expect(store.checkout()).toBeNull();
    expect(api.status).not.toHaveBeenCalled();
  });

  it('a checkout the poll finds confirmed is a finished order, never "expired"', async () => {
    const { store } = setup();
    await store.start(request);
    const onEnd = vi.fn();
    store.startPolling(onEnd);

    await vi.waitFor(() => expect(onEnd).toHaveBeenCalled());
    expect(onEnd.mock.calls[0][0].status).toBe('confirmed');
    expect(store.checkout()).toBeNull();
    expect(store.completed()).toMatchObject({ orderNumber: '0000000318', method: 'cash_on_delivery', token: 'chk_1' });
  });

  it('a paid online order keeps no token: there is nothing to ask about later', async () => {
    const { store } = setup(status({ status: 'paid', method: 'lightning', paymentStatus: null, amountDueOnDelivery: null }));
    await store.start(request);
    const onEnd = vi.fn();
    store.startPolling(onEnd);

    await vi.waitFor(() => expect(onEnd).toHaveBeenCalled());
    expect(store.completed()).toMatchObject({ method: 'lightning', token: null });
    expect(await store.refreshCompleted()).toBeNull();
  });

  it('asks again how a cash-on-delivery order stands, and keeps the answer with what the confirmation said', async () => {
    const { store, api } = setup();
    await store.start(request);
    await store.confirmCashOnDelivery();
    api.status.mockReturnValue(of({ status: status({ status: 'paid', paymentStatus: 'paid', amountDueOnDelivery: null }), etag: null }));

    const fresh = await store.refreshCompleted();
    expect(api.status).toHaveBeenCalledWith('chk_1');
    expect(fresh).toMatchObject({ paymentStatus: 'paid', instructions: 'Pay the courier.', codFee: 1.5, amountDueOnDelivery: 39.3 });
    expect(store.completed()?.paymentStatus).toBe('paid');
  });
});
