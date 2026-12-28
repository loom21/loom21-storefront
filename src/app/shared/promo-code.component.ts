import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
} from '@angular/core';
import type { PromoWarning, Quote } from '../core/api/types';
import { CartStore, MAX_PROMO_LENGTH } from '../core/cart/cart.store';
import { promoView } from '../core/cart/promo';
import { I18n, TPipe } from '../core/i18n/i18n.service';
import { StoreConfig } from '../core/store/store-config';

/**
 * The cart's and checkout's promo code (loom21 docs/loom21-storefront-promo-codes-plan.md §6): "Have a promo code?",
 * then a field and Apply; the code is kept beside the cart and every quote is asked with it. Applied: a chip with the
 * code and ×. Refused: the reason in the store's language; an unknown code (or too many wrong tries) is dropped and
 * stays in the field to fix, a known one (expired, below its minimum…) is kept with its reason until removed.
 *
 * What was focused goes away at each step (the link, the field, the chip), so the focus is moved to what takes its place,
 * instead of falling back to the top of the page: the field, then the chip (not its ×, which a second Enter would press).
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
            <button type="button" class="link-button promo__have" (click)="openField()" data-testid="promo-have">
              {{ 'promo.have' | t }}
            </button>
          }
          @if (notice()) {
            <p class="promo__message" [id]="inputId + '-msg'" role="alert" data-testid="promo-message">{{ notice() }}</p>
          }
        }
        @default {
          <div class="promo__row">
            <span class="promo__chip" tabindex="-1" [class.promo__chip--off]="view().kind === 'refused'" data-testid="promo-chip">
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
  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly maxLength = MAX_PROMO_LENGTH;
  readonly inputId = `promo-${nextId++}`;
  /** The field shows after "Have a promo code?", or with a code the API refused and the cart let go, to fix. */
  readonly open = linkedSignal(() => !!this.cart.promoRefusal());
  readonly text = linkedSignal(() => this.cart.promoRefusal()?.code ?? '');
  /** Why the last code was let go (unknown, or too many tries): shown under the field until the next try. */
  readonly notice = computed(() => {
    const r = this.cart.promoRefusal();
    return r ? this.message(r.warning, r.minSubtotal) : null;
  });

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
    // A code let go gives its place back to the field, to fix; only while the buyer is still here.
    effect(() => {
      if (this.cart.promoRefusal() && this.host.contains(this.document.activeElement)) this.focus('.promo__input');
    });
  }

  openField(): void {
    this.open.set(true);
    this.focus('.promo__input');
  }

  apply(): void {
    const code = this.text().trim();
    if (!code) return;
    this.cart.setPromo(code);
    this.focus('.promo__chip');
  }

  remove(): void {
    this.cart.setPromo(null);
    this.text.set('');
    this.open.set(false);
    this.focus('.promo__have');
  }

  /** Focuses a part of this component once it is on the page. */
  private focus(selector: string): void {
    afterNextRender({ write: () => this.host.querySelector<HTMLElement>(selector)?.focus() }, { injector: this.injector });
  }

  private message(warning: PromoWarning, minSubtotal: number | null): string {
    return this.i18n.promoWarning(warning, minSubtotal != null ? this.config.amount(minSubtotal) : '');
  }
}

let nextId = 0;
