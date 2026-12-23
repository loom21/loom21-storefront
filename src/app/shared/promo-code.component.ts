import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import type { Promo, PromoWarning, Quote } from '../core/api/types';
import { CartStore, MAX_PROMO_LENGTH } from '../core/cart/cart.store';
import { I18n, TPipe } from '../core/i18n/i18n.service';
import { StoreConfig } from '../core/store/store-config';

/**
 * Where the buyer's promo code stands against the quote on screen:
 * - none: no code;
 * - pending: a code the quote on screen wasn't asked for yet (it is being priced);
 * - applied: the quote applied it;
 * - refused: the quote didn't, and its promo_* warning says why.
 */
export type PromoView =
  | { kind: 'none' }
  | { kind: 'pending'; code: string }
  | { kind: 'applied'; code: string; promo: Promo }
  | { kind: 'refused'; code: string; warning: PromoWarning; minSubtotal: number | null };

const sameCode = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

/** The chip's state from the kept code and the quote (codes match in any case, as the API matches them). */
export function promoView(code: string | null, quote: Quote | null): PromoView {
  if (!code) return { kind: 'none' };
  const promo = quote?.promo;
  if (!promo || !sameCode(promo.code, code)) return { kind: 'pending', code };
  if (promo.applied) return { kind: 'applied', code: promo.code, promo };
  const warning = (quote.warnings.find(w => w.code.startsWith('promo_'))?.code ?? 'promo_invalid') as PromoWarning;
  return { kind: 'refused', code, warning, minSubtotal: promo.minSubtotal };
}

/**
 * A refused code that isn't kept: sent again with every quote, an unknown code would take one of the IP's few wrong
 * tries each time (promo-failure), and past them every code is refused until the window passes.
 */
export function promoDropped(warning: PromoWarning): boolean {
  return warning === 'promo_invalid' || warning === 'promo_rate_limited';
}

/** The promo code the quote applied, for the checkout request and the confirmation page; null when none applies. */
export function appliedPromo(code: string | null, quote: Quote | null): Promo | null {
  const view = promoView(code, quote);
  return view.kind === 'applied' ? view.promo : null;
}

/**
 * The cart's and checkout's promo code (loom21 docs/loom21-storefront-promo-codes-plan.md §6): "Have a promo code?",
 * then a field and Apply; the code is kept beside the cart and every quote is asked with it. Applied: a chip with the
 * code and ×. Refused: the reason in the store's language; an unknown code (or too many wrong tries) is dropped and
 * stays in the field to fix, a known one (expired, below its minimum…) is kept with its reason until removed.
 *
 * Not a <form>: at checkout it sits inside the checkout's form, so Enter applies the code instead of placing the order.
 */
@Component({
  selector: 'app-promo-code',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe],
  template: `
    <div class="promo" data-testid="promo">
      @switch (view().kind) {
        @case ('none') {
          @if (open()) {
            <div class="promo__form">
              <label class="visually-hidden" [for]="inputId">{{ 'promo.label' | t }}</label>
              <input
                class="promo__input"
                type="text"
                [id]="inputId"
                [value]="text()"
                (input)="text.set($any($event.target).value)"
                (keydown.enter)="$event.preventDefault(); apply()"
                [attr.maxlength]="maxLength"
                [placeholder]="'promo.label' | t"
                autocomplete="off"
                autocapitalize="characters"
                spellcheck="false"
                [attr.aria-invalid]="!!notice()"
                [attr.aria-describedby]="notice() ? inputId + '-msg' : null"
                data-testid="promo-input"
              />
              <button type="button" class="button promo__apply" (click)="apply()" [disabled]="!text().trim()" data-testid="promo-apply">
                {{ 'promo.apply' | t }}
              </button>
            </div>
          } @else {
            <button type="button" class="link-button promo__have" (click)="open.set(true)" data-testid="promo-have">
              {{ 'promo.have' | t }}
            </button>
          }
          @if (notice()) {
            <p class="promo__message" [id]="inputId + '-msg'" role="alert" data-testid="promo-message">{{ notice() }}</p>
          }
        }
        @default {
          <div class="promo__row">
            <span class="promo__chip" [class.promo__chip--off]="view().kind === 'refused'" data-testid="promo-chip">
              <span class="promo__code">{{ chipCode() }}</span>
              <button type="button" class="promo__remove" (click)="remove()" [attr.aria-label]="'promo.remove' | t: { code: chipCode() }">
                ×
              </button>
            </span>
            @if (view().kind === 'applied') {
              <span class="promo__state" role="status" data-testid="promo-applied">
                {{ (freeDelivery() ? 'promo.freeDelivery' : 'promo.applied') | t }}
              </span>
            }
          </div>
          @if (refusal()) {
            <p class="promo__message" role="status" data-testid="promo-message">{{ refusal() }}</p>
          }
        }
      }
    </div>
  `,
})
export class PromoCodeComponent {
  /** The quote on screen (asked with the kept code). */
  readonly quote = input<Quote | null>(null);

  private readonly cart = inject(CartStore);
  private readonly config = inject(StoreConfig);
  private readonly i18n = inject(I18n);

  readonly maxLength = MAX_PROMO_LENGTH;
  readonly inputId = `promo-${nextId++}`;
  readonly open = signal(false);
  readonly text = signal('');
  /** Why the last code was dropped (unknown, or too many tries): shown under the field until the next try. */
  readonly notice = signal<string | null>(null);

  readonly view = computed(() => promoView(this.cart.promo(), this.quote()));
  readonly chipCode = computed(() => {
    const v = this.view();
    return v.kind === 'none' ? '' : v.code;
  });
  readonly freeDelivery = computed(() => {
    const v = this.view();
    return v.kind === 'applied' && v.promo.type === 'free_delivery';
  });
  readonly refusal = computed(() => {
    const v = this.view();
    return v.kind === 'refused' ? this.message(v.warning, v.minSubtotal) : null;
  });

  constructor() {
    effect(() => {
      const v = this.view();
      if (v.kind !== 'refused' || !promoDropped(v.warning)) return;
      untracked(() => {
        this.notice.set(this.message(v.warning, v.minSubtotal));
        this.text.set(v.code);
        this.open.set(true);
        this.cart.setPromo(null);
      });
    });
  }

  apply(): void {
    const code = this.text().trim();
    if (!code) return;
    this.notice.set(null);
    this.cart.setPromo(code);
  }

  remove(): void {
    this.notice.set(null);
    this.text.set('');
    this.open.set(false);
    this.cart.setPromo(null);
  }

  private message(warning: PromoWarning, minSubtotal: number | null): string {
    return this.i18n.promoWarning(warning, minSubtotal != null ? this.config.amount(minSubtotal) : '');
  }
}

let nextId = 0;
