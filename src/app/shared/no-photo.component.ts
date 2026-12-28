import { ChangeDetectionStrategy, Component } from '@angular/core';

/** A quiet picture icon where a product has no photo (the default family's cards, product page and cart), filling its box. */
@Component({
  selector: 'app-no-photo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', 'data-testid': 'no-photo' },
  template: `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round" stroke-linecap="round">
      <rect x="3" y="4.5" width="18" height="15" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="m3.5 17 5-4.5 3.5 3 4-4 4.5 4.5" />
    </svg>
  `,
  styles: `
    :host {
      display: grid;
      place-items: center;
      width: 100%;
      height: 100%;
      color: var(--muted);
    }
    svg {
      width: clamp(24px, 25%, 72px);
      opacity: 0.6;
    }
  `,
})
export class NoPhotoComponent {}
