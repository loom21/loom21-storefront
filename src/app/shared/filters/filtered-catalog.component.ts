import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Params, Router } from '@angular/router';
import type { ProductFacets } from '../../core/api/types';
import { formatFiat } from '../../core/format';
import { I18n, PluralPipe, TPipe } from '../../core/i18n/i18n.service';
import { StoreConfig } from '../../core/store/store-config';
import { CatalogFilters, NO_FILTERS, filterChips, filterCount, filterParams, isFilterParam } from '../../features/catalog/filters';
import { CollectionFiltersComponent } from './collection-filters.component';

/**
 * The collectionFilters switch's sidebar (loom21 docs/MARKET_PLAN.md, M4) around a page's product list (projected): at
 * 1024px and wider the filters in a left sidebar; narrower, a "Filters (n)" button that opens them in a bottom sheet
 * (<dialog>, focus back on the button when it closes) with "Show N products" and "Clear". The active filters are chips
 * above the list, each with ×, and "Clear all". Every control is a link or a GET form, so the server renders any
 * filtered page and it works without JavaScript (on a phone the filters then sit above the list); with JavaScript a
 * change navigates in the app with scroll: 'manual', so the page stays where it is.
 */
@Component({
  selector: 'app-filtered-catalog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, PluralPipe, CollectionFiltersComponent],
  template: `
    @let fc = facets();
    <div class="fcat" [class.fcat--js]="ready()" data-testid="filtered-catalog">
      @if (fc) {
        <aside class="fcat__side" aria-labelledby="filters-side-title" data-testid="filters-sidebar">
          <h2 class="fcat__heading" id="filters-side-title">{{ 'filters.title' | t }}</h2>
          <app-collection-filters
            idPrefix="fs"
            [facets]="fc"
            [filters]="filters()"
            [action]="action()"
            [keep]="keep()"
            [categoryMode]="categoryMode()"
            [current]="current()"
            [interactive]="ready()"
            (apply)="go($event)"
          />
        </aside>
      }
      <div class="fcat__main" #main tabindex="-1" [attr.aria-busy]="busy()">
        @if (ready() && fc) {
          <button
            #opener
            type="button"
            class="button fcat__open"
            aria-haspopup="dialog"
            [attr.aria-expanded]="sheetOpen()"
            (click)="openSheet()"
            data-testid="filters-open"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path fill="currentColor" d="M3 5h18v2H3V5Zm4 6h10v2H7v-2Zm3 6h4v2h-4v-2Z" />
            </svg>
            {{ count() ? ('filters.button' | t: { n: count() }) : ('filters.title' | t) }}
          </button>
        }
        @if (chips().length) {
          <div class="fcat__chips">
            <ul class="chips" [attr.aria-label]="'filters.active' | t" data-testid="filter-chips">
              @for (c of chips(); track c.key) {
                <li>
                  <a
                    class="chip fcat__chip"
                    [href]="href(c.without)"
                    (click)="follow($event, c.without)"
                    [attr.aria-label]="'filters.remove' | t: { name: c.label }"
                    >{{ c.label }} <span aria-hidden="true">×</span></a
                  >
                </li>
              }
            </ul>
            <a class="fcat__clear" [href]="href(none())" (click)="follow($event, none())" data-testid="clear-all">{{
              'filters.clearAll' | t
            }}</a>
          </div>
        }
        <p class="visually-hidden" role="status">{{ total() === null ? '' : ('catalog.count' | plural: total()!) }}</p>
        <ng-content />
      </div>
    </div>
    @if (ready() && fc) {
      <dialog
        #sheet
        class="fsheet"
        aria-labelledby="filters-sheet-title"
        (close)="sheetClosed()"
        (click)="backdrop($event)"
        data-testid="filters-sheet"
      >
        @if (sheetOpen()) {
          <div class="fsheet__head">
            <h2 class="fcat__heading" id="filters-sheet-title">{{ 'filters.title' | t }}</h2>
            <button type="button" class="fsheet__x" [attr.aria-label]="'btc.close' | t" (click)="closeSheet()">×</button>
          </div>
          <div class="fsheet__body">
            <app-collection-filters
              idPrefix="fm"
              [facets]="fc"
              [filters]="filters()"
              [action]="action()"
              [keep]="keep()"
              [categoryMode]="categoryMode()"
              [current]="current()"
              [interactive]="true"
              (apply)="go($event)"
            />
          </div>
          <div class="fsheet__foot">
            <button type="button" class="button" (click)="go(none())" data-testid="sheet-clear">{{ 'filters.clear' | t }}</button>
            <button type="button" class="button button--primary" (click)="closeSheet()" data-testid="sheet-show">
              {{ showN() }}
            </button>
          </div>
        }
      </dialog>
    }
  `,
  styles: `
    .fcat {
      display: grid;
      gap: var(--gap);
    }
    .fcat__main {
      min-width: 0;
      outline: none;
    }
    .fcat__main[aria-busy='true'] {
      opacity: 0.6;
      transition: opacity 0.2s 0.15s;
    }
    .fcat__heading {
      margin: 0 0 12px;
      font-size: 1.1rem;
    }
    .fcat__open {
      margin-bottom: 12px;
    }
    .fcat--js .fcat__side {
      display: none;
    }
    @media (min-width: 1024px) {
      .fcat {
        grid-template-columns: 240px minmax(0, 1fr);
        gap: 32px;
        align-items: start;
      }
      .fcat .fcat__side {
        display: block;
        position: sticky;
        top: 88px;
        max-height: calc(100vh - 104px);
        overflow-y: auto;
        padding-right: 4px;
        /* A soft edge where there is more to scroll to: it stays with the box, and the two covers scroll away with the ends. */
        --edge: color-mix(in srgb, var(--fg) 22%, transparent);
        background:
          linear-gradient(var(--bg) 50%, transparent) top / 100% 32px local no-repeat,
          linear-gradient(transparent, var(--bg) 50%) bottom / 100% 32px local no-repeat,
          linear-gradient(var(--edge), transparent) top / 100% 12px scroll no-repeat,
          linear-gradient(transparent, var(--edge)) bottom / 100% 12px scroll no-repeat;
      }
      .fcat__open {
        display: none;
      }
    }
    .fcat__chips {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 16px;
      margin-bottom: 12px;
    }
    .fcat__chip {
      padding: 4px 12px;
      font-size: 0.875rem;
    }
    .fcat__clear {
      color: var(--accent-ink, var(--accent));
      font-size: 0.875rem;
    }
    .fsheet {
      position: fixed;
      inset: auto 0 0;
      width: 100%;
      max-width: 100%;
      max-height: 85vh;
      margin: 0;
      padding: 0;
      border: 0;
      border-radius: 16px 16px 0 0;
      background: var(--bg);
      color: var(--fg);
      flex-direction: column;
    }
    .fsheet[open] {
      display: flex;
    }
    .fsheet::backdrop {
      background: rgb(0 0 0 / 0.45);
    }
    .fsheet__head,
    .fsheet__foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 16px;
    }
    .fsheet__head {
      border-bottom: 1px solid var(--border);
    }
    .fsheet__head .fcat__heading {
      margin: 0;
    }
    .fsheet__x {
      width: 44px;
      height: 44px;
      border: 0;
      background: none;
      color: inherit;
      font-size: 1.75rem;
      cursor: pointer;
    }
    .fsheet__body {
      flex: 1;
      overflow-y: auto;
      padding: 16px;
    }
    .fsheet__foot {
      border-top: 1px solid var(--border);
    }
    .fsheet__foot .button--primary {
      flex: 1;
    }
    :is(a, button):focus-visible {
      outline: 2px solid var(--focus-ring, var(--accent));
      outline-offset: 2px;
    }
  `,
})
export class FilteredCatalogComponent {
  readonly facets = input.required<ProductFacets | null>();
  readonly filters = input.required<CatalogFilters>();
  /** The page's path, for the plain links and the form: /c/<slug> or /search. */
  readonly action = input.required<string>();
  readonly categoryMode = input<'path' | 'param'>('path');
  readonly current = input<string | null>(null);
  /** The list is being reloaded for a new choice: the old one stays, dimmed. */
  readonly busy = input(false);
  /** The products the filters leave (from GET /products), for the screen reader's status line. */
  readonly total = input<number | null>(null);

  private readonly injector = inject(Injector);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly i18n = inject(I18n);
  private readonly config = inject(StoreConfig);
  private readonly sheet = viewChild<ElementRef<HTMLDialogElement>>('sheet');
  private readonly main = viewChild<ElementRef<HTMLElement>>('main');
  private readonly opener = viewChild<ElementRef<HTMLButtonElement>>('opener');

  private readonly forms = viewChildren(CollectionFiltersComponent);

  /** After hydration: the sheet and the instant checkboxes need JavaScript. */
  readonly ready = signal(false);
  readonly sheetOpen = signal(false);
  readonly count = computed(() => filterCount(this.filters()));
  readonly none = computed<CatalogFilters>(() => NO_FILTERS);
  /** The sheet's "Show N products": the choices apply as they are made, so N is the list's count behind the sheet. */
  readonly showN = computed(() => this.i18n.plural('filters.showN', this.total() ?? this.facets()?.total ?? 0));
  /** The query parameters that aren't filters (q, sort, preview): kept by every change. */
  private readonly query = toSignal(this.route.queryParams, { initialValue: this.route.snapshot.queryParams });
  readonly keep = computed<Params>(() => Object.fromEntries(Object.entries(this.query()).filter(([key]) => !isFilterParam(key))));
  readonly chips = computed(() =>
    filterChips(this.filters(), this.facets(), {
      available: this.i18n.t('filters.inStock'),
      price: (min, max) =>
        min !== null && max !== null
          ? `${this.money(min)} – ${this.money(max)}`
          : min !== null
            ? this.i18n.t('filters.priceMin', { price: this.money(min) })
            : this.i18n.t('filters.priceMax', { price: this.money(max ?? 0) }),
    }),
  );

  /** A price bound as typed: already as shown (with VAT), in the store's currency. */
  private money(amount: number): string {
    return formatFiat(amount, this.config.store()?.currency ?? 'EUR', this.i18n.locale);
  }

  constructor() {
    afterNextRender(() => this.ready.set(true));
  }

  private params(filters: CatalogFilters): Params {
    return filterParams(filters, this.route.snapshot.queryParams);
  }

  /** The address of the page with `filters`, for a link that works without JavaScript. */
  href(filters: CatalogFilters): string {
    return this.router.serializeUrl(
      this.router.createUrlTree([], { relativeTo: this.route, queryParams: this.params(filters), queryParamsHandling: 'merge' }),
    );
  }

  /** A chip or Clear all with JavaScript: navigate in the app, the page staying where it is. */
  follow(event: MouseEvent, filters: CatalogFilters): void {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    this.go(filters);
    // The chip is gone: the focus goes to the list (its status line says how many products are left).
    this.main()?.nativeElement.focus({ preventScroll: true });
  }

  go(filters: CatalogFilters): void {
    if (filters === this.none()) for (const form of this.forms()) form.clearPrices();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: this.params(filters),
      queryParamsHandling: 'merge',
      scroll: 'manual',
    });
  }

  openSheet(): void {
    this.sheetOpen.set(true);
    // After the sheet's content has rendered, so showModal focuses its first control (the close button).
    afterNextRender({ write: () => this.sheet()?.nativeElement.showModal() }, { injector: this.injector });
  }

  closeSheet(): void {
    this.sheet()?.nativeElement.close();
  }

  /** Closed by its buttons, Escape or the backdrop: the focus goes back to "Filters (n)". */
  sheetClosed(): void {
    this.sheetOpen.set(false);
    this.opener()?.nativeElement.focus();
  }

  /** A click on the backdrop (the dialog element itself, outside its content) closes the sheet. */
  backdrop(event: MouseEvent): void {
    if (event.target === this.sheet()?.nativeElement) this.closeSheet();
  }
}
