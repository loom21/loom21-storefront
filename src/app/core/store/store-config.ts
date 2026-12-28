import { DOCUMENT, Injectable, PLATFORM_ID, REQUEST, Type, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Meta } from '@angular/platform-browser';
import { firstValueFrom } from 'rxjs';
import { StorefrontApi } from '../api/storefront-api';
import type { Category, PageSummary, Store } from '../api/types';
import { formatPrice, priceDisplay, withVat } from '../format';
import { I18n } from '../i18n/i18n.service';
import { THEME_STYLES, TENANT } from '../tenant/tenant';
import { resolveTheme, themeAttributes } from '../../../themes/registry';
import type { LayoutSwitches, ResolvedTheme, SlotName } from '../../../themes/types';
import { storeIconHref } from './store-icon';

/**
 * The gallery theme's colour roles, derived from the merchant's accent (a #rrggbb colour) so that any accent works. The
 * ratios give the design plan's values for the default Prussian blue (#24456e). In light mode the links (--accent-ink)
 * are the accent itself. In dark mode they are mostly white: at 30% they stay above 5:1 on the dark --bg and --surface
 * even for a black accent. The market theme uses them too, its soft dark role mixed with its own dark ground.
 */
export function galleryAccentRoles(accent: string, darkGround = '#14202e'): Record<string, string> {
  return {
    '--store-accent': accent,
    '--store-accent-deep': `color-mix(in oklab, ${accent} 85%, black)`,
    '--store-accent-soft': `color-mix(in oklab, ${accent} 14%, white)`,
    '--store-accent-deep-dark': `color-mix(in oklab, ${accent} 65%, black)`,
    '--store-accent-soft-dark': `color-mix(in oklab, ${accent} 40%, ${darkGround})`,
    '--store-accent-ink-dark': `color-mix(in oklab, ${accent} 30%, white)`,
  };
}

/** The market theme's dark --surface (src/themes/market/theme.scss), which its soft dark accent is mixed with. */
const MARKET_DARK_GROUND = '#1a1d21';

/** A demo store's robots meta, on every page (loom21 D2). */
export const DEMO_ROBOTS = 'noindex,nofollow';

/** Waits this long at most for a client-rendered page's theme stylesheet before rendering anyway. */
const STYLESHEET_WAIT_MS = 3000;

/**
 * The store (GET /store) and its published pages (GET /pages), loaded once before the first render
 * (app.config.ts). Resolves the store's theme with its settings (loom21 docs/THEMES_PLAN.md: src/themes/registry.ts) and loads
 * its slot components, sets the accent colour as the --accent CSS variable, the theme as data-theme and its settings as
 * data-* attributes on <html> (themeAttributes), and links the theme's stylesheet: on the server too, so the first
 * paint is right. A gallery store also loads its categories here, for its header and footer.
 *
 * Theme preview (the admin's Preview button opens the store with ?preview=<token>): the token goes to GET /store, on the
 * server and in the browser, which answers with the previewed theme and settings while it is good (preview: true).
 */
@Injectable({ providedIn: 'root' })
export class StoreConfig {
  private readonly api = inject(StorefrontApi);
  private readonly document = inject(DOCUMENT);
  private readonly i18n = inject(I18n);
  /** The store's own address, for absolute URLs (canonical, JSON-LD). */
  readonly baseUrl = inject(TENANT).baseUrl;
  private readonly tenantId = inject(TENANT).id;
  private readonly themeStyles = inject(THEME_STYLES);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly request = inject(REQUEST, { optional: true });
  private readonly meta = inject(Meta);

  readonly store = signal<Store | null>(null);
  readonly pages = signal<PageSummary[]>([]);
  readonly display = computed(() => priceDisplay(this.store()?.bitcoin ?? { hidePrices: false, bitcoinOnly: false }));
  readonly canOrder = computed(() => !!this.store()?.checkoutAvailable);
  /** The store's theme with what it inherits (resolveTheme). */
  readonly theme = signal<ResolvedTheme>(resolveTheme(null));
  /** The theme's layout switches, as the templates render them (header, hero, home sections, grid, card, footer…). */
  readonly layout = computed<LayoutSwitches>(() => this.theme().layout);
  /**
   * The theme is gallery or extends it (rosha): pages use the gallery's markup (title blocks, tiles, the g* classes its
   * stylesheet styles) where no layout switch decides.
   */
  readonly gallery = computed(() => this.theme().lineage.includes('gallery'));
  /**
   * The default family's product grid takes its columns and gap from the grid switch (.grid--cols, .grid--compact): in
   * every theme but default, whose grid fills columns of at least 200px as it always has. The gallery family has its own.
   */
  readonly fixedGrid = computed(() => !this.gallery() && this.theme().id !== 'default');
  /** The .grid element's classes: none for the default theme. */
  readonly gridClass = computed(() =>
    this.fixedGrid() ? `grid grid--cols${this.theme().layout.grid.density === 'compact' ? ' grid--compact' : ''}` : 'grid',
  );
  /** The theme's slot components, loaded before the first render (SlotOutletComponent). */
  readonly slots = signal<Partial<Record<SlotName, Type<unknown>>>>({});
  /** Gallery stores and the compact-search header (the collections in the header); empty for default stores. */
  readonly categories = signal<Category[]>([]);
  /**
   * Why GET /store failed, when it did: 'unavailable' when the API refused the store (storefront off, key revoked: a
   * 4xx), 'failed' when it couldn't answer (no connection, a 5xx, rate limited), which a retry may fix.
   */
  readonly loadError = signal<'unavailable' | 'failed' | null>(null);
  /** A theme preview is showing (the page's ?preview= token is good): the "Preview" label, noindex. */
  readonly preview = signal(false);
  /**
   * The page was opened with a ?preview= token the API no longer takes (expired, or altered): the saved look shows, with
   * a notice the shell keeps for this page view only.
   */
  readonly previewExpired = signal(false);

  async load(): Promise<void> {
    if (!this.tenantId) return; // the build reading the routes: no store
    const token = this.previewToken();
    const [store, pages] = await Promise.all([
      firstValueFrom(this.api.store(token)),
      firstValueFrom(this.api.pages()).catch(() => [] as PageSummary[]),
    ]);
    // An API from before theme settings sends only accentColor.
    const theme = resolveTheme(store.theme, store.themeSettings ?? (store.accentColor ? { accent: store.accentColor } : null));
    const gallery = theme.lineage.includes('gallery');
    // The gallery's header and footer list the collections, and so does the compact-search header's menu.
    const withCategories = gallery || theme.layout.header === 'compact-search';
    const [categories, slots] = await Promise.all([
      withCategories ? firstValueFrom(this.api.categories()).catch(() => [] as Category[]) : Promise.resolve([]),
      this.loadSlots(theme),
    ]);
    if (withCategories) this.categories.set(categories);
    this.store.set(store);
    this.pages.set(pages);
    this.theme.set(theme);
    this.slots.set(slots);
    this.preview.set(!!token && store.preview === true);
    this.previewExpired.set(!!token && store.preview !== true);
    const html = this.document.documentElement;
    html.setAttribute('data-theme', theme.id);
    for (const [name, value] of Object.entries(themeAttributes(theme))) {
      if (value === null) html.removeAttribute(name);
      else html.setAttribute(name, value);
    }
    // colorScheme light: light form controls and scrollbars too.
    if (theme.settings['colorScheme'] === 'light') this.meta.updateTag({ name: 'color-scheme', content: 'light' });
    // A demo store (loom21 D2) and a preview are never indexed (SeoService keeps it so on every page).
    if (store.isDemo) this.meta.updateTag({ name: 'robots', content: DEMO_ROBOTS });
    else if (this.preview()) this.meta.updateTag({ name: 'robots', content: 'noindex' });
    // The theme's accent setting (resolveTheme checked it is a #rrggbb colour).
    const accent = theme.settings['accent'];
    if (typeof accent === 'string') {
      html.style.setProperty('--accent', accent);
      // The gallery and market themes read them from here (their tokens are on body too, and the dark block picks the
      // -dark ones), so they are not set as --accent-* directly.
      const market = theme.lineage.includes('market');
      if (gallery || market)
        for (const [name, value] of Object.entries(galleryAccentRoles(accent, market ? MARKET_DARK_GROUND : undefined)))
          html.style.setProperty(name, value);
    }
    this.setIcon(storeIconHref(store.name ?? '', typeof accent === 'string' ? accent : ''));
    if (theme.id !== 'default') {
      // The grid's columns (the grid switch): the gallery's .ggrid and every other theme's .grid--cols read them.
      const { desktop, tablet, phone } = theme.layout.grid;
      html.style.setProperty('--grid-desktop', String(desktop));
      html.style.setProperty('--grid-tablet', String(tablet));
      html.style.setProperty('--grid-phone', String(phone));
    }
    await this.linkStylesheet(theme.stylesheet);
  }

  /** Points the page's <link rel="icon"> (index.html's, else a new one) at the store's own icon. */
  private setIcon(href: string): void {
    const head = this.document.head;
    let link = head.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) {
      link = this.document.createElement('link');
      link.setAttribute('rel', 'icon');
      head.appendChild(link);
    }
    link.setAttribute('type', 'image/svg+xml');
    link.setAttribute('href', href);
  }

  /** The page address's ?preview= token: on the server the request's, in the browser the address bar's. */
  private previewToken(): string | null {
    const url = this.request?.url ?? this.document.location?.href;
    if (!url) return null;
    try {
      return new URL(url, 'http://localhost').searchParams.get('preview') || null;
    } catch {
      return null;
    }
  }

  /** The theme's slot components (lazy chunks: a store loads only its own theme's). A slot that fails stays empty. */
  private async loadSlots(theme: ResolvedTheme): Promise<Partial<Record<SlotName, Type<unknown>>>> {
    const entries = await Promise.all(
      Object.entries(theme.slots).map(async ([name, load]) => [name, await load().catch(() => null)] as const),
    );
    return Object.fromEntries(entries.filter(([, component]) => component)) as Partial<Record<SlotName, Type<unknown>>>;
  }

  /**
   * Links the theme's stylesheet (theme-<id>.css, with its version from the server). On the server it goes into the
   * page's <head> after styles.css, with a preload at the top of <head>; the build's critical CSS step then inlines the
   * rules the page uses and loads the rest without blocking, as it does for styles.css. In the browser a server-rendered
   * page has it already; a client-rendered one (cart, checkout) adds it and waits for it (at most 3 s), so the first
   * render is styled.
   */
  private async linkStylesheet(bundle: string): Promise<void> {
    const doc = this.document;
    if (doc.head.querySelector('link[data-theme-style]')) return;
    const href = this.themeStyles[bundle] ?? `/${bundle}.css`;
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.setAttribute('data-theme-style', '');
    if (!this.browser) {
      const preload = doc.createElement('link');
      preload.rel = 'preload';
      preload.setAttribute('as', 'style');
      preload.href = href;
      doc.head.insertBefore(preload, doc.head.firstChild);
      doc.head.appendChild(link);
      return;
    }
    await new Promise<void>(resolve => {
      const done = () => resolve();
      link.addEventListener('load', done, { once: true });
      link.addEventListener('error', done, { once: true });
      setTimeout(done, STYLESHEET_WAIT_MS);
      doc.head.appendChild(link);
    });
  }

  /** A unit price as the buyer pays it (VAT included), in the shop's display. Sats are scaled with the VAT too. */
  price(amount: number, sats: number | null | undefined): string {
    const store = this.store();
    if (!store) return '';
    const gross = withVat(amount, store.vat);
    const grossSats = sats == null ? null : withVat(sats, store.vat);
    return formatPrice(this.display(), gross, store.currency, grossSats, this.i18n.locale);
  }

  /** An amount that already includes VAT (a quote's total). */
  amount(amount: number, sats?: number | null): string {
    const store = this.store();
    return store ? formatPrice(this.display(), amount, store.currency, sats, this.i18n.locale) : '';
  }

  /** "incl. 20% VAT", beside a price that has it; empty when the store charges none. */
  readonly vatNote = computed(() => {
    const vat = this.store()?.vat;
    return vat?.charged ? this.i18n.t('price.inclVat', { rate: vat.rate }) : '';
  });

  /** The price with VAT, as a number (for JSON-LD). */
  gross(amount: number): number {
    const store = this.store();
    return store ? Math.round(withVat(amount, store.vat) * 100) / 100 : amount;
  }
}
