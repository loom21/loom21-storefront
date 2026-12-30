import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  TransferState,
  computed,
  effect,
  inject,
  linkedSignal,
  makeStateKey,
  signal,
  viewChild,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable, catchError, forkJoin, map, of, startWith, switchMap, tap } from 'rxjs';
import { ApiError, loadFailure } from '../../core/api/api-error';
import { ProductQuery, StorefrontApi } from '../../core/api/storefront-api';
import type { Product, ProductImage, ProductSummary } from '../../core/api/types';
import { CartStore } from '../../core/cart/cart.store';
import { CheckoutStore } from '../../core/checkout/checkout.store';
import { clampQuantity, formatSats, withVat } from '../../core/format';
import {
  ARTWORK_FIELDS,
  artworkFields,
  artworkKind,
  galleryStatus,
  isPressedFlowerCategory,
  paymentKey,
  returnable,
} from '../../core/gallery';
import { responseStatus } from '../../core/http-status';
import { I18n, TPipe, TextKey } from '../../core/i18n/i18n.service';
import { ImageSize, imageSize } from '../../core/image-size';
import { SeoService, plainText } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';
import {
  PagePhoto,
  VariantSelection,
  groupPhotos,
  initialSelection,
  isGroup,
  optionStates,
  pick,
  pricedFrom,
  selectedVariant,
  selectionOf,
  shownProduct,
} from '../../core/variants';
import { AvailabilityBadgeComponent } from '../../shared/availability-badge.component';
import { NoPhotoComponent } from '../../shared/no-photo.component';
import { LoadFailedComponent } from '../../shared/load-failed.component';
import { BitcoinHelpComponent } from '../../shared/bitcoin-help.component';
import { MarkdownPipe } from '../../shared/markdown.pipe';
import { pageExcerpt } from '../../shared/page-excerpt';
import { PriceComponent } from '../../shared/price.component';
import { ProductCardComponent } from '../../shared/product-card.component';
import { SectionHeadingComponent } from '../../shared/section-heading.component';
import { ToastService } from '../../shared/toast';
import { NotFoundPage } from '../not-found/not-found.page';
import { Added, AddedBoxComponent } from './added-box.component';
import { VariantPickerComponent } from './variant-picker.component';

type State = { kind: 'loading' } | { kind: 'missing' } | { kind: 'failed' } | { kind: 'ready'; product: Product };

interface Related {
  prints: ProductSummary[];
  original: ProductSummary | null;
  more: ProductSummary[];
  /** The shipping page's first paragraph (Markdown), for the Delivery section (G12); null without one. */
  shipping: string | null;
}
const NO_RELATED: Related = { prints: [], original: null, more: [], shipping: null };

/**
 * The store has no public original_code field: the API answers 422 to a list by it. The server's render says so to the
 * browser (a failed call isn't in the HTTP transfer cache), and no page asks again until the store is loaded anew.
 */
const NO_PRINTS_FIELD = makeStateKey<boolean>('l21-no-prints-field');

/** How long the button says "Added" after an add. */
const JUST_ADDED_MS = 2000;

/**
 * /p/:slug: the product page, rendered on the server with its JSON-LD. An unpublished or unknown product is a 404.
 * Availability here is as of the render (up to the page cache's 30 seconds); the cart's quote is always fresh.
 * Gallery theme (design pass, decision 10; artboard "A · Хартия: творба"): the photos in a scroll-snap track (swipe, or
 * the arrows and thumbnails scroll it) with a zoom into a full-screen <dialog>; beside them the category eyebrow, title,
 * price or "Price on request", the sats line, a status pill, the specs from public fields (never the product code), the
 * description, "Add to cart" or else "Ask about this piece" as the main action, and what the buyer can count on. With
 * options to pick, the description comes after those, so the pickers and the button are beside the photo.
 * Three lists load after the product (still on the server): its prints (original_code), the original of a print
 * (code), and three more from its collection; with them the shipping page, whose first paragraph opens the Delivery
 * section. Signature styling (loom21 docs/SIGNATURE_PLAN.md): fold-out Delivery, Frame and size, and Care sections under the
 * actions (G12), a buy bar on phones once the main button has scrolled away (G13), and "How?" after the sats line,
 * which explains paying with Bitcoin (G14).
 * A product with variants (loom21 docs/loom21-variants-plan.md §7) is one page with option pickers: the picked variant's
 * price, sats, stock, code and photos replace the group's, its id goes in the cart and in the address as ?v=. Until one is
 * picked the price is "from" the cheapest one's, and the main button says what to choose and leads there.
 */
@Component({
  selector: 'app-product-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    TPipe,
    PriceComponent,
    AvailabilityBadgeComponent,
    MarkdownPipe,
    ProductCardComponent,
    NotFoundPage,
    LoadFailedComponent,
    SectionHeadingComponent,
    BitcoinHelpComponent,
    VariantPickerComponent,
    AddedBoxComponent,
    NoPhotoComponent,
  ],
  template: `
    @let s = state();
    @switch (s.kind) {
      @case ('ready') {
        @let p = product() ?? s.product;
        @if (gallery()) {
          @let images = photos();
          @let current = photo() < images.length ? photo() : 0;
          @let pill = gstatus();
          <article class="container gproduct" data-testid="gallery-product">
            <nav class="crumbs gcrumbs" [attr.aria-label]="'nav.breadcrumb' | t">
              <a routerLink="/search">{{ 'nav.shop' | t }}</a>
              @if (p.category && p.categorySlug) {
                / <a [routerLink]="['/c', p.categorySlug]">{{ p.category }}</a>
              }
              / <span aria-current="page">{{ p.name }}</span>
            </nav>
            <div class="gproduct__layout">
              <div class="gphoto" #photoColumn>
                <!-- G4: the photo mounted in a mat; the box inside keeps --tile-ratio and never crops (contain). -->
                <div class="gmat gphoto__mat">
                  <div class="gphoto__stage">
                    @if (images.length) {
                      <div class="gphoto__track" #track (scroll)="onScroll(track)">
                        @for (img of images; track img.large; let i = $index) {
                          @let size = mainSize(img);
                          <div class="gphoto__slide">
                            <img
                              class="gphoto__img"
                              [src]="img.large"
                              [alt]="
                                img.option
                                  ? p.name + ' — ' + img.option
                                  : i
                                    ? p.name + ' · ' + ('product.photo' | t: { n: i + 1, total: images.length })
                                    : p.name
                              "
                              [width]="size.width"
                              [height]="size.height"
                              [attr.fetchpriority]="i ? null : 'high'"
                              [attr.loading]="i ? 'lazy' : null"
                            />
                          </div>
                        }
                      </div>
                      @if (images.length > 1) {
                        <button
                          type="button"
                          class="gphoto__arrow gphoto__arrow--prev"
                          (click)="show(current - 1)"
                          [disabled]="current === 0"
                          [attr.aria-label]="'product.photoPrev' | t"
                          data-testid="photo-prev"
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
                        </button>
                        <button
                          type="button"
                          class="gphoto__arrow gphoto__arrow--next"
                          (click)="show(current + 1)"
                          [disabled]="current === images.length - 1"
                          [attr.aria-label]="'product.photoNext' | t"
                          data-testid="photo-next"
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
                        </button>
                      }
                      <button
                        type="button"
                        class="gphoto__zoom"
                        (click)="openZoom()"
                        [attr.aria-label]="'product.zoom' | t"
                        data-testid="zoom"
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <circle cx="11" cy="11" r="6.5" />
                          <path d="M16 16l4.5 4.5M8.5 11h5M11 8.5v5" />
                        </svg>
                      </button>
                    }
                  </div>
                </div>
                @if (images.length > 1) {
                  <div class="gphoto__thumbs" [class.gphoto__thumbs--options]="images[images.length - 1].option">
                    @for (img of images; track img.large; let i = $index) {
                      @let thumb = thumbSize(img);
                      <button
                        type="button"
                        class="gphoto__thumb"
                        [class.is-active]="i === current"
                        [attr.aria-current]="i === current ? 'true' : null"
                        (click)="show(i)"
                        [attr.aria-label]="img.option ?? ('product.photo' | t: { n: i + 1, total: images.length })"
                      >
                        <img [src]="img.thumb" alt="" [width]="thumb.width" [height]="thumb.height" loading="lazy" />
                      </button>
                    }
                  </div>
                }
                @if (images.length) {
                  <dialog #zoom class="gzoom" (click)="closeZoom()" (close)="zoomed.set(false)" data-testid="zoom-dialog">
                    @if (zoomed()) {
                      <img class="gzoom__img" [src]="images[current].large" [alt]="p.name" />
                    }
                    <button type="button" class="gzoom__close" [attr.aria-label]="'product.zoomClose' | t">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                    </button>
                  </dialog>
                }
              </div>

              <div class="gbuy">
                @if (eyebrow(); as line) {
                  <p class="eyebrow gbuy__eyebrow">{{ line }}</p>
                }
                <h1 class="gbuy__title">{{ p.name }}</h1>
                @if (priceText(); as price) {
                  <p class="gbuy__price" data-testid="product-price">
                    {{ price }}
                    @if (vatNote()) {
                      <span class="gbuy__vat">{{ vatNote() }}</span>
                    }
                  </p>
                } @else if (pill !== 'sold' && pill !== 'outOfStock') {
                  <!-- Price 0 (made to order too, at any stock). -->

                  <p class="gbuy__price gbuy__price--label" data-testid="on-request">{{ 'gallery.priceOnRequest' | t }}</p>
                }
                @if (satsLine(); as sats) {
                  <!-- A div, not a p: the dialog of "How?" (G14) would close a p when the HTML is parsed. -->
                  <div class="gbuy__sats">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 5 14h6l-1 8 8-12h-6z" /></svg>
                    <span data-testid="sats">{{ 'product.satsLine' | t: { sats } }}</span>
                    <app-bitcoin-help label="btc.how" testId="btc-how" />
                  </div>
                }
                <p class="gpill" [class.gpill--out]="pill === 'sold' || pill === 'outOfStock'" data-testid="status">
                  <i aria-hidden="true"></i>{{ 'gallery.status.' + pill | t }}
                </p>
                @if (related().original; as original) {
                  <p class="gbuy__printof" data-testid="print-of">
                    <a [routerLink]="['/p', original.slug ?? original.id]">{{ 'gallery.printOf' | t: { name: original.name } }}</a>
                  </p>
                }
                @if (specs().length) {
                  <dl class="gspecs" data-testid="specs">
                    @for (s of specs(); track s.label) {
                      <dt>{{ s.label }}</dt>
                      <dd>{{ s.value }}</dd>
                    }
                  </dl>
                }
                @if (p.publicDescription && !options().length) {
                  <div class="prose gbuy__text" [innerHTML]="p.publicDescription | markdown" data-testid="description"></div>
                }

                @if (options().length) {
                  <app-variant-picker
                    class="gbuy__variants"
                    [options]="options()"
                    [clearable]="clearable()"
                    (picked)="choose($event.option, $event.value)"
                    (cleared)="clearChoice()"
                    data-testid="variant-picker"
                  />
                  @if (pickedPhoto(); as image) {
                    <!-- Phones only (CSS): the photos above have scrolled away, so the pick's own shows here; opens it large. -->
                    <button type="button" class="gpicked" (click)="openZoom()" data-testid="picked-photo">
                      <img [src]="image.thumb" alt="" width="72" height="72" />
                      <span>{{ pickedName() }}</span>
                      <span class="visually-hidden">: {{ 'product.zoom' | t }}</span>
                    </button>
                  }
                }

                @if (buyable()) {
                  @if (!config.canOrder()) {
                    <p class="notice" data-testid="checkout-unavailable">{{ 'store.checkoutUnavailable' | t }}</p>
                  }
                  <div class="gactions">
                    @if (most() > 1) {
                      <div class="stepper" role="group" [attr.aria-label]="'product.quantity' | t">
                        <button
                          type="button"
                          (click)="setQuantity(quantity() - 1)"
                          [disabled]="quantity() <= 1"
                          [attr.aria-label]="'product.less' | t"
                        >
                          −
                        </button>
                        <input
                          type="number"
                          inputmode="numeric"
                          min="1"
                          [max]="max()"
                          [value]="quantity()"
                          (change)="typed($any($event.target))"
                          [attr.aria-label]="'product.quantity' | t"
                        />
                        <button
                          type="button"
                          (click)="setQuantity(quantity() + 1)"
                          [disabled]="quantity() >= max()"
                          [attr.aria-label]="'product.more' | t"
                        >
                          +
                        </button>
                      </div>
                    }
                    <button
                      #addButton
                      type="button"
                      class="btn"
                      (click)="buy(p, $event)"
                      [disabled]="!canPress()"
                      data-testid="add-to-cart"
                    >
                      {{ buyText() }}
                    </button>
                    @if (askLink(); as product) {
                      <a routerLink="/pages/contact" [queryParams]="{ product }" data-testid="ask-link">{{ 'product.askAbout' | t }}</a>
                    }
                  </div>
                  @if (added(); as a) {
                    <app-added-box [added]="a" [max]="allInCart()" [category]="p.categorySlug" [gallery]="gallery()" />
                  } @else if (allInCart()) {
                    <p class="added added--max" role="status" data-testid="max-in-cart">
                      {{ 'product.maxInCart' | t }}
                      <a routerLink="/cart">{{ 'product.viewCart' | t }}</a>
                    </p>
                  }
                } @else if (commissionLink(); as product) {
                  <!-- A sold original (or made to order, without a contact form): commission something similar (or still ask about it). -->
                  <div class="gactions">
                    <a class="btn" routerLink="/pages/commissions" [queryParams]="{ product }" data-testid="commission-link">{{
                      'product.commissionSimilar' | t
                    }}</a>
                    @if (askLink(); as product) {
                      <a routerLink="/pages/contact" [queryParams]="{ product }" data-testid="ask-link">{{ 'product.askAbout' | t }}</a>
                    }
                  </div>
                } @else if (askLink(); as product) {
                  <!-- An edition out of stock: ask when it's back; anything else unbuyable: ask about it. -->
                  <div class="gactions">
                    <a class="btn" routerLink="/pages/contact" [queryParams]="{ product }" data-testid="ask-link">{{
                      (pill === 'outOfStock' ? 'product.askRestock' : 'product.askAbout') | t
                    }}</a>
                  </div>
                } @else if (pill === 'madeToOrder') {
                  <p class="notice" data-testid="not-for-sale">{{ 'product.notForSale' | t }}</p>
                }

                @if (assurances(); as a) {
                  <ul class="gassure" data-testid="assurances">
                    @if (a.payment) {
                      <li>
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <rect x="3" y="6" width="18" height="12" rx="1.5" />
                          <path d="M3 10h18" />
                        </svg>
                        {{ a.payment | t }}
                      </li>
                    }
                  </ul>
                }

                <!-- With options, the text comes after them and the button: the pick changes the photo, so both stay in view. -->
                @if (p.publicDescription && options().length) {
                  <div class="prose gbuy__text" [innerHTML]="p.publicDescription | markdown" data-testid="description"></div>
                }

                <!-- G12: fold-out sections; native <details>, so they work without JavaScript. -->
                @let delivery = deliveryInfo();
                @let frame = frameInfo();
                @let careText = care();
                @if (delivery || frame || careText) {
                  <div class="gfold" data-testid="fold">
                    @if (delivery) {
                      <details open data-testid="fold-delivery">
                        <summary>{{ 'product.fold.delivery' | t }}</summary>
                        <div class="gfold__body">
                          @if (related().shipping; as paragraph) {
                            <div class="prose" [innerHTML]="paragraph | markdown" data-testid="shipping-summary"></div>
                          }
                          @if (delivery.page; as page) {
                            <p>
                              <a [routerLink]="['/pages', page.type]" data-testid="shipping-link">{{ 'product.shipping' | t }} →</a>
                            </p>
                          }
                          @if (delivery.returns) {
                            <p data-testid="returns">{{ 'product.returns' | t }}</p>
                          }
                        </div>
                      </details>
                    }
                    @if (frame) {
                      <details data-testid="fold-frame">
                        <summary>{{ 'product.fold.frame' | t }}</summary>
                        <dl class="gfold__body gfold__dl">
                          @if (frame.frame) {
                            <dt>{{ 'product.frame' | t }}</dt>
                            <dd>{{ frame.frame }}</dd>
                          }
                          @if (frame.size) {
                            <dt>{{ 'product.size' | t }}</dt>
                            <dd>{{ 'gallery.size' | t: { size: frame.size } }}</dd>
                          }
                        </dl>
                      </details>
                    }
                    @if (careText) {
                      <details data-testid="fold-care">
                        <summary>{{ 'product.fold.care' | t }}</summary>
                        <div class="gfold__body">
                          <p>{{ careText }}</p>
                        </div>
                      </details>
                    }
                  </div>
                }
              </div>
            </div>

            @if (related().prints.length) {
              <section class="gsection" data-testid="prints">
                <h2 class="gsection__title">{{ 'gallery.prints' | t }}</h2>
                <div class="ggrid">
                  @for (item of related().prints; track item.id) {
                    <app-product-card [product]="item" />
                  }
                </div>
              </section>
            }
            @if (related().more.length && p.category && p.categorySlug) {
              <section class="gsection" data-testid="more">
                <app-section-heading
                  [heading]="'gallery.moreFrom' | t: { category: p.category }"
                  [link]="['/c', p.categorySlug]"
                  [linkText]="'gallery.viewCollection' | t"
                  linkTestId="more-link"
                />
                <div class="ggrid">
                  @for (item of related().more; track item.id) {
                    <app-product-card [product]="item" />
                  }
                </div>
              </section>
            }
            @if (barPrice(); as price) {
              <!-- G13: phones only (CSS); shown once the main button has scrolled out of view above; the same cart action. -->
              <div class="gbar" [class.is-shown]="barShown()" [attr.inert]="barShown() ? null : ''" data-testid="buy-bar">
                <span class="gbar__what">
                  @if (pickedName(); as name) {
                    <span class="gbar__pick" data-testid="bar-pick">{{ name }}</span>
                  }
                  <span class="gbar__price">{{ price }}</span>
                </span>
                <button type="button" class="btn" (click)="buy(p, $event, true)" [disabled]="!canPress()">{{ buyText() }}</button>
              </div>
            }
          </article>
        } @else {
          <article class="container section product">
            <nav class="crumbs" [attr.aria-label]="'nav.breadcrumb' | t">
              <a routerLink="/">{{ 'nav.home' | t }}</a>
              @if (p.category && p.categorySlug) {
                / <a [routerLink]="['/c', p.categorySlug]">{{ p.category }}</a>
              }
            </nav>
            <div class="product__layout">
              <div class="gallery">
                @if (p.images.length) {
                  @let image = p.images[photo() < p.images.length ? photo() : 0];
                  @let main = mainSize(image);
                  <img
                    class="gallery__main"
                    [src]="image.large"
                    [alt]="p.name"
                    [width]="main.width"
                    [height]="main.height"
                    fetchpriority="high"
                  />
                  @if (p.images.length > 1) {
                    <div class="gallery__thumbs">
                      @for (img of p.images; track img.thumb; let i = $index) {
                        <button
                          type="button"
                          class="gallery__thumb"
                          [class.is-active]="i === photo()"
                          (click)="photo.set(i)"
                          [attr.aria-label]="'product.photo' | t: { n: i + 1, total: p.images.length }"
                        >
                          @let thumb = thumbSize(img);
                          <img [src]="img.thumb" alt="" [width]="thumb.width" [height]="thumb.height" loading="lazy" />
                        </button>
                      }
                    </div>
                  }
                } @else {
                  <div class="gallery__main gallery__empty"><app-no-photo /></div>
                }
              </div>

              <div class="buy">
                <h1>{{ p.name }}</h1>
                <app-price [amount]="p.price" [sats]="p.priceSats" [showVat]="true" [from]="from()" class="buy__price" />
                <app-availability [availability]="p.availability" />

                @if (options().length) {
                  <app-variant-picker
                    class="buy__variants"
                    [options]="options()"
                    [clearable]="clearable()"
                    (picked)="choose($event.option, $event.value)"
                    (cleared)="clearChoice()"
                    data-testid="variant-picker"
                  />
                }

                @if (p.priceTiers.length) {
                  <div class="tiers">
                    <strong>{{ 'product.tiers' | t }}</strong>
                    <ul>
                      @for (tier of p.priceTiers; track tier.minQuantity) {
                        <li>{{ 'product.tier' | t: { n: tier.minQuantity, price: config.price(tier.unitPrice, null) } }}</li>
                      }
                    </ul>
                  </div>
                }

                @if (!config.canOrder()) {
                  <p class="notice" data-testid="checkout-unavailable">{{ 'store.checkoutUnavailable' | t }}</p>
                } @else if (notForSale()) {
                  <p class="notice" data-testid="not-for-sale">{{ 'product.notForSale' | t }}</p>
                }
                <div class="buy__row">
                  <div class="stepper" role="group" [attr.aria-label]="'product.quantity' | t">
                    <button
                      type="button"
                      (click)="setQuantity(quantity() - 1)"
                      [disabled]="quantity() <= 1"
                      [attr.aria-label]="'product.less' | t"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      inputmode="numeric"
                      min="1"
                      [max]="max()"
                      [value]="quantity()"
                      (change)="typed($any($event.target))"
                      [attr.aria-label]="'product.quantity' | t"
                    />
                    <button
                      type="button"
                      (click)="setQuantity(quantity() + 1)"
                      [disabled]="quantity() >= max()"
                      [attr.aria-label]="'product.more' | t"
                    >
                      +
                    </button>
                  </div>
                  <button
                    #addButton
                    type="button"
                    class="button button--primary"
                    (click)="buy(p, $event)"
                    [disabled]="!canPress()"
                    data-testid="add-to-cart"
                  >
                    {{ buyText() }}
                  </button>
                </div>
                @if (added(); as a) {
                  <app-added-box [added]="a" [max]="allInCart()" [category]="p.categorySlug" [gallery]="gallery()" />
                } @else if (allInCart()) {
                  <p class="added added--max" role="status" data-testid="max-in-cart">
                    {{ 'product.maxInCart' | t }}
                    <a routerLink="/cart">{{ 'product.viewCart' | t }}</a>
                  </p>
                }
                @if (messageLink(); as link) {
                  <p class="ask">
                    <a [routerLink]="link.path" [queryParams]="{ product: link.product }" [attr.data-testid]="link.testid">{{
                      link.text | t
                    }}</a>
                  </p>
                }

                @if (soldOutLink(); as link) {
                  <p class="ask">
                    <a [routerLink]="link.path" data-testid="sold-out-link">{{ link.text }} →</a>
                  </p>
                }

                @if (p.publicDescription) {
                  <div class="prose" [innerHTML]="p.publicDescription | markdown" data-testid="description"></div>
                }

                @if (p.customFields.length || p.brand || p.model || p.code) {
                  <h2 class="section__title">{{ 'product.details' | t }}</h2>
                  <dl class="details">
                    @if (p.brand) {
                      <dt>{{ 'product.brand' | t }}</dt>
                      <dd>{{ p.brand }}</dd>
                    }
                    @if (p.model) {
                      <dt>{{ 'product.model' | t }}</dt>
                      <dd>{{ p.model }}</dd>
                    }
                    @for (f of p.customFields; track f.name) {
                      <dt>{{ f.label }}</dt>
                      <dd>{{ fieldValue(f.value) }}</dd>
                    }
                    @if (p.code) {
                      <dt>{{ 'product.code' | t }}</dt>
                      <dd>{{ p.code }}</dd>
                    }
                  </dl>
                }
              </div>
            </div>
            @if (barPrice(); as price) {
              <!-- The stickyBuyBar switch (market): phones only (the theme's CSS), as the gallery's G13 bar. -->
              <div class="buybar" [class.is-shown]="barShown()" [attr.inert]="barShown() ? null : ''" data-testid="buy-bar">
                <span class="buybar__what">
                  @if (pickedName(); as name) {
                    <span class="buybar__pick" data-testid="bar-pick">{{ name }}</span>
                  }
                  <span class="buybar__price">{{ price }}</span>
                </span>
                <button type="button" class="button button--primary" (click)="buy(p, $event, true)" [disabled]="!canPress()">
                  {{ buyText() }}
                </button>
              </div>
            }
          </article>
        }
      }
      @case ('missing') {
        <app-not-found-page />
      }
      @case ('failed') {
        <app-load-failed />
      }
      @default {
        <div class="container section" aria-busy="true"></div>
      }
    }
  `,
})
export class ProductPage {
  readonly config = inject(StoreConfig);
  private readonly api = inject(StorefrontApi);
  private readonly transfer = inject(TransferState);
  private readonly cart = inject(CartStore);
  private readonly checkout = inject(CheckoutStore);
  private readonly seo = inject(SeoService);
  private readonly i18n = inject(I18n);
  private readonly status = responseStatus();
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly photo = signal(0);
  readonly quantity = signal(1);
  /** What the main button just did, for the box under it. */
  readonly added = signal<Added | null>(null);
  /** The button just pressed: both say "Added" for a moment. */
  private readonly justAdded = signal<HTMLElement | null>(null);
  private justAddedTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly toasts = inject(ToastService);

  readonly state = toSignal(
    this.route.paramMap.pipe(
      map(params => params.get('slug') ?? ''),
      switchMap(slug =>
        this.api.product(slug).pipe(
          map((product): State => ({ kind: 'ready', product })),
          catchError(e => of<State>(loadFailure(e))),
          tap(state => this.describe(state)),
          startWith<State>({ kind: 'loading' }),
        ),
      ),
      tap(() => {
        this.photo.set(0);
        this.quantity.set(1);
        this.forgetAdded();
      }),
    ),
    { initialValue: { kind: 'loading' } as State },
  );

  /** The product as the API gave it: with variants, the group. */
  private readonly base = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.product : null;
  });

  /** ?v=: the picked variant's id. */
  private readonly variantParam = toSignal(this.route.queryParamMap.pipe(map(params => Number(params.get('v')) || null)), {
    initialValue: null,
  });
  /**
   * The picked values. They follow the address when ?v= names another variant; without ?v= (some options still open) the
   * picks made here stay.
   */
  private readonly selection = linkedSignal<{ product: Product | null; v: number | null }, VariantSelection>({
    source: () => ({ product: this.base(), v: this.variantParam() }),
    computation: ({ product, v }, previous) => {
      if (!product) return [];
      if (previous?.source.product !== product) return initialSelection(product, v);
      return selectionOf(product, v) ?? previous.value;
    },
  });
  private readonly variant = computed(() => {
    const p = this.base();
    return p ? selectedVariant(p, this.selection()) : null;
  });
  /** The picked variant as text ("S / Black"), in the buy bar and beside its photo. */
  readonly pickedName = computed(() => this.variant()?.optionValues.join(' / ') ?? null);
  /** Gallery: the picked variant's own first photo, when it has one. */
  readonly pickedPhoto = computed(() => this.variant()?.images[0] ?? null);
  readonly options = computed(() => {
    const p = this.base();
    return p && isGroup(p) ? optionStates(p, this.selection()) : [];
  });
  readonly clearable = computed(
    () => this.selection().some(value => value !== null) && this.options().some(o => o.values.some(v => !v.available)),
  );

  /** What the page shows and sells: the product, or the picked variant in its group's place (shownProduct). */
  readonly product = computed(() => {
    const p = this.base();
    return p ? shownProduct(p, this.variant()) : null;
  });
  /** Gallery: the photos beside the text. A group shows one of each variant too, until one is picked and its own take over. */
  readonly photos = computed<PagePhoto[]>(() => {
    const p = this.base();
    if (!p) return [];
    return isGroup(p) && !this.variant() ? groupPhotos(p) : (this.product()?.images ?? []).map(image => ({ ...image, option: null }));
  });
  /** No variant picked yet, and they differ in price. */
  readonly from = computed(() => {
    const p = this.base();
    return !!p && !this.variant() && pricedFrom(p);
  });
  /** The first option still to pick, while the group can be bought; null once all are picked, and without variants. */
  private readonly missing = computed(() => {
    if (!this.config.canOrder() || this.base()?.availability.status === 'out_of_stock') return null;
    return this.options().find(o => !o.values.some(v => v.selected))?.name ?? null;
  });
  readonly buyText = computed(() => {
    const option = this.missing();
    if (option) return this.i18n.t('product.selectOption', { option: this.i18n.inPhrase(option) });
    // Not once the cart has them all: the button is off then, and the box says why.
    return this.i18n.t(this.justAdded() && this.canAdd() ? 'product.justAdded' : 'product.addToCart');
  });
  readonly canPress = computed(() => !!this.missing() || this.canAdd());
  private readonly picker = viewChild(VariantPickerComponent);

  choose(option: number, value: string | null): void {
    this.select(pick(this.selection(), option, value));
  }

  clearChoice(): void {
    this.select(this.selection().map(() => null));
  }

  /** Which photos the page shows, as text: a pick that changes them starts from the first again. */
  private shownPhotos(): string {
    const images = this.gallery() ? this.photos() : (this.product()?.images ?? []);
    return images.map(image => image.large).join('\n');
  }

  /** New picks: the page follows at once, and the address (no new history entry, no scrolling) for sharing and reloads. */
  private select(selection: VariantSelection): void {
    const photos = this.shownPhotos();
    this.selection.set(selection);
    this.forgetAdded();
    this.quantity.set(clampQuantity(this.quantity(), this.max()));
    if (this.shownPhotos() !== photos) {
      this.photo.set(0);
      this.track()?.nativeElement.scrollTo({ left: 0, behavior: 'instant' });
    }
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { v: this.variant()?.id ?? null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
      scroll: 'manual',
    });
  }

  readonly gallery = this.config.gallery;
  readonly artwork = computed(() => artworkFields(this.product()?.customFields ?? []));

  /** Gallery stores only; default stores make no extra calls. */
  readonly related = toSignal(
    toObservable(this.base).pipe(switchMap(p => (p && this.gallery() ? this.loadRelated(p).pipe(startWith(NO_RELATED)) : of(NO_RELATED)))),
    { initialValue: NO_RELATED },
  );

  private prints(code: string): Observable<ProductSummary[]> {
    return this.api.products({ field: `${ARTWORK_FIELDS.originalCode}:${code}`, pageSize: 12 }).pipe(
      map(page => page.items),
      catchError(e => {
        if (ApiError.from(e).status === 422) this.transfer.set(NO_PRINTS_FIELD, true);
        return of([] as ProductSummary[]);
      }),
    );
  }

  private loadRelated(p: Product): Observable<Related> {
    const others = (items: ProductSummary[]) => items.filter(i => i.id !== p.id);
    const list = (query: ProductQuery) =>
      this.api.products(query).pipe(
        map(page => others(page.items)),
        catchError(() => of([] as ProductSummary[])),
      );
    const originalCode = artworkFields(p.customFields).originalCode;
    // By the group, not the picked variant (which may be sold out): this loads once for all of them.
    const sold = p.availability.status === 'out_of_stock' && this.kind() !== 'madeToOrder';
    const shippingPage = p.isService || sold ? null : this.shippingPage();
    return forkJoin({
      shipping: shippingPage
        ? this.api.page(shippingPage.type).pipe(
            map(page => pageExcerpt(page.bodyMarkdown).paragraph),
            catchError(() => of(null)),
          )
        : of(null),
      prints: p.code && !this.transfer.get(NO_PRINTS_FIELD, false) ? this.prints(p.code).pipe(map(others)) : of([]),
      original: originalCode ? list({ code: originalCode, pageSize: 1 }).pipe(map(items => items[0] ?? null)) : of(null),
      more: p.categorySlug ? list({ category: p.categorySlug, soldLast: true, pageSize: 4 }).pipe(map(items => items.slice(0, 3))) : of([]),
    });
  }

  /** Gallery: original, edition or made to order (the public `kind` field, else the collection). */
  readonly kind = computed(() => {
    const p = this.product();
    return p ? artworkKind(p, { slug: p.categorySlug, name: p.category }) : 'edition';
  });

  /** Gallery: the status pill (an original "one of a kind" or "Sold"; an edition "In stock" or "Out of stock"; "Made to order"). */
  readonly gstatus = computed(() => {
    const p = this.product();
    return p ? galleryStatus(p, this.kind()) : 'available';
  });

  /** Gallery: made to order has no stock state, so stock 0 doesn't hide its price or its delivery. */
  private readonly outOfStock = computed(() => this.product()?.availability.status === 'out_of_stock' && this.kind() !== 'madeToOrder');

  /** Gallery: the category, and the series when the merchant made that field public. */
  readonly eyebrow = computed(() => [this.product()?.category, this.artwork().series].filter(Boolean).join(' · '));

  /**
   * Gallery: a price above 0 and something in stock can go in the cart (when the store takes orders); otherwise the
   * piece is asked about. Made to order too: the API takes no order for goods without stock.
   */
  readonly buyable = computed(() => {
    const p = this.product();
    return !!p && p.price > 0 && p.availability.status !== 'out_of_stock';
  });

  /** Gallery: the price (D4) in the store's display, sats only for a Bitcoin-only store; null for price 0 or sold. */
  readonly priceText = computed(() => {
    const p = this.product();
    if (!p || p.price <= 0 || this.gstatus() === 'sold') return null;
    const price = this.config.price(p.price, this.config.display() === 'sats' ? p.priceSats : null);
    return this.from() ? `${this.i18n.t('product.from')} ${price}` : price;
  });

  readonly vatNote = computed(() => {
    const vat = this.config.store()?.vat;
    return vat?.charged ? this.i18n.t('price.inclVat', { rate: vat.rate }) : '';
  });

  /** Gallery: "or ≈ 29 280 sats with Bitcoin (Lightning)" under a price, when the store takes Lightning. */
  readonly satsLine = computed(() => {
    const p = this.product();
    const store = this.config.store();
    // Not while the price is "from": the sats would be the cheapest variant's only.
    if (!p || !store || this.from() || !this.priceText() || !p.priceSats || this.config.display() === 'sats') return null;
    if (!store.paymentMethods.includes('lightning') || this.outOfStock()) return null;
    return formatSats(withVat(p.priceSats, store.vat), this.i18n.locale);
  });

  /** Gallery: size, year, then brand, model and the other public fields; never the product code. */
  readonly specs = computed(() => {
    const p = this.product();
    if (!p) return [];
    const art = this.artwork();
    const t = (key: TextKey, params?: Record<string, string>) => this.i18n.t(key, params);
    const specs: { label: string; value: string }[] = [];
    if (art.size) specs.push({ label: t('product.size'), value: t('gallery.size', { size: art.size }) });
    if (art.year) specs.push({ label: t('product.year'), value: art.year });
    if (p.brand) specs.push({ label: t('product.brand'), value: p.brand });
    if (p.model) specs.push({ label: t('product.model'), value: p.model });
    for (const f of art.rest) specs.push({ label: f.label, value: this.fieldValue(f.value) });
    return specs.filter(s => s.value);
  });

  /** Gallery: how the buyer can pay, for a piece that is still available (delivery and returns are in the Delivery section). */
  readonly assurances = computed(() => {
    const p = this.product();
    const store = this.config.store();
    if (!p || !store || !this.buyable()) return null;
    // A service has no delivery to pay on.
    const cod = this.config.offersCod() && !p.isService;
    const payment = this.config.canOrder() ? paymentKey(store.paymentMethods, cod) : null;
    return payment ? { payment } : null;
  });

  private readonly shippingPage = computed(() => this.config.pages().find(x => x.type === 'shipping') ?? null);

  /**
   * G12, Delivery (open): the shipping page (its first paragraph comes with the related lists) and the 14-day return
   * line unless the piece is made to order; for a piece that can still be had and isn't a service.
   */
  readonly deliveryInfo = computed(() => {
    const p = this.product();
    if (!p || p.isService || this.outOfStock()) return null;
    const page = this.shippingPage();
    const returns = returnable(p, this.kind());
    return page || returns ? { page, returns } : null;
  });

  /** G12, Frame and size: the public field `frame` and size_cm; null when both are missing. */
  readonly frameInfo = computed(() => {
    const { frame, size } = this.artwork();
    return frame || size ? { frame, size } : null;
  });

  /**
   * G12, Caring for the work: the product's own public field `care`. Without it, only a pressed-flower collection has
   * advice of its own (it is about pressed flowers); any other piece has no such section (null).
   */
  readonly care = computed(() => {
    const p = this.product();
    if (!p) return null;
    const own = this.artwork().care;
    if (own) return own;
    const pressed = !p.isService && isPressedFlowerCategory({ slug: p.categorySlug, name: p.category });
    return pressed ? this.i18n.t('product.careText') : null;
  });

  /** G13: the buy bar's price, when the theme has the bar (stickyBuyBar) and the piece can go in the cart; null leaves it out. */
  readonly barPrice = computed(() =>
    this.config.layout().stickyBuyBar && this.buyable() && this.config.canOrder() ? this.priceText() : null,
  );
  /** G13: the main button has scrolled out of view above (under the sticky header). */
  readonly barShown = signal(false);
  private readonly addButton = viewChild<ElementRef<HTMLElement>>('addButton');
  private readonly photoColumn = viewChild<ElementRef<HTMLElement>>('photoColumn');

  constructor() {
    inject(DestroyRef).onDestroy(() => this.forgetAdded());
    // G13: in the browser only (no IntersectionObserver on the server); follows the button as products change.
    effect(onCleanup => {
      const button = this.addButton()?.nativeElement;
      this.barShown.set(false);
      if (!button || typeof IntersectionObserver === 'undefined') return;
      // The root reaches from under the sticky header (64px) far below the viewport, so the button "intersects" until it
      // has scrolled up past the header. An observer only calls back when that flips: with the root ending at the
      // viewport, a jump from below the fold to above it (End, a fling) would flip nothing and leave the bar hidden.
      const observer = new IntersectionObserver(([entry]) => this.barShown.set(!entry.isIntersecting), {
        rootMargin: '-64px 0px 100000px 0px',
      });
      observer.observe(button);
      onCleanup(() => observer.disconnect());
    });
    // Gallery: the photos stay beside a longer text. Its stylesheet needs their height: taller than the window, they stop
    // with their bottom (the thumbnails) in view rather than their top.
    effect(onCleanup => {
      const column = this.photoColumn()?.nativeElement;
      if (!column || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => column.style.setProperty('--gphoto-height', `${column.offsetHeight}px`));
      observer.observe(column);
      onCleanup(() => observer.disconnect());
    });
  }

  private hasForm(type: 'contact' | 'commission', page: string): boolean {
    return !!this.config.store()?.forms[type] && this.config.pages().some(x => x.type === page);
  }

  /** Gallery: the product for "Ask about this piece", when the store takes contact messages. */
  readonly askLink = computed(() => {
    const product = this.messageProduct();
    return product && this.hasForm('contact', 'contact') ? product : null;
  });

  /**
   * Gallery: the product for "Commission something similar", when the store takes commissions: on a sold original, and on
   * a piece made to order that can't be bought here when the store takes no questions about it.
   */
  readonly commissionLink = computed(() => {
    const product = this.messageProduct();
    const offered = this.gstatus() === 'sold' || (this.gstatus() === 'madeToOrder' && !this.buyable() && !this.askLink());
    return product && offered && this.hasForm('commission', 'commissions') ? product : null;
  });

  /**
   * What a message link's ?product= names: the picked variant by its own id (the form then shows it under its full name),
   * else the product, or the group, by its slug.
   */
  private readonly messageProduct = computed(() => {
    const p = this.base();
    const variant = this.variant();
    if (!p) return null;
    return variant ? String(variant.id) : (p.slug ?? String(p.id));
  });

  private readonly zoomDialog = viewChild<ElementRef<HTMLDialogElement>>('zoom');
  private readonly track = viewChild<ElementRef<HTMLElement>>('track');
  /** The large image is only in the dialog while it is open, so it loads on demand. */
  readonly zoomed = signal(false);

  /** The scroll-snap track moved (a swipe, the arrows or a thumbnail): its slide is the current photo. */
  onScroll(track: HTMLElement): void {
    if (!track.clientWidth) return;
    const i = Math.round(track.scrollLeft / track.clientWidth);
    if (i !== this.photo()) this.photo.set(i);
  }

  show(index: number): void {
    const track = this.track()?.nativeElement;
    const count = this.photos().length;
    if (!track || !count) return;
    const i = Math.min(Math.max(index, 0), count - 1);
    this.photo.set(i);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    track.scrollTo({ left: i * track.clientWidth, behavior: reduce ? 'auto' : 'smooth' });
  }

  openZoom(): void {
    this.zoomed.set(true);
    this.zoomDialog()?.nativeElement.showModal();
  }

  closeZoom(): void {
    this.zoomDialog()?.nativeElement.close();
  }

  /**
   * The default family (default, market): "Ask about this product" (available; a "piece" is the gallery's word) or
   * "Commission something similar" (sold), when the store takes that form and has the page that carries it.
   */
  readonly messageLink = computed(() => {
    // Sold out by the group, not a picked variant: a T-shirt still had in other sizes is asked about, not commissioned.
    const p = this.base();
    const product = this.messageProduct();
    const forms = this.config.store()?.forms;
    if (!p || !product || !forms) return null;
    const hasPage = (type: string) => this.config.pages().some(page => page.type === type);
    if (p.availability.status === 'out_of_stock')
      return forms.commission && hasPage('commissions')
        ? { path: '/pages/commissions', product, text: 'product.commissionSimilar', testid: 'commission-link' }
        : null;
    return forms.contact && hasPage('contact')
      ? { path: '/pages/contact', product, text: 'product.askAboutProduct', testid: 'ask-link' }
      : null;
  });

  /** Outside the gallery family (its page has "More from…"): where to go on from a sold-out product, its category or all products. */
  readonly soldOutLink = computed(() => {
    const p = this.base();
    if (this.gallery() || p?.availability.status !== 'out_of_stock') return null;
    return p.category && p.categorySlug
      ? { path: ['/c', p.categorySlug], text: this.i18n.t('gallery.moreFrom', { category: p.category }) }
      : { path: ['/search'], text: this.i18n.t('home.all') };
  });

  /**
   * The most of it one line may have. What the buyer's own open checkout holds is still theirs to order, as in the cart's
   * quote (withHeld); a service has no stock to hold.
   */
  readonly most = computed(() => {
    const p = this.product();
    if (!p) return 0;
    return p.availability.maxQuantity + (p.isService ? 0 : this.checkout.heldOf(p.id));
  });

  /** What this line may still take: the most it may have less what the cart already has. */
  readonly max = computed(() => {
    const p = this.product();
    return p ? Math.max(1, this.most() - this.cart.quantityOf(p.id)) : 1;
  });

  /** What the page shows can be ordered at all, whatever the cart already has of it. */
  private readonly orderable = computed(() => {
    const p = this.product();
    if (this.options().length && !this.variant()) return false;
    return !!p && p.price > 0 && this.config.canOrder() && p.availability.status !== 'out_of_stock' && p.availability.maxQuantity > 0;
  });

  /** The cart already has the most that can be ordered of it: Add to cart is off, and the text under it says why. */
  readonly allInCart = computed(() => {
    const p = this.product();
    return !!p && this.orderable() && this.cart.quantityOf(p.id) >= this.most();
  });

  readonly canAdd = computed(() => this.orderable() && !this.allInCart());

  /** Without a price (0) it isn't sold online: never put in the cart, where it would be sold for nothing. */
  readonly notForSale = computed(() => {
    const p = this.product();
    return !!p && !(p.price > 0) && p.availability.status !== 'out_of_stock';
  });

  /** A quantity typed: the field then shows what was taken (the binding doesn't write one that stayed the same). */
  typed(input: HTMLInputElement): void {
    this.setQuantity(input.value);
    input.value = String(this.quantity());
  }

  setQuantity(value: unknown): void {
    this.quantity.set(clampQuantity(value, this.max()));
  }

  /** The main button and the buy bar: adds to the cart, or leads to the first option still to pick. */
  buy(product: Product, event: Event, bar = false): void {
    if (this.missing()) this.picker()?.focusMissing();
    else this.add(product, event.currentTarget as HTMLElement, bar);
  }

  /** The main button's add is confirmed in the box under it; the buy bar's in a toast above the bar, the box being out of sight. */
  private add(product: Product, button: HTMLElement, bar: boolean): void {
    // Measured before forgetAdded lets go of it: pressed again while it says "Added", the button is still held at its full width.
    const width = button.offsetWidth;
    const before = this.cart.quantityOf(product.id);
    const ok = this.cart.add(product.id, this.quantity(), this.most());
    this.forgetAdded();
    if (bar)
      this.toasts.show({
        kind: ok ? 'ok' : 'error',
        text: this.i18n.t(ok ? 'product.added' : 'cart.full'),
        link: { text: this.i18n.t('product.viewCart'), path: ['/cart'] },
      });
    else {
      this.toasts.dismiss();
      const quantity = this.cart.quantityOf(product.id) - before;
      this.added.set(ok ? { kind: 'added', quantity, name: this.nameWithOptions(product) } : { kind: 'full' });
    }
    if (!ok) return;
    this.quantity.set(1);
    // At least as wide as it was, so nothing beside it moves while it says "Added".
    button.style.minWidth = `${width}px`;
    this.justAdded.set(button);
    this.justAddedTimer = setTimeout(() => this.restoreButton(), JUST_ADDED_MS);
  }

  private restoreButton(): void {
    if (this.justAddedTimer) clearTimeout(this.justAddedTimer);
    this.justAddedTimer = null;
    this.justAdded()?.style.removeProperty('min-width');
    this.justAdded.set(null);
  }

  private forgetAdded(): void {
    this.restoreButton();
    this.added.set(null);
  }

  /** As the cart names it: "Bee T-shirt — S / Black". */
  private nameWithOptions(product: Product): string {
    const picked = this.variant() ? this.selection().filter(value => value !== null) : [];
    return picked.length ? `${product.name} — ${picked.join(' / ')}` : product.name;
  }

  /** The photo's own proportions from the API; without them 4:5 in the gallery theme, square otherwise (as before). */
  mainSize(image: ProductImage): ImageSize {
    return imageSize(image, 800, this.gallery() ? 1000 : 800);
  }

  thumbSize(image: ProductImage): ImageSize {
    return imageSize(image, 80, this.gallery() ? 100 : 80);
  }

  fieldValue(value: unknown): string {
    if (typeof value === 'boolean') return value ? '✓' : '—';
    if (value === null || value === undefined) return '';
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  }

  private describe(state: State): void {
    if (state.kind === 'missing') {
      this.status(404);
      this.seo.set({ title: this.i18n.t('notFound.title'), noindex: true });
      return;
    }
    if (state.kind !== 'ready') return;
    const p = state.product;
    const store = this.config.store();
    const path = `/p/${p.slug ?? p.id}`;
    const image = p.images[0]?.large ?? null;
    // A variant without a price (0) isn't on sale: not one of the offers.
    const onSale = (p.variants ?? []).filter(v => v.price > 0);
    this.seo.set({
      title: `${p.name} | ${store?.name ?? ''}`,
      description: p.publicDescription ?? store?.seoDescription,
      path,
      image,
      type: 'product',
    });
    const crumbs = [{ name: store?.name ?? '', item: this.config.baseUrl + '/' }];
    if (p.category && p.categorySlug) crumbs.push({ name: p.category, item: `${this.config.baseUrl}/c/${p.categorySlug}` });
    crumbs.push({ name: p.name, item: this.config.baseUrl + path });
    this.seo.setJsonLd([
      {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: p.name,
        image: p.images.map(i => i.large),
        description: plainText(p.publicDescription) || undefined,
        sku: p.code ?? undefined,
        brand: p.brand ? { '@type': 'Brand', name: p.brand } : undefined,
        // Without a price (0: "Price on request", or a group with no variant on sale) there is no offer: 0.00 would say it's free.
        offers: !(p.price > 0)
          ? undefined
          : {
              // Variants at different prices: their range, not the cheapest one's as if it were the price.
              ...(pricedFrom(p)
                ? {
                    '@type': 'AggregateOffer',
                    lowPrice: this.config.gross(p.price).toFixed(2),
                    highPrice: this.config.gross(Math.max(...onSale.map(v => v.price))).toFixed(2),
                    offerCount: onSale.length,
                  }
                : { '@type': 'Offer', price: this.config.gross(p.price).toFixed(2) }),
              priceCurrency: p.currency,
              availability: p.availability.status === 'out_of_stock' ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
              url: this.config.baseUrl + path,
            },
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.item })),
      },
    ]);
  }
}
