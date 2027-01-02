import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Subject, firstValueFrom, of, throwError } from 'rxjs';
import { StorefrontApi } from '../api/storefront-api';
import type { Checkout, CheckoutStatus, Payment, Quote } from '../api/types';
import { TENANT, Tenant } from '../tenant/tenant';
import { ServerClock } from '../server-clock';
import { CheckoutStore, EXPIRED_ASK_MS, EXPIRED_POLL_MS, OrderAlreadyPlaced, PaymentInProgress } from './checkout.store';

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

/** The last piece, as the API quotes it while any checkout holds it. */
const soldOut = {
  lines: [{ productId: 1, name: 'Vase', quantity: 1, maxQuantity: 0, availability: 'out_of_stock' }],
  warnings: [{ code: 'out_of_stock', productId: 1, message: '' }],
} as unknown as Quote;

function setup(statusAnswer: CheckoutStatus = status({})) {
  sessionStorage.clear();
  const api = {
    createCheckout: vi.fn(() => of(created)),
    quote: vi.fn(() => of(soldOut)),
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
      promo: null,
      items: [{ productId: 1, quantity: 1 }],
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

  it.each([
    ['credited in full after the cash was collected', { status: 'paid', paymentStatus: null }],
    ['cancelled', { status: 'cancelled', paymentStatus: null, method: null, orderNumber: null }],
  ] as const)('%s: cancelled, and still a cash-on-delivery order with its number', async (_, answer) => {
    const { store, api } = setup();
    await store.start(request);
    await store.confirmCashOnDelivery();
    api.status.mockReturnValue(of({ status: status({ ...answer, amountDueOnDelivery: null }), etag: null }));
    expect(await store.refreshCompleted()).toMatchObject({
      cancelled: true,
      method: 'cash_on_delivery',
      token: 'chk_1',
      orderNumber: '0000000318',
    });
  });

  it('confirmed, collected or not collected is never "cancelled"', async () => {
    const { store, api } = setup();
    await store.start(request);
    await store.confirmCashOnDelivery();
    for (const answer of [{}, { status: 'paid', paymentStatus: 'paid' }, { paymentStatus: 'not_collected' }] as const) {
      api.status.mockReturnValue(of({ status: status(answer), etag: null }));
      expect((await store.refreshCompleted())?.cancelled).toBe(false);
    }
  });

  it('empties the cart once per order: not again when the confirmation page is opened later, nor after asking again', async () => {
    const { store } = setup();
    expect(store.takeCartClear()).toBe(false);
    await store.start(request);
    await store.confirmCashOnDelivery();

    expect(store.takeCartClear()).toBe(true);
    expect(store.takeCartClear()).toBe(false);
    await store.refreshCompleted();
    expect(store.takeCartClear()).toBe(false);

    // The next order empties the cart again.
    await store.start(request);
    await store.confirmCashOnDelivery();
    expect(store.takeCartClear()).toBe(true);
  });
});

describe('a new checkout while one is kept from before', () => {
  const refused = () => throwError(() => new HttpErrorResponse({ status: 409, error: { code: 'checkout_not_awaiting' } }));

  it('that one is an order already (its confirmation was lost): kept as the finished order, and no second one is made', async () => {
    const { store, api } = setup();
    await store.start(request);
    api.cancel.mockReturnValue(refused() as never);

    await expect(store.start({ ...request, note: 'changed' } as never)).rejects.toBeInstanceOf(OrderAlreadyPlaced);
    expect(api.createCheckout).toHaveBeenCalledTimes(1);
    expect(store.checkout()).toBeNull();
    expect(store.completed()).toMatchObject({ orderNumber: '0000000318', method: 'cash_on_delivery', token: 'chk_1' });
  });

  it('still awaiting payment but not cancelled (no answer): kept, so its stock is not held twice', async () => {
    const { store, api } = setup(status({ status: 'awaiting_payment', method: null, paymentStatus: null }));
    await store.start(request);
    api.cancel.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 0 })) as never);

    await expect(store.start(request)).rejects.toMatchObject({ code: 'network' });
    expect(api.createCheckout).toHaveBeenCalledTimes(1);
    expect(store.checkout()?.token).toBe('chk_1');
  });

  it('expired, or unknown to the API: let go, and the new checkout is made', async () => {
    const { store, api } = setup(status({ status: 'expired', method: null, paymentStatus: null }));
    await store.start(request);
    api.cancel.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409, error: { code: 'checkout_expired' } })) as never);
    await store.start(request);
    expect(api.createCheckout).toHaveBeenCalledTimes(2);

    api.cancel.mockReturnValue(refused() as never);
    api.status.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404, error: { code: 'not_found' } })) as never);
    await store.start(request);
    expect(api.createCheckout).toHaveBeenCalledTimes(3);
  });

  it('cancelled as before when it is still open', async () => {
    const { store, api } = setup();
    await store.start(request);
    await store.start(request);
    expect(api.cancel).toHaveBeenCalledWith('chk_1');
    expect(api.createCheckout).toHaveBeenCalledTimes(2);
  });
});

describe('a late answer about a checkout that was replaced', () => {
  const awaiting = status({ status: 'awaiting_payment', method: null, paymentStatus: null });

  /** Checkout A polled with its answer on the way, then B opened and polled; `answer` is A's. */
  async function replaced() {
    const { store, api } = setup(awaiting);
    const answer = new Subject<{ status: CheckoutStatus | null; etag: string | null }>();
    await store.start(request);
    api.status.mockReturnValueOnce(answer as never);
    const endA = vi.fn();
    store.startPolling(endA);
    api.createCheckout.mockReturnValueOnce(of({ ...created, checkoutToken: 'chk_2' }));
    await store.start({ ...request, items: [{ productId: 1, quantity: 2 }] });
    const endB = vi.fn();
    store.startPolling(endB);
    await vi.waitFor(() => expect(store.status()?.status).toBe('awaiting_payment'));
    return { store, api, answer, endA, endB };
  }

  afterEach(() => TestBed.inject(CheckoutStore).stopPolling());

  it.each(['cancelled', 'expired', 'paid'] as const)('%s: the new one stays open and watched', async ending => {
    const { store, api, answer, endA, endB } = await replaced();
    const cancels = api.cancel.mock.calls.length;
    answer.next({ status: status({ status: ending }), etag: 'old' });
    await new Promise(r => setTimeout(r));
    expect(store.checkout()?.token).toBe('chk_2');
    expect(store.status()?.status).toBe('awaiting_payment');
    expect(store.completed()).toBeNull();
    expect(api.cancel).toHaveBeenCalledTimes(cancels);
    expect(endA).not.toHaveBeenCalled();
    expect(endB).not.toHaveBeenCalled();

    store.recheck();
    expect(api.status).toHaveBeenLastCalledWith('chk_2', null);
  });

  it('unknown to the API: the new one stays open', async () => {
    const { store, answer, endB } = await replaced();
    answer.error(new HttpErrorResponse({ status: 404, error: { code: 'not_found' } }));
    await new Promise(r => setTimeout(r));
    expect(store.checkout()?.token).toBe('chk_2');
    expect(endB).not.toHaveBeenCalled();
  });

  it('a slow cancel: the new one stays open', async () => {
    const { store, api } = setup(status({ status: 'cancelled' }));
    await store.start(request);
    const answer = new Subject<CheckoutStatus>();
    api.cancel.mockReturnValueOnce(answer as never);
    const slow = store.cancel();
    api.createCheckout.mockReturnValueOnce(of({ ...created, checkoutToken: 'chk_2' }));
    await store.start({ ...request, items: [{ productId: 1, quantity: 2 }] });
    answer.next(status({ status: 'cancelled' }));
    await slow;
    expect(store.checkout()?.token).toBe('chk_2');
    expect(store.status()).toBeNull();
  });
});

describe('a payment opened while the checkout ends', () => {
  it('does not bring back a checkout the poll found paid', async () => {
    const { store, api } = setup();
    await store.start(request);
    const answer = new Subject<Payment>();
    api.pay.mockReturnValue(answer as never);
    const paying = store.pay('lightning');
    store.forget(); // what the poll does once it finds the checkout paid
    answer.next({ ...confirmed, method: 'lightning' } as Payment);
    await paying;
    expect(store.checkout()).toBeNull();
    expect(sessionStorage.getItem('l21:checkout:cod-shop')).toBeNull();
  });
});

describe('a payment waiting for its confirmation', () => {
  const processing = () => throwError(() => new HttpErrorResponse({ status: 409, error: { code: 'payment_processing' } }));

  it('no second order: the checkout is neither cancelled nor replaced', async () => {
    const { store, api } = setup();
    await store.start(request);
    api.pay.mockReturnValue(processing() as never);
    await expect(store.pay('onchain')).rejects.toBeTruthy();

    await expect(store.start(request)).rejects.toBeInstanceOf(PaymentInProgress);
    expect(api.cancel).not.toHaveBeenCalled();
    expect(api.createCheckout).toHaveBeenCalledTimes(1);
    expect(store.checkout()?.token).toBe('chk_1');
  });

  it('a cancel refused for it keeps the checkout as processing: no second order, and its status is not asked', async () => {
    const { store, api } = setup();
    await store.start(request);
    await store.pay('lightning');
    api.cancel.mockReturnValue(processing() as never);

    await expect(store.start({ ...request, note: 'changed' } as never)).rejects.toBeInstanceOf(PaymentInProgress);
    expect(api.createCheckout).toHaveBeenCalledTimes(1);
    expect(api.status).not.toHaveBeenCalled();
    expect(store.checkout()).toMatchObject({ token: 'chk_1', processing: true });
    expect(JSON.parse(sessionStorage.getItem('l21:checkout:cod-shop')!)).toMatchObject({ token: 'chk_1', processing: true });

    // The next try knows it already.
    await expect(store.start(request)).rejects.toBeInstanceOf(PaymentInProgress);
    expect(api.cancel).toHaveBeenCalledTimes(1);
  });

  it('the same when the buyer cancels, or the checkout is let go (release)', async () => {
    for (const act of ['cancel', 'release'] as const) {
      const { store, api } = setup();
      await store.start(request);
      api.cancel.mockReturnValue(processing() as never);
      await expect(store[act]()).rejects.toBeInstanceOf(PaymentInProgress);
      expect(store.checkout()).toMatchObject({ token: 'chk_1', processing: true });
      expect(store.completed()).toBeNull();
    }
  });

  it('cash on delivery refused for it: kept as processing, neither confirmed nor cancelled', async () => {
    const { store, api } = setup();
    await store.start(request);
    api.pay.mockReturnValue(processing() as never);
    await expect(store.confirmCashOnDelivery()).rejects.toBeInstanceOf(PaymentInProgress);
    expect(store.checkout()).toMatchObject({ token: 'chk_1', processing: true });
    expect(store.completed()).toBeNull();
    expect(api.cancel).not.toHaveBeenCalled();
  });

  it('a card the API accepts does not: it was not asked about the Bitcoin payment', async () => {
    const { store, api } = setup();
    await store.start(request);
    api.pay.mockReturnValueOnce(processing() as never);
    await expect(store.pay('onchain')).rejects.toBeTruthy();
    await store.pay('card');
    expect(store.checkout()).toMatchObject({ processing: true, payment: { paymentId: 'cod_1' } });
    await expect(store.start(request)).rejects.toBeInstanceOf(PaymentInProgress);
  });

  it('a new payment the API accepts ends the wait', async () => {
    const { store, api } = setup();
    await store.start(request);
    api.pay.mockReturnValueOnce(processing() as never);
    await expect(store.pay('onchain')).rejects.toBeTruthy();
    expect(store.checkout()?.processing).toBe(true);
    await store.pay('lightning');
    expect(store.checkout()?.processing).toBeFalsy();
  });
});

describe('a checkout that runs out', () => {
  const refused = (code: string, httpStatus = 409) =>
    throwError(() => new HttpErrorResponse({ status: httpStatus, error: { code } })) as never;
  const expired = status({ status: 'expired', method: null, paymentStatus: null });
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  async function polled(cancel?: never) {
    const { store, api } = setup(expired);
    await store.start(request);
    if (cancel) api.cancel.mockReturnValue(cancel);
    const onEnd = vi.fn();
    store.startPolling(onEnd);
    await vi.advanceTimersByTimeAsync(0);
    return { store, api, onEnd };
  }

  it('with no payment on its way: over, after asking once', async () => {
    const { store, api, onEnd } = await polled();
    expect(api.cancel).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith(expired);
    expect(store.checkout()).toBeNull();
  });

  it('with a Bitcoin payment on its way: kept, no second order, and finished once it is paid', async () => {
    const { store, api, onEnd } = await polled(refused('payment_processing'));
    expect(onEnd).not.toHaveBeenCalled();
    expect(store.checkout()).toMatchObject({ token: 'chk_1', processing: true });
    await expect(store.start(request)).rejects.toBeInstanceOf(PaymentInProgress);

    // Polled on, but asked about the payment only now and then.
    await vi.advanceTimersByTimeAsync(EXPIRED_POLL_MS * 3);
    expect(api.status.mock.calls.length).toBeGreaterThan(2);
    expect(api.cancel).toHaveBeenCalledTimes(1);

    api.status.mockReturnValue(of({ status: status({ status: 'paid', method: 'onchain', paymentStatus: null }), etag: null }));
    await vi.advanceTimersByTimeAsync(EXPIRED_POLL_MS);
    expect(onEnd.mock.calls[0][0].status).toBe('paid');
    expect(store.completed()).toMatchObject({ orderNumber: '0000000318', items: request.items });
    expect(api.createCheckout).toHaveBeenCalledTimes(1);
  });

  it('that payment is given up: let go at the next asking, or at once when the buyer asks', async () => {
    for (const ask of ['wait', 'recheck']) {
      const { store, api, onEnd } = await polled(refused('payment_processing'));
      api.cancel.mockReturnValue(of(expired));
      if (ask === 'recheck') store.recheck();
      await vi.advanceTimersByTimeAsync(ask === 'recheck' ? 0 : EXPIRED_ASK_MS + EXPIRED_POLL_MS);
      expect(onEnd).toHaveBeenCalledTimes(1);
      expect(store.checkout()).toBeNull();
    }
  });

  it('no answer keeps it to be asked again; any other refusal ends it', async () => {
    const lost = await polled(refused('internal_error', 500));
    expect(lost.store.checkout()?.token).toBe('chk_1');
    lost.api.cancel.mockReturnValue(of(expired));
    await vi.advanceTimersByTimeAsync(60_000 + EXPIRED_POLL_MS);
    expect(lost.onEnd).toHaveBeenCalledTimes(1);

    const over = await polled(refused('not_found', 404));
    expect(over.store.checkout()).toBeNull();
    expect(over.onEnd).toHaveBeenCalledTimes(1);
  });
});

describe("a quote while the buyer's own checkout is open", () => {
  const held = { ...request, items: [{ productId: 1, quantity: 1 }] };
  const ask = (store: CheckoutStore) => firstValueFrom(store.quote({ items: held.items }));

  async function opened(expiresAt: number) {
    const { store, api } = setup();
    TestBed.inject(ServerClock).offset.set(0);
    api.createCheckout.mockReturnValue(of({ ...created, expiresAt: new Date(expiresAt).toISOString() }));
    await store.start(held);
    return store;
  }

  it('counts what it holds as theirs, until it runs out or is let go', async () => {
    const store = await opened(Date.now() + 60_000);
    expect((await ask(store)).lines[0].maxQuantity).toBe(1);
    store.forget();
    expect(await ask(store)).toBe(soldOut);

    const over = await opened(Date.now() - 1000);
    expect((await ask(over)).lines[0].maxQuantity).toBe(0);
  });
});

describe('the buyer cancels on the pay page', () => {
  const refused = (code: string) => throwError(() => new HttpErrorResponse({ status: 409, error: { code } }));

  it('paid just before the cancel: kept as the finished order, never "cancelled"', async () => {
    const { store, api } = setup(status({ status: 'paid', method: 'lightning', paymentStatus: null, amountDueOnDelivery: null }));
    await store.start(request);
    api.cancel.mockReturnValue(refused('checkout_paid') as never);

    await expect(store.cancel()).rejects.toBeInstanceOf(OrderAlreadyPlaced);
    expect(store.checkout()).toBeNull();
    expect(store.completed()).toMatchObject({ orderNumber: '0000000318', method: 'lightning' });
  });

  it('any other refusal lets the checkout go and says why', async () => {
    const { store, api } = setup(status({ status: 'expired', method: null, paymentStatus: null }));
    await store.start(request);
    api.cancel.mockReturnValue(refused('checkout_expired') as never);

    await expect(store.cancel()).rejects.toMatchObject({ status: 409 });
    expect(store.checkout()).toBeNull();
    expect(store.completed()).toBeNull();
    // For the pay page, which says it expired rather than that it was cancelled.
    expect(store.status()?.status).toBe('expired');
  });

  it("keeps the quote's total in sats with the checkout, unless the order's total is another", async () => {
    const { store } = setup();
    expect((await store.start(request, null, { total: created.total, totalSats: 52_000 })).totalSats).toBe(52_000);
    expect((await store.start(request, null, { total: created.total + 1, totalSats: 53_000 })).totalSats).toBeNull();
    expect((await store.start(request)).totalSats).toBeNull();
  });

  it('no answer to the cancel, or still awaiting payment: kept (its invoice may still be paid), and says why', async () => {
    const { store, api } = setup(status({ status: 'awaiting_payment', method: null, paymentStatus: null }));
    await store.start(request);
    api.cancel.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 0 })) as never);
    await expect(store.cancel()).rejects.toMatchObject({ code: 'network' });
    expect(store.checkout()?.token).toBe('chk_1');

    api.status.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 0 })) as never);
    await expect(store.cancel()).rejects.toMatchObject({ code: 'network' });
    expect(store.checkout()?.token).toBe('chk_1');
  });

  it('cancelled: let go', async () => {
    const { store, api } = setup();
    await store.start(request);
    await store.cancel();
    expect(api.cancel).toHaveBeenCalledWith('chk_1');
    expect(api.status).not.toHaveBeenCalled();
    expect(store.checkout()).toBeNull();
  });
});
