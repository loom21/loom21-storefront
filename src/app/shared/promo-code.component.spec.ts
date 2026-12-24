import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import en from '../core/i18n/en.json';
import type { Promo, PromoWarning, Quote, Store } from '../core/api/types';
import { CartStore } from '../core/cart/cart.store';
import { StoreConfig } from '../core/store/store-config';
import { TENANT, Tenant } from '../core/tenant/tenant';
import { appliedPromo, promoDropped, promoView } from '../core/cart/promo';
import { PromoCodeComponent } from './promo-code.component';

const tenant: Tenant = {
  id: 'promo-code',
  publishableKey: 'l21_pk_live_x',
  apiBase: 'https://api.test/storefront/v1',
  language: 'en',
  baseUrl: 'https://shop.test',
};

const promo = (over: Partial<Promo> = {}): Promo => ({
  code: 'SAVE10',
  type: 'percentage',
  amount: 3,
  amountSats: null,
  applied: true,
  minSubtotal: null,
  ...over,
});

function quoteWith(p: Promo | null, warning: PromoWarning | null = null): Quote {
  return {
    currency: 'EUR',
    lines: [],
    subtotal: 30,
    shipping: 0,
    vat: { rate: 20, amount: 5.4 },
    total: 32.4,
    totalSats: null,
    btcRate: null,
    warnings: warning ? [{ code: warning, productId: null, message: 'x' }] : [],
    codFee: null,
    cashOnDelivery: null,
    promo: p,
  };
}

describe('the promo chip state', () => {
  it('none without a code; pending until a quote asked with it comes back', () => {
    expect(promoView(null, quoteWith(promo()))).toEqual({ kind: 'none' });
    expect(promoView('SAVE10', null)).toEqual({ kind: 'pending', code: 'SAVE10' });
    expect(promoView('SAVE10', quoteWith(null))).toEqual({ kind: 'pending', code: 'SAVE10' });
    expect(promoView('OTHER', quoteWith(promo()))).toEqual({ kind: 'pending', code: 'OTHER' });
  });

  it('applied: matched in any case, Cyrillic too, shown in the merchant spelling', () => {
    const view = promoView(' save10 ', quoteWith(promo()));
    expect(view).toMatchObject({ kind: 'applied', code: 'SAVE10' });
    expect(promoView('лято', quoteWith(promo({ code: 'ЛЯТО' })))).toMatchObject({ kind: 'applied', code: 'ЛЯТО' });
    expect(appliedPromo('save10', quoteWith(promo()))?.amount).toBe(3);
  });

  it('refused, with the quote warning and the code minimum', () => {
    const q = quoteWith(promo({ applied: false, amount: 0, minSubtotal: 50 }), 'promo_min_subtotal');
    expect(promoView('SAVE10', q)).toEqual({ kind: 'refused', code: 'SAVE10', warning: 'promo_min_subtotal', minSubtotal: 50 });
    expect(appliedPromo('SAVE10', q)).toBeNull();
  });

  it('only an unknown code and too many tries are dropped; known codes stay with their reason', () => {
    expect(promoDropped('promo_invalid')).toBe(true);
    expect(promoDropped('promo_rate_limited')).toBe(true);
    for (const w of ['promo_expired', 'promo_min_subtotal', 'promo_used_up', 'promo_zero_total'] as const)
      expect(promoDropped(w)).toBe(false);
  });
});

@Component({
  imports: [PromoCodeComponent],
  template: `<app-promo-code [quote]="quote()" />`,
})
class Host {
  readonly quote = signal<Quote | null>(null);
}

function setup() {
  localStorage.clear();
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [{ provide: TENANT, useValue: tenant }] });
  TestBed.inject(StoreConfig).store.set({ name: 'Bees', currency: 'EUR', bitcoin: { hidePrices: true, bitcoinOnly: false } } as Store);
  const cart = TestBed.inject(CartStore);
  cart.add(1, 1);
  const fixture = TestBed.createComponent(Host);
  const el = fixture.nativeElement as HTMLElement;
  const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const render = () => {
    fixture.detectChanges();
    TestBed.tick();
    fixture.detectChanges();
  };
  render();
  const host = fixture.componentInstance;
  /** A quote arrives, as the pages take it: the cart settles the code first, then it is on screen. */
  const answer = (quote: Quote) => {
    cart.settlePromo(quote);
    host.quote.set(quote);
    render();
  };
  return { fixture, cart, q, render, host, answer };
}

describe('the promo code field', () => {
  it('opens from the link, applies the typed code and shows it as a chip once the quote applies it', () => {
    const { cart, q, render, host } = setup();
    expect(q('promo-input')).toBeNull();
    q('promo-have')!.click();
    render();
    const input = q('promo-input') as HTMLInputElement;
    input.value = '  save10 ';
    input.dispatchEvent(new Event('input'));
    render();
    q('promo-apply')!.click();
    expect(cart.promo()).toBe('save10');

    host.quote.set(quoteWith(promo()));
    render();
    expect(q('promo-chip')?.textContent).toContain('SAVE10');
    expect(q('promo-applied')?.textContent?.trim()).toBe(en['promo.applied']);
  });

  it('free delivery says so in the chip', () => {
    const { cart, q, answer } = setup();
    cart.setPromo('SHIPFREE');
    answer(quoteWith(promo({ code: 'SHIPFREE', type: 'free_delivery', amount: 0 })));
    expect(q('promo-applied')?.textContent?.trim()).toBe(en['promo.freeDelivery']);
  });

  it('an unknown code is dropped (it is not sent again) and stays in the field with the reason', () => {
    const { cart, q, answer } = setup();
    cart.setPromo('NOPE');
    answer(quoteWith(promo({ code: 'NOPE', type: null, applied: false, amount: 0 }), 'promo_invalid'));
    expect(cart.promo()).toBeNull();
    expect((q('promo-input') as HTMLInputElement).value).toBe('NOPE');
    expect(q('promo-message')?.textContent?.trim()).toBe(en['promo.invalid']);
  });

  it('with no quote (it failed), a kept code still shows as a chip that × takes away', () => {
    const { cart, q, render } = setup();
    cart.setPromo('SAVE10');
    render();
    expect(q('promo-chip')?.textContent).toContain('SAVE10');
    q('promo-chip')!.querySelector('button')!.click();
    render();
    expect(cart.promo()).toBeNull();
  });

  it('a known code that does not apply stays as a chip with its reason, and × takes it away', () => {
    const { cart, q, render, answer } = setup();
    cart.setPromo('BIG50');
    answer(quoteWith(promo({ code: 'BIG50', applied: false, amount: 0, minSubtotal: 50 }), 'promo_min_subtotal'));
    expect(cart.promo()).toBe('BIG50');
    expect(q('promo-message')?.textContent).toContain('50.00');

    q('promo-chip')!.querySelector('button')!.click();
    render();
    expect(cart.promo()).toBeNull();
    expect(q('promo-have')).not.toBeNull();
  });
});

describe('the cart keeps the code beside it', () => {
  it('in localStorage per store once a quote knows it, and drops it with the cart', () => {
    const { cart } = setup();
    cart.setPromo(' SAVE10 ');
    // Not checked yet: the store's other tabs don't see it, so they can't spend a wrong try on a typo.
    expect(localStorage.getItem(cart.promoKey)).toBeNull();
    cart.settlePromo(quoteWith(promo()));
    expect(localStorage.getItem(cart.promoKey)).toBe('SAVE10');

    cart.remove(1);
    expect(cart.promo()).toBeNull();
    expect(localStorage.getItem(cart.promoKey)).toBeNull();
  });

  it('a known code refused for a reason that may pass is stored too; an unknown one never', () => {
    const { cart } = setup();
    cart.setPromo('BIG50');
    cart.settlePromo(quoteWith(promo({ code: 'BIG50', applied: false, amount: 0, minSubtotal: 50 }), 'promo_min_subtotal'));
    expect(localStorage.getItem(cart.promoKey)).toBe('BIG50');

    cart.setPromo('NOPE');
    expect(localStorage.getItem(cart.promoKey)).toBe('BIG50');
    cart.settlePromo(quoteWith(promo({ code: 'NOPE', type: null, applied: false, amount: 0 }), 'promo_invalid'));
    expect(cart.promo()).toBeNull();
    expect(cart.promoRefusal()).toEqual({ code: 'NOPE', warning: 'promo_invalid', minSubtotal: null });
    expect(localStorage.getItem(cart.promoKey)).toBeNull();
  });

  it('a quote for another code (an older one) settles nothing', () => {
    const { cart } = setup();
    cart.setPromo('NEW');
    cart.settlePromo(quoteWith(promo({ code: 'OLD', type: null, applied: false, amount: 0 }), 'promo_invalid'));
    expect(cart.promo()).toBe('NEW');
    expect(cart.promoRefusal()).toBeNull();
  });

  it('takes no code for an empty cart, and none longer than the API matches', () => {
    const { cart } = setup();
    cart.setPromo('X'.repeat(51));
    expect(cart.promo()).toBeNull();
    cart.clear();
    cart.setPromo('SAVE10');
    expect(cart.promo()).toBeNull();
  });
});
