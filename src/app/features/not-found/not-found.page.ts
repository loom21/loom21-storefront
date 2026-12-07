import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { StorefrontApi } from '../../core/api/storefront-api';
import type { ProductSummary } from '../../core/api/types';
import { responseStatus } from '../../core/http-status';
import { I18n, TPipe } from '../../core/i18n/i18n.service';
import { SeoService } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';
import { EmptyStateComponent } from '../../shared/empty-state.component';
import { ProductCardComponent } from '../../shared/product-card.component';

/** How many of the newest available works a gallery 404 shows. */
export const NOT_FOUND_NEWEST = 3;

/**
 * Any unknown address, and products, categories or pages that aren't published: status 404, never indexed. Gallery
 * theme: the empty-state block (title, one line, "Go to the shop", the collections), then the three newest works
 * that are still available, so the visitor has somewhere to go.
 */
@Component({
  selector: 'app-not-found-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe, EmptyStateComponent, ProductCardComponent],
  template: `
    @if (gallery()) {
      <app-empty-state [title]="'notFound.title' | t" [text]="'notFound.text' | t" testId="not-found">
        @if (newest().length) {
          <section class="gsection gempty__newest" data-testid="not-found-newest">
            <div class="gsection__head">
              <h2 class="gsection__title">{{ 'notFound.newest' | t }}</h2>
            </div>
            <div class="ggrid">
              @for (p of newest(); track p.id) {
                <app-product-card [product]="p" />
              }
            </div>
          </section>
        }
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
  private readonly api = inject(StorefrontApi);
  readonly gallery = this.config.gallery;

  /** Gallery only: default stores make no extra call. */
  readonly newest = toSignal(
    this.gallery()
      ? this.api.products({ sort: 'newest', available: true, pageSize: NOT_FOUND_NEWEST }).pipe(
          map(page => page.items.slice(0, NOT_FOUND_NEWEST)),
          catchError(() => of([] as ProductSummary[])),
        )
      : of([] as ProductSummary[]),
    { initialValue: [] as ProductSummary[] },
  );

  constructor() {
    responseStatus()(404);
    inject(SeoService).set({ title: inject(I18n).t('notFound.title'), noindex: true });
  }
}
