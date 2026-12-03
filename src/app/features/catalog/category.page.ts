import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, combineLatest, map, of, startWith, switchMap, tap } from 'rxjs';
import { loadFailure } from '../../core/api/api-error';
import { ProductQuery, StorefrontApi } from '../../core/api/storefront-api';
import type { Category, Paged, ProductSort, ProductSummary } from '../../core/api/types';
import { responseStatus } from '../../core/http-status';
import { TPipe } from '../../core/i18n/i18n.service';
import { SeoService } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';
import { CollectionsBarComponent } from '../../shared/collections-bar.component';
import { LoadFailedComponent } from '../../shared/load-failed.component';
import { SectionHeadingComponent } from '../../shared/section-heading.component';
import { NotFoundPage } from '../not-found/not-found.page';
import { PAGE_SIZE, ProductListComponent, readPage, readSort } from './product-list.component';

type State =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'failed' }
  | { kind: 'ready'; category: Category; products: Paged<ProductSummary>; sort: ProductSort; available: boolean };

/**
 * /c/:slug: one category's products, 24 a page, sorted. An unknown category is a 404. Gallery theme: the title block,
 * the collections bar, a toolbar (count · Available only · sort), sold work after the rest; Available only is kept in
 * the URL (?available=1), so it's shareable and rendered on the server.
 */
@Component({
  selector: 'app-category-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe, ProductListComponent, CollectionsBarComponent, NotFoundPage, LoadFailedComponent, SectionHeadingComponent],
  template: `
    @let s = state();
    @switch (s.kind) {
      @case ('ready') {
        @if (gallery()) {
          <div class="container gpage">
            <header class="title-block title-block--center">
              <app-section-heading [level]="1" [heading]="s.category.name" [eyebrow]="'gallery.collection' | t" />
            </header>
            <app-collections-bar [current]="s.category.slug" />
            <app-product-list [paged]="s.products" [sort]="s.sort">
              @if (toggle()) {
                <a
                  class="toggle"
                  [class.is-on]="s.available"
                  [routerLink]="[]"
                  [queryParams]="{ available: s.available ? null : 1, page: null }"
                  queryParamsHandling="merge"
                  data-testid="available-only"
                  ><span class="toggle__box" aria-hidden="true"></span>{{ 'gallery.availableOnly' | t }}</a
                >
              }
            </app-product-list>
          </div>
        } @else {
          <div class="container section">
            <nav class="crumbs" aria-label="breadcrumb">
              <a routerLink="/">{{ 'nav.home' | t }}</a> / <span aria-current="page">{{ s.category.name }}</span>
            </nav>
            <h1>{{ s.category.name }}</h1>
            <app-product-list [paged]="s.products" [sort]="s.sort" />
          </div>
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
export class CategoryPage {
  private readonly api = inject(StorefrontApi);
  private readonly route = inject(ActivatedRoute);
  private readonly seo = inject(SeoService);
  private readonly config = inject(StoreConfig);
  private readonly status = responseStatus();
  readonly gallery = this.config.gallery;
  /** The collection filters switch: toggle is "Available only"; chips (and sidebar) aren't built yet, so no filter. */
  readonly toggle = computed(() => this.config.layout().collectionFilters === 'toggle');

  readonly state = toSignal(
    combineLatest([this.route.paramMap, this.route.queryParamMap]).pipe(
      map(([params, query]) => ({
        slug: params.get('slug') ?? '',
        page: readPage(query.get('page')),
        sort: readSort(query.get('sort')),
        available: this.gallery() && this.toggle() && query.get('available') === '1',
      })),
      switchMap(({ slug, page, sort, available }) =>
        combineLatest([this.api.categories(), this.api.products(this.query(slug, sort, page, available))]).pipe(
          map(([categories, products]): State => {
            const category = categories.find(c => c.slug === slug);
            return category ? { kind: 'ready', category, products, sort, available } : { kind: 'missing' };
          }),
          catchError(e => of<State>(loadFailure(e))),
          tap(state => this.describe(state, slug, page)),
          startWith<State>({ kind: 'loading' }),
        ),
      ),
    ),
    { initialValue: { kind: 'loading' } as State },
  );

  /** A gallery store always lists sold work last; default stores ask exactly what they always have. */
  private query(slug: string, sort: ProductSort, page: number, available: boolean): ProductQuery {
    const query: ProductQuery = { category: slug, sort, page, pageSize: PAGE_SIZE };
    return this.gallery() ? { ...query, soldLast: true, available } : query;
  }

  private describe(state: State, slug: string, page: number): void {
    if (state.kind === 'missing') {
      this.status(404);
      return;
    }
    if (state.kind !== 'ready') return;
    const store = this.config.store()?.name ?? '';
    this.seo.set({
      title: `${state.category.name} | ${store}`,
      description: this.config.store()?.seoDescription,
      path: `/c/${slug}${page > 1 ? `?page=${page}` : ''}`,
      image: state.category.pictureUrl,
    });
    this.seo.setJsonLd({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: store, item: this.config.baseUrl + '/' },
        { '@type': 'ListItem', position: 2, name: state.category.name, item: `${this.config.baseUrl}/c/${slug}` },
      ],
    });
  }
}
