import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, map, of, startWith, switchMap, tap } from 'rxjs';
import { loadFailure } from '../../core/api/api-error';
import { ProductQuery, StorefrontApi } from '../../core/api/storefront-api';
import type { Category, Paged, ProductFacets, ProductSort, ProductSummary } from '../../core/api/types';
import { I18n, TPipe } from '../../core/i18n/i18n.service';
import { SeoService } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';
import { CollectionsBarComponent } from '../../shared/collections-bar.component';
import { FilteredCatalogComponent } from '../../shared/filters/filtered-catalog.component';
import { LoadFailedComponent } from '../../shared/load-failed.component';
import { NewestWorksComponent } from '../../shared/newest-works.component';
import { loadFiltered, pageOrLast } from './catalog-loader';
import { CatalogFilters, NO_FILTERS, isFiltered, readFilters } from './filters';
import { PAGE_SIZE, ProductListComponent, readPage, readPageSize, readSort } from './product-list.component';

interface State {
  q: string;
  sort: ProductSort;
  products: Paged<ProductSummary> | null;
  /** The sidebar's (M4): facets, the filters in the URL, busy while a new choice loads over the old list. */
  facets: ProductFacets | null;
  filters: CatalogFilters;
  busy: boolean;
  /** The products couldn't load: the "couldn't load" notice with a retry (status 503), never an empty page. */
  failed?: boolean;
}

/**
 * /search?q=: products whose name, category or description has the text (the API's search); no text lists them all.
 * Never indexed. A page past the last one shows the last. Gallery theme: the title block (centred, as on a collection), the collections bar, and soldLast: the
 * API puts work with stock first, then name matches, then the sort (design pass section 6, F2); a text nothing matches
 * gets the newest works. The collectionFilters
 * switch's sidebar (loom21 docs/MARKET_PLAN.md, M4): the filters (a category among them) in the URL, the facets with the
 * products, the old list kept while a new choice loads; a text nothing matches has no filters to offer, so links to all
 * products and the categories instead. The compact-search header shows its own field from 900px: there the page's goes
 * (narrower, the header has an icon, which without JavaScript leads to this form).
 */
@Component({
  selector: 'app-search-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet,
    RouterLink,
    TPipe,
    ProductListComponent,
    CollectionsBarComponent,
    FilteredCatalogComponent,
    LoadFailedComponent,
    NewestWorksComponent,
  ],
  template: `
    @let s = state();
    <div class="container" [class]="gallery() ? 'gpage' : 'section'">
      @if (gallery()) {
        <header class="title-block title-block--center">
          <p class="eyebrow">{{ (s.q ? 'search.title' : 'nav.shop') | t }}</p>
          <h1>{{ s.q ? ('search.results' | t: { q: s.q }) : ('home.allWork' | t) }}</h1>
        </header>
        <app-collections-bar />
      } @else {
        <h1>{{ s.q ? ('search.results' | t: { q: s.q }) : ('home.all' | t) }}</h1>
      }
      <form
        class="search search--page"
        [class.search--narrow]="headerSearch()"
        role="search"
        action="/search"
        method="get"
        data-testid="page-search"
      >
        <input
          type="search"
          name="q"
          [value]="s.q"
          [placeholder]="'search.placeholder' | t"
          [attr.aria-label]="'nav.search' | t"
          maxlength="100"
        />
        <button type="submit" class="button">{{ 'nav.search' | t }}</button>
      </form>
      @if (s.failed) {
        <app-load-failed />
      } @else if (sidebar()) {
        @if (s.products; as products) {
          @if (s.q && products.totalCount === 0 && !filtered(s.filters)) {
            <p class="muted" role="status">{{ 'search.none' | t: { q: s.q } }}</p>
            <ng-container [ngTemplateOutlet]="instead" />
          } @else {
            <app-filtered-catalog
              [facets]="s.facets"
              [filters]="s.filters"
              action="/search"
              categoryMode="param"
              [current]="s.filters.category"
              [busy]="s.busy"
              [total]="products.totalCount"
            >
              <app-product-list
                [paged]="products"
                [sort]="s.sort"
                [perPage]="true"
                [empty]="filtered(s.filters) ? 'filters.none' : 'catalog.empty'"
              />
            </app-filtered-catalog>
          }
        }
      } @else if (s.products; as products) {
        @if (s.q && products.totalCount === 0) {
          <p class="muted">{{ 'search.none' | t: { q: s.q } }}</p>
          @if (gallery()) {
            <app-newest-works testId="search-newest" />
          } @else {
            <ng-container [ngTemplateOutlet]="instead" />
          }
        } @else {
          <app-product-list [paged]="products" [sort]="s.sort" />
        }
      }
    </div>
    <ng-template #instead>
      <nav [attr.aria-label]="'nav.categories' | t" data-testid="search-instead">
        <ul class="chips">
          <li>
            <a class="chip" routerLink="/search">{{ 'home.all' | t }}</a>
          </li>
          @for (c of categories(); track c.id) {
            <li>
              <a class="chip" [routerLink]="['/c', c.slug]">{{ c.name }}</a>
            </li>
          }
        </ul>
      </nav>
    </ng-template>
  `,
  styles: `
    @media (min-width: 900px) {
      .search--narrow {
        display: none;
      }
    }
  `,
})
export class SearchPage {
  private readonly api = inject(StorefrontApi);
  private readonly seo = inject(SeoService);
  private readonly i18n = inject(I18n);
  private readonly config = inject(StoreConfig);
  readonly gallery = this.config.gallery;
  readonly sidebar = computed(() => !this.gallery() && this.config.layout().collectionFilters === 'sidebar');
  readonly headerSearch = computed(() => this.config.layout().header === 'compact-search');
  /** The default theme's config has no categories (nothing in its header lists them): asked for when a search finds nothing. */
  private readonly asked = signal<Category[]>([]);
  readonly categories = computed(() => (this.config.categories().length ? this.config.categories() : this.asked()));
  readonly filtered = isFiltered;
  /** The page shown last, kept on screen while the sidebar's next choice loads. */
  private last: State | null = null;

  readonly state = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(
      map(query => ({
        q: (query.get('q') ?? '').trim().slice(0, 100),
        sort: readSort(query.get('sort')),
        page: readPage(query.get('page')),
        pageSize: this.sidebar() ? readPageSize(query.get('pageSize')) : PAGE_SIZE,
        filters: this.sidebar() ? readFilters(query, true) : NO_FILTERS,
      })),
      tap(({ q }) =>
        this.seo.set({
          title: `${q ? this.i18n.t('search.results', { q }) : this.i18n.t(this.gallery() ? 'home.allWork' : 'home.all')} | ${this.config.store()?.name ?? ''}`,
          noindex: true,
        }),
      ),
      switchMap(({ q, sort, page, pageSize, filters }) =>
        this.list(q, sort, page, pageSize, filters).pipe(
          map((list): State => ({ q, sort, busy: false, ...list })),
          catchError(e => {
            loadFailure(e);
            return of<State>({ q, sort, products: null, facets: null, filters, busy: false, failed: true });
          }),
          startWith<State>(this.waiting(q, sort, filters)),
        ),
      ),
      tap(state => (this.last = state)),
    ),
    { initialValue: { q: '', sort: 'newest', products: null, facets: null, filters: NO_FILTERS, busy: false } as State },
  );

  /** The products; with the sidebar, its facets too (loadFiltered). */
  private list(q: string, sort: ProductSort, page: number, pageSize: number, filters: CatalogFilters) {
    if (this.sidebar()) return loadFiltered(this.api, { q, sort, page, pageSize }, filters);
    return pageOrLast(this.api, this.query(q, sort, page)).pipe(
      switchMap(products => (q && !products.totalCount && !this.gallery() ? this.askCategories().pipe(map(() => products)) : of(products))),
      map(products => ({ products, facets: null, filters })),
    );
  }

  private askCategories() {
    if (this.categories().length) return of(null);
    return this.api.categories().pipe(
      tap(categories => this.asked.set(categories)),
      catchError(() => of(null)),
    );
  }

  /** While loading: the sidebar keeps the same search's list on screen (busy), so the page doesn't jump; else nothing. */
  private waiting(q: string, sort: ProductSort, filters: CatalogFilters): State {
    const last = this.last;
    return this.sidebar() && last?.products && last.q === q
      ? { ...last, busy: true }
      : { q, sort, products: null, facets: null, filters, busy: false };
  }

  /** A gallery store lists sold work last; default stores ask exactly what they always have. */
  private query(q: string, sort: ProductSort, page: number): ProductQuery {
    const query: ProductQuery = { q, sort, page, pageSize: PAGE_SIZE };
    return this.gallery() ? { ...query, soldLast: true } : query;
  }
}
