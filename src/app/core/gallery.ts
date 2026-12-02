import type { CustomField, PageSummary, PaymentMethodName, Store } from './api/types';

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

/** The public custom fields an artwork uses (docs/artist-website-plan.md 2.3), by name. */
export const ARTWORK_FIELDS = { size: 'size_cm', year: 'year', originalCode: 'original_code' } as const;

export interface ArtworkFields {
  /** "30×40" (centimetres), or null. */
  size: string | null;
  year: string | null;
  /** On a print: the original's product code. */
  originalCode: string | null;
  /** The other public fields, shown under Details. */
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
