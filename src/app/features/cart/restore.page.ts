import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiError } from '../../core/api/api-error';
import { StorefrontApi } from '../../core/api/storefront-api';
import type { CartItem } from '../../core/api/types';
import { CartStore } from '../../core/cart/cart.store';
import { I18n, TPipe } from '../../core/i18n/i18n.service';
import { SeoService } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';

/**
 * /cart/restore?t= (rendered in the browser): a reminder email's cart link (loom21 docs/loom21-abandoned-cart-plan.md
 * §7, D5). GET /cart-restore/{token} gives product ids and quantities only, never anyone's details; they replace the
 * cart, after asking when the cart already holds something else, and /cart then prices them afresh. An unknown or
 * expired link opens /cart with "This link has expired".
 */
@Component({
  selector: 'app-restore-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe],
  template: `
    <div class="container cart" [class]="config.gallery() ? 'gpage' : 'section'" data-testid="restore">
      <h1>{{ 'cart.title' | t }}</h1>
      @if (pending(); as items) {
        <p data-testid="restore-question">{{ 'restore.replaceCart' | t }}</p>
        <div class="actions">
          <button type="button" class="button" (click)="keep()" data-testid="restore-keep">{{ 'restore.keep' | t }}</button>
          <button type="button" class="button button--primary" (click)="replace(items)" data-testid="restore-replace">
            {{ 'restore.replace' | t }}
          </button>
        </div>
      } @else if (error()) {
        <p class="notice notice--error" role="alert">{{ error() }}</p>
        <a class="button" routerLink="/cart">{{ 'checkout.backToCart' | t }}</a>
      } @else {
        <p class="muted" aria-busy="true">{{ 'cart.updating' | t }}</p>
      }
    </div>
  `,
})
export class RestorePage {
  readonly config = inject(StoreConfig);
  private readonly cart = inject(CartStore);
  private readonly api = inject(StorefrontApi);
  private readonly router = inject(Router);
  private readonly i18n = inject(I18n);

  /** The link's items, while the buyer decides whether they replace a cart that holds something else. */
  readonly pending = signal<CartItem[] | null>(null);
  readonly error = signal<string | null>(null);

  constructor() {
    inject(SeoService).set({ title: `${this.i18n.t('cart.title')} | ${this.config.store()?.name ?? ''}`, noindex: true });
    const token = inject(ActivatedRoute).snapshot.queryParamMap.get('t')?.trim();
    if (!token) {
      this.done('expired');
      return;
    }
    this.api.cartRestore(token).subscribe({
      next: ({ items }) => {
        const valid = (items ?? []).filter(i => Number.isInteger(i.productId) && Number.isInteger(i.quantity) && i.quantity > 0);
        if (!valid.length) this.done('expired');
        else if (this.cart.items().length && !this.cart.holds(valid)) this.pending.set(valid);
        else this.replace(valid);
      },
      error: (e: unknown) => {
        if (e instanceof ApiError && (e.status === 404 || e.status === 400)) this.done('expired');
        else this.error.set(this.i18n.error(e));
      },
    });
  }

  replace(items: CartItem[]): void {
    if (!this.cart.holds(items)) this.cart.replace(items);
    this.done('done');
  }

  /** The buyer keeps the cart they had: nothing changes. */
  keep(): void {
    this.router.navigateByUrl('/cart', { replaceUrl: true });
  }

  private done(notice: 'done' | 'expired'): void {
    this.cart.restoreNotice.set(notice);
    // The link's token stays out of the history.
    this.router.navigateByUrl('/cart', { replaceUrl: true });
  }
}
