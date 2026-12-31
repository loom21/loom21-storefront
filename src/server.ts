import { AngularNodeAppEngine, createNodeRequestHandler, isMainModule, writeResponseToNodeResponse } from '@angular/ssr/node';
import express from 'express';
import { join } from 'node:path';
import type { ServerRequestContext, ThemeStyles } from './app/core/tenant/tenant';
import { readableAddress } from './server/address';
import { DemoStores, demoRobotsTxt, withDemo } from './server/demo';
import { edgeGuard, resolveRequestHost } from './server/edge';
import { EnvError, StorefrontEnv, envWarnings, readEnv } from './server/env';
import { CachedPage, HtmlCache, cacheQuery, isCacheable, isPreview } from './server/html-cache';
import { BusyError, RenderQueue, SharedRenders } from './server/page-renders';
import { createReadiness } from './server/readiness';
import { RssBuilder } from './server/rss';
import { isScannerAddress } from './server/scanners';
import { SitemapBuilder, notAStorePageHtml, robotsTxt, storeBusyHtml, storeUnavailableHtml } from './server/sitemap';
import { staticFiles } from './server/static-files';
import { withTenant } from './server/tenant-tag';
import { readThemeStyles, withThemeStyles } from './server/theme-styles';
import { ResolvedTenant, TenantResolver, createTenantResolver } from './server/tenant-resolver';

const browserDistFolder = join(import.meta.dirname, '../browser');

export interface StoreServerDeps {
  env: StorefrontEnv;
  resolver?: TenantResolver;
  fetchFn?: typeof fetch;
  /** The theme stylesheets' URLs by bundle name; read from the built browser files when not given (tests give them). */
  themeStyles?: ThemeStyles;
}

/**
 * The hosts the Angular engine renders for: in single mode the store's own, plus localhost for running it locally. In
 * hosted mode any host: stores' domains aren't known in advance, and the host lookup (a 404 for an unknown host) runs
 * before Angular is reached.
 */
function allowedHosts(env: StorefrontEnv): string[] {
  if (env.mode === 'hosted') return ['*'];
  const hosts = ['localhost', '127.0.0.1'];
  if (env.publicBaseUrl) hosts.push(new URL(env.publicBaseUrl).hostname);
  return hosts;
}

/** The pages made in the browser (RenderMode.Client in app.routes.server.ts). */
function isClientRendered(path: string): boolean {
  return /^\/(?:cart|checkout)(?:\/|$)/.test(path);
}

/** The language of a page shown without a store: the browser's, as far as we have it, else English. */
function pageLanguage(req: express.Request): 'en' | 'bg' {
  return req.acceptsLanguages('en', 'bg') === 'bg' ? 'bg' : 'en';
}

/**
 * The store's Express app: /healthz, /readyz, /robots.txt, /sitemap.xml and /journal/rss.xml per store, the built browser files, then every
 * other request rendered by Angular for its store, with the 30-second page cache for catalog pages.
 */
export function createStoreServer({
  env,
  resolver = createTenantResolver(env),
  fetchFn = fetch,
  themeStyles = readThemeStyles(browserDistFolder),
}: StoreServerDeps): express.Express {
  for (const warning of envWarnings(env)) console.warn(`Loom21 storefront: ${warning}`);
  const app = express();
  app.disable('x-powered-by');
  // Behind Caddy or another proxy: req.ip is the shopper's (X-Forwarded-For), which the API's per-IP limits count.
  app.set('trust proxy', env.trustProxy);

  const angularApp = new AngularNodeAppEngine({ allowedHosts: allowedHosts(env), trustProxyHeaders: env.trustProxy !== false });
  const htmlCache = new HtmlCache(env.htmlCacheSeconds);
  const renders = new RenderQueue();
  const shared = new SharedRenders<Rendered | null>();
  const sitemaps = new SitemapBuilder(fetchFn);
  const feeds = new RssBuilder(fetchFn);
  const demos = new DemoStores(fetchFn);
  const readiness = createReadiness(env, resolver, fetchFn);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Hosted mode: the edge's secret and the shop host's header (server/edge.ts), before anything else answers.
  if (env.mode === 'hosted') app.use(edgeGuard(env));

  // Liveness: the process answers. Never calls loom21, so an API outage doesn't get the server restarted.
  app.get('/healthz', (_req, res) => {
    res.type('text/plain').setHeader('Cache-Control', 'no-store').send('ok');
  });

  // Readiness: the store's key, or in hosted mode the host secret and loom21's internal port, work (server/readiness.ts).
  app.get('/readyz', async (_req, res, next) => {
    try {
      const result = await readiness();
      res
        .status(result.ready ? 200 : 503)
        .setHeader('Cache-Control', 'no-store')
        .json(result);
    } catch (e) {
      next(e);
    }
  });

  // An address the pages can't read (//, /c/100%): to its readable form, which shows the page or its 404.
  app.use((req, res, next) => {
    const address = readableAddress(req.originalUrl);
    if (address === req.originalUrl) return next();
    res.setHeader('Cache-Control', 'no-store').redirect(302, address);
  });

  const tenantFor = async (req: express.Request, res: express.Response): Promise<ResolvedTenant | null> => {
    const resolved = await resolver.resolve(resolveRequestHost(req, env));
    if (!resolved) {
      // No store here: a plain page, 503 in single mode (it should come back), 404 for an unknown host.
      res.status(env.mode === 'single' ? 503 : 404).setHeader('Cache-Control', 'no-store');
      if (env.mode === 'single') res.setHeader('Retry-After', '60');
      res.type('html').send(storeUnavailableHtml(pageLanguage(req)));
    }
    return resolved;
  };

  app.get('/robots.txt', async (req, res, next) => {
    try {
      const resolved = await tenantFor(req, res);
      if (!resolved) return;
      // A demo store (GET /store's isDemo, loom21 D2) is crawled nowhere.
      const text = (await demos.isDemo(resolved)) ? demoRobotsTxt() : robotsTxt(resolved.tenant.baseUrl);
      res.type('text/plain').setHeader('Cache-Control', 'public, max-age=3600').send(text);
    } catch (e) {
      next(e);
    }
  });

  app.get('/sitemap.xml', async (req, res, next) => {
    try {
      const resolved = await tenantFor(req, res);
      if (!resolved) return;
      const xml = await sitemaps.build(resolved);
      res.type('application/xml').setHeader('Cache-Control', 'public, max-age=600').send(xml);
    } catch (e) {
      next(e);
    }
  });

  // The journal's RSS feed: the 20 newest posts (before the Angular handler, which would answer it with a 404 page).
  app.get('/journal/rss.xml', async (req, res, next) => {
    try {
      const resolved = await tenantFor(req, res);
      if (!resolved) return;
      const xml = await feeds.build(resolved);
      res.type('application/rss+xml; charset=utf-8').setHeader('Cache-Control', 'public, max-age=600').send(xml);
    } catch (e) {
      next(e);
    }
  });

  // Short links for Instagram and cards, with their query (?product=): Angular's own server redirect drops it. The
  // router has the same two redirects for links inside the app.
  app.get(['/contact', '/commissions'], (req, res) => {
    const at = req.originalUrl.indexOf('?');
    const query = at >= 0 ? req.originalUrl.slice(at) : '';
    res.redirect(302, `/pages/${req.path.replace(/\//g, '').toLowerCase()}${query}`);
  });

  app.use(staticFiles(browserDistFolder, themeStyles));

  app.use((req, res, next) => {
    if (!isScannerAddress(req.path)) return next();
    res
      .status(404)
      .setHeader('Cache-Control', 'no-store')
      .type('html')
      .send(notAStorePageHtml(pageLanguage(req)));
  });

  /** A page made by Angular; `other` when it answered with something else (a redirect), which only one request can send. */
  type Rendered = { page: CachedPage } | { other: Response | null };

  const render = async (req: express.Request, resolved: ResolvedTenant, preview: boolean): Promise<Rendered> => {
    const context: ServerRequestContext = {
      tenant: resolved.tenant,
      clientIp: req.ip ?? null,
      serverSecret: resolved.serverSecret,
      themeStyles,
      demoSignupUrl: env.demoSignupUrl,
    };
    // Asked alongside the render (cached a minute per store): a demo store's pages carry its sign-up link and noindex.
    const demoLookup = demos.isDemo(resolved);
    const response = await angularApp.handle(req, context);
    const demo = await demoLookup;
    if (!response || !(response.headers.get('content-type') ?? '').includes('text/html')) return { other: response };

    // Every page, server- or client-rendered, gets the store's public tenant (never a secret) and the theme stylesheets'
    // URLs (a client-rendered page links its theme in the browser).
    const page = withThemeStyles(withTenant(await response.text(), resolved.tenant), themeStyles);
    const body = demo ? withDemo(page, { signupUrl: env.demoSignupUrl }) : page;
    const headers: [string, string][] = [];
    response.headers.forEach((value, name) => {
      if (name !== 'content-length') headers.push([name, value]);
    });
    if (preview) {
      for (let i = headers.length - 1; i >= 0; i--) if (headers[i][0] === 'cache-control') headers.splice(i, 1);
      headers.push(['cache-control', 'no-store'], ['x-robots-tag', 'noindex']);
    }
    if (!headers.some(([name]) => name === 'cache-control')) headers.push(['cache-control', 'no-cache']);
    // A demo store's pages, the client-rendered ones too, say noindex before any script runs (loom21 D2).
    if (demo) {
      for (let i = headers.length - 1; i >= 0; i--) if (headers[i][0] === 'x-robots-tag') headers.splice(i, 1);
      headers.push(['x-robots-tag', 'noindex, nofollow']);
    }
    return { page: { status: response.status, headers, body } };
  };

  const send = (res: express.Response, page: CachedPage): void => {
    res.status(page.status);
    for (const [name, value] of page.headers) res.setHeader(name, value);
    res.send(page.body);
  };

  app.use(async (req, res, next) => {
    try {
      const resolved = await tenantFor(req, res);
      if (!resolved) return;
      const { tenant } = resolved;

      // A theme preview link (?preview=<token>, good or expired) is never cached, here or by anyone else, nor indexed.
      const preview = isPreview(req.originalUrl);
      // Only addresses whose query a cached page reads: a made-up one (?a=1, ?a=2…) is rendered but never stored.
      const query = htmlCache.enabled && isCacheable(req.method, req.path) && !preview ? cacheQuery(req.originalUrl) : null;
      const wanted = () => !res.closed && !req.socket.destroyed;
      const make = (stillWanted: () => boolean) => renders.run(tenant.id, stillWanted, () => render(req, resolved, preview));

      let rendered: Rendered | null;
      if (query !== null) {
        // Keyed by the store's address too: one storefront on two hosts (its subdomain and a custom domain) has one id,
        // and each host's pages carry their own canonical URLs. The query in a fixed order: ?a&b and ?b&a are one page.
        const cacheKey = tenant.baseUrl + req.path + query;
        const cached = htmlCache.get(tenant.id, cacheKey);
        if (cached) {
          res.setHeader('X-Cache', 'HIT');
          send(res, cached);
          return;
        }
        // Rendered at the address it is kept for, without this visitor's tracking tags (cacheQuery).
        req.url = req.originalUrl = req.path + query;
        const { result, joined } = shared.get(`${tenant.id}|${cacheKey}`, wanted, async anyoneWants => {
          const made = await make(anyoneWants);
          if (made && 'page' in made) htmlCache.set(tenant.id, cacheKey, made.page);
          return made;
        });
        rendered = await result;
        // Another request's page is good for this one when it is the page or its 404. An error may be about that visitor
        // only (the API's limit per IP), and a redirect can be sent once: this request then makes its own.
        if (joined && rendered && !('page' in rendered && [200, 404].includes(rendered.page.status))) rendered = await make(wanted);
      } else if (isClientRendered(req.path)) {
        // The cart and checkout are made in the browser and cost next to nothing here: a buyer never waits in the queue.
        rendered = await render(req, resolved, preview);
      } else {
        rendered = await make(wanted);
      }

      if (!wanted()) return;
      if (!rendered) throw new BusyError();
      if ('page' in rendered) send(res, rendered.page);
      else if (rendered.other) await writeResponseToNodeResponse(rendered.other, res);
      else next();
    } catch (e) {
      next(e);
    }
  });

  let busy = 0;
  app.use((error: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!(error instanceof BusyError)) return next(error);
    // One line a minute: a burst must not fill the log.
    if (busy++ === 0)
      setTimeout(() => {
        console.warn(`Loom21 storefront: too busy, ${busy} requests in the last minute were told to try again`);
        busy = 0;
      }, 60_000).unref();
    if (res.headersSent) return;
    res
      .status(503)
      .setHeader('Retry-After', '5')
      .setHeader('Cache-Control', 'no-store')
      .type('html')
      .send(storeBusyHtml(pageLanguage(req)));
  });

  app.use((error: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Loom21 storefront:', error);
    if (res.headersSent) return;
    res
      .status(error instanceof EnvError ? 500 : 503)
      .setHeader('Cache-Control', 'no-store')
      .type('html')
      .send(storeUnavailableHtml(pageLanguage(req)));
  });

  return app;
}

/** The store app, made on first use: the Angular CLI imports this file during a build, which has no env. */
let storeServer: express.Express | null = null;

const entry = express();
entry.disable('x-powered-by');
entry.use((req, res, next) => {
  try {
    storeServer ??= createStoreServer({ env: readEnv() });
  } catch (e) {
    console.error(e instanceof EnvError ? `Loom21 storefront: ${e.message}` : e);
    res
      .status(500)
      .type('text/plain')
      .send(e instanceof EnvError ? `Storefront misconfigured: ${e.message}` : 'Storefront error');
    return;
  }
  storeServer(req, res, next);
});

if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const env = readEnv(); // fail fast on a bad configuration when started for real
  storeServer = createStoreServer({ env });
  entry.listen(env.port, error => {
    if (error) throw error;
    console.log(`Loom21 storefront (${env.mode} mode) listening on http://localhost:${env.port}`);
  });
}

/** Request handler used by the Angular CLI (dev server and build). */
export const reqHandler = createNodeRequestHandler(entry);
