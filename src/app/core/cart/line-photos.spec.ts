import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { StorefrontApi } from '../api/storefront-api';
import type { Product } from '../api/types';
import { LinePhotos } from './line-photos';

const withPhoto = (thumb: string | null) => ({ images: thumb ? [{ thumb }] : [] }) as unknown as Product;

function setup(product: (id: string) => unknown) {
  const api = { product: vi.fn(product) };
  TestBed.configureTestingModule({ providers: [{ provide: StorefrontApi, useValue: api }] });
  return { api, photos: TestBed.inject(LinePhotos) };
}

describe("the cart lines' photos", () => {
  it('are asked for once, also on a later visit to the cart', () => {
    const { api, photos } = setup(id => of(withPhoto(id === '1' ? '/a.webp' : null)));
    photos.load([1, 2]);
    photos.retryFailed();
    photos.load([1, 2, 3]);
    expect(api.product.mock.calls.map(c => c[0])).toEqual(['1', '2', '3']);
    expect(photos.photos()).toEqual({ 1: '/a.webp', 2: null, 3: null });
  });

  it('that failed are asked for again on the next visit only', () => {
    let down = true;
    const { api, photos } = setup(() => (down ? throwError(() => new HttpErrorResponse({ status: 500 })) : of(withPhoto('/a.webp'))));
    photos.load([1]);
    photos.load([1]);
    expect(api.product).toHaveBeenCalledTimes(1);
    expect(photos.photos()).toEqual({ 1: null });
    down = false;
    photos.retryFailed();
    photos.load([1]);
    expect(photos.photos()).toEqual({ 1: '/a.webp' });
  });

  it('stop at too many requests: the rest are left for the next visit', () => {
    const answers: Subject<Product>[] = [];
    const { api, photos } = setup(() => {
      const answer = new Subject<Product>();
      answers.push(answer);
      return answer;
    });
    const ids = Array.from({ length: 50 }, (_, i) => i + 1);
    photos.load(ids);
    expect(api.product).toHaveBeenCalledTimes(4);
    answers[0].error(new HttpErrorResponse({ status: 429 }));
    expect(api.product).toHaveBeenCalledTimes(4);
    expect(photos.photos()[50]).toBeNull();
    photos.retryFailed();
    photos.load(ids);
    expect(api.product.mock.calls.length).toBeGreaterThan(4);
  });
});
