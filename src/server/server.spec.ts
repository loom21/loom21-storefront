import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEMO_CACHE_MS, DemoStores, demoRobotsTxt, robotsAnswer, withDemo } from './demo';
import { EnvError, readEnv } from './env';
import { HtmlCache, cacheQuery, cacheableQuery, isCacheable, isPreview } from './html-cache';
import { createReadiness } from './readiness';
import { RssBuilder, rssXml } from './rss';
import { SitemapBuilder, robotsTxt, sitemapXml } from './sitemap';
import { withTenant } from './tenant-tag';
import { readThemeStyles, withThemeStyles } from './theme-styles';
import { HostedTenantResolver, SingleTenantResolver, tenantId } from './tenant-resolver';
import type { PostSummary } from '../app/core/api/types';
import type { Tenant } from '../app/core/tenant/tenant';

const single = {
  LOOM21_PUBLISHABLE_KEY: 'l21_pk_live_abc',
  PUBLIC_BASE_URL: 'https://shop.example.com/',
  LOOM21_API_BASE: 'https://app.loom21.com/storefront/v1/',
};

describe('readEnv', () => {
  it('reads single mode, trimming slashes', () => {
    const env = readEnv({ ...single, LOOM21_SERVER_SECRET: 'l21_ss_x', TRUST_PROXY: 'true', HTML_CACHE_SECONDS: '0' });
    expect(env.mode).toBe('single');
    expect(env.apiBase).toBe('https://app.loom21.com/storefront/v1');
    expect(env.publicBaseUrl).toBe('https://shop.example.com');
    expect(env.serverSecret).toBe('l21_ss_x');
    expect(env.trustProxy).toBe(true);
    expect(env.htmlCacheSeconds).toBe(0);
  });

  it('trusts proxies by hop count, or all of them, or none', () => {
    expect(readEnv({ ...single, TRUST_PROXY: '2' }).trustProxy).toBe(2);
    expect(readEnv({ ...single, TRUST_PROXY: 'true' }).trustProxy).toBe(true);
    expect(readEnv({ ...single, TRUST_PROXY: '0' }).trustProxy).toBe(false);
    expect(readEnv({ ...single }).trustProxy).toBe(false);
    for (const value of ['', '  ', 'false', ' FALSE ']) expect(readEnv({ ...single, TRUST_PROXY: value }).trustProxy).toBe(false);
    expect(readEnv({ ...single, TRUST_PROXY: ' True ' }).trustProxy).toBe(true);
  });

  it('refuses a TRUST_PROXY or PORT it cannot read, never taking it for off or for 4000', () => {
    for (const value of ['yes', 'ture', 'on', '-1', '1.5', '10.0.0.0/8'])
      expect(() => readEnv({ ...single, TRUST_PROXY: value })).toThrow(/TRUST_PROXY must be .*got/);
    for (const value of ['80a', '0', '-1', '70000', '40.5'])
      expect(() => readEnv({ ...single, PORT: value })).toThrow(/PORT must be .*got/);
    for (const value of [undefined, '', '  ']) expect(readEnv({ ...single, PORT: value }).port).toBe(4000);
    expect(readEnv({ ...single, PORT: ' 8080 ' }).port).toBe(8080);
  });

  it('caches pages for 30 seconds unless told otherwise, and refuses a number it cannot read', () => {
    for (const value of [undefined, '', '  ']) expect(readEnv({ ...single, HTML_CACHE_SECONDS: value }).htmlCacheSeconds).toBe(30);
    expect(readEnv({ ...single, HTML_CACHE_SECONDS: ' 5 ' }).htmlCacheSeconds).toBe(5);
    for (const value of ['30s', 'off', '-1']) expect(() => readEnv({ ...single, HTML_CACHE_SECONDS: value })).toThrow(/HTML_CACHE_SECONDS/);
  });

  it('refuses a single mode without a key or base URL, and a secret that is not one', () => {
    expect(() => readEnv({ PUBLIC_BASE_URL: 'https://x.example' })).toThrow(EnvError);
    expect(() => readEnv({ LOOM21_PUBLISHABLE_KEY: 'l21_pk_live_abc' })).toThrow(/PUBLIC_BASE_URL/);
    expect(() => readEnv({ ...single, LOOM21_SERVER_SECRET: 'l21_pk_live_oops' })).toThrow(/l21_ss_/);
    expect(() => readEnv({ ...single, STOREFRONT_MODE: 'multi' })).toThrow(/single or hosted/);
  });
});

describe('the tenant written into pages', () => {
  const tenant = {
    id: 'abc',
    publishableKey: 'l21_pk_live_abc',
    apiBase: 'https://api',
    language: 'bg' as const,
    baseUrl: 'https://shop',
    serverSecret: 'l21_ss_NEVER', // an extra field must never reach the page
  } as Tenant;

  it('has the public fields only, never a secret, and sets the page language', () => {
    const html = withTenant('<!doctype html><html lang="en"><head><title>x</title></head><body></body></html>', tenant);
    expect(html).toContain('<html lang="bg">');
    expect(html).toContain('<script id="l21-tenant" type="application/json">{"id":"abc"');
    expect(html).not.toContain('l21_ss_');
  });

  it("takes a value's $ patterns as text", () => {
    const html = withTenant('<html lang="en"><head></head><body>rest</body></html>', { ...tenant, baseUrl: "https://x/$'$`" });
    expect(html).toContain('"baseUrl":"https://x/$\'$`"}</script></head>');
    expect(html.match(/rest/g)?.length).toBe(1);
    const demo = withDemo('<head></head><body>rest</body>', { signupUrl: "https://loom21.com/?r=$'" });
    expect(demo).toContain(`"signupUrl":"https://loom21.com/?r=$'"}</script></head>`);
  });

  it('cannot be broken out of with </script>', () => {
    const html = withTenant('<html lang="en"><head></head></html>', { ...tenant, baseUrl: 'https://x/</script><script>alert(1)</script>' });
    expect(html).not.toContain('</script><script>alert');
  });
});

describe('SingleTenantResolver', () => {
  const env = readEnv({ ...single, LOOM21_SERVER_SECRET: 'l21_ss_s' });

  it('loads the store once, with the key and the secret, and keeps the secret out of the tenant', async () => {
    const calls: RequestInit[] = [];
    const fetchFn = (async (_url: string, init: RequestInit) => {
      calls.push(init);
      return new Response(JSON.stringify({ language: 'bg' }), { status: 200 });
    }) as unknown as typeof fetch;
    const resolver = new SingleTenantResolver(env, fetchFn);

    const first = await resolver.resolve();
    await resolver.resolve();

    expect(calls.length).toBe(1);
    expect((calls[0].headers as Record<string, string>)['Loom21-Server-Secret']).toBe('l21_ss_s');
    expect(first?.tenant).toEqual({
      id: tenantId('l21_pk_live_abc'),
      publishableKey: 'l21_pk_live_abc',
      apiBase: env.apiBase,
      language: 'bg',
      baseUrl: 'https://shop.example.com',
    });
    expect(JSON.stringify(first?.tenant)).not.toContain('l21_ss_');
    expect(first?.serverSecret).toBe('l21_ss_s');
  });

  it('is null when the API refuses the key, and tries again after 15 seconds', async () => {
    let t = 0;
    let status = 401;
    const fetchFn = (async () => new Response('{}', { status })) as unknown as typeof fetch;
    const resolver = new SingleTenantResolver(env, fetchFn, () => t);

    expect(await resolver.resolve()).toBeNull();
    status = 200;
    t = 10_000;
    expect(await resolver.resolve()).toBeNull();
    t = 16_000;
    expect(await resolver.resolve()).not.toBeNull();
  });

  it('keeps the last known store while the API fails or is busy, and asks again after 15 seconds', async () => {
    let t = 0;
    let status = 200;
    const calls: number[] = [];
    const fetchFn = (async () => {
      calls.push(t);
      return new Response(JSON.stringify({ language: 'bg' }), { status });
    }) as unknown as typeof fetch;
    const resolver = new SingleTenantResolver(env, fetchFn, () => t);
    const known = await resolver.resolve();
    expect(known).not.toBeNull();

    for (const failing of [502, 429]) {
      status = failing;
      t += 6 * 60_000;
      expect(await resolver.resolve()).toEqual(known);
      t += 10_000;
      expect(await resolver.resolve()).toEqual(known);
    }
    expect(calls.length).toBe(3);
    // A refusal ends it.
    status = 401;
    t += 16_000;
    expect(await resolver.resolve()).toBeNull();
  });

  it('asks an unreachable API once in 15 seconds, so an outage slows few requests', async () => {
    let t = 0;
    let down = false;
    let calls = 0;
    const fetchFn = (async () => {
      calls++;
      if (down) throw new TypeError('fetch failed');
      return new Response(JSON.stringify({ language: 'bg' }), { status: 200 });
    }) as unknown as typeof fetch;
    const resolver = new SingleTenantResolver(env, fetchFn, () => t);
    const known = await resolver.resolve();
    down = true;
    t = 6 * 60_000;
    for (let i = 0; i < 3; i++) expect(await resolver.resolve()).toEqual(known);
    expect(calls).toBe(2);
    t += 16_000;
    expect(await resolver.resolve()).toEqual(known);
    expect(calls).toBe(3);
    down = false;
    t += 16_000;
    expect(await resolver.resolve()).toEqual(known);
    expect(calls).toBe(4);
  });

  it('two stores get two different cart ids', () => {
    expect(tenantId('l21_pk_live_a')).not.toBe(tenantId('l21_pk_live_b'));
  });
});

describe('HtmlCache', () => {
  it('caches catalog GET pages only', () => {
    for (const path of ['/', '/c/honey', '/p/raw-honey', '/pages/terms', '/journal', '/journal/', '/journal/toned-cyanotypes'])
      expect(isCacheable('GET', path)).toBe(true);
    for (const path of ['/cart', '/checkout', '/checkout/pay', '/search', '/p/a/b', '/journal/a/b', '/journalx'])
      expect(isCacheable('GET', path)).toBe(false);
    expect(isCacheable('HEAD', '/')).toBe(true);
    expect(isCacheable('POST', '/')).toBe(false);
  });

  it('keeps a page for its seconds, per store, and drops the oldest first', () => {
    let now = 0;
    const cache = new HtmlCache(30, 2, () => now);
    const page = { status: 200, headers: [], body: 'x' };
    cache.set('a', '/', page);
    expect(cache.get('b', '/')).toBeNull();
    expect(cache.get('a', '/')?.body).toBe('x');
    now = 31_000;
    expect(cache.get('a', '/')).toBeNull();
    cache.set('a', '/1', page);
    cache.set('a', '/2', page);
    cache.set('a', '/3', page);
    expect(cache.size).toBe(2);
    expect(cache.get('a', '/1')).toBeNull();
    cache.set('a', '/404', { ...page, status: 404 });
    expect(cache.get('a', '/404')).toBeNull();
  });

  it('caches only addresses whose query a cached page reads, with values it can show', () => {
    for (const url of ['/', '/p/tee', '/c/honey?page=2&sort=price_asc&pageSize=48', '/c/honey?available=1', '/journal?page=3'])
      expect(cacheableQuery(url)).toBe(true);
    for (const url of [
      '/p/tee?a=1',
      '/?a=1&fbclid=x',
      '/?preview=t',
      // Any value renders: a filtered view, a picked variant, a form's product.
      '/c/honey?brand=a&f.size=M&priceMin=5',
      '/c/x?f.a=1',
      '/p/tee?v=12',
      '/pages/contact?product=12',
      // Read by another page, a value the page can't show, a page past the cached ones, a parameter twice.
      '/?page=2',
      '/journal?sort=name',
      '/c/x?sort=cheapest',
      '/c/x?pageSize=1000',
      '/c/x?page=0',
      '/c/x?page=51',
      '/c/x?page=2&page=3',
    ])
      expect(cacheableQuery(url)).toBe(false);
  });

  it('leaves tracking tags out, so their visitors share the plain page', () => {
    for (const url of [
      '/?fbclid=x',
      '/?utm_source=ig&utm_campaign=a&utm_campaign=b',
      '/p/tee?gclid=1&gad_source=1&gad_campaignid=2',
      '/?ScCid=1&epik=2',
      '/?UTM_Source=x',
    ])
      expect(cacheQuery(url)).toBe('');
    expect(cacheQuery('/c/honey?utm_source=ig&sort=name&page=2&mc_eid=1')).toBe('?page=2&sort=name');
    expect(cacheQuery('/?utm=x')).toBeNull();
  });

  it('reads any address a request can have without throwing', () => {
    for (const url of ['//', '///', '//[', '/c/100%']) {
      expect(isPreview(url)).toBe(false);
      expect(cacheQuery(url)).toBe('');
    }
    expect(isPreview('//?preview=x')).toBe(true);
  });

  it('keys an address by its query in a fixed order', () => {
    expect(cacheQuery('/c/x?sort=name&page=2')).toBe('?page=2&sort=name');
    expect(cacheQuery('/c/x?page=2&sort=name')).toBe('?page=2&sort=name');
    expect(cacheQuery('/c/x')).toBe('');
    expect(cacheQuery('/c/x?f.a=1')).toBeNull();
  });

  it("a full cache takes a page from the store with the most, never another store's", () => {
    const cache = new HtmlCache(30, 4, () => 0, 100);
    const page = { status: 200, headers: [], body: 'x' };
    cache.set('b', '/', page);
    cache.set('c', '/', page);
    for (let i = 0; i < 10; i++) cache.set('a', `/c/x?page=${i}`, page);
    expect(cache.size).toBe(4);
    expect(cache.get('b', '/')?.body).toBe('x');
    expect(cache.get('c', '/')?.body).toBe('x');
    expect(cache.get('a', '/c/x?page=9')?.body).toBe('x');
    expect(cache.get('a', '/c/x?page=7')).toBeNull();
  });

  it("one store's pages never push out another store's", () => {
    const cache = new HtmlCache(30, 10, () => 0, 3);
    const page = { status: 200, headers: [], body: 'x' };
    cache.set('b', '/', page);
    for (let i = 0; i < 50; i++) cache.set('a', `/c/x?page=${i}`, page);
    expect(cache.get('b', '/')?.body).toBe('x');
    expect(cache.size).toBe(4);
    // Its own most recent ones stay; the same address set again counts once.
    expect(cache.get('a', '/c/x?page=49')?.body).toBe('x');
    cache.set('a', '/c/x?page=49', page);
    expect(cache.size).toBe(4);
    expect(cache.get('a', '/c/x?page=47')?.body).toBe('x');
  });
});

describe('robots.txt and sitemap.xml', () => {
  it('keeps crawlers out of the cart, checkout and search, and points to the sitemap', () => {
    const robots = robotsTxt('https://shop.example.com');
    expect(robots).toContain('Disallow: /cart');
    expect(robots).toContain('Disallow: /checkout');
    expect(robots).toContain('Disallow: /search');
    expect(robots).toContain('Sitemap: https://shop.example.com/sitemap.xml');
  });

  it('escapes addresses and shortens dates', () => {
    const xml = sitemapXml('https://shop', [{ path: '/p/a&b', lastmod: '2026-10-20T10:00:00Z' }]);
    expect(xml).toContain('<loc>https://shop/p/a&amp;b</loc><lastmod>2026-10-20</lastmod>');
  });

  it("lists the journal and its posts in the store's language only", async () => {
    const answers: Record<string, unknown> = {
      '/store': { language: 'en', journal: true },
      '/sitemap': {
        categories: [],
        products: [],
        posts: [
          { slug: 'older', language: 'en', updatedAt: '2026-11-01T09:00:00Z' },
          { slug: 'newer', language: 'en', updatedAt: '2026-11-20T09:00:00Z' },
          { slug: 'na-bulgarski', language: 'bg', updatedAt: '2026-11-21T09:00:00Z' },
        ],
      },
      '/pages': [],
    };
    const fetchFn = (async (url: string) =>
      new Response(JSON.stringify(answers[url.replace('https://api', '')]), { status: 200 })) as unknown as typeof fetch;
    const xml = await new SitemapBuilder(fetchFn).build(resolved);
    expect(xml).toContain('<loc>https://shop/journal</loc><lastmod>2026-11-20</lastmod>');
    expect(xml).toContain('<loc>https://shop/journal/older</loc><lastmod>2026-11-01</lastmod>');
    expect(xml).toContain('<loc>https://shop/journal/newer</loc>');
    expect(xml).not.toContain('na-bulgarski');
  });

  it('lists every post when none is in the store language but the store has a journal, else none', async () => {
    const answering = (journal: boolean) =>
      (async (url: string) =>
        new Response(
          JSON.stringify(
            url.endsWith('/sitemap')
              ? { categories: [], products: [], posts: [{ slug: 'older', language: 'en', updatedAt: '2026-11-01T09:00:00Z' }] }
              : url.endsWith('/store')
                ? { language: 'bg', journal }
                : [],
          ),
          { status: 200 },
        )) as unknown as typeof fetch;
    const xml = await new SitemapBuilder(answering(true)).build(resolved);
    expect(xml).toContain('<loc>https://shop/journal</loc>');
    expect(xml).toContain('<loc>https://shop/journal/older</loc>');
    // The API then shows none on /journal: each would be a 404.
    expect(await new SitemapBuilder(answering(false)).build(resolved)).not.toContain('/journal');
  });

  it("one storefront on two hosts: each host's sitemap lists its own URLs", async () => {
    const fetchFn = (async (url: string) =>
      new Response(
        JSON.stringify(
          url.endsWith('/sitemap')
            ? { categories: [{ slug: 'honey', updatedAt: '2026-11-01T09:00:00Z' }], products: [], posts: [] }
            : url.endsWith('/store')
              ? { language: 'en' }
              : [],
        ),
        { status: 200 },
      )) as unknown as typeof fetch;
    const sitemaps = new SitemapBuilder(fetchFn);
    const other = { ...resolved, tenant: { ...resolved.tenant, baseUrl: 'https://custom.example' } };
    expect(await sitemaps.build(resolved)).toContain('<loc>https://shop/c/honey</loc>');
    const custom = await sitemaps.build(other);
    expect(custom).toContain('<loc>https://custom.example/c/honey</loc>');
    expect(custom).not.toContain('https://shop/');
  });

  it('leaves /journal out when nothing is published', async () => {
    const fetchFn = (async (url: string) =>
      new Response(
        JSON.stringify(url.endsWith('/sitemap') ? { categories: [], products: [], posts: [] } : url.endsWith('/store') ? {} : []),
        {
          status: 200,
        },
      )) as unknown as typeof fetch;
    expect(await new SitemapBuilder(fetchFn).build(resolved)).not.toContain('/journal');
  });
});

describe('demo stores (loom21 D2)', () => {
  const answering = (store: unknown, calls: string[] = []) =>
    (async (url: string) => {
      calls.push(url);
      const path = url.replace('https://api', '');
      const body =
        path === '/store'
          ? store
          : path === '/sitemap'
            ? { categories: [{ slug: 'honey', updatedAt: '2026-11-01T09:00:00Z' }], products: [], posts: [] }
            : [];
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch;

  it('keeps every crawler out of a demo store, with no sitemap', () => {
    expect(demoRobotsTxt()).toBe('User-agent: *\nDisallow: /\n');
    expect(demoRobotsTxt()).not.toContain('Sitemap');
  });

  it('gives a demo store an empty sitemap, and other stores theirs', async () => {
    const demo = await new SitemapBuilder(answering({ language: 'en', isDemo: true })).build(resolved);
    expect(demo).toContain('<urlset');
    expect(demo).not.toContain('<url>');
    const shop = await new SitemapBuilder(answering({ language: 'en', isDemo: false })).build(resolved);
    expect(shop).toContain('<loc>https://shop/c/honey</loc>');
  });

  it('asks GET /store once a minute per store, and a failed lookup keeps the last answer, or is not known', async () => {
    let now = 0;
    const calls: string[] = [];
    const demos = new DemoStores(answering({ isDemo: true }, calls), () => now);
    expect(await demos.isDemo(resolved)).toBe(true);
    expect(await demos.isDemo(resolved)).toBe(true);
    expect(calls).toEqual(['https://api/store']);
    now = DEMO_CACHE_MS + 1;
    await demos.isDemo(resolved);
    expect(calls.length).toBe(2);

    let fail = true;
    const flaky = (async () =>
      fail
        ? new Response('{}', { status: 500 })
        : new Response(JSON.stringify({ isDemo: true }), { status: 200 })) as unknown as typeof fetch;
    let later = 0;
    const retried = new DemoStores(flaky, () => later);
    expect(await retried.isDemo(resolved)).toBeNull();
    fail = false;
    expect(await retried.isDemo(resolved)).toBe(true);
    // An outage long after: still a demo store, for as long as it lasts.
    fail = true;
    later = 100 * DEMO_CACHE_MS;
    expect(await retried.isDemo(resolved)).toBe(true);
    expect(await retried.isDemo(resolved)).toBe(true);
    expect(await new DemoStores(answering({}), () => 0).isDemo(resolved)).toBe(false);
  });

  it('lets robots.txt be kept an hour only when it is known whether the store is a demo', () => {
    expect(robotsAnswer(true, 'https://shop')).toEqual({ text: demoRobotsTxt(), cacheControl: 'public, max-age=3600' });
    expect(robotsAnswer(false, 'https://shop')).toEqual({ text: robotsTxt('https://shop'), cacheControl: 'public, max-age=3600' });
    expect(robotsAnswer(null, 'https://shop')).toEqual({ text: robotsTxt('https://shop'), cacheControl: 'no-store' });
  });

  it("writes the sign-up link into a demo store's page as JSON a script can't break out of", () => {
    const html = withDemo('<html><head><title>x</title></head></html>', { signupUrl: 'https://loom21.example/</script>' });
    expect(html).toContain(
      '<script id="l21-demo" type="application/json">{"signupUrl":"https://loom21.example/\\u003c/script\\u003e"}</script></head>',
    );
  });

  it('reads DEMO_SIGNUP_URL, loom21.com when not set, and refuses one that is not http(s)', () => {
    expect(readEnv(single).demoSignupUrl).toBe('https://loom21.com/');
    expect(readEnv({ ...single, DEMO_SIGNUP_URL: ' https://loom21.example/start?from=demo ' }).demoSignupUrl).toBe(
      'https://loom21.example/start?from=demo',
    );
    expect(() => readEnv({ ...single, DEMO_SIGNUP_URL: 'javascript:alert(1)' })).toThrow(/DEMO_SIGNUP_URL/);
  });
});

const resolved = {
  tenant: { id: 't', publishableKey: 'l21_pk_live_t', apiBase: 'https://api', language: 'en' as const, baseUrl: 'https://shop' },
  serverSecret: 'l21_ss_t',
};

const summary = (slug: string, title: string, at: string, extra: Partial<PostSummary> = {}): PostSummary => ({
  slug,
  language: 'en',
  title,
  excerpt: `${title}, the excerpt`,
  cover: null,
  publishedAt: at,
  updatedAt: at,
  ...extra,
});

describe('the journal RSS feed', () => {
  it('lists the posts with absolute links, RFC 822 dates and escaped text', () => {
    const xml = rssXml('https://shop', { name: 'Rosha & co', language: 'en', seoDescription: null }, [
      summary('toned', 'Toned <cyanotypes>', '2026-11-20T09:00:00Z', {
        cover: { thumb: 't', normal: 'n', large: 'https://img/c.webp', width: null, height: null },
      }),
      summary('a&b', 'Second', '2026-11-10T09:00:00Z'),
    ]);
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<rss version="2.0"/);
    expect(xml).toContain('<title>Rosha &amp; co: Journal</title>');
    expect(xml).toContain('<link>https://shop/journal</link>');
    expect(xml).toContain('<atom:link href="https://shop/journal/rss.xml" rel="self" type="application/rss+xml"/>');
    expect(xml).toContain('<title>Toned &lt;cyanotypes&gt;</title>');
    expect(xml).toContain('<guid isPermaLink="true">https://shop/journal/toned</guid>');
    expect(xml).toContain('<pubDate>Fri, 20 Nov 2026 09:00:00 GMT</pubDate>');
    expect(xml).toContain('<enclosure url="https://img/c.webp" length="0" type="image/webp"/>');
    expect(xml).toContain('<link>https://shop/journal/a%26b</link>');
    expect(xml).not.toContain('<cyanotypes>');
    expect(xml.indexOf('toned')).toBeLessThan(xml.indexOf('a%26b'));
  });

  it('names the journal in the store language, and is valid with no posts', () => {
    const xml = rssXml('https://shop', { name: 'Роша', language: 'bg', seoDescription: 'Пресовани цветя' }, []);
    expect(xml).toContain('<title>Роша: Дневник</title>');
    expect(xml).toContain('<description>Пресовани цветя</description>');
    expect(xml).toContain('<language>bg</language>');
    expect(xml).not.toContain('<item>');
    expect(xml).toContain('</channel>\n</rss>\n');
  });

  it('asks the API for the 20 newest with the store key and secret, and caches the feed for 10 minutes', async () => {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string> });
      const body = url.endsWith('/store')
        ? { name: 'Rosha', language: 'en', seoDescription: null }
        : { items: [summary('one', 'One', '2026-11-20T09:00:00Z')], page: 1, pageSize: 20, totalCount: 1 };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch;
    let now = 0;
    const feeds = new RssBuilder(fetchFn, () => now);
    expect(await feeds.build(resolved)).toContain('https://shop/journal/one');
    expect(calls.map(c => c.url).sort()).toEqual(['https://api/posts?pageSize=20', 'https://api/store']);
    expect(calls[0].headers['Loom21-Publishable-Key']).toBe('l21_pk_live_t');
    expect(calls[0].headers['Loom21-Server-Secret']).toBe('l21_ss_t');
    now = 9 * 60_000;
    await feeds.build(resolved);
    expect(calls.length).toBe(2);
    now = 11 * 60_000;
    await feeds.build(resolved);
    expect(calls.length).toBe(4);
  });

  it('gives the last feed and sitemap in an outage, and neither once loom21 refuses the store', async () => {
    let status = 200;
    const fetchFn = (async (url: string) => {
      const body = url.endsWith('/store')
        ? { name: 'Rosha', language: 'en', seoDescription: null }
        : url.endsWith('/sitemap')
          ? { categories: [{ slug: 'honey' }], products: [] }
          : url.endsWith('/pages')
            ? []
            : { items: [] };
      return new Response(JSON.stringify(body), { status });
    }) as unknown as typeof fetch;
    let now = 0;
    for (const builder of [new RssBuilder(fetchFn, () => now), new SitemapBuilder(fetchFn, () => now)]) {
      now = 0;
      status = 200;
      const first = await builder.build(resolved);
      status = 500;
      now = 15 * 60_000;
      expect(await builder.build(resolved)).toBe(first);
      status = 403;
      now = 20 * 60_000;
      await expect(builder.build(resolved)).rejects.toThrow('403');
    }
  });
});

describe('HostedTenantResolver', () => {
  const hosted = readEnv({
    STOREFRONT_MODE: 'hosted',
    LOOM21_HOST_SECRET: 'host-secret',
    LOOM21_INTERNAL_API_BASE: 'http://loom21-api:8081',
    LOOM21_API_BASE: 'https://app.loom21.com/storefront/v1',
  });

  function lookups(answers: Record<string, { status: number; body?: object } | 'down'>) {
    const calls: { url: string; secret: string | undefined }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, secret: (init.headers as Record<string, string>)['Loom21-Host-Secret'] });
      const host = decodeURIComponent(url.split('/').pop()!);
      const answer = answers[host] ?? { status: 404 };
      if (answer === 'down') throw new TypeError('fetch failed');
      return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status });
    }) as unknown as typeof fetch;
    return { calls, fetchFn };
  }

  const bees = { status: 200, body: { storefrontId: 7, publishableKey: 'l21_pk_live_bees', language: 'bg', isEnabled: true } };

  it('needs the host secret and the internal address', () => {
    expect(() => readEnv({ STOREFRONT_MODE: 'hosted', LOOM21_INTERNAL_API_BASE: 'http://x:8081' })).toThrow(/LOOM21_HOST_SECRET/);
    expect(() => readEnv({ STOREFRONT_MODE: 'hosted', LOOM21_HOST_SECRET: 's' })).toThrow(/LOOM21_INTERNAL_API_BASE/);
  });

  it('looks a host up with the host secret, caches it, and keeps the secret out of the tenant', async () => {
    const { calls, fetchFn } = lookups({ 'shop.bees.example': bees });
    const resolver = new HostedTenantResolver(hosted, fetchFn);

    const first = await resolver.resolve('Shop.Bees.Example');
    await resolver.resolve('shop.bees.example');

    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe('http://loom21-api:8081/internal/storefront-hosts/shop.bees.example');
    expect(calls[0].secret).toBe('host-secret');
    expect(first?.tenant).toEqual({
      id: tenantId('storefront-7'),
      publishableKey: 'l21_pk_live_bees',
      apiBase: 'https://app.loom21.com/storefront/v1',
      language: 'bg',
      baseUrl: 'https://shop.bees.example',
    });
    expect(JSON.stringify(first?.tenant)).not.toContain('host-secret');
    expect(first?.serverSecret).toBe('host-secret'); // its server-side API calls send it
  });

  it('an unknown host or a turned-off store is no store, asked again after 30 seconds', async () => {
    let t = 0;
    const answers: Record<string, { status: number; body?: object }> = {
      'off.example': { status: 200, body: { storefrontId: 8, publishableKey: 'l21_pk_live_x', language: 'en', isEnabled: false } },
    };
    const { calls, fetchFn } = lookups(answers);
    const resolver = new HostedTenantResolver(hosted, fetchFn, () => t);

    expect(await resolver.resolve('nobody.example')).toBeNull();
    expect(await resolver.resolve('off.example')).toBeNull();
    expect(await resolver.resolve('nobody.example')).toBeNull();
    expect(calls.length).toBe(2);
    answers['nobody.example'] = bees;
    t = 31_000;
    expect(await resolver.resolve('nobody.example')).not.toBeNull();
    expect(await resolver.resolve('bad host!')).toBeNull(); // never looked up
    expect(calls.length).toBe(3);
  });

  it('keeps serving a known store when loom21 is unreachable', async () => {
    let t = 0;
    const answers: Record<string, { status: number; body?: object } | 'down'> = { 'shop.bees.example': bees };
    const { calls, fetchFn } = lookups(answers);
    const resolver = new HostedTenantResolver(hosted, fetchFn, () => t);
    await resolver.resolve('shop.bees.example');

    answers['shop.bees.example'] = 'down';
    t = 6 * 60_000;
    expect((await resolver.resolve('shop.bees.example'))?.tenant.publishableKey).toBe('l21_pk_live_bees');
    // Down or answering 5xx, it is asked once in 15 seconds, not by every request.
    await resolver.resolve('shop.bees.example');
    expect(calls.length).toBe(2);
    answers['shop.bees.example'] = { status: 502 };
    t += 16_000;
    for (let i = 0; i < 2; i++) expect(await resolver.resolve('shop.bees.example')).not.toBeNull();
    expect(calls.length).toBe(3);
    await expect(resolver.resolve('new.example')).resolves.toBeNull(); // 404 from the fake
  });
});

describe('themes from the API (loom21 docs/THEMES_PLAN.md, T4)', () => {
  it('has no THEME_OVERRIDE any more: the env ignores it and the tenant has no theme', async () => {
    const env = readEnv({ ...single, THEME_OVERRIDE: '8:rosha' });
    expect(env).not.toHaveProperty('themeOverrides');
    const fetchFn = (async () => new Response(JSON.stringify({ language: 'en' }), { status: 200 })) as unknown as typeof fetch;
    const resolved = await new SingleTenantResolver(env, fetchFn).resolve();
    expect(Object.keys(resolved!.tenant).sort()).toEqual(['apiBase', 'baseUrl', 'id', 'language', 'publishableKey']);
  });

  it('knows a theme preview link by its ?preview=, with a token or without', () => {
    expect(isPreview('/?preview=abc.def')).toBe(true);
    expect(isPreview('/p/raw-honey?x=1&preview=')).toBe(true);
    expect(isPreview('/')).toBe(false);
    expect(isPreview('/c/honey?available=1')).toBe(false);
    expect(isPreview('/search?q=preview')).toBe(false);
  });
});

describe('the theme stylesheets', () => {
  it('versions each theme-<id>.css by its content, and ignores the other files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'l21-themes-'));
    writeFileSync(join(dir, 'theme-gallery.css'), 'a{}');
    writeFileSync(join(dir, 'theme-rosha.css'), 'b{}');
    writeFileSync(join(dir, 'styles-ABC.css'), 'c{}');
    const styles = readThemeStyles(dir);
    expect(Object.keys(styles).sort()).toEqual(['theme-gallery', 'theme-rosha']);
    expect(styles['theme-gallery']).toMatch(/^\/theme-gallery\.css\?v=[0-9a-f]{8}$/);
    expect(styles['theme-gallery'].split('=')[1]).not.toBe(styles['theme-rosha'].split('=')[1]);
    expect(readThemeStyles(join(dir, 'missing'))).toEqual({});
  });

  it('writes their URLs into a page for the browser', () => {
    const html = withThemeStyles('<html><head></head></html>', { 'theme-gallery': '/theme-gallery.css?v=1a2b3c4d' });
    expect(html).toContain(
      '<script id="l21-themes" type="application/json">{"theme-gallery":"/theme-gallery.css?v=1a2b3c4d"}</script></head>',
    );
  });
});

describe('readiness (/readyz)', () => {
  const store = (resolved: boolean) => ({
    resolve: async () => (resolved ? { tenant: {} as Tenant, serverSecret: null } : null),
  });

  it('single mode: ready when the store resolves, not when the key or the storefront fails', async () => {
    const env = readEnv(single);
    expect(await createReadiness(env, store(true))()).toEqual({ ready: true, checks: { store: 'ok' } });
    expect(await createReadiness(env, store(false))()).toEqual({ ready: false, checks: { store: 'failed' } });
  });

  it('hosted mode: pings the internal port with the host secret and checks that the API answers', async () => {
    const env = readEnv({
      STOREFRONT_MODE: 'hosted',
      LOOM21_HOST_SECRET: 'host-secret',
      LOOM21_INTERNAL_API_BASE: 'http://loom21-api:8081',
      LOOM21_API_BASE: 'https://app.loom21.com/storefront/v1',
    });
    const calls: { url: string; secret: string | undefined }[] = [];
    const fetchWith = (ping: number, api: number | 'down') =>
      (async (url: string, init: RequestInit) => {
        calls.push({ url, secret: (init.headers as Record<string, string>)['Loom21-Host-Secret'] });
        if (url.endsWith('/internal/ping')) return new Response(null, { status: ping });
        if (api === 'down') throw new TypeError('fetch failed');
        return new Response('{}', { status: api });
      }) as unknown as typeof fetch;

    expect(await createReadiness(env, store(false), fetchWith(204, 401))()).toEqual({
      ready: true,
      checks: { hostLookup: 'ok', api: 'ok' },
    });
    expect(calls[0]).toEqual({ url: 'http://loom21-api:8081/internal/ping', secret: 'host-secret' });
    // The host secret never goes to the public API in this check.
    expect(calls[1]).toEqual({ url: 'https://app.loom21.com/storefront/v1/store', secret: undefined });
    expect((await createReadiness(env, store(false), fetchWith(404, 401))()).checks).toEqual({ hostLookup: 'failed', api: 'ok' });
    expect((await createReadiness(env, store(false), fetchWith(204, 'down'))()).checks).toEqual({ hostLookup: 'ok', api: 'failed' });
    expect((await createReadiness(env, store(false), fetchWith(204, 502))()).ready).toBe(false);
  });

  it('keeps an answer for 15 seconds', async () => {
    let t = 0;
    let resolves = 0;
    const counting = {
      resolve: async () => {
        resolves++;
        return null;
      },
    };
    const ready = createReadiness(readEnv(single), counting, fetch, () => t);
    await ready();
    t = 14_000;
    await ready();
    expect(resolves).toBe(1);
    t = 16_000;
    await ready();
    expect(resolves).toBe(2);
  });
});
