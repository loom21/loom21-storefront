import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  PLATFORM_ID,
  afterNextRender,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { I18n, TPipe } from '../../core/i18n/i18n.service';
import type { OptionState } from '../../core/variants';

/** Up to this many values are buttons; more are a drop-down. */
const MAX_BUTTONS = 8;

/**
 * The product page's option pickers (loom21 docs/loom21-variants-plan.md §7), in every theme: a row of buttons per option,
 * or a drop-down above 8 values. A value that can't be had with the other picks stays visible, disabled and marked "Sold
 * out". A pick can always be taken back (its button again, the drop-down's first line, or "Clear choice"), so the buyer
 * is never stuck between two sold-out combinations. A sold-out button is aria-disabled, not disabled: it keeps the focus
 * when taking back its own pick rules it out. Drawn from the theme's tokens only.
 */
@Component({
  selector: 'app-variant-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe],
  template: `
    @for (option of options(); track $index; let at = $index) {
      <div class="vpick" role="group" [attr.aria-labelledby]="'vpick-' + at" [attr.data-option]="at" data-testid="option">
        <span class="vpick__name" [id]="'vpick-' + at">{{ option.name }}</span>
        @if (option.values.length > maxButtons) {
          <select
            class="vpick__select"
            [attr.aria-labelledby]="'vpick-' + at"
            (change)="choose(at, option.values[+$any($event.target).value]?.value ?? null)"
          >
            <option value="-1" [selected]="!hasPick(option)">
              {{ 'product.selectOption' | t: { option: i18n.inPhrase(option.name) } }}
            </option>
            @for (v of option.values; track v.value; let i = $index) {
              <option [value]="i" [selected]="v.selected" [disabled]="!v.available && !v.selected">
                {{ v.available ? v.value : v.value + ' (' + ('product.combinationUnavailable' | t) + ')' }}
              </option>
            }
          </select>
        } @else {
          <div class="vpick__values">
            @for (v of option.values; track v.value) {
              <button
                type="button"
                class="vpick__value"
                [class.is-out]="!v.available"
                [attr.aria-pressed]="v.selected"
                [attr.aria-disabled]="!v.available && !v.selected ? true : null"
                [attr.title]="v.available ? null : ('product.combinationUnavailable' | t)"
                (click)="(v.available || v.selected) && choose(at, v.selected ? null : v.value)"
              >
                <span class="vpick__text">{{ v.value }}</span>
                @if (!v.available) {
                  <span class="visually-hidden"> ({{ 'product.combinationUnavailable' | t }})</span>
                }
              </button>
            }
          </div>
        }
        @if (asked() === at) {
          <p class="vpick__ask" role="alert" data-testid="choose-first">
            {{ 'product.chooseFirst' | t: { option: i18n.inPhrase(option.name) } }}
          </p>
        }
      </div>
    }
    @if (clearable()) {
      <button type="button" class="vpick__clear" (click)="clear()" data-testid="clear-options">
        {{ 'product.clearOptions' | t }}
      </button>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 14px;
    }
    .vpick {
      max-width: 100%;
    }
    .vpick__name {
      display: block;
      margin-bottom: 6px;
      font-weight: 500;
    }
    .vpick__values {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .vpick__value,
    .vpick__select {
      min-width: 44px;
      max-width: 100%;
      min-height: 44px;
      padding: 8px 14px;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm, 8px);
      background: var(--bg);
      color: var(--fg);
      font: inherit;
      cursor: pointer;
    }
    .vpick__value {
      overflow-wrap: anywhere;
    }
    .vpick__value:hover:not([aria-disabled]) {
      border-color: var(--accent-ink, var(--accent));
    }
    .vpick__value[aria-pressed='true'] {
      border-color: var(--accent-ink, var(--accent));
      box-shadow: inset 0 0 0 1px var(--accent-ink, var(--accent));
      background: var(--accent-soft, var(--surface));
    }
    .vpick__value.is-out {
      border-style: dashed;
      color: var(--muted);
    }
    .vpick__value.is-out .vpick__text {
      text-decoration: line-through;
    }
    .vpick__value[aria-disabled] {
      cursor: not-allowed;
    }
    .vpick__value:focus-visible,
    .vpick__select:focus-visible,
    .vpick__clear:focus-visible {
      outline: 2px solid var(--focus-ring, var(--accent));
      outline-offset: 2px;
    }
    .vpick__ask {
      margin: 6px 0 0;
      color: var(--danger);
    }
    .vpick__clear {
      padding: 4px 0;
      border: 0;
      background: none;
      color: var(--accent-ink, var(--accent));
      font: inherit;
      text-decoration: underline;
      cursor: pointer;
    }
  `,
})
export class VariantPickerComponent {
  readonly options = input.required<OptionState[]>();
  /** Something is picked and other values are ruled out: offer to start over. */
  readonly clearable = input(false);
  readonly picked = output<{ option: number; value: string | null }>();
  readonly cleared = output<void>();

  readonly maxButtons = MAX_BUTTONS;
  readonly i18n = inject(I18n);
  /** The option the buy button asked for ("Please choose Size first."), until the next pick. */
  readonly asked = signal<number | null>(null);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    // A drop-down used before the scripts loaded: hydration puts it back to what the server rendered, so its change event,
    // replayed after that, finds no choice. The server's elements are still untouched here; the choice is made once drawn.
    const early = [...this.host.nativeElement.querySelectorAll('select')].flatMap((select, i) => {
      const options = [...select.options];
      const rendered = Math.max(
        options.findIndex(o => o.defaultSelected),
        0,
      );
      const option = Number(select.closest('[data-option]')?.getAttribute('data-option') ?? i);
      return select.selectedIndex === rendered ? [] : [{ option, index: Number(select.value) }];
    });
    if (early.length)
      afterNextRender(() => {
        for (const { option, index } of early) this.picked.emit({ option, value: this.options()[option]?.values[index]?.value ?? null });
      });
  }

  choose(option: number, value: string | null): void {
    this.asked.set(null);
    this.picked.emit({ option, value });
  }

  hasPick(option: OptionState): boolean {
    return option.values.some(v => v.selected);
  }

  /** "Clear choice" goes away with the picks, so the focus moves to the first option. */
  clear(): void {
    this.asked.set(null);
    this.cleared.emit();
    afterNextRender(() => this.control(0)?.focus({ preventScroll: true }), { injector: this.injector });
  }

  /**
   * Brings the first option without a pick into view, with the focus on it and a message under it ("Choose Size" was
   * pressed). When all its values are sold out with the other picks, "Clear choice" instead: that is the way on.
   */
  focusMissing(): void {
    const at = this.options().findIndex(o => !this.hasPick(o));
    const some = !!this.options()[at]?.values.some(v => v.available);
    this.asked.set(some ? at : null);
    const control = some ? this.control(at) : this.host.nativeElement.querySelector<HTMLElement>('.vpick__clear');
    if (!control) return;
    control.scrollIntoView({ block: 'center' });
    control.focus({ preventScroll: true });
  }

  /** An option's drop-down, or its first button that can be pressed. */
  private control(option: number): HTMLElement | null {
    return this.host.nativeElement.querySelector(`[data-option="${option}"] :is(select, button:not([aria-disabled]))`);
  }
}
