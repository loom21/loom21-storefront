import { DOCUMENT, Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { StorefrontApi } from '../api/storefront-api';
import type { Category, PageSummary, Store } from '../api/types';
import { formatPrice, priceDisplay, withVat } from '../format';
import { Theme, themeOf } from '../gallery';
import { I18n } from '../i18n/i18n.service';
import { TENANT } from '../tenant/tenant';

/**
 * The gallery theme's colour roles, derived from the merchant's accent (a #rrggbb colour) so that any accent works. The
 * ratios give the design plan's values for the default Prussian blue (#24456e). In light mode the links (--accent-ink)
 * are the accent itself. In dark mode they are mostly white: at 30% they stay above 5:1 on the dark --bg and --surface
 * even for a black accent.
 */
export function galleryAccentRoles(accent: string): Record<string, string> {
  return {
    '--store-accent': accent,
    '--store-accent-deep': `color-mix(in oklab, ${accent} 85%, black)`,
    '--store-accent-soft': `color-mix(in oklab, ${accent} 14%, white)`,
    '--store-accent-deep-dark': `color-mix(in oklab, ${accent} 65%, black)`,
    '--store-accent-soft-dark': `color-mix(in oklab, ${accent} 40%, #14202e)`,
    '--store-accent-ink-dark': `color-mix(in oklab, ${accent} 30%, white)`,
  };
}

/**
 * The store (GET /store) and its published pages (GET /pages), loaded once before the first render
 * (app.config.ts). Sets the accent colour as the --accent CSS variable and the theme as data-theme on <html>, on the
 * server too, so the first paint is right. A gallery store also loads its categories here, for its header.
 */
@Injectable({ providedIn: 'root' })
export class StoreConfig {
  private readonly api = inject(StorefrontApi);
  private readonly document = inject(DOCUMENT);
  private readonly i18n = inject(I18n);
  /** The store's own address, for absolute URLs (canonical, JSON-LD). */
  readonly baseUrl = inject(TENANT).baseUrl;
  private readonly tenantId = inject(TENANT).id;

  readonly store = signal<Store | null>(null);
  readonly pages = signal<PageSummary[]>([]);
  readonly display = computed(() => priceDisplay(this.store()?.bitcoin ?? { hidePrices: false, bitcoinOnly: false }));
  readonly canOrder = computed(() => !!this.store()?.checkoutAvailable);
  readonly theme = signal<Theme>('default');
  /** For the few templates that differ in the gallery theme; tokens in styles.scss do the rest. */
  readonly gallery = computed(() => this.theme() === 'gallery');
  /** Gallery stores only (the collections in the header); empty for default stores. */
  readonly categories = signal<Category[]>([]);
  /**
   * Why GET /store failed, when it did: 'unavailable' when the API refused the store (storefront off, key revoked: a
   * 4xx), 'failed' when it couldn't answer (no connection, a 5xx, rate limited), which a retry may fix.
   */
  readonly loadError = signal<'unavailable' | 'failed' | null>(null);

  async load(): Promise<void> {
    if (!this.tenantId) return; // the build reading the routes: no store
    const [store, pages] = await Promise.all([
      firstValueFrom(this.api.store()),
      firstValueFrom(this.api.pages()).catch(() => [] as PageSummary[]),
    ]);
    const theme = themeOf(store);
    if (theme === 'gallery') this.categories.set(await firstValueFrom(this.api.categories()).catch(() => [] as Category[]));
    this.store.set(store);
    this.pages.set(pages);
    this.theme.set(theme);
    const html = this.document.documentElement;
    html.setAttribute('data-theme', theme);
    const accent = store.accentColor;
    if (accent && /^#[0-9a-f]{6}$/i.test(accent)) {
      html.style.setProperty('--accent', accent);
      // The gallery theme reads them from here (styles.scss: its tokens are on body too, and the dark block picks the
      // -dark ones), so they are not set as --accent-* directly.
      if (theme === 'gallery') for (const [name, value] of Object.entries(galleryAccentRoles(accent))) html.style.setProperty(name, value);
    }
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

  /** The price with VAT, as a number (for JSON-LD). */
  gross(amount: number): number {
    const store = this.store();
    return store ? Math.round(withVat(amount, store.vat) * 100) / 100 : amount;
  }
}
