import type { ParamMap, Params } from '@angular/router';
import type { ProductFacets } from '../../core/api/types';
import type { ProductQuery } from '../../core/api/storefront-api';

/**
 * The collection filters sidebar's choices (loom21 docs/MARKET_PLAN.md, M4), kept in the page's URL so a filtered page is
 * rendered on the server and can be shared: ?priceMin=&priceMax=&available=1&brand=a,b&f.size=S,M (and on /search,
 * category=). A comma inside a value is escaped (joinValues). A form submitted without JavaScript repeats a name (brand=a&brand=b); both forms read the same.
 */
export interface CatalogFilters {
  /** /search only: a category's slug (a collection page has its category in the path). */
  category: string | null;
  priceMin: number | null;
  priceMax: number | null;
  available: boolean;
  /** Brand slugs. */
  brands: string[];
  /** A filterable field's name → its chosen values. */
  fields: Record<string, string[]>;
}

export const NO_FILTERS: CatalogFilters = { category: null, priceMin: null, priceMax: null, available: false, brands: [], fields: {} };

/** The query parameters the filters own (with page, which every change resets); f.<field> too. */
const OWN = ['category', 'priceMin', 'priceMax', 'available', 'brand', 'page'];
export const isFilterParam = (key: string) => OWN.includes(key) || key.startsWith('f.');

const MAX_VALUES = 20;
/** A field's name as Loom21 takes it: anything without spaces, in any alphabet (цвят), up to 100 characters. */
const FIELD_NAME = /^\S{1,100}$/;

/**
 * A list filter's values as one parameter, in the page's address and for the API alike (loom21 docs/STOREFRONT_API.md,
 * Filters and facets): separated by commas, a comma inside a value written \, and a backslash \\. A backslash that can't be
 * misread (S\M) stays single: it means the same, also to an API from before the escapes. splitValues is the reverse.
 */
export const joinValues = (values: readonly string[]) => values.map(v => v.replace(/,|\\(?=[\\,]|$)/g, '\\$&')).join(',');

/** The values of a parameter joinValues wrote; without escapes, split at every comma (older links: paper,linen). */
export function splitValues(text: string): string[] {
  const values = [''];
  for (const [part] of text.matchAll(/\\[\\,]|[^]/g)) {
    if (part === ',') values.push('');
    else values[values.length - 1] += part.length === 2 ? part[1] : part;
  }
  return values;
}

function list(values: string[]): string[] {
  const out: string[] = [];
  for (const v of values.flatMap(splitValues)) {
    const value = v.trim().slice(0, 100);
    if (value && !out.includes(value) && out.length < MAX_VALUES) out.push(value);
  }
  return out;
}

function price(value: string | null): number | null {
  if (value === null || value.trim() === '') return null;
  const n = Number(value.replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

/** The filters in a URL's query; anything unreadable is left out (a bad price is no bound, never an API error). */
export function readFilters(query: ParamMap, withCategory = false): CatalogFilters {
  let priceMin = price(query.get('priceMin'));
  let priceMax = price(query.get('priceMax'));
  if (priceMin !== null && priceMax !== null && priceMax < priceMin) [priceMin, priceMax] = [priceMax, priceMin];
  const fields: Record<string, string[]> = {};
  for (const key of query.keys) {
    const name = key.slice(2);
    if (!key.startsWith('f.') || !FIELD_NAME.test(name)) continue;
    const values = list(query.getAll(key));
    if (values.length) fields[name] = values;
  }
  const category = withCategory ? (query.get('category') ?? '').trim().slice(0, 100) || null : null;
  return { category, priceMin, priceMax, available: query.get('available') === '1', brands: list(query.getAll('brand')), fields };
}

/** How many filters are chosen: each value, the price range once, availability once (the "Filters (n)" button). */
export function filterCount(f: CatalogFilters): number {
  return (
    (f.category ? 1 : 0) +
    (f.priceMin !== null || f.priceMax !== null ? 1 : 0) +
    (f.available ? 1 : 0) +
    f.brands.length +
    Object.values(f.fields).reduce((n, v) => n + v.length, 0)
  );
}

export const isFiltered = (f: CatalogFilters) => filterCount(f) > 0;

/** The filters as the API's parameters (GET /products and /products/facets). */
export function filterQuery(f: CatalogFilters): Partial<ProductQuery> {
  return {
    ...(f.category ? { category: f.category } : {}),
    ...(f.priceMin !== null ? { priceMin: f.priceMin } : {}),
    ...(f.priceMax !== null ? { priceMax: f.priceMax } : {}),
    ...(f.available ? { available: true } : {}),
    ...(f.brands.length ? { brand: joinValues(f.brands) } : {}),
    ...(Object.keys(f.fields).length ? { fields: Object.fromEntries(Object.entries(f.fields).map(([k, v]) => [k, joinValues(v)])) } : {}),
  };
}

/**
 * The query parameters for `f`, merged over `current`: every parameter the filters own is replaced (null removes it)
 * and the page goes back to 1; anything else (q, sort, preview) stays.
 */
export function filterParams(f: CatalogFilters, current: Params = {}): Params {
  const params: Params = {};
  for (const key of Object.keys(current)) if (isFilterParam(key)) params[key] = null;
  params['category'] = f.category;
  params['priceMin'] = f.priceMin;
  params['priceMax'] = f.priceMax;
  params['available'] = f.available ? 1 : null;
  params['brand'] = f.brands.length ? joinValues(f.brands) : null;
  for (const [name, values] of Object.entries(f.fields)) params[`f.${name}`] = values.length ? joinValues(values) : null;
  params['page'] = null;
  return params;
}

/** `f` with one value of a list filter turned on or off. */
export function toggled(f: CatalogFilters, kind: 'brand' | 'field', value: string, name = ''): CatalogFilters {
  const flip = (values: string[]) => (values.includes(value) ? values.filter(v => v !== value) : [...values, value]);
  if (kind === 'brand') return { ...f, brands: flip(f.brands) };
  const fields = { ...f.fields, [name]: flip(f.fields[name] ?? []) };
  if (!fields[name].length) delete fields[name];
  return { ...f, fields };
}

/** One active filter as a chip above the grid: its text and the filters without it. */
export interface FilterChip {
  key: string;
  label: string;
  without: CatalogFilters;
}

/** Words the chips need, in the store's language (the caller's I18n). */
export interface ChipTexts {
  available: string;
  price: (min: number | null, max: number | null) => string;
}

/** The active filters as chips, with names from the facets (a slug or field name shows as itself when it has none). */
export function filterChips(f: CatalogFilters, facets: ProductFacets | null, texts: ChipTexts): FilterChip[] {
  const chips: FilterChip[] = [];
  if (f.category) {
    const name = facets?.categories.find(c => c.slug === f.category)?.name ?? f.category;
    chips.push({ key: 'category', label: name, without: { ...f, category: null } });
  }
  if (f.priceMin !== null || f.priceMax !== null)
    chips.push({ key: 'price', label: texts.price(f.priceMin, f.priceMax), without: { ...f, priceMin: null, priceMax: null } });
  if (f.available) chips.push({ key: 'available', label: texts.available, without: { ...f, available: false } });
  for (const slug of f.brands) {
    const name = facets?.brands.find(b => b.slug === slug)?.name ?? slug;
    chips.push({ key: `brand:${slug}`, label: name, without: toggled(f, 'brand', slug) });
  }
  for (const [name, values] of Object.entries(f.fields)) {
    const label = facets?.fields.find(x => x.name === name)?.label ?? name;
    for (const value of values)
      chips.push({ key: `f.${name}:${value}`, label: `${label}: ${value}`, without: toggled(f, 'field', value, name) });
  }
  return chips;
}
