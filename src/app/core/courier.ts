import type { CourierCity, CourierOffice, DeliveryRequest, ShippingMethod } from './api/types';

/**
 * Courier delivery (loom21 docs/loom21-couriers-plan.md §5 and §7): the rules the store checks before the API does, so
 * the buyer sees them at the field.
 */

/** A shipping method sent by the merchant's courier: it takes a destination (office or address), the buyer's name and phone. */
export const isCourierMethod = (m: Pick<ShippingMethod, 'deliveryType'> | null | undefined): boolean =>
  m?.deliveryType === 'office' || m?.deliveryType === 'address';

/**
 * The phone the courier calls, as the API stores it (StorefrontPhones.Normalize): Bulgarian numbers as +359…, others 6 to
 * 20 digits with an optional leading + (or 00); null when it isn't one.
 */
export function courierPhone(phone: string | null | undefined): string | null {
  const t = phone?.trim();
  if (!t || t.length > 40 || !/^\+?[0-9 ()\-./]+$/.test(t)) return null;
  let plus = t.startsWith('+');
  let digits = t.replace(/\D/g, '');
  if (!plus && digits.startsWith('00')) {
    plus = true;
    digits = digits.slice(2);
  }
  // Bulgarian: 0 and 8–9 digits (mobiles 08x/09x, Sofia 02…), or 359 and 8–9 digits.
  if (!plus && (digits.length === 9 || digits.length === 10) && digits[0] === '0') return '+359' + digits.slice(1);
  if (digits.startsWith('359') && (digits.length === 11 || digits.length === 12)) return '+' + digits;
  if (digits.length < 6 || digits.length > 20) return null;
  return plus ? '+' + digits : digits;
}

/**
 * The cart's free-delivery line: `missing` is what the products' subtotal before VAT still lacks for the lowest "free over"
 * threshold ("Add 12,00 € more for free delivery"), null when there is none or it is reached; `reached` when every method
 * is free now (with several thresholds, some may still cost).
 */
export function freeDeliveryHint(
  methods: Pick<ShippingMethod, 'freeOverAmount'>[],
  subtotal: number | null,
): { missing: number | null; reached: boolean } {
  const thresholds = methods.map(m => m.freeOverAmount).filter((t): t is number => t != null);
  if (subtotal == null || !thresholds.length) return { missing: null, reached: false };
  const lowest = Math.min(...thresholds);
  const missing = subtotal < lowest ? Math.round((lowest - subtotal) * 100) / 100 : null;
  return { missing, reached: missing == null && thresholds.length === methods.length && subtotal >= Math.max(...thresholds) };
}

/** The courier's offices grouped by city for the picker's first step: each city once, with how many offices it has. */
export function officeCities(offices: CourierOffice[], q: string): { city: string; count: number }[] {
  const needle = q.trim().toLocaleLowerCase();
  const counts = new Map<string, number>();
  for (const o of offices) if (o.city.toLocaleLowerCase().includes(needle)) counts.set(o.city, (counts.get(o.city) ?? 0) + 1);
  const rank = (city: string) => (city.toLocaleLowerCase() === needle ? 0 : city.toLocaleLowerCase().startsWith(needle) ? 1 : 2);
  return [...counts]
    .map(([city, count]) => ({ city, count }))
    .sort((a, b) => rank(a.city) - rank(b.city) || a.city.length - b.city.length || a.city.localeCompare(b.city));
}

/**
 * Where the order goes, as the confirmation page shows it: an office's name and address, or the street address in the
 * courier's city. Kept with the checkout in the tab (sessionStorage), never sent anywhere.
 */
export interface DeliverySummary {
  kind: 'office' | 'address';
  /** The office's name ("София Център"), or the street and number. */
  title: string;
  /** The office's address with its city, or the details and the city with its postcode. */
  lines: string[];
  locker?: boolean;
}

/** The buyer's choice in the office or address picker: what the API is sent, and what the confirmation page shows. */
export interface DeliveryChoice {
  request: DeliveryRequest;
  summary: DeliverySummary;
}

export function officeChoice(office: CourierOffice): DeliveryChoice {
  return {
    request: { officeCode: office.code },
    summary: {
      kind: 'office',
      title: office.name,
      lines: [office.address, [office.postcode, office.city].filter(Boolean).join(' ')],
      locker: office.kind === 'locker',
    },
  };
}

/** An address delivery, once the city is picked from the courier's list and the street is filled in; null before that. */
export function addressChoice(city: CourierCity | null, street: string, number: string, details: string): DeliveryChoice | null {
  const s = street.trim();
  if (!city || !s) return null;
  const n = number.trim();
  const d = details.trim();
  return {
    request: { cityId: city.id, street: s, number: n || null, details: d || null },
    summary: {
      kind: 'address',
      title: [s, n].filter(Boolean).join(' '),
      lines: [...(d ? [d] : []), [city.postcode, city.name].filter(Boolean).join(' ')],
    },
  };
}
