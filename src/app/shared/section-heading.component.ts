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
    <svg class="gsechead__sprig" viewBox="0 0 120 26" width="96" height="21" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="currentColor"
        stroke-width="1.3"
        stroke-linecap="round"
        d="M8 15 18.4 14.4 28.8 13.8 39.2 13.3 49.5 12.9 59.9 12.6 70.3 12.4 80.7 12.4 91.1 12.6 101.5 12.9 111.9 13.6"
      />
      <path
        fill="currentColor"
        d="M28.8 13.8Q34.9 12.3 36.9 5.3 30 7.6 28.8 13.8ZM49.5 12.9Q51 18.6 57.6 19.8 55.4 13.4 49.5 12.9ZM70.3 12.4Q75.7 11.9 77.1 5.9 71 7 70.3 12.4ZM91.1 12.6Q91.4 17.6 97 18.2 96.2 12.7 91.1 12.6ZM111.9 13.6Q116.2 16.8 121.9 14.2 116.6 10.8 111.9 13.6Z"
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
