import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, combineLatest, map, of, startWith, switchMap, tap } from 'rxjs';
import { loadFailure } from '../../core/api/api-error';
import { ProductQuery, StorefrontApi } from '../../core/api/storefront-api';
import type { Category, Paged, ProductFacets, ProductSort, ProductSummary } from '../../core/api/types';
import { responseStatus } from '../../core/http-status';
import { I18n, TPipe } from '../../core/i18n/i18n.service';
import { SeoService } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';
import { CollectionsBarComponent } from '../../shared/collections-bar.component';
import { LoadFailedComponent } from '../../shared/load-failed.component';
import { SectionHeadingComponent } from '../../shared/section-heading.component';
import { FilteredCatalogComponent } from '../../shared/filters/filtered-catalog.component';
import { NotFoundPage } from '../not-found/not-found.page';
import { loadFiltered } from './catalog-loader';
import { CatalogFilters, NO_FILTERS, isFiltered, readFilters } from './filters';
import { PAGE_SIZE, ProductListComponent, readPage, readPageSize, readSort } from './product-list.component';

/** How many of its products a collection's description names. */
const DESCRIBED_PRODUCTS = 5;

type State =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'failed' }
  | {
      kind: 'ready';
      category: Category;
      products: Paged<ProductSummary>;
      sort: ProductSort;
      available: boolean;
      /** The sidebar's (M4): its facets, the filters in the URL, and busy while a new choice loads over the old list. */
      facets: ProductFacets | null;
      filters: CatalogFilters;
      busy: boolean;
    };

/**
 * /c/:slug: one category's products, 24 a page, sorted. An unknown category is a 404, and so is a page
 * past the last one. Gallery theme: the title block,
 * the collections bar, a toolbar (count · Available only · sort), sold work after the rest; Available only is kept in
 * the URL (?available=1), so it's shareable and rendered on the server. The collectionFilters switch's sidebar (loom21
 * docs/MARKET_PLAN.md, M4): the filters in the URL too, the facets with the products, the old list kept (dimmed) while a
 * new choice loads, and a filtered page noindex,follow with its canonical on the unfiltered collection.
 */
@Component({
  selector: 'app-category-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    TPipe,
    ProductListComponent,
    CollectionsBarComponent,
    NotFoundPage,
    LoadFailedComponent,
    SectionHeadingComponent,
    FilteredCatalogComponent,
  ],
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
            <nav class="crumbs" [attr.aria-label]="'nav.breadcrumb' | t">
              <a routerLink="/">{{ 'nav.home' | t }}</a> / <span aria-current="page">{{ s.category.name }}</span>
            </nav>
            <h1>{{ s.category.name }}</h1>
            @if (sidebar()) {
              <app-filtered-catalog
                [facets]="s.facets"
                [filters]="s.filters"
                [action]="'/c/' + s.category.slug"
                [current]="s.category.slug"
                [busy]="s.busy"
                [total]="s.products.totalCount"
              >
                <app-product-list
                  [paged]="s.products"
                  [sort]="s.sort"
                  [perPage]="true"
                  [empty]="filtered(s.filters) ? 'filters.none' : 'catalog.empty'"
                />
              </app-filtered-catalog>
            } @else {
              <app-product-list [paged]="s.products" [sort]="s.sort" />
            }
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
  private readonly i18n = inject(I18n);
  private readonly status = responseStatus();
  readonly gallery = this.config.gallery;
  /** The collection filters switch: toggle is "Available only" (gallery family), sidebar the filters sidebar (M4); chips has none yet. */
  readonly toggle = computed(() => this.config.layout().collectionFilters === 'toggle');
  readonly sidebar = computed(() => !this.gallery() && this.config.layout().collectionFilters === 'sidebar');
  readonly filtered = isFiltered;
  /** The page shown last, kept on screen while the sidebar's next choice loads. */
  private last: State = { kind: 'loading' };

  readonly state = toSignal(
    combineLatest([this.route.paramMap, this.route.queryParamMap]).pipe(
      map(([params, query]) => ({
        slug: params.get('slug') ?? '',
        page: readPage(query.get('page')),
        pageSize: this.sidebar() ? readPageSize(query.get('pageSize')) : PAGE_SIZE,
        sort: readSort(query.get('sort')),
        available: this.gallery() && this.toggle() && query.get('available') === '1',
        filters: this.sidebar() ? readFilters(query) : NO_FILTERS,
      })),
      switchMap(({ slug, page, pageSize, sort, available, filters }) =>
        combineLatest([this.api.categories(), this.list(slug, sort, page, pageSize, available, filters)]).pipe(
          map(([categories, list]): State => {
            const category = categories.find(c => c.slug === slug);
            // Not with filters on: that view is never indexed, and its sidebar is the way back.
            if (page > 1 && !list.products.items.length && !isFiltered(list.filters)) return { kind: 'missing' };
            return category ? { kind: 'ready', category, sort, available, busy: false, ...list } : { kind: 'missing' };
          }),
          catchError(e => of<State>(loadFailure(e))),
          tap(state => this.describe(state, slug, page, pageSize)),
          startWith<State>(this.waiting(slug)),
        ),
      ),
      tap(state => (this.last = state)),
    ),
    { initialValue: { kind: 'loading' } as State },
  );

  /** The products; with the sidebar, its facets too (loadFiltered). */
  private list(slug: string, sort: ProductSort, page: number, pageSize: number, available: boolean, filters: CatalogFilters) {
    if (this.sidebar()) return loadFiltered(this.api, { category: slug, sort, page, pageSize }, filters);
    return this.api.products(this.query(slug, sort, page, available)).pipe(map(products => ({ products, facets: null, filters })));
  }

  /** While loading: the sidebar keeps the same collection's page on screen (busy), so the page doesn't jump; else empty. */
  private waiting(slug: string): State {
    const last = this.last;
    return this.sidebar() && last.kind === 'ready' && last.category.slug === slug ? { ...last, busy: true } : { kind: 'loading' };
  }

  /** A gallery store always lists sold work last; default stores ask exactly what they always have. */
  private query(slug: string, sort: ProductSort, page: number, available: boolean): ProductQuery {
    const query: ProductQuery = { category: slug, sort, page, pageSize: PAGE_SIZE };
    return this.gallery() ? { ...query, soldLast: true, available } : query;
  }

  /** The collection's own description: what is in it, then the store's. An empty one has only the store's. */
  private description(name: string, store: string, products: ProductSummary[]): string {
    const about = this.config.store()?.seoDescription ?? '';
    if (!products.length) return about;
    const names = products.slice(0, DESCRIBED_PRODUCTS).map(p => p.name);
    return `${this.i18n.t('catalog.description', { name, store, products: names.join(', ') })} ${about}`;
  }

  private describe(state: State, slug: string, page: number, pageSize: number): void {
    if (state.kind === 'missing') {
      this.status(404);
      return;
    }
    if (state.kind !== 'ready') return;
    // A filtered view (sidebar): noindex,follow, its canonical the unfiltered collection.
    const filtered = this.sidebar() && isFiltered(state.filters);
    // At 48 a page, the canonical is the 24-a-page one that starts with the same product: page 2 is page 3 there.
    const canonical = Math.floor(((page - 1) * pageSize) / PAGE_SIZE) + 1;
    const store = this.config.store()?.name ?? '';
    this.seo.set({
      title: `${state.category.name} | ${store}`,
      description: this.description(state.category.name, store, state.products.items),
      path: filtered ? `/c/${slug}` : `/c/${slug}${canonical > 1 ? `?page=${canonical}` : ''}`,
      image: state.category.pictureUrl,
      filtered,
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
