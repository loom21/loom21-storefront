import { Injectable, PLATFORM_ID, computed, effect, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import type { CartItem } from '../api/types';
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
  readonly promo = signal<string | null>(this.items().length ? this.loadPromo() : null);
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
    effect(() => {
      const promo = this.promo();
      if (!this.isBrowser) return;
      try {
        if (promo) localStorage.setItem(this.promoKey, promo);
        else localStorage.removeItem(this.promoKey);
      } catch {
        // As above.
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

  /** Sets the code as typed, trimmed (the API matches it in any case); empty takes it away. */
  setPromo(code: string | null): void {
    const trimmed = normalizePromo(code);
    this.promo.set(trimmed && this.items().length ? trimmed : null);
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
    if (!this.items().length) this.promo.set(null);
  }

  /** Empties the cart, and its promo code with it. */
  clear(): void {
    this.items.set([]);
    this.promo.set(null);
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
