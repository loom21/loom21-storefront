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
  port: number;
  /**
   * THEME_OVERRIDE, local/dev only until the API returns the theme (docs/THEMES_PLAN.md, T1; remove after T2):
   * `8:rosha` serves storefront 8 in the rosha theme where GET /store says "gallery". Hosted mode matches the storefront
   * id from the host lookup; single mode serves one store and doesn't know its id, so its one entry applies.
   */
  themeOverrides: ThemeOverride[];
}

export interface ThemeOverride {
  storefrontId: number;
  theme: string;
}

function trustProxy(value: string | undefined): boolean | number {
  const text = (value ?? '').trim().toLowerCase();
  if (text === 'true') return true;
  const hops = Number(text);
  return text !== '' && Number.isInteger(hops) && hops > 0 ? hops : false;
}

export class EnvError extends Error {}

function themeOverrides(value: string | undefined): ThemeOverride[] {
  const entries = (value ?? '')
    .split(',')
    .map(e => e.trim())
    .filter(Boolean);
  return entries.map(entry => {
    const match = /^(\d+):([a-z0-9-]+)$/.exec(entry);
    if (!match) throw new EnvError(`THEME_OVERRIDE must be storefront id:theme (e.g. 8:rosha), got "${entry}".`);
    return { storefrontId: Number(match[1]), theme: match[2] };
  });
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
    htmlCacheSeconds: Math.max(0, Number(env['HTML_CACHE_SECONDS'] ?? 30) || 0),
    trustProxy: trustProxy(env['TRUST_PROXY']),
    port: Number(env['PORT']) || 4000,
    themeOverrides: themeOverrides(env['THEME_OVERRIDE']),
  };

  if (mode === 'single') {
    if (!result.publishableKey?.startsWith('l21_pk_'))
      throw new EnvError('LOOM21_PUBLISHABLE_KEY is required in single mode (l21_pk_live_…, Settings → Storefronts → Developer).');
    if (!result.publicBaseUrl) throw new EnvError('PUBLIC_BASE_URL is required in single mode, e.g. https://shop.example.com.');
    if (result.themeOverrides.length > 1)
      throw new EnvError('THEME_OVERRIDE takes one entry in single mode (the store server serves one store).');
    if (result.serverSecret && !result.serverSecret.startsWith('l21_ss_'))
      throw new EnvError('LOOM21_SERVER_SECRET must start with l21_ss_ (Settings → Storefronts → Developer → Server secret).');
  } else {
    if (!result.hostSecret) throw new EnvError('LOOM21_HOST_SECRET is required in hosted mode (StorefrontHosting:HostSecret in loom21).');
    if (!result.internalApiBase)
      throw new EnvError("LOOM21_INTERNAL_API_BASE is required in hosted mode: loom21's internal port, e.g. http://loom21-api:8081.");
  }
  return result;
}
