import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';
import { StorefrontApi } from '../../core/api/storefront-api';
import type { Category, PageType, ProductImage, ProductSummary } from '../../core/api/types';
import { paymentKey, taglineLines } from '../../core/gallery';
import { TPipe } from '../../core/i18n/i18n.service';
import { SeoService } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';
import { StoreLink, storeLink } from '../../core/store-link';
import { MarkdownPipe } from '../../shared/markdown.pipe';
import { CollectionsBarComponent } from '../../shared/collections-bar.component';
import { ProductCardComponent } from '../../shared/product-card.component';
import { AboutExcerpt, aboutExcerpt } from './about-excerpt';

interface HomeData {
  categories: Category[];
  newest: ProductSummary[];
  /** Gallery only: the About page's first paragraph and image; null when the store has no About page. */
  about?: AboutExcerpt | null;
}

/** A spotlight tile with its link resolved (storeLink); a tile whose link the store doesn't follow is left out. */
interface SpotlightTile {
  eyebrow: string | null;
  title: string;
  image: ProductImage;
  link: StoreLink;
}

/** How many works "Available now" shows on a gallery home: two rows of three. */
const AVAILABLE_NOW = 6;

/**
 * The store's front page: its name and description, its categories and the 12 newest products. Gallery theme
 * (docs/DESIGN_PASS_PLAN.md, D3): the hero photo, the tagline as the intro, the collections bar, six works that are
 * available now, the About block (the About page's first paragraph and image) and a payment and delivery strip.
 * Both themes (docs/SPOTLIGHT_PLAN.md): the merchant's hero link as a caption, and up to 3 spotlight tiles after the
 * collections. Both come with GET /store, so they cost no request; the spotlight photos load lazily.
 */
@Component({
  selector: 'app-home-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, RouterLink, TPipe, MarkdownPipe, ProductCardComponent, CollectionsBarComponent],
  template: `
    @let store = config.store();
    @if (config.gallery()) {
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
        @if (lines.length) {
          <h1 class="gintro__title" data-testid="tagline">{{ lines[0] }}</h1>
          @if (lines.length > 1) {
            <p class="gintro__text">{{ lines.slice(1).join(' · ') }}</p>
          }
        } @else {
          <h1 class="gintro__title">{{ store?.name }}</h1>
        }
      </section>
      <div class="container" data-testid="home-collections">
        <app-collections-bar />
      </div>
      @if (spotlights().length) {
        <ul class="container gspot" data-testid="spotlights">
          @for (s of spotlights(); track $index) {
            <ng-template #tile>
              <span class="gspot__photo">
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
                <span class="eyebrow gspot__eyebrow">{{ s.eyebrow }}</span>
              }
              <span class="gspot__title">{{ s.title }} →</span>
            </ng-template>
            <li>
              @if (s.link.kind === 'internal') {
                <a class="gspot__tile" [routerLink]="s.link.tree" data-testid="spotlight"><ng-container [ngTemplateOutlet]="tile" /></a>
              } @else {
                <a class="gspot__tile" [href]="s.link.href" rel="noopener" data-testid="spotlight"
                  ><ng-container [ngTemplateOutlet]="tile"
                /></a>
              }
            </li>
          }
        </ul>
      }
      @if (data(); as d) {
        @if (d.newest.length) {
          <section class="container ghome__section" data-testid="available-now">
            <div class="ghome__head">
              <h2 class="ghome__title">{{ 'home.availableNow' | t }}</h2>
              <a routerLink="/search" class="ghome__all">{{ 'home.allWork' | t }} →</a>
            </div>
            <div class="ggrid">
              @for (p of d.newest; track p.id; let i = $index) {
                <!-- With a hero, the hero is the largest paint: the tiles load normally. -->
                <app-product-card [product]="p" [eager]="i < 3 && !store?.heroImage" />
              }
            </div>
          </section>
        } @else {
          <p class="container more more--center">
            <a routerLink="/search">{{ 'home.allWork' | t }} →</a>
          </p>
        }
        @if (d.about; as about) {
          <section class="container ghome__section gabout" [class.gabout--text]="!about.image" data-testid="home-about">
            @if (about.image; as image) {
              <div class="gabout__photo">
                <img [src]="image.src" [alt]="image.alt" loading="lazy" decoding="async" />
              </div>
            }
            <div class="gabout__text">
              <span class="eyebrow">{{ 'home.about' | t }}</span>
              <h2 class="gabout__title">{{ store?.name }}</h2>
              @if (about.paragraph) {
                <div class="gabout__body" [innerHTML]="about.paragraph | markdown"></div>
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
      @if (payment() || shipping()) {
        <aside class="container gstrip" [attr.aria-label]="'home.service' | t" data-testid="home-strip">
          <ul>
            @if (payment(); as key) {
              <li data-testid="home-payment">{{ key | t }}</li>
            }
            @if (shipping(); as page) {
              <li>
                <a [routerLink]="['/pages', page.type]">{{ page.title }}</a>
              </li>
            }
          </ul>
        </aside>
      }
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

      @if (data(); as d) {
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
        <section class="container section">
          <h2 class="section__title">{{ 'home.newest' | t }}</h2>
          @if (d.newest.length) {
            <div class="grid">
              @for (p of d.newest; track p.id; let i = $index) {
                <app-product-card [product]="p" [eager]="i < 4" />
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
  `,
})
export class HomePage {
  readonly config = inject(StoreConfig);
  private readonly api = inject(StorefrontApi);
  private readonly router = inject(Router);
  readonly tagline = computed(() => taglineLines(this.config.store()?.tagline));
  /** The payment line's text key: only when the store takes orders. */
  readonly payment = computed(() => {
    const store = this.config.store();
    return store && this.config.canOrder() ? paymentKey(store.paymentMethods) : null;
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

  readonly data = toSignal<HomeData>(this.config.gallery() ? this.gallery() : this.default());

  constructor() {
    const store = this.config.store();
    inject(SeoService).set({
      title: store?.seoTitle || store?.name || '',
      description: store?.seoDescription,
      path: '/',
      image: this.config.gallery() ? (store?.heroImage?.large ?? store?.logoUrl) : store?.logoUrl,
    });
  }

  hasPage(type: PageType): boolean {
    return this.config.pages().some(p => p.type === type);
  }

  private default(): Observable<HomeData> {
    return forkJoin({
      categories: this.api.categories().pipe(catchError(() => of([] as Category[]))),
      newest: this.api.products({ sort: 'newest', pageSize: 12 }).pipe(
        map(page => page.items),
        catchError(() => of([] as ProductSummary[])),
      ),
    });
  }

  /**
   * The collections come with the store (StoreConfig). Six works, available now; the About page only when the store
   * has one (GET /pages lists it), so a store without it makes no call that would answer 404.
   */
  private gallery(): Observable<HomeData> {
    const about = this.hasPage('about')
      ? this.api.page('about').pipe(
          map(page => aboutExcerpt(page.bodyMarkdown)),
          catchError(() => of(null)),
        )
      : of(null);
    return forkJoin({
      newest: this.api.products({ sort: 'newest', available: true, soldLast: true, pageSize: AVAILABLE_NOW }).pipe(
        map(page => page.items),
        catchError(() => of([] as ProductSummary[])),
      ),
      about,
    }).pipe(map(({ newest, about }) => ({ categories: this.config.categories(), newest, about })));
  }
}
