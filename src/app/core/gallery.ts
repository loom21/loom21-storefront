import type { CustomField, PageSummary, PaymentMethodName, ProductSummary } from './api/types';

/** The tagline's lines (one per line break), at most 3, without empty ones. */
export function taglineLines(tagline: string | null | undefined): string[] {
  return (tagline ?? '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .slice(0, 3);
}

/**
 * The custom fields an artwork uses (loom21 docs/artist-website-plan.md 2.3), by name. The API returns only the public ones, so
 * a field the merchant keeps private (the series, by default) is simply missing.
 */
export const ARTWORK_FIELDS = {
  size: 'size_cm',
  year: 'year',
  originalCode: 'original_code',
  series: 'series',
  /** The frame, e.g. "Black wooden frame, glass" (the product page's "Frame and size" section, G12). */
  frame: 'frame',
  /** How to look after it, in the merchant's words (the product page's "Caring for the work" section). */
  care: 'care',
  /** original, edition or made-to-order (see artworkKind). Must be public: the storefront only gets public fields. */
  kind: 'kind',
  /** Older: yes on a piece made for the buyer. Still counts as kind made-to-order. */
  madeToOrder: 'made_to_order',
} as const;

export interface ArtworkFields {
  /** "30×40" (centimetres), or null. */
  size: string | null;
  year: string | null;
  /** On a print: the original's product code. */
  originalCode: string | null;
  series: string | null;
  frame: string | null;
  care: string | null;
  /** The `kind` field's raw value, or null. */
  kind: string | null;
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
    frame: value(ARTWORK_FIELDS.frame),
    care: value(ARTWORK_FIELDS.care),
    kind: value(ARTWORK_FIELDS.kind),
    madeToOrder: /^(true|yes|1|да)$/i.test(value(ARTWORK_FIELDS.madeToOrder) ?? ''),
    rest: fields.filter(f => !known.includes(f.name)),
  };
}

/** The product page's payment line: card, Lightning and cash on delivery, those the store has, or nothing (null). */
export function paymentKey(methods: readonly PaymentMethodName[], cod = false): string | null {
  const card = methods.includes('card');
  const lightning = methods.includes('lightning');
  if (cod) {
    if (card && lightning) return 'home.payCardBitcoinOrCod';
    return card ? 'home.payCardOrCod' : lightning ? 'home.payBitcoinOrCod' : 'home.payCod';
  }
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
 * What a piece is (design pass section 6, F1), from its public custom field `kind` (a grid's summary has it as `kind`):
 * - `original`: one of a kind; at stock 0 it is sold.
 * - `edition`: prints, cards, calendars; at stock 0 out of stock, and it can come back.
 * - `made-to-order`: made for the buyer; never a stock state. The cart shows while there is stock, else it is asked about.
 * Without the field (or with a value it doesn't know), a piece in one of GALLERY_ORIGINAL_CATEGORIES is an original and
 * anything else an edition. A service is never an original. The older made_to_order yes field still means made to order.
 */
export type ArtworkKind = 'original' | 'edition' | 'madeToOrder';

/**
 * The collections whose pieces are originals when they have no `kind`: Хербарии and Цианотипии, by the slugs Loom21
 * transliterates them to or by name, and their English versions (the e2e mock's store). Compared in any case.
 */
export const GALLERY_ORIGINAL_CATEGORIES: readonly string[] = [
  'herbarii',
  'tsianotipii',
  'Хербарии',
  'Цианотипии',
  'pressed-flowers',
  'cyanotypes',
];

/** A product's category, as far as the caller knows it (a grid's ProductSummary has only its id). */
export interface CategoryRef {
  slug?: string | null;
  name?: string | null;
}

const ORIGINAL_CATEGORIES = new Set(GALLERY_ORIGINAL_CATEGORIES.map(c => c.toLowerCase()));

export function isOriginalCategory(category: CategoryRef | null | undefined): boolean {
  return [category?.slug, category?.name].some(v => !!v && ORIGINAL_CATEGORIES.has(v.trim().toLowerCase()));
}

/** The pressed-flower collections, by slug or name: their pieces have built-in care advice (product.careText). */
const PRESSED_FLOWER_CATEGORIES = new Set(['herbarii', 'хербарии', 'pressed-flowers', 'pressed flowers']);

export function isPressedFlowerCategory(category: CategoryRef | null | undefined): boolean {
  return [category?.slug, category?.name].some(v => !!v && PRESSED_FLOWER_CATEGORIES.has(v.trim().toLowerCase()));
}

const KINDS: Record<string, ArtworkKind> = { original: 'original', edition: 'edition', 'made-to-order': 'madeToOrder' };

export function artworkKind(
  product: Pick<ProductSummary, 'isService' | 'kind'> & { customFields?: CustomField[] | null },
  category: CategoryRef | null | undefined,
): ArtworkKind {
  const fields = artworkFields(product.customFields ?? []);
  const kind =
    KINDS[(fields.kind ?? text(product.kind) ?? '').toLowerCase().replace(/[\s_]+/g, '-')] ?? (fields.madeToOrder ? 'madeToOrder' : null);
  if (product.isService) return kind === 'madeToOrder' ? kind : 'edition';
  return kind ?? (isOriginalCategory(category) ? 'original' : 'edition');
}

/** What a gallery tile shows under the title (design pass, decisions 8, 9, 14). */
export type PriceLabel =
  /** The price, in the store's currency only (never sats in a grid). */
  | { kind: 'price'; amount: number }
  /** Price 0 and available (or made to order): "Price on request". */
  | { kind: 'onRequest' }
  /** An original at stock 0. */
  | { kind: 'sold' }
  /** An edition at stock 0. */
  | { kind: 'outOfStock' };

export function priceLabel(product: Pick<ProductSummary, 'price' | 'availability'>, kind: ArtworkKind): PriceLabel {
  if (product.availability.status === 'out_of_stock' && kind !== 'madeToOrder')
    return { kind: kind === 'original' ? 'sold' : 'outOfStock' };
  if (product.price > 0) return { kind: 'price', amount: product.price };
  return { kind: 'onRequest' };
}

/** The product page's status pill (decisions 10, 14): only an original is one of a kind, or sold; made to order has no stock state. */
export type GalleryStatus = 'availableOriginal' | 'available' | 'sold' | 'outOfStock' | 'madeToOrder';

export function galleryStatus(product: Pick<ProductSummary, 'availability'>, kind: ArtworkKind): GalleryStatus {
  if (kind === 'madeToOrder') return 'madeToOrder';
  const original = kind === 'original';
  if (product.availability.status === 'out_of_stock') return original ? 'sold' : 'outOfStock';
  return original ? 'availableOriginal' : 'available';
}

/** Whether the 14-day right of withdrawal applies: not to a service, nor to work made to order. */
export function returnable(product: Pick<ProductSummary, 'isService'>, kind: ArtworkKind): boolean {
  return !product.isService && kind !== 'madeToOrder';
}
