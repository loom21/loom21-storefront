import { convertToParamMap } from '@angular/router';
import type { ProductFacets } from '../../core/api/types';
import {
  NO_FILTERS,
  filterChips,
  filterCount,
  filterParams,
  filterQuery,
  isFiltered,
  joinValues,
  readFilters,
  splitValues,
  toggled,
} from './filters';

const read = (query: Record<string, string | string[]>, withCategory = false) => readFilters(convertToParamMap(query), withCategory);

const facets: ProductFacets = {
  total: 3,
  categories: [{ slug: 'honey', name: 'Honey', count: 3 }],
  brands: [{ slug: 'acme', name: 'Acme', count: 2 }],
  price: { min: 6, max: 30 },
  availability: { inStock: 2, outOfStock: 1 },
  fields: [{ name: 'size', label: 'Size', values: [{ value: 'S', count: 1 }] }],
};

describe('collection filters in the URL (M4)', () => {
  it('reads nothing from a page without filters', () => {
    expect(read({ q: 'honey', sort: 'name', page: '2' })).toEqual(NO_FILTERS);
    expect(isFiltered(read({}))).toBe(false);
  });

  it('reads comma lists and repeated names (a form submitted without JavaScript) the same', () => {
    const a = read({ brand: 'acme,hive-co', 'f.size': 'S,M' });
    const b = read({ brand: ['acme', 'hive-co'], 'f.size': ['S', 'M'] });
    expect(a).toEqual(b);
    expect(a.brands).toEqual(['acme', 'hive-co']);
    expect(a.fields).toEqual({ size: ['S', 'M'] });
    expect(filterCount(a)).toBe(4);
  });

  it('values with a comma, a backslash or both survive the page address and are the same for the API', () => {
    const values = ['1,5 kg', '2 kg', 'S\\M', 'a\\,b', '\\', ',', 'end\\', '\\\\server', 'x\\\\\\y'];
    expect(splitValues(joinValues(values))).toEqual(values);
    for (const v of values) expect(splitValues(joinValues([v]))).toEqual([v]);

    const f = { ...NO_FILTERS, brands: ['a,b'], fields: { weight: values } };
    const params = filterParams(f);
    expect(read({ brand: params['brand'], 'f.weight': params['f.weight'] })).toEqual(f);
    expect(filterQuery(f)).toEqual({ brand: params['brand'], fields: { weight: params['f.weight'] } });
    // A form submitted without JavaScript repeats the name, each value escaped by itself.
    expect(read({ 'f.weight': values.map(v => joinValues([v])) }).fields).toEqual({ weight: values });
  });

  it('writes a comma as the API documents it, reads its fully escaped form, and leaves plain values and older links as they were', () => {
    expect(joinValues(['1,5 kg', '2 kg'])).toBe('1\\,5 kg,2 kg');
    expect(joinValues(['paper', 'S\\M'])).toBe('paper,S\\M');
    expect(splitValues('S\\\\M,S\\M')).toEqual(['S\\M', 'S\\M']);
    expect(read({ 'f.material': 'paper,linen' }).fields).toEqual({ material: ['paper', 'linen'] });
  });

  it('takes prices as numbers (a comma as the decimal point), swaps a reversed range and drops what is not a price', () => {
    expect(read({ priceMin: '10,5', priceMax: '20' })).toMatchObject({ priceMin: 10.5, priceMax: 20 });
    expect(read({ priceMin: '30', priceMax: '10' })).toMatchObject({ priceMin: 10, priceMax: 30 });
    expect(read({ priceMin: 'abc', priceMax: '-4' })).toMatchObject({ priceMin: null, priceMax: null });
    expect(filterCount(read({ priceMin: '1', priceMax: '2' }))).toBe(1);
  });

  it('reads availability only as 1, a field only with a sane name and values, and the category only on /search', () => {
    expect(read({ available: 'true' }).available).toBe(false);
    expect(read({ available: '1' }).available).toBe(true);
    expect(read({ 'f.': 'x', 'f.a b': 'x', 'f.size': ' , ' }).fields).toEqual({});
    expect(read({ category: 'honey' }).category).toBeNull();
    expect(read({ category: 'honey' }, true).category).toBe('honey');
  });

  it('reads a field with any name the merchant can give it: no spaces, any alphabet, up to 100 characters', () => {
    for (const name of ['цвят', 'größe', 'size.cm', 'a=b', 'ъ'.repeat(100)]) {
      const f = { ...NO_FILTERS, fields: { [name]: ['Червен', 'Син'] } };
      expect(read({ [`f.${name}`]: filterParams(f)[`f.${name}`] })).toEqual(f);
      expect(filterQuery(f)).toEqual({ fields: { [name]: 'Червен,Син' } });
    }
    expect(read({ ['f.' + 'ъ'.repeat(101)]: 'x', 'f.цвят на рамката': 'x' }).fields).toEqual({});
  });

  it('gives the API its parameters, and nothing for no filters', () => {
    expect(filterQuery(NO_FILTERS)).toEqual({});
    expect(filterQuery(read({ category: 'honey', priceMin: '5', available: '1', brand: 'a,b', 'f.size': 'S,M' }, true))).toEqual({
      category: 'honey',
      priceMin: 5,
      available: true,
      brand: 'a,b',
      fields: { size: 'S,M' },
    });
  });

  it('replaces every filter parameter and the page, keeping q, sort and the preview token', () => {
    const current = { q: 'x', sort: 'name', preview: 'tok', page: '3', 'f.color': 'Red', brand: 'acme' };
    const params = filterParams({ ...NO_FILTERS, fields: { size: ['S'] } }, current);
    expect(params).toMatchObject({ 'f.color': null, brand: null, 'f.size': 'S', page: null, available: null });
    expect(params).not.toHaveProperty('q');
    expect(params).not.toHaveProperty('sort');
    expect(params).not.toHaveProperty('preview');
  });

  it('toggles one value of a list filter, dropping a field with none left', () => {
    const f = read({ brand: 'acme', 'f.size': 'S' });
    expect(toggled(f, 'brand', 'hive').brands).toEqual(['acme', 'hive']);
    expect(toggled(f, 'brand', 'acme').brands).toEqual([]);
    expect(toggled(f, 'field', 'S', 'size').fields).toEqual({});
    expect(toggled(f, 'field', 'M', 'size').fields).toEqual({ size: ['S', 'M'] });
  });

  it('shows one chip per choice, named from the facets, each removing only itself', () => {
    const f = read({ category: 'honey', priceMin: '5', available: '1', brand: 'acme,gone', 'f.size': 'S' }, true);
    const chips = filterChips(f, facets, { available: 'In stock', price: (min, max) => `${min}–${max}` });
    expect(chips.map(c => c.label)).toEqual(['Honey', '5–null', 'In stock', 'Acme', 'gone', 'Size: S']);
    expect(chips[3].without.brands).toEqual(['gone']);
    expect(chips[1].without).toMatchObject({ priceMin: null, priceMax: null, available: true });
    expect(filterChips(NO_FILTERS, facets, { available: '', price: () => '' })).toEqual([]);
  });
});
