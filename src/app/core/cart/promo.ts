import type { Promo, PromoWarning, Quote } from '../api/types';

/**
 * Where the buyer's promo code stands against a quote (loom21 docs/loom21-storefront-promo-codes-plan.md §6):
 * - none: no code;
 * - pending: a code that quote wasn't asked for (it is being priced, or the quote failed);
 * - applied: the quote applied it;
 * - refused: the quote didn't, and its promo_* warning says why.
 */
export type PromoView =
  | { kind: 'none' }
  | { kind: 'pending'; code: string }
  | { kind: 'applied'; code: string; promo: Promo }
  | { kind: 'refused'; code: string; warning: PromoWarning; minSubtotal: number | null };

/** A code the API refused and the cart let go, kept only to say why and to put it back in the field. */
export interface PromoRefusal {
  code: string;
  warning: PromoWarning;
  minSubtotal: number | null;
}

const sameCode = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

/** The code's state from the kept code and the quote (codes match in any case, as the API matches them). */
export function promoView(code: string | null, quote: Quote | null): PromoView {
  if (!code) return { kind: 'none' };
  const promo = quote?.promo;
  if (!promo || !sameCode(promo.code, code)) return { kind: 'pending', code };
  if (promo.applied) return { kind: 'applied', code: promo.code, promo };
  const warning = (quote.warnings.find(w => w.code.startsWith('promo_'))?.code ?? 'promo_invalid') as PromoWarning;
  return { kind: 'refused', code, warning, minSubtotal: promo.minSubtotal };
}

/**
 * A refused code that isn't kept: sent again with every quote, an unknown code would take one of the IP's few wrong
 * tries each time (promo-failure), and past them every code is refused until the window passes.
 */
export function promoDropped(warning: string | null | undefined): boolean {
  return warning === 'promo_invalid' || warning === 'promo_rate_limited';
}

/** The promo code the quote applied, for the totals, the checkout request and the confirmation page; null when none. */
export function appliedPromo(code: string | null, quote: Quote | null): Promo | null {
  const view = promoView(code, quote);
  return view.kind === 'applied' ? view.promo : null;
}
