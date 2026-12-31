/**
 * A tiny in-memory cache of server-rendered catalog pages, per store and URL, for HTML_CACHE_SECONDS (30 s by default).
 * Only GET requests for catalog pages (home, categories, products, the store's pages, the journal) that answered 200.
 * Never the cart, checkout or search. Availability on a cached page may be up to that old; quotes and checkouts are always
 * fresh, so a buyer can never pay a stale price.
 *
 * Made-up query strings can't push real pages out: an address is cached only when each of its query parameters is one
 * its page reads, given once, with a value that page can show (`cacheQuery`; anything else is rendered without the
 * cache), keyed by its parameters in a fixed order. Tracking tags (utm_…, a social network's click id) are ignored: every
 * visitor from a newsletter or a post gets the same cached page. Filtered views, a picked variant
 * (?v=) and a form's product (?product=) are rendered without the cache: any value renders, so they could fill it. Each
 * store keeps at most `maxPerTenant` pages, and when the whole cache is full the store with the most pages gives one up,
 * so one store's addresses never push out another store's pages.
 *
 * A page past its seconds stays a few minutes more as an older copy (`old`), shown only when a new one can't be made or
 * takes long (catalog-pages.ts).
 */
export interface CachedPage {
  status: number;
  headers: [string, string][];
  body: string;
}

const CATALOG = /^\/(?:$|c\/[^/]+\/?$|p\/[^/]+\/?$|pages\/[^/]+\/?$|journal\/?$|journal\/[^/]+\/?$)/;

export function isCacheable(method: string, path: string): boolean {
  return (method === 'GET' || method === 'HEAD') && CATALOG.test(path);
}

/** The last page number of a list (a collection, the journal) that is cached; later pages are rendered without it. */
const MAX_CACHED_PAGE = 50;
const SORTS = new Set(['newest', 'name', 'price_asc', 'price_desc']);
type Check = (value: string) => boolean;
const pageNumber: Check = v => /^[1-9]\d?$/.test(v) && Number(v) <= MAX_CACHED_PAGE;

/**
 * The query parameters a cached page reads, with the values it can show: a collection's page, page size, sort and
 * "available only" (category.page.ts, product-list.component.ts), the journal's page. Keep in step with those pages.
 */
const COLLECTION_PARAMS: Record<string, Check> = {
  page: pageNumber,
  pageSize: v => v === '24' || v === '48',
  sort: v => SORTS.has(v),
  available: v => v === '1',
};
const JOURNAL_PARAMS: Record<string, Check> = { page: pageNumber };

/** Added to links by newsletters, ads and social networks; no page reads them. */
const TRACKING =
  /^(?:utm_\w+|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|ttclid|twclid|yclid|li_fat_id|igsh|igshid|mc_cid|mc_eid|srsltid|gad_\w+|epik|mibextid|rdt_cid|sccid|_ga|_gl)$/i;

function paramsFor(path: string): Record<string, Check> {
  if (/^\/c\/[^/]+\/?$/.test(path)) return COLLECTION_PARAMS;
  if (/^\/journal\/?$/.test(path)) return JOURNAL_PARAMS;
  return {};
}

/** An address's path and query. Not with new URL, which throws for some a request can have (//). */
function parts(url: string): { path: string; query: URLSearchParams } {
  const at = url.indexOf('?');
  return at < 0 ? { path: url, query: new URLSearchParams() } : { path: url.slice(0, at), query: new URLSearchParams(url.slice(at + 1)) };
}

/**
 * The address's query as the cache keys it: '' or '?a=1&b=2', its parameters sorted. Null when the page isn't cached
 * for it: a parameter its page doesn't read, one given twice, or a value the page can't show. Tracking tags are left out,
 * so render the page at its path and this query, never at the visitor's own address: the pages put the address's
 * parameters into their links (queryParamsHandling="merge"), and everyone gets the cached page.
 */
export function cacheQuery(url: string): string | null {
  const { path, query } = parts(url);
  const allowed = paramsFor(path);
  const seen = new Map<string, string>();
  for (const [key, value] of query) {
    if (TRACKING.test(key)) continue;
    const check = Object.hasOwn(allowed, key) ? allowed[key] : null;
    if (!check || seen.has(key) || !check(value)) return null;
    seen.set(key, value);
  }
  const keys = [...seen.keys()].sort();
  return keys.length ? `?${keys.map(k => `${k}=${seen.get(k)}`).join('&')}` : '';
}

/** The address is one its cached page reads (no query at all is fine). */
export function cacheableQuery(url: string): boolean {
  return cacheQuery(url) !== null;
}

/** A theme preview link: the URL has ?preview= (loom21 docs/THEMES_PLAN.md, T4). Never cached, whether the token is good or not. */
export function isPreview(url: string): boolean {
  return parts(url).query.has('preview');
}

/** How long a page stays as an older copy once its seconds are over. */
const OLD_COPY_MS = 5 * 60_000;

interface Entry {
  tenantId: string;
  page: CachedPage;
  until: number;
}

export class HtmlCache {
  /** In use order: the least recently used first. */
  private readonly pages = new Map<string, Entry>();
  private readonly perTenant = new Map<string, number>();

  constructor(
    private readonly seconds: number,
    private readonly maxEntries = 500,
    private readonly now: () => number = Date.now,
    private readonly maxPerTenant = 100,
  ) {}

  get enabled(): boolean {
    return this.seconds > 0;
  }

  private key(tenantId: string, url: string): string {
    return `${tenantId}|${url}`;
  }

  get(tenantId: string, url: string): CachedPage | null {
    const key = this.key(tenantId, url);
    const hit = this.pages.get(key);
    if (!hit) return null;
    if (hit.until <= this.now()) {
      if (hit.until + OLD_COPY_MS <= this.now()) this.drop(key);
      return null;
    }
    // Most recently used goes last, so the oldest is dropped first.
    this.pages.delete(key);
    this.pages.set(key, hit);
    return hit.page;
  }

  /** The page past its seconds, while it is kept as an older copy. */
  old(tenantId: string, url: string): CachedPage | null {
    const hit = this.pages.get(this.key(tenantId, url));
    return hit && hit.until + OLD_COPY_MS > this.now() ? hit.page : null;
  }

  /** The page is gone: no copy of it is shown again. */
  forget(tenantId: string, url: string): void {
    this.drop(this.key(tenantId, url));
  }

  /** The store is turned off: none of its pages are shown again. */
  forgetStore(tenantId: string): void {
    for (const [key, entry] of [...this.pages]) if (entry.tenantId === tenantId) this.drop(key);
  }

  set(tenantId: string, url: string, page: CachedPage): void {
    if (!this.enabled || page.status !== 200) return;
    const key = this.key(tenantId, url);
    this.drop(key);
    this.pages.set(key, { tenantId, page, until: this.now() + this.seconds * 1000 });
    this.perTenant.set(tenantId, (this.perTenant.get(tenantId) ?? 0) + 1);
    // Over the store's share: its own least recently used page goes, never another store's.
    if (this.perTenant.get(tenantId)! > this.maxPerTenant) {
      for (const [k, entry] of this.pages)
        if (entry.tenantId === tenantId) {
          this.drop(k);
          break;
        }
    }
    // The whole cache is full: the store with the most pages gives up its least recently used one.
    while (this.pages.size > this.maxEntries) this.drop(this.oldestOfLargest());
  }

  /** The least recently used page of the store holding the most pages (of those, the one used least recently). */
  private oldestOfLargest(): string {
    const most = Math.max(...this.perTenant.values());
    for (const [key, entry] of this.pages) if (this.perTenant.get(entry.tenantId) === most) return key;
    return this.pages.keys().next().value!;
  }

  get size(): number {
    return this.pages.size;
  }

  private drop(key: string): void {
    const entry = this.pages.get(key);
    if (!entry) return;
    this.pages.delete(key);
    const left = (this.perTenant.get(entry.tenantId) ?? 1) - 1;
    if (left > 0) this.perTenant.set(entry.tenantId, left);
    else this.perTenant.delete(entry.tenantId);
  }
}
