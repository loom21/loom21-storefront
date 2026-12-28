import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TPipe } from '../../core/i18n/i18n.service';

/** What "Add to cart" just did: how many of what went in, or that the cart takes no more products (MAX_CART_LINES). */
export type Added = { kind: 'added'; quantity: number; name: string } | { kind: 'full' };

/**
 * The confirmation under "Add to cart", in every theme: what was added, the cart, and back to the shop. Not a dialog, so
 * adding several products is never interrupted. The page makes a new `Added` for each add, and the box is drawn anew for
 * it, so that adding the same again is seen (it fades in) and announced too.
 */
@Component({
  selector: 'app-added-box',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe],
  template: `
    @for (a of [added()]; track a) {
      <div class="abox" role="status" data-testid="added-box">
        @if (a.kind === 'added') {
          <p class="abox__title">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path fill="currentColor" d="m9.5 18.6-6-6L5 11.1l4.5 4.5L19 6.1l1.5 1.5-11 11Z" />
            </svg>
            {{ 'product.added' | t }}
          </p>
          <p class="abox__what" data-testid="added-what">{{ a.quantity }} × {{ a.name }}</p>
          @if (max()) {
            <p class="abox__what" data-testid="max-in-cart">{{ 'product.maxInCart' | t }}</p>
          }
        } @else {
          <p>{{ 'cart.full' | t }}</p>
        }
        <div class="abox__actions">
          <a [class]="gallery() ? 'btn ghost' : 'button'" routerLink="/cart" data-testid="added-cart">{{ 'product.viewCart' | t }}</a>
          @if (a.kind === 'added') {
            <a [routerLink]="shop()" data-testid="added-continue">{{ 'cart.continue' | t }}</a>
          }
        </div>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .abox {
      padding: 14px 16px;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--surface);
      animation: abox-in 0.25s ease-out;
    }
    p {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .abox__title {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 600;
    }
    .abox__title svg {
      flex: none;
      color: var(--ok);
    }
    .abox__what {
      margin-top: 4px;
      color: var(--muted);
    }
    .abox__actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px 18px;
      margin-top: 12px;
    }
    @keyframes abox-in {
      from {
        opacity: 0;
        transform: translateY(6px);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .abox {
        animation: none;
      }
    }
  `,
})
export class AddedBoxComponent {
  readonly added = input.required<Added>();
  /** The cart now has the most that can be ordered of it. */
  readonly max = input(false);
  /** The product's collection, where "Continue shopping" leads; the whole shop without one. */
  readonly category = input<string | null>(null);
  readonly gallery = input(false);

  readonly shop = computed(() => (this.category() ? ['/c', this.category()] : ['/search']));
}
