import type { CustomField, PageSummary, PaymentMethodName, ProductSummary, Store } from './api/types';

export type Theme = 'default' | 'gallery';

/** The store's theme: only "gallery" changes the look; anything else, null or missing is the default. */
export function themeOf(store: Pick<Store, 'theme'> | null | undefined): Theme {
  return store?.theme === 'gallery' ? 'gallery' : 'default';
}

/** The tagline's lines (one per line break), at most 3, without empty ones. */
export function taglineLines(tagline: string | null | undefined): string[] {
  return (tagline ?? '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .slice(0, 3);
}

/**
 * The custom fields an artwork uses (docs/artist-website-plan.md 2.3), by name. The API returns only the public ones, so
 * a field the merchant keeps private (the series, by default) is simply missing.
 */
export const ARTWORK_FIELDS = {
  size: 'size_cm',
  year: 'year',
  originalCode: 'original_code',
  series: 'series',
  /** Yes on a piece made for the buyer (a wreath, a personalised card): no 14-day right of return. */
  madeToOrder: 'made_to_order',
} as const;

export interface ArtworkFields {
  /** "30×40" (centimetres), or null. */
  size: string | null;
  year: string | null;
  /** On a print: the original's product code. */
  originalCode: string | null;
  series: string | null;
  madeToOrder: boolean;
  /** The other public fields, shown in the specs list. */
  rest: CustomField[];
}

const text = (value: unknown): string | null => {
  if (value === null || value === undefined || typeof value === 'object') return null;
  const s = String(value).trim();
  return s || null;
};

/** Size, year and original code out of a product's custom fields; the rest as they are. */
export function artworkFields(fields: CustomField[]): ArtworkFields {
  const known = Object.values(ARTWORK_FIELDS) as string[];
  const value = (name: string) => text(fields.find(f => f.name === name)?.value);
  return {
    size: value(ARTWORK_FIELDS.size),
    year: value(ARTWORK_FIELDS.year),
    originalCode: value(ARTWORK_FIELDS.originalCode),
    series: value(ARTWORK_FIELDS.series),
    madeToOrder: /^(true|yes|1|да)$/i.test(value(ARTWORK_FIELDS.madeToOrder) ?? ''),
    rest: fields.filter(f => !known.includes(f.name)),
  };
}

/** The home strip's payment line: card and Lightning, one of them, or nothing (null). */
export function paymentKey(methods: readonly PaymentMethodName[]): string | null {
  const card = methods.includes('card');
  const lightning = methods.includes('lightning');
  if (card && lightning) return 'home.payCardOrBitcoin';
  if (card) return 'home.payCard';
  if (lightning) return 'home.payBitcoin';
  return null;
}

/** Content pages for a gallery store's header, legal ones for its footer. A page without a group counts as legal. */
export function pagesIn(pages: PageSummary[], group: 'content' | 'legal'): PageSummary[] {
  return pages.filter(p => (p.group === 'content' ? 'content' : 'legal') === group);
}

/**
 * Whether a product is an original (a one-off piece) rather than merch (prints, cards, gifts with an edition). The API
 * has no flag for it, so: a service is never an original, and a print says it is one through its public `original_code`
 * field (docs/artist-website-plan.md 2.3). A grid's ProductSummary has no custom fields, so there only services count
 * as not original; the product page, which has the fields, also knows prints.
 */
export function isOriginal(product: Pick<ProductSummary, 'isService'> & { customFields?: CustomField[] | null }): boolean {
  if (product.isService) return false;
  return !artworkFields(product.customFields ?? []).originalCode;
}

/** What a gallery tile shows under the title (design pass, decisions 8, 9, 14). */
export type PriceLabel =
  /** The price, in the store's currency only (never sats in a grid). */
  | { kind: 'price'; amount: number }
  /** Price 0 and available: "Price on request". */
  | { kind: 'onRequest' }
  /** An original at stock 0. */
  | { kind: 'sold' }
  /** Merch at stock 0. */
  | { kind: 'outOfStock' };

export function priceLabel(product: Parameters<typeof isOriginal>[0] & Pick<ProductSummary, 'price' | 'availability'>): PriceLabel {
  if (product.availability.status === 'out_of_stock') return { kind: isOriginal(product) ? 'sold' : 'outOfStock' };
  if (product.price > 0) return { kind: 'price', amount: product.price };
  return { kind: 'onRequest' };
}

/** The product page's status pill (decisions 10, 14): only an original is one of a kind, or sold. */
export type GalleryStatus = 'availableOriginal' | 'available' | 'sold' | 'outOfStock';

export function galleryStatus(product: Parameters<typeof isOriginal>[0] & Pick<ProductSummary, 'availability'>): GalleryStatus {
  const original = isOriginal(product);
  if (product.availability.status === 'out_of_stock') return original ? 'sold' : 'outOfStock';
  return original ? 'availableOriginal' : 'available';
}

/** Whether the 14-day right of withdrawal applies: not to a service, nor to work made to order. */
export function returnable(product: Pick<ProductSummary, 'isService'> & { customFields: CustomField[] }): boolean {
  return !product.isService && !artworkFields(product.customFields).madeToOrder;
}
