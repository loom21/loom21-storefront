import { HttpErrorResponse, HttpRequest, HttpResponse } from '@angular/common/http';
import { PLATFORM_ID, REQUEST } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import bg from './i18n/bg.json';
import en from './i18n/en.json';
import { ApiError } from './api/api-error';
import { SERVER_API_HEADERS, SERVER_API_TIMEOUT_MS, apiInterceptor } from './api/api.interceptor';
import { StorefrontApi } from './api/storefront-api';
import { CartStore, MAX_CART_LINES } from './cart/cart.store';
import { defaultAccentRoles, galleryAccentRoles } from './store/accent';
import { StoreConfig } from './store/store-config';
import type { PageSummary, Store } from './api/types';
import { DemoGate, demoCheckoutGuard } from './store/demo';
import {
  GALLERY_ORIGINAL_CATEGORIES,
  isPressedFlowerCategory,
  artworkFields,
  artworkKind,
  galleryStatus,
  pagesIn,
  priceLabel,
  returnable,
  taglineLines,
} from './gallery';
import { clampQuantity, formatCountdown, formatDate, formatPrice, priceDisplay, withVat } from './format';
import { I18n } from './i18n/i18n.service';
import { buildMessage, fieldErrors, isValidDeadline, maskDate, parseDeadline, parseNumber, todayIso } from './messages';
import type { CommissionQuestion } from './api/types';
import { SeoService, metaDescription, pageDescription, plainText } from './seo/seo.service';
import { TENANT, Tenant } from './tenant/tenant';
import { isSafeImageUrl, renderMarkdown } from '../shared/markdown.pipe';

const tenant = (id = 'shop-a', language: 'en' | 'bg' = 'en'): Tenant => ({
  id,
  publishableKey: 'l21_pk_live_x',
  apiBase: 'https://api.test/storefront/v1',
  language,
  baseUrl: 'https://shop.test',
});

describe('prices', () => {
  it("the store's Bitcoin settings decide fiat, sats or both", () => {
    expect(priceDisplay({ bitcoinOnly: true, hidePrices: false })).toBe('sats');
    expect(priceDisplay({ bitcoinOnly: false, hidePrices: true })).toBe('fiat');
    expect(priceDisplay({ bitcoinOnly: false, hidePrices: false })).toBe('both');
  });

  it('adds VAT when charged, and leaves sats out when there are none', () => {
    expect(withVat(10, { charged: true, rate: 20 })).toBe(12);
    expect(withVat(10, { charged: false, rate: 20 })).toBe(10);
    expect(formatPrice('both', 12, 'EUR', 12_000, 'en-GB')).toBe('€12.00 · 12,000\u00a0sats');
    expect(formatPrice('both', 12, 'EUR', null, 'en-GB')).toBe('€12.00');
    expect(formatPrice('sats', 12, 'EUR', 12_000, 'bg-BG')).toContain('сат.');
  });

  it('clamps quantities and counts down', () => {
    expect(clampQuantity('7', 5)).toBe(5);
    expect(clampQuantity(-2, 5)).toBe(1);
    expect(clampQuantity('x', 5)).toBe(1);
    expect(formatCountdown(65_000)).toBe('1:05');
    expect(formatCountdown(-1)).toBe('0:00');
  });
});

describe('texts', () => {
  it('English and Bulgarian have the same keys, none empty', () => {
    expect(Object.keys(bg).sort()).toEqual(Object.keys(en).sort());
    for (const [key, text] of Object.entries(bg)) expect(text, key).not.toBe('');
  });

  it("a failed call reads as the buyer's text, never the API's code or English detail", () => {
    TestBed.configureTestingModule({ providers: [{ provide: TENANT, useValue: tenant('a', 'bg') }] });
    const i18n = TestBed.inject(I18n);
    const stock = new HttpErrorResponse({
      status: 409,
      error: { code: 'insufficient_stock', detail: 'Not enough', lines: [{ productId: 1, requested: 3, available: 2 }] },
    });
    expect(i18n.error(stock)).toBe('Остават само 2. Обновихме количеството.');
    expect(i18n.error(new HttpErrorResponse({ status: 0 }))).toBe(bg['error.network']);
    expect(i18n.error(new HttpErrorResponse({ status: 418, error: { code: 'teapot', detail: 'English detail' } }))).toBe(
      bg['error.unknown'],
    );
    expect(ApiError.from(new HttpErrorResponse({ status: 404 })).code).toBe('not_found');
  });
});

describe('Markdown the merchant wrote', () => {
  it('becomes HTML, with raw HTML shown as text', () => {
    const html = renderMarkdown('# Hi\n\n**bold** <script>alert(1)</script><img src=x onerror=alert(1)>');
    expect(html).toContain('<h1>Hi</h1>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
  });

  it('loads images only from https: or the store itself; others show their alt text', () => {
    const img = (src: string) => renderMarkdown(`![Frog](${src})`);
    expect(img('https://cdn.test/frog.webp')).toContain('<img src="https://cdn.test/frog.webp" alt="Frog">');
    expect(img('/uploads/frog.webp')).toContain('<img src="/uploads/frog.webp"');
    expect(img('frog.webp')).toContain('<img src="frog.webp"');
    for (const src of ['http://cdn.test/frog.webp', '//cdn.test/frog.webp', 'data:image/png;base64,AAAA', 'javascript:alert(1)']) {
      expect(img(src), src).not.toContain('<img');
      expect(img(src), src).toContain('Frog');
    }
    // The alt text and title are escaped in their attributes: a quote adds no attribute.
    const quoted = renderMarkdown('![Frog" onerror="x](https://cdn.test/f.png "a \\"t\\"")');
    expect(quoted).toContain('alt="Frog&quot; onerror=&quot;x"');
    expect(quoted).not.toContain(' onerror="');
    expect(renderMarkdown('![<b>x</b>](https://cdn.test/f.png)')).toContain('alt="&lt;b&gt;x&lt;/b&gt;"');
    expect(isSafeImageUrl('HTTPS://cdn.test/a.png')).toBe(true);
    expect(isSafeImageUrl('\\\\cdn.test/a.png')).toBe(false);
    expect(isSafeImageUrl('')).toBe(false);
  });

  it('is plain text in a meta description', () => {
    expect(plainText('# Title\n\n**Raw** [honey](https://x) <b>now</b>')).toBe('Title Raw honey now');
  });

  it('a long meta description ends after a whole word, a short one stays as it is', () => {
    expect(metaDescription('Raw **honey**.')).toBe('Raw honey.');
    expect(metaDescription('a'.repeat(300))).toBe('a'.repeat(300));
    const long = metaDescription('Цветя, '.repeat(60));
    expect(long).toMatch(/ Цветя…$/);
    expect(long.length).toBeLessThanOrEqual(300);
    expect(metaDescription('a'.repeat(400))).toBe('a'.repeat(299) + '…');
  });

  it("a page's description leaves out its headings and pictures", () => {
    expect(pageDescription('# About\n\nFrom my **garden**.\n\n![Garden](https://x/g.png)\n\n## Glass\n\nMade in Sofia.')).toBe(
      'From my garden. Made in Sofia.',
    );
    expect(pageDescription('# About')).toBe('');
    expect(pageDescription(null)).toBe('');
  });

  it('in a journal post, shows each image as a figure with its alt text as the caption, by the same rules', () => {
    const html = renderMarkdown('Text\n\n![Turmeric & coffee](https://cdn.test/t.webp)\n\n<script>alert(1)</script>', 'figures');
    expect(html).toContain(
      '<span class="figure"><img src="https://cdn.test/t.webp" alt="Turmeric &amp; coffee" loading="lazy" decoding="async"><span class="figure__caption">Turmeric &amp; coffee</span></span>',
    );
    expect(html).not.toContain('<script>');
    expect(renderMarkdown('![](https://cdn.test/t.webp)', 'figures')).not.toContain('figure__caption');
    const unsafe = renderMarkdown('![Frog" onerror="x](http://cdn.test/f.png)', 'figures');
    expect(unsafe).not.toContain('<img');
    expect(unsafe).not.toContain('onerror="');
    expect(renderMarkdown('![a](https://x/"onload="y.png)', 'figures')).not.toContain('"onload="');
  });
});

describe('dates', () => {
  it('are long, in UTC, in the store language', () => {
    expect(formatDate('2026-11-20T23:30:00Z', 'en-GB')).toBe('20 November 2026');
    expect(formatDate('2026-11-20T09:00:00Z', 'bg-BG')).toMatch(/^20 ноември 2026/);
    expect(formatDate('not a date', 'en-GB')).toBe('');
    expect(formatDate(null, 'en-GB')).toBe('');
  });
});

describe('the cart', () => {
  beforeEach(() => localStorage.clear());

  function cartFor(id: string): CartStore {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: TENANT, useValue: tenant(id) }] });
    return TestBed.inject(CartStore);
  }

  it('keeps ids and quantities per store, capped at the line maximum', () => {
    const a = cartFor('shop-a');
    a.add(100, 2, 10);
    a.add(100, 9, 10);
    a.add(101, 1, 10);
    TestBed.tick();
    expect(a.items()).toEqual([
      { productId: 100, quantity: 10 },
      { productId: 101, quantity: 1 },
    ]);
    expect(a.count()).toBe(11);
    expect(JSON.parse(localStorage.getItem('l21:cart:shop-a')!)).toEqual(a.items());

    const b = cartFor('shop-b');
    expect(b.items()).toEqual([]); // two stores in one browser never mix
    expect(cartFor('shop-a').items().length).toBe(2); // and it survives a reload
  });

  it('holds at most 50 different products: a 51st is refused, not dropped later', () => {
    const cart = cartFor('shop-a');
    for (let id = 1; id <= MAX_CART_LINES; id++) expect(cart.add(id)).toBe(true);
    expect(cart.add(999)).toBe(false);
    expect(cart.add(1)).toBe(true); // more of one already there is fine
    TestBed.tick();
    expect(cart.items().length).toBe(MAX_CART_LINES);
    expect(cartFor('shop-a').items().length).toBe(MAX_CART_LINES);
  });

  it('ignores a damaged stored cart', () => {
    localStorage.setItem('l21:cart:shop-a', '[{"productId":"x","quantity":1},{"productId":5,"quantity":2}]');
    expect(cartFor('shop-a').items()).toEqual([{ productId: 5, quantity: 2 }]);
    localStorage.setItem('l21:cart:shop-a', 'not json');
    expect(cartFor('shop-a').items()).toEqual([]);
  });
});

describe('the API interceptor', () => {
  function headersOf(serverHeaders: Record<string, string> | null, url = 'https://api.test/storefront/v1/store') {
    TestBed.resetTestingModule();
    const providers: unknown[] = [{ provide: TENANT, useValue: tenant() }];
    if (serverHeaders) providers.push({ provide: SERVER_API_HEADERS, useValue: serverHeaders });
    TestBed.configureTestingModule({ providers: providers as never[] });
    let sent: HttpRequest<unknown> | null = null;
    TestBed.runInInjectionContext(() =>
      apiInterceptor(new HttpRequest('GET', url), req => {
        sent = req;
        return of(new HttpResponse());
      }).subscribe(),
    );
    return sent!.headers;
  }

  it("sends the key; only the server adds the secret and the shopper's IP", () => {
    const browser = headersOf(null);
    expect(browser.get('Loom21-Publishable-Key')).toBe('l21_pk_live_x');
    expect(browser.has('Loom21-Server-Secret')).toBe(false);

    const server = headersOf({ 'Loom21-Server-Secret': 'l21_ss_s', 'Loom21-Client-IP': '203.0.113.7' });
    expect(server.get('Loom21-Server-Secret')).toBe('l21_ss_s');
    expect(server.get('Loom21-Client-IP')).toBe('203.0.113.7');
  });

  it('has a time limit on the server only', () => {
    const timeoutOn = (platform: string) => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: TENANT, useValue: tenant() },
          { provide: PLATFORM_ID, useValue: platform },
        ],
      });
      let timeout: number | undefined;
      TestBed.runInInjectionContext(() =>
        apiInterceptor(new HttpRequest('GET', 'https://api.test/storefront/v1/store'), req => {
          timeout = req.timeout;
          return of(new HttpResponse());
        }).subscribe(),
      );
      return timeout;
    };
    expect(timeoutOn('server')).toBe(SERVER_API_TIMEOUT_MS);
    expect(timeoutOn('browser')).toBeUndefined();
  });

  it('adds nothing to calls that are not the Storefront API', () => {
    expect(headersOf({ 'Loom21-Server-Secret': 'l21_ss_s' }, 'https://elsewhere.test/x').has('Loom21-Publishable-Key')).toBe(false);
  });

  it('opens the demo dialog for a 409 demo_store, and still hands the error on, as the demo text (loom21 D2)', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: TENANT, useValue: tenant() }] });
    const gate = TestBed.inject(DemoGate);
    const answer = (status: number, code: string) => {
      let failed: unknown = null;
      TestBed.runInInjectionContext(() =>
        apiInterceptor(new HttpRequest('POST', 'https://api.test/storefront/v1/messages', {}), () =>
          throwError(() => new HttpErrorResponse({ status, error: { code } })),
        ).subscribe({ error: e => (failed = e) }),
      );
      return failed;
    };

    expect(answer(409, 'form_unavailable')).toBeInstanceOf(HttpErrorResponse);
    expect(gate.open()).toBe(false);
    const error = answer(409, 'demo_store');
    expect(gate.open()).toBe(true);
    expect(TestBed.inject(I18n).error(error)).toBe(en['error.demo_store']);
  });
});

describe('the demo checkout guard (loom21 D2)', () => {
  const guard = (isDemo: boolean, navigated: boolean) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: TENANT, useValue: tenant() }, provideRouter([])] });
    TestBed.inject(StoreConfig).store.set({ isDemo } as Store);
    TestBed.inject(Router).navigated = navigated;
    const result = TestBed.runInInjectionContext(() => demoCheckoutGuard({} as never, {} as never));
    return { result, open: TestBed.inject(DemoGate).open() };
  };

  it('lets a store that is not a demo check out', () => {
    expect(guard(false, true)).toEqual({ result: true, open: false });
  });

  it("opens the demo dialog instead: from the cart it stays there, opened directly it's the cart", () => {
    expect(guard(true, true)).toEqual({ result: false, open: true });
    const direct = guard(true, false);
    expect(direct.open).toBe(true);
    expect(String(direct.result)).toBe('/cart');
  });
});

describe('the gallery theme', () => {
  it('shows at most three tagline lines, without empty ones', () => {
    expect(taglineLines('Pressed flowers\r\n\n  Cyanotypes  \nGlass\nOne too many')).toEqual(['Pressed flowers', 'Cyanotypes', 'Glass']);
    expect(taglineLines(null)).toEqual([]);
  });

  it("reads an artwork's size, year, original code, series, frame, care and made-to-order; the other fields stay as specs", () => {
    const fields = [
      { name: 'size_cm', label: 'Size', value: '30×40' },
      { name: 'year', label: 'Year', value: 2025 },
      { name: 'original_code', label: 'Original', value: ' RH-013 ' },
      { name: 'paper', label: 'Paper', value: 'Nepalese' },
      { name: 'series', label: 'Series', value: 'Zodiac' },
      { name: 'made_to_order', label: 'Made to order', value: true },
      { name: 'frame', label: 'Frame', value: 'Black wooden frame, glass' },
      { name: 'care', label: 'Care', value: ' Wipe with a dry cloth. ' },
    ];
    expect(artworkFields(fields)).toEqual({
      size: '30×40',
      year: '2025',
      originalCode: 'RH-013',
      series: 'Zodiac',
      frame: 'Black wooden frame, glass',
      care: 'Wipe with a dry cloth.',
      kind: null,
      madeToOrder: true,
      rest: [fields[3]],
    });
    expect(artworkFields([{ name: 'year', label: 'Year', value: { x: 1 } }])).toEqual({
      size: null,
      year: null,
      originalCode: null,
      series: null,
      frame: null,
      care: null,
      kind: null,
      madeToOrder: false,
      rest: [],
    });
    expect(artworkFields([{ name: 'made_to_order', label: 'Made to order', value: 'Да' }]).madeToOrder).toBe(true);
    expect(artworkFields([{ name: 'made_to_order', label: 'Made to order', value: false }]).madeToOrder).toBe(false);
  });

  it('knows a pressed-flower collection by slug or name, and nothing else', () => {
    expect(isPressedFlowerCategory({ slug: 'herbarii' })).toBe(true);
    expect(isPressedFlowerCategory({ slug: 'custom-slug', name: ' ХЕРБАРИИ ' })).toBe(true);
    expect(isPressedFlowerCategory({ slug: 'pressed-flowers', name: null })).toBe(true);
    expect(isPressedFlowerCategory({ slug: 'tsianotipii', name: 'Цианотипии' })).toBe(false);
    expect(isPressedFlowerCategory({ slug: 'vases', name: 'Vases' })).toBe(false);
    expect(isPressedFlowerCategory(null)).toBe(false);
  });

  it('a status pill: originals one of a kind or sold, editions in stock or out of stock, made to order always', () => {
    const stock = (status: 'in_stock' | 'out_of_stock') => ({
      availability: { status, quantity: null, maxQuantity: status === 'in_stock' ? 1 : 0 },
    });
    expect(galleryStatus(stock('in_stock'), 'original')).toBe('availableOriginal');
    expect(galleryStatus(stock('out_of_stock'), 'original')).toBe('sold');
    expect(galleryStatus(stock('in_stock'), 'edition')).toBe('available');
    expect(galleryStatus(stock('out_of_stock'), 'edition')).toBe('outOfStock');
    expect(galleryStatus(stock('out_of_stock'), 'madeToOrder')).toBe('madeToOrder');
  });

  it('the 14-day right of return: not for services or work made to order', () => {
    expect(returnable({ isService: false }, 'original')).toBe(true);
    expect(returnable({ isService: false }, 'edition')).toBe(true);
    expect(returnable({ isService: true }, 'edition')).toBe(false);
    expect(returnable({ isService: false }, 'madeToOrder')).toBe(false);
  });

  it("derives the colour roles from the merchant's accent on <html>, for gallery stores only", async () => {
    const html = document.documentElement;
    // As on a server-rendered page: the theme's stylesheet is linked already, so load() doesn't wait for one.
    const sheet = document.createElement('link');
    sheet.setAttribute('data-theme-style', '');
    document.head.appendChild(sheet);
    const load = async (theme: string) => {
      html.removeAttribute('style');
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: TENANT, useValue: tenant() },
          {
            provide: StorefrontApi,
            useValue: { store: () => of({ theme, accentColor: '#7a1f2b' }), pages: () => of([]), categories: () => of([]) },
          },
        ],
      });
      await TestBed.inject(StoreConfig).load();
    };

    await load('gallery');
    expect(html.style.getPropertyValue('--accent')).toBe('#7a1f2b');
    expect(html.style.getPropertyValue('--store-accent')).toBe('#7a1f2b');
    for (const [name, value] of Object.entries(galleryAccentRoles('#7a1f2b'))) expect(html.style.getPropertyValue(name), name).toBe(value);
    expect(galleryAccentRoles('#7a1f2b')['--store-accent-ink-dark']).toBe('color-mix(in oklab, #7a1f2b 30%, white)');

    await load('default');
    expect(html.style.getPropertyValue('--accent')).toBe('#7a1f2b');
    // The default theme's own roles, and none of the gallery's.
    for (const [name, value] of Object.entries(defaultAccentRoles('#7a1f2b'))) expect(html.style.getPropertyValue(name), name).toBe(value);
    expect(html.style.length).toBe(4);
    html.removeAttribute('style');
    html.removeAttribute('data-theme');
    sheet.remove();
  });

  it('sets the resolved theme and its settings on <html>, the tiled grid only for the gallery family', async () => {
    const html = document.documentElement;
    const sheet = document.createElement('link');
    sheet.setAttribute('data-theme-style', '');
    document.head.appendChild(sheet);
    const load = async (theme: string | null, themeSettings: Record<string, unknown> | null = null) => {
      html.removeAttribute('style');
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: TENANT, useValue: tenant() },
          {
            provide: StorefrontApi,
            useValue: { store: () => of({ theme, themeSettings, accentColor: null }), pages: () => of([]), categories: () => of([]) },
          },
        ],
      });
      const config = TestBed.inject(StoreConfig);
      await config.load();
      return config;
    };

    const rosha = await load('rosha');
    expect(html.getAttribute('data-theme')).toBe('rosha');
    expect(rosha.gallery()).toBe(true);
    expect(rosha.layout().footer).toBe('band');
    expect(Object.keys(rosha.slots()).sort()).toEqual(['footer-art', 'section-divider']);
    expect(html.style.getPropertyValue('--grid-desktop')).toBe('3');
    expect(html.getAttribute('data-card')).toBe('mat');
    expect(html.getAttribute('data-paper')).toBe('');
    expect(html.getAttribute('data-fonts')).toBe('classic');
    // The theme's own accent when the store has none.
    expect(html.style.getPropertyValue('--store-accent')).toBe('#24456E');

    const gallery = await load('gallery', {
      accent: '#7a1f2b',
      fontPairing: 'modern',
      tileRatio: '4/5',
      cardStyle: 'bordered',
      paperTexture: false,
      colorScheme: 'light',
    });
    expect(html.getAttribute('data-theme')).toBe('gallery');
    expect(gallery.slots()).toEqual({});
    expect(gallery.layout().card).toBe('bordered');
    expect(html.style.getPropertyValue('--store-accent')).toBe('#7a1f2b');
    expect(html.getAttribute('data-fonts')).toBe('modern');
    expect(html.getAttribute('data-tile-ratio')).toBe('4/5');
    expect(html.getAttribute('data-card')).toBe('bordered');
    expect(html.hasAttribute('data-paper')).toBe(false);
    expect(html.getAttribute('data-scheme')).toBe('light');
    expect(document.head.querySelector('meta[name="color-scheme"]')?.getAttribute('content')).toBe('light');

    // An unknown theme is the default; the gallery family's attributes go.
    for (const theme of ['default', 'nope', null]) {
      const config = await load(theme);
      expect(html.getAttribute('data-theme'), String(theme)).toBe('default');
      expect(config.gallery()).toBe(false);
      expect(html.style.getPropertyValue('--accent')).toBe('#1F6FEB');
      expect(html.style.getPropertyValue('--store-accent')).toBe('');
      expect(html.style.getPropertyValue('--grid-desktop')).toBe('');
      expect(html.getAttribute('data-fonts')).toBe('modern');
      for (const name of ['data-scheme', 'data-tile-ratio', 'data-card', 'data-paper']) expect(html.hasAttribute(name), name).toBe(false);
    }
    for (const name of ['style', 'data-theme', 'data-fonts']) html.removeAttribute(name);
    document.head.querySelector('meta[name="color-scheme"]')?.remove();
    sheet.remove();
  });

  it("sends the page's ?preview= token to GET /store and tells a good preview from an expired one", async () => {
    const html = document.documentElement;
    const sheet = document.createElement('link');
    sheet.setAttribute('data-theme-style', '');
    document.head.appendChild(sheet);
    const tokens: (string | null | undefined)[] = [];
    const load = async (url: string, preview: boolean) => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: TENANT, useValue: tenant() },
          { provide: REQUEST, useValue: new Request(url) },
          {
            provide: StorefrontApi,
            useValue: {
              store: (token?: string | null) => {
                tokens.push(token);
                return of({ theme: preview ? 'gallery' : 'default', themeSettings: null, accentColor: null, preview });
              },
              pages: () => of([]),
              categories: () => of([]),
            },
          },
        ],
      });
      const config = TestBed.inject(StoreConfig);
      await config.load();
      return config;
    };
    const robots = () => document.head.querySelector('meta[name="robots"]')?.getAttribute('content') ?? null;

    const good = await load('http://shop.example/p/x?preview=tok.sig', true);
    expect(tokens.pop()).toBe('tok.sig');
    expect([good.preview(), good.previewExpired()]).toEqual([true, false]);
    expect(html.getAttribute('data-theme')).toBe('gallery');
    expect(robots()).toBe('noindex');
    // SeoService keeps every page of a preview noindex, without a canonical URL.
    TestBed.inject(SeoService).set({ title: 'x', path: '/p/x' });
    expect(robots()).toBe('noindex');
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull();
    document.head.querySelector('meta[name="robots"]')?.remove();

    const expired = await load('http://shop.example/?preview=old', false);
    expect(tokens.pop()).toBe('old');
    expect([expired.preview(), expired.previewExpired()]).toEqual([false, true]);
    expect(robots()).toBeNull();

    const plain = await load('http://shop.example/?q=1', false);
    expect(tokens.pop()).toBeNull();
    expect([plain.preview(), plain.previewExpired()]).toEqual([false, false]);

    for (const name of ['style', 'data-theme', 'data-fonts', 'data-tile-ratio', 'data-card']) html.removeAttribute(name);
    sheet.remove();
  });

  it('makes every page of a demo store noindex,nofollow, without a canonical URL (loom21 D2)', async () => {
    const sheet = document.createElement('link');
    sheet.setAttribute('data-theme-style', '');
    document.head.appendChild(sheet);
    const robots = () => document.head.querySelector('meta[name="robots"]')?.getAttribute('content') ?? null;
    const load = async (isDemo: boolean) => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: TENANT, useValue: tenant() },
          {
            provide: StorefrontApi,
            useValue: {
              store: () => of({ theme: 'default', themeSettings: null, accentColor: null, preview: false, isDemo }),
              pages: () => of([]),
              categories: () => of([]),
            },
          },
        ],
      });
      await TestBed.inject(StoreConfig).load();
    };

    await load(true);
    expect(robots()).toBe('noindex,nofollow');
    TestBed.inject(SeoService).set({ title: 'x', path: '/p/x' });
    expect(robots()).toBe('noindex,nofollow');
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull();
    TestBed.inject(SeoService).set({ title: 'x', path: '/c/honey', filtered: true });
    expect(robots()).toBe('noindex,nofollow');
    document.head.querySelector('meta[name="robots"]')?.remove();

    await load(false);
    expect(robots()).toBeNull();
    TestBed.inject(SeoService).set({ title: 'x', path: '/p/x' });
    expect(robots()).toBeNull();
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`${tenant().baseUrl}/p/x`);

    document.head.querySelector('link[rel="canonical"]')?.remove();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('style');
    sheet.remove();
  });

  it('splits pages into content (header) and legal (footer)', () => {
    const page = (type: PageSummary['type'], group: PageSummary['group'] | null): PageSummary =>
      ({ type, group, title: type, updatedAt: '' }) as PageSummary;
    const pages = [page('about', 'content'), page('terms', 'legal'), page('contact', 'content'), page('privacy', null)];
    expect(pagesIn(pages, 'content').map(p => p.type)).toEqual(['about', 'contact']);
    expect(pagesIn(pages, 'legal').map(p => p.type)).toEqual(['terms', 'privacy']);
  });

  it("labels a tile's price: the amount, on request, sold (originals), out of stock (editions), never a stock state made to order", () => {
    const status = (s: 'available' | 'out_of_stock') => ({ status: s, quantity: null, maxQuantity: s === 'available' ? 1 : 0 });
    const art = { price: 120, availability: status('available') };
    const out = { ...art, availability: status('out_of_stock') };
    expect(priceLabel(art, 'original')).toEqual({ kind: 'price', amount: 120 });
    expect(priceLabel({ ...art, price: 0 }, 'original')).toEqual({ kind: 'onRequest' });
    expect(priceLabel(out, 'original')).toEqual({ kind: 'sold' });
    expect(priceLabel({ ...out, price: 0 }, 'original')).toEqual({ kind: 'sold' });
    expect(priceLabel(out, 'edition')).toEqual({ kind: 'outOfStock' });
    expect(priceLabel(out, 'madeToOrder')).toEqual({ kind: 'price', amount: 120 });
    expect(priceLabel({ ...out, price: 0 }, 'madeToOrder')).toEqual({ kind: 'onRequest' });
  });

  it('the kind: the public "kind" field, else original only in the original collections, else edition', () => {
    const kind = (value: unknown) => [{ name: 'kind', label: 'Kind', value }];
    const herbaria = { slug: 'herbarii', name: 'Хербарии' };
    const prints = { slug: 'printove-i-kartichki', name: 'Принтове и картички' };
    expect(artworkKind({ isService: false }, herbaria)).toBe('original');
    expect(artworkKind({ isService: false }, { slug: 'custom-slug', name: 'ЦИАНОТИПИИ' })).toBe('original');
    expect(artworkKind({ isService: false, customFields: [] }, prints)).toBe('edition');
    expect(artworkKind({ isService: false }, null)).toBe('edition');
    expect(artworkKind({ isService: false, customFields: kind('edition') }, herbaria)).toBe('edition');
    expect(artworkKind({ isService: false, customFields: kind(' Original ') }, prints)).toBe('original');
    expect(artworkKind({ isService: false, customFields: kind('made-to-order') }, herbaria)).toBe('madeToOrder');
    expect(artworkKind({ isService: false, customFields: kind('made_to_order') }, prints)).toBe('madeToOrder');
    // An unknown value counts as missing; the older made_to_order field still counts.
    expect(artworkKind({ isService: false, customFields: kind('print') }, herbaria)).toBe('original');
    expect(artworkKind({ isService: false, customFields: [{ name: 'made_to_order', label: 'M', value: 'yes' }] }, herbaria)).toBe(
      'madeToOrder',
    );
    // A grid's summary has the same value as `kind`; null or missing (an older API) is guessed from the collection.
    expect(artworkKind({ isService: false, kind: 'edition' }, herbaria)).toBe('edition');
    expect(artworkKind({ isService: false, kind: ' Original ' }, prints)).toBe('original');
    expect(artworkKind({ isService: false, kind: 'made_to_order' }, prints)).toBe('madeToOrder');
    expect(artworkKind({ isService: false, kind: 'print' }, herbaria)).toBe('original');
    expect(artworkKind({ isService: false, kind: null }, herbaria)).toBe('original');
    // A service is never an original.
    expect(artworkKind({ isService: true, customFields: kind('original') }, herbaria)).toBe('edition');
    expect(GALLERY_ORIGINAL_CATEGORIES).toContain('herbarii');
    expect(GALLERY_ORIGINAL_CATEGORIES).toContain('tsianotipii');
  });

  it('counts works in the plural form of the language', () => {
    TestBed.configureTestingModule({ providers: [{ provide: TENANT, useValue: tenant('a', 'bg') }] });
    const bgTexts = TestBed.inject(I18n);
    expect([0, 1, 2, 37].map(n => bgTexts.plural('gallery.count', n))).toEqual(['0 творби', '1 творба', '2 творби', '37 творби']);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: TENANT, useValue: tenant('a', 'en') }] });
    expect(TestBed.inject(I18n).plural('gallery.count', 1)).toBe('1 work');
    expect([1, 2].map(n => TestBed.inject(I18n).plural('catalog.count', n))).toEqual(['1 product', '2 products']);
    expect([1, 2].map(n => TestBed.inject(I18n).plural('nav.cartCount', n))).toEqual(['Cart, 1 item', 'Cart, 2 items']);
  });
});

describe('messages', () => {
  const values = { name: ' Maria ', email: ' maria@example.com ', message: ' A herbarium for my mother ', website: '' };
  const q = (key: string, type: CommissionQuestion['type'], options: string[] = []): CommissionQuestion => ({
    key,
    label: key,
    type,
    required: false,
    help: null,
    options,
  });
  const questions = [q('occasion', 'select', ['Birthday', 'Wedding']), q('plants', 'text'), q('budget', 'number'), q('deadline', 'date')];
  const answers = { occasion: 'Birthday', plants: '  ', budget: ' 60,5 ', deadline: '' };

  it('a contact message has no details, whatever the form holds', () => {
    const body = buildMessage('contact', values, null, 'bg', questions, answers);
    expect('details' in body).toBe(false);
    expect(body).toEqual({
      type: 'contact',
      name: 'Maria',
      email: 'maria@example.com',
      phone: null,
      message: 'A herbarium for my mother',
      productId: null,
      language: 'bg',
      consent: true,
      website: '',
    });
  });

  it('a commission sends only the answers that are filled (a number with a decimal point), or null', () => {
    expect(buildMessage('commission', values, 200, 'en', questions, answers).details).toEqual({ occasion: 'Birthday', budget: '60.5' });
    expect(buildMessage('commission', values, null, 'en', questions, { occasion: '', budget: ' ' }).details).toBeNull();
    expect(buildMessage('commission', values, null, 'en').details).toBeNull(); // no questions
    // Only the questions asked: anything else in the form's values isn't sent.
    expect(buildMessage('commission', values, null, 'en', [q('budget', 'number')], { budget: '5', other: 'x' }).details).toEqual({
      budget: '5',
    });
  });

  it('a number is digits with one decimal point or comma', () => {
    expect(parseNumber('120')).toBe('120');
    expect(parseNumber(' 12,5 ')).toBe('12.5');
    expect(parseNumber('-3')).toBe('-3');
    expect(parseNumber('1 000')).toBeNull();
    expect(parseNumber('a lot')).toBeNull();
    expect(parseNumber('1.2.3')).toBeNull();
  });

  it('a deadline is a real day, today or later', () => {
    expect(todayIso(new Date(2026, 10, 30))).toBe('2026-11-30');
    expect(isValidDeadline('2026-11-30', '2026-11-30')).toBe(true);
    expect(isValidDeadline('2026-11-29', '2026-11-30')).toBe(false);
    expect(isValidDeadline('2027-02-30', '2026-11-30')).toBe(false);
    expect(isValidDeadline('14.02.2027', '2026-11-30')).toBe(false);
  });

  it('the date is typed as dd.mm.yyyy and sent as ISO', () => {
    expect(parseDeadline('14.02.2027')).toBe('2027-02-14');
    expect(parseDeadline(' 4/2/2027 ')).toBe('2027-02-04');
    expect(parseDeadline('2027-02-14')).toBe('2027-02-14');
    expect(parseDeadline('14.02.27')).toBeNull();
    expect(parseDeadline('02/14')).toBeNull();
    expect(maskDate('1')).toBe('1');
    expect(maskDate('14')).toBe('14.');
    expect(maskDate('14022027')).toBe('14.02.2027');
    expect(maskDate('1.2.2027')).toBe('01.02.2027');
    expect(maskDate('14.02.20271')).toBe('14.02.2027');
    expect(buildMessage('commission', values, null, 'bg', questions, { ...answers, deadline: '14.02.2027' }).details).toEqual({
      occasion: 'Birthday',
      budget: '60.5',
      deadline: '2027-02-14',
    });
  });

  it("a 422's errors name the form's fields and questions", () => {
    const errors = {
      Email: ['bad'],
      'details.size': ['bad'],
      'Details.framesize': ['bad'],
      'details.new': ['x'],
      ProductId: ['x'],
      other: ['x'],
    };
    expect(fieldErrors({ errors }, ['size', 'frameSize', 'budget'])).toEqual(['email', 'details.size', 'details.frameSize', 'productId']);
    expect(fieldErrors({ errors })).toEqual(['email', 'productId']);
    expect(fieldErrors(null)).toEqual([]);
  });
});
