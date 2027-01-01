import type { Store } from '../app/core/api/types';
import { scriptJson } from '../app/core/json';
import { DEMO_TAG_ID, type DemoInfo } from '../app/core/tenant/tenant';
import { type Fetch, apiGetter, robotsTxt } from './sitemap';
import type { ResolvedTenant } from './tenant-resolver';

/** How long the server trusts what GET /store said about a store being a demo (D2). */
export const DEMO_CACHE_MS = 60_000;

/**
 * Which stores are demo stores (GET /store's isDemo, loom21 D1), for what the server answers itself: robots.txt, and
 * the demo tag and X-Robots-Tag on every page, client-rendered ones included. Cached a minute per store. When
 * a lookup fails, the store's last answer holds, and the next request asks again; with none yet it is null: not known,
 * which must not be taken for "not a demo" in anything that is kept (robots.txt, a cached page).
 */
export class DemoStores {
  private readonly cache = new Map<string, { demo: boolean; until: number }>();

  constructor(
    private readonly fetchFn: Fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  async isDemo(resolved: ResolvedTenant): Promise<boolean | null> {
    const id = resolved.tenant.id;
    const hit = this.cache.get(id);
    if (hit && hit.until > this.now()) return hit.demo;
    try {
      const store = await apiGetter(resolved, this.fetchFn)<Pick<Store, 'isDemo'>>('/store');
      const demo = store.isDemo === true;
      this.cache.set(id, { demo, until: this.now() + DEMO_CACHE_MS });
      return demo;
    } catch {
      return hit?.demo ?? null;
    }
  }
}

/** A demo store's robots.txt: nothing to crawl, and no sitemap. */
export function demoRobotsTxt(): string {
  return ['User-agent: *', 'Disallow: /', ''].join('\n');
}

/**
 * A store's robots.txt and how long it may be kept. Not known to be a demo or not (null): the normal file, kept by
 * nobody. A demo store's pages say noindex by themselves, while a shop turned away here could stay uncrawled for long.
 */
export function robotsAnswer(demo: boolean | null, baseUrl: string): { text: string; cacheControl: string } {
  return { text: demo ? demoRobotsTxt() : robotsTxt(baseUrl), cacheControl: demo === null ? 'no-store' : 'public, max-age=3600' };
}

/**
 * Writes a demo store's sign-up link into a page (DEMO_SIGNUP_URL), for the banner and the dialog of a page rendered
 * in the browser (cart, checkout). Only demo stores' pages get it.
 */
export function withDemo(html: string, info: DemoInfo): string {
  const tag = `<script id="${DEMO_TAG_ID}" type="application/json">${scriptJson(info)}</script>`;
  return html.includes('</head>') ? html.replace('</head>', () => `${tag}</head>`) : tag + html;
}
