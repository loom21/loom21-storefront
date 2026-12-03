import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { pagesIn, taglineLines } from '../../core/gallery';
import { TPipe } from '../../core/i18n/i18n.service';
import { StoreConfig } from '../../core/store/store-config';

/**
 * The store's pages, contact, social links, footer text and, when the plan shows it, "Powered by Loom21". Gallery theme
 * (docs/DESIGN_PASS_PLAN.md, decision 13): an accent band with four columns (the logo or name and the tagline; Shop =
 * the collections; Studio = the content pages and the journal; Contact and Information = the legal pages), then a base
 * line with the copyright.
 */
@Component({
  selector: 'app-footer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe],
  template: `
    @let store = config.store();
    @if (config.gallery()) {
      <footer class="gfooter" data-testid="gallery-footer">
        <div class="gfooter__band">
          <!-- G8: white botanicals along the bottom of the band, like a sun print; decoration only. -->
          <img
            class="gfooter__print"
            src="/images/gallery/cyanotype-botanicals.svg"
            alt=""
            aria-hidden="true"
            width="1200"
            height="360"
            loading="lazy"
            decoding="async"
          />
          <div class="container gfooter__cols">
            <div class="gfooter__brand">
              <a routerLink="/" class="gfooter__home">
                @if (store?.logoUrl; as logo) {
                  <img [src]="logo" [alt]="store?.name" height="44" loading="lazy" />
                } @else {
                  <span class="gfooter__name">{{ store?.name }}</span>
                }
              </a>
              @for (line of tagline(); track $index) {
                <p>{{ line }}</p>
              }
            </div>
            <nav [attr.aria-label]="'footer.shop' | t">
              <h2 class="gfooter__title">{{ 'footer.shop' | t }}</h2>
              <ul>
                @for (c of config.categories(); track c.id) {
                  <li>
                    <a [routerLink]="['/c', c.slug]">{{ c.name }}</a>
                  </li>
                } @empty {
                  <li>
                    <a routerLink="/search">{{ 'nav.shop' | t }}</a>
                  </li>
                }
              </ul>
            </nav>
            @if (studioPages().length || store?.journal) {
              <nav [attr.aria-label]="'footer.studio' | t">
                <h2 class="gfooter__title">{{ 'footer.studio' | t }}</h2>
                <ul>
                  @for (p of studioPages(); track p.type) {
                    <li>
                      <a [routerLink]="['/pages', p.type]">{{ p.title }}</a>
                    </li>
                  }
                  @if (store?.journal) {
                    <li>
                      <a routerLink="/journal">{{ 'journal.title' | t }}</a>
                    </li>
                  }
                </ul>
              </nav>
            }
            <div class="gfooter__stack">
              @if (store?.supportEmail || social().length) {
                <div>
                  <h2 class="gfooter__title">{{ 'footer.contact' | t }}</h2>
                  <ul>
                    @if (store?.supportEmail) {
                      <li>
                        <a [href]="'mailto:' + store!.supportEmail">{{ store!.supportEmail }}</a>
                      </li>
                    }
                    @for (link of social(); track link.url) {
                      <li>
                        <a [href]="link.url" rel="noopener me" target="_blank">{{ link.label }}</a>
                      </li>
                    }
                  </ul>
                </div>
              }
              @if (legalPages().length) {
                <nav [attr.aria-label]="'footer.info' | t">
                  <h2 class="gfooter__title">{{ 'footer.info' | t }}</h2>
                  <ul>
                    @for (p of legalPages(); track p.type) {
                      <li>
                        <a [routerLink]="['/pages', p.type]">{{ p.title }}</a>
                      </li>
                    }
                  </ul>
                </nav>
              }
            </div>
          </div>
        </div>
        <div class="gfooter__base">
          <div class="container gfooter__base-inner">
            <span>© {{ year }} {{ store?.name }}</span>
            @if (store?.footerText) {
              <span class="gfooter__text">{{ store!.footerText }}</span>
            }
            @if (store?.showPoweredBy) {
              <a href="https://loom21.com/?utm_source=storefront" rel="noopener" data-testid="powered-by">{{ 'footer.poweredBy' | t }}</a>
            }
          </div>
        </div>
      </footer>
    } @else {
      <footer class="footer">
        <div class="container footer__inner">
          @if (config.pages().length) {
            <nav [attr.aria-label]="'footer.pages' | t">
              <h2 class="footer__title">{{ 'footer.pages' | t }}</h2>
              <ul>
                @for (p of config.pages(); track p.type) {
                  <li>
                    <a [routerLink]="['/pages', p.type]">{{ p.title }}</a>
                  </li>
                }
              </ul>
            </nav>
          }
          @if (store?.supportEmail) {
            <div>
              <h2 class="footer__title">{{ 'footer.contact' | t }}</h2>
              <a [href]="'mailto:' + store!.supportEmail">{{ store!.supportEmail }}</a>
            </div>
          }
          @if (social().length) {
            <div>
              <h2 class="footer__title">{{ 'footer.social' | t }}</h2>
              <ul>
                @for (link of social(); track link.url) {
                  <li>
                    <a [href]="link.url" rel="noopener me" target="_blank">{{ link.label }}</a>
                  </li>
                }
              </ul>
            </div>
          }
        </div>
        <div class="container footer__bottom">
          @if (store?.footerText) {
            <p class="footer__text">{{ store!.footerText }}</p>
          }
          @if (store?.showPoweredBy) {
            <a class="powered" href="https://loom21.com/?utm_source=storefront" rel="noopener" data-testid="powered-by">{{
              'footer.poweredBy' | t
            }}</a>
          }
        </div>
      </footer>
    }
  `,
})
export class FooterComponent {
  readonly config = inject(StoreConfig);
  readonly year = new Date().getFullYear();
  readonly tagline = computed(() => taglineLines(this.config.store()?.tagline));
  readonly studioPages = computed(() => pagesIn(this.config.pages(), 'content'));
  readonly legalPages = computed(() => pagesIn(this.config.pages(), 'legal'));

  /** The social links with a readable name: the site's, without www. (instagram.com, x.com…). */
  readonly social = computed(() =>
    (this.config.store()?.socialLinks ?? [])
      .filter(url => url.startsWith('https://'))
      .map(url => {
        try {
          return { url, label: new URL(url).hostname.replace(/^www\./, '') };
        } catch {
          return null;
        }
      })
      .filter((l): l is { url: string; label: string } => !!l),
  );
}
