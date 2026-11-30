import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';
import { StorefrontApi } from '../../core/api/storefront-api';
import type { Category, ProductSummary } from '../../core/api/types';
import { taglineLines } from '../../core/gallery';
import { TPipe } from '../../core/i18n/i18n.service';
import { SeoService } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';
import { CollectionsBarComponent } from '../../shared/collections-bar.component';
import { ProductCardComponent } from '../../shared/product-card.component';

interface HomeData {
  categories: Category[];
  newest: ProductSummary[];
}

/**
 * The store's front page: its name and description, its categories and the 12 newest products. Gallery theme: the
 * hero photo, the tagline, the collections bar and up to 12 works that are available now.
 */
@Component({
  selector: 'app-home-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe, ProductCardComponent, CollectionsBarComponent],
  template: `
    @let store = config.store();
    @if (config.gallery()) {
      @if (store?.heroImage; as hero) {
        <div class="ghero" data-testid="hero">
          <img [src]="hero.large" alt="" width="1600" height="900" fetchpriority="high" decoding="async" />
        </div>
      }
      <section class="gintro container">
        @if (tagline().length) {
          <h1 class="visually-hidden">{{ store?.name }}</h1>
          <div class="tagline" data-testid="tagline">
            @for (line of tagline(); track $index) {
              <p>{{ line }}</p>
            }
          </div>
        } @else {
          <h1 class="display">{{ store?.name }}</h1>
        }
      </section>
      <div class="container">
        <app-collections-bar />
      </div>
      @if (data(); as d) {
        @if (d.newest.length) {
          <section class="container section" data-testid="available-now">
            <h2 class="gsection__title">{{ 'gallery.availableNow' | t }}</h2>
            <div class="ggrid">
              @for (p of d.newest; track p.id; let i = $index) {
                <!-- With a hero, the hero is the largest paint: the tiles load normally. -->
                <app-product-card [product]="p" [eager]="i < 3 && !store?.heroImage" />
              }
            </div>
          </section>
        }
        <p class="container more more--center">
          <a routerLink="/search">{{ 'gallery.allWork' | t }} →</a>
        </p>
      }
    } @else {
      <section class="hero container">
        <h1>{{ store?.name }}</h1>
        @if (store?.seoDescription) {
          <p class="hero__text">{{ store!.seoDescription }}</p>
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
  readonly tagline = computed(() => taglineLines(this.config.store()?.tagline));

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

  private default(): Observable<HomeData> {
    return forkJoin({
      categories: this.api.categories().pipe(catchError(() => of([] as Category[]))),
      newest: this.api.products({ sort: 'newest', pageSize: 12 }).pipe(
        map(page => page.items),
        catchError(() => of([] as ProductSummary[])),
      ),
    });
  }

  /** The collections come with the store (StoreConfig); only works that are available now. */
  private gallery(): Observable<HomeData> {
    return this.api.products({ sort: 'newest', available: true, pageSize: 12 }).pipe(
      map(page => ({ categories: this.config.categories(), newest: page.items })),
      catchError(() => of<HomeData>({ categories: this.config.categories(), newest: [] })),
    );
  }
}
