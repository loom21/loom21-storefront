import type { Sitemap, Store } from '../app/core/api/types';
import bg from '../app/core/i18n/bg.json';
import en from '../app/core/i18n/en.json';
import { KeepRules, KeptAnswers } from './kept-answers';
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

/** The sitemap and the journal's feed: kept 10 minutes, and in an outage the last one for up to a day. */
export const XML_RULES: KeepRules = { freshMs: CACHE_MS, staleMs: 24 * 3_600_000, retryMs: 60_000, max: 500 };

/** An API answer other than 2xx, with its status. */
export class ApiGetError extends Error {
  constructor(
    path: string,
    readonly status: number,
  ) {
    super(`GET ${path} answered ${status}`);
  }
}

/** loom21 refused the store (its key, or it is gone; app.config.ts reads it the same): nothing kept of it is shown any more. */
export const storeRefused = (e: unknown) => e instanceof ApiGetError && e.status >= 400 && e.status < 500 && e.status !== 429;

/** A GET on the store's API as the store server: its publishable key, and its server secret when it has one. */
export function apiGetter(resolved: ResolvedTenant, fetchFn: Fetch): <T>(path: string) => Promise<T> {
  const { tenant } = resolved;
  const headers: Record<string, string> = { 'Loom21-Publishable-Key': tenant.publishableKey, Accept: 'application/json' };
  if (resolved.serverSecret) headers['Loom21-Server-Secret'] = resolved.serverSecret;
  return async <T>(path: string): Promise<T> => {
    const response = await fetchFn(`${tenant.apiBase}${path}`, { headers, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new ApiGetError(path, response.status);
    return (await response.json()) as T;
  };
}

/** The newest of some ISO dates, or undefined. */
const newest = (dates: string[]) => dates.reduce<string | undefined>((a, b) => (!a || b > a ? b : a), undefined);

/**
 * sitemap.xml per store, from GET /store, /sitemap and /pages, cached for 10 minutes (XML_RULES). Journal posts only in the store's
 * language: this site has no address for the others yet (B4). When none is in it but GET /store's `journal` is on (a store
 * switched to another language), all of them, as the API then shows them on /journal. Without `journal`, none.
 */
export class SitemapBuilder {
  private readonly kept: KeptAnswers<string>;

  constructor(
    private readonly fetchFn: Fetch = fetch,
    now: () => number = Date.now,
  ) {
    this.kept = new KeptAnswers<string>(XML_RULES, now, storeRefused);
  }

  /** Per store and address: one storefront on two hosts (its subdomain and a custom domain) lists each host's own URLs. */
  build(resolved: ResolvedTenant): Promise<string> {
    return this.kept.get(`${resolved.tenant.id}|${resolved.tenant.baseUrl}`, () => this.make(resolved));
  }

  private async make(resolved: ResolvedTenant): Promise<string> {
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
    return sitemapXml(resolved.tenant.baseUrl, entries);
  }
}

type Language = 'en' | 'bg';
const texts = (language: Language) => (language === 'bg' ? bg : en);

/** Too many pages are being made at once (page-renders.ts). */
export function storeBusyHtml(language: Language = 'en'): string {
  const t = texts(language);
  return plainPage(language, { title: t['server.busyTitle'], body: t['server.busyText'] });
}

/** An address of another system (scanners.ts): a plain page, with a way on for someone who followed an old link. */
export function notAStorePageHtml(language: Language = 'en'): string {
  const t = texts(language);
  return plainPage(language, { title: t['notFound.title'], body: t['server.notFoundText'], link: t['server.toStore'] });
}

/** The page for a request with no store behind it: a disabled storefront, a revoked key, an unknown host. */
export function storeUnavailableHtml(language: Language = 'en'): string {
  const t = texts(language);
  return plainPage(language, { title: t['server.unavailableTitle'], body: t['server.unavailableText'] });
}

function plainPage(language: Language, text: { title: string; body: string; link?: string }): string {
  const link = text.link ? `<p><a href="/">${text.link}</a></p>` : '';
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${text.title}</title><style>body{font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px;color:#1d1d1f;background:#fafafa}@media(prefers-color-scheme:dark){body{color:#eee;background:#141414}}main{max-width:28rem;text-align:center}a{color:inherit}</style></head><body><main><h1>${text.title}</h1><p>${text.body}</p>${link}</main></body></html>`;
}
