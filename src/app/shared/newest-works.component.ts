import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, map, of } from 'rxjs';
import { StorefrontApi } from '../core/api/storefront-api';
import type { ProductSummary } from '../core/api/types';
import { TPipe } from '../core/i18n/i18n.service';
import { ProductCardComponent } from './product-card.component';

const NEWEST = 3;

/**
 * Gallery theme: the three newest works that are still available, where a page has nothing of its own to show (the 404, a
 * search that finds nothing), so the visitor has somewhere to go. Nothing when there are none or they can't load.
 */
@Component({
  selector: 'app-newest-works',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, ProductCardComponent],
  template: `
    @if (newest().length) {
      <section class="gsection gempty__newest" [attr.data-testid]="testId()">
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
  `,
})
export class NewestWorksComponent {
  readonly testId = input.required<string>();
  readonly newest = toSignal(
    inject(StorefrontApi)
      .products({ sort: 'newest', available: true, pageSize: NEWEST })
      .pipe(
        map(page => page.items.slice(0, NEWEST)),
        catchError(() => of([] as ProductSummary[])),
      ),
    { initialValue: [] as ProductSummary[] },
  );
}
