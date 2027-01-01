import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, effect, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiError } from '../../core/api/api-error';
import type { CheckoutStatus, PaymentMethodName } from '../../core/api/types';
import { CheckoutStore, OrderAlreadyPlaced, PaymentInProgress } from '../../core/checkout/checkout.store';
import { formatCountdown, formatSats, webUrl } from '../../core/format';
import { I18n, TPipe } from '../../core/i18n/i18n.service';
import { ServerClock } from '../../core/server-clock';
import { SeoService } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';
import { QrComponent } from '../../shared/qr.component';

/**
 * /checkout/pay (rendered in the browser), as the Buy button does it: a Lightning invoice as a QR code with "open in
 * wallet", copy and a countdown; on-chain as a bip21 QR code; a card on the hosted pay page in a new tab, with a link
 * when the tab was blocked. Polls every 2 seconds until the order is paid, expired or cancelled. Resumes after a
 * reload from sessionStorage.
 */
@Component({
  selector: 'app-pay-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe, QrComponent],
  templateUrl: './pay.page.html',
})
export class PayPage implements OnInit {
  readonly store = inject(CheckoutStore);
  readonly config = inject(StoreConfig);
  private readonly router = inject(Router);
  private readonly i18n = inject(I18n);

  readonly checkout = this.store.checkout;
  readonly payment = computed(() => this.checkout()?.payment ?? null);
  readonly ended = signal<CheckoutStatus | null>(null);
  readonly busy = signal(false);
  /** Starts with why the checkout page couldn't open the payment, when it couldn't (navigation state). */
  readonly error = signal<string | null>((history.state as { payError?: string | null } | null)?.payError ?? null);
  readonly copied = signal(false);
  /** The checkout page says so (navigation state) when the card payment's tab was blocked. */
  readonly popupBlocked = signal(!!(history.state as { popupBlocked?: boolean } | null)?.popupBlocked);
  /**
   * A Bitcoin payment was received and waits for its confirmation: the page says so instead of offering to pay again.
   * When the checkout ends meanwhile, the payment may still count, so the end says that too.
   */
  readonly processing = signal(!!this.checkout()?.processing);
  /** The buyer says that payment didn't go through: the methods again. The API refuses a new one while it still may. */
  readonly choosing = signal(false);
  /** It ran out, and is still here only because a payment of it may arrive: no other way to pay is left to offer. */
  readonly expired = computed(() => this.store.status()?.status === 'expired');
  private readonly clock = inject(ServerClock);
  private readonly now = signal(this.clock.now());

  private readonly left = computed(() => {
    const at = this.payment()?.expiresAt ?? this.checkout()?.expiresAt;
    return at ? Date.parse(at) - this.now() : null;
  });
  readonly countdown = computed(() => {
    const left = this.left();
    return left === null ? '' : formatCountdown(left);
  });
  /** Told to screen readers once: the countdown itself, changing every second, is outside the live region. */
  readonly lastMinute = computed(() => {
    const left = this.left();
    return left !== null && left > 0 && left <= 60_000;
  });
  readonly sats = computed(() => {
    const amount = this.payment()?.amountSats;
    return amount ? formatSats(amount, this.i18n.locale) : '';
  });

  /** The total in sats: the open payment's own (none for a card), else the quote's. */
  readonly dueSats = computed(() => (this.payment() ? this.payment()!.amountSats : this.checkout()?.totalSats));

  constructor() {
    inject(SeoService).set({ title: `${this.i18n.t('pay.title')} | ${this.config.store()?.name ?? ''}`, noindex: true });
    this.forgetNavigationState();
    const tick = setInterval(() => this.now.set(this.clock.now()), 1000);
    void this.clock.sync().then(() => this.now.set(this.clock.now()));
    // A payment (a Lightning invoice) can run out before its checkout does: it is dropped then, and the buyer chooses
    // how to pay again, instead of looking at a dead invoice at 0:00.
    // Only once the real time is known: a device's clock running ahead would drop a good invoice.
    effect(() => {
      const now = this.now();
      if (this.clock.offset() === null) return;
      const c = this.checkout();
      const ends = c?.payment?.expiresAt;
      if (c && ends && Date.parse(ends) <= now && Date.parse(c.expiresAt) - now > 5000) this.store.clearPayment();
    });
    // The poll found it out (the checkout ran out with a payment on its way).
    effect(() => {
      if (this.checkout()?.processing) this.processing.set(true);
    });
    inject(DestroyRef).onDestroy(() => {
      clearInterval(tick);
      this.store.stopPolling();
    });
  }

  /** Shown once: the browser keeps the navigation state over a reload, when the error may be long over. */
  private forgetNavigationState(): void {
    const state = history.state as Record<string, unknown> | null;
    if (!state || (!state['payError'] && !state['popupBlocked'])) return;
    history.replaceState({ ...state, payError: null, popupBlocked: false }, '');
  }

  ngOnInit(): void {
    if (!this.checkout()) return;
    this.store.startPolling(status => this.onEnd(status));
  }

  private onEnd(status: CheckoutStatus): void {
    // Paid, or placed cash on delivery (confirmed elsewhere: this page itself offers only online methods). The
    // confirmation page takes what was bought out of the cart.
    if (status.status === 'paid' || status.status === 'confirmed') {
      void this.router.navigate(['/checkout/complete'], { replaceUrl: true });
    } else {
      this.ended.set(status);
    }
  }

  /** A method chosen here (after "Pay another way", or when none was opened yet). */
  async pay(method: PaymentMethodName): Promise<void> {
    if (this.busy()) return;
    const popup = method === 'card' ? window.open('about:blank', '_blank') : null;
    if (popup) popup.opener = null;
    this.busy.set(true);
    this.error.set(null);
    try {
      const url = webUrl((await this.store.pay(method)).hostedPaymentUrl);
      // A card doesn't say that the Bitcoin payment is over (CheckoutStore.pay).
      this.processing.set(!!this.checkout()?.processing);
      if (popup && url) popup.location.href = url;
      else popup?.close();
      this.popupBlocked.set(method === 'card' && !popup);
    } catch (e) {
      popup?.close();
      if (ApiError.from(e).code === 'payment_processing') this.processing.set(true);
      else this.error.set(this.i18n.error(e));
    } finally {
      // Kept with a payment open: beside a Bitcoin payment still waiting, the card's page and link show, not the notice.
      this.choosing.set(this.choosing() && (!!this.error() || !!this.payment()));
      this.busy.set(false);
    }
  }

  /**
   * A payment seen but never confirmed (replaced, or dropped by the network) must not leave the buyer stuck. A checkout
   * that ran out can't be paid another way: the API is asked again, and once that payment is given up it ends.
   */
  payAgain(): void {
    if (this.expired()) return this.store.recheck();
    this.store.clearPayment();
    this.choosing.set(true);
  }

  otherWay(): void {
    this.store.clearPayment();
    this.popupBlocked.set(false);
  }

  async copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      // No clipboard (http, old browser): the text is on screen to copy by hand.
    }
  }

  async cancel(): Promise<void> {
    try {
      await this.store.cancel();
    } catch (e) {
      // Paid (or placed) just before the cancel: the confirmation page, never "cancelled".
      if (e instanceof OrderAlreadyPlaced) {
        void this.router.navigate(['/checkout/complete'], { replaceUrl: true });
        return;
      }
      // A Bitcoin payment of it is seen: the "don't pay again" notice, whatever was on screen.
      if (e instanceof PaymentInProgress) {
        this.processing.set(true);
        this.choosing.set(false);
        this.error.set(null);
      } else this.error.set(this.i18n.error(e));
      // Not cancelled (no answer, still awaiting payment, or that payment): its invoice may still be paid, so the page goes on
      // watching it, never "cancelled".
      if (this.checkout()) {
        this.store.startPolling(status => this.onEnd(status));
        return;
      }
    }
    // One that had run out before the cancel stays expired, and so (as the poll says) is one the API no longer knows.
    const cancelled = this.store.status()?.status === 'cancelled';
    this.ended.set({ status: cancelled ? 'cancelled' : 'expired' } as CheckoutStatus);
  }
}
