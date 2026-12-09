import { ChangeDetectionStrategy, Component, ElementRef, PLATFORM_ID, effect, inject, viewChild } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { TPipe } from '../core/i18n/i18n.service';
import { DemoGate } from '../core/store/demo';
import { DEMO_SIGNUP_URL } from '../core/tenant/tenant';

/**
 * A demo store's banner (loom21 D2), above the header on every page and rendered on the server, so nothing moves when
 * the page starts. The theme's own colours, the other way round (--fg on --bg's text colour), so it reads in light and
 * dark and in every theme.
 */
@Component({
  selector: 'app-demo-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe],
  template: `
    <p class="demo-banner" data-testid="demo-banner">
      {{ 'demo.banner' | t }}
      <a [href]="signupUrl" data-testid="demo-signup">{{ 'demo.signup' | t }}</a>
    </p>
  `,
  styles: `
    .demo-banner {
      margin: 0;
      padding: 6px 16px;
      background: var(--fg);
      color: var(--bg);
      font-size: 0.875rem;
      line-height: 1.4;
      text-align: center;
    }
    a {
      color: inherit;
      font-weight: 600;
      text-decoration: underline;
      text-underline-offset: 2px;
      white-space: nowrap;
    }
    a:focus-visible {
      outline: 2px solid currentColor;
      outline-offset: 2px;
    }
  `,
})
export class DemoBannerComponent {
  readonly signupUrl = inject(DEMO_SIGNUP_URL);
}

/**
 * The demo dialog (loom21 D2): what a demo store shows instead of a checkout, opened by DemoGate (the cart's checkout,
 * /checkout, any 409 demo_store). A native modal dialog: focus moves into it, Escape and "Keep browsing" close it.
 */
@Component({
  selector: 'app-demo-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe],
  template: `
    <dialog #dialog class="demo-dialog" aria-labelledby="demo-dialog-text" (close)="gate.close()" data-testid="demo-dialog">
      <p id="demo-dialog-text">{{ 'demo.dialog' | t }}</p>
      <div class="demo-dialog__actions">
        <button type="button" class="button" (click)="dialog.close()" data-testid="demo-keep-browsing">
          {{ 'demo.keepBrowsing' | t }}
        </button>
        <a class="button button--primary" [href]="signupUrl" data-testid="demo-dialog-signup">{{ 'demo.signup' | t }}</a>
      </div>
    </dialog>
  `,
  styles: `
    .demo-dialog {
      width: min(440px, calc(100vw - 32px));
      padding: 24px;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg);
      color: var(--fg);
    }
    .demo-dialog::backdrop {
      background: rgb(0 0 0 / 0.45);
    }
    p {
      margin: 0 0 20px;
      line-height: 1.5;
    }
    .demo-dialog__actions {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      justify-content: flex-end;
    }
  `,
})
export class DemoDialogComponent {
  readonly gate = inject(DemoGate);
  readonly signupUrl = inject(DEMO_SIGNUP_URL);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    const browser = isPlatformBrowser(inject(PLATFORM_ID));
    effect(() => {
      const open = this.gate.open();
      if (!browser) return;
      const dialog = this.dialog().nativeElement;
      if (open && !dialog.open) dialog.showModal();
      else if (!open && dialog.open) dialog.close();
    });
  }
}
