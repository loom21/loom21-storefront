import { APIRequestContext, expect, test } from '@playwright/test';

// Hosted mode behind loom21's edge (port 4105, playwright.config.ts): Cloudflare sends every request to the app's
// Azure address (Host), with the shop's host in Loom21-Store-Host and the edge secret in Loom21-Edge-Secret.
const MOCK = 'http://localhost:5179';
const EDGE = 'http://localhost:4105';
const AZURE = 'storefront.blue-sky-123.westeurope.azurecontainerapps.io';
const SECRET = 'edge-secret-test-new';
const OLD_SECRET = 'edge-secret-test-old';

const viaEdge = (store: string | null, secret: string | null = SECRET, extra: Record<string, string> = {}) => ({
  Host: AZURE,
  ...(store ? { 'Loom21-Store-Host': store } : {}),
  ...(secret ? { 'Loom21-Edge-Secret': secret } : {}),
  ...extra,
});

async function lookups(request: APIRequestContext): Promise<string[]> {
  const calls = (await (await request.get(`${MOCK}/__test/log`)).json()) as { path: string }[];
  return calls.map(c => c.path).filter(p => p.startsWith('/internal/storefront-hosts/'));
}

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__test/reset`, { data: {} });
});

test("the Azure address with the store's host header and the edge secret renders that store", async ({ request }) => {
  const bees = await request.get(`${EDGE}/p/raw-honey`, { headers: viaEdge('bees.localhost') });
  expect(bees.status()).toBe(200);
  const html = await bees.text();
  expect(html).toMatch(/<html[^>]* lang="en"/);
  expect(html).toContain('href="https://bees.localhost/p/raw-honey"');
  expect(html).not.toContain(AZURE);
  expect(html).not.toContain(SECRET);

  // Another store's host, mixed case and with a port; and the old secret, while it is being changed.
  const pchelin = await request.get(`${EDGE}/p/raw-honey`, { headers: viaEdge('Pchelin.Localhost:443', OLD_SECRET) });
  expect(pchelin.status()).toBe(200);
  expect(await pchelin.text()).toMatch(/<html[^>]* lang="bg"/);

  const robots = await request.get(`${EDGE}/robots.txt`, { headers: viaEdge('bees.localhost') });
  expect(await robots.text()).toContain('Sitemap: https://bees.localhost/sitemap.xml');
});

test('without the edge secret, or with a wrong one: 403, before any host lookup', async ({ request }) => {
  for (const secret of [null, 'edge-secret-test-wrong']) {
    for (const path of ['/', '/p/raw-honey', '/robots.txt', '/sitemap.xml', '/journal/rss.xml', '/favicon.ico']) {
      const response = await request.get(`${EDGE}${path}`, { headers: viaEdge('bees.localhost', secret) });
      expect(response.status(), `${path} with ${secret}`).toBe(403);
      expect(response.headers()['cache-control']).toBe('no-store');
      expect(await response.text()).toBe('Forbidden');
    }
  }
  expect(await lookups(request)).toEqual([]);
});

test('a spoofed X-Forwarded-Host without the store host header is not that store', async ({ request }) => {
  const response = await request.get(`${EDGE}/p/raw-honey`, { headers: viaEdge(null, SECRET, { 'X-Forwarded-Host': 'bees.localhost' }) });
  expect(response.status()).toBe(404);
  expect(await response.text()).toContain("This store isn't available");
  expect(await lookups(request)).not.toContain('/internal/storefront-hosts/bees.localhost');

  // Next to the header, X-Forwarded-Host is ignored.
  const both = await request.get(`${EDGE}/p/raw-honey`, {
    headers: viaEdge('pchelin.localhost', SECRET, { 'X-Forwarded-Host': 'bees.localhost' }),
  });
  expect(await both.text()).toMatch(/<html[^>]* lang="bg"/);
});

test("one storefront on two hosts: the page cache keeps each host's own canonical URL", async ({ request }) => {
  // bees.localhost and fresh.localhost are the same storefront in the mock (one store id).
  const first = await request.get(`${EDGE}/p/raw-honey`, { headers: viaEdge('bees.localhost') });
  expect(await first.text()).toContain('href="https://bees.localhost/p/raw-honey"');
  const second = await request.get(`${EDGE}/p/raw-honey`, { headers: viaEdge('fresh.localhost') });
  expect(second.headers()['x-cache']).toBeUndefined();
  const secondHtml = await second.text();
  expect(secondHtml).toContain('href="https://fresh.localhost/p/raw-honey"');
  expect(secondHtml).not.toContain('https://bees.localhost');
  const again = await request.get(`${EDGE}/p/raw-honey`, { headers: viaEdge('bees.localhost') });
  expect(again.headers()['x-cache']).toBe('HIT');
  expect(await again.text()).toContain('href="https://bees.localhost/p/raw-honey"');
});

test('an X-Forwarded header Angular refuses still gets the rendered page, and no empty one is cached', async ({ request }) => {
  // Addresses no other test here asks for, so the first request makes the page.
  for (const [header, value, sort] of [
    ['X-Forwarded-Server', 'x', 'name'],
    ['X-Forwarded-Prefix', '/shop', 'price_asc'],
  ]) {
    const url = `${EDGE}/c/honey?sort=${sort}`;
    const first = await request.get(url, { headers: viaEdge('bees.localhost', SECRET, { [header]: value }) });
    expect(first.headers()['x-cache'], header).toBeUndefined();
    expect(await first.text(), header).toContain('Raw Honey 500g</');
    const plain = await request.get(url, { headers: viaEdge('bees.localhost') });
    expect(plain.headers()['x-cache'], header).toBe('HIT');
    expect(await plain.text(), header).toContain('Raw Honey 500g</');
  }
  const headers = viaEdge('bees.localhost', SECRET, { 'X-Forwarded-Server': 'x' });
  expect((await request.get(`${EDGE}/p/no-such-jar`, { headers })).status()).toBe(404);
});

test('without a trusted proxy, X-Forwarded-For gets the rendered page too', async ({ request }) => {
  // The Bulgarian store: TRUST_PROXY not set, with the page cache.
  const url = 'http://localhost:4101/c/honey?sort=name&available=1';
  const first = await request.get(url, { headers: { 'X-Forwarded-For': '203.0.113.7', 'X-Forwarded-Proto': 'https' } });
  expect(first.headers()['x-cache']).toBeUndefined();
  expect(await first.text()).toContain('Raw Honey 500g</');
  const plain = await request.get(url);
  expect(plain.headers()['x-cache']).toBe('HIT');
  expect(await plain.text()).toContain('Raw Honey 500g</');
});

test('the probes need no edge secret, and never show it', async ({ request }) => {
  const health = await request.get(`${EDGE}/healthz`);
  expect(health.status()).toBe(200);
  const ready = await request.get(`${EDGE}/readyz`, { headers: { 'Loom21-Edge-Secret': SECRET } });
  expect(ready.status()).toBe(200);
  const body = await ready.text();
  expect(JSON.parse(body)).toEqual({ ready: true, checks: { hostLookup: 'ok', api: 'ok' } });
  expect(body).not.toContain(SECRET);
});
