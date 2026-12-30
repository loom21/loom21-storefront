import { ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, inject, input, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TPipe } from '../core/i18n/i18n.service';
import { StoreConfig } from '../core/store/store-config';

/**
 * Gallery theme: the categories (collections) as text links with thin rules between them; the current one is bold. On a
 * phone they are one row to swipe, which starts at the current one and shows an arrow while more follow.
 */
@Component({
  selector: 'app-collections-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe],
  template: `
    @if (config.categories().length) {
      <nav
        class="collections"
        [class.has-more]="more()"
        (window:resize)="measure()"
        [attr.aria-label]="'gallery.collections' | t"
        data-testid="collections-bar"
      >
        <ul #row (scroll)="measure()">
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
  private readonly row = viewChild<ElementRef<HTMLElement>>('row');

  /** The row goes on past its right edge. */
  readonly more = signal(false);

  constructor() {
    afterRenderEffect(() => {
      this.current();
      const row = this.row()?.nativeElement;
      const link = row?.querySelector('.is-current');
      if (row && link && row.scrollWidth > row.clientWidth) {
        const [box, at] = [row.getBoundingClientRect(), link.getBoundingClientRect()];
        row.scrollLeft += at.left + at.width / 2 - (box.left + box.width / 2);
      }
      this.measure();
    });
  }

  measure(): void {
    const row = this.row()?.nativeElement;
    this.more.set(!!row && row.scrollLeft + row.clientWidth < row.scrollWidth - 4);
  }
}
