import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/**
 * Gallery theme (docs/SIGNATURE_PLAN.md, G3): a section's title, centred under a botanical sprig, with an optional
 * eyebrow above it, anything projected under it (the home intro's paragraph) and an optional link under that. The sprig
 * is inline so it takes --accent-ink (currentColor) for any merchant accent; it is decoration, hidden from readers.
 */
@Component({
  selector: 'app-section-heading',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  host: { class: 'gsechead' },
  template: `
    <!-- H3: 120×26, a 1.6 stem, the leaves 20% larger round where they meet the stem. -->
    <svg class="gsechead__sprig" viewBox="0 0 120 26" width="120" height="26" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
        d="M4 15 14.4 14.4 24.8 13.8 35.2 13.3 45.5 12.9 55.9 12.6 66.3 12.4 76.7 12.4 87.1 12.6 97.5 12.9 107.9 13.6"
      />
      <path
        fill="currentColor"
        d="M24.8 13.8Q32.12 12 34.52 3.6 26.24 6.36 24.8 13.8ZM45.5 12.9Q47.3 19.74 55.22 21.18 52.58 13.5 45.5 12.9ZM66.3 12.4Q72.78 11.8 74.46 4.6 67.14 5.92 66.3 12.4ZM87.1 12.6Q87.46 18.6 94.18 19.32 93.22 12.72 87.1 12.6ZM107.9 13.6Q113.06 17.44 119.9 14.32 113.54 10.24 107.9 13.6Z"
      />
    </svg>
    @if (eyebrow(); as text) {
      <p class="eyebrow">{{ text }}</p>
    }
    @if (level() === 1) {
      <h1 class="gsechead__title">{{ heading() }}</h1>
    } @else {
      <h2 class="gsechead__title">{{ heading() }}</h2>
    }
    <ng-content />
    @if (link(); as to) {
      <a class="gsechead__link" [routerLink]="to" [attr.data-testid]="linkTestId()">{{ linkText() }} →</a>
    }
  `,
})
export class SectionHeadingComponent {
  readonly heading = input.required<string>();
  /** 1 for a page's title (the home intro, a collection), 2 for a section on it. */
  readonly level = input<1 | 2>(2);
  readonly eyebrow = input<string | null>(null);
  /** A router link (as routerLink takes it); none, no link. */
  readonly link = input<string | unknown[] | null>(null);
  readonly linkText = input('');
  readonly linkTestId = input<string | null>(null);
}
