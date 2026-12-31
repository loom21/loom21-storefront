import type { Sitemap, Store } from '../app/core/api/types';
import type { ResolvedTenant } from './tenant-resolver';

/** robots.txt: everything may be crawled except the cart, checkout and search (which also say noindex). */
export function robotsTxt(baseUrl: string): string {
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /cart',
    'Disallow: /checkout',
    'Disallow: /search',
    '',
    `Sitemap: ${baseUrl}/sitemap.xml`,
    '',
  ].join('\n');
}

export const xmlEscape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

interface Entry {
  path: string;
  lastmod?: string;
}

export function sitemapXml(baseUrl: string, entries: Entry[]): string {
  const urls = entries
    .map(
      e =>
        `  <url><loc>${xmlEscape(baseUrl + e.path)}</loc>${e.lastmod ? `<lastmod>${xmlEscape(e.lastmod.slice(0, 10))}</lastmod>` : ''}</url>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export type Fetch = typeof fetch;
export const CACHE_MS = 10 * 60_000;

/** A GET on the store's API as the store server: its publishable key, and its server secret when it has one. */
export function apiGetter(resolved: ResolvedTenant, fetchFn: Fetch): <T>(path: string) => Promise<T> {
  const { tenant } = resolved;
  const headers: Record<string, string> = { 'Loom21-Publishable-Key': tenant.publishableKey, Accept: 'application/json' };
  if (resolved.serverSecret) headers['Loom21-Server-Secret'] = resolved.serverSecret;
  return async <T>(path: string): Promise<T> => {
    const response = await fetchFn(`${tenant.apiBase}${path}`, { headers, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`GET ${path} answered ${response.status}`);
    return (await response.json()) as T;
  };
}

/** The newest of some ISO dates, or undefined. */
const newest = (dates: string[]) => dates.reduce<string | undefined>((a, b) => (!a || b > a ? b : a), undefined);

/**
 * sitemap.xml per store, from GET /store, /sitemap and /pages, cached for 10 minutes. Journal posts only in the store's
 * language: this site has no address for the others yet (B4). When none is in it but GET /store's `journal` is on (a store
 * switched to another language), all of them, as the API then shows them on /journal. Without `journal`, none.
 */
export class SitemapBuilder {
  private readonly cache = new Map<string, { xml: string; until: number }>();

  constructor(
    private readonly fetchFn: Fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  async build(resolved: ResolvedTenant): Promise<string> {
    const { tenant } = resolved;
    // Per store and address: one storefront on two hosts (its subdomain and a custom domain) lists each host's own URLs.
    const key = `${tenant.id}|${tenant.baseUrl}`;
    const hit = this.cache.get(key);
    if (hit && hit.until > this.now()) return hit.xml;

    const get = apiGetter(resolved, this.fetchFn);
    const [store, sitemap, pages] = await Promise.all([
      get<Pick<Store, 'language' | 'isDemo' | 'journal'>>('/store'),
      get<Sitemap>('/sitemap'),
      get<{ type: string; updatedAt: string }[]>('/pages'),
    ]);
    const all = store.journal ? (sitemap.posts ?? []) : [];
    const own = all.filter(p => p.language === store.language);
    const posts = own.length ? own : all;
    // A demo store (GET /store's isDemo, loom21 D2) lists nothing: it isn't meant to be found.
    const entries: Entry[] = store.isDemo
      ? []
      : [
          { path: '/' },
          ...sitemap.categories.map(c => ({ path: `/c/${encodeURIComponent(c.slug)}`, lastmod: c.updatedAt })),
          ...sitemap.products.map(p => ({ path: `/p/${encodeURIComponent(p.slug)}`, lastmod: p.updatedAt })),
          ...pages.map(p => ({ path: `/pages/${encodeURIComponent(p.type)}`, lastmod: p.updatedAt })),
          ...(posts.length ? [{ path: '/journal', lastmod: newest(posts.map(p => p.updatedAt)) }] : []),
          ...posts.map(p => ({ path: `/journal/${encodeURIComponent(p.slug)}`, lastmod: p.updatedAt })),
        ];
    const xml = sitemapXml(tenant.baseUrl, entries);
    this.cache.set(key, { xml, until: this.now() + CACHE_MS });
    return xml;
  }
}

/** The page for a request with no store behind it: a disabled storefront, a revoked key, an unknown host. */
/** Too many pages are being made at once (page-renders.ts). */
export function storeBusyHtml(language: 'en' | 'bg' = 'en'): string {
  return plainPage(
    language,
    language === 'bg'
      ? { title: 'Магазинът е натоварен', body: 'В момента има много посетители. Моля, презаредете страницата след няколко секунди.' }
      : { title: 'This store is busy', body: 'There are many visitors right now. Please reload the page in a few seconds.' },
  );
}

/** An address of another system (scanners.ts): a plain page, with a way on for someone who followed an old link. */
export function notAStorePageHtml(language: 'en' | 'bg' = 'en'): string {
  return plainPage(
    language,
    language === 'bg'
      ? { title: 'Страницата не е намерена', body: 'Тази страница не съществува.', link: 'Към магазина' }
      : { title: 'Page not found', body: "This page doesn't exist.", link: 'Go to the store' },
  );
}

export function storeUnavailableHtml(language: 'en' | 'bg' = 'en'): string {
  const text =
    language === 'bg'
      ? { title: 'Магазинът не е достъпен', body: 'Този магазин в момента не е достъпен. Моля, опитайте по-късно.' }
      : { title: "This store isn't available", body: "This store isn't available right now. Please try again later." };
  return plainPage(language, text);
}

function plainPage(language: 'en' | 'bg', text: { title: string; body: string; link?: string }): string {
  const link = text.link ? `<p><a href="/">${text.link}</a></p>` : '';
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${text.title}</title><style>body{font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px;color:#1d1d1f;background:#fafafa}@media(prefers-color-scheme:dark){body{color:#eee;background:#141414}}main{max-width:28rem;text-align:center}a{color:inherit}</style></head><body><main><h1>${text.title}</h1><p>${text.body}</p>${link}</main></body></html>`;
}
