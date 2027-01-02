import type { Request, Response } from 'express';
import { readEnv } from './env';
import { forwardedGuard, isServerRendered } from './forwarded';

const single = { LOOM21_PUBLISHABLE_KEY: 'l21_pk_live_abc', PUBLIC_BASE_URL: 'https://shop.example.com' };

/** The header names left after the guard, in `headers` and in `rawHeaders`. */
function left(trustProxy: string, names: string[]): [string[], string[]] {
  const req = {
    headers: Object.fromEntries(names.map(name => [name.toLowerCase(), 'x'])),
    rawHeaders: names.flatMap(name => [name, 'x']),
  } as unknown as Request;
  let passed = 0;
  forwardedGuard(readEnv({ ...single, TRUST_PROXY: trustProxy }))(req, {} as Response, () => passed++);
  expect(passed).toBe(1);
  return [Object.keys(req.headers), req.rawHeaders.filter((_, i) => i % 2 === 0)];
}

describe('forwardedGuard', () => {
  const sent = ['Host', 'X-Forwarded-For', 'X-Forwarded-Host', 'X-Forwarded-Server', 'X-Forwarded-Prefix', 'Accept'];

  it('takes every X-Forwarded header off without a trusted proxy', () => {
    expect(left('false', sent)).toEqual([
      ['host', 'accept'],
      ['Host', 'Accept'],
    ]);
  });

  it('behind a proxy keeps only the ones the store reads', () => {
    for (const trust of ['true', '2'])
      expect(left(trust, sent)).toEqual([
        ['host', 'x-forwarded-for', 'x-forwarded-host', 'accept'],
        ['Host', 'X-Forwarded-For', 'X-Forwarded-Host', 'Accept'],
      ]);
  });
});

describe('isServerRendered', () => {
  it("tells a rendered page from Angular's empty client-side one", () => {
    expect(isServerRendered('<body><app-root ng-version="21.2.28" ng-server-context="ssr"><main>…</main></app-root>')).toBe(true);
    expect(isServerRendered('<body><app-root></app-root>')).toBe(false);
    expect(isServerRendered('<app-root></app-root><p>ng-server-context="ssr"</p>')).toBe(false);
  });
});
