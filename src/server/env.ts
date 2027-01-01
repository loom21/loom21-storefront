/**
 * The store server's settings, from environment variables (.env.example). The only place secrets are read: they go
 * to the server-side API calls through the request context, never into anything sent to a browser.
 */
export type StorefrontMode = 'single' | 'hosted';

export interface StorefrontEnv {
  mode: StorefrontMode;
  /** The Storefront API, e.g. https://app.loom21.com/storefront/v1 (no trailing slash). */
  apiBase: string;
  /** Single mode: the storefront's publishable key. */
  publishableKey: string | null;
  /** Single mode, optional: lets the API count shoppers' IPs instead of this server's. */
  serverSecret: string | null;
  /** Single mode: the store's own address, for canonical URLs and the sitemap. */
  publicBaseUrl: string | null;
  /** Hosted mode (Phase 1b): the platform's secret for the internal host lookup. */
  hostSecret: string | null;
  internalApiBase: string | null;
  htmlCacheSeconds: number;
  /**
   * Behind proxies: true trusts every X-Forwarded-For hop (one proxy you control, like Caddy); a number trusts that many
   * hops from this server (2 behind Cloudflare and Azure's ingress), so a shopper can't fake their IP with their own
   * X-Forwarded-For header. false: the connection's address.
   */
  trustProxy: boolean | number;
  /**
   * Hosted mode: the header (lower case) the edge (Cloudflare) puts the shop's host in, e.g. loom21-store-host. When set,
   * the store is looked up by it, never by Host or X-Forwarded-Host (server/edge.ts). null: the request's host.
   */
  edgeHostHeader: string | null;
  /** Hosted mode: the edge's shared secret, or two while it is being changed. Empty: no check. */
  edgeSecrets: string[];
  /** The header (lower case) the edge sends the secret in. */
  edgeSecretHeader: string;
  /** A demo store's "Create your own store" link (GET /store's isDemo): DEMO_SIGNUP_URL, https://loom21.com/ by default. */
  demoSignupUrl: string;
  port: number;
}

export const DEFAULT_DEMO_SIGNUP_URL = 'https://loom21.com/';

export class EnvError extends Error {}

/** A typo is refused: read as off, every shopper behind the proxy would count as one address in the API's limits. */
function trustProxy(value: string | undefined): boolean | number {
  const text = (value ?? '').trim().toLowerCase();
  if (text === 'true') return true;
  if (text === '' || text === 'false') return false;
  if (!/^\d{1,3}$/.test(text))
    throw new EnvError(`TRUST_PROXY must be true, false or the number of proxies in front (e.g. 2), got "${value?.trim()}".`);
  return Number(text) || false;
}

/** 4000 when not set (or left empty). */
function portNumber(value: string | undefined): number {
  const text = value?.trim();
  if (!text) return 4000;
  const port = Number(text);
  if (!/^\d+$/.test(text) || port < 1 || port > 65535) throw new EnvError(`PORT must be a number from 1 to 65535, got "${text}".`);
  return port;
}

const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/;
/** Headers the edge settings can't name: the ones proxies, Express and the API already give a meaning to. */
const RESERVED_HEADERS =
  /^(host|forwarded|x-forwarded-.*|x-real-ip|cf-connecting-ip|true-client-ip|loom21-(server|host)-secret|loom21-client-ip|loom21-publishable-key)$/;

function headerName(name: string, value: string | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  if (!HEADER_NAME.test(text)) throw new EnvError(`${name} must be a header name (letters, digits and -), got "${text}".`);
  const lower = text.toLowerCase();
  if (RESERVED_HEADERS.test(lower)) throw new EnvError(`${name} can't be ${text}: use a header of our own, e.g. Loom21-Store-Host.`);
  return lower;
}

function edgeSecrets(value: string | undefined): string[] {
  if (!value?.trim()) return [];
  const secrets = value.split(',').map(s => s.trim());
  if (secrets.length > 2) throw new EnvError('EDGE_SECRET takes at most two values: the new one and, while changing it, the old one.');
  if (secrets.some(s => s.length < 16 || !/^[\x21-\x7e]+$/.test(s)))
    throw new EnvError('Each EDGE_SECRET value must be at least 16 printable characters, without spaces.');
  return secrets;
}

const trimSlash = (url: string) => url.replace(/\/+$/, '');

function httpUrl(name: string, value: string | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error();
    return trimSlash(url.toString());
  } catch {
    throw new EnvError(`${name} must be an http(s) address, got "${value}".`);
  }
}

/** A link for shoppers' browsers: http(s), kept as written. */
function linkUrl(name: string, value: string | undefined, fallback: string): string {
  if (!value?.trim()) return fallback;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error();
    return url.toString();
  } catch {
    throw new EnvError(`${name} must be an http(s) address, got "${value}".`);
  }
}

/** How long pages are cached: 30 s when not set (or left empty), 0 = off. A typo is refused, never read as off. */
function cacheSeconds(value: string | undefined): number {
  const text = value?.trim();
  if (!text) return 30;
  const seconds = Number(text);
  if (!Number.isFinite(seconds) || seconds < 0)
    throw new EnvError(`HTML_CACHE_SECONDS must be a number of seconds (0 = off), got "${text}".`);
  return seconds;
}

export function readEnv(env: Record<string, string | undefined> = process.env): StorefrontEnv {
  const mode = (env['STOREFRONT_MODE'] || 'single').trim().toLowerCase();
  if (mode !== 'single' && mode !== 'hosted') throw new EnvError(`STOREFRONT_MODE must be single or hosted, got "${mode}".`);

  const result: StorefrontEnv = {
    mode,
    apiBase: httpUrl('LOOM21_API_BASE', env['LOOM21_API_BASE']) ?? 'https://app.loom21.com/storefront/v1',
    publishableKey: env['LOOM21_PUBLISHABLE_KEY']?.trim() || null,
    serverSecret: env['LOOM21_SERVER_SECRET']?.trim() || null,
    publicBaseUrl: httpUrl('PUBLIC_BASE_URL', env['PUBLIC_BASE_URL']),
    hostSecret: env['LOOM21_HOST_SECRET']?.trim() || null,
    internalApiBase: httpUrl('LOOM21_INTERNAL_API_BASE', env['LOOM21_INTERNAL_API_BASE']),
    htmlCacheSeconds: cacheSeconds(env['HTML_CACHE_SECONDS']),
    trustProxy: trustProxy(env['TRUST_PROXY']),
    edgeHostHeader: headerName('EDGE_HOST_HEADER', env['EDGE_HOST_HEADER']),
    edgeSecrets: edgeSecrets(env['EDGE_SECRET']),
    edgeSecretHeader: headerName('EDGE_SECRET_HEADER', env['EDGE_SECRET_HEADER']) ?? 'loom21-edge-secret',
    demoSignupUrl: linkUrl('DEMO_SIGNUP_URL', env['DEMO_SIGNUP_URL'], DEFAULT_DEMO_SIGNUP_URL),
    port: portNumber(env['PORT']),
  };

  if (mode === 'single') {
    if (!result.publishableKey?.startsWith('l21_pk_'))
      throw new EnvError('LOOM21_PUBLISHABLE_KEY is required in single mode (l21_pk_live_…, Online store → your storefront → Developer).');
    if (!result.publicBaseUrl) throw new EnvError('PUBLIC_BASE_URL is required in single mode, e.g. https://shop.example.com.');
    if (result.serverSecret && !result.serverSecret.startsWith('l21_ss_'))
      throw new EnvError('LOOM21_SERVER_SECRET must start with l21_ss_ (Online store → your storefront → Developer → Server secret).');
    // A self-hosted store has no edge of ours in front: these would only give a false sense of protection.
    if (result.edgeHostHeader || result.edgeSecrets.length)
      throw new EnvError('EDGE_HOST_HEADER and EDGE_SECRET are for hosted mode only (STOREFRONT_MODE=hosted).');
  } else {
    if (!result.hostSecret) throw new EnvError('LOOM21_HOST_SECRET is required in hosted mode (StorefrontHosting:HostSecret in loom21).');
    if (!result.internalApiBase)
      throw new EnvError("LOOM21_INTERNAL_API_BASE is required in hosted mode: loom21's internal port, e.g. http://loom21-api:8081.");
    if (result.edgeHostHeader && result.edgeHostHeader === result.edgeSecretHeader)
      throw new EnvError('EDGE_HOST_HEADER and EDGE_SECRET_HEADER must be different headers.');
  }
  return result;
}

/** Settings that work but leave a door open: logged at start-up, never fatal (staging may need them). */
export function envWarnings(env: StorefrontEnv): string[] {
  if (env.mode === 'hosted' && env.edgeHostHeader && !env.edgeSecrets.length)
    return [
      `EDGE_HOST_HEADER is set but EDGE_SECRET is empty: anyone who reaches this server directly can pick a store with the ${env.edgeHostHeader} header.`,
    ];
  return [];
}
