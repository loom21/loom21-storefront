import { Injectable, Pipe, PipeTransform, inject } from '@angular/core';
import { ApiError, KNOWN_ERRORS } from '../api/api-error';
import { TENANT } from '../tenant/tenant';
import bg from './bg.json';
import en from './en.json';

export type Language = 'en' | 'bg';
export type TextKey = keyof typeof en;
export type TextParams = Record<string, string | number | null | undefined>;

/** A promo code's warning (PromoWarning) → its text. */
const PROMO_TEXTS: Record<string, TextKey> = {
  promo_invalid: 'promo.invalid',
  promo_expired: 'promo.expired',
  promo_min_subtotal: 'promo.minSubtotal',
  promo_used_up: 'promo.usedUp',
  promo_zero_total: 'promo.zeroTotal',
  promo_rate_limited: 'promo.rateLimited',
};

const TEXTS: Record<Language, Record<TextKey, string>> = { en, bg };

/** Fills {name} placeholders. */
export function format(text: string, params: TextParams = {}): string {
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? ''));
}

/**
 * The store's texts at runtime, in its one language (the storefront's, from the API), so one build serves stores in
 * different languages. `scripts/check-i18n.mjs` keeps en.json and bg.json to the same keys.
 */
@Injectable({ providedIn: 'root' })
export class I18n {
  readonly language: Language = inject(TENANT).language === 'bg' ? 'bg' : 'en';
  /** For Intl number and date formats. */
  readonly locale = this.language === 'bg' ? 'bg-BG' : 'en-GB';

  /** A merchant's label inside a sentence: in Bulgarian its capital goes ("Изберете размер"), unless it is an abbreviation. */
  inPhrase(label: string): string {
    return this.language === 'bg' && /^\p{Lu}\p{Ll}/u.test(label) ? label[0].toLowerCase() + label.slice(1) : label;
  }

  t(key: TextKey, params?: TextParams): string {
    return format(TEXTS[this.language][key] ?? TEXTS.en[key] ?? key, params);
  }

  /** Whether the store has this text (a key built from a code the API sent). */
  has(key: string): boolean {
    return key in TEXTS[this.language];
  }

  private readonly plurals = new Intl.PluralRules(this.locale);

  /**
   * A count in the language's plural form: `{key}.one`, `{key}.other` (or another CLDR category when the language has
   * it), falling back to `{key}.other`, with {n} filled in. plural('gallery.count', 37) → "37 творби".
   */
  plural(key: string, n: number): string {
    const texts: Record<string, string> = TEXTS[this.language];
    const exact = `${key}.${this.plurals.select(n)}`;
    return this.t((exact in texts ? exact : `${key}.other`) as TextKey, { n });
  }

  /** What the buyer reads for a failed call: never the API's code or its English detail. */
  error(error: unknown): string {
    const e = ApiError.from(error);
    if (e.code === 'insufficient_stock') {
      const n = Math.floor(e.problem?.lines?.[0]?.available ?? 0);
      return n > 0 ? this.t('error.insufficient_stock', { n }) : this.t('error.sold_out');
    }
    if (e.code === 'cod_not_available') return this.codReason(e.problem?.reason ?? null);
    if (e.code === 'variant_required') return this.t('cart.variantRequired');
    if (e.code === 'promo_invalid') return this.promoWarning(e.problem?.reason ?? null);
    return (KNOWN_ERRORS as readonly string[]).includes(e.code) ? this.t(`error.${e.code}` as TextKey) : this.t('error.unknown');
  }

  /**
   * Why a promo code doesn't apply (a quote's promo_* warning, or a 422 promo_invalid's reason), with the code's least
   * order as {amount} (formatted) for promo_min_subtotal. Anything unknown reads as an invalid code.
   */
  promoWarning(reason: string | null, amount = ''): string {
    const key = PROMO_TEXTS[reason ?? ''] ?? 'promo.invalid';
    return this.t(key === 'promo.minSubtotal' && !amount ? 'promo.belowMinimum' : key, { amount });
  }

  /**
   * Why an order can't be paid on delivery (Quote.cashOnDelivery.reason, or a 422 cod_not_available's), with the
   * store's limits as {min} and {max} (formatted); without them, the limits' texts that need none.
   */
  codReason(reason: string | null, limits?: { min: string; max: string }): string {
    if (!limits && (reason === 'below_minimum' || reason === 'above_maximum')) return this.t(`error.cod.${reason}`);
    const key = `checkout.cod.reason.${reason}`;
    return this.has(key) ? this.t(key as TextKey, limits) : this.t('error.cod_not_available');
  }
}

/**
 * {{ 'cart.title' | t }} or {{ 'filters.showMore' | t: { n: 3 } }}. Takes any string so templates can build a key
 * ('checkout.method.' + m); a missing key shows as itself, and check-i18n.mjs keeps the two files in step.
 */
@Pipe({ name: 't' })
export class TPipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(key: TextKey | (string & {}), params?: TextParams): string {
    return this.i18n.t(key as TextKey, params);
  }
}

/** {{ 'catalog.count' | plural: 3 }}: a count in the language's plural form (I18n.plural). */
@Pipe({ name: 'plural' })
export class PluralPipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(key: string, n: number): string {
    return this.i18n.plural(key, n);
  }
}
