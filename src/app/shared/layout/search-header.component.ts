import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';
import { CartStore } from '../../core/cart/cart.store';
import { PluralPipe, TPipe } from '../../core/i18n/i18n.service';
import { StoreConfig } from '../../core/store/store-config';

/**
 * The header switch's compact-search (loom21 docs/MARKET_PLAN.md, M3): the logo left, a collections menu, a search form in
 * the bar and the cart. The form is a plain GET to /search?q= with a label for screen readers, so it is rendered on the
 * server and works without JavaScript. Below 900px the bar shows a search icon instead: a link to /search (its own
 * form) without JavaScript, and with it a button that opens the field under the bar and focuses it. The collections
 * menu is a <details> disclosure (it opens without JavaScript), closed again after each navigation and on Escape.
 */
@Component({
  selector: 'app-search-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe, PluralPipe],
  template: `
    <header class="sheader" data-testid="search-header">
      <div class="sheader__bar container">
        <a routerLink="/" class="sheader__brand">
          @if (config.store()?.logoUrl; as logo) {
            <img [src]="logo" [alt]="config.store()?.name" height="40" />
          } @else {
            <span class="sheader__name">{{ config.store()?.name }}</span>
          }
        </a>
        @if (config.categories().length) {
          <details class="sheader__menu" #menu (keydown.escape)="closeMenu(true)" data-testid="collections-menu">
            <summary class="sheader__menu-button">
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path fill="currentColor" d="M3 6h18v2H3V6Zm0 5h18v2H3v-2Zm0 5h18v2H3v-2Z" />
              </svg>
              <span class="sheader__menu-text">{{ 'nav.categories' | t }}</span>
            </summary>
            <nav class="sheader__panel" [attr.aria-label]="'nav.categories' | t">
              <ul>
                <li>
                  <a routerLink="/search">{{ 'home.all' | t }}</a>
                </li>
                @for (c of config.categories(); track c.id) {
                  <li>
                    <a [routerLink]="['/c', c.slug]">{{ c.name }}</a>
                  </li>
                }
              </ul>
            </nav>
          </details>
        }
        <form
          class="sheader__search"
          [class.is-open]="searchOpen()"
          role="search"
          action="/search"
          method="get"
          (submit)="search($event)"
          data-testid="header-search"
        >
          <label class="visually-hidden" for="header-q">{{ 'search.placeholder' | t }}</label>
          <input #field id="header-q" type="search" name="q" [value]="q()" [placeholder]="'search.placeholder' | t" maxlength="100" />
          <button type="submit" class="sheader__go" [attr.aria-label]="'nav.search' | t">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path
                fill="currentColor"
                d="M10 3a7 7 0 0 1 5.6 11.2l5.1 5.1-1.4 1.4-5.1-5.1A7 7 0 1 1 10 3Zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z"
              />
            </svg>
          </button>
        </form>
        <!-- A plain link (not routerLink, which would navigate anyway): /search without JavaScript, a toggle with it. -->
        <a
          href="/search"
          class="sheader__icon sheader__open"
          [attr.role]="ready() ? 'button' : null"
          [attr.aria-label]="'nav.search' | t"
          [attr.aria-expanded]="ready() ? searchOpen() : null"
          aria-controls="header-q"
          (click)="toggleSearch($event)"
          data-testid="search-toggle"
        >
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path
              fill="currentColor"
              d="M10 3a7 7 0 0 1 5.6 11.2l5.1 5.1-1.4 1.4-5.1-5.1A7 7 0 1 1 10 3Zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z"
            />
          </svg>
        </a>
        <a
          routerLink="/cart"
          class="sheader__icon sheader__cart"
          data-testid="cart-link"
          [attr.aria-label]="ready() ? ('nav.cartCount' | plural: cart.count()) : ('nav.cart' | t)"
        >
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M7 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm10 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM5.2 4l.9 2H20a1 1 0 0 1 .9 1.4l-3.4 6.5a2 2 0 0 1-1.8 1.1H8.1l-1 1.8V17h12v2H7a2 2 0 0 1-1.8-3l1.4-2.5L3 4H1V2h3.3l.9 2Z"
            />
          </svg>
          @if (ready() && cart.count() > 0) {
            <span class="sheader__count" data-testid="cart-count">{{ cart.count() }}</span>
          }
        </a>
      </div>
    </header>
  `,
  styles: `
    .sheader {
      position: sticky;
      top: 0;
      z-index: 5;
      border-bottom: 1px solid var(--border);
      background: var(--header-bg, var(--bg));
      color: var(--header-fg, var(--fg));
    }
    .sheader__bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      min-height: 64px;
      padding-top: 8px;
      padding-bottom: 8px;
    }
    .sheader__brand {
      display: flex;
      align-items: center;
      min-width: 0;
      color: inherit;
      font-weight: 700;
      font-size: 1.15rem;
      text-decoration: none;
    }
    .sheader__brand img {
      height: 40px;
      width: auto;
      max-width: 100%;
      object-fit: contain;
    }
    .sheader__name {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .sheader__menu {
      position: relative;
    }
    .sheader__menu-button {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 10px;
      border-radius: var(--radius-sm, 8px);
      cursor: pointer;
      list-style: none;
      font-weight: 500;
    }
    .sheader__menu-button::-webkit-details-marker {
      display: none;
    }
    .sheader__menu-button:hover,
    .sheader__menu[open] .sheader__menu-button {
      background: var(--surface);
    }
    .sheader__panel {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      z-index: 6;
      min-width: 220px;
      max-height: 70vh;
      overflow: auto;
      padding: 6px;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm, 8px);
      background: var(--bg);
      box-shadow: 0 8px 24px rgb(0 0 0 / 0.12);
    }
    .sheader__panel ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .sheader__panel a {
      display: block;
      padding: 8px 10px;
      border-radius: 6px;
      color: var(--fg);
      text-decoration: none;
    }
    .sheader__panel a:hover {
      background: var(--surface);
    }
    .sheader__search {
      flex: 1 1 280px;
      display: flex;
      min-width: 0;
      max-width: 640px;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm, 8px);
      background: var(--surface);
    }
    .sheader__search:focus-within {
      border-color: var(--accent-ink, var(--accent));
    }
    .sheader__search input {
      flex: 1;
      min-width: 0;
      padding: 9px 12px;
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      outline: none;
    }
    .sheader__go {
      display: grid;
      place-items: center;
      padding: 0 12px;
      border: 0;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
    }
    .sheader__icon {
      position: relative;
      display: inline-grid;
      place-items: center;
      padding: 8px;
      color: inherit;
    }
    .sheader__cart {
      margin-left: auto;
    }
    .sheader__open {
      display: none;
    }
    .sheader__count {
      position: absolute;
      top: 0;
      right: -2px;
      min-width: 18px;
      height: 18px;
      padding: 0 5px;
      border-radius: 999px;
      background: var(--accent);
      color: var(--accent-text);
      font-size: 0.7rem;
      display: grid;
      place-items: center;
    }
    @media (min-width: 900px) {
      .sheader__search {
        margin-left: 8px;
      }
    }
    @media (max-width: 899.98px) {
      /* Room for the menu, search and cart icons (118px) and the gaps: a long name takes two lines instead of wrapping the bar. */
      .sheader__brand {
        max-width: calc(100% - 156px);
      }
      .sheader__name {
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        white-space: normal;
        overflow-wrap: anywhere;
        line-height: 1.2;
      }
      .sheader__menu-text {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
      .sheader__open {
        display: inline-grid;
        margin-left: auto;
      }
      .sheader__cart {
        margin-left: 0;
      }
      .sheader__search {
        display: none;
        order: 5;
        flex-basis: 100%;
        max-width: none;
      }
      .sheader__search.is-open {
        display: flex;
      }
    }
  `,
})
export class SearchHeaderComponent {
  readonly config = inject(StoreConfig);
  readonly cart = inject(CartStore);
  private readonly router = inject(Router);
  /** The cart's count and the field's toggle start working after hydration, so the server's HTML never disagrees. */
  readonly ready = signal(false);
  /** Below 900px: the field is open under the bar. */
  readonly searchOpen = signal(false);
  private readonly menu = viewChild<ElementRef<HTMLDetailsElement>>('menu');
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  /** On the search page, the field shows its text. */
  readonly q = toSignal(inject(ActivatedRoute).queryParamMap.pipe(map(params => params.get('q') ?? '')), { initialValue: '' });

  constructor() {
    afterNextRender(() => this.ready.set(true));
    this.router.events
      .pipe(
        filter(e => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.closeMenu(false);
        this.searchOpen.set(false);
      });
  }

  closeMenu(focus: boolean): void {
    const details = this.menu()?.nativeElement;
    if (!details?.open) return;
    details.open = false;
    if (focus) details.querySelector('summary')?.focus();
  }

  /** With JavaScript the icon opens (or closes) the field instead of going to /search. */
  toggleSearch(event: Event): void {
    event.preventDefault();
    const open = !this.searchOpen();
    this.searchOpen.set(open);
    if (open) setTimeout(() => this.field()?.nativeElement.focus());
  }

  search(event: Event): void {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const q = (new FormData(form).get('q') ?? '').toString().trim();
    void this.router.navigate(['/search'], { queryParams: q ? { q } : {} });
  }
}
