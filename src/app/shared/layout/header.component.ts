import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter, map } from 'rxjs';
import { CartStore } from '../../core/cart/cart.store';
import { pagesIn } from '../../core/gallery';
import { PluralPipe, TPipe } from '../../core/i18n/i18n.service';
import { StoreConfig } from '../../core/store/store-config';
import { SearchHeaderComponent } from './search-header.component';

/**
 * The store's name or logo, a search box (a plain GET form, works without JavaScript), the journal when it has posts,
 * and the cart (the theme's header switch: split). centered (the gallery theme, loom21 docs/DESIGN_PASS_PLAN.md, decisions 1-3): on paper, the logo left, one nav row centred
 * (Shop, Journal, the content pages), search and cart right. The collections are not in it (the pages show them), except
 * in the phone menu: a <details> disclosure, so it opens without JavaScript. compact-search: SearchHeaderComponent.
 */
@Component({
  selector: 'app-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, TPipe, PluralPipe, SearchHeaderComponent],
  template: `
    <a class="skip" [href]="skipHref()" (click)="skip($event)">{{ 'nav.skip' | t }}</a>
    @if (config.layout().header === 'centered') {
      <header class="gheader" data-testid="gallery-header">
        <div class="gheader__bar container">
          <a routerLink="/" class="gheader__brand">
            @if (config.store()?.logoUrl; as logo) {
              <img [src]="logo" [alt]="config.store()?.name" height="40" />
            } @else {
              <span class="gheader__name">{{ config.store()?.name }}</span>
            }
          </a>
          <nav class="gheader__nav" [attr.aria-label]="'gallery.pages' | t" data-testid="header-nav">
            <ul>
              <li>
                <a routerLink="/search" [class.is-current]="inShop()" [attr.aria-current]="inShop() ? 'page' : null">{{
                  'nav.shop' | t
                }}</a>
              </li>
              @if (journal()) {
                <li>
                  <a routerLink="/journal" routerLinkActive="is-current" ariaCurrentWhenActive="page" data-testid="journal-link">{{
                    'journal.title' | t
                  }}</a>
                </li>
              }
              @for (p of contentPages(); track p.type) {
                <li>
                  <a [routerLink]="['/pages', p.type]" routerLinkActive="is-current" ariaCurrentWhenActive="page">{{ p.title }}</a>
                </li>
              }
            </ul>
          </nav>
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
              [attr.aria-label]="ready() ? ('nav.cartCount' | plural: cart.count()) : ('nav.cart' | t)"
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
            <!-- Below 900px: a disclosure that opens without JavaScript, closed again after each navigation. -->
            <details class="gheader__menu" data-testid="menu" #menu (keydown.escape)="closeMenu(true)">
              <summary class="gheader__icon" [attr.aria-label]="'nav.menu' | t">
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                  <path class="gheader__open" fill="currentColor" d="M3 6h18v2H3V6Zm0 5h18v2H3v-2Zm0 5h18v2H3v-2Z" />
                  <path
                    class="gheader__close"
                    fill="currentColor"
                    d="m6.4 5 5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4 6.4 5Z"
                  />
                </svg>
              </summary>
              <nav class="gheader__panel" [attr.aria-label]="'nav.menu' | t" data-testid="menu-panel">
                <ul class="container">
                  <li>
                    <a routerLink="/search">{{ 'nav.shop' | t }}</a>
                  </li>
                  @if (journal()) {
                    <li>
                      <a routerLink="/journal">{{ 'journal.title' | t }}</a>
                    </li>
                  }
                  @for (p of contentPages(); track p.type) {
                    <li>
                      <a [routerLink]="['/pages', p.type]">{{ p.title }}</a>
                    </li>
                  }
                </ul>
                @if (config.categories().length) {
                  <div class="container">
                    <h2 class="gheader__panel-title">{{ 'gallery.collections' | t }}</h2>
                    <ul>
                      @for (c of config.categories(); track c.id) {
                        <li>
                          <a [routerLink]="['/c', c.slug]">{{ c.name }}</a>
                        </li>
                      }
                    </ul>
                  </div>
                }
              </nav>
            </details>
          </div>
        </div>
      </header>
    } @else if (config.layout().header === 'compact-search') {
      <app-search-header />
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
            [attr.aria-label]="ready() ? ('nav.cartCount' | plural: cart.count()) : ('nav.cart' | t)"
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
  private readonly document = inject(DOCUMENT);
  /** The cart lives in the browser: its count shows only after hydration, so the server's HTML never disagrees. */
  readonly ready = signal(false);
  readonly contentPages = computed(() => pagesIn(this.config.pages(), 'content'));
  /** "Journal" after Shop (gallery) or before the cart (default), once a post is published. */
  readonly journal = computed(() => !!this.config.store()?.journal);
  private readonly menu = viewChild<ElementRef<HTMLDetailsElement>>('menu');
  private readonly url = toSignal(
    this.router.events.pipe(
      filter(e => e instanceof NavigationEnd),
      map(e => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  /** "Shop" is the current item on the search page, a collection and a product. */
  readonly inShop = computed(() => /^\/(search|c\/|p\/)/.test(this.url()));

  /** With the page's own address: index.html's <base href="/"> makes a bare "#main" the home page's. */
  readonly skipHref = computed(() => this.url().split('#')[0] + '#main');

  constructor() {
    afterNextRender(() => this.ready.set(true));
    this.router.events
      .pipe(
        filter(e => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.closeMenu(false));
  }

  /** Closes the phone menu: after a navigation, or on Escape (which also puts the focus back on its button). */
  closeMenu(focus: boolean): void {
    const details = this.menu()?.nativeElement;
    if (!details?.open) return;
    details.open = false;
    if (focus) details.querySelector('summary')?.focus();
  }

  /** Moves the focus to the page's content, without a navigation. Before the script runs, the link's address does it. */
  skip(event: MouseEvent): void {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const main = this.document.getElementById('main');
    if (!main) return;
    event.preventDefault();
    main.focus();
  }

  search(event: Event): void {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const q = (new FormData(form).get('q') ?? '').toString().trim();
    void this.router.navigate(['/search'], { queryParams: q ? { q } : {} });
  }
}
