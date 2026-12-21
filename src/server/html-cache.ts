/**
 * A tiny in-memory cache of server-rendered catalog pages, per store and URL, for HTML_CACHE_SECONDS (30 s by default).
 * Only GET requests for catalog pages (home, categories, products, the store's pages, the journal) that answered 200.
 * Never the cart, checkout or search. Availability on a cached page may be up to that old; quotes and checkouts are always
 * fresh, so a buyer can never pay a stale price.
 *
 * Made-up query strings can't push real pages out: an address is cached only when every query parameter is one a cached
 * page reads (`cacheableQuery`; anything else, a click id from a social network too, is rendered without the cache), and
 * each store keeps at most `maxPerTenant` pages, so one store's addresses never push out another store's pages.
 */
export interface CachedPage {
  status: number;
  headers: [string, string][];
  body: string;
}

const CATALOG = /^\/(?:$|c\/[^/]+\/?$|p\/[^/]+\/?$|pages\/[^/]+\/?$|journal\/?$|journal\/[^/]+\/?$)/;

export function isCacheable(method: string, path: string): boolean {
  return method === 'GET' && CATALOG.test(path);
}

/**
 * The query parameters the cached pages read: a collection's page, page size, sort and filters (readFilters, f.<field>
 * included), a product's picked variant (v) and a message form's product (product). Keep in step with those pages.
 */
const PAGE_PARAMS = new Set(['page', 'pageSize', 'sort', 'available', 'priceMin', 'priceMax', 'brand', 'v', 'product']);
const FIELD_PARAM = /^f\.[\w-]{1,64}$/;

/** Every query parameter of the address is one a cached page reads (no query at all is fine). */
export function cacheableQuery(url: string): boolean {
  for (const key of new URL(url, 'http://localhost').searchParams.keys()) if (!PAGE_PARAMS.has(key) && !FIELD_PARAM.test(key)) return false;
  return true;
}

/** A theme preview link: the URL has ?preview= (loom21 docs/THEMES_PLAN.md, T4). Never cached, whether the token is good or not. */
export function isPreview(url: string): boolean {
  return new URL(url, 'http://localhost').searchParams.has('preview');
}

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
      this.drop(key);
      return null;
    }
    // Most recently used goes last, so the oldest is dropped first.
    this.pages.delete(key);
    this.pages.set(key, hit);
    return hit.page;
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
    while (this.pages.size > this.maxEntries) this.drop(this.pages.keys().next().value!);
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
