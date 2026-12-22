import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Subscription, startWith } from 'rxjs';
import { ApiError } from '../../core/api/api-error';
import { StorefrontApi } from '../../core/api/storefront-api';
import type { CheckoutMethod, CheckoutRequest, PaymentMethodName, Quote, ShippingMethod } from '../../core/api/types';
import { CartStore } from '../../core/cart/cart.store';
import { CheckoutStore, OrderAlreadyPlaced } from '../../core/checkout/checkout.store';
import { DeliveryChoice, courierPhone, isCourierMethod } from '../../core/courier';
import { webUrl } from '../../core/format';
import { I18n, TPipe } from '../../core/i18n/i18n.service';
import { SeoService } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';
import { EmptyStateComponent } from '../../shared/empty-state.component';
import { CourierDeliveryComponent } from './courier-delivery.component';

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
 *
 * Courier delivery (loom21 docs/loom21-couriers-plan.md §7): an office or address method opens its picker
 * (CourierDeliveryComponent) instead of the address form, needs the buyer's name and a phone the courier can call, and
 * sends the destination with the quote (a live method is priced from it) and the checkout. Until the destination is
 * chosen a live method says its price depends on it; a method over its "free over" threshold says Free.
 */
@Component({
  selector: 'app-checkout-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, TPipe, EmptyStateComponent, CourierDeliveryComponent],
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
  });

  private readonly shippingId = toSignal(this.form.controls.shippingMethodId.valueChanges.pipe(startWith(null as number | null)), {
    initialValue: null,
  });
  private readonly method = toSignal(this.form.controls.method.valueChanges, { initialValue: this.form.controls.method.value });
  readonly selectedShipping = computed(() => this.shippingMethods().find(m => m.id === this.shippingId()) ?? null);
  readonly needsAddress = computed(() => this.selectedShipping()?.requiresAddress ?? false);
  /** The chosen method is the merchant's courier (office or address): its picker instead of the address form. */
  readonly courierMethod = computed(() => {
    const m = this.selectedShipping();
    return m && isCourierMethod(m) ? m : null;
  });
  /** Where the courier delivers, once the picker has it complete; let go whenever the delivery method changes. */
  readonly delivery = signal<DeliveryChoice | null>(null);
  private readonly picker = viewChild(CourierDeliveryComponent);
  /** Cash on delivery is the buyer's choice. */
  readonly isCod = computed(() => this.method() === 'cash_on_delivery');
  /** The courier calls the buyer, so a courier method needs the phone too (and the name). */
  readonly phoneRequired = computed(() => !!this.courierMethod() || (this.isCod() && !!this.cod()?.requiresPhone));

  readonly quote = signal<Quote | null>(null);
  /** The courier can't price the chosen method now (it has no price of its own): the order can't use it. */
  readonly courierUnavailable = computed(
    () => !!this.courierMethod() && !!this.quote()?.warnings.some(w => w.code === 'courier_unavailable'),
  );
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

  constructor() {
    inject(SeoService).set({ title: `${this.i18n.t('checkout.title')} | ${this.config.store()?.name ?? ''}`, noindex: true });
    const methods = this.methods();
    if (methods.length) this.form.controls.method.setValue(methods[0]);
    else if (this.cod()) this.form.controls.method.setValue('cash_on_delivery');
    const shipping = this.shippingMethods();
    if (shipping.length === 1) this.form.controls.shippingMethodId.setValue(shipping[0].id);

    effect(() => this.price(this.cart.items(), this.shippingId(), this.isCod(), this.courierMethod() ? this.delivery() : null));
    // The phone's rule follows the payment and delivery choice at once: paying online again drops a "Required" shown for
    // cash on delivery, instead of keeping it until the next submit.
    effect(() => this.phoneRules(this.phoneRequired(), !!this.courierMethod()));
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
      }
    });
    this.form.controls.shippingMethodId.valueChanges.subscribe(() => {
      if (!this.steering) this.steeredFrom = null;
      this.delivery.set(null);
    });
  }

  /** The picker's choice (or null while it isn't complete). */
  delivered(choice: DeliveryChoice | null): void {
    this.delivery.set(choice);
  }

  /**
   * What a delivery method costs as the buyer reads it, next to its name: Free over its threshold; a live courier method
   * its quoted price once the destination is chosen, before that that its price depends on it; else its own price.
   */
  shippingPrice(m: ShippingMethod): string {
    const q = this.quote();
    if (m.freeOverAmount != null && q && q.subtotal >= m.freeOverAmount) return this.i18n.t('checkout.free');
    if (m.priceIsLive) {
      const chosen = m.id === this.shippingId() && q && !q.shippingEstimated && !this.courierUnavailable() && this.delivery();
      return chosen ? this.config.price(q.shipping, null) : this.i18n.t('checkout.priceOnDestination');
    }
    return m.price > 0 ? this.config.price(m.price, null) : '';
  }

  /** "Free over 50,00 €" under a method with a threshold the cart hasn't reached. */
  freeOver(m: ShippingMethod): string | null {
    const q = this.quote();
    if (m.freeOverAmount == null || (q && q.subtotal >= m.freeOverAmount)) return null;
    return this.i18n.t('checkout.freeDeliveryOver', { amount: this.config.price(m.freeOverAmount, null) });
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

  private price(
    items: { productId: number; quantity: number }[],
    shippingMethodId: number | null,
    cod: boolean,
    delivery: DeliveryChoice | null,
  ): void {
    this.quoting?.unsubscribe();
    if (!items.length) return this.quote.set(null);
    const request = {
      items,
      shippingMethodId,
      ...(cod ? { paymentMethod: 'cash_on_delivery' as const } : {}),
      ...(delivery ? { delivery: delivery.request } : {}),
    };
    this.quoting = this.api.quote(request).subscribe({
      next: quote => {
        this.quote.set(quote);
        // A quote that failed before is over now; an error from placing the order stays.
        // untracked: price() runs in an effect, which must not follow the error.
        if (this.quoteError !== null && untracked(this.error) === this.quoteError) this.error.set(null);
        this.quoteError = null;
      },
      error: e => {
        this.quoteError = this.i18n.error(e);
        this.error.set(this.quoteError);
      },
    });
  }

  invalid(name: keyof typeof this.form.controls): boolean {
    const control = this.form.controls[name];
    return control.invalid && (control.touched || this.submitted());
  }

  /**
   * The phone, required for cash on delivery when the store says so and for a courier method: spaces alone are no phone
   * (the request trims them). For a courier it must be a number the courier can call (courierPhone), and the name is
   * required too.
   */
  private phoneRules(required: boolean, courier: boolean): void {
    const { phone, name } = this.form.controls;
    const callable = (c: { value: string }) => (!c.value.trim() || courierPhone(c.value) ? null : { phone: true });
    phone.setValidators([
      ...(required ? [Validators.required, Validators.pattern(/\S/)] : []),
      ...(courier ? [callable] : []),
      Validators.maxLength(50),
    ]);
    phone.updateValueAndValidity();
    name.setValidators(courier ? [Validators.required, Validators.pattern(/\S/), Validators.maxLength(200)] : [Validators.maxLength(200)]);
    name.updateValueAndValidity();
  }

  /** Address fields required only for a delivery that needs one; a delivery choice only when the store offers any. */
  private validate(): boolean {
    const c = this.form.controls;
    const required = (name: 'line1' | 'city' | 'country', on: boolean) => {
      c[name].setValidators(on ? [Validators.required, Validators.maxLength(name === 'country' ? 2 : 200)] : [Validators.maxLength(200)]);
      c[name].updateValueAndValidity();
    };
    const address = this.needsAddress();
    required('line1', address);
    required('city', address);
    required('country', address);
    c.shippingMethodId.setValidators(this.shippingMethods().length ? [Validators.required] : []);
    c.shippingMethodId.updateValueAndValidity();
    c.method.setValidators([Validators.required]);
    c.method.updateValueAndValidity();
    this.phoneRules(this.phoneRequired(), !!this.courierMethod());
    this.form.markAllAsTouched();
    // A courier method needs its destination: the address picker's last keystrokes count without waiting.
    if (this.courierMethod()) this.delivery.set(this.picker()?.flush() ?? null);
    return this.form.valid && (!this.courierMethod() || !!this.delivery());
  }

  async submit(): Promise<void> {
    this.submitted.set(true);
    this.error.set(null);
    if (this.busy() || !this.validate() || !this.cart.items().length) {
      if (this.form.invalid || (this.courierMethod() && !this.delivery())) this.error.set(this.i18n.t('error.validation_failed'));
      return;
    }
    if (this.courierUnavailable()) {
      this.error.set(this.i18n.t('checkout.courierUnavailable'));
      return;
    }
    if (this.isCod() && this.codUnavailable()) {
      this.error.set(this.codUnavailable());
      return;
    }
    const v = this.form.getRawValue();
    if (v.method === 'cash_on_delivery') return this.placeCashOnDelivery(this.request(v));
    const method = v.method as PaymentMethodName;
    // Opened inside the click, before any await: a popup opened later is blocked.
    const popup = method === 'card' ? window.open('about:blank', '_blank') : null;
    if (popup) popup.opener = null;

    const request = this.request(v);

    this.busy.set(true);
    try {
      await this.checkoutStore.start(request, this.deliverySummary());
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
      if (!(await this.alreadyPlaced(e))) this.failed(e);
    } finally {
      this.busy.set(false);
    }
  }

  /** The checkout kept from before turned out to be an order already: its confirmation page, never a second order. */
  private async alreadyPlaced(e: unknown): Promise<boolean> {
    if (!(e instanceof OrderAlreadyPlaced)) return false;
    await this.router.navigate(['/checkout/complete'], { replaceUrl: true });
    return true;
  }

  /**
   * Cash on delivery: the order (holding the stock), then its confirmation, then the confirmation page. When the API
   * refuses it (no phone, over the maximum, too late), the order is cancelled, so its stock isn't held, and the buyer
   * stays here to fix it. With no answer at all (the connection dropped), it stays open and the next try confirms it.
   */
  private async placeCashOnDelivery(request: CheckoutRequest): Promise<void> {
    const body = JSON.stringify(request);
    const retry = this.codRetry === body && !!this.checkoutStore.checkout();
    this.codRetry = null;
    let opened = retry;
    this.busy.set(true);
    try {
      if (!retry) await this.checkoutStore.start(request, this.deliverySummary());
      opened = true;
      await this.checkoutStore.confirmCashOnDelivery();
      await this.router.navigate(['/checkout/complete'], { replaceUrl: true });
    } catch (e) {
      if (await this.alreadyPlaced(e)) return;
      const error = ApiError.from(e);
      if (opened && (error.status === 0 || error.status >= 500)) this.codRetry = body;
      else if (opened) {
        // Refused: let the checkout go, so its stock isn't held. When the refusal says it is an order already
        // (checkout_not_awaiting: confirmed from another tab, or paid), release keeps it and says so.
        try {
          await this.checkoutStore.release();
        } catch (r) {
          if (await this.alreadyPlaced(r)) return;
        }
      }
      this.failed(error);
    } finally {
      this.busy.set(false);
    }
  }

  private failed(e: unknown): void {
    const error = ApiError.from(e);
    if (error.code === 'insufficient_stock') this.applyStock(error);
    // A group of variants can't be ordered: it leaves the cart (as the cart page's quote does), so the next try goes through.
    if (error.code === 'variant_required') for (const id of error.problem?.productIds ?? []) this.cart.remove(id);
    if ((error.code === 'cod_not_available' && error.problem?.reason === 'phone_required') || error.code === 'phone_required') {
      this.form.controls.phone.setErrors({ required: true });
      this.form.controls.phone.markAsTouched();
    }
    if (error.code === 'name_required') {
      this.form.controls.name.setErrors({ required: true });
      this.form.controls.name.markAsTouched();
    }
    this.error.set(error.code === 'cod_not_available' ? this.codReason(error.problem?.reason ?? null) : this.i18n.error(error));
  }

  private request(v: ReturnType<typeof this.form.getRawValue>): CheckoutRequest {
    const delivery = this.courierMethod() ? this.delivery() : null;
    return {
      items: this.cart.items(),
      shippingMethodId: v.shippingMethodId,
      ...(delivery ? { delivery: delivery.request } : {}),
      note: v.note.trim() || null,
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

  /** Where a courier delivers, for the confirmation page; null for any other method. */
  private deliverySummary() {
    return (this.courierMethod() && this.delivery()?.summary) || null;
  }

  /** "Only 2 left": the cart takes what is available, and drops what is gone. */
  private applyStock(error: ApiError): void {
    for (const line of error.problem?.lines ?? []) {
      const available = Math.floor(line.available);
      if (available > 0) this.cart.set(line.productId, available);
      else this.cart.remove(line.productId);
    }
  }
}
