import { DefaultUrlSerializer, type Router } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { storeLink, storeLinkKind } from './store-link';

describe('storeLinkKind', () => {
  it('routes store paths and links https addresses', () => {
    expect(storeLinkKind('/c/sezonni')).toBe('internal');
    expect(storeLinkKind('/search?q=glass')).toBe('internal');
    expect(storeLinkKind('/')).toBe('internal');
    expect(storeLinkKind('https://example.com/a')).toBe('external');
    expect(storeLinkKind('HTTPS://example.com')).toBe('external');
  });

  it('links nothing else', () => {
    for (const href of [
      '',
      null,
      undefined,
      '//evil.example',
      '/\\evil.example',
      'http://x.example',
      'javascript:alert(1)',
      'c/x',
      'https:///x',
    ])
      expect(storeLinkKind(href), String(href)).toBeNull();
  });
});

describe('storeLink', () => {
  const router = { parseUrl: (url: string) => new DefaultUrlSerializer().parse(url) } as Router;

  it('keeps the query of a store path for routerLink', () => {
    const link = storeLink(router, '/search?q=glass');
    expect(link?.kind).toBe('internal');
    expect(link?.kind === 'internal' && link.tree.queryParams).toEqual({ q: 'glass' });
    expect(storeLink(router, 'https://example.com')).toEqual({ kind: 'external', href: 'https://example.com' });
    expect(storeLink(router, 'javascript:alert(1)')).toBeNull();
  });
});
