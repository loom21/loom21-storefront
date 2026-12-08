import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Category } from '../core/api/types';
import { I18n, TPipe } from '../core/i18n/i18n.service';

/**
 * The home's collections-grid section (loom21 docs/MARKET_PLAN.md, M3): a tile per category with its picture (or a neutral
 * placeholder), its name and how many products it has (GET /products/facets; left out when the facets didn't come).
 * Columns: 2 on a phone, 3 from 600px, 4 from 900px; pictures load lazily.
 */
@Component({
  selector: 'app-collections-grid',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe],
  template: `
    @if (categories().length) {
      <section class="container cgrid" data-testid="collections-grid">
        <h2 class="section__title">{{ 'home.categories' | t }}</h2>
        <ul class="cgrid__list">
          @for (c of categories(); track c.id) {
            <li>
              <a class="cgrid__tile" [routerLink]="['/c', c.slug]" data-testid="collection-tile">
                <span class="cgrid__photo">
                  @if (c.pictureUrl) {
                    <img [src]="c.pictureUrl" alt="" width="400" height="300" loading="lazy" decoding="async" />
                  } @else {
                    <svg
                      class="cgrid__placeholder"
                      viewBox="0 0 24 24"
                      width="40"
                      height="40"
                      aria-hidden="true"
                      data-testid="tile-placeholder"
                    >
                      <path
                        fill="currentColor"
                        d="M4 4h7v7H4V4Zm2 2v3h3V6H6Zm7-2h7v7h-7V4Zm2 2v3h3V6h-3ZM4 13h7v7H4v-7Zm2 2v3h3v-3H6Zm7-2h7v7h-7v-7Zm2 2v3h3v-3h-3Z"
                      />
                    </svg>
                  }
                </span>
                <span class="cgrid__name">{{ c.name }}</span>
                @if (counts(); as n) {
                  <span class="cgrid__count" data-testid="collection-count">{{ countText(n, c.slug) }}</span>
                }
              </a>
            </li>
          }
        </ul>
      </section>
    }
  `,
  styles: `
    .cgrid {
      margin-top: 32px;
    }
    .cgrid__list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
    }
    @media (min-width: 600px) {
      .cgrid__list {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
    }
    @media (min-width: 900px) {
      .cgrid__list {
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 16px;
      }
    }
    .cgrid__tile {
      display: flex;
      flex-direction: column;
      gap: 2px;
      height: 100%;
      padding-bottom: 12px;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      overflow: hidden;
      background: var(--bg);
      color: var(--fg);
      text-decoration: none;
    }
    .cgrid__tile:hover {
      border-color: var(--accent-ink, var(--accent));
    }
    .cgrid__tile:hover .cgrid__name {
      text-decoration: underline;
    }
    .cgrid__photo {
      display: grid;
      place-items: center;
      aspect-ratio: 4 / 3;
      margin-bottom: 8px;
      background: var(--surface);
      color: var(--muted);
    }
    .cgrid__photo img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .cgrid__name,
    .cgrid__count {
      padding: 0 12px;
    }
    .cgrid__name {
      font-weight: 600;
    }
    .cgrid__count {
      color: var(--muted);
      font-size: 0.875rem;
    }
  `,
})
export class CollectionsGridComponent {
  readonly categories = input.required<Category[]>();
  /** Products per category slug (the facets' counts); null hides the counts. */
  readonly counts = input<Record<string, number> | null>(null);
  private readonly i18n = inject(I18n);

  /** A category the facets don't list has no products under the filters: 0. */
  countText(counts: Record<string, number>, slug: string): string {
    return this.i18n.plural('collections.count', Object.hasOwn(counts, slug) ? counts[slug] : 0);
  }
}
