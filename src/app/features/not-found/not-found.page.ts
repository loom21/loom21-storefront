import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { responseStatus } from '../../core/http-status';
import { I18n, TPipe } from '../../core/i18n/i18n.service';
import { SeoService } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';
import { EmptyStateComponent } from '../../shared/empty-state.component';
import { NewestWorksComponent } from '../../shared/newest-works.component';

/**
 * Any unknown address, and products, categories or pages that aren't published: status 404, never indexed. Gallery
 * theme: the empty-state block (title, one line, "Go to the shop", the collections), then the three newest works
 * that are still available, so the visitor has somewhere to go.
 */
@Component({
  selector: 'app-not-found-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe, EmptyStateComponent, NewestWorksComponent],
  template: `
    @if (gallery()) {
      <app-empty-state [title]="'notFound.title' | t" [text]="'notFound.text' | t" testId="not-found">
        <app-newest-works testId="not-found-newest" />
      </app-empty-state>
    } @else {
      <div class="container section not-found" data-testid="not-found">
        <h1>{{ 'notFound.title' | t }}</h1>
        <p>{{ 'notFound.text' | t }}</p>
        <a class="button" routerLink="/">{{ 'notFound.home' | t }}</a>
      </div>
    }
  `,
})
export class NotFoundPage {
  private readonly config = inject(StoreConfig);
  readonly gallery = this.config.gallery;

  constructor() {
    responseStatus()(404);
    inject(SeoService).set({ title: inject(I18n).t('notFound.title'), noindex: true });
  }
}
