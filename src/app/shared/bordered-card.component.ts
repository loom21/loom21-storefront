import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ProductSummary } from '../core/api/types';
import { I18n } from '../core/i18n/i18n.service';
import { imageSize } from '../core/image-size';
import { StoreConfig } from '../core/store/store-config';
import { NoPhotoComponent } from './no-photo.component';
import { PriceComponent } from './price.component';
import { QuickAddComponent } from './quick-add.component';

type StockLevel = 'in' | 'low' | 'out';

/**
 * The card switch's bordered card outside the gallery family (loom21 docs/MARKET_PLAN.md, M3): a card in a 1px --border
 * line with --radius corners, the photo whole (contain) on --card-bg, the name on 2 lines at most, the price (sats too
 * with showSatsInGrid) and a stock badge. The badge follows the store's stock display: In stock / Low stock / Sold out,
 * "3 left" for low stock in exact mode, and in hidden mode only In stock or Sold out. Services have none. Each colour
 * falls back to a base token, so the card works under any theme's stylesheet.
 */
@Component({
  selector: 'app-bordered-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PriceComponent, QuickAddComponent, NoPhotoComponent],
  template: `
    @let p = product();
    <a class="bcard" [class.bcard--action]="quickAdd()" [routerLink]="link()" data-testid="bordered-card">
      <span class="bcard__photo">
        @if (p.image) {
          <img
            [src]="p.image.normal"
            [alt]="p.name"
            [width]="size().width"
            [height]="size().height"
            [attr.loading]="eager() ? 'eager' : 'lazy'"
            [attr.fetchpriority]="eager() ? 'high' : null"
            decoding="async"
          />
        } @else {
          <app-no-photo />
        }
      </span>
      <span class="bcard__body">
        <span class="bcard__name">{{ p.name }}</span>
        <app-price [amount]="p.price" [sats]="sats()" [from]="p.priceFrom" data-testid="card-price" />
        @if (stock(); as s) {
          <span class="bcard__stock bcard__stock--{{ s.level }}" data-testid="stock-badge">{{ s.text }}</span>
        }
      </span>
    </a>
    @if (quickAdd()) {
      <!-- Outside the card's link (a button can't be in a link), placed over the card's foot. -->
      <app-quick-add class="bcard__add" [product]="p" />
    }
  `,
  styles: `
    :host {
      position: relative;
      display: block;
      /* As tall as its row, so a card without Add (sold out) ends where its neighbours do. */
      height: 100%;
      min-width: 0;
    }
    .bcard--action {
      padding-bottom: 52px;
    }
    .bcard__add {
      position: absolute;
      left: 12px;
      right: 12px;
      bottom: 12px;
    }
    .bcard {
      display: flex;
      flex-direction: column;
      height: 100%;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg);
      color: var(--fg);
      text-decoration: none;
      overflow: hidden;
      transition: border-color 0.15s;
    }
    .bcard:hover {
      border-color: var(--accent-ink, var(--accent));
    }
    .bcard:focus-visible {
      outline: 2px solid var(--focus-ring, var(--accent));
      outline-offset: 2px;
    }
    .bcard__photo {
      display: block;
      /* The theme's tileRatio setting (market), square elsewhere. */
      aspect-ratio: var(--tile-ratio, 1);
      padding: 8px;
      background: var(--card-bg, var(--bg));
    }
    .bcard__photo img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .bcard__body {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 4px;
      padding: 10px 12px 12px;
    }
    .bcard__name {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      line-clamp: 2;
      overflow: hidden;
      line-height: 1.35;
      font-weight: 500;
    }
    .bcard:hover .bcard__name {
      text-decoration: underline;
    }
    .bcard__stock {
      margin-top: auto;
      padding: 1px 8px;
      border: 1px solid currentColor;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 600;
    }
    .bcard__stock--in {
      color: var(--ok);
    }
    .bcard__stock--low {
      color: var(--warn);
    }
    .bcard__stock--out {
      color: var(--muted);
    }
  `,
})
export class BorderedCardComponent {
  readonly product = input.required<ProductSummary>();
  readonly eager = input(false);
  private readonly config = inject(StoreConfig);
  private readonly i18n = inject(I18n);

  readonly link = computed(() => ['/p', this.product().slug ?? String(this.product().id)]);
  /** Without a size from the API, square. */
  readonly size = computed(() => imageSize(this.product().image, 400, 400));
  readonly sats = computed(() => (this.config.layout().showSatsInGrid ? this.product().priceSats : null));
  /** The cardAction switch's quick-add (M4): only on a product that can be added from the grid, while the store sells. */
  readonly quickAdd = computed(
    () =>
      this.config.layout().cardAction === 'quick-add' &&
      this.product().canQuickAdd &&
      !this.product().hasVariants &&
      this.config.canOrder(),
  );
  readonly stock = computed<{ level: StockLevel; text: string } | null>(() => {
    const p = this.product();
    if (p.isService) return null;
    const a = p.availability;
    if (a.status === 'out_of_stock') return { level: 'out', text: this.i18n.t('card.soldOut') };
    if (a.status === 'low_stock') {
      // A group's number in stock is one variant's: no "3 left" for it.
      const exact = !p.hasVariants && this.config.store()?.stockDisplay === 'exact' && a.quantity != null;
      return { level: 'low', text: exact ? this.i18n.t('stock.left', { n: a.quantity }) : this.i18n.t('card.lowStock') };
    }
    return { level: 'in', text: this.i18n.t('card.inStock') };
  });
}
