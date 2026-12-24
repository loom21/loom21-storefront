import type { Quote } from '../api/types';
import { I18n, TextKey } from '../i18n/i18n.service';

/**
 * What a quote's warnings say to the buyer, for the cart and the checkout, once each (several groups taken out give the
 * same sentence). The promo code's own warnings are the promo field's to show; a code this store has no text for reads as
 * the general error, never as its key.
 */
export function cartWarnings(i18n: I18n, quote: Quote): string[] {
  const texts = quote.warnings
    .filter(w => !w.code.startsWith('promo_'))
    .map(w => {
      if (w.code === 'variant_required') return i18n.t('cart.variantRequired');
      const key = `cart.warning.${w.code}`;
      if (!i18n.has(key)) return i18n.t('error.unknown');
      const line = quote.lines.find(l => l.productId === w.productId);
      return i18n.t(key as TextKey, { name: line?.name ?? '', n: line?.maxQuantity ?? '' });
    });
  return [...new Set(texts)];
}
