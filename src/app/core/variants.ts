import type { Product, ProductImage, ProductVariant } from './api/types';

/**
 * A product's variants (loom21 docs/loom21-variants-plan.md §7). The page shows one product, the group, and the buyer picks
 * a value of each option; the picked variant's id is what the cart takes, never the group's.
 */

/** The value picked for each of the product's options, in their order; null where none is picked yet. */
export type VariantSelection = readonly (string | null)[];

export interface OptionValueState {
  value: string;
  selected: boolean;
  /** A variant in stock has this value together with what is picked in the other options. */
  available: boolean;
}

export interface OptionState {
  name: string;
  values: OptionValueState[];
}

/** Values of one option may differ in case between variants ("M", "m"): the API lists them once. */
const same = (a: string | null | undefined, b: string | null | undefined) => a?.toLowerCase() === b?.toLowerCase();

/** An API from before variants sends no `variants` at all. */
const variantsOf = (product: Product): ProductVariant[] => product.variants ?? [];
export const isGroup = (product: Product): boolean => variantsOf(product).length > 0;

const inStock = (variant: ProductVariant) => variant.availability.status !== 'out_of_stock';

/** The options' values of the variant with this id; null when the product has no such variant (or it was discontinued). */
export function selectionOf(product: Product, variantId: number | null | undefined): VariantSelection | null {
  const variant = variantsOf(product).find(v => v.id === variantId);
  return variant ? product.options.map((_, i) => variant.optionValues[i] ?? null) : null;
}

/** What is picked when the page opens: ?v='s variant, else the one whose id the address has, else the only one there is. */
export function initialSelection(product: Product, variantId: number | null): VariantSelection {
  const variants = variantsOf(product);
  return (
    selectionOf(product, variantId) ??
    selectionOf(product, product.selectedVariantId) ??
    (variants.length === 1 ? selectionOf(product, variants[0].id) : null) ??
    (product.options ?? []).map(() => null)
  );
}

/** The variant with every picked value, once each option has one; null before that, or for a combination nobody sells. */
export function selectedVariant(product: Product, selection: VariantSelection): ProductVariant | null {
  if (!selection.length || selection.some(value => value === null)) return null;
  return variantsOf(product).find(v => selection.every((value, i) => same(v.optionValues[i], value))) ?? null;
}

/** Picks a value of one option, or with null takes that choice back. */
export function pick(selection: VariantSelection, option: number, value: string | null): VariantSelection {
  return selection.map((current, i) => (i === option ? value : current));
}

/** Each option with its values in the merchant's order, and which of them can still be had with the other picks. */
export function optionStates(product: Product, selection: VariantSelection): OptionState[] {
  return (product.options ?? []).map((option, at) => ({
    name: option.name,
    values: option.values.map(value => ({
      value,
      selected: selection[at] != null && same(selection[at], value),
      available: variantsOf(product).some(
        v =>
          inStock(v) &&
          same(v.optionValues[at], value) &&
          selection.every((other, i) => i === at || other === null || same(v.optionValues[i], other)),
      ),
    })),
  }));
}

/** Some variants cost more than the group's price (its cheapest one's): "from €12.00" until one is picked. */
export function pricedFrom(product: Product): boolean {
  return variantsOf(product).some(v => v.price > product.price);
}

/** A photo on the product page; `option` names the variant it is of ("S / Black"), null for the product's own. */
export interface PagePhoto extends ProductImage {
  option: string | null;
}

/**
 * The photos of a group with no variant picked: its own, then the first of each variant that has any, so the buyer sees
 * what there is to choose from. A photo several variants share is there once, under the first one's name.
 */
export function groupPhotos(product: Product): PagePhoto[] {
  const photos = product.images.map((image): PagePhoto => ({ ...image, option: null }));
  for (const { images, optionValues } of variantsOf(product)) {
    if (images.length && !photos.some(p => p.large === images[0].large)) photos.push({ ...images[0], option: optionValues.join(' / ') });
  }
  return photos;
}

/**
 * The product as the page shows it: a picked variant's own id, price, tiers, stock, code and photos (the group's when it
 * has none) in place of the group's. Before that the group's, without its number in stock, which is one variant's.
 */
export function shownProduct(product: Product, variant: ProductVariant | null): Product {
  if (!isGroup(product)) return product;
  if (!variant) return { ...product, availability: { ...product.availability, quantity: null } };
  const { id, price, priceSats, priceTiers, availability, code, images } = variant;
  return { ...product, id, price, priceSats, priceTiers, availability, code, images: images.length ? images : product.images };
}
