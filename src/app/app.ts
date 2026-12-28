import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, afterNextRender, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, skip, take } from 'rxjs';
import { TPipe } from './core/i18n/i18n.service';
import { StoreConfig } from './core/store/store-config';
import { FooterComponent } from './shared/layout/footer.component';
import { HeaderComponent } from './shared/layout/header.component';
import { DemoBannerComponent, DemoDialogComponent } from './shared/demo.component';
import { ToastComponent } from './shared/toast';

/**
 * The shell. Without a store (GET /store failed) there is no theme to know, so the two fallbacks use the neutral
 * .store-down block: "isn't taking orders" when the API refused the store, or "couldn't load" with a retry otherwise.
 * A theme preview (loom21 docs/THEMES_PLAN.md, T4) shows a small fixed "Preview" label on every page; an expired preview token
 * shows the saved look with a notice, on the page it was opened with only. A demo store (loom21 D2) has its banner above
 * the header and the demo dialog that takes checkout's place.
 */
@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, HeaderComponent, FooterComponent, TPipe, ToastComponent, DemoBannerComponent, DemoDialogComponent],
  template: `
    @if (config.store(); as store) {
      @if (store.isDemo) {
        <app-demo-banner />
      }
      <app-header />
      <main id="main" tabindex="-1">
        <router-outlet />
      </main>
      @defer (hydrate when routed()) {
        <app-footer />
      }
      @if (config.layout().cardAction === 'quick-add' || config.layout().stickyBuyBar) {
        <app-toast />
      }
      @if (store.isDemo) {
        <app-demo-dialog />
      }
      @if (config.preview()) {
        <p class="preview-flag" role="status" data-testid="preview-label">{{ 'preview.label' | t }}</p>
      } @else if (config.previewExpired()) {
        <p class="preview-flag" role="status" data-testid="preview-expired">{{ 'preview.expired' | t }}</p>
      }
    } @else if (config.loadError() === 'failed') {
      <main id="main" class="container section store-down" data-testid="store-failed">
        <h1>{{ 'storeDown.failedTitle' | t }}</h1>
        <p>{{ 'loadFailed.text' | t }}</p>
        <button type="button" class="button button--primary" (click)="retry()">{{ 'loadFailed.retry' | t }}</button>
      </main>
    } @else {
      <main id="main" class="container section store-down" data-testid="store-unavailable">
        <h1>{{ 'error.storefront_unavailable' | t }}</h1>
      </main>
    }
  `,
  styles: `
    .preview-flag {
      position: fixed;
      left: 12px;
      bottom: 12px;
      z-index: 1000;
      max-width: min(420px, calc(100vw - 24px));
      margin: 0;
      padding: 6px 12px;
      border-radius: 4px;
      background: var(--fg);
      color: var(--bg);
      font:
        500 13px/1.4 system-ui,
        sans-serif;
      letter-spacing: normal;
      pointer-events: none;
    }
  `,
})
export class App {
  readonly config = inject(StoreConfig);
  private readonly document = inject(DOCUMENT);
  /**
   * The first page is in the outlet. The footer hydrates only then: hydrating a @defer block makes Angular remove every
   * server-rendered view not claimed yet, in the whole app. With the footer in view and the page's script still on its way
   * ("hydrate on viewport"), that was the page itself: drawn again from nothing, without what the buyer had picked.
   */
  readonly routed = signal(false);

  constructor() {
    afterNextRender(() => this.fadeImages());
    // The expired-preview notice is for the page the link opened: the next navigation hides it.
    const navigated = inject(Router).events.pipe(
      filter(e => e instanceof NavigationEnd),
      takeUntilDestroyed(),
    );
    navigated.pipe(take(1)).subscribe(() => this.routed.set(true));
    navigated.pipe(skip(1), take(1)).subscribe(() => this.config.previewExpired.set(false));
  }

  /**
   * Gallery theme (loom21 docs/SIGNATURE_PLAN.md, G10): photos fade in as they load. Only once the app runs in the browser, so
   * a page without JavaScript (or before it starts) shows every image as it is. The server's images that may already
   * be painting (loaded, or not lazy: the hero) are marked first, so none disappears; from then on each image is marked
   * when it loads or fails. The CSS only hides unmarked images under html.gfade and without prefers-reduced-motion.
   */
  private fadeImages(): void {
    if (!this.config.gallery()) return;
    const doc = this.document;
    const mark = (event: Event) => {
      if (event.target instanceof HTMLImageElement) event.target.classList.add('is-loaded');
    };
    doc.addEventListener('load', mark, true);
    doc.addEventListener('error', mark, true);
    doc.querySelectorAll('img').forEach(img => {
      if (img.complete || img.loading !== 'lazy') img.classList.add('is-loaded');
    });
    doc.documentElement.classList.add('gfade');
  }

  retry(): void {
    this.document.defaultView?.location.reload();
  }
}
