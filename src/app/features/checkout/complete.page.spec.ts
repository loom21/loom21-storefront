import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { StorefrontApi } from '../../core/api/storefront-api';
import { CartStore } from '../../core/cart/cart.store';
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

  it('opened without an order, the cart stays', () => {
    const cart = open();
    cart.add(1, 1);
    TestBed.createComponent(CompletePage);
    expect(cart.items()).toEqual([{ productId: 1, quantity: 1 }]);
  });
});
