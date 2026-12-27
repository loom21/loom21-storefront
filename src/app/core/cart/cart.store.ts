import { Injectable, PLATFORM_ID, computed, effect, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import type { CartItem, Quote } from '../api/types';
import { PromoRefusal, promoDropped, promoView } from './promo';
import { TENANT } from '../tenant/tenant';

/** The longest promo code kept (the API's codes are shorter): anything longer is no code. */
export const MAX_PROMO_LENGTH = 50;

/** A promo code as typed, trimmed; null when empty or too long. */
export function normalizePromo(code: string | null | undefined): string | null {
  const trimmed = (code ?? '').trim();
  return trimmed && trimmed.length <= MAX_PROMO_LENGTH ? trimmed : null;
}

/** The most different products (lines) a cart holds. */
export const MAX_CART_LINES = 50;

/** Items as cart lines: one per product (repeats added up), whole quantities above 0, at most MAX_CART_LINES. */
function cartLines(items: readonly CartItem[]): CartItem[] {
  const merged = new Map<number, number>();
  for (const i of items) {
    if (!Number.isInteger(i?.productId) || !Number.isInteger(i?.quantity) || i.quantity <= 0) continue;
    if (!merged.has(i.productId) && merged.size >= MAX_CART_LINES) continue;
    merged.set(i.productId, (merged.get(i.productId) ?? 0) + i.quantity);
  }
  return [...merged].map(([productId, quantity]) => ({ productId, quantity }));
}

/**
 * The cart: product ids and quantities only, in localStorage per store (two stores in one browser never mix). Names
 * and prices always come from POST /quotes, so a stale cart can never show a wrong price at checkout. On the server
 * it is always empty.
 */
@Injectable({ providedIn: 'root' })
export class CartStore {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  readonly storageKey = `l21:cart:${inject(TENANT).id}`;

  /** The buyer's promo code, beside the cart (loom21 docs/loom21-storefront-promo-codes-plan.md §6): gone with the cart. */
  readonly promoKey = `l21:promo:${inject(TENANT).id}`;

  readonly items = signal<CartItem[]>(this.load());
  /**
   * The code every quote is asked with. Stored (and so seen by the store's other tabs) only once a quote knew it:
   * another tab sending a code not yet checked would spend one more of the IP's wrong tries on a typo.
   */
  readonly promo = signal<string | null>(this.items().length ? this.loadPromo() : null);
  /** The last code the API refused and the cart let go (unknown, or too many tries), to say why. */
  readonly promoRefusal = signal<PromoRefusal | null>(null);
  readonly count = computed(() => this.items().reduce((n, i) => n + i.quantity, 0));

  constructor() {
    effect(() => {
      const items = this.items();
      if (!this.isBrowser) return;
      try {
        localStorage.setItem(this.storageKey, JSON.stringify(items));
      } catch {
        // Private mode or storage off: the cart lasts as long as the tab.
      }
    });
    if (this.isBrowser) {
      // Another tab changed the cart or its code.
      window.addEventListener('storage', e => {
        if (e.key === this.storageKey) this.items.set(this.load());
        if (e.key === this.promoKey) this.promo.set(this.loadPromo());
      });
    }
  }

  /** Sets the code as typed, trimmed (the API matches it in any case); empty takes it away. Stored once a quote knows it. */
  setPromo(code: string | null): void {
    const trimmed = normalizePromo(code);
    this.promoRefusal.set(null);
    if (trimmed && this.items().length) this.promo.set(trimmed);
    else this.forgetPromo();
  }

  /**
   * Takes a quote's word on the code, as soon as the quote arrives (before anything else changes the cart, which would
   * ask again): applied or refused for a reason that may pass (expired, below its minimum…) is kept and stored; unknown
   * or too many tries is let go at once, so it is never sent again.
   */
  settlePromo(quote: Quote): void {
    const view = promoView(this.promo(), quote);
    if (view.kind === 'refused' && promoDropped(view.warning)) this.refusePromo(view);
    else if (view.kind === 'applied' || view.kind === 'refused') this.storePromo(this.promo());
  }

  /** The API refused the code (a quote, or a 422 promo_invalid at checkout): let go, with the reason to show. */
  refusePromo(refusal: PromoRefusal): void {
    this.forgetPromo();
    this.promoRefusal.set({ code: refusal.code, warning: refusal.warning, minSubtotal: refusal.minSubtotal });
  }

  quantityOf(productId: number): number {
    return this.items().find(i => i.productId === productId)?.quantity ?? 0;
  }

  /** False when the cart is full: a new product would be its 51st line, which the next load would drop. */
  add(productId: number, quantity = 1, max = 10): boolean {
    const list = this.items();
    const existing = list.find(i => i.productId === productId);
    if (!existing && list.length >= MAX_CART_LINES) return false;
    this.items.set(
      existing
        ? list.map(i => (i.productId === productId ? { ...i, quantity: Math.min(i.quantity + quantity, max) } : i))
        : [...list, { productId, quantity: Math.min(Math.max(1, quantity), max) }],
    );
    return true;
  }

  set(productId: number, quantity: number): void {
    if (quantity <= 0) return this.remove(productId);
    this.items.update(list => list.map(i => (i.productId === productId ? { ...i, quantity } : i)));
  }

  remove(productId: number): void {
    this.items.update(list => list.filter(i => i.productId !== productId));
    if (!this.items().length) this.forgetPromo();
  }

  /**
   * The cart follows a quote of `asked`: lines it left out or that can't be bought now (maxQuantity 0) go, quantities over
   * the most that can be bought come down. The API prices the quantity it was asked for and gives the most in maxQuantity.
   * A line changed since it was asked is left for its own quote. True when the cart changed (and is asked about again).
   */
  reconcile(quote: Quote, asked: readonly CartItem[]): boolean {
    const priced = new Map(quote.lines.map(l => [l.productId, l]));
    let changed = false;
    for (const item of asked) {
      if (this.quantityOf(item.productId) !== item.quantity) continue;
      const line = priced.get(item.productId);
      const allowed = line ? Math.min(line.quantity, line.maxQuantity) : 0;
      if (allowed === item.quantity) continue;
      this.set(item.productId, allowed);
      changed = true;
    }
    return changed;
  }

  /**
   * Puts these items in place of the cart (a reminder email's cart link, /cart/restore): one line per product, whole
   * quantities above 0, at most MAX_CART_LINES. The promo code goes with the old cart. The cart page's quote then checks
   * prices, stock and variants afresh.
   */
  replace(items: readonly CartItem[]): void {
    this.clear();
    this.items.set(cartLines(items));
  }

  /** Whether the cart holds exactly what replace(items) would put in it (any order): replacing would change nothing. */
  holds(items: readonly CartItem[]): boolean {
    const mine = this.items();
    const theirs = cartLines(items);
    return mine.length === theirs.length && theirs.every(i => mine.some(m => m.productId === i.productId && m.quantity === i.quantity));
  }

  /** What /cart/restore tells the cart page to say once: the cart was filled from a link, or the link had expired. */
  readonly restoreNotice = signal<'done' | 'expired' | null>(null);

  /** Takes what was bought out of the cart; anything added since stays (with the promo code, gone once the cart is empty). */
  takeOut(bought: readonly CartItem[]): void {
    for (const { productId, quantity } of bought) this.set(productId, this.quantityOf(productId) - quantity);
  }

  /** Empties the cart, and its promo code with it. */
  clear(): void {
    this.items.set([]);
    this.forgetPromo();
    this.promoRefusal.set(null);
  }

  private forgetPromo(): void {
    this.promo.set(null);
    this.storePromo(null);
  }

  private storePromo(code: string | null): void {
    if (!this.isBrowser) return;
    try {
      if (code) localStorage.setItem(this.promoKey, code);
      else localStorage.removeItem(this.promoKey);
    } catch {
      // As for the cart.
    }
  }

  private loadPromo(): string | null {
    if (!this.isBrowser) return null;
    try {
      return normalizePromo(localStorage.getItem(this.promoKey));
    } catch {
      return null;
    }
  }

  private load(): CartItem[] {
    if (!this.isBrowser) return [];
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(this.storageKey) ?? '[]');
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((i): i is CartItem => Number.isInteger(i?.productId) && Number.isInteger(i?.quantity) && i.quantity > 0)
        .slice(0, MAX_CART_LINES)
        .map(i => ({ productId: i.productId, quantity: i.quantity }));
    } catch {
      return [];
    }
  }
}
