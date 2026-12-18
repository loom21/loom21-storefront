import { ChangeDetectionStrategy, Component, ElementRef, inject, input, output } from '@angular/core';
import { TPipe } from '../../core/i18n/i18n.service';
import type { OptionState } from '../../core/variants';

/** Up to this many values are buttons; more are a drop-down. */
const MAX_BUTTONS = 8;

/**
 * The product page's option pickers (loom21 docs/loom21-variants-plan.md §7), in every theme: a row of buttons per option,
 * or a drop-down above 8 values. A value that can't be had with the other picks stays visible, disabled and marked "Sold
 * out". A pick can always be taken back (its button again, the drop-down's first line, or "Clear choice"), so the buyer
 * is never stuck between two sold-out combinations. Drawn from the theme's tokens only.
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
            (change)="picked.emit({ option: at, value: option.values[+$any($event.target).value]?.value ?? null })"
          >
            <option value="-1" [selected]="!hasPick(option)">{{ 'product.selectOption' | t: { option: option.name } }}</option>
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
                [disabled]="!v.available && !v.selected"
                [attr.title]="v.available ? null : ('product.combinationUnavailable' | t)"
                (click)="picked.emit({ option: at, value: v.selected ? null : v.value })"
              >
                <span class="vpick__text">{{ v.value }}</span>
                @if (!v.available) {
                  <span class="visually-hidden"> ({{ 'product.combinationUnavailable' | t }})</span>
                }
              </button>
            }
          </div>
        }
      </div>
    }
    @if (clearable()) {
      <button type="button" class="vpick__clear" (click)="cleared.emit()" data-testid="clear-options">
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
    .vpick__value:hover:not(:disabled) {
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
    .vpick__value:disabled {
      cursor: not-allowed;
    }
    .vpick__value:focus-visible,
    .vpick__select:focus-visible,
    .vpick__clear:focus-visible {
      outline: 2px solid var(--focus-ring, var(--accent));
      outline-offset: 2px;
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
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  hasPick(option: OptionState): boolean {
    return option.values.some(v => v.selected);
  }

  /** Brings the first option without a pick into view, with the focus on it ("Choose Size" was pressed). */
  focusMissing(): void {
    const at = this.options().findIndex(o => !this.hasPick(o));
    const control = this.host.nativeElement.querySelector<HTMLElement>(`[data-option="${at}"] :is(select, button:not(:disabled))`);
    if (!control) return;
    control.scrollIntoView({ block: 'center' });
    control.focus({ preventScroll: true });
  }
}
