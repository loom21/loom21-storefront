import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Subscription, catchError, from, map, mergeMap, of } from 'rxjs';
import { StorefrontApi } from '../../core/api/storefront-api';
import type { Quote, QuoteLine } from '../../core/api/types';
import { CartStore } from '../../core/cart/cart.store';
import { clampQuantity } from '../../core/format';
import { I18n, TPipe } from '../../core/i18n/i18n.service';
import { SeoService } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';
import { EmptyStateComponent } from '../../shared/empty-state.component';
import { appliedPromo } from '../../core/cart/promo';
import { cartWarnings } from '../../core/cart/warnings';
import { CheckoutStore } from '../../core/checkout/checkout.store';
import { NoPhotoComponent } from '../../shared/no-photo.component';
import { PromoCodeComponent } from '../../shared/promo-code.component';

/**
 * /cart (rendered in the browser): the cart priced by POST /quotes every time it changes, so names, prices, VAT and
 * availability are always the server's. Lines the quote leaves out or finds sold out are dropped from the cart, and
 * quantities over the most that can be bought come down (CartStore.reconcile), with a message. The quantities shown are
 * the cart's own, so quick changes never start from an old quote. The promo code (PromoCodeComponent) is asked with
 * every quote; its discount line comes from the quote's `promo`.
 */
@Component({
  selector: 'app-cart-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe, EmptyStateComponent, NoPhotoComponent, PromoCodeComponent],
  template: `
    @if (config.gallery() && cart.items().length === 0) {
      <app-empty-state [title]="'cart.title' | t" [text]="'cart.empty' | t" lineTestId="cart-empty">
        @if (restoreNotice(); as n) {
          <p class="notice" role="status" data-testid="restore-notice">{{ 'restore.' + n | t }}</p>
        }
        @for (w of warnings(); track w) {
          <p class="notice" role="status">{{ w }}</p>
        }
      </app-empty-state>
    } @else {
      <div class="container cart" [class]="config.gallery() ? 'gpage' : 'section'">
        @if (config.gallery()) {
          <header class="title-block">
            <h1>{{ 'cart.title' | t }}</h1>
          </header>
        } @else {
          <h1>{{ 'cart.title' | t }}</h1>
        }
        @if (restoreNotice(); as n) {
          <p class="notice" role="status" data-testid="restore-notice">{{ 'restore.' + n | t }}</p>
        }
        @for (w of warnings(); track w) {
          <p class="notice" role="status">{{ w }}</p>
        }
        @if (error()) {
          <p class="notice notice--error" role="alert">{{ error() }}</p>
          @if (cart.items().length) {
            @if (quote()) {
              <p class="muted small" data-testid="cart-outdated">{{ 'cart.outdated' | t }}</p>
            }
            <p>
              <button type="button" class="button" (click)="retry()" [disabled]="pricing()" data-testid="cart-retry">
                {{ 'loadFailed.retry' | t }}
              </button>
            </p>
          }
        }
        @if (cart.items().length === 0) {
          <p class="muted" data-testid="cart-empty">{{ 'cart.empty' | t }}</p>
          <a class="button" routerLink="/">{{ 'cart.continue' | t }}</a>
        } @else if (quote(); as q) {
          <ul class="lines" data-testid="cart-lines">
            @for (line of lines(); track line.productId) {
              <li class="line">
                @let photo = photos()[line.productId];
                <span class="line__photo" data-testid="line-photo">
                  @if (photo) {
                    <img [src]="photo" alt="" width="56" height="56" decoding="async" />
                  } @else if (photo === null) {
                    <app-no-photo />
                  }
                </span>
                <a class="line__name" [routerLink]="['/p', line.productId]">{{ line.name }}</a>
                <div class="stepper" role="group" [attr.aria-label]="'product.quantity' | t">
                  <button type="button" (click)="step(line, -1)" [attr.aria-label]="'product.less' | t">−</button>
                  <input
                    type="number"
                    inputmode="numeric"
                    min="1"
                    [max]="line.maxQuantity"
                    [value]="cart.quantityOf(line.productId)"
                    (change)="typed(line, $any($event.target))"
                    [attr.aria-label]="'product.quantity' | t"
                  />
                  <button
                    type="button"
                    (click)="step(line, 1)"
                    [disabled]="cart.quantityOf(line.productId) >= line.maxQuantity"
                    [attr.aria-label]="'product.more' | t"
                  >
                    +
                  </button>
                </div>
                <span class="line__total">{{ config.amount(line.lineTotal) }}</span>
                <button
                  type="button"
                  class="link-button"
                  (click)="remove(line.productId)"
                  [attr.aria-label]="'cart.removeItem' | t: { name: line.name }"
                >
                  {{ 'cart.remove' | t }}
                </button>
                @if (atMost()?.productId === line.productId) {
                  <p class="line__note" role="status" data-testid="line-max">{{ 'cart.atMost' | t: { n: atMost()!.n } }}</p>
                }
              </li>
            }
          </ul>
          @if (q.vat.amount > 0) {
            <p class="muted small" data-testid="cart-before-vat">{{ 'cart.beforeVat' | t }}</p>
          }
          <app-promo-code [quote]="q" />
          <dl class="totals">
            <dt>{{ (q.vat.amount > 0 ? 'cart.subtotalBeforeVat' : 'cart.subtotal') | t }}</dt>
            <dd>{{ config.amount(q.subtotal) }}</dd>
            @if (promo(); as p) {
              @if (p.amount > 0) {
                <dt>{{ 'totals.discount' | t: { code: p.code } }}</dt>
                <dd data-testid="cart-discount">−{{ config.amount(p.amount) }}</dd>
              }
            }
            @if (config.store()?.shippingMethods?.length) {
              <div>
                <dt>{{ 'cart.shipping' | t }}</dt>
                @if (promo()?.type === 'free_delivery') {
                  <dd data-testid="cart-free-delivery">{{ 'promo.freeDelivery' | t }}</dd>
                } @else {
                  <dd class="muted">{{ 'cart.shippingLater' | t }}</dd>
                }
              </div>
            }
            @if (q.vat.amount > 0) {
              <dt>{{ 'cart.vat' | t: { rate: q.vat.rate } }}</dt>
              <dd>{{ config.amount(q.vat.amount) }}</dd>
            }
            <div class="totals__total">
              <dt>{{ 'cart.total' | t }}</dt>
              <dd data-testid="cart-total">{{ config.amount(q.total, q.totalSats) }}</dd>
            </div>
          </dl>
          <p class="muted small">{{ 'cart.pricesExplained' | t }}</p>
          @if (!config.canOrder()) {
            <p class="notice">{{ 'store.checkoutUnavailable' | t }}</p>
          }
          <div class="actions">
            <a class="button" routerLink="/">{{ 'cart.continue' | t }}</a>
            <a
              class="button button--primary"
              routerLink="/checkout"
              [class.is-disabled]="!canCheckout()"
              [attr.aria-disabled]="!canCheckout()"
              (click)="!canCheckout() && $event.preventDefault()"
              data-testid="checkout"
            >
              {{ 'cart.checkout' | t }}
            </a>
          </div>
        } @else if (!error()) {
          <p class="muted" aria-busy="true">{{ 'cart.updating' | t }}</p>
        }
      </div>
    }
  `,
})
export class CartPage {
  readonly cart = inject(CartStore);
  readonly config = inject(StoreConfig);
  private readonly checkout = inject(CheckoutStore);
  private readonly api = inject(StorefrontApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly i18n = inject(I18n);

  readonly quote = signal<Quote | null>(null);
  readonly warnings = signal<string[]>([]);
  readonly error = signal<string | null>(null);
  /** A quote is on its way. */
  readonly pricing = signal(false);
  /** The quote's lines still in the cart: one taken out goes at once, before the next quote. */
  readonly lines = computed(() => (this.quote()?.lines ?? []).filter(l => this.cart.quantityOf(l.productId) > 0));
  readonly canCheckout = computed(() => this.config.canOrder() && this.lines().length > 0);
  /** The promo code the quote applied (its discount line), null when none applies. */
  readonly promo = computed(() => appliedPromo(this.cart.promo(), this.quote()));
  /** The line a larger quantity was typed for than may be ordered, and the most it takes: said under it until the next change. */
  readonly atMost = signal<{ productId: number; n: number } | null>(null);
  /** Each line's first photo (a quote has none): null when it has none or didn't load, absent while it loads. */
  readonly photos = signal<Record<number, string | null>>({});
  private readonly photosAsked = new Set<number>();
  private request: Subscription | null = null;
  /** Said once, on the visit /cart/restore opened: "Your cart is back" or "This link has expired". */
  readonly restoreNotice = signal(this.cart.restoreNotice());

  constructor() {
    this.cart.restoreNotice.set(null);
    inject(SeoService).set({ title: `${this.i18n.t('cart.title')} | ${this.config.store()?.name ?? ''}`, noindex: true });
    effect(() => this.price(this.cart.items(), this.cart.promo()));
  }

  /** − and +: from what the cart holds now, not from the quote, which is one answer behind after quick clicks. */
  step(line: QuoteLine, by: number): void {
    this.atMost.set(null);
    const n = this.cart.quantityOf(line.productId) + by;
    if (n <= 0) return this.remove(line.productId);
    this.cart.set(line.productId, clampQuantity(n, line.maxQuantity));
  }

  /** A quantity typed: 0 takes the line out; an empty field or no number changes nothing. The field shows what was taken. */
  typed(line: QuoteLine, input: HTMLInputElement): void {
    const n = input.value.trim() === '' ? NaN : Number(input.value);
    this.atMost.set(line.maxQuantity > 0 && n > line.maxQuantity ? { productId: line.productId, n: line.maxQuantity } : null);
    if (n === 0) return this.remove(line.productId);
    if (n >= 1) this.cart.set(line.productId, clampQuantity(n, line.maxQuantity));
    // The binding doesn't write a quantity that stayed the same.
    input.value = String(this.cart.quantityOf(line.productId));
  }

  /** Asks for the prices again after a failed quote. */
  retry(): void {
    this.price(this.cart.items(), this.cart.promo());
  }

  remove(productId: number): void {
    this.atMost.set(null);
    this.cart.remove(productId);
  }

  /** Once per product, a few at a time; a cart without its photos works as well. A variant answers with its own or its group's. */
  private loadPhotos(ids: number[]): void {
    const missing = ids.filter(id => !this.photosAsked.has(id));
    missing.forEach(id => this.photosAsked.add(id));
    from(missing)
      .pipe(
        mergeMap(
          id =>
            this.api.product(String(id), { group: false }).pipe(
              map(p => ({ id, photo: p.images[0]?.thumb ?? null })),
              catchError(() => of({ id, photo: null })),
            ),
          4,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ id, photo }) => this.photos.update(all => ({ ...all, [id]: photo })));
  }

  private price(items: { productId: number; quantity: number }[], promoCode: string | null): void {
    this.request?.unsubscribe();
    if (items.length === 0) {
      this.quote.set(null);
      this.error.set(null);
      this.pricing.set(false);
      return;
    }
    this.pricing.set(true);
    this.request = this.checkout.quote({ items, ...(promoCode ? { promoCode } : {}) }).subscribe({
      next: quote => {
        this.pricing.set(false);
        // First, before the reconcile below changes the cart (and asks again): an unknown code is let go, never sent a
        // second time.
        this.cart.settlePromo(quote);
        this.error.set(null);
        this.quote.set(quote);
        this.loadPhotos(quote.lines.map(l => l.productId));
        // The quote after a reconcile has no warnings left; keep the ones that explained the change.
        const warnings = cartWarnings(this.i18n, quote);
        if (warnings.length || !this.reconciled) this.warnings.set(warnings);
        this.reconciled = this.cart.reconcile(quote, items);
      },
      error: e => {
        this.pricing.set(false);
        this.error.set(this.i18n.error(e));
      },
    });
  }

  private reconciled = false;
}
