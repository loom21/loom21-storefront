import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import type { ProductImage } from '../core/api/types';
import { TPipe } from '../core/i18n/i18n.service';
import type { StoreLink } from '../core/store-link';

/**
 * The hero switch's split hero (loom21 docs/MARKET_PLAN.md, M5b), for any theme that asks for it. With GET /store's hero
 * picture: the picture (55%) beside the text (45%) from 900px, on top of it below. Without one but with a tagline or a
 * hero link: a slim band on --surface with the same text. With none of them: only the page's h1 (the store's name, for
 * screen readers), so a home without a hero takes no space and still has its one h1. The text: the tagline's first line
 * as the h1 (else the store's name), its other lines under it, and the hero link as a button with its text (else
 * "Now"). The picture is the page's largest paint: high priority, never lazy, in a 16:9 box (cover; at most 420px high
 * from 900px, 40vh below) whatever its own shape, so nothing moves when it arrives. The API gives a hero no size: the
 * width and height default to 16:9, as the full hero's.
 */
@Component({
  selector: 'app-split-hero',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, RouterLink, TPipe],
  template: `
    @let picture = image();
    @let link = heroLink();
    @if (picture || lines().length || link) {
      <section class="container shero" [class.shero--band]="!picture" data-testid="split-hero">
        @if (picture) {
          <img
            class="shero__pic"
            [src]="picture.large"
            [attr.srcset]="picture.normal + ' 1280w, ' + picture.large + ' 2560w'"
            sizes="(min-width: 1320px) 715px, (min-width: 900px) 55vw, 100vw"
            alt=""
            [attr.width]="picture.width ?? 1600"
            [attr.height]="picture.height ?? 900"
            fetchpriority="high"
            decoding="async"
            data-testid="hero-picture"
          />
        }
        <div class="shero__text">
          <h1 class="shero__title">{{ lines().length ? lines()[0] : storeName() }}</h1>
          @if (lines().length > 1) {
            <p class="shero__sub">{{ lines().slice(1).join(' · ') }}</p>
          }
          @if (link) {
            <ng-template #label>{{ linkText() || ('home.now' | t) }} →</ng-template>
            @if (link.kind === 'internal') {
              <a class="button button--primary shero__cta" [routerLink]="link.tree" data-testid="hero-link"
                ><ng-container [ngTemplateOutlet]="label"
              /></a>
            } @else {
              <a class="button button--primary shero__cta" [href]="link.href" rel="noopener" data-testid="hero-link"
                ><ng-container [ngTemplateOutlet]="label"
              /></a>
            }
          }
        </div>
      </section>
    } @else {
      <h1 class="visually-hidden">{{ storeName() }}</h1>
    }
  `,
  styles: `
    .shero {
      display: grid;
      gap: 20px;
      margin-top: 20px;
    }
    .shero__pic {
      display: block;
      width: 100%;
      height: auto;
      aspect-ratio: 16 / 9;
      max-height: 40vh;
      object-fit: cover;
      border-radius: var(--radius);
      background: var(--surface);
    }
    .shero__text {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 12px;
      min-width: 0;
    }
    .shero__title {
      margin: 0;
      font-family: var(--font-display);
      font-weight: var(--display-weight, 600);
      font-size: clamp(1.75rem, 1.2rem + 2vw, 2.75rem);
      line-height: 1.15;
      /*
       * Its own: a theme's heading spacing can differ between the inlined first paint and its full stylesheet (market's
       * h1 rule loses to its :is(…) rule only once that arrives), which re-wrapped the tagline on a phone.
       */
      letter-spacing: -0.015em;
      overflow-wrap: anywhere;
    }
    .shero__sub {
      margin: 0;
      color: var(--muted);
      max-width: 60ch;
    }
    .shero__cta {
      margin-top: 4px;
    }
    /* Over a theme's link colour (market's :root:where(…) a is more specific than .button--primary). */
    .shero__cta,
    .shero__cta:hover {
      color: var(--accent-text);
    }
    .shero--band .shero__text {
      padding: 24px;
      border-radius: var(--radius);
      background: var(--surface);
    }
    .shero--band .shero__title {
      font-size: clamp(1.5rem, 1.2rem + 1.2vw, 2rem);
    }
    @media (min-width: 900px) {
      .shero:not(.shero--band) {
        grid-template-columns: 55fr 45fr;
        align-items: center;
        gap: 40px;
        margin-top: 28px;
      }
      .shero__pic {
        max-height: 420px;
      }
      .shero--band .shero__text {
        flex-direction: row;
        flex-wrap: wrap;
        align-items: center;
        column-gap: 24px;
        padding: 24px 32px;
      }
      .shero--band .shero__sub {
        flex: 1 1 24ch;
      }
    }
  `,
})
export class SplitHeroComponent {
  readonly image = input<ProductImage | null>(null);
  /** The tagline's lines (taglineLines). */
  readonly tagline = input<string[]>([]);
  readonly storeName = input('');
  /** The hero link, already checked (storeLink); null when none is set. */
  readonly heroLink = input<StoreLink | null>(null);
  readonly linkText = input('');
  readonly lines = computed(() => this.tagline().filter(line => line.trim()));
}
