import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ProductSummary } from '../core/api/types';
import { artworkKind, priceLabel } from '../core/gallery';
import { TPipe } from '../core/i18n/i18n.service';
import { imageSize } from '../core/image-size';
import { StoreConfig } from '../core/store/store-config';
import { AvailabilityBadgeComponent } from './availability-badge.component';
import { BorderedCardComponent } from './bordered-card.component';
import { NoPhotoComponent } from './no-photo.component';
import { PriceComponent } from './price.component';
import { QuickAddComponent } from './quick-add.component';

/**
 * A product in a grid: photo, name, price, availability; the whole card links to its page. Gallery theme: a tile of
 * --tile-ratio (the photo never cropped), the name in the display serif (D5), then priceLabel's line. The photo's width and
 * height come from the API, so the browser reserves its space. Elsewhere the card switch's bordered card
 * (BorderedCardComponent) or the default card; prices in sats too only with showSatsInGrid. With the cardAction switch's
 * quick-add (M4), bordered and default cards get an "Add" button (QuickAddComponent); gallery tiles never. A group of
 * variants is one tile in every theme: "from €12.00" when they differ in price, and no Add (its buyer picks one first).
 */
@Component({
  selector: 'app-product-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe, PriceComponent, AvailabilityBadgeComponent, BorderedCardComponent, QuickAddComponent, NoPhotoComponent],
  template: `
    @let p = product();
    @if (config.gallery()) {
      <a class="tile" [class.tile--feature]="feature()" [routerLink]="link()" data-testid="tile">
        <div [class.gmat]="mat()">
          <div class="tile__photo" [class.gmat__pic]="mat()">
            @if (p.image) {
              <img
                [src]="feature() ? p.image.large : p.image.normal"
                [alt]="p.name"
                [width]="size().width"
                [height]="size().height"
                [attr.loading]="eager() ? 'eager' : 'lazy'"
                [attr.fetchpriority]="eager() ? 'high' : null"
                decoding="async"
              />
            }
          </div>
        </div>
        <span class="tile__name">{{ p.name }}</span>
        @let l = label();
        @switch (l.kind) {
          @case ('price') {
            <span class="tile__price"
              ><span data-testid="price">{{ p.priceFrom ? ('product.from' | t) + ' ' : '' }}{{ config.price(l.amount, sats()) }}</span>
              @if (sizeCm(); as cm) {
                <span data-testid="tile-size"> · {{ 'gallery.size' | t: { size: cm } }}</span>
              }
              @if (madeToOrder()) {
                <span data-testid="made-to-order"> · {{ 'gallery.status.madeToOrder' | t }}</span>
              }
            </span>
          }
          @case ('onRequest') {
            <span class="tile__label"
              ><span data-testid="on-request">{{ 'gallery.priceOnRequest' | t }}</span>
              @if (madeToOrder()) {
                <span data-testid="made-to-order"> · {{ 'gallery.status.madeToOrder' | t }}</span>
              }
            </span>
          }
          @case ('sold') {
            <span class="tile__label tile__label--sold" data-testid="sold">{{ 'gallery.sold' | t }}</span>
          }
          @case ('outOfStock') {
            <span class="tile__label" data-testid="out-of-stock">{{ 'gallery.outOfStock' | t }}</span>
          }
        }
      </a>
    } @else if (config.layout().card === 'bordered') {
      <app-bordered-card [product]="p" [eager]="eager()" />
    } @else {
      <a class="card" [routerLink]="link()">
        <div class="card__photo">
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
        </div>
        <span class="card__name">{{ p.name }}</span>
        <app-price [amount]="p.price" [sats]="sats()" [from]="p.priceFrom" />
        @if (p.availability.status === 'out_of_stock' || p.availability.status === 'low_stock') {
          <app-availability [availability]="availability()" />
        }
      </a>
      @if (quickAdd()) {
        <app-quick-add class="card__add" [product]="p" />
      }
    }
  `,
  styles: `
    .card__add {
      display: block;
      margin-top: 8px;
    }
  `,
})
export class ProductCardComponent {
  readonly config = inject(StoreConfig);
  /** The card switch: the tile's photo in a mounted mat (mat) or bare (plain). */
  readonly mat = computed(() => this.config.layout().card === 'mat');
  readonly product = input.required<ProductSummary>();
  /** The first cards on a page load at once (they are the largest paint). */
  readonly eager = input(false);
  /** Gallery: the large first tile of the home wall (G5): the large photo, and the size after the price. */
  readonly feature = input(false);
  /** Gallery: the size_cm field ("30×40"), when the caller has it (a grid's product has no custom fields). */
  readonly sizeCm = input<string | null>(null);
  /** Without a size from the API: 4:5 in the gallery theme, square otherwise (as before). */
  readonly size = computed(() => imageSize(this.product().image, 400, this.config.gallery() ? 500 : 400));
  /** Gallery: what the piece is, as on its own page: the summary's `kind`, else guessed from its collection (artworkKind). */
  private readonly kind = computed(() => {
    const p = this.product();
    const category = this.config.categories().find(c => c.id === p.categoryId);
    return artworkKind(p, category);
  });
  /** Gallery: the price in the store's currency (no sats), "Price on request", "Sold" or "Out of stock". */
  readonly label = computed(() => priceLabel(this.product(), this.kind()));
  /** Gallery: "Made to order" beside the price while there is no stock, where another piece says "Sold" or "Out of stock". */
  readonly madeToOrder = computed(() => this.kind() === 'madeToOrder' && this.product().availability.status === 'out_of_stock');
  /** A group's number in stock is one variant's, so its badge has none. */
  readonly availability = computed(() => {
    const { availability, hasVariants } = this.product();
    return hasVariants ? { ...availability, quantity: null } : availability;
  });
  readonly link = computed(() => ['/p', this.product().slug ?? String(this.product().id)]);
  /** The showSatsInGrid switch, in every card style: the price in sats too (as the store's Bitcoin settings show it). */
  readonly sats = computed(() => (this.config.layout().showSatsInGrid ? this.product().priceSats : null));
  /** The cardAction switch's quick-add (M4) under the default card: a product that can be added from the grid, while the store sells. */
  readonly quickAdd = computed(
    () =>
      this.config.layout().cardAction === 'quick-add' &&
      this.product().canQuickAdd &&
      !this.product().hasVariants &&
      this.config.canOrder(),
  );
}
