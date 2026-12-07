import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { responseStatus } from '../core/http-status';
import { I18n, TPipe } from '../core/i18n/i18n.service';
import { SeoService } from '../core/seo/seo.service';

/** A page whose data couldn't load (not a missing one): status 503, so it's never cached or indexed, and a retry. */
@Component({
  selector: 'app-load-failed',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe],
  template: `
    <div class="container section not-found" data-testid="load-failed">
      <h1>{{ 'loadFailed.title' | t }}</h1>
      <p>{{ 'loadFailed.text' | t }}</p>
      <button type="button" class="button" (click)="retry()">{{ 'loadFailed.retry' | t }}</button>
    </div>
  `,
})
export class LoadFailedComponent {
  private readonly document = inject(DOCUMENT);

  constructor() {
    responseStatus()(503);
    inject(SeoService).set({ title: inject(I18n).t('loadFailed.title'), noindex: true });
  }

  retry(): void {
    this.document.defaultView?.location.reload();
  }
}
