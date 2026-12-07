import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, viewChild } from '@angular/core';
import { TPipe, TextKey } from '../core/i18n/i18n.service';
import { StoreConfig } from '../core/store/store-config';

let nextId = 0;

/**
 * G14 (loom21 docs/SIGNATURE_PLAN.md): "How do I pay with Bitcoin?" as a link-styled button and a modal <dialog>: three steps,
 * why, and "No wallet? Pay by card." when the store takes cards. Nothing at all unless the store takes Lightning.
 * Esc, the close button, "Got it" and a click on the backdrop close it; focus goes back to the button.
 * Its host is an inline element, but a <dialog> closes an open <p> when the HTML is parsed: never put it inside a <p>.
 */
@Component({
  selector: 'app-bitcoin-help',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe],
  template: `
    @if (lightning()) {
      <button
        #opener
        type="button"
        class="gbtc__open"
        aria-haspopup="dialog"
        [attr.aria-controls]="id"
        (click)="open()"
        [attr.data-testid]="testId()"
      >
        {{ label() | t }}
      </button>
      <dialog
        #dialog
        class="gbtc"
        [id]="id"
        [attr.aria-labelledby]="id + '-t'"
        (click)="backdrop($event)"
        (close)="restore()"
        data-testid="btc-dialog"
      >
        <div class="gbtc__box">
          <div class="gbtc__head">
            <div>
              <p class="eyebrow">{{ 'btc.eyebrow' | t }}</p>
              <h2 class="gbtc__title" [id]="id + '-t'">{{ 'btc.title' | t }}</h2>
            </div>
            <button type="button" class="gbtc__close" (click)="close()" [attr.aria-label]="'btc.close' | t" data-testid="btc-close">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
          <ol class="gbtc__steps">
            @for (step of steps; track step.title; let i = $index) {
              <li>
                <span class="gbtc__n" aria-hidden="true">{{ i + 1 }}</span>
                <div>
                  <b>{{ step.title | t }}</b>
                  <span>{{ step.text | t }}</span>
                </div>
              </li>
            }
          </ol>
          <p class="gbtc__why">{{ 'btc.why' | t: { name: storeName() } }}</p>
          <div class="gbtc__foot">
            <button type="button" class="btn" (click)="close()">{{ 'btc.ok' | t }}</button>
            @if (card()) {
              <span data-testid="btc-card">{{ 'btc.card' | t }}</span>
            }
          </div>
        </div>
      </dialog>
    }
  `,
})
export class BitcoinHelpComponent {
  private readonly config = inject(StoreConfig);
  /** The button's text: "How?" after the sats line, the whole question elsewhere. */
  readonly label = input<TextKey>('btc.title');
  readonly testId = input('btc-open');

  readonly id = `btc-help-${nextId++}`;
  readonly steps: { title: TextKey; text: TextKey }[] = [
    { title: 'btc.step1Title', text: 'btc.step1Text' },
    { title: 'btc.step2Title', text: 'btc.step2Text' },
    { title: 'btc.step3Title', text: 'btc.step3Text' },
  ];

  readonly lightning = computed(() => !!this.config.store()?.paymentMethods.includes('lightning'));
  readonly card = computed(() => !!this.config.store()?.paymentMethods.includes('card'));
  readonly storeName = computed(() => this.config.store()?.name ?? '');

  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly opener = viewChild<ElementRef<HTMLButtonElement>>('opener');

  open(): void {
    this.dialog()?.nativeElement.showModal();
  }

  close(): void {
    this.dialog()?.nativeElement.close();
  }

  /** A click on the backdrop lands on the <dialog> itself (its padded box fills it, so a click inside never does). */
  backdrop(event: MouseEvent): void {
    if (event.target === this.dialog()?.nativeElement) this.close();
  }

  /** Browsers mostly do this themselves; not all of them do it after Esc. */
  restore(): void {
    this.opener()?.nativeElement.focus();
  }
}
