import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TPipe } from '../core/i18n/i18n.service';
import { StoreConfig } from '../core/store/store-config';

/** Gallery theme: the categories (collections) as text links with thin rules between them; the current one is bold. */
@Component({
  selector: 'app-collections-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe],
  template: `
    @if (config.categories().length) {
      <nav class="collections" [attr.aria-label]="'gallery.collections' | t" data-testid="collections-bar">
        <ul>
          @for (c of config.categories(); track c.id) {
            <li>
              <a
                [routerLink]="['/c', c.slug]"
                [class.is-current]="c.slug === current()"
                [attr.aria-current]="c.slug === current() ? 'page' : null"
                >{{ c.name }}</a
              >
            </li>
          }
        </ul>
      </nav>
    }
  `,
})
export class CollectionsBarComponent {
  readonly config = inject(StoreConfig);
  /** The slug of the category being shown, if any. */
  readonly current = input<string | null>(null);
}
