import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TPipe } from '../core/i18n/i18n.service';
import { CollectionsBarComponent } from './collections-bar.component';

/**
 * Gallery theme (design pass, decision 12): an empty cart or checkout, and the 404. The centred title block with one
 * line and "Go to the shop", then the collections bar. Notices (`class="notice"`) go under the button, anything else
 * (the 404's newest work) after the bar.
 */
@Component({
  selector: 'app-empty-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe, CollectionsBarComponent],
  template: `
    <div class="container gpage gempty" [attr.data-testid]="testId()">
      <header class="title-block title-block--center">
        <h1>{{ title() }}</h1>
        <p [attr.data-testid]="lineTestId()">{{ text() }}</p>
        <a class="btn gempty__shop" routerLink="/search" data-testid="to-shop">{{ 'cart.toShop' | t }}</a>
      </header>
      <ng-content select=".notice" />
      <app-collections-bar />
      <ng-content />
    </div>
  `,
})
export class EmptyStateComponent {
  readonly title = input.required<string>();
  readonly text = input.required<string>();
  readonly testId = input<string | null>(null);
  readonly lineTestId = input<string | null>(null);
}
