import type { Router, UrlTree } from '@angular/router';

/**
 * A merchant's link (GET /store's heroLink and spotlights): a path in the store ("/c/sezonni", "/search?q=glass") goes
 * through the router; an https:// address is a plain link that opens in the same tab. Anything else (http:, "//host",
 * "javascript:") isn't linked: the API refuses those, and the store doesn't trust it to.
 */
export type StoreLink = { kind: 'internal'; href: string; tree: UrlTree } | { kind: 'external'; href: string };

export function storeLinkKind(href: string | null | undefined): 'internal' | 'external' | null {
  if (!href) return null;
  if (/^\/(?![/\\])/.test(href)) return 'internal';
  if (/^https:\/\/[^/\s]/i.test(href)) return 'external';
  return null;
}

export function storeLink(router: Router, href: string | null | undefined): StoreLink | null {
  const kind = storeLinkKind(href);
  if (!kind || !href) return null;
  return kind === 'internal' ? { kind, href, tree: router.parseUrl(href) } : { kind, href };
}
