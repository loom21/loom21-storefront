import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Subscription, firstValueFrom, startWith } from 'rxjs';
import { ApiError } from '../../core/api/api-error';
import { StorefrontApi } from '../../core/api/storefront-api';
import type { CartItem, CheckoutMethod, CheckoutRequest, PaymentMethodName, PromoWarning, Quote } from '../../core/api/types';
import { CartStore } from '../../core/cart/cart.store';
import { LinePhotos } from '../../core/cart/line-photos';
import { CheckoutStore, OrderAlreadyPlaced, OrderPromo, PaymentInProgress } from '../../core/checkout/checkout.store';
import { webUrl } from '../../core/format';
import { I18n, TPipe } from '../../core/i18n/i18n.service';
import { SeoService } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';
import { EmptyStateComponent } from '../../shared/empty-state.component';
import { appliedPromo, promoDropped, promoView } from '../../core/cart/promo';
import { cartWarnings } from '../../core/cart/warnings';
import { injectFocusInvalid } from '../../shared/focus-invalid';
import { NoPhotoComponent } from '../../shared/no-photo.component';
import { PromoCodeComponent } from '../../shared/promo-code.component';

/** EU and EEA countries, then a few common others; names in the store's language (Intl.DisplayNames). */
const COUNTRIES = [
  'BG',
  'AT',
  'BE',
  'HR',
  'CY',
  'CZ',
  'DK',
  'EE',
  'FI',
  'FR',
  'DE',
  'GR',
  'HU',
  'IE',
  'IT',
  'LV',
  'LT',
  'LU',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SK',
  'SI',
  'ES',
  'SE',
  'IS',
  'LI',
  'NO',
  'CH',
  'GB',
  'RS',
  'MK',
  'TR',
  'US',
  'CA',
];

/**
 * /checkout (rendered in the browser): the buyer's details, delivery and payment method, then POST /checkouts (which
 * holds the stock) and the payment. A card payment opens its tab inside the click, before any await, so popup
 * blockers allow it; the hosted page is loaded into it once the API answers.
 *
 * Cash on delivery (loom21 docs/loom21-cash-on-delivery-plan.md §7), when the store's cashOnDelivery is set: one more
 * choice next to the online methods. Chosen, the quote asks for it (its fee in the total), the phone is required when the
 * store says so, and delivery methods that don't allow it can't be picked; the quote says when the order can't use it,
 * and why. Placing the order confirms it at once (POST …/payments with cash_on_delivery): no pay page, no polling.
 */
@Component({
  selector: 'app-checkout-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, TPipe, EmptyStateComponent, NoPhotoComponent, PromoCodeComponent],
  templateUrl: './checkout.page.html',
})
export class CheckoutPage {
  readonly config = inject(StoreConfig);
  readonly cart = inject(CartStore);
  readonly checkoutStore = inject(CheckoutStore);
  private readonly api = inject(StorefrontApi);
  private readonly router = inject(Router);
  private readonly i18n = inject(I18n);
  private readonly fb = inject(FormBuilder);
  private readonly focusInvalid = injectFocusInvalid();
  private readonly linePhotos = inject(LinePhotos);
  /** Gallery: the summary's photos by product id. */
  readonly photos = this.linePhotos.photos;

  readonly methods = computed(() => (this.config.store()?.paymentMethods ?? []) as PaymentMethodName[]);
  /** The store's cash on delivery, null when it isn't offered. */
  readonly cod = computed(() => this.config.store()?.cashOnDelivery ?? null);
  readonly shippingMethods = computed(() => this.config.store()?.shippingMethods ?? []);
  readonly termsPage = computed(() => this.config.pages().some(p => p.type === 'terms'));
  readonly countries = (() => {
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames([this.i18n.locale], { type: 'region' });
    } catch {
      names = null;
    }
    return COUNTRIES.map(code => ({ code, name: names?.of(code) ?? code }));
  })();

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(256)]],
    name: ['', [Validators.maxLength(200)]],
    phone: ['', [Validators.maxLength(50)]],
    shippingMethodId: [null as number | null],
    line1: ['', [Validators.maxLength(200)]],
    line2: ['', [Validators.maxLength(200)]],
    city: ['', [Validators.maxLength(100)]],
    region: ['', [Validators.maxLength(100)]],
    postcode: ['', [Validators.maxLength(20)]],
    country: [this.i18n.language === 'bg' ? 'BG' : ''],
    note: ['', [Validators.maxLength(1000)]],
    method: ['' as CheckoutMethod | ''],
    /** "Email me a reminder…": unticked, shown only when GET /store's remindersOffered (loom21 docs/loom21-abandoned-cart-plan.md D1). */
    reminder: [false],
  });

  private readonly shippingId = toSignal(this.form.controls.shippingMethodId.valueChanges.pipe(startWith(null as number | null)), {
    initialValue: null,
  });
  private readonly method = toSignal(this.form.controls.method.valueChanges, { initialValue: this.form.controls.method.value });
  readonly needsAddress = computed(() => this.shippingMethods().find(m => m.id === this.shippingId())?.requiresAddress ?? false);
  /** Cash on delivery is the buyer's choice. */
  readonly isCod = computed(() => this.method() === 'cash_on_delivery');
  /** Who the parcel is for: a delivery to an address, or one paid to the courier (perhaps at their office), needs a name. */
  readonly nameRequired = computed(() => this.needsAddress() || this.isCod());
  readonly phoneRequired = computed(() => this.isCod() && !!this.cod()?.requiresPhone);

  readonly quote = signal<Quote | null>(null);
  /** The promo code the quote on screen applied: its discount line, and what the confirmation page shows. */
  readonly promo = computed(() => appliedPromo(this.cart.promo(), this.quote()));
  /**
   * A quote is on its way: the order waits for it, so it is never placed at a total (or without a discount) the buyer
   * hasn't seen.
   */
  readonly pricing = signal(false);
  /** The last quote failed: no total is shown, and "Try again" asks for it. */
  readonly quoteFailed = signal(false);
  /** What the quotes said about the cart ("… is sold out, so it was taken out"), as on the cart page. */
  readonly warnings = signal<string[]>([]);
  private reconciled = false;
  /** Free delivery from the code, once a delivery method is chosen. */
  readonly freeDelivery = computed(() => this.promo()?.type === 'free_delivery' && this.shippingId() != null);
  /**
   * Why this order can't be paid on delivery, as the buyer reads it; null when it can (or before the first quote). A
   * delivery method that doesn't allow it doesn't grey it out: choosing it steers the delivery choice instead.
   */
  readonly codUnavailable = computed(() => {
    const q = this.quote();
    const availability = q?.cashOnDelivery;
    if (!q || !availability || availability.available) return null;
    if (availability.reason === 'shipping_method_not_allowed' && this.shippingMethods().some(m => m.allowsCashOnDelivery)) {
      // The API names the delivery method before the limits, so it may hide that the order is over the maximum with any
      // delivery. The order without its delivery is the least it can cost: over the maximum, no delivery method helps.
      const max = this.cod()?.maxOrderTotal;
      const shippingGross = q.shipping * (1 + (q.vat.amount > 0 ? q.vat.rate : 0) / 100);
      return max != null && q.total - shippingGross > max ? this.codReason('above_maximum') : null;
    }
    return this.codReason(availability.reason);
  });
  /**
   * The chosen delivery method doesn't allow cash on delivery (shown under the choice while it isn't chosen). The API
   * says the same before any is chosen: that isn't shown.
   */
  readonly codShippingHint = computed(
    () => this.quote()?.cashOnDelivery?.reason === 'shipping_method_not_allowed' && this.shippingId() != null && !this.codUnavailable(),
  );
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly submitted = signal(false);
  private quoting: Subscription | null = null;
  /** The error text a failed quote showed, so the next good quote can take it away. */
  private quoteError: string | null = null;
  /** The error on screen is "check the highlighted fields": gone once the last of them is fine. */
  private fieldsWrong = false;
  /**
   * The request whose cash-on-delivery confirmation failed without an answer (a network error): its checkout is still
   * open, and the next try confirms that one again (safe: a repeat answers the same) instead of making a second order.
   */
  private codRetry: string | null = null;
  /**
   * The delivery method the buyer had when choosing cash on delivery changed it (steered), put back if cash on delivery
   * then turns out not to be possible; forgotten when the buyer picks a delivery method themself.
   */
  private steeredFrom: { id: number | null } | null = null;
  private steering = false;
  /** Says that choosing cash on delivery changed the delivery method, or that another must be picked, until the buyer picks one. */
  readonly steered = signal<string | null>(null);

  constructor() {
    inject(SeoService).set({ title: `${this.i18n.t('checkout.title')} | ${this.config.store()?.name ?? ''}`, noindex: true });
    const methods = this.methods();
    if (methods.length) this.form.controls.method.setValue(methods[0]);
    else if (this.cod()) this.form.controls.method.setValue('cash_on_delivery');
    const shipping = this.shippingMethods();
    if (shipping.length === 1) this.form.controls.shippingMethodId.setValue(shipping[0].id);

    effect(() => this.price(this.cart.items(), this.shippingId(), this.isCod(), this.cart.promo()));
    // The phone's rule follows the payment choice at once: paying online again drops a "Required" shown for cash on
    // delivery, instead of keeping it until the next submit.
    effect(() => this.contactRules('phone', this.phoneRequired()));
    // The name's follows the delivery too, in the same way.
    effect(() => this.contactRules('name', this.nameRequired()));
    // Without a delivery to an address its fields are hidden: what they lack no longer stops the form.
    effect(() => {
      if (!this.needsAddress()) this.addressRules(false);
    });
    this.form.statusChanges.subscribe(() => {
      if (!this.fieldsWrong || !this.form.valid) return;
      this.fieldsWrong = false;
      this.error.set(null);
    });
    // The order stopped qualifying while cash on delivery was chosen (the cart grew past the maximum): back to paying
    // online, where the store has a way; the reason shows under the choice.
    effect(() => {
      if (!this.isCod() || !this.codUnavailable() || !this.methods().length) return;
      this.form.controls.method.setValue(this.methods()[0]);
      // The delivery method changed for it goes back to the buyer's.
      if (this.steeredFrom) this.steer(this.steeredFrom.id);
      this.steeredFrom = null;
    });
    // Choosing cash on delivery with a delivery method that doesn't allow it: the only one that does is picked instead,
    // or, with several, the buyer picks one of them (the others are disabled).
    effect(() => {
      if (!this.isCod()) return;
      const allowed = this.shippingMethods().filter(m => m.allowsCashOnDelivery);
      const current = this.shippingMethods().find(m => m.id === this.shippingId());
      if (current?.allowsCashOnDelivery) return;
      if (allowed.length === 1 || current) {
        this.steeredFrom ??= { id: this.shippingId() };
        this.steer(allowed.length === 1 ? allowed[0].id : null);
        this.steered.set(current ? this.steeredText(current.name, allowed.length === 1 ? allowed[0] : null) : null);
      }
    });
    this.form.controls.shippingMethodId.valueChanges.subscribe(() => {
      if (this.steering) return;
      this.steeredFrom = null;
      this.steered.set(null);
    });
  }

  private steeredText(old: string, to: { name: string; price: number } | null): string {
    if (!to) return this.i18n.t('checkout.cod.chooseDelivery', { old });
    const price = to.price > 0 ? ` (${`${this.config.price(to.price, null)} ${this.config.vatNote()}`.trim()})` : '';
    return this.i18n.t('checkout.cod.deliveryChanged', { name: to.name, price, old });
  }

  /** Changes the delivery method for the buyer (not their own pick). */
  private steer(id: number | null): void {
    this.steering = true;
    this.form.controls.shippingMethodId.setValue(id);
    this.steering = false;
  }

  /** Why cash on delivery can't be used, with the store's limits ("Not available for orders over 300,00 €"). */
  private codReason(reason: string | null): string {
    const c = this.cod();
    return this.i18n.codReason(reason, { min: this.config.amount(c?.minOrderTotal ?? 0), max: this.config.amount(c?.maxOrderTotal ?? 0) });
  }

  /** A delivery method can't be picked while cash on delivery is chosen and it doesn't allow it. */
  shippingBlocked(allowsCashOnDelivery: boolean): boolean {
    return this.isCod() && !allowsCashOnDelivery;
  }

  /** Asks for the total again after a failed quote. */
  retry(): void {
    this.price(this.cart.items(), this.shippingId(), this.isCod(), this.cart.promo());
  }

  private price(items: CartItem[], shippingMethodId: number | null, cod: boolean, promoCode: string | null): void {
    this.quoting?.unsubscribe();
    if (!items.length) {
      this.pricing.set(false);
      this.quoteFailed.set(false);
      return this.quote.set(null);
    }
    const request = {
      items,
      shippingMethodId,
      ...(cod ? { paymentMethod: 'cash_on_delivery' as const } : {}),
      ...(promoCode ? { promoCode } : {}),
    };
    this.pricing.set(true);
    this.quoting = this.checkoutStore.quote(request).subscribe({
      next: quote => {
        this.pricing.set(false);
        // First, before anything else can ask again: an unknown code is let go, never sent a second time.
        this.cart.settlePromo(quote);
        this.quote.set(quote);
        this.quoteFailed.set(false);
        if (this.config.gallery()) this.linePhotos.load(quote.lines.map(l => l.productId));
        // The quote after a reconcile has no warnings left; keep the ones that explained the change.
        const warnings = cartWarnings(this.i18n, quote);
        if (warnings.length || !this.reconciled) this.warnings.set(warnings);
        this.reconciled = this.cart.reconcile(quote, items);
        // A quote that failed before is over now; an error from placing the order stays.
        // untracked: price() runs in an effect, which must not follow the error.
        if (this.quoteError !== null && untracked(this.error) === this.quoteError) this.error.set(null);
        this.quoteError = null;
      },
      error: e => {
        this.pricing.set(false);
        // The total on screen is for another cart, delivery or payment: none is shown rather than a wrong one.
        this.quote.set(null);
        this.quoteFailed.set(true);
        this.fieldsWrong = false;
        this.quoteError = this.i18n.error(e);
        this.error.set(this.quoteError);
      },
    });
  }

  invalid(name: keyof typeof this.form.controls): boolean {
    const control = this.form.controls[name];
    return control.invalid && (control.touched || this.submitted());
  }

  /** What is wrong with a field, under it; null while it is fine or not touched yet. */
  fieldError(name: keyof typeof this.form.controls): string | null {
    if (!this.invalid(name)) return null;
    const errors = this.form.controls[name].errors ?? {};
    if (errors['maxlength']) return this.i18n.t('form.tooLong', { n: errors['maxlength'].requiredLength });
    return this.i18n.t(errors['email'] ? 'checkout.invalidEmail' : 'checkout.required');
  }

  /** The field's hint and its error, for its aria-describedby; null when it has neither. */
  describedBy(name: keyof typeof this.form.controls, hint: string | null = null): string | null {
    return [hint, this.invalid(name) ? `${name}-error` : null].filter(Boolean).join(' ') || null;
  }

  /**
   * The name (nameRequired) and the phone (for cash on delivery when the store says so), required or not: spaces alone
   * are neither (the request trims them).
   */
  private contactRules(name: 'name' | 'phone', required: boolean): void {
    const control = this.form.controls[name];
    const max = Validators.maxLength({ name: 200, phone: 50 }[name]);
    control.setValidators(required ? [Validators.required, Validators.pattern(/\S/), max] : [max]);
    control.updateValueAndValidity();
  }

  /** Address fields required only for a delivery that needs one. */
  private addressRules(address: boolean): void {
    const c = this.form.controls;
    // Spaces alone are no street or city (the request trims them).
    const required = (name: 'line1' | 'city' | 'country', on: boolean) => {
      const max = Validators.maxLength({ line1: 200, city: 100, country: 2 }[name]);
      c[name].setValidators(on ? [Validators.required, Validators.pattern(/\S/), max] : []);
      c[name].updateValueAndValidity();
    };
    required('line1', address);
    required('city', address);
    required('country', address);
    // Hidden without a delivery that needs an address, and not sent: nothing in them can stop the order.
    for (const [name, max] of [
      ['line2', 200],
      ['region', 100],
      ['postcode', 20],
    ] as const) {
      c[name].setValidators(address ? [Validators.maxLength(max)] : []);
      c[name].updateValueAndValidity();
    }
  }

  /** Sets what the order needs now and says whether the form has it; a delivery choice only when the store offers any. */
  private validate(): boolean {
    const c = this.form.controls;
    this.addressRules(this.needsAddress());
    c.shippingMethodId.setValidators(this.shippingMethods().length ? [Validators.required] : []);
    c.shippingMethodId.updateValueAndValidity();
    c.method.setValidators([Validators.required]);
    c.method.updateValueAndValidity();
    this.contactRules('name', this.nameRequired());
    this.contactRules('phone', this.phoneRequired());
    this.form.markAllAsTouched();
    this.fieldsWrong = this.form.invalid;
    return this.form.valid;
  }

  async submit(): Promise<void> {
    this.submitted.set(true);
    this.error.set(null);
    if (this.busy() || !this.validate() || !this.cart.items().length) {
      if (this.form.invalid) {
        this.error.set(this.i18n.t('error.validation_failed'));
        this.focusInvalid();
      }
      return;
    }
    if (this.isCod() && this.codUnavailable()) {
      this.error.set(this.codUnavailable());
      return;
    }
    // Enter in a field, while the button waits for the total.
    if (this.pricing()) return;
    // Cash on delivery is placed for good by this click, so not without its total on screen: asked for again instead.
    // Paying online goes on: the pay page shows the total before anything is paid.
    if (this.isCod() && !this.quote()) return this.retry();
    const v = this.form.getRawValue();
    if (v.method === 'cash_on_delivery') return this.placeCashOnDelivery(this.request(v));
    const method = v.method as PaymentMethodName;
    // Opened inside the click, before any await: a popup opened later is blocked.
    const popup = method === 'card' ? window.open('about:blank', '_blank') : null;
    if (popup) popup.opener = null;

    const request = this.request(v);

    this.busy.set(true);
    try {
      await this.checkoutStore.start(request, this.orderPromo(), this.quote());
      // The order exists from here on. When its payment can't be opened, the pay page says why and offers the methods
      // again: staying here would make a second order, and hold the stock twice, on the next try.
      let payError: string | null = null;
      let url: string | null = null;
      try {
        url = webUrl((await this.checkoutStore.pay(method)).hostedPaymentUrl);
      } catch (e) {
        payError = this.i18n.error(e);
      }
      if (popup && url) popup.location.href = url;
      else popup?.close();
      await this.router.navigate(['/checkout/pay'], { state: { popupBlocked: method === 'card' && !popup && !payError, payError } });
    } catch (e) {
      popup?.close();
      if (!(await this.elsewhere(e))) this.failed(e, request.items);
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * The checkout kept from before turned out to be an order already (its confirmation page), or its payment waits for
   * confirmation (the pay page): never a second order.
   */
  private async elsewhere(e: unknown): Promise<boolean> {
    if (e instanceof PaymentInProgress) {
      await this.router.navigate(['/checkout/pay']);
      return true;
    }
    if (!(e instanceof OrderAlreadyPlaced)) return false;
    await this.router.navigate(['/checkout/complete'], { replaceUrl: true });
    return true;
  }

  /**
   * Cash on delivery: the total is asked for once more, and when it changed the buyer sees the new one and decides
   * again. Then the order (holding the stock), then its confirmation, then the confirmation page. When the API
   * refuses it (no phone, over the maximum, too late), the order is cancelled, so its stock isn't held, and the buyer
   * stays here to fix it; refused because a Bitcoin payment of it waits for confirmation, the buyer goes back to that payment
   * (elsewhere). With no answer at all (the connection dropped), it stays open and the next try confirms it.
   */
  private async placeCashOnDelivery(request: CheckoutRequest): Promise<void> {
    const body = JSON.stringify(request);
    const retry = this.codRetry === body && !!this.checkoutStore.checkout();
    this.codRetry = null;
    let opened = retry;
    this.busy.set(true);
    try {
      if (!retry) {
        if (await this.codTotalChanged(request)) {
          this.error.set(this.i18n.t('checkout.cod.totalChanged'));
          this.retry();
          return;
        }
        await this.checkoutStore.start(request, this.orderPromo());
      }
      opened = true;
      await this.checkoutStore.confirmCashOnDelivery();
      await this.router.navigate(['/checkout/complete'], { replaceUrl: true });
    } catch (e) {
      if (await this.elsewhere(e)) return;
      const error = ApiError.from(e);
      if (opened && (error.status === 0 || error.status >= 500)) this.codRetry = body;
      else if (opened) {
        // Refused: let the checkout go, so its stock isn't held. When the refusal says it is an order already
        // (checkout_not_awaiting: confirmed from another tab, or paid), release keeps it and says so.
        try {
          await this.checkoutStore.release();
        } catch (r) {
          if (await this.elsewhere(r)) return;
        }
      }
      this.failed(error, request.items);
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * Whether the order costs something else now than the total on screen (a price or the fee changed while the page was
   * open): no pay page shows a cash-on-delivery order's total before it is final. A checkout kept from before is let go
   * first, as `start` does: it may be an order already, and what it holds (a code's last use) would change the quote.
   * So is one whose answer was lost: asked for again first (the same Idempotency-Key gives the same checkout).
   */
  private async codTotalChanged(request: CheckoutRequest): Promise<boolean> {
    const seen = this.quote()?.total;
    if (this.checkoutStore.checkout()?.processing) throw new PaymentInProgress();
    if (this.checkoutStore.unanswered(request)) await this.checkoutStore.start(request, this.orderPromo());
    await this.checkoutStore.release();
    const now = await firstValueFrom(
      this.checkoutStore.quote({
        items: request.items,
        shippingMethodId: request.shippingMethodId,
        paymentMethod: 'cash_on_delivery',
        ...(request.promoCode ? { promoCode: request.promoCode } : {}),
      }),
    );
    return seen === undefined || Math.abs(now.total - seen) >= 0.005;
  }

  private failed(e: unknown, items: readonly CartItem[]): void {
    const error = ApiError.from(e);
    if (error.code === 'insufficient_stock') return this.error.set(this.applyStock(error));
    if (error.code === 'validation_failed' && this.applyItemErrors(error, items)) return;
    // A group of variants can't be ordered: it leaves the cart (as the cart page's quote does), so the next try goes through.
    if (error.code === 'variant_required') for (const id of error.problem?.productIds ?? []) this.cart.remove(id);
    if (error.code === 'cod_not_available' && error.problem?.reason === 'phone_required') {
      this.form.controls.phone.setErrors({ required: true });
      this.form.controls.phone.markAsTouched();
      this.focusInvalid();
    }
    if (error.code === 'promo_invalid') {
      // Checked again with the email (one use per buyer): the reason shows, and the buyer removes the code to go on. An
      // unknown code (sent after a failed quote) or too many tries is let go at once, as from a quote.
      const reason = error.problem?.reason ?? null;
      const min = this.quote()?.promo?.minSubtotal ?? null;
      const code = this.cart.promo();
      if (code && promoDropped(reason)) this.cart.refusePromo({ code, warning: reason as PromoWarning, minSubtotal: min });
      this.error.set(this.i18n.promoWarning(reason, min != null ? this.config.amount(min) : ''));
      return;
    }
    this.error.set(error.code === 'cod_not_available' ? this.codReason(error.problem?.reason ?? null) : this.i18n.error(error));
  }

  /** The code and its discount, kept with the checkout for the confirmation page. */
  private orderPromo(): OrderPromo | null {
    const p = this.promo();
    return p ? { code: p.code, type: p.type, amount: p.amount } : null;
  }

  /**
   * The code the order sends: the one the quote applied, or a kept code no quote has answered for (the quote failed),
   * which the checkout checks itself. Never one the quote refused: it would only be refused again.
   */
  private orderCode(): string | null {
    const view = promoView(this.cart.promo(), this.quote());
    return view.kind === 'applied' || view.kind === 'pending' ? view.code : null;
  }

  private request(v: ReturnType<typeof this.form.getRawValue>): CheckoutRequest {
    const promoCode = this.orderCode();
    return {
      items: this.cart.items(),
      shippingMethodId: v.shippingMethodId,
      note: v.note.trim() || null,
      // Only with a code: a request without one is hashed (Idempotency-Key) as before promo codes.
      ...(promoCode ? { promoCode } : {}),
      // Consent only when the box was shown and ticked; the language is the one the buyer reads the store in.
      ...(this.config.store()?.remindersOffered && v.reminder ? { reminderConsent: true } : {}),
      language: this.i18n.language,
      source: 'store',
      buyer: {
        email: v.email.trim(),
        name: v.name.trim() || null,
        phone: v.phone.trim() || null,
        shippingAddress: this.needsAddress()
          ? {
              line1: v.line1.trim(),
              line2: v.line2.trim() || null,
              city: v.city.trim(),
              region: v.region.trim() || null,
              postcode: v.postcode.trim() || null,
              country: v.country,
            }
          : null,
      },
    };
  }

  /** "Only 2 of … left": the cart takes what is available and drops what is gone. Returns what the buyer reads, by name. */
  private applyStock(error: ApiError): string {
    const quote = this.quote();
    const texts = (error.problem?.lines ?? []).map(line => {
      const n = Math.max(0, Math.floor(line.available));
      const name = quote?.lines.find(l => l.productId === line.productId)?.name;
      this.cart.set(line.productId, n);
      if (!name) return n > 0 ? this.i18n.t('error.insufficient_stock', { n }) : this.i18n.t('error.sold_out');
      return this.i18n.t(n > 0 ? 'checkout.stockLeft' : 'cart.warning.out_of_stock', { n, name });
    });
    return [...new Set(texts)].join(' ') || this.i18n.error(error);
  }

  /**
   * A 422 about the cart, not the form ("items[1].productId": gone off sale since the last quote; "items[1].quantity": the
   * most per line came down): the item goes, or a new quote corrects its quantity, and the buyer reads that instead of
   * "check the highlighted fields". False when the errors are the form's.
   */
  private applyItemErrors(error: ApiError, items: readonly CartItem[]): boolean {
    const fields = Object.keys(error.problem?.errors ?? {}).filter(f => /^items\b/.test(f));
    if (!fields.length) return false;
    const gone = fields.map(f => /^items\[(\d+)\]\.productId$/.exec(f)).filter(m => !!m);
    for (const m of gone) {
      const item = items[Number(m[1])];
      if (item) this.cart.remove(item.productId);
    }
    this.error.set(this.i18n.t(gone.length === fields.length ? 'cart.warning.product_unavailable' : 'checkout.cartProblem'));
    // A removed item asks for a new quote by itself.
    if (!gone.length) this.retry();
    return true;
  }
}
