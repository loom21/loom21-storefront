import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import type { StorefrontEnv } from './env';

/**
 * Hosted mode behind loom21's edge (Cloudflare, deploy/hosted/README.md). Cloudflare's Origin Rule sends every request
 * to the app's Azure address, so the shop's host travels in a header of our own (EDGE_HOST_HEADER, e.g.
 * Loom21-Store-Host), and a shared secret (EDGE_SECRET) shows that the request came through Cloudflare: without it,
 * anyone who reaches the Azure address could name any store's host.
 */

/** Probes never carry the edge's headers: Azure calls them directly. */
const EXEMPT = new Set(['/healthz', '/readyz']);

function firstValue(value: string | string[] | undefined): string {
  const text = Array.isArray(value) ? value[0] : value;
  return (text ?? '').split(',', 1)[0].trim();
}

/** A Host-style value as a bare host name: lower case, without its port or a trailing dot. */
export function hostOnly(value: string): string {
  let host = value.trim().toLowerCase();
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    if (end > 0) host = host.slice(0, end + 1);
  } else {
    host = host.replace(/:\d*$/, '');
  }
  return host.replace(/\.$/, '');
}

/**
 * The host a request's store is looked up by, and the only source of it (the tenant lookup, so canonical URLs,
 * sitemap.xml, robots.txt, the RSS feed and the page cache, which all follow the looked-up store's address).
 * - Hosted mode with EDGE_HOST_HEADER: that header's first value, never Host or X-Forwarded-Host. Missing: "" (no store).
 * - Otherwise, as before: Express's req.hostname (X-Forwarded-Host when TRUST_PROXY trusts it, else Host).
 */
export function resolveRequestHost(req: Request, env: StorefrontEnv): string {
  if (env.mode === 'hosted' && env.edgeHostHeader) return hostOnly(firstValue(req.headers[env.edgeHostHeader]));
  return req.hostname ?? '';
}

const digest = (text: string) => createHash('sha256').update(text, 'utf8').digest();

/** Constant time: compares fixed-length digests, and checks every accepted secret whatever the first answer. */
export function edgeSecretMatches(sent: string | string[] | undefined, secrets: string[]): boolean {
  if (typeof sent !== 'string' || !sent) return false;
  const given = digest(sent);
  let match = false;
  for (const secret of secrets) match = timingSafeEqual(given, digest(secret)) || match;
  return match;
}

/** Takes a header out of a Node request entirely, so nothing later (Angular's Request, a log) can see it. */
export function dropHeader(req: Request, name: string): void {
  delete req.headers[name];
  const raw = req.rawHeaders;
  for (let i = raw.length - 2; i >= 0; i -= 2) if (raw[i].toLowerCase() === name) raw.splice(i, 2);
}

/**
 * Hosted mode's first middleware:
 * - takes the edge secret header off the request (it never reaches Angular, the page cache, a response or a log);
 * - when EDGE_SECRET is set, answers 403 to any request without it, before a tenant lookup (/healthz and /readyz aside);
 * - with EDGE_HOST_HEADER, makes Host the resolved host and drops X-Forwarded-Host, so Angular's request URL and
 *   req.hostname say the same host as resolveRequestHost.
 */
export function edgeGuard(env: StorefrontEnv): RequestHandler {
  return (req, res, next) => {
    const sent = req.headers[env.edgeSecretHeader];
    dropHeader(req, env.edgeSecretHeader);
    if (env.edgeSecrets.length && !EXEMPT.has(req.path) && !edgeSecretMatches(sent, env.edgeSecrets)) {
      res.status(403).setHeader('Cache-Control', 'no-store').type('text/plain').send('Forbidden');
      return;
    }
    if (env.edgeHostHeader) {
      const host = resolveRequestHost(req, env);
      dropHeader(req, 'x-forwarded-host');
      if (host) req.headers.host = host;
    }
    next();
  };
}
