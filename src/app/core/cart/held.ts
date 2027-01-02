import type { Availability, CartItem, Product, Quote } from '../api/types';

/**
 * A quote as this buyer may order it. The API's availability leaves out what every open checkout holds, the buyer's own
 * included, but their next checkout lets that one go first: what it holds is still theirs. Without this, going back from
 * the pay page finds the last piece "sold out". It may allow a little more than the most per line; the checkout then says
 * so, and the quote after it is exact.
 */
export function withHeld(quote: Quote, held: readonly CartItem[]): Quote {
  if (!held.length) return quote;
  const mine = new Map(held.map(i => [i.productId, i.quantity]));
  const lines = quote.lines.map(l => {
    const n = mine.get(l.productId);
    if (!n) return l;
    return {
      ...l,
      maxQuantity: l.maxQuantity + n,
      availability: l.availability === 'out_of_stock' ? ('low_stock' as const) : l.availability,
    };
  });
  const warnings = quote.warnings.flatMap(w => {
    if (w.code !== 'out_of_stock' && w.code !== 'quantity_over_max') return [w];
    const line = lines.find(l => l.productId === w.productId);
    if (!line || !mine.has(line.productId)) return [w];
    return line.quantity <= line.maxQuantity ? [] : [{ ...w, code: 'quantity_over_max' as const }];
  });
  return { ...quote, lines, warnings };
}

/**
 * A product as this buyer may order it, its variants too: as `withHeld` for a quote. The same object when the buyer's
 * checkout holds none of it. A service has no stock to hold.
 */
export function productWithHeld(product: Product, heldOf: (productId: number) => number): Product {
  if (product.isService) return product;
  const own = heldOf(product.id);
  const variants = (product.variants ?? []).map(v => {
    const n = heldOf(v.id);
    return n ? { ...v, availability: plus(v.availability, n) } : v;
  });
  const back = variants.some((v, i) => v !== product.variants[i]);
  if (!own && !back) return product;
  let availability = own ? plus(product.availability, own) : product.availability;
  // A group is as its best-stocked variant.
  if (back) {
    const most = Math.max(availability.maxQuantity, ...variants.map(v => v.availability.maxQuantity));
    // Its count is that variant's too, apart from maxQuantity, which stops at the most per line.
    const quantity =
      availability.quantity == null ? null : Math.max(availability.quantity, ...variants.map(v => v.availability.quantity ?? 0));
    availability = { ...plus(availability, most - availability.maxQuantity), quantity };
  }
  return { ...product, availability, ...(back ? { variants } : {}) };
}

/** `quantity` (the "3 left" of a store that shows exact stock) goes up with the rest; null stays null. */
function plus(a: Availability, n: number): Availability {
  return {
    status: a.status === 'out_of_stock' && n > 0 ? 'low_stock' : a.status,
    quantity: a.quantity == null ? null : a.quantity + n,
    maxQuantity: a.maxQuantity + n,
  };
}
