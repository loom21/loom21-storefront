import { Observable, catchError, combineLatest, map, of, switchMap, throwError } from 'rxjs';
import { ApiError } from '../../core/api/api-error';
import type { ProductQuery, StorefrontApi } from '../../core/api/storefront-api';
import type { Paged, ProductFacets, ProductSummary } from '../../core/api/types';
import { CatalogFilters, filterQuery, isFiltered } from './filters';

export interface FilteredResult {
  products: Paged<ProductSummary>;
  /** null when the facets couldn't load: the list still shows, without the sidebar. */
  facets: ProductFacets | null;
  /** The filters the result was asked with (without brands and fields the API refused). */
  filters: CatalogFilters;
}

/**
 * A page of products; for one past the last (an old link, the list has shrunk since), the last one instead of an empty
 * page that says there are none.
 */
export function pageOrLast(api: StorefrontApi, query: ProductQuery): Observable<Paged<ProductSummary>> {
  return api.products(query).pipe(
    switchMap(products => {
      const last = Math.ceil(products.totalCount / Math.max(1, products.pageSize));
      return products.items.length || last < 1 || (query.page ?? 1) <= last ? of(products) : api.products({ ...query, page: last });
    }),
  );
}

/**
 * A filtered page's products and its facets, asked together with the same filters (loom21 docs/MARKET_PLAN.md, M4). A
 * brand or field the API refuses (422: the merchant stopped showing brands or a field is no longer a filter, in a link
 * shared before) is dropped and the page asked again, so an old link still opens. A page past the last one is the last
 * (pageOrLast), but for an unfiltered collection, which answers 404 to it.
 */
export function loadFiltered(api: StorefrontApi, base: ProductQuery, filters: CatalogFilters): Observable<FilteredResult> {
  const run = (f: CatalogFilters) => {
    const query = filterQuery(f);
    const { sort: _sort, soldLast: _soldLast, page: _page, pageSize: _pageSize, ...facetBase } = base;
    const products = { ...base, ...query };
    return combineLatest([
      base.category && !isFiltered(f) ? api.products(products) : pageOrLast(api, products),
      api.facets({ ...facetBase, ...query }).pipe(catchError(() => of(null))),
    ]).pipe(map(([products, facets]): FilteredResult => ({ products, facets, filters: f })));
  };
  return run(filters).pipe(
    catchError((e: unknown) =>
      ApiError.from(e).status === 422 && (filters.brands.length || Object.keys(filters.fields).length)
        ? run({ ...filters, brands: [], fields: {} })
        : throwError(() => e),
    ),
  );
}
