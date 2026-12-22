import type { CourierOffice } from './api/types';
import { addressChoice, courierPhone, freeDeliveryHint, isCourierMethod, officeChoice, officeCities } from './courier';

// Courier delivery's rules in the store (loom21 docs/loom21-couriers-plan.md §5, §7, §8): the phone as the API keeps it
// (StorefrontPhones.Normalize), the office picker's cities, free delivery and what the confirmation page shows.

const office = (code: string, city: string, kind = 'office', name = `${city} ${code}`): CourierOffice => ({
  code,
  kind,
  name,
  city,
  postcode: '1000',
  address: `ул. ${code}`,
  lat: null,
  lng: null,
});

describe('courierPhone', () => {
  it('gives Bulgarian numbers as +359…', () => {
    expect(courierPhone('0888 123 456')).toBe('+359888123456');
    expect(courierPhone('02/987-65-43')).toBe('+35929876543');
    expect(courierPhone('359888123456')).toBe('+359888123456');
    expect(courierPhone('+359 (888) 123-456')).toBe('+359888123456');
    expect(courierPhone('00359888123456')).toBe('+359888123456');
  });

  it('keeps other numbers of 6 to 20 digits, with their +', () => {
    expect(courierPhone('+44 20 7946 0958')).toBe('+442079460958');
    expect(courierPhone('0049 30 1234567')).toBe('+49301234567');
    expect(courierPhone('123456')).toBe('123456');
  });

  it('refuses what a courier can’t call', () => {
    for (const bad of ['', '   ', null, undefined, '12345', '088 abc 456', '1'.repeat(21), '+' + '1'.repeat(41), 'ext. 12345'])
      expect(courierPhone(bad)).toBeNull();
  });
});

describe('isCourierMethod', () => {
  it('is an office or address method, never a flat one', () => {
    expect(isCourierMethod({ deliveryType: 'office' })).toBe(true);
    expect(isCourierMethod({ deliveryType: 'address' })).toBe(true);
    expect(isCourierMethod({ deliveryType: 'flat' })).toBe(false);
    expect(isCourierMethod(null)).toBe(false);
  });
});

describe('officeCities', () => {
  const offices = [office('1', 'София'), office('2', 'София', 'locker'), office('3', 'Пловдив'), office('4', 'Нови Искър')];

  it('lists each matching city once with its offices, the closest match first', () => {
    expect(officeCities(offices, 'соф')).toEqual([{ city: 'София', count: 2 }]);
    expect(officeCities(offices, 'и')).toEqual([
      { city: 'София', count: 2 },
      { city: 'Пловдив', count: 1 },
      { city: 'Нови Искър', count: 1 },
    ]);
    expect(officeCities(offices, 'Пловдив')[0]).toEqual({ city: 'Пловдив', count: 1 });
  });

  it('leaves out offices found by their name or address only', () => {
    expect(officeCities([office('5', 'Варна', 'office', 'Офис София')], 'София')).toEqual([]);
  });
});

describe('freeDeliveryHint', () => {
  it('says what is missing for the lowest threshold', () => {
    expect(freeDeliveryHint([{ freeOverAmount: 50 }, { freeOverAmount: 80 }], 37.6)).toEqual({ missing: 12.4, reached: false });
  });

  it('is reached when every method is free, not while one still costs', () => {
    expect(freeDeliveryHint([{ freeOverAmount: 50 }, { freeOverAmount: 80 }], 60)).toEqual({ missing: null, reached: false });
    expect(freeDeliveryHint([{ freeOverAmount: 50 }, { freeOverAmount: null }], 60)).toEqual({ missing: null, reached: false });
    expect(freeDeliveryHint([{ freeOverAmount: 50 }, { freeOverAmount: 80 }], 80)).toEqual({ missing: null, reached: true });
  });

  it('says nothing without a threshold or a quote', () => {
    expect(freeDeliveryHint([{ freeOverAmount: null }], 10)).toEqual({ missing: null, reached: false });
    expect(freeDeliveryHint([{ freeOverAmount: 50 }], null)).toEqual({ missing: null, reached: false });
  });
});

describe('delivery choices', () => {
  it('an office: its code for the API, its name and address for the confirmation page', () => {
    expect(officeChoice(office('1290', 'София', 'locker', 'Еконтомат Mall'))).toEqual({
      request: { officeCode: '1290' },
      summary: { kind: 'office', title: 'Еконтомат Mall', lines: ['ул. 1290', '1000 София'], locker: true },
    });
  });

  it('an address: only once the city is picked and the street filled in, trimmed', () => {
    const city = { id: '41', name: 'София', region: 'София-град', postcode: '1000' };
    expect(addressChoice(null, 'ул. Раковски', '1', '')).toBeNull();
    expect(addressChoice(city, '  ', '1', '')).toBeNull();
    expect(addressChoice(city, ' ул. Раковски ', ' 12 ', ' бл. 3, ет. 2 ')).toEqual({
      request: { cityId: '41', street: 'ул. Раковски', number: '12', details: 'бл. 3, ет. 2' },
      summary: { kind: 'address', title: 'ул. Раковски 12', lines: ['бл. 3, ет. 2', '1000 София'] },
    });
    expect(addressChoice(city, 'ж.к. Младост', '', '')?.request).toEqual({
      cityId: '41',
      street: 'ж.к. Младост',
      number: null,
      details: null,
    });
  });
});
