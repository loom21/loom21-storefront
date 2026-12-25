import type { Quote } from '../api/types';
import { withHeld } from './held';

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
