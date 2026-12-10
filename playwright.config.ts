import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against the built store (npm run build first) and the mock Storefront API (e2e/mock-api.mjs).
 * Five store servers: English on 4100 (no page cache, so tests that change the shop see it at once), Bulgarian on
 * 4101 (with the 30-second page cache), hosted mode on 4102, which serves whichever store a *.localhost host is, the
 * artist's store in the rosha theme on 4103 (its own key, for which the API says "rosha", as for Nadya's store) and the
 * same store in the plain gallery theme on 4104. A sixth, hosted mode behind the edge on 4105 (e2e/edge.spec.ts): the
 * store's host from Loom21-Store-Host, and only with the edge secret. The market store on 4106 (e2e/market.spec.ts) and the
 * same store as a demo store on 4107 (e2e/demo.spec.ts).
 */
const api = 'http://localhost:5179/storefront/v1';
const store = (port: number, key: string, cacheSeconds: number, extra: Record<string, string> = {}) => ({
  command: 'node dist/loom21-storefront/server/server.mjs',
  url: `http://localhost:${port}/healthz`,
  reuseExistingServer: !process.env['CI'],
  timeout: 60_000,
  env: {
    LOOM21_API_BASE: api,
    LOOM21_PUBLISHABLE_KEY: key,
    LOOM21_SERVER_SECRET: 'l21_ss_test',
    PUBLIC_BASE_URL: `http://localhost:${port}`,
    HTML_CACHE_SECONDS: String(cacheSeconds),
    PORT: String(port),
    ...extra,
  },
});

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? 'github' : 'list',
  use: { baseURL: 'http://localhost:4100', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    { command: 'node e2e/mock-api.mjs', url: 'http://localhost:5179/__test/log', reuseExistingServer: !process.env['CI'], timeout: 30_000 },
    store(4100, 'l21_pk_live_test', 0),
    store(4101, 'l21_pk_live_bg', 30),
    store(4103, 'l21_pk_live_rosha', 0),
    store(4104, 'l21_pk_live_gallery', 0),
    store(4106, 'l21_pk_live_market', 0),
    // A demo store (e2e/demo.spec.ts): the market store with isDemo, its sign-up link from DEMO_SIGNUP_URL.
    store(4107, 'l21_pk_live_demo', 0, { DEMO_SIGNUP_URL: 'https://loom21.example/start?from=demo' }),
    {
      command: 'node dist/loom21-storefront/server/server.mjs',
      url: 'http://localhost:4102/healthz',
      reuseExistingServer: !process.env['CI'],
      timeout: 60_000,
      env: {
        STOREFRONT_MODE: 'hosted',
        LOOM21_API_BASE: api,
        LOOM21_HOST_SECRET: 'host-secret-test',
        LOOM21_INTERNAL_API_BASE: 'http://localhost:5179',
        HTML_CACHE_SECONDS: '0',
        PORT: '4102',
      },
    },
    {
      // Hosted mode behind the edge, as in production: the shop's host in Loom21-Store-Host, the edge secret (two while
      // it is being changed), two trusted proxies, and the page cache on.
      command: 'node dist/loom21-storefront/server/server.mjs',
      url: 'http://localhost:4105/healthz',
      reuseExistingServer: !process.env['CI'],
      timeout: 60_000,
      env: {
        STOREFRONT_MODE: 'hosted',
        LOOM21_API_BASE: api,
        LOOM21_HOST_SECRET: 'host-secret-test',
        LOOM21_INTERNAL_API_BASE: 'http://localhost:5179',
        TRUST_PROXY: '2',
        EDGE_HOST_HEADER: 'Loom21-Store-Host',
        EDGE_SECRET: 'edge-secret-test-new,edge-secret-test-old',
        HTML_CACHE_SECONDS: '30',
        PORT: '4105',
      },
    },
  ],
});
