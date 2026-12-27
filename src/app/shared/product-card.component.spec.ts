import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { Category, ProductSummary } from '../core/api/types';
import { artworkKind, galleryStatus } from '../core/gallery';
import en from '../core/i18n/en.json';
import { StoreConfig } from '../core/store/store-config';
import { TENANT, Tenant } from '../core/tenant/tenant';
import { ProductCardComponent } from './product-card.component';

const tenant: Tenant = {
  id: 'tiles',
  publishableKey: 'l21_pk_live_x',
  apiBase: 'https://api.test/storefront/v1',
  language: 'en',
  baseUrl: 'https://shop.test',
};

const categories = [
  { id: 'herbaria', slug: 'herbarii', name: 'Хербарии' },
  { id: 'prints', slug: 'printove', name: 'Принтове' },
] as Category[];

/** The text under the tile's name. */
function tile(over: { kind?: string | null; stock: number; category: string; price?: number }, gallery = true): string {
  const { stock, category, price = 120, ...rest } = over;
  const product = {
    id: 1,
    slug: 'piece',
    name: 'Piece',
    categoryId: category,
    isService: false,
    price,
    priceSats: null,
    image: null,
    availability: { status: stock ? 'available' : 'out_of_stock', quantity: null, maxQuantity: stock },
    canQuickAdd: false,
    hasVariants: false,
    priceFrom: false,
    ...rest,
  } as unknown as ProductSummary;
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [{ provide: TENANT, useValue: tenant }, provideRouter([])] });
  const config = TestBed.inject(StoreConfig);
  config.categories.set(categories);
  vi.spyOn(config, 'price').mockImplementation(amount => `€${amount}`);
  if (gallery) (config as unknown as { gallery: () => boolean }).gallery = () => true;
  const fixture = TestBed.createComponent(ProductCardComponent);
  fixture.componentRef.setInput('product', product);
  fixture.detectChanges();
  return (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ').replace('Piece', '').trim();
}

describe("a gallery tile's label", () => {
  const PRICE = '€120';
  const MADE = `${PRICE} · ${en['gallery.status.madeToOrder']}`;
  const SOLD = en['gallery.sold'];
  const OUT = en['gallery.outOfStock'];

  // kind, collection, with stock, without
  const cases: [string | null | undefined, string, string, string][] = [
    ['original', 'herbaria', PRICE, SOLD],
    ['original', 'prints', PRICE, SOLD],
    ['edition', 'herbaria', PRICE, OUT],
    ['edition', 'prints', PRICE, OUT],
    ['made-to-order', 'herbaria', PRICE, MADE],
    ['made-to-order', 'prints', PRICE, MADE],
    ['Made to order', 'prints', PRICE, MADE],
    // Without a kind, or with one it doesn't know, or from an older API (missing): guessed from the collection.
    [null, 'herbaria', PRICE, SOLD],
    [null, 'prints', PRICE, OUT],
    ['print', 'herbaria', PRICE, SOLD],
    [undefined, 'herbaria', PRICE, SOLD],
    [undefined, 'prints', PRICE, OUT],
  ];

  for (const [kind, category, available, without] of cases)
    it(`kind ${kind} in ${category}: "${available}" with stock, "${without}" without, as its own page says`, () => {
      expect(tile({ kind, category, stock: 1 })).toBe(available);
      expect(tile({ kind, category, stock: 0 })).toBe(without);

      // The product page reads the same value from the custom fields.
      const customFields = kind == null ? [] : [{ name: 'kind', label: 'Kind', value: kind }];
      const page = galleryStatus(
        { availability: { status: 'out_of_stock', quantity: null, maxQuantity: 0 } },
        artworkKind(
          { isService: false, customFields },
          categories.find(c => c.id === category),
        ),
      );
      expect(without).toContain(en[`gallery.status.${page}` as keyof typeof en]);
    });

  it('made to order without a price: on request, and still made to order', () => {
    expect(tile({ kind: 'made-to-order', category: 'prints', stock: 0, price: 0 })).toBe(
      `${en['gallery.priceOnRequest']} · ${en['gallery.status.madeToOrder']}`,
    );
  });

  it('the default card says nothing of the kind', () => {
    const plain = tile({ kind: null, category: 'prints', stock: 0 }, false);
    expect(tile({ kind: 'made-to-order', category: 'prints', stock: 0 }, false)).toBe(plain);
    expect(plain).not.toContain(en['gallery.status.madeToOrder']);
  });
});
