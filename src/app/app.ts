import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, afterNextRender, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { TPipe } from './core/i18n/i18n.service';
import { StoreConfig } from './core/store/store-config';
import { FooterComponent } from './shared/layout/footer.component';
import { HeaderComponent } from './shared/layout/header.component';

/**
 * The shell. Without a store (GET /store failed) there is no theme to know, so the two fallbacks use the neutral
 * .store-down block: "isn't taking orders" when the API refused the store, or "couldn't load" with a retry otherwise.
 */
@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, HeaderComponent, FooterComponent, TPipe],
  template: `
    @if (config.store()) {
      <app-header />
      <main id="main" tabindex="-1">
        <router-outlet />
      </main>
      @defer (hydrate on viewport) {
        <app-footer />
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
})
export class App {
  readonly config = inject(StoreConfig);
  private readonly document = inject(DOCUMENT);

  constructor() {
    afterNextRender(() => this.fadeImages());
  }

  /**
   * Gallery theme (docs/SIGNATURE_PLAN.md, G10): photos fade in as they load. Only once the app runs in the browser, so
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
