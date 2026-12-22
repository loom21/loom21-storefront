import { DestroyRef, Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { ApiError } from '../api/api-error';
import { StorefrontApi } from '../api/storefront-api';
import type { Checkout, CheckoutMethod, CheckoutRequest, CheckoutStatus, CodPaymentStatus, Payment, PaymentMethodName } from '../api/types';
import { newIdempotencyKey } from '../format';
import { TENANT } from '../tenant/tenant';

/** What a reload needs to resume: the checkout and the payment on screen. Never the buyer's details. */
export interface SavedCheckout {
  token: string;
  expiresAt: string;
  total: number;
  currency: string;
  paymentMethods: PaymentMethodName[];
  payment?: Payment;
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
  amountDueOnDelivery?: number | null;
  codFee?: number | null;
  instructions?: string | null;
  /** The confirmation page has emptied the cart for this order: opened again later, it leaves the cart alone. */
  cartCleared?: boolean;
}

export const POLL_MS = 2000;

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
 * The buyer's checkout: created from the cart, paid, polled every 2 seconds until it ends. Kept in sessionStorage per
 * store, so a reload or a trip to a wallet app resumes it. One Idempotency-Key per attempt: a retry after a network
 * error gets the same checkout, not a second one.
 */
@Injectable({ providedIn: 'root' })
export class CheckoutStore {
  private readonly api = inject(StorefrontApi);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly key = `l21:checkout:${inject(TENANT).id}`;
  private readonly doneKey = `l21:done:${inject(TENANT).id}`;

  readonly checkout = signal<SavedCheckout | null>(this.read<SavedCheckout>(this.key));
  readonly status = signal<CheckoutStatus | null>(null);

  /** The key of the attempt in progress, kept until it succeeds, so a retry is the same attempt. */
  private attempt: { key: string; body: string } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private etag: string | null = null;
  private polling = false;
  private readonly onVisibility = () => {
    if (!this.polling) return;
    clearTimeout(this.timer);
    if (!document.hidden) void this.tick();
  };

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopPolling());
  }

  /**
   * Holds the stock and creates the order. Retrying the same request reuses its Idempotency-Key. A checkout still open
   * from before (the buyer went back and changed something) is let go first, so its stock isn't held twice; when it
   * turns out to be an order already, this throws OrderAlreadyPlaced instead of making a second one.
   */
  async start(request: CheckoutRequest): Promise<SavedCheckout> {
    const body = JSON.stringify(request);
    if (this.checkout()) await this.release();
    if (this.attempt?.body !== body) this.attempt = { key: newIdempotencyKey(), body };
    const created: Checkout = await firstValueFrom(this.api.createCheckout(request, this.attempt.key));
    this.attempt = null;
    const saved: SavedCheckout = {
      token: created.checkoutToken,
      expiresAt: created.expiresAt,
      total: created.total,
      currency: created.currency,
      paymentMethods: created.paymentMethods,
    };
    this.save(saved);
    this.status.set(null);
    return saved;
  }

  /**
   * Cash on delivery: confirms the open checkout as an order the courier collects for (a repeat is safe: the API answers
   * the same). Nothing to poll: the order is finished, and kept for the confirmation page.
   */
  async confirmCashOnDelivery(): Promise<CompletedOrder> {
    const current = this.checkout();
    if (!current) throw new Error('No checkout');
    this.stopPolling();
    const payment = await firstValueFrom(this.api.pay(current.token, 'cash_on_delivery'));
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
    };
    this.write(this.doneKey, order);
    this.forget();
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
      this.write(this.doneKey, fresh);
      return fresh;
    } catch {
      return null;
    }
  }

  async pay(method: PaymentMethodName): Promise<Payment> {
    const current = this.checkout();
    if (!current) throw new Error('No checkout');
    const payment = await firstValueFrom(this.api.pay(current.token, method));
    // A payment that lasts longer extends the reservation.
    const expiresAt =
      payment.expiresAt && Date.parse(payment.expiresAt) > Date.parse(current.expiresAt) ? payment.expiresAt : current.expiresAt;
    this.save({ ...current, payment, expiresAt });
    return payment;
  }

  /** Back to choosing a method (the open invoice just expires on its own). */
  clearPayment(): void {
    const current = this.checkout();
    if (current) this.save({ ...current, payment: undefined });
  }

  /**
   * The buyer cancels the checkout. A cancel the API refuses may come just after the order was paid (or, cash on
   * delivery, confirmed from another tab): then it is kept as the finished order and this throws OrderAlreadyPlaced,
   * never "cancelled". Any other failure lets the checkout go as before (it expires on its own) and throws.
   */
  async cancel(): Promise<void> {
    const current = this.checkout();
    if (!current) return;
    this.stopPolling();
    try {
      this.status.set(await firstValueFrom(this.api.cancel(current.token)));
    } catch (e) {
      const placed = await this.placedStatus(current.token);
      if (placed) {
        this.complete(placed, current.token);
        throw new OrderAlreadyPlaced();
      }
      this.forget();
      throw e;
    }
    this.forget();
  }

  /** The checkout's status when it is an order already (paid, or confirmed cash on delivery); null otherwise or unknown. */
  private async placedStatus(token: string): Promise<CheckoutStatus | null> {
    try {
      const status = (await firstValueFrom(this.api.status(token))).status;
      return status?.status === 'paid' || status?.status === 'confirmed' ? status : null;
    } catch {
      return null;
    }
  }

  /**
   * Lets go of the checkout kept from before. A cancel the API refuses, or doesn't answer, may mean it is an order
   * already: a cash-on-delivery confirmation whose answer was lost (a confirmed order can't be cancelled), or a payment
   * that just landed. Its status says: confirmed or paid is kept as the finished order (OrderAlreadyPlaced), so the
   * buyer never gets a second one; still awaiting payment (or no answer at all) keeps it and throws, so its stock isn't
   * held twice; expired, cancelled or unknown to the API lets it go.
   */
  async release(): Promise<void> {
    const current = this.checkout();
    if (!current) return;
    this.stopPolling();
    try {
      this.status.set(await firstValueFrom(this.api.cancel(current.token)));
      this.forget();
      return;
    } catch (e) {
      const refused = ApiError.from(e);
      let status: CheckoutStatus | null;
      try {
        status = (await firstValueFrom(this.api.status(current.token))).status;
      } catch (s) {
        if (ApiError.from(s).code !== 'not_found') throw refused;
        this.forget();
        return;
      }
      if (status?.status === 'paid' || status?.status === 'confirmed') {
        this.complete(status, current.token);
        throw new OrderAlreadyPlaced();
      }
      if (!status || status.status === 'awaiting_payment') throw refused;
      this.forget();
    }
  }

  /** Polls until the checkout is paid, confirmed (cash on delivery), expired or cancelled. Pauses while the tab is hidden. */
  startPolling(onEnd: (status: CheckoutStatus) => void): void {
    if (!this.isBrowser || this.polling || !this.checkout()) return;
    this.polling = true;
    this.etag = null;
    this.onEnd = onEnd;
    document.addEventListener('visibilitychange', this.onVisibility);
    void this.tick();
  }

  stopPolling(): void {
    this.polling = false;
    clearTimeout(this.timer);
    if (this.isBrowser) document.removeEventListener('visibilitychange', this.onVisibility);
  }

  private onEnd: (status: CheckoutStatus) => void = () => {};

  private async tick(): Promise<void> {
    const current = this.checkout();
    if (!this.polling || !current) return;
    let wait = POLL_MS;
    try {
      const poll = await firstValueFrom(this.api.status(current.token, this.etag));
      if (!this.polling) return;
      this.etag = poll.etag;
      if (poll.status) {
        this.status.set(poll.status);
        if (poll.status.status !== 'awaiting_payment') {
          this.stopPolling();
          // Paid, or a cash-on-delivery order confirmed (from another tab, or the Buy button): a finished order, never
          // "expired".
          if (poll.status.status === 'paid' || poll.status.status === 'confirmed') this.complete(poll.status, current.token);
          else this.forget();
          this.onEnd(poll.status);
          return;
        }
      }
    } catch (e) {
      if (!this.polling) return;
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
    return this.read<CompletedOrder>(this.doneKey);
  }

  /**
   * True the first time it is asked for the kept order, then never again for it: its items are bought, so the cart is
   * emptied once. A cart filled after the order (the page opened again later) is the buyer's next one.
   */
  takeCartClear(): boolean {
    const order = this.completed();
    if (!order || order.cartCleared) return false;
    this.write(this.doneKey, { ...order, cartCleared: true });
    return true;
  }

  private complete(status: CheckoutStatus, token: string): void {
    this.write(this.doneKey, this.toCompleted(status, token, null));
    this.forget();
  }

  private toCompleted(status: CheckoutStatus, token: string, before: CompletedOrder | null): CompletedOrder {
    const cod = status.method === 'cash_on_delivery';
    return {
      orderNumber: status.orderNumber,
      buyerEmail: status.buyerEmail,
      receiptUrl: status.receiptUrl,
      method: status.method,
      token: cod ? token : null,
      paymentStatus: status.paymentStatus,
      amountDueOnDelivery: status.amountDueOnDelivery ?? before?.amountDueOnDelivery ?? null,
      codFee: before?.codFee ?? null,
      instructions: before?.instructions ?? null,
      cartCleared: before?.cartCleared ?? false,
    };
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
