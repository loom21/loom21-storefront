import { DestroyRef, Injectable, PLATFORM_ID, inject, signal, untracked } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Observable, firstValueFrom, forkJoin, map } from 'rxjs';
import { ApiError } from '../api/api-error';
import { StorefrontApi } from '../api/storefront-api';
import type {
  CartItem,
  Checkout,
  CheckoutMethod,
  CheckoutRequest,
  CheckoutStatus,
  CodPaymentStatus,
  Payment,
  PaymentMethodName,
  Promo,
  Quote,
  QuoteRequest,
} from '../api/types';
import { withHeld } from '../cart/held';
import { newIdempotencyKey } from '../format';
import { ServerClock } from '../server-clock';
import { TENANT } from '../tenant/tenant';

/** The promo code an order was placed with, as its quote applied it (the confirmation page's discount line). */
export interface OrderPromo {
  code: string;
  type: Promo['type'];
  /** The discount before VAT; 0 for free delivery. */
  amount: number;
}

/** What a reload needs to resume: the checkout and the payment on screen. Never the buyer's details. */
export interface SavedCheckout {
  token: string;
  expiresAt: string;
  total: number;
  /** The quote's total in sats, for a store that shows only those; null when the order's total isn't the quote's. */
  totalSats?: number | null;
  currency: string;
  paymentMethods: PaymentMethodName[];
  payment?: Payment;
  promo?: OrderPromo | null;
  /** What it holds of the stock, by product id: still the buyer's to order (see `quote`). */
  items?: CartItem[];
  /** The API said a Bitcoin payment is seen, not confirmed yet (payment_processing): never offered to be paid again. */
  processing?: boolean;
}

/**
 * A finished order, for the confirmation page after the checkout itself is cleared: paid, or (cash on delivery)
 * confirmed. A cash-on-delivery order keeps its token, so the page can ask GET /checkouts/{token} how it stands later.
 */
export interface CompletedOrder {
  orderNumber: string | null;
  buyerEmail: string | null;
  receiptUrl: string | null;
  method?: CheckoutMethod | null;
  token?: string | null;
  paymentStatus?: CodPaymentStatus | null;
  /** A cash-on-delivery order that is over without a sale: given back after the cash was collected, or cancelled. */
  cancelled?: boolean;
  amountDueOnDelivery?: number | null;
  codFee?: number | null;
  instructions?: string | null;
  promo?: OrderPromo | null;
  /** What was bought: what leaves the cart (one that has changed since keeps the rest). */
  items?: CartItem[];
  /** The confirmation page has emptied the cart for this order: opened again later, it leaves the cart alone. */
  cartCleared?: boolean;
}

export const POLL_MS = 2000;
/** The poll of a checkout that ran out while a payment of it may still arrive. */
export const EXPIRED_POLL_MS = 10_000;
/** How often such a checkout is asked about that payment (a cancel: the API allows an IP 30 checkout calls an hour). */
export const EXPIRED_ASK_MS = 5 * 60_000;

/**
 * The checkout kept from before is an order already (confirmed cash on delivery, or paid): kept for the confirmation
 * page, where the buyer goes instead of making a second order.
 */
export class OrderAlreadyPlaced extends Error {
  constructor() {
    super('The order is already placed');
    this.name = 'OrderAlreadyPlaced';
  }
}

/**
 * The checkout kept from before has a Bitcoin payment waiting for its confirmation: the buyer goes back to the pay page
 * instead of making (and paying for) a second order.
 */
export class PaymentInProgress extends Error {
  constructor() {
    super('A payment is waiting for confirmation');
    this.name = 'PaymentInProgress';
  }
}

/**
 * The buyer's checkout: created from the cart, paid, polled every 2 seconds until it ends. Kept in sessionStorage per
 * store, so a reload or a trip to a wallet app resumes it. One Idempotency-Key per attempt: a retry after a network
 * error gets the same checkout, not a second one.
 */
@Injectable({ providedIn: 'root' })
export class CheckoutStore {
  private readonly api = inject(StorefrontApi);
  private readonly clock = inject(ServerClock);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly key = `l21:checkout:${inject(TENANT).id}`;
  private readonly doneKey = `l21:done:${inject(TENANT).id}`;

  readonly checkout = signal<SavedCheckout | null>(this.read<SavedCheckout>(this.key));
  readonly status = signal<CheckoutStatus | null>(null);
  private done: CompletedOrder | null = null;

  /** The key of the attempt in progress, kept until it succeeds, so a retry is the same attempt. */
  private attempt: { key: string; body: string } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private etag: string | null = null;
  private polling = false;
  /** Which polling this is: an answer asked for by an earlier one is late, and says nothing of the checkout open now. */
  private round = 0;
  /** When the poll may next ask whether a payment of an expired checkout is on its way (see mayStillBePaid). */
  private askAt = 0;
  private readonly onVisibility = () => {
    if (!this.polling) return;
    clearTimeout(this.timer);
    if (!document.hidden) void this.tick();
  };

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopPolling());
  }

  /**
   * The cart's quote, with what the buyer's own open checkout holds counted as theirs to order (`withHeld`), until that
   * checkout runs out.
   */
  quote(request: QuoteRequest): Observable<Quote> {
    const quote = this.api.quote(request);
    // Untracked: the pages ask from an effect, which must follow the cart, not the checkout or the clock.
    return untracked(() => {
      if (!this.checkout()?.items?.length) return quote;
      const clock = this.clock.offset() === null ? this.clock.sync() : Promise.resolve();
      return forkJoin([quote, clock]).pipe(map(([q]) => untracked(() => withHeld(q, this.held()))));
    });
  }

  /** How many of a product the buyer's own open checkout holds: the API's availability leaves them out, but they are still theirs to order. */
  heldOf(productId: number): number {
    return this.held().find(i => i.productId === productId)?.quantity ?? 0;
  }

  private held(): CartItem[] {
    const open = this.checkout();
    return open?.items && Date.parse(open.expiresAt) > this.clock.now() ? open.items : [];
  }

  /**
   * Holds the stock and creates the order. Retrying the same request reuses its Idempotency-Key. A checkout still open
   * from before (the buyer went back and changed something) is let go first, so its stock isn't held twice; when it
   * turns out to be an order already, this throws OrderAlreadyPlaced instead of making a second one; when its Bitcoin
   * payment waits for confirmation, PaymentInProgress (letting it go wouldn't stop that payment). `quoted`: the total on
   * screen, for its sats (the API gives the order's in the store's currency only).
   */
  async start(
    request: CheckoutRequest,
    promo: OrderPromo | null = null,
    quoted: Pick<Quote, 'total' | 'totalSats'> | null = null,
  ): Promise<SavedCheckout> {
    const body = JSON.stringify(request);
    if (this.checkout()?.processing) throw new PaymentInProgress();
    if (this.checkout()) await this.release();
    if (this.attempt?.body !== body) this.attempt = { key: newIdempotencyKey(), body };
    const created: Checkout = await firstValueFrom(this.api.createCheckout(request, this.attempt.key));
    this.attempt = null;
    const saved: SavedCheckout = {
      token: created.checkoutToken,
      expiresAt: created.expiresAt,
      total: created.total,
      totalSats: quoted?.total === created.total ? quoted.totalSats : null,
      currency: created.currency,
      paymentMethods: created.paymentMethods,
      promo,
      items: request.items.map(i => ({ productId: i.productId, quantity: i.quantity })),
    };
    this.save(saved);
    this.status.set(null);
    return saved;
  }

  /** Whether this very request was sent and got no order back: the API may have made it, its stock and code's use held. */
  unanswered(request: CheckoutRequest): boolean {
    return this.attempt?.body === JSON.stringify(request);
  }

  /**
   * Cash on delivery: confirms the open checkout as an order the courier collects for (a repeat is safe: the API answers
   * the same). Nothing to poll: the order is finished, and kept for the confirmation page. While a Bitcoin payment of it
   * waits for confirmation the API refuses, and this throws PaymentInProgress: the courier would collect for a paid order.
   */
  async confirmCashOnDelivery(): Promise<CompletedOrder> {
    const current = this.checkout();
    if (!current) throw new Error('No checkout');
    this.stopPolling();
    let payment: Payment;
    try {
      payment = await firstValueFrom(this.api.pay(current.token, 'cash_on_delivery'));
    } catch (e) {
      throw this.markProcessing(e, current) ? new PaymentInProgress() : e;
    }
    const order: CompletedOrder = {
      orderNumber: payment.orderNumber,
      buyerEmail: null,
      receiptUrl: null,
      method: 'cash_on_delivery',
      token: current.token,
      paymentStatus: 'awaiting_cash_on_delivery',
      amountDueOnDelivery: payment.amountDueOnDelivery,
      codFee: payment.codFee,
      instructions: payment.instructions,
      promo: current.promo ?? null,
      items: current.items,
    };
    this.saveDone(order);
    this.drop(current);
    return order;
  }

  /**
   * How a cash-on-delivery order stands now (the merchant marks it paid or not collected): GET /checkouts/{token}, kept
   * for the next visit. Null when there's nothing to ask, or the API can't say.
   */
  async refreshCompleted(): Promise<CompletedOrder | null> {
    const order = this.completed();
    if (!order?.token || order.method !== 'cash_on_delivery') return null;
    try {
      const poll = await firstValueFrom(this.api.status(order.token));
      if (!poll.status) return null;
      const fresh = this.toCompleted(poll.status, order.token, order);
      this.saveDone(fresh);
      return fresh;
    } catch {
      return null;
    }
  }

  async pay(method: PaymentMethodName): Promise<Payment> {
    const current = this.checkout();
    if (!current) throw new Error('No checkout');
    let payment: Payment;
    try {
      payment = await firstValueFrom(this.api.pay(current.token, method));
    } catch (e) {
      this.markProcessing(e, current);
      throw e;
    }
    // The checkout may have ended meanwhile (the poll found it paid, or expired): it isn't brought back.
    const now = this.checkout();
    if (now?.token !== current.token) return payment;
    // A payment that lasts longer extends the reservation.
    const expiresAt = payment.expiresAt && Date.parse(payment.expiresAt) > Date.parse(now.expiresAt) ? payment.expiresAt : now.expiresAt;
    // A new Bitcoin payment was accepted, so the one that waited for confirmation is over. A card says nothing of it: an
    // older API gives the hosted page's address without asking.
    this.save({ ...now, payment, expiresAt, processing: method === 'card' ? now.processing : undefined });
    return payment;
  }

  /**
   * Whether the API refused because a Bitcoin payment of the checkout is seen, not confirmed yet; the checkout is then kept
   * as `processing`, also over a reload.
   */
  private markProcessing(e: unknown, current: SavedCheckout): boolean {
    if (ApiError.from(e).code !== 'payment_processing') return false;
    const open = this.checkout();
    if (open?.token === current.token) this.save({ ...open, processing: true });
    return true;
  }

  /** Back to choosing a method (the open invoice just expires on its own). */
  clearPayment(): void {
    const current = this.checkout();
    if (current) this.save({ ...current, payment: undefined });
  }

  /**
   * The buyer cancels the checkout. A cancel the API refuses, or doesn't answer, is handled as `release` does: paid or
   * confirmed just before is kept as the finished order (OrderAlreadyPlaced), never "cancelled"; still awaiting payment,
   * or no answer at all, keeps the checkout (its invoice may still be paid, so the pay page goes on watching it) and
   * throws; a Bitcoin payment waiting for confirmation keeps it too (PaymentInProgress); expired, cancelled or unknown to
   * the API lets it go and throws, so the page can say why (`status` has which, but for an unknown one).
   */
  async cancel(): Promise<void> {
    await this.letGo(true);
  }

  /**
   * Lets go of the checkout kept from before. A cancel the API refuses, or doesn't answer, may mean it is an order
   * already: a cash-on-delivery confirmation whose answer was lost (a confirmed order can't be cancelled), or a payment
   * that just landed. Its status says: confirmed or paid is kept as the finished order (OrderAlreadyPlaced), so the
   * buyer never gets a second one; still awaiting payment (or no answer at all) keeps it and throws, so its stock isn't
   * held twice; expired, cancelled or unknown to the API lets it go. Refused because a Bitcoin payment waits for its
   * confirmation, it is kept as `processing` without asking further, and this throws PaymentInProgress.
   */
  async release(): Promise<void> {
    await this.letGo(false);
  }

  /** Cancels the checkout (release's rules); `sayWhy`: a refused cancel of a checkout that is over still throws. */
  private async letGo(sayWhy: boolean): Promise<void> {
    const current = this.checkout();
    if (!current) return;
    this.stopPolling();
    try {
      const cancelled = await firstValueFrom(this.api.cancel(current.token));
      if (this.checkout()?.token === current.token) this.status.set(cancelled);
      this.drop(current);
      return;
    } catch (e) {
      if (this.markProcessing(e, current)) throw new PaymentInProgress();
      const refused = ApiError.from(e);
      let status: CheckoutStatus | null;
      try {
        status = (await firstValueFrom(this.api.status(current.token))).status;
      } catch (s) {
        if (ApiError.from(s).code !== 'not_found') throw refused;
        this.drop(current);
        if (sayWhy) throw refused;
        return;
      }
      if (status?.status === 'paid' || status?.status === 'confirmed') {
        this.complete(status, current);
        throw new OrderAlreadyPlaced();
      }
      if (!status || status.status === 'awaiting_payment') throw refused;
      if (this.checkout()?.token === current.token) this.status.set(status);
      this.drop(current);
      if (sayWhy) throw refused;
    }
  }

  /** Polls until the checkout is paid, confirmed (cash on delivery), expired or cancelled. Pauses while the tab is hidden. */
  startPolling(onEnd: (status: CheckoutStatus) => void): void {
    if (!this.isBrowser || this.polling || !this.checkout()) return;
    this.polling = true;
    this.round++;
    this.etag = null;
    this.askAt = 0;
    this.onEnd = onEnd;
    document.addEventListener('visibilitychange', this.onVisibility);
    void this.tick();
  }

  stopPolling(): void {
    this.polling = false;
    clearTimeout(this.timer);
    if (this.isBrowser) document.removeEventListener('visibilitychange', this.onVisibility);
  }

  /** Asks again now, also about a payment an expired checkout waits for (the buyer says it didn't go through). */
  recheck(): void {
    this.askAt = 0;
    clearTimeout(this.timer);
    void this.tick();
  }

  /**
   * Whether an expired checkout is kept, because a Bitcoin payment of it is on its way: the API still accepts it, so a
   * second order would be paid twice. The status doesn't say so; a cancel does (409 payment_processing), and changes
   * nothing on a checkout that ran out. No answer keeps it too, to be asked again.
   */
  private async mayStillBePaid(current: SavedCheckout): Promise<boolean> {
    if (!current.paymentMethods.some(m => m !== 'card')) return false;
    if (Date.now() < this.askAt) return true;
    this.askAt = Date.now() + EXPIRED_ASK_MS;
    try {
      await firstValueFrom(this.api.cancel(current.token));
      return false;
    } catch (e) {
      const error = ApiError.from(e);
      // checkout_paid: it settled at this moment, and the next poll says so.
      if (this.markProcessing(e, current) || error.code === 'checkout_paid') return true;
      if (error.status !== 0 && error.status !== 429 && error.status < 500) return false;
      this.askAt = Date.now() + Math.max(error.retryAfter ?? 0, 60) * 1000;
      return true;
    }
  }

  private onEnd: (status: CheckoutStatus) => void = () => {};

  private async tick(): Promise<void> {
    const current = this.checkout();
    if (!this.polling || !current) return;
    const round = this.round;
    const over = () => !this.polling || this.round !== round;
    let wait = POLL_MS;
    try {
      const poll = await firstValueFrom(this.api.status(current.token, this.etag));
      if (over()) return;
      this.etag = poll.etag;
      if (poll.status) {
        this.status.set(poll.status);
        const kept = poll.status.status === 'expired' && (await this.mayStillBePaid(current));
        if (over()) return;
        if (kept) {
          // Without the ETag, so the next answer isn't "not changed" and it is asked about again in time.
          this.etag = null;
          wait = EXPIRED_POLL_MS;
        } else if (poll.status.status !== 'awaiting_payment') {
          this.stopPolling();
          // Paid, or a cash-on-delivery order confirmed (from another tab, or the Buy button): a finished order, never
          // "expired".
          if (poll.status.status === 'paid' || poll.status.status === 'confirmed') this.complete(poll.status, current);
          else this.forget();
          this.onEnd(poll.status);
          return;
        }
      }
    } catch (e) {
      if (over()) return;
      const error = ApiError.from(e);
      // The API no longer knows this checkout: it is over, and polling it again would never end.
      if (error.code === 'not_found') {
        this.stopPolling();
        this.forget();
        this.onEnd({ status: 'expired' } as CheckoutStatus);
        return;
      }
      // Any other failed poll is skipped and the next one tries again, after a 429's Retry-After (a minute at most).
      wait = Math.max(POLL_MS, Math.min(error.retryAfter ?? 0, 60) * 1000);
    }
    clearTimeout(this.timer);
    if (this.polling && !document.hidden) this.timer = setTimeout(() => void this.tick(), wait);
  }

  /** The finished order the confirmation page shows (kept, so a cash-on-delivery order can be looked at again). */
  completed(): CompletedOrder | null {
    return this.done ?? this.read<CompletedOrder>(this.doneKey);
  }

  /**
   * True the first time it is asked for the kept order, then never again for it: its items are bought, so they leave the
   * cart once. A cart filled after the order (the page opened again later) is the buyer's next one.
   */
  takeCartClear(): boolean {
    const order = this.completed();
    if (!order || order.cartCleared) return false;
    this.saveDone({ ...order, cartCleared: true });
    return true;
  }

  private complete(status: CheckoutStatus, checkout: SavedCheckout): void {
    this.saveDone({ ...this.toCompleted(status, checkout.token, null), promo: checkout.promo ?? null, items: checkout.items });
    this.drop(checkout);
  }

  /** In memory too: with the browser's storage blocked, the confirmation page still shows the order. */
  private saveDone(order: CompletedOrder): void {
    this.done = order;
    this.write(this.doneKey, order);
  }

  private toCompleted(status: CheckoutStatus, token: string, before: CompletedOrder | null): CompletedOrder {
    // The API names the method of a confirmed or paid checkout only.
    const cod = status.method === 'cash_on_delivery' || before?.method === 'cash_on_delivery';
    return {
      orderNumber: status.orderNumber ?? before?.orderNumber ?? null,
      buyerEmail: status.buyerEmail,
      receiptUrl: status.receiptUrl,
      method: cod ? 'cash_on_delivery' : status.method,
      token: cod ? token : null,
      paymentStatus: status.paymentStatus,
      // Credited in full after the cash was collected, the API says paid without a paymentStatus (not collected has its own).
      cancelled: cod && (status.status === 'cancelled' || (status.status === 'paid' && !status.paymentStatus)),
      amountDueOnDelivery: status.amountDueOnDelivery ?? before?.amountDueOnDelivery ?? null,
      codFee: before?.codFee ?? null,
      instructions: before?.instructions ?? null,
      promo: before?.promo ?? null,
      items: before?.items,
      cartCleared: before?.cartCleared ?? false,
    };
  }

  /** Forgets this checkout, and never one opened since: a slow answer about the old one may come after that. */
  private drop(checkout: SavedCheckout): void {
    if (this.checkout()?.token === checkout.token) this.forget();
  }

  forget(): void {
    this.checkout.set(null);
    this.remove(this.key);
  }

  private save(saved: SavedCheckout): void {
    this.checkout.set(saved);
    this.write(this.key, saved);
  }

  private read<T>(key: string): T | null {
    if (!this.isBrowser) return null;
    try {
      return JSON.parse(sessionStorage.getItem(key) ?? 'null') as T | null;
    } catch {
      return null;
    }
  }

  private write(key: string, value: unknown): void {
    if (!this.isBrowser) return;
    try {
      sessionStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage off: the checkout just won't survive a reload.
    }
  }

  private remove(key: string): void {
    if (!this.isBrowser) return;
    try {
      sessionStorage.removeItem(key);
    } catch {
      // As above.
    }
  }
}
