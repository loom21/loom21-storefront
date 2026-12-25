import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { Paged, ProductSort, ProductSummary } from '../../core/api/types';
import { I18n, TPipe } from '../../core/i18n/i18n.service';
import { StoreConfig } from '../../core/store/store-config';
import { ProductCardComponent } from '../../shared/product-card.component';

export const PAGE_SIZE = 24;
export const SORTS: ProductSort[] = ['newest', 'name', 'price_asc', 'price_desc'];

export function readSort(value: string | null): ProductSort {
  return (SORTS as string[]).includes(value ?? '') ? (value as ProductSort) : 'newest';
}

/** The products a page can show with the filters sidebar (market): 24, or 48 with ?pageSize=48. */
export const PAGE_SIZES = [24, 48] as const;

export function readPageSize(value: string | null): number {
  return value === '48' ? 48 : PAGE_SIZE;
}

/** Past any list's end, and still a number the API takes: a larger one is read as this, and answers 404 like it. */
const MAX_PAGE = 100_000;

export function readPage(value: string | null): number {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 1 ? Math.min(n, MAX_PAGE) : 1;
}

/**
 * A page of products with its sort and pager; both keep the other query parameters (q, available) as they are. Content
 * put inside it (the gallery's Available-only toggle) goes in the bar next to the count.
 */
@Component({
  selector: 'app-product-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe, ProductCardComponent],
  template: `
    @let p = paged();
    <div class="list-bar">
      <span class="muted" data-testid="count">{{ count() }}</span>
      <ng-content />
      @if (perPage()) {
        <label class="sort">
          {{ 'catalog.perPage' | t }}
          <select (change)="setPageSize($any($event.target).value)" data-testid="per-page">
            @for (n of pageSizes; track n) {
              <option [value]="n" [selected]="n === p.pageSize">{{ n }}</option>
            }
          </select>
        </label>
      }
      <label class="sort">
        {{ 'catalog.sort' | t }}
        <select [value]="sort()" (change)="setSort($any($event.target).value)" data-testid="sort">
          @for (s of sorts; track s) {
            <option [value]="s" [selected]="s === sort()">{{ 'catalog.sort.' + s | t }}</option>
          }
        </select>
      </label>
    </div>
    @if (p.items.length) {
      <div [class]="gallery() ? 'ggrid' : gridClass()">
        @for (item of p.items; track item.id; let i = $index) {
          <app-product-card [product]="item" [eager]="i < 4" />
        }
      </div>
    } @else {
      <p class="muted" data-testid="list-empty">{{ empty() | t }}</p>
    }
    @if (pages() > 1) {
      <nav class="pager" [attr.aria-label]="'catalog.pages' | t">
        @if (p.page > 1) {
          <a [routerLink]="[]" [queryParams]="{ page: p.page - 1 === 1 ? null : p.page - 1 }" queryParamsHandling="merge" rel="prev"
            >← {{ 'catalog.prev' | t }}</a
          >
        }
        <span>{{ 'catalog.page' | t: { page: p.page, pages: pages() } }}</span>
        @if (p.page < pages()) {
          <a [routerLink]="[]" [queryParams]="{ page: p.page + 1 }" queryParamsHandling="merge" rel="next">{{ 'catalog.next' | t }} →</a>
        }
      </nav>
    }
  `,
})
export class ProductListComponent {
  readonly paged = input.required<Paged<ProductSummary>>();
  readonly sort = input<ProductSort>('newest');
  /** What an empty page says: no products yet, or (filtered) none match the filters. */
  readonly empty = input<'catalog.empty' | 'filters.none'>('catalog.empty');
  /** The 24 / 48 per page choice (with the filters sidebar), kept in the URL as ?pageSize=48. */
  readonly perPage = input(false);
  readonly pageSizes = PAGE_SIZES;
  readonly gallery = inject(StoreConfig).gallery;
  readonly gridClass = inject(StoreConfig).gridClass;
  private readonly i18n = inject(I18n);
  /** "37 products", in the gallery theme "37 works", in the plural form the count needs: "1 творба", "37 творби". */
  readonly count = computed(() => {
    const n = this.paged().totalCount;
    return this.gallery() ? this.i18n.plural('gallery.count', n) : this.i18n.plural('catalog.count', n);
  });

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly sorts = SORTS;
  readonly pages = computed(() => Math.max(1, Math.ceil(this.paged().totalCount / Math.max(1, this.paged().pageSize))));

  setPageSize(size: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { pageSize: size === '48' ? 48 : null, page: null },
      queryParamsHandling: 'merge',
    });
  }

  setSort(sort: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { sort: sort === 'newest' ? null : sort, page: null },
      queryParamsHandling: 'merge',
    });
  }
}
