import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { StorefrontApi } from '../../core/api/storefront-api';
import type { Store } from '../../core/api/types';
import { CartStore } from '../../core/cart/cart.store';
import { StoreConfig } from '../../core/store/store-config';
import { TENANT, Tenant } from '../../core/tenant/tenant';
import { CompletePage } from './complete.page';

const tenant: Tenant = {
  id: 'complete-page',
  publishableKey: 'l21_pk_live_x',
  apiBase: 'https://api.test/storefront/v1',
  language: 'en',
  baseUrl: 'https://shop.test',
};

function open(): CartStore {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      { provide: TENANT, useValue: tenant },
      { provide: StorefrontApi, useValue: { status: vi.fn(() => of({ status: null, etag: null })) } },
      provideRouter([]),
    ],
  });
  const cart = TestBed.inject(CartStore);
  return cart;
}

describe('the confirmation page and the cart', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('empties the cart for a new order, and leaves a cart filled since alone when opened again', () => {
    sessionStorage.setItem(
      `l21:done:${tenant.id}`,
      JSON.stringify({ orderNumber: '0000000318', buyerEmail: null, receiptUrl: null, method: 'cash_on_delivery', token: 'chk_1' }),
    );
    let cart = open();
    cart.add(1, 2);
    TestBed.createComponent(CompletePage);
    expect(cart.items()).toEqual([]);

    // Shopping on, then back to the confirmation page.
    cart = open();
    cart.add(7, 3);
    TestBed.createComponent(CompletePage);
    expect(cart.items()).toEqual([{ productId: 7, quantity: 3 }]);
  });

  it('takes out only what was bought: added since, or more of the same, stays', () => {
    const done = { orderNumber: '0000000318', buyerEmail: null, receiptUrl: null, method: 'lightning' };
    const items = [
      { productId: 1, quantity: 2 },
      { productId: 2, quantity: 1 },
      { productId: 3, quantity: 5 },
    ];
    sessionStorage.setItem(`l21:done:${tenant.id}`, JSON.stringify({ ...done, items }));
    const cart = open();
    cart.add(1, 3);
    cart.add(2, 1);
    cart.add(7, 1);
    TestBed.createComponent(CompletePage);
    expect(cart.items()).toEqual([
      { productId: 1, quantity: 1 },
      { productId: 7, quantity: 1 },
    ]);
  });

  it('shows the promo code the order was placed with, and empties the code with the cart', () => {
    const done = { orderNumber: '0000000318', buyerEmail: null, receiptUrl: null, method: 'lightning' };
    sessionStorage.setItem(
      `l21:done:${tenant.id}`,
      JSON.stringify({ ...done, promo: { code: 'SAVE10', type: 'percentage', amount: 3.6 } }),
    );
    const cart = open();
    TestBed.inject(StoreConfig).store.set({
      name: 'Bees',
      currency: 'EUR',
      bitcoin: { hidePrices: true, bitcoinOnly: false },
      vat: { charged: true, rate: 20 },
    } as Store);
    cart.add(1, 1);
    cart.setPromo('SAVE10');
    const fixture = TestBed.createComponent(CompletePage);
    fixture.detectChanges();
    const line = (fixture.nativeElement as HTMLElement).querySelector('[data-testid="complete-promo"]');
    expect(line?.textContent).toContain('SAVE10');
    // What the buyer saved, with VAT: 3.60 + 20%.
    expect(line?.textContent).toContain('4.32');
    expect(line?.textContent).toContain('(incl. 20% VAT)');
    expect(cart.promo()).toBeNull();
  });

  it('opened without an order, the cart stays and nobody is thanked', () => {
    const cart = open();
    cart.add(1, 1);
    const fixture = TestBed.createComponent(CompletePage);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent;
    expect(text).toContain('No order to show');
    expect(text).not.toContain('Thank you');
    expect(document.title).toContain('No order to show');
    expect(cart.items()).toEqual([{ productId: 1, quantity: 1 }]);
  });
});
