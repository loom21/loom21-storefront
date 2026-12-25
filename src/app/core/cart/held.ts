import type { CartItem, Quote } from '../api/types';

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
