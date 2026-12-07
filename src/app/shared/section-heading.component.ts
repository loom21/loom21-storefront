import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SlotOutletComponent } from './slot-outlet.component';

/**
 * Gallery theme (loom21 docs/SIGNATURE_PLAN.md, G3): a section's title, centred under the theme's section-divider slot (a thin
 * rule; rosha's sprig), with an optional eyebrow above it, anything projected under it (the home intro's paragraph) and
 * an optional link under that.
 */
@Component({
  selector: 'app-section-heading',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, SlotOutletComponent],
  host: { class: 'gsechead' },
  template: `
    <!-- The theme's section-divider (rosha: the sprig); a thin rule by default. Decoration, hidden from readers. -->
    <app-slot name="section-divider"><span class="gsechead__rule" aria-hidden="true"></span></app-slot>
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
