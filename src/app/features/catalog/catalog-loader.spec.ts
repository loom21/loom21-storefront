import { firstValueFrom, of } from 'rxjs';
import type { ProductQuery, StorefrontApi } from '../../core/api/storefront-api';
import { loadFiltered, pageOrLast } from './catalog-loader';
import { NO_FILTERS } from './filters';

/** An API with `total` products, 24 a page, and the pages it was asked for. */
function shop(total: number) {
  const asked: number[] = [];
  const api = {
    products: (query: ProductQuery) => {
      const page = query.page ?? 1;
      asked.push(page);
      const count = Math.max(0, Math.min(24, total - (page - 1) * 24));
      return of({ items: Array.from({ length: count }, (_, i) => ({ id: i })), page, pageSize: 24, totalCount: total });
    },
    facets: () => of(null),
  } as unknown as StorefrontApi;
  return { api, asked };
}

describe('a page past the last one', () => {
  it('is the last page; a page there is, and an empty list, are asked for once', async () => {
    const some = shop(60);
    const past = await firstValueFrom(pageOrLast(some.api, { page: 9 }));
    expect([past.page, past.items.length]).toEqual([3, 12]);
    expect(some.asked).toEqual([9, 3]);
    await firstValueFrom(pageOrLast(some.api, { page: 3 }));
    expect(some.asked).toEqual([9, 3, 3]);

    const none = shop(0);
    expect((await firstValueFrom(pageOrLast(none.api, { page: 9 }))).items).toEqual([]);
    expect(none.asked).toEqual([9]);
  });

  it('with the sidebar too, but for an unfiltered collection, which is a 404', async () => {
    const page = async (query: ProductQuery, available = false) =>
      (await firstValueFrom(loadFiltered(shop(60).api, { ...query, page: 9 }, { ...NO_FILTERS, available }))).products.items.length;
    expect(await page({ q: 'honey' })).toBe(12);
    expect(await page({ category: 'honey' }, true)).toBe(12);
    expect(await page({ category: 'honey' })).toBe(0);
  });
});
