import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * rosha's footer-art slot (loom21 docs/SIGNATURE_PLAN.md, G8): white botanicals along the bottom of the footer band, like a sun
 * print; decoration only. Positioned by theme.scss (.gfooter__print) against the band.
 */
@Component({
  selector: 'app-rosha-footer-art',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' },
  template: `
    <img
      class="gfooter__print"
      src="/themes/rosha/cyanotype-botanicals.svg"
      alt=""
      aria-hidden="true"
      width="1200"
      height="360"
      loading="lazy"
      decoding="async"
    />
  `,
})
export class FooterArtComponent {}
