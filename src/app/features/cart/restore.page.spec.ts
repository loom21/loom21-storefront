import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import en from '../../core/i18n/en.json';
import { ApiError } from '../../core/api/api-error';
import { StorefrontApi } from '../../core/api/storefront-api';
import type { CartRestore, Store } from '../../core/api/types';
import { CartStore, MAX_CART_LINES } from '../../core/cart/cart.store';
import { StoreConfig } from '../../core/store/store-config';
import { TENANT, Tenant } from '../../core/tenant/tenant';
import { RestorePage } from './restore.page';

const tenant: Tenant = {
  id: 'restore-page',
  publishableKey: 'l21_pk_live_x',
  apiBase: 'https://api.test/storefront/v1',
  language: 'en',
  baseUrl: 'https://shop.test',
};

const LINK: CartRestore = {
  items: [
    { productId: 7, quantity: 2 },
    { productId: 9, quantity: 1 },
  ],
};

function setup(token: string | null, answer: () => ReturnType<StorefrontApi['cartRestore']> = () => of(LINK)) {
  localStorage.clear();
  const api = { cartRestore: vi.fn(answer) };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      { provide: TENANT, useValue: tenant },
      { provide: StorefrontApi, useValue: api },
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(token == null ? {} : { t: token }) } } },
    ],
  });
  TestBed.inject(StoreConfig).store.set({ name: 'Bees', currency: 'EUR' } as Store);
  const cart = TestBed.inject(CartStore);
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  const create = () => {
    const fixture = TestBed.createComponent(RestorePage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    return { fixture, page: fixture.componentInstance, q };
  };
  return { api, cart, navigate, create };
}

describe('/cart/restore', () => {
  it('fills an empty cart from the link and opens the cart, saying so', () => {
    const { api, cart, navigate, create } = setup('tok_1');
    create();
    expect(api.cartRestore).toHaveBeenCalledWith('tok_1');
    expect(cart.items()).toEqual(LINK.items);
    expect(cart.restoreNotice()).toBe('done');
    expect(navigate).toHaveBeenCalledWith('/cart', { replaceUrl: true });
  });

  it('asks before replacing a cart that holds something else; Replace takes the link, and drops the old code', () => {
    const { cart, navigate, create } = setup('tok_1');
    cart.add(3, 4);
    cart.setPromo('SAVE10');
    const { fixture, q } = create();
    expect(q('restore-question')?.textContent).toContain(en['restore.replaceCart']);
    expect(cart.items()).toEqual([{ productId: 3, quantity: 4 }]);
    expect(navigate).not.toHaveBeenCalled();

    q('restore-replace')!.click();
    fixture.detectChanges();
    expect(cart.items()).toEqual(LINK.items);
    expect(cart.promo()).toBeNull();
    expect(cart.restoreNotice()).toBe('done');
    expect(navigate).toHaveBeenCalledWith('/cart', { replaceUrl: true });
  });

  it('Keep my cart leaves the cart as it was', () => {
    const { cart, navigate, create } = setup('tok_1');
    cart.add(3, 4);
    const { q } = create();
    q('restore-keep')!.click();
    expect(cart.items()).toEqual([{ productId: 3, quantity: 4 }]);
    expect(cart.restoreNotice()).toBeNull();
    expect(navigate).toHaveBeenCalledWith('/cart', { replaceUrl: true });
  });

  it('does not ask when the cart already holds exactly the link’s items', () => {
    const { cart, create, navigate } = setup('tok_1');
    cart.add(9, 1);
    cart.add(7, 2);
    const { q } = create();
    expect(q('restore-question')).toBeNull();
    expect(navigate).toHaveBeenCalledWith('/cart', { replaceUrl: true });
  });

  it('does not ask either when the link lists a product twice and the cart holds their sum', () => {
    const { cart, create, navigate } = setup('tok_1', () =>
      of({
        items: [
          { productId: 7, quantity: 1 },
          { productId: 7, quantity: 1 },
        ],
      }),
    );
    cart.add(7, 2);
    const { q } = create();
    expect(q('restore-question')).toBeNull();
    expect(cart.items()).toEqual([{ productId: 7, quantity: 2 }]);
    expect(navigate).toHaveBeenCalledWith('/cart', { replaceUrl: true });
  });

  it('an expired or unknown link (404) opens the cart with "This link has expired", the cart untouched', () => {
    const { cart, navigate, create } = setup('tok_old', () =>
      throwError(() => ApiError.from(new HttpErrorResponse({ status: 404, error: { code: 'not_found' } }))),
    );
    cart.add(3, 1);
    create();
    expect(cart.items()).toEqual([{ productId: 3, quantity: 1 }]);
    expect(cart.restoreNotice()).toBe('expired');
    expect(navigate).toHaveBeenCalledWith('/cart', { replaceUrl: true });
  });

  it('no token at all is an expired link, without asking the API', () => {
    const { api, cart, create } = setup(null);
    create();
    expect(api.cartRestore).not.toHaveBeenCalled();
    expect(cart.restoreNotice()).toBe('expired');
  });

  it('the API out of reach: the page says so and stays, the cart untouched', () => {
    const { cart, navigate, create } = setup('tok_1', () => throwError(() => ApiError.from(new HttpErrorResponse({ status: 0 }))));
    cart.add(3, 1);
    const { fixture } = create();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')).not.toBeNull();
    expect(navigate).not.toHaveBeenCalled();
    expect(cart.items()).toEqual([{ productId: 3, quantity: 1 }]);
  });
});

describe('CartStore.replace', () => {
  it('merges repeated products, drops bad lines and keeps at most the cart’s line limit', () => {
    const { cart } = setup(null);
    const many = Array.from({ length: MAX_CART_LINES + 5 }, (_, i) => ({ productId: 100 + i, quantity: 1 }));
    cart.replace([
      { productId: 1, quantity: 2 },
      { productId: 1, quantity: 3 },
      { productId: 2, quantity: 0 },
      { productId: 2.5, quantity: 1 },
      ...many,
    ]);
    expect(cart.items()[0]).toEqual({ productId: 1, quantity: 5 });
    expect(cart.items().some(i => i.productId === 2)).toBe(false);
    expect(cart.items()).toHaveLength(MAX_CART_LINES);
  });
});
