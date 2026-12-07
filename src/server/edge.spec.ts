import express from 'express';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { edgeGuard, edgeSecretMatches, hostOnly, resolveRequestHost } from './edge';
import { EnvError, StorefrontEnv, envWarnings, readEnv } from './env';

const hostedBase = {
  STOREFRONT_MODE: 'hosted',
  LOOM21_HOST_SECRET: 'host-secret',
  LOOM21_INTERNAL_API_BASE: 'http://loom21-api:8081',
};
const single = { LOOM21_PUBLISHABLE_KEY: 'l21_pk_live_abc', PUBLIC_BASE_URL: 'https://shop.example.com' };
const SECRET = 'edge-secret-0123456789';
const OLD_SECRET = 'old-edge-secret-0123456789';

interface Seen {
  host: string;
  hostname: string;
  headers: Record<string, string | string[] | undefined>;
  rawHeaders: string[];
}

/**
 * A small Express app the way server.ts sets it up (trust proxy, the edge guard in hosted mode, /healthz and /readyz
 * first), answering with what the handlers after the guard see.
 */
async function serve(env: StorefrontEnv, run: (get: (path: string, headers?: Record<string, string>) => Promise<Answer>) => Promise<void>) {
  const app = express();
  app.set('trust proxy', env.trustProxy);
  if (env.mode === 'hosted') app.use(edgeGuard(env));
  app.get(['/healthz', '/readyz'], (req, res) => res.json({ probe: true, headers: req.headers }));
  app.use((req, res) => {
    const seen: Seen = { host: resolveRequestHost(req, env), hostname: req.hostname, headers: req.headers, rawHeaders: req.rawHeaders };
    res.json(seen);
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', () => resolve()));
  const port = (server.address() as AddressInfo).port;
  const get = (path: string, headers: Record<string, string> = {}) =>
    new Promise<Answer>((resolve, reject) => {
      const req = httpRequest({ host: '127.0.0.1', port, path, headers }, res => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', chunk => (body += chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      });
      req.on('error', reject);
      req.end();
    });
  try {
    await run(get);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

interface Answer {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

const seen = (answer: Answer) => JSON.parse(answer.body) as Seen;

describe('edge settings (EDGE_HOST_HEADER, EDGE_SECRET)', () => {
  it('are off by default, with the default secret header', () => {
    const env = readEnv(hostedBase);
    expect(env.edgeHostHeader).toBeNull();
    expect(env.edgeSecrets).toEqual([]);
    expect(env.edgeSecretHeader).toBe('loom21-edge-secret');
  });

  it('read the header names in lower case, and one or two secrets', () => {
    const env = readEnv({
      ...hostedBase,
      EDGE_HOST_HEADER: ' Loom21-Store-Host ',
      EDGE_SECRET: `${SECRET}, ${OLD_SECRET}`,
      EDGE_SECRET_HEADER: 'X-Our-Edge',
    });
    expect(env.edgeHostHeader).toBe('loom21-store-host');
    expect(env.edgeSecrets).toEqual([SECRET, OLD_SECRET]);
    expect(env.edgeSecretHeader).toBe('x-our-edge');
  });

  it('refuse bad header names, headers proxies use, three secrets and short ones', () => {
    expect(() => readEnv({ ...hostedBase, EDGE_HOST_HEADER: 'Store Host' })).toThrow(/header name/);
    expect(() => readEnv({ ...hostedBase, EDGE_HOST_HEADER: 'X-Forwarded-Host' })).toThrow(/of our own/);
    expect(() => readEnv({ ...hostedBase, EDGE_HOST_HEADER: 'host' })).toThrow(EnvError);
    expect(() => readEnv({ ...hostedBase, EDGE_SECRET: `${SECRET},${OLD_SECRET},third-secret-0123456789` })).toThrow(/at most two/);
    expect(() => readEnv({ ...hostedBase, EDGE_SECRET: 'short' })).toThrow(/16/);
    expect(() => readEnv({ ...hostedBase, EDGE_SECRET: `${SECRET},` })).toThrow(/16/);
    expect(() => readEnv({ ...hostedBase, EDGE_HOST_HEADER: 'Loom21-Edge-Secret' })).toThrow(/different/);
  });

  it('are for hosted mode only', () => {
    expect(() => readEnv({ ...single, EDGE_HOST_HEADER: 'Loom21-Store-Host' })).toThrow(/hosted mode only/);
    expect(() => readEnv({ ...single, EDGE_SECRET: SECRET })).toThrow(/hosted mode only/);
  });

  it('warn (without failing) when the host header is trusted without a secret', () => {
    expect(envWarnings(readEnv({ ...hostedBase, EDGE_HOST_HEADER: 'Loom21-Store-Host' }))[0]).toMatch(/EDGE_SECRET is empty/);
    expect(envWarnings(readEnv({ ...hostedBase, EDGE_HOST_HEADER: 'Loom21-Store-Host', EDGE_SECRET: SECRET }))).toEqual([]);
    expect(envWarnings(readEnv(hostedBase))).toEqual([]);
    expect(envWarnings(readEnv(single))).toEqual([]);
  });
});

describe('hostOnly and edgeSecretMatches', () => {
  it('lower-cases a host and drops its port and trailing dot', () => {
    expect(hostOnly(' Shop.Example.COM:443 ')).toBe('shop.example.com');
    expect(hostOnly('bees.localhost.')).toBe('bees.localhost');
    expect(hostOnly('[::1]:4000')).toBe('[::1]');
  });

  it('accepts exactly a configured secret', () => {
    expect(edgeSecretMatches(SECRET, [SECRET])).toBe(true);
    expect(edgeSecretMatches(OLD_SECRET, [SECRET, OLD_SECRET])).toBe(true);
    expect(edgeSecretMatches(`${SECRET} `, [SECRET])).toBe(false);
    expect(edgeSecretMatches(SECRET.slice(0, -1), [SECRET])).toBe(false);
    expect(edgeSecretMatches('', [SECRET])).toBe(false);
    expect(edgeSecretMatches(undefined, [SECRET])).toBe(false);
    expect(edgeSecretMatches([SECRET, SECRET], [SECRET])).toBe(false);
  });
});

describe('resolveRequestHost and the edge guard', () => {
  const edge = readEnv({ ...hostedBase, TRUST_PROXY: '2', EDGE_HOST_HEADER: 'Loom21-Store-Host', EDGE_SECRET: SECRET });

  it('hosted with EDGE_HOST_HEADER: the host is the header, never Host or X-Forwarded-Host', async () => {
    await serve(edge, async get => {
      const azure = { Host: 'storefront.azurecontainerapps.io', 'Loom21-Edge-Secret': SECRET };
      let s = seen(await get('/', { ...azure, 'Loom21-Store-Host': 'bees.loom21.shop' }));
      expect(s.host).toBe('bees.loom21.shop');
      // Host is rewritten and X-Forwarded-Host dropped, so Express and Angular say the same host.
      expect(s.hostname).toBe('bees.loom21.shop');
      expect(s.headers['host']).toBe('bees.loom21.shop');

      // Mixed case, a port, a trailing dot.
      s = seen(await get('/', { ...azure, 'LOOM21-store-HOST': 'Shop.Example.COM.:443' }));
      expect(s.host).toBe('shop.example.com');

      // Two values (a header sent twice, or a list): the first.
      s = seen(await get('/', { ...azure, 'Loom21-Store-Host': 'bees.loom21.shop, evil.example' }));
      expect(s.host).toBe('bees.loom21.shop');

      // Without it: no host at all, whatever X-Forwarded-Host or Host say.
      s = seen(await get('/', { ...azure, 'X-Forwarded-Host': 'bees.loom21.shop' }));
      expect(s.host).toBe('');
      expect(s.headers['x-forwarded-host']).toBeUndefined();

      // A spoofed X-Forwarded-Host next to the header loses.
      s = seen(await get('/', { ...azure, 'Loom21-Store-Host': 'bees.loom21.shop', 'X-Forwarded-Host': 'pchelin.loom21.shop' }));
      expect(s.host).toBe('bees.loom21.shop');
    });
  });

  it('answers 403 without the right secret, before any handler, and takes the secret off every request', async () => {
    await serve(edge, async get => {
      const store = { 'Loom21-Store-Host': 'bees.loom21.shop' };
      for (const headers of [
        store,
        { ...store, 'Loom21-Edge-Secret': 'wrong-secret-0123456789' },
        { ...store, 'loom21-edge-secret': '' },
      ]) {
        const answer = await get('/p/raw-honey', headers);
        expect(answer.status).toBe(403);
        expect(answer.headers['cache-control']).toBe('no-store');
        expect(answer.headers['content-type']).toMatch(/^text\/plain/);
        expect(answer.body).toBe('Forbidden');
      }
      // Static files and robots.txt are behind it too.
      expect((await get('/robots.txt', store)).status).toBe(403);

      const ok = await get('/', { ...store, 'LOOM21-EDGE-SECRET': SECRET });
      expect(ok.status).toBe(200);
      expect(seen(ok).headers['loom21-edge-secret']).toBeUndefined();
      expect(seen(ok).rawHeaders.map(h => h.toLowerCase())).not.toContain('loom21-edge-secret');
      expect(ok.body).not.toContain(SECRET);
    });
  });

  it('takes both secrets while the secret is being changed', async () => {
    const rotating = readEnv({ ...hostedBase, EDGE_HOST_HEADER: 'Loom21-Store-Host', EDGE_SECRET: `${SECRET},${OLD_SECRET}` });
    await serve(rotating, async get => {
      expect((await get('/', { 'Loom21-Edge-Secret': SECRET })).status).toBe(200);
      expect((await get('/', { 'Loom21-Edge-Secret': OLD_SECRET })).status).toBe(200);
      expect((await get('/', { 'Loom21-Edge-Secret': 'neither-secret-0123456789' })).status).toBe(403);
    });
  });

  it('leaves /healthz and /readyz open, still without the secret header', async () => {
    await serve(edge, async get => {
      for (const path of ['/healthz', '/readyz']) {
        expect((await get(path)).status, path).toBe(200);
        const withSecret = await get(path, { 'Loom21-Edge-Secret': SECRET });
        expect(withSecret.body).not.toContain(SECRET);
      }
    });
  });

  it('uses a configured secret header name', async () => {
    const own = readEnv({ ...hostedBase, EDGE_SECRET: SECRET, EDGE_SECRET_HEADER: 'X-Our-Edge' });
    await serve(own, async get => {
      expect((await get('/', { 'Loom21-Edge-Secret': SECRET })).status).toBe(403);
      const ok = await get('/', { 'X-Our-Edge': SECRET });
      expect(ok.status).toBe(200);
      expect(ok.body).not.toContain(SECRET);
    });
  });

  it('hosted without the edge settings: the request host, as before', async () => {
    await serve(readEnv({ ...hostedBase, TRUST_PROXY: '2' }), async get => {
      expect(seen(await get('/', { Host: 'bees.localhost:4102' })).host).toBe('bees.localhost');
      expect(seen(await get('/', { Host: 'x', 'X-Forwarded-Host': 'pchelin.localhost' })).host).toBe('pchelin.localhost');
    });
  });

  it('single mode is unchanged: no guard, the request host, the edge headers left alone', async () => {
    await serve(readEnv({ ...single, TRUST_PROXY: 'true' }), async get => {
      const answer = await get('/', {
        Host: 'shop.example.com',
        'X-Forwarded-Host': 'other.example',
        'Loom21-Store-Host': 'bees.loom21.shop',
      });
      expect(answer.status).toBe(200);
      expect(seen(answer).host).toBe('other.example');
      expect(seen(answer).hostname).toBe('other.example');
      expect(seen(await get('/', { Host: 'shop.example.com:4000' })).host).toBe('shop.example.com');
    });
  });
});
