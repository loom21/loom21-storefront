import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { StorefrontApi } from '../../core/api/storefront-api';
import type { CourierCity, CourierOffice, ShippingMethod } from '../../core/api/types';
import type { DeliveryChoice } from '../../core/courier';
import { TENANT, Tenant } from '../../core/tenant/tenant';
import { ADDRESS_DEBOUNCE_MS, CourierDeliveryComponent, SEARCH_DEBOUNCE_MS } from './courier-delivery.component';

// The office and address pickers (loom21 docs/loom21-couriers-plan.md §7, §8): the city first, then its offices; the
// courier's city, street, number and details; what they give the checkout.

const tenant: Tenant = {
  id: 'picker',
  publishableKey: 'l21_pk_live_x',
  apiBase: 'https://api.test/storefront/v1',
  language: 'bg',
  baseUrl: '',
};

const office = (code: string, city: string, name: string, kind = 'office'): CourierOffice => ({
  code,
  kind,
  name,
  city,
  postcode: '1000',
  address: `адрес ${code}`,
  lat: null,
  lng: null,
});
const OFFICES = [
  office('1290', 'София', 'Еконтомат Mall', 'locker'),
  office('1127', 'София', 'София Център'),
  office('1135', 'София', 'София Лозенец'),
  office('4001', 'Пловдив', 'Пловдив Гара'),
  // Found by "София" in its name, but in another city: not offered under София.
  office('9001', 'Перник', 'Перник до София'),
];
const CITIES: CourierCity[] = [{ id: '41', name: 'София', region: 'София-град', postcode: '1000' }];

const method = (deliveryType: 'office' | 'address'): ShippingMethod => ({
  id: deliveryType === 'office' ? 3 : 4,
  name: 'Еконт',
  price: 4,
  requiresAddress: false,
  allowsCashOnDelivery: false,
  deliveryType,
  courier: 'econt',
  freeOverAmount: null,
  priceIsLive: deliveryType === 'office',
});

function setup(type: 'office' | 'address', api: Partial<Record<'courierOffices' | 'courierCities', ReturnType<typeof vi.fn>>> = {}) {
  vi.useFakeTimers();
  const calls = {
    courierOffices:
      api.courierOffices ?? vi.fn((_: string, q: string) => of(OFFICES.filter(o => o.city.includes(q) || o.name.includes(q)))),
    courierCities: api.courierCities ?? vi.fn(() => of(CITIES)),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      { provide: TENANT, useValue: tenant },
      { provide: StorefrontApi, useValue: calls },
    ],
  });
  const fixture: ComponentFixture<CourierDeliveryComponent> = TestBed.createComponent(CourierDeliveryComponent);
  fixture.componentRef.setInput('method', method(type));
  const choices: (DeliveryChoice | null)[] = [];
  fixture.componentInstance.choice.subscribe(c => choices.push(c));
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const q = <T extends HTMLElement = HTMLElement>(id: string) => el.querySelector<T>(`[data-testid="${id}"]`);
  const type_ = (id: string, value: string) => {
    const input = q<HTMLInputElement>(id)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const wait = (ms: number) => {
    vi.advanceTimersByTime(ms);
    fixture.detectChanges();
  };
  return { fixture, el, q, type: type_, wait, calls, choices };
}

afterEach(() => vi.useRealTimers());

describe('CourierDeliveryComponent, office', () => {
  it('searches after a pause, offers the cities with their offices, then the city’s offices with lockers last', () => {
    const t = setup('office');
    t.type('office-city-search', 'С');
    t.wait(SEARCH_DEBOUNCE_MS);
    expect(t.calls.courierOffices).not.toHaveBeenCalled(); // one letter is too little

    t.type('office-city-search', 'Соф');
    t.wait(SEARCH_DEBOUNCE_MS - 1);
    expect(t.calls.courierOffices).not.toHaveBeenCalled();
    t.wait(1);
    expect(t.calls.courierOffices).toHaveBeenCalledWith('econt', 'Соф');
    expect(t.q('city-София')?.textContent).toContain('(3)');
    expect(t.q('city-Перник')).toBeNull();

    t.q('city-София')!.click();
    t.fixture.detectChanges();
    expect(t.q('office-city')?.textContent).toBe('София');
    const offices = [...t.el.querySelectorAll<HTMLInputElement>('input[name="courier-office"]')].map(i => i.value);
    expect(offices).toEqual(['1135', '1127', '1290']); // by name, the locker last; Перник's left out
    expect(t.el.textContent).toContain('Автомат');
    expect(t.choices).toEqual([null]);

    t.q<HTMLInputElement>('office-1135')!.click();
    expect(t.choices.at(-1)).toEqual({
      request: { officeCode: '1135' },
      summary: { kind: 'office', title: 'София Лозенец', lines: ['адрес 1135', '1000 София'], locker: false },
    });
  });

  it('the same text typed again inside the pause, after going back to one letter, searches again', () => {
    const t = setup('office');
    t.type('office-city-search', 'Соф');
    t.wait(SEARCH_DEBOUNCE_MS);
    expect(t.q('city-София')).not.toBeNull();

    t.type('office-city-search', 'С');
    expect(t.q('city-София')).toBeNull(); // cleared at once
    t.wait(SEARCH_DEBOUNCE_MS - 50);
    t.type('office-city-search', 'Соф');
    t.wait(SEARCH_DEBOUNCE_MS);
    expect(t.calls.courierOffices).toHaveBeenCalledTimes(2);
    expect(t.q('city-София')?.textContent).toContain('(3)');
  });

  it('another city lets the office go', () => {
    const t = setup('office');
    t.type('office-city-search', 'Пловдив');
    t.wait(SEARCH_DEBOUNCE_MS);
    t.q('city-Пловдив')!.click();
    t.fixture.detectChanges();
    t.q<HTMLInputElement>('office-4001')!.click();
    t.q('change-city')!.click();
    t.fixture.detectChanges();
    expect(t.choices.at(-1)).toBeNull();
    expect(t.q<HTMLInputElement>('office-city-search')?.value).toBe('Пловдив');
  });

  it('says when nothing matches, also when the search fails, and asks for an office once the buyer tried to order', () => {
    const t = setup('office', { courierOffices: vi.fn(() => throwError(() => new Error('down'))) });
    t.type('office-city-search', 'Смолян');
    t.wait(SEARCH_DEBOUNCE_MS);
    expect(t.el.textContent).toContain('Куриерът няма такова населено място.');
    expect(t.q('office-error')).toBeNull();
    t.fixture.componentRef.setInput('invalid', true);
    t.fixture.detectChanges();
    expect(t.q('office-error')?.textContent).toContain('Изберете офис или автомат');
    expect(t.fixture.componentInstance.flush()).toBeNull();
  });
});

describe('CourierDeliveryComponent, address', () => {
  it('the courier’s city, then street, number and details, given after a pause', () => {
    const t = setup('address');
    t.type('address-city-search', 'соф');
    t.wait(SEARCH_DEBOUNCE_MS);
    expect(t.calls.courierCities).toHaveBeenCalledWith('econt', 'соф');
    t.q('city-41')!.click();
    t.fixture.detectChanges();
    expect(t.q('address-city')?.textContent).toBe('1000 София');
    expect(t.choices).toEqual([null]); // no street yet

    t.type('street', 'ул. Раковски');
    t.type('number', '12');
    expect(t.choices).toEqual([null]);
    t.wait(ADDRESS_DEBOUNCE_MS);
    expect(t.choices.at(-1)?.request).toEqual({ cityId: '41', street: 'ул. Раковски', number: '12', details: null });
    expect(t.choices.length).toBe(2); // once, after the last keystroke
  });

  it('flush gives what is typed without waiting; a street without a city from the list is no address', () => {
    const t = setup('address');
    t.type('street', 'ул. Раковски');
    expect(t.fixture.componentInstance.flush()).toBeNull();
    t.fixture.componentRef.setInput('invalid', true);
    t.fixture.detectChanges();
    expect(t.q('city-error')).not.toBeNull();
    expect(t.q('street-error')).toBeNull();
  });
});
