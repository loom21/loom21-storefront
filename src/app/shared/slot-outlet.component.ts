import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { SlotName } from '../../themes/types';
import { StoreConfig } from '../core/store/store-config';

/**
 * A named place a theme can fill (loom21 docs/THEMES_PLAN.md, 2.3): the theme's component when it has one, otherwise what is
 * put inside (the fallback, often nothing). StoreConfig loads the theme's slot components before the first render, so
 * the server and the browser render the same thing. display: contents, so it adds no box to the layout.
 */
@Component({
  selector: 'app-slot',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgComponentOutlet],
  host: { style: 'display: contents' },
  template: `
    @if (component(); as c) {
      <ng-container *ngComponentOutlet="c" />
    } @else {
      <ng-content />
    }
  `,
})
export class SlotOutletComponent {
  private readonly config = inject(StoreConfig);
  readonly name = input.required<SlotName>();
  readonly component = computed(() => this.config.slots()[this.name()] ?? null);
}
