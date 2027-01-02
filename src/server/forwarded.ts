import type { RequestHandler } from 'express';
import { dropHeader } from './edge';
import type { StorefrontEnv } from './env';

/**
 * The X-Forwarded-… headers Angular may read, by TRUST_PROXY: none without a proxy. Not X-Forwarded-Prefix: a store is
 * always at the root of its address, and the page cache would share what one visitor's prefix changed.
 */
export function trustedForwardedHeaders(trustProxy: StorefrontEnv['trustProxy']): string[] {
  return trustProxy === false ? [] : ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-port', 'x-forwarded-proto'];
}

/**
 * Takes every other X-Forwarded-… header off the request. Angular answers a request that has one with the empty
 * client-side page (status 200, no content) instead of rendering it, and any visitor or proxy can send one.
 */
export function forwardedGuard(env: StorefrontEnv): RequestHandler {
  const trusted = new Set(trustedForwardedHeaders(env.trustProxy));
  return (req, _res, next) => {
    for (const name of Object.keys(req.headers)) if (name.startsWith('x-forwarded-') && !trusted.has(name)) dropHeader(req, name);
    next();
  };
}

/** Whether Angular rendered this page on the server: it marks the app's element, which the client-side page's isn't. */
export const isServerRendered = (html: string) => /<app-root\b[^>]*\sng-server-context=/.test(html);
