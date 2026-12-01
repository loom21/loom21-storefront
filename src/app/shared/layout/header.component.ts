import { ChangeDetectionStrategy, Component, afterNextRender, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { CartStore } from '../../core/cart/cart.store';
import { pagesIn } from '../../core/gallery';
import { TPipe } from '../../core/i18n/i18n.service';
import { StoreConfig } from '../../core/store/store-config';

/**
 * The store's name or logo, a search box (a plain GET form, works without JavaScript), the journal when it has posts,
 * and the cart. Gallery theme: an accent band with the logo or name centred, the collections (then the journal) and
 * the content pages under it, search and cart icons.
 */
@Component({
  selector: 'app-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, TPipe],
  template: `
    <a class="skip" href="#main">{{ 'nav.skip' | t }}</a>
    @if (config.gallery()) {
      <header class="gheader" data-testid="gallery-header">
        <div class="gheader__top container">
          <a routerLink="/" class="gheader__brand">
            @if (config.store()?.logoUrl; as logo) {
              <img [src]="logo" [alt]="config.store()?.name" height="64" />
            } @else {
              <span class="gheader__name">{{ config.store()?.name }}</span>
            }
          </a>
          <div class="gheader__tools">
            <a routerLink="/search" class="gheader__icon" [attr.aria-label]="'nav.search' | t" data-testid="search-link">
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M10 3a7 7 0 0 1 5.6 11.2l5.1 5.1-1.4 1.4-5.1-5.1A7 7 0 1 1 10 3Zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z"
                />
              </svg>
            </a>
            <a
              routerLink="/cart"
              class="gheader__icon"
              data-testid="cart-link"
              [attr.aria-label]="ready() ? ('nav.cartCount' | t: { n: cart.count() }) : ('nav.cart' | t)"
            >
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M7 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm10 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM5.2 4l.9 2H20a1 1 0 0 1 .9 1.4l-3.4 6.5a2 2 0 0 1-1.8 1.1H8.1l-1 1.8V17h12v2H7a2 2 0 0 1-1.8-3l1.4-2.5L3 4H1V2h3.3l.9 2Z"
                />
              </svg>
              @if (ready() && cart.count() > 0) {
                <span class="gheader__count" data-testid="cart-count">{{ cart.count() }}</span>
              }
            </a>
          </div>
        </div>
        @if (config.categories().length || journal()) {
          <nav class="gheader__nav" [attr.aria-label]="'gallery.collections' | t">
            <ul class="container">
              @for (c of config.categories(); track c.id) {
                <li>
                  <a [routerLink]="['/c', c.slug]" routerLinkActive="is-current">{{ c.name }}</a>
                </li>
              }
              @if (journal()) {
                <li>
                  <a routerLink="/journal" routerLinkActive="is-current" data-testid="journal-link">{{ 'journal.title' | t }}</a>
                </li>
              }
            </ul>
          </nav>
        }
        @if (contentPages().length) {
          <nav class="gheader__nav gheader__nav--pages" [attr.aria-label]="'gallery.pages' | t" data-testid="content-pages">
            <ul class="container">
              @for (p of contentPages(); track p.type) {
                <li>
                  <a [routerLink]="['/pages', p.type]" routerLinkActive="is-current">{{ p.title }}</a>
                </li>
              }
            </ul>
          </nav>
        }
      </header>
    } @else {
      <header class="header">
        <div class="header__inner container">
          <a routerLink="/" class="brand">
            @if (config.store()?.logoUrl; as logo) {
              <img [src]="logo" [alt]="config.store()?.name" height="40" />
            } @else {
              <span class="brand__name">{{ config.store()?.name }}</span>
            }
          </a>
          <form class="search" role="search" action="/search" method="get" (submit)="search($event)">
            <input type="search" name="q" [placeholder]="'search.placeholder' | t" [attr.aria-label]="'nav.search' | t" maxlength="100" />
          </form>
          @if (journal()) {
            <a routerLink="/journal" class="header__link" routerLinkActive="is-current" data-testid="journal-link">{{
              'journal.title' | t
            }}</a>
          }
          <a
            routerLink="/cart"
            class="cart-link"
            data-testid="cart-link"
            [attr.aria-label]="ready() ? ('nav.cartCount' | t: { n: cart.count() }) : ('nav.cart' | t)"
          >
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M7 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm10 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM5.2 4l.9 2H20a1 1 0 0 1 .9 1.4l-3.4 6.5a2 2 0 0 1-1.8 1.1H8.1l-1 1.8V17h12v2H7a2 2 0 0 1-1.8-3l1.4-2.5L3 4H1V2h3.3l.9 2Z"
              />
            </svg>
            <span class="cart-link__text">{{ 'nav.cart' | t }}</span>
            @if (ready() && cart.count() > 0) {
              <span class="cart-link__count" data-testid="cart-count">{{ cart.count() }}</span>
            }
          </a>
        </div>
      </header>
    }
  `,
})
export class HeaderComponent {
  readonly config = inject(StoreConfig);
  readonly cart = inject(CartStore);
  private readonly router = inject(Router);
  /** The cart lives in the browser: its count shows only after hydration, so the server's HTML never disagrees. */
  readonly ready = signal(false);
  readonly contentPages = computed(() => pagesIn(this.config.pages(), 'content'));
  /** "Journal" after the collections (gallery) or before the cart (default), once a post is published. */
  readonly journal = computed(() => !!this.config.store()?.journal);

  constructor() {
    afterNextRender(() => this.ready.set(true));
  }

  search(event: Event): void {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const q = (new FormData(form).get('q') ?? '').toString().trim();
    void this.router.navigate(['/search'], { queryParams: q ? { q } : {} });
  }
}
