import type { Product, Quote } from '../api/types';
import { productWithHeld, withHeld } from './held';

const quote = (quantity: number, maxQuantity: number, code: string | null): Quote =>
  ({
    lines: [{ productId: 1, name: 'Vase', quantity, maxQuantity, availability: maxQuantity ? 'low_stock' : 'out_of_stock' }],
    warnings: code ? [{ code, productId: 1, message: '' }] : [],
  }) as unknown as Quote;

describe("a quote while the buyer's own checkout holds stock", () => {
  it('the last piece, held by the buyer, is not sold out', () => {
    const q = withHeld(quote(1, 0, 'out_of_stock'), [{ productId: 1, quantity: 1 }]);
    expect(q.lines[0]).toMatchObject({ maxQuantity: 1, availability: 'low_stock' });
    expect(q.warnings).toEqual([]);
  });

  it('three in stock, two held: all three can be ordered, a fourth is over the most', () => {
    const held = [{ productId: 1, quantity: 2 }];
    expect(withHeld(quote(3, 1, 'quantity_over_max'), held).warnings).toEqual([]);
    const over = withHeld(quote(4, 1, 'quantity_over_max'), held);
    expect(over.lines[0].maxQuantity).toBe(3);
    expect(over.warnings.map(w => w.code)).toEqual(['quantity_over_max']);
  });

  it('sold out to others beyond what is held: over the most, not sold out', () => {
    expect(withHeld(quote(2, 0, 'out_of_stock'), [{ productId: 1, quantity: 1 }]).warnings.map(w => w.code)).toEqual(['quantity_over_max']);
  });

  it('other products and other warnings stay as the API gave them', () => {
    const sold = quote(1, 0, 'out_of_stock');
    expect(withHeld(sold, [{ productId: 2, quantity: 1 }])).toEqual(sold);
    const promo = quote(1, 5, 'promo_expired');
    expect(withHeld(promo, [{ productId: 1, quantity: 1 }]).warnings).toEqual(promo.warnings);
  });
});

describe("a product while the buyer's own checkout holds stock", () => {
  const stock = (maxQuantity: number) => ({ status: maxQuantity ? 'in_stock' : 'out_of_stock', quantity: null, maxQuantity });
  const product = (fields: object) => ({ id: 1, isService: false, variants: [], ...fields }) as unknown as Product;
  const held = (items: Record<number, number>) => (id: number) => items[id] ?? 0;

  it('the last piece, held by the buyer, is not sold out', () => {
    expect(productWithHeld(product({ availability: stock(0) }), held({ 1: 1 })).availability).toMatchObject({
      status: 'low_stock',
      maxQuantity: 1,
    });
    expect(productWithHeld(product({ availability: stock(2) }), held({ 1: 3 })).availability).toMatchObject({
      status: 'in_stock',
      maxQuantity: 5,
    });
  });

  it('a held variant is back, and its group with it; the others stay as they were', () => {
    const group = product({
      availability: stock(0),
      variants: [
        { id: 11, availability: stock(0) },
        { id: 12, availability: stock(0) },
      ],
    });
    const mine = productWithHeld(group, held({ 11: 2 }));
    expect(mine.availability).toMatchObject({ status: 'low_stock', maxQuantity: 2 });
    expect(mine.variants.map(v => v.availability.status)).toEqual(['low_stock', 'out_of_stock']);
  });

  it('exact stock: the count has what the buyer holds in it, never "0 left"', () => {
    const exact = (quantity: number, maxQuantity = quantity) => ({ ...stock(maxQuantity), quantity });
    expect(productWithHeld(product({ availability: exact(0) }), held({ 1: 1 })).availability).toEqual({
      status: 'low_stock',
      quantity: 1,
      maxQuantity: 1,
    });
    expect(productWithHeld(product({ availability: exact(1) }), held({ 1: 2 })).availability.quantity).toBe(3);

    // A group counts its best-stocked variant, also when more is in stock than one line may order.
    const group = product({
      availability: exact(20, 10),
      variants: [
        { id: 11, availability: exact(20, 10) },
        { id: 12, availability: exact(15, 10) },
      ],
    });
    const mine = productWithHeld(group, held({ 12: 3 }));
    expect(mine.availability.quantity).toBe(20);
    expect(mine.variants.map(v => v.availability.quantity)).toEqual([20, 18]);
  });

  it('nothing of it held, or a service: the very same product', () => {
    const p = product({ availability: stock(0) });
    expect(productWithHeld(p, held({ 2: 1 }))).toBe(p);
    const service = product({ isService: true, availability: stock(9) });
    expect(productWithHeld(service, held({ 1: 1 }))).toBe(service);
  });
});
