import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, computed, input, output, viewChildren } from '@angular/core';
import { convertToParamMap, Params, RouterLink } from '@angular/router';
import type { FacetField, ProductFacets } from '../../core/api/types';
import { TPipe } from '../../core/i18n/i18n.service';
import { CatalogFilters, filterParams, joinValues, readFilters, toggled } from '../../features/catalog/filters';

/** A filterable field's values: the first 6 shown, the rest behind "Show more" (open when one of them is chosen). */
const SHOWN = 6;

/**
 * The collection filters' form (loom21 docs/MARKET_PLAN.md, M4), in the sidebar and in the phone's bottom sheet: categories
 * with counts, a price range applied with its button, availability, brands (while the store shows them) and each
 * filterable field as checkboxes with counts. It is a plain GET form to the page itself, so without JavaScript any
 * submit button applies every choice and the server renders the result. With JavaScript a checkbox applies at once and
 * the form's submit (the price's Apply) is read the same way the server would read it; the page navigates in the app.
 */
@Component({
  selector: 'app-collection-filters',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe, NgTemplateOutlet],
  template: `
    @let fc = facets();
    @let f = filters();
    @let p = idPrefix();
    <form class="cf" [attr.action]="action()" method="get" (submit)="submit($event)" [attr.data-testid]="'filters-' + p">
      @for (h of hidden(); track h.name) {
        <input type="hidden" [name]="h.name" [value]="h.value" />
      }
      @if (fc.categories.length) {
        <section class="cf__group" [attr.aria-labelledby]="p + '-cat'">
          <h3 class="cf__title" [id]="p + '-cat'">{{ 'filters.categories' | t }}</h3>
          <ul class="cf__links">
            @if (categoryMode() === 'param') {
              <li>
                <a [routerLink]="[]" [queryParams]="categoryParams(null)" [attr.aria-current]="current() ? null : 'true'">{{
                  'filters.allCategories' | t
                }}</a>
              </li>
            }
            @for (c of fc.categories; track c.slug) {
              <li>
                @if (categoryMode() === 'param') {
                  <a [routerLink]="[]" [queryParams]="categoryParams(c.slug)" [attr.aria-current]="current() === c.slug ? 'true' : null"
                    >{{ c.name }} <span class="cf__count">({{ c.count }})</span></a
                  >
                } @else {
                  <a
                    [routerLink]="['/c', c.slug]"
                    [queryParams]="categoryParams(null)"
                    [attr.aria-current]="current() === c.slug ? 'page' : null"
                    >{{ c.name }} <span class="cf__count">({{ c.count }})</span></a
                  >
                }
              </li>
            }
          </ul>
        </section>
      }
      <fieldset class="cf__group">
        <legend class="cf__title">{{ 'filters.price' | t }}</legend>
        <div class="cf__price">
          <label
            >{{ 'filters.priceFrom' | t }}
            <input
              #price
              type="number"
              name="priceMin"
              min="0"
              step="0.01"
              inputmode="decimal"
              [value]="f.priceMin ?? ''"
              [placeholder]="floor()"
            />
          </label>
          <label
            >{{ 'filters.priceTo' | t }}
            <input
              #price
              type="number"
              name="priceMax"
              min="0"
              step="0.01"
              inputmode="decimal"
              [value]="f.priceMax ?? ''"
              [placeholder]="ceil()"
            />
          </label>
          <button type="submit" class="button cf__apply" [attr.data-testid]="'price-apply-' + p">{{ 'filters.apply' | t }}</button>
        </div>
      </fieldset>
      <fieldset class="cf__group">
        <legend class="cf__title">{{ 'filters.availability' | t }}</legend>
        <label class="cf__check">
          <input type="checkbox" name="available" value="1" [checked]="f.available" (change)="change({ ...f, available: !f.available })" />
          {{ 'filters.inStock' | t }} <span class="cf__count">({{ fc.availability.inStock }})</span>
        </label>
      </fieldset>
      @if (fc.brands.length) {
        <fieldset class="cf__group">
          <legend class="cf__title">{{ 'filters.brands' | t }}</legend>
          @for (b of fc.brands; track b.slug) {
            <label class="cf__check">
              <input
                type="checkbox"
                name="brand"
                [value]="formValue(b.slug)"
                [checked]="f.brands.includes(b.slug)"
                (change)="change(toggle(f, 'brand', b.slug))"
              />
              {{ b.name }} <span class="cf__count">({{ b.count }})</span>
            </label>
          }
        </fieldset>
      }
      @for (field of fc.fields; track field.name) {
        <fieldset class="cf__group" [attr.data-testid]="'filter-field-' + field.name">
          <legend class="cf__title">{{ field.label }}</legend>
          @for (v of field.values.slice(0, shown); track v.value) {
            <ng-container *ngTemplateOutlet="value; context: { field, v }" />
          }
          @if (field.values.length > shown) {
            <details class="cf__more" [open]="moreOpen(field)">
              <summary>{{ 'filters.showMore' | t: { n: field.values.length - shown } }}</summary>
              @for (v of field.values.slice(shown); track v.value) {
                <ng-container *ngTemplateOutlet="value; context: { field, v }" />
              }
            </details>
          }
        </fieldset>
      }
      @if (!interactive()) {
        <button type="submit" class="button button--primary button--wide">{{ 'filters.show' | t }}</button>
      }
    </form>
    <ng-template #value let-field="field" let-v="v">
      <label class="cf__check">
        <input
          type="checkbox"
          [name]="'f.' + field.name"
          [value]="formValue(v.value)"
          [checked]="filters().fields[field.name]?.includes(v.value)"
          (change)="change(toggle(filters(), 'field', v.value, field.name))"
        />
        {{ v.value }} <span class="cf__count">({{ v.count }})</span>
      </label>
    </ng-template>
  `,
  styles: `
    .cf__group {
      margin: 0 0 20px;
      padding: 0;
      border: 0;
      min-width: 0;
    }
    .cf__title {
      margin: 0 0 8px;
      padding: 0;
      font-size: 0.95rem;
      font-weight: 600;
    }
    .cf__links {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .cf__links a {
      display: block;
      padding: 4px 0;
      color: var(--fg);
      text-decoration: none;
    }
    .cf__links a:hover,
    .cf__links a[aria-current] {
      text-decoration: underline;
    }
    .cf__links a[aria-current] {
      font-weight: 600;
    }
    .cf__count {
      color: var(--muted);
      font-size: 0.875em;
    }
    .cf__check {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 32px;
      cursor: pointer;
    }
    .cf__check input {
      width: 18px;
      height: 18px;
      margin: 0;
      accent-color: var(--accent);
    }
    .cf__price {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .cf__price label {
      display: grid;
      gap: 2px;
      font-size: 0.875rem;
      color: var(--muted);
    }
    .cf__price input {
      width: 100%;
      min-height: 40px;
      padding: 6px 8px;
      border: 1px solid var(--border);
      border-radius: 6px;
      background: var(--bg);
      color: var(--fg);
      font: inherit;
    }
    .cf__apply {
      grid-column: 1 / -1;
      min-height: 40px;
    }
    .cf__more summary {
      padding: 4px 0;
      color: var(--accent-ink, var(--accent));
      cursor: pointer;
    }
    :is(a, input, summary, button):focus-visible {
      outline: 2px solid var(--focus-ring, var(--accent));
      outline-offset: 2px;
    }
  `,
})
export class CollectionFiltersComponent {
  readonly facets = input.required<ProductFacets>();
  readonly filters = input.required<CatalogFilters>();
  /** Makes the ids unique when the form is on the page twice (sidebar and sheet). */
  readonly idPrefix = input.required<string>();
  /** The page the form submits to without JavaScript: /c/<slug> or /search. */
  readonly action = input.required<string>();
  /** The page's other query parameters (q, sort, preview), kept by a submit. */
  readonly keep = input<Params>({});
  /** path: categories link to their pages (/c/<slug>); param: they set ?category= (/search). */
  readonly categoryMode = input<'path' | 'param'>('path');
  readonly current = input<string | null>(null);
  /** With JavaScript (after hydration): no "Show results" button, checkboxes apply at once. */
  readonly interactive = input(false);
  /** The filters chosen, for the page to navigate to. */
  readonly apply = output<CatalogFilters>();

  private readonly prices = viewChildren<ElementRef<HTMLInputElement>>('price');
  readonly shown = SHOWN;
  readonly toggle = toggled;
  /** A checkbox's value as the form submits it: escaped, since readFilters splits each one at its commas. */
  readonly formValue = (value: string) => joinValues([value]);
  /** The kept parameters, and on /search the chosen category (it has no field of its own). */
  readonly hidden = computed(() =>
    Object.entries({ ...this.keep(), ...(this.withCategory() ? { category: this.filters().category } : {}) })
      .filter(([, value]) => value !== null && value !== undefined && value !== '')
      .map(([name, value]) => ({ name, value: String(value) })),
  );
  readonly floor = computed(() => (this.facets().price.min === null ? '' : String(Math.floor(this.facets().price.min!))));
  readonly ceil = computed(() => (this.facets().price.max === null ? '' : String(Math.ceil(this.facets().price.max!))));

  private readonly withCategory = computed(() => this.categoryMode() === 'param');

  /** A category link's query: the other filters and parameters kept, the page back to 1. */
  categoryParams(slug: string | null): Params {
    return { ...this.keep(), ...filterParams({ ...this.filters(), category: this.withCategory() ? slug : null }) };
  }

  moreOpen(field: FacetField): boolean {
    const chosen = this.filters().fields[field.name] ?? [];
    return field.values.slice(SHOWN).some(v => chosen.includes(v.value));
  }

  /** Empties the price fields: one typed but not applied isn't in the filters, so clearing those leaves it there. */
  clearPrices(): void {
    for (const input of this.prices()) input.nativeElement.value = '';
  }

  /** A checkbox applies at once, with the prices as they stand in their fields: one typed but not applied counts too. */
  change(filters: CatalogFilters): void {
    const typed = Object.fromEntries(this.prices().map(({ nativeElement: input }) => [input.name, input.value]));
    const { priceMin, priceMax } = readFilters(convertToParamMap(typed));
    this.apply.emit({ ...filters, priceMin, priceMax });
  }

  /** The form as the server would read it (readFilters over its fields), so JavaScript and a plain submit agree. */
  submit(event: Event): void {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const params: Record<string, string[]> = {};
    data.forEach((value, key) => (params[key] ??= []).push(String(value)));
    this.apply.emit(readFilters(convertToParamMap(params), this.withCategory()));
  }
}
