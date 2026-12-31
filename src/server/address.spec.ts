import { mkdtempSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { readableAddress } from './address';
import { isAppShell, staticFiles } from './static-files';

describe('readableAddress', () => {
  it('leaves a good address exactly as it is', () => {
    for (const url of ['/', '/c/honey?page=2&sort=name', '/p/%D0%BC%D0%B5%D0%B4', '/search?q=100%25+a%20b&x', '/p/a//b', '/c/x?', '*'])
      expect(readableAddress(url)).toBe(url);
  });

  it('makes a stray or cut-off % readable, in the path and the query', () => {
    expect(readableAddress('/c/100%')).toBe('/c/100%25');
    expect(readableAddress('/c/%D0%BC%20100%')).toBe('/c/%D0%BC%20100%25');
    expect(readableAddress('/%E0%A4%A')).toBe('/%25E0%25A4%25A');
    expect(readableAddress('/p/%D0%BC%D0?v=1')).toBe('/p/%25D0%25BC%25D0?v=1');
    expect(readableAddress('/search?q=50%&sort=name')).toBe('/search?q=50%25&sort=name');
  });

  it('takes . and .. steps away, as a browser does, so an address is what it looks like', () => {
    expect(readableAddress('/cart/%2e%2e/p/x?a=../b')).toBe('/p/x?a=../b');
    expect(readableAddress('/cart/.%2E/p/x')).toBe('/p/x');
    expect(readableAddress('/cart\\..\\p/x')).toBe('/p/x');
    expect(readableAddress('/./c/honey/.')).toBe('/c/honey/');
    expect(readableAddress('/../../')).toBe('/');
    for (const url of ['/p/v1.5', '/p/...', '/.well-known/x', '/p/a..b']) expect(readableAddress(url)).toBe(url);
  });

  it('never leads to another site', () => {
    expect(readableAddress('/x/..//evil.example')).toBe('/evil.example');
    expect(readableAddress('/x/%2e%2e/\\evil.example')).toBe('/evil.example');
    expect(readableAddress('//')).toBe('/');
    expect(readableAddress('///')).toBe('/');
    expect(readableAddress('//[')).toBe('/[');
    expect(readableAddress('//evil.example/%')).toBe('/evil.example/%25');
    expect(readableAddress('/\\evil.example')).toBe('/evil.example');
  });

  it('gives an address it then leaves alone, so a redirect never loops', () => {
    for (const url of ['//', '/c/100%', '/%E0%A4%A', '/p/%D0?a=%&b=%E0', '/x/..//%2e%2e/y%', '/a#/../b', '/\\/x%'])
      expect(readableAddress(readableAddress(url))).toBe(readableAddress(url));
  });
});

describe('the static files', () => {
  it('keeps hashed files and the versioned theme for a year, the rest for a day, and never serves the app shell', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'l21-static-'));
    for (const name of ['main-W4I3R7Y7.js', 'theme-market.css', 'favicon.ico', 'index.csr.html']) writeFileSync(join(dir, name), name);
    const app = express();
    app.use(staticFiles(dir, { 'theme-market': '/theme-market.css?v=0a1b2c3d' }));
    app.use((_req, res) => void res.status(404).send('page'));
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => server.once('listening', () => resolve()));
    const get = (path: string) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`);
    try {
      const cache = async (path: string) => (await get(path)).headers.get('cache-control');
      expect(await cache('/main-W4I3R7Y7.js')).toBe('public, max-age=31536000, immutable');
      expect(await cache('/theme-market.css?v=0a1b2c3d')).toBe('public, max-age=31536000, immutable');
      // Without its version, or with an old one, the address doesn't say which content it is.
      expect(await cache('/theme-market.css')).toContain('max-age=86400');
      expect(await cache('/theme-market.css?v=old')).toContain('max-age=86400');
      expect(await cache('/favicon.ico')).toContain('max-age=86400');
      for (const path of ['/index.csr.html', '/INDEX%2Ecsr.html']) expect((await get(path)).status).toBe(404);
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
    expect(isAppShell('/c/100%')).toBe(false);
  });
});
