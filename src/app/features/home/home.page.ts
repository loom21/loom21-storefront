import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { loadFailure } from '../../core/api/api-error';
import { ProductQuery, StorefrontApi } from '../../core/api/storefront-api';
import type { Category, PageType, ProductImage, ProductSummary } from '../../core/api/types';
import { artworkFields, isOriginalCategory, taglineLines } from '../../core/gallery';
import type { TextKey } from '../../core/i18n/i18n.service';
import { TPipe } from '../../core/i18n/i18n.service';
import { SeoService } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';
import { StoreLink, storeLink } from '../../core/store-link';
import { MarkdownPipe } from '../../shared/markdown.pipe';
import { CollectionsBarComponent } from '../../shared/collections-bar.component';
import { CollectionsGridComponent } from '../../shared/collections-grid.component';
import { ProductCardComponent } from '../../shared/product-card.component';
import { BitcoinHelpComponent } from '../../shared/bitcoin-help.component';
import { LoadFailedComponent } from '../../shared/load-failed.component';
import { SectionHeadingComponent } from '../../shared/section-heading.component';
import { SplitHeroComponent } from '../../shared/split-hero.component';
import { PageExcerpt, pageExcerpt } from '../../shared/page-excerpt';

interface HomeData {
  /** The products couldn't load: the "couldn't load" notice (status 503, never cached), not an empty store. */
  failed?: boolean;
  categories: Category[];
  newest: ProductSummary[];
  /** Outside the gallery family, with an "available" section: the newest products in stock (AVAILABLE_GRID of them). */
  available?: ProductSummary[];
  /** Gallery only: the About page's first paragraph and image; null when the store has no About page. */
  about?: PageExcerpt | null;
  /** Gallery only: the first (large) piece's size_cm, which a grid's product doesn't carry; null without one. */
  featureSize?: string | null;
}

/** The promise band's payment column (G7): its heading and line, by the methods the store takes. */
interface PaymentPromise {
  title: TextKey;
  text: TextKey;
  /** Lightning is one of the ways: its icon and "How do I pay with Bitcoin?". */
  bitcoin: boolean;
}

/** The promise band's payment column; null for card alone, which every shop has. */
function paymentPromise(card: boolean, bitcoin: boolean, cod: boolean): PaymentPromise | null {
  if (cod) {
    if (card && bitcoin) return { title: 'home.promise.cardBitcoinOrCodTitle', text: 'home.promise.cardBitcoinOrCodText', bitcoin };
    if (card) return { title: 'home.promise.cardOrCodTitle', text: 'home.promise.cardOrCodText', bitcoin };
    if (bitcoin) return { title: 'home.promise.bitcoinOrCodTitle', text: 'home.promise.bitcoinOrCodText', bitcoin };
    return { title: 'home.promise.codTitle', text: 'home.promise.codText', bitcoin };
  }
  if (!bitcoin) return null;
  return card
    ? { title: 'home.promise.cardOrBitcoinTitle', text: 'home.promise.cardOrBitcoinText', bitcoin }
    : { title: 'home.promise.bitcoinTitle', text: 'home.promise.bitcoinText', bitcoin };
}

/** A spotlight tile with its link resolved (storeLink); a tile whose link the store doesn't follow is left out. */
interface SpotlightTile {
  eyebrow: string | null;
  title: string;
  image: ProductImage;
  link: StoreLink;
}

/** How many works "Available now" shows on a gallery home: one large and four beside it (G5). */
const AVAILABLE_NOW = 5;
/** The "available" section's products outside the gallery family (market). */
const AVAILABLE_GRID = 12;

/**
 * The store's front page: its name and description, its categories (chips, or tiles with their product counts: the
 * collections-grid section) and the newest products (the newCount switch: 12, or 8). Gallery theme
 * (loom21 docs/DESIGN_PASS_PLAN.md, D3; loom21 docs/SIGNATURE_PLAN.md, G3-G7): the hero photo, the tagline as the intro under a
 * sprig, the collections bar, five works available now as a wall (the first large, with its size), the About block
 * (the About page's first paragraph and image in a mat, the logo as a signature) and the promise band.
 * Both themes (loom21 docs/SPOTLIGHT_PLAN.md): the merchant's hero link as a caption, and up to 3 spotlight tiles after the
 * collections. Both come with GET /store, so they cost no request; the spotlight photos load lazily.
 * The theme decides (loom21 docs/THEMES_PLAN.md, 2.2): the hero switch, the sections and their order (layout.home), and the
 * spotlights' card (mat or plain). The data follows the theme's family: a gallery store's home, or the default one.
 */
@Component({
  selector: 'app-home-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet,
    RouterLink,
    TPipe,
    MarkdownPipe,
    ProductCardComponent,
    CollectionsBarComponent,
    CollectionsGridComponent,
    LoadFailedComponent,
    SectionHeadingComponent,
    BitcoinHelpComponent,
    SplitHeroComponent,
  ],
  template: `
    @if (data()?.failed) {
      <app-load-failed />
    } @else {
      @let store = config.store();
      @let layout = config.layout();
      <!--
      The hero switch: full (the photo, its caption and the tagline under the theme's divider), split (the photo beside
      the tagline and the link as a button: SplitHeroComponent) or none (name, description). See heroStyle.
    -->
      @if (heroStyle() === 'full') {
        @let hero = store?.heroImage;
        @if (hero || heroLink()) {
          <div class="ghero" [class.ghero--bare]="!hero" data-testid="hero">
            @if (hero) {
              <!-- The largest paint: high priority, its size given (a hero has no pixel size from the API: 16:9). -->
              <img [src]="hero.large" alt="" width="1600" height="900" fetchpriority="high" decoding="async" />
            }
            @if (heroLink(); as link) {
              <ng-template #caption>
                <span class="eyebrow">{{ 'home.now' | t }}</span>
                <span class="gcap__text">{{ heroText() }} →</span>
              </ng-template>
              @if (link.kind === 'internal') {
                <a class="gcap" [routerLink]="link.tree" data-testid="hero-link"><ng-container [ngTemplateOutlet]="caption" /></a>
              } @else {
                <a class="gcap" [href]="link.href" rel="noopener" data-testid="hero-link"><ng-container [ngTemplateOutlet]="caption" /></a>
              }
            }
          </div>
        }
        <section class="gintro container" data-testid="intro">
          @let lines = tagline();
          <app-section-heading [level]="1" [heading]="lines.length ? lines[0] : (store?.name ?? '')">
            @if (lines.length > 1) {
              <p class="gintro__text">{{ lines.slice(1).join(' · ') }}</p>
            }
          </app-section-heading>
        </section>
      } @else if (heroStyle() === 'split') {
        <app-split-hero
          [image]="store?.heroImage ?? null"
          [tagline]="splitLines()"
          [storeName]="store?.name ?? ''"
          [heroLink]="heroLink()"
          [linkText]="heroText()"
        />
      } @else {
        <section class="hero container">
          <h1>{{ store?.name }}</h1>
          @if (store?.seoDescription) {
            <p class="hero__text">{{ store!.seoDescription }}</p>
          }
          @if (heroLink(); as link) {
            <ng-template #chip
              ><span class="muted">{{ 'home.now' | t }}</span> {{ heroText() }} →</ng-template
            >
            <p class="more">
              @if (link.kind === 'internal') {
                <a class="chip" [routerLink]="link.tree" data-testid="hero-link"><ng-container [ngTemplateOutlet]="chip" /></a>
              } @else {
                <a class="chip" [href]="link.href" rel="noopener" data-testid="hero-link"><ng-container [ngTemplateOutlet]="chip" /></a>
              }
            </p>
          }
        </section>
      }
      <!-- The home sections, in the theme's order. -->
      @for (section of layout.home; track section) {
        @switch (section) {
          @case ('collections-bar') {
            @if (config.gallery()) {
              <div class="container" data-testid="home-collections">
                <app-collections-bar />
              </div>
            } @else if (data(); as d) {
              @if (d.categories.length) {
                <section class="container section">
                  <h2 class="section__title">{{ 'home.categories' | t }}</h2>
                  <ul class="chips">
                    @for (c of d.categories; track c.id) {
                      <li>
                        <a class="chip" [routerLink]="['/c', c.slug]">{{ c.name }}</a>
                      </li>
                    }
                  </ul>
                </section>
              }
            }
          }
          @case ('collections-grid') {
            @if (data(); as d) {
              <app-collections-grid [categories]="d.categories" [counts]="counts() ?? null" />
            }
          }
          @case ('spotlights') {
            @if (config.gallery()) {
              @if (spotlights().length) {
                <ul class="container gspot" data-testid="spotlights">
                  @for (s of spotlights(); track $index) {
                    <ng-template #tile>
                      <span class="gmat">
                        <span class="gspot__photo gmat__pic">
                          <img
                            [src]="s.image.normal"
                            alt=""
                            [attr.width]="s.image.width ?? 1200"
                            [attr.height]="s.image.height ?? 900"
                            loading="lazy"
                            decoding="async"
                          />
                        </span>
                      </span>
                      @if (s.eyebrow) {
                        <span class="eyebrow gspot__eyebrow">{{ s.eyebrow }}</span>
                      }
                      <span class="gspot__title">{{ s.title }} →</span>
                    </ng-template>
                    <li>
                      @if (s.link.kind === 'internal') {
                        <a class="gspot__tile" [routerLink]="s.link.tree" data-testid="spotlight"
                          ><ng-container [ngTemplateOutlet]="tile"
                        /></a>
                      } @else {
                        <a class="gspot__tile" [href]="s.link.href" rel="noopener" data-testid="spotlight"
                          ><ng-container [ngTemplateOutlet]="tile"
                        /></a>
                      }
                    </li>
                  }
                </ul>
              }
            } @else if (data()) {
              @if (spotlights().length) {
                <section class="container section">
                  <ul class="grid spotlights" data-testid="spotlights">
                    @for (s of spotlights(); track $index) {
                      <ng-template #card>
                        <span class="card__photo card__photo--wide">
                          <img
                            [src]="s.image.normal"
                            alt=""
                            [attr.width]="s.image.width ?? 1200"
                            [attr.height]="s.image.height ?? 900"
                            loading="lazy"
                            decoding="async"
                          />
                        </span>
                        @if (s.eyebrow) {
                          <span class="muted small">{{ s.eyebrow }}</span>
                        }
                        <span class="card__name">{{ s.title }} →</span>
                      </ng-template>
                      <li>
                        @if (s.link.kind === 'internal') {
                          <a class="card" [routerLink]="s.link.tree" data-testid="spotlight"><ng-container [ngTemplateOutlet]="card" /></a>
                        } @else {
                          <a class="card" [href]="s.link.href" rel="noopener" data-testid="spotlight"
                            ><ng-container [ngTemplateOutlet]="card"
                          /></a>
                        }
                      </li>
                    }
                  </ul>
                </section>
              }
            }
          }
          @case ('available') {
            @if (!config.gallery()) {
              <!-- Outside the gallery family: the newest products in stock, in the theme's grid. -->
              @if (data()?.available; as available) {
                @if (available.length) {
                  <section class="container section" data-testid="available-grid">
                    <h2 class="section__title">{{ 'home.availableNow' | t }}</h2>
                    <div [class]="config.gridClass()">
                      @for (p of available; track p.id) {
                        <app-product-card [product]="p" />
                      }
                    </div>
                    <p class="more">
                      <a routerLink="/search" [queryParams]="{ available: 1 }">{{ 'home.all' | t }} →</a>
                    </p>
                  </section>
                }
              }
            } @else if (data(); as d) {
              @if (d.newest.length) {
                <section class="container ghome__section" data-testid="available-now">
                  <app-section-heading [heading]="'home.availableNow' | t" link="/search" [linkText]="'home.allWork' | t" />
                  <!-- A wall: the newest piece large (2×2, with its size), four beside it. -->
                  <div class="gwall">
                    @for (p of d.newest; track p.id; let i = $index) {
                      <!-- With a hero, the hero is the largest paint: the tiles load normally. -->
                      <app-product-card
                        [product]="p"
                        [feature]="i === 0"
                        [sizeCm]="i === 0 ? (d.featureSize ?? null) : null"
                        [eager]="i < 3 && !store?.heroImage"
                      />
                    }
                  </div>
                </section>
              } @else {
                <p class="container more more--center">
                  <a routerLink="/search">{{ 'home.allWork' | t }} →</a>
                </p>
              }
            }
          }
          @case ('new') {
            @if (data(); as d) {
              <section class="container section">
                <h2 class="section__title">{{ 'home.newest' | t }}</h2>
                @if (d.newest.length) {
                  <div [class]="config.gridClass()">
                    @for (p of d.newest; track p.id; let i = $index) {
                      <!-- Under a split hero's picture, the picture is the largest paint: the cards load normally. -->
                      <app-product-card [product]="p" [eager]="i < 4 && !splitPicture()" />
                    }
                  </div>
                  <p class="more">
                    <a routerLink="/search">{{ 'home.all' | t }} →</a>
                  </p>
                } @else {
                  <p class="muted">{{ 'home.empty' | t }}</p>
                }
              </section>
            }
          }
          @case ('about') {
            @if (data()?.about; as about) {
              <section class="container ghome__section gabout" [class.gabout--text]="!about.image" data-testid="home-about">
                @if (about.image; as image) {
                  <div class="gmat">
                    <div class="gabout__photo gmat__pic">
                      <img [src]="image.src" [alt]="image.alt" loading="lazy" decoding="async" />
                    </div>
                  </div>
                }
                <div class="gabout__text">
                  <span class="eyebrow">{{ 'home.about' | t }}</span>
                  <h2 class="gabout__title">{{ store?.name }}</h2>
                  @if (about.paragraph) {
                    <div class="gabout__body" [innerHTML]="about.paragraph | markdown"></div>
                  }
                  @if (store?.logoUrl; as logo) {
                    <!-- The account's logo as her signature; the name is the heading above, so it is decoration. -->
                    <img class="gabout__sig" [src]="logo" alt="" height="54" loading="lazy" decoding="async" data-testid="signature" />
                  }
                  <ul class="gabout__links">
                    <li>
                      <a routerLink="/pages/about">{{ 'home.readMore' | t }} →</a>
                    </li>
                    @if (hasPage('process')) {
                      <li>
                        <a routerLink="/pages/process">{{ 'home.process' | t }} →</a>
                      </li>
                    }
                    @if (hasPage('commissions')) {
                      <li>
                        <a routerLink="/pages/commissions">{{ 'home.commission' | t }} →</a>
                      </li>
                    }
                  </ul>
                </div>
              </section>
            }
          }
          @case ('promise') {
            @let promise = promises();
            @if (promise.payment || promise.shipping || promise.original) {
              <!-- G7: what the buyer can count on, a column each; only the promises this store keeps. -->
              <aside class="container" [attr.aria-label]="'home.service' | t" data-testid="home-promise">
                <ul class="gpromise">
                  @if (promise.payment; as pay) {
                    <li data-testid="promise-payment">
                      @if (pay.bitcoin) {
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 5 14h6l-1 8 8-12h-6z" /></svg>
                      } @else {
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <rect x="3" y="6" width="18" height="12" rx="1.5" />
                          <path d="M3 10h18" />
                        </svg>
                      }
                      <div>
                        <h2 class="gpromise__title">{{ pay.title | t }}</h2>
                        <p>{{ pay.text | t }}</p>
                        <!-- G14: outside the p (its dialog would close a p when the HTML is parsed). -->
                        @if (pay.bitcoin) {
                          <app-bitcoin-help testId="promise-btc" />
                        }
                      </div>
                    </li>
                  }
                  @if (promise.shipping; as page) {
                    <li data-testid="promise-delivery">
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M3 6h11v10H3zM14 10h4l3 3v3h-7" />
                        <circle cx="7" cy="18" r="1.6" />
                        <circle cx="17" cy="18" r="1.6" />
                      </svg>
                      <div>
                        <h2 class="gpromise__title">{{ 'home.promise.deliveryTitle' | t }}</h2>
                        <p>
                          {{ 'home.promise.deliveryText' | t }}
                          <a [routerLink]="['/pages', page.type]">{{ page.title }} →</a>
                        </p>
                      </div>
                    </li>
                  }
                  @if (promise.original; as collection) {
                    <li data-testid="promise-original">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19c0-8 6-13 14-14-1 8-6 14-14 14zM5 19l7-7" /></svg>
                      <div>
                        <h2 class="gpromise__title">{{ 'home.promise.originalTitle' | t }}</h2>
                        <p>
                          {{ 'home.promise.originalText' | t }}
                          <a [routerLink]="['/c', collection.slug]">{{ collection.name }} →</a>
                        </p>
                      </div>
                    </li>
                  }
                </ul>
              </aside>
            }
          }
        }
      }
    }
  `,
})
export class HomePage {
  readonly config = inject(StoreConfig);
  private readonly api = inject(StorefrontApi);
  private readonly router = inject(Router);
  readonly tagline = computed(() => taglineLines(this.config.store()?.tagline));
  /**
   * The promise band (G7): payment only when the store takes orders and has Lightning or cash on delivery (card too or
   * not); delivery when it has a shipping page; "one of a kind" when it has a collection of originals, which the column
   * links to.
   */
  readonly promises = computed(() => {
    const store = this.config.store();
    const methods = store?.paymentMethods ?? [];
    const payment =
      store && this.config.canOrder()
        ? paymentPromise(methods.includes('card'), methods.includes('lightning'), this.config.offersCod())
        : null;
    return {
      payment,
      shipping: this.shipping(),
      original: this.config.categories().find(c => isOriginalCategory(c)) ?? null,
    };
  });
  /** The hero caption's link: null when none is set or it isn't one the store follows (storeLink). */
  readonly heroLink = computed(() => storeLink(this.router, this.config.store()?.heroLink?.href));
  readonly heroText = computed(() => this.config.store()?.heroLink?.text?.trim() ?? '');
  /** At most 3, as the API promises; an API from before spotlights sends none (undefined). */
  readonly spotlights = computed<SpotlightTile[]>(() =>
    (this.config.store()?.spotlights ?? []).slice(0, 3).flatMap(s => {
      const link = storeLink(this.router, s.href);
      return link && s.image ? [{ eyebrow: s.eyebrow?.trim() || null, title: s.title, image: s.image, link }] : [];
    }),
  );
  readonly shipping = computed(() => this.config.pages().find(p => p.type === 'shipping') ?? null);
  /** The hero as this store shows it: split-photo is split with a hero picture, else none. */
  readonly heroStyle = computed(() => {
    const style = this.config.layout().hero;
    if (style !== 'split-photo') return style;
    return this.config.store()?.heroImage ? 'split' : 'none';
  });
  /** The split hero's text. In a split-photo theme without a tagline: the name and description it shows without a picture. */
  readonly splitLines = computed(() => {
    const store = this.config.store();
    const lines = this.tagline();
    if (lines.length || this.config.layout().hero !== 'split-photo') return lines;
    return [store?.name ?? '', store?.seoDescription ?? ''];
  });
  /** The split hero shows the store's hero picture. */
  readonly splitPicture = computed(() => this.heroStyle() === 'split' && !!this.config.store()?.heroImage);

  readonly data = toSignal<HomeData>(
    (this.config.gallery() ? this.gallery() : this.default()).pipe(
      catchError(e => {
        loadFailure(e);
        return of<HomeData>({ categories: [], newest: [], failed: true });
      }),
    ),
  );
  /**
   * The collections grid's product counts by category slug (GET /products/facets), only for a home that shows the grid;
   * null when the facets don't come (the tiles then show no count).
   */
  readonly counts = toSignal<Record<string, number> | null>(
    this.config.layout().home.includes('collections-grid')
      ? this.api.facets().pipe(
          map(facets => Object.fromEntries(facets.categories.map(c => [c.slug, c.count]))),
          catchError(() => of(null)),
        )
      : of(null),
  );

  constructor() {
    const store = this.config.store();
    inject(SeoService).set({
      title: store?.seoTitle || store?.name || '',
      description: store?.seoDescription,
      path: '/',
      image: this.heroStyle() !== 'none' ? (store?.heroImage?.large ?? store?.logoUrl) : store?.logoUrl,
    });
  }

  hasPage(type: PageType): boolean {
    return this.config.pages().some(p => p.type === type);
  }

  private default(): Observable<HomeData> {
    const items = (query: ProductQuery) => this.api.products(query).pipe(map(page => page.items));
    return forkJoin({
      categories: this.api.categories().pipe(catchError(() => of([] as Category[]))),
      newest: items({ sort: 'newest', pageSize: this.config.layout().newCount }),
      // Only a home with the section asks for it, so a default store makes the calls it always has.
      ...(this.config.layout().home.includes('available')
        ? // Left out when it can't load: only the newest products failing fails the page.
          { available: items({ sort: 'newest', available: true, pageSize: AVAILABLE_GRID }).pipe(catchError(() => of([]))) }
        : {}),
    });
  }

  /**
   * The collections come with the store (StoreConfig). Six works, available now; the About page only when the store
   * has one (GET /pages lists it), so a store without it makes no call that would answer 404.
   */
  private gallery(): Observable<HomeData> {
    const about = this.hasPage('about')
      ? this.api.page('about').pipe(
          map(page => pageExcerpt(page.bodyMarkdown)),
          catchError(() => of(null)),
        )
      : of(null);
    // The large first piece shows its size, which only the product itself carries: one more call, on the server.
    const newest = this.api.products({ sort: 'newest', available: true, soldLast: true, pageSize: AVAILABLE_NOW }).pipe(
      map(page => page.items),
      switchMap(items => {
        const first = items[0];
        if (!first) return of({ items, featureSize: null });
        return this.api.product(first.slug ?? String(first.id)).pipe(
          map(product => ({ items, featureSize: artworkFields(product.customFields).size })),
          catchError(() => of({ items, featureSize: null })),
        );
      }),
    );
    return forkJoin({ newest, about }).pipe(
      map(({ newest, about }) => ({ categories: this.config.categories(), newest: newest.items, featureSize: newest.featureSize, about })),
    );
  }
}
