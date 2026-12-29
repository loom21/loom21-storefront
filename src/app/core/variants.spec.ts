import type { Availability, Product, ProductImage, ProductVariant } from './api/types';
import { groupPhotos, initialSelection, isGroup, optionStates, pick, pricedFrom, selectedVariant, shownProduct } from './variants';

const photo = (name: string): ProductImage => ({ thumb: name, normal: name, large: name, width: 800, height: 800 });
const stock = (n: number): Availability => ({
  status: n <= 0 ? 'out_of_stock' : n <= 2 ? 'low_stock' : 'in_stock',
  quantity: n,
  maxQuantity: Math.min(n, 10),
});
const variant = (id: number, optionValues: string[], price: number, n: number, images: ProductImage[] = []): ProductVariant => ({
  id,
  optionValues,
  code: `TS-${id}`,
  price,
  priceSats: price * 1000,
  priceTiers: id === 1 ? [{ minQuantity: 3, unitPrice: 18 }] : [],
  availability: stock(n),
  images,
});

function product(extra: Partial<Product> = {}): Product {
  return {
    id: 100,
    slug: 't-shirt',
    name: 'T-shirt',
    price: 20,
    priceSats: 20_000,
    priceTiers: [],
    code: 'TS',
    images: [photo('group')],
    availability: stock(8),
    options: [
      { name: 'Size', values: ['S', 'M'] },
      { name: 'Colour', values: ['White', 'Black'] },
    ],
    variants: [
      variant(1, ['S', 'White'], 20, 5),
      variant(2, ['S', 'Black'], 24, 2, [photo('black')]),
      variant(3, ['M', 'White'], 20, 8),
      variant(4, ['M', 'Black'], 24, 0),
    ],
    selectedVariantId: null,
    ...extra,
  } as Product;
}

/** The values that can be picked, per option. */
const available = (p: Product, selection: (string | null)[]) =>
  optionStates(p, selection).map(o => o.values.filter(v => v.available).map(v => v.value));

describe('what is picked when the page opens', () => {
  it('nothing, when there is a choice to make', () => {
    expect(initialSelection(product(), null)).toEqual([null, null]);
  });

  it("?v='s variant, before the one whose id the address has", () => {
    expect(initialSelection(product({ selectedVariantId: 2 }), 3)).toEqual(['M', 'White']);
    expect(initialSelection(product({ selectedVariantId: 2 }), null)).toEqual(['S', 'Black']);
  });

  it('an unknown ?v= is ignored', () => {
    expect(initialSelection(product(), 999)).toEqual([null, null]);
    expect(initialSelection(product({ selectedVariantId: 2 }), 999)).toEqual(['S', 'Black']);
  });

  it('the only variant, when there is one', () => {
    const only = product({ options: [{ name: 'Size', values: ['S'] }], variants: [variant(1, ['S'], 20, 5)] });
    expect(initialSelection(only, null)).toEqual(['S']);
  });
});

describe('picking', () => {
  it('a variant is picked only once every option has a value', () => {
    const p = product();
    let selection = pick([null, null], 0, 'S');
    expect(selectedVariant(p, selection)).toBeNull();
    selection = pick(selection, 1, 'Black');
    expect(selectedVariant(p, selection)?.id).toBe(2);
    expect(selectedVariant(p, pick(selection, 1, null))).toBeNull();
  });

  it('values match in any case, as the API lists them once', () => {
    const p = product({ variants: [variant(1, ['s', 'WHITE'], 20, 5)] });
    expect(selectedVariant(p, ['S', 'White'])?.id).toBe(1);
  });

  it('a value with no variant in stock among the other picks is not available, from either side', () => {
    const p = product();
    expect(available(p, [null, null])).toEqual([
      ['S', 'M'],
      ['White', 'Black'],
    ]);
    expect(available(p, ['M', null])).toEqual([['S', 'M'], ['White']]);
    expect(available(p, [null, 'Black'])).toEqual([['S'], ['White', 'Black']]);
  });

  it('a combination the merchant never made is not available either', () => {
    const p = product();
    p.variants = p.variants.filter(v => v.id !== 4);
    expect(available(p, ['M', null])[1]).toEqual(['White']);
    expect(selectedVariant(p, ['M', 'Black'])).toBeNull();
  });

  it('a sold-out variant from a link is picked, and marked as not available', () => {
    const states = optionStates(product(), initialSelection(product(), 4));
    expect(states[0].values[1]).toEqual({ value: 'M', selected: true, available: false });
    expect(states[1].values[1]).toEqual({ value: 'Black', selected: true, available: false });
  });
});

describe('what the page shows', () => {
  it('the group without its stock number until a variant is picked, priced "from" when they differ', () => {
    const p = product();
    const shown = shownProduct(p, null);
    expect(shown.id).toBe(100);
    expect(shown.availability).toEqual({ status: 'in_stock', quantity: null, maxQuantity: 8 });
    expect(pricedFrom(p)).toBe(true);
    expect(pricedFrom(product({ variants: [variant(1, ['S', 'White'], 20, 5), variant(3, ['M', 'White'], 20, 8)] }))).toBe(false);
  });

  it("before a pick, the group's photos and then the first of each variant that has its own, a shared one once", () => {
    const shown = (p: Product) => groupPhotos(p).map(({ large, option }) => [large, option]);
    expect(shown(product())).toEqual([
      ['group', null],
      ['black', 'S / Black'],
    ]);
    const p = product({
      variants: [
        variant(1, ['S', 'White'], 20, 5, [photo('white'), photo('white-back')]),
        variant(2, ['S', 'Black'], 24, 2, [photo('black')]),
        variant(3, ['M', 'White'], 20, 8, [photo('white')]),
        variant(4, ['M', 'Black'], 24, 0),
      ],
    });
    expect(shown(p)).toEqual([
      ['group', null],
      ['white', 'S / White'],
      ['black', 'S / Black'],
    ]);
    expect(shown({ ...p, images: [] })[0]).toEqual(['white', 'S / White']);
  });

  it("the picked variant's id, price, sats, tiers, stock, code and photos", () => {
    const p = product();
    const black = shownProduct(p, p.variants[1]);
    expect(black).toMatchObject({ id: 2, price: 24, priceSats: 24_000, code: 'TS-2', name: 'T-shirt', slug: 't-shirt' });
    expect(black.availability.status).toBe('low_stock');
    expect(black.images[0].large).toBe('black');
    const white = shownProduct(p, p.variants[0]);
    expect(white.priceTiers).toHaveLength(1);
    expect(white.images).toBe(p.images); // none of its own
  });

  it('a product without variants as it is, also from an API that has no such fields yet', () => {
    const simple = product({ options: [], variants: [] });
    expect(isGroup(simple)).toBe(false);
    expect(shownProduct(simple, null)).toBe(simple);
    const old = product();
    delete (old as Partial<Product>).options;
    delete (old as Partial<Product>).variants;
    expect(isGroup(old)).toBe(false);
    expect(initialSelection(old, 3)).toEqual([]);
    expect(optionStates(old, [])).toEqual([]);
    expect(pricedFrom(old)).toBe(false);
  });
});
