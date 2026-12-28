import { ChangeDetectionStrategy, Component, Injectable, OnDestroy, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TPipe } from '../core/i18n/i18n.service';

/** One message: its text and a link to follow (the cart, or the product's page when adding failed). */
export interface Toast {
  id: number;
  kind: 'ok' | 'error';
  text: string;
  link: { text: string; path: (string | number)[] };
}

/** How long a toast stays: long enough to reach its link; hovering or focusing it keeps it (WCAG 2.2.1). */
const SHOW_MS = 8000;

/** The quick-add's messages (loom21 docs/MARKET_PLAN.md, M4) and the product page's buy bar's, shown by ToastComponent: one at a time, the newest. */
@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly current = signal<Toast | null>(null);
  private next = 1;
  private timer: ReturnType<typeof setTimeout> | null = null;

  show(toast: Omit<Toast, 'id'>): void {
    this.current.set({ ...toast, id: this.next++ });
    this.resume();
  }

  dismiss(): void {
    this.pause();
    this.current.set(null);
  }

  pause(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  resume(): void {
    this.pause();
    if (this.current()) this.timer = setTimeout(() => this.dismiss(), SHOW_MS);
  }
}

/**
 * A polite live region in the shell, there (empty) from the first render so screen readers announce what is put in it.
 * Each message is drawn anew, so the same one twice (added, and added again) is seen and announced both times.
 * Rendered only for themes with quick-add or the buy bar (whose theme.scss lifts it above the bar), so the default
 * theme's pages are as before.
 */
@Component({
  selector: 'app-toast',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe],
  template: `
    <div class="toasts" role="status" aria-live="polite" aria-atomic="true" data-testid="toast-region">
      @for (t of toasts.current() ? [toasts.current()!] : []; track t.id) {
        <div
          class="toast"
          [class.toast--error]="t.kind === 'error'"
          (mouseenter)="toasts.pause()"
          (mouseleave)="toasts.resume()"
          (focusin)="toasts.pause()"
          (focusout)="toasts.resume()"
          data-testid="toast"
        >
          <span>{{ t.text }}</span>
          <a [routerLink]="t.link.path" (click)="toasts.dismiss()" data-testid="toast-link">{{ t.link.text }}</a>
          <button type="button" class="toast__x" [attr.aria-label]="'btc.close' | t" (click)="toasts.dismiss()">×</button>
        </div>
      }
    </div>
  `,
  styles: `
    .toasts {
      position: fixed;
      left: 50%;
      bottom: 16px;
      z-index: 900;
      transform: translateX(-50%);
      width: max-content;
      max-width: calc(100vw - 24px);
    }
    .toast {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 12px;
      padding: 10px 8px 10px 16px;
      border-radius: 8px;
      background: var(--fg);
      color: var(--bg);
      box-shadow: 0 6px 24px rgb(0 0 0 / 0.2);
      animation: toast-in 0.25s ease-out;
    }
    @keyframes toast-in {
      from {
        opacity: 0;
        transform: translateY(6px);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .toast {
        animation: none;
      }
    }
    .toast--error {
      border-left: 4px solid var(--danger);
    }
    .toast a {
      color: inherit;
      font-weight: 600;
    }
    .toast__x {
      width: 32px;
      height: 32px;
      border: 0;
      background: none;
      color: inherit;
      font-size: 1.25rem;
      cursor: pointer;
    }
    :is(a, button):focus-visible {
      outline: 2px solid var(--bg);
      outline-offset: 2px;
    }
  `,
})
export class ToastComponent implements OnDestroy {
  readonly toasts = inject(ToastService);

  ngOnDestroy(): void {
    this.toasts.dismiss();
  }
}
