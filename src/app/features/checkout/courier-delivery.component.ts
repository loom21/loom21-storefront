import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subject, catchError, debounceTime, map, of, switchMap } from 'rxjs';
import { StorefrontApi } from '../../core/api/storefront-api';
import type { CourierCity, CourierOffice, ShippingMethod } from '../../core/api/types';
import { DeliveryChoice, addressChoice, officeCities, officeChoice } from '../../core/courier';
import { TPipe } from '../../core/i18n/i18n.service';

/** Wait this long after the last keystroke before asking the API (the lists are cached there, but a phone types slowly). */
export const SEARCH_DEBOUNCE_MS = 250;
/** The street and the details are sent with the quote this long after the last keystroke (a live price per keystroke is too many). */
export const ADDRESS_DEBOUNCE_MS = 400;

/** A search's answer: null while asking (or before any), else the list (empty when nothing matched or the API failed). */
type Found<T> = T[] | null;

/**
 * Where a courier method delivers (loom21 docs/loom21-couriers-plan.md §7), under the delivery choice of the checkout.
 *
 * Office method: the city first (a typeahead over the courier's offices: GET /couriers/{courier}/offices?q=, its cities
 * with how many offices each), then that city's offices and lockers with their address. Address method: the courier's
 * city (GET /couriers/{courier}/cities?q=, its postcode shown), street, number and details.
 *
 * `choice` gives the checkout what the API is sent and what the confirmation page shows, or null while it isn't complete.
 * A new component per method (the checkout tracks it by id), so a choice never carries over to another method.
 */
@Component({
  selector: 'app-courier-delivery',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe],
  template: `
    @if (method().deliveryType === 'office') {
      <fieldset data-testid="courier-office">
        <legend>{{ 'checkout.office' | t }} *</legend>
        @if (city(); as c) {
          <p class="cdel__picked">
            <span data-testid="office-city">{{ c }}</span>
            <button type="button" class="link-button" (click)="changeCity()" data-testid="change-city">
              {{ 'checkout.changeCity' | t }}
            </button>
          </p>
          @if (offices(); as list) {
            @if (list.length) {
              <div role="radiogroup" [attr.aria-label]="'checkout.chooseOffice' | t" class="cdel__offices">
                @for (o of list; track o.code) {
                  <label class="choice cdel__office">
                    <input
                      type="radio"
                      name="courier-office"
                      [value]="o.code"
                      [checked]="office()?.code === o.code"
                      (change)="pickOffice(o)"
                      [attr.data-testid]="'office-' + o.code"
                    />
                    <span
                      >{{ o.name }}
                      @if (o.kind === 'locker') {
                        <span class="badge cdel__locker">{{ 'checkout.locker' | t }}</span>
                      }
                      <small class="muted choice__note">{{ o.address }}</small>
                    </span>
                  </label>
                }
              </div>
            } @else {
              <p class="muted small" role="status">{{ 'checkout.noOffices' | t }}</p>
            }
          } @else {
            <p class="muted small" aria-busy="true">{{ 'checkout.searching' | t }}</p>
          }
        } @else {
          <label class="field">
            <span>{{ 'checkout.chooseCity' | t }}</span>
            <input
              type="search"
              autocomplete="address-level2"
              [placeholder]="'checkout.cityPlaceholder' | t"
              [value]="query()"
              (input)="search($any($event.target).value)"
              [attr.aria-invalid]="invalid()"
              aria-controls="cdel-cities"
              data-testid="office-city-search"
            />
          </label>
          <ul id="cdel-cities" class="cdel__suggest" role="listbox" [attr.aria-label]="'checkout.chooseCity' | t">
            @for (c of officeCities(); track c.city) {
              <li role="option" aria-selected="false">
                <button type="button" (click)="pickCity(c.city)" [attr.data-testid]="'city-' + c.city">
                  {{ c.city }} <span class="muted">({{ c.count }})</span>
                </button>
              </li>
            }
          </ul>
          @if (noMatch()) {
            <p class="muted small" role="status">{{ 'checkout.noCities' | t }}</p>
          }
        }
        @if (invalid() && !office()) {
          <small class="field__error" data-testid="office-error">{{ 'checkout.chooseOffice' | t }}</small>
        }
      </fieldset>
    } @else {
      <fieldset data-testid="courier-address">
        <legend>{{ 'checkout.address' | t }}</legend>
        @if (addressCity(); as c) {
          <div class="field">
            <span>{{ 'checkout.courierCity' | t }} *</span>
            <p class="cdel__picked">
              <span data-testid="address-city">{{ c.postcode ? c.postcode + ' ' : '' }}{{ c.name }}</span>
              @if (c.region && c.region !== c.name) {
                <span class="muted small">{{ c.region }}</span>
              }
              <button type="button" class="link-button" (click)="changeCity()" data-testid="change-city">
                {{ 'checkout.changeCity' | t }}
              </button>
            </p>
          </div>
        } @else {
          <label class="field">
            <span>{{ 'checkout.courierCity' | t }} *</span>
            <input
              type="search"
              autocomplete="address-level2"
              [placeholder]="'checkout.cityPlaceholder' | t"
              [value]="query()"
              (input)="search($any($event.target).value)"
              [attr.aria-invalid]="invalid()"
              aria-controls="cdel-cities"
              data-testid="address-city-search"
            />
          </label>
          <ul id="cdel-cities" class="cdel__suggest" role="listbox" [attr.aria-label]="'checkout.courierCity' | t">
            @for (c of cities() ?? []; track c.id) {
              <li role="option" aria-selected="false">
                <button type="button" (click)="pickAddressCity(c)" [attr.data-testid]="'city-' + c.id">
                  {{ c.name }} <span class="muted">{{ c.postcode }}{{ c.region && c.region !== c.name ? ', ' + c.region : '' }}</span>
                </button>
              </li>
            }
          </ul>
          @if (noMatch()) {
            <p class="muted small" role="status">{{ 'checkout.noCities' | t }}</p>
          }
          @if (invalid()) {
            <small class="field__error" data-testid="city-error">{{ 'checkout.chooseCityFromList' | t }}</small>
          }
        }
        <div class="row">
          <label class="field cdel__street">
            <span>{{ 'checkout.street' | t }} *</span>
            <input
              type="text"
              autocomplete="address-line1"
              maxlength="200"
              [value]="street()"
              (input)="typed('street', $any($event.target).value)"
              [attr.aria-invalid]="invalid() && !street().trim()"
              data-testid="street"
            />
            @if (invalid() && !street().trim()) {
              <small class="field__error" data-testid="street-error">{{ 'checkout.required' | t }}</small>
            }
          </label>
          <label class="field cdel__number">
            <span>{{ 'checkout.number' | t }}</span>
            <input
              type="text"
              maxlength="20"
              [value]="number()"
              (input)="typed('number', $any($event.target).value)"
              data-testid="number"
            />
          </label>
        </div>
        <label class="field">
          <span>{{ 'checkout.details' | t }}</span>
          <input
            type="text"
            autocomplete="address-line2"
            maxlength="200"
            [value]="details()"
            (input)="typed('details', $any($event.target).value)"
            data-testid="details"
          />
        </label>
      </fieldset>
    }
  `,
  styles: `
    .cdel__picked {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 6px 12px;
      margin: 10px 0 4px;
      font-weight: 600;
    }
    .cdel__suggest {
      list-style: none;
      margin: 4px 0 0;
      padding: 0;
    }
    .cdel__suggest:empty {
      display: none;
    }
    .cdel__suggest button {
      display: block;
      width: 100%;
      text-align: left;
      padding: 10px 12px;
      min-height: 44px;
      border: 1px solid var(--border);
      border-top-width: 0;
      background: var(--bg);
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    .cdel__suggest li:first-child button {
      border-top-width: 1px;
    }
    .cdel__suggest button:hover,
    .cdel__suggest button:focus-visible {
      background: var(--surface);
    }
    .cdel__offices {
      max-height: 22rem;
      overflow-y: auto;
    }
    .cdel__office {
      align-items: flex-start;
      border-top: 1px solid var(--border);
    }
    .cdel__office:first-child {
      border-top: 0;
    }
    .cdel__office input {
      margin-top: 4px;
    }
    .cdel__locker {
      margin-left: 6px;
      font-size: 0.75rem;
      vertical-align: middle;
    }
    .cdel__street {
      flex: 3 1 200px;
    }
    .cdel__number {
      flex: 1 1 80px;
    }
  `,
})
export class CourierDeliveryComponent {
  private readonly api = inject(StorefrontApi);

  readonly method = input.required<ShippingMethod>();
  /** Show what is missing (the buyer tried to place the order). */
  readonly invalid = input(false);
  readonly choice = output<DeliveryChoice | null>();

  /** What the buyer typed in the city search. */
  readonly query = signal('');
  /** The offices the city search found (office method), or the cities (address method). */
  private readonly found = signal<Found<CourierOffice | CourierCity>>(null);
  readonly officeCities = computed(() => officeCities((this.found() ?? []) as CourierOffice[], this.query()));
  readonly cities = computed(() => this.found() as Found<CourierCity>);
  /** A search came back with nothing to choose from. */
  readonly noMatch = computed(() => {
    const found = this.found();
    if (found === null || this.query().trim().length < 2) return false;
    return this.method().deliveryType === 'office' ? this.officeCities().length === 0 : found.length === 0;
  });

  /** Office method: the city picked, its offices (null while loading), the office picked. */
  readonly city = signal<string | null>(null);
  readonly offices = signal<Found<CourierOffice>>(null);
  readonly office = signal<CourierOffice | null>(null);

  /** Address method: the courier's city picked, the street, number and details. */
  readonly addressCity = signal<CourierCity | null>(null);
  readonly street = signal('');
  readonly number = signal('');
  readonly details = signal('');

  private readonly searches = new Subject<string>();
  private readonly cityOffices = new Subject<string>();
  private addressTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    const destroyRef = inject(DestroyRef);
    this.searches
      .pipe(
        debounceTime(SEARCH_DEBOUNCE_MS),
        map(q => q.trim()),
        // No distinctUntilChanged: search() clears the list at once below 2 letters, so the same text typed again
        // inside the pause must search again, or the list stays empty.
        switchMap(q => (q.length < 2 ? of(null) : this.lookup(q))),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe(found => this.found.set(found));
    this.cityOffices
      .pipe(
        switchMap(city =>
          this.api.courierOffices(this.courier(), city).pipe(
            // The search matches names and addresses too: only this city's, offices before lockers, then by name.
            map(list =>
              list
                .filter(o => o.city === city)
                .sort((a, b) => Number(a.kind === 'locker') - Number(b.kind === 'locker') || a.name.localeCompare(b.name)),
            ),
            catchError(() => of([])),
          ),
        ),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe(list => this.offices.set(list));
    destroyRef.onDestroy(() => clearTimeout(this.addressTimer));
  }

  /** The method's courier (econt, speedy): the pickers are the same for every courier. */
  private courier(): string {
    return this.method().courier ?? 'econt';
  }

  /** A failed search is no match: the buyer can type again, and the API's own error never shows. */
  private lookup(q: string): Observable<Found<CourierOffice | CourierCity>> {
    const request: Observable<(CourierOffice | CourierCity)[]> =
      this.method().deliveryType === 'office' ? this.api.courierOffices(this.courier(), q) : this.api.courierCities(this.courier(), q);
    return request.pipe(catchError(() => of([])));
  }

  search(q: string): void {
    this.query.set(q);
    if (q.trim().length < 2) this.found.set(null);
    this.searches.next(q);
  }

  pickCity(city: string): void {
    this.city.set(city);
    this.offices.set(null);
    this.office.set(null);
    this.cityOffices.next(city);
    this.choice.emit(null);
  }

  pickOffice(office: CourierOffice): void {
    this.office.set(office);
    this.choice.emit(officeChoice(office));
  }

  pickAddressCity(city: CourierCity): void {
    this.addressCity.set(city);
    this.emitAddress();
  }

  /** Back to the city search, with what was typed; the office or city picked is let go. */
  changeCity(): void {
    this.city.set(null);
    this.office.set(null);
    this.offices.set(null);
    this.addressCity.set(null);
    this.choice.emit(null);
  }

  typed(field: 'street' | 'number' | 'details', value: string): void {
    this[field].set(value);
    clearTimeout(this.addressTimer);
    this.addressTimer = setTimeout(() => this.emitAddress(), ADDRESS_DEBOUNCE_MS);
  }

  private emitAddress(): void {
    clearTimeout(this.addressTimer);
    this.choice.emit(addressChoice(this.addressCity(), this.street(), this.number(), this.details()));
  }

  /** The address as typed now, without waiting for the debounce (the buyer placed the order). */
  flush(): DeliveryChoice | null {
    if (this.method().deliveryType === 'office') {
      const o = this.office();
      return o ? officeChoice(o) : null;
    }
    const choice = addressChoice(this.addressCity(), this.street(), this.number(), this.details());
    this.emitAddress();
    return choice;
  }
}
