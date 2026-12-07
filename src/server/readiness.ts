import type { StorefrontEnv } from './env';
import type { TenantResolver } from './tenant-resolver';

/**
 * Whether this server can serve its stores (GET /readyz), for a readiness probe. /healthz stays a liveness check that
 * never calls loom21, so an API outage doesn't get the server restarted; /readyz says whether it is set up right:
 * - single mode: GET /store answers for the publishable key (and the server secret), or answered in the last 5 minutes
 *   (the resolver's cache), so a wrong key, a revoked one or a turned-off storefront shows here;
 * - hosted mode: loom21's internal port answers its ping with this server's host secret (204), and the Storefront API
 *   answers at all.
 * The answer never holds a secret, only which check failed. It is kept for 15 seconds, so probes don't reach loom21 each time.
 */
export interface Readiness {
  ready: boolean;
  checks: Record<string, 'ok' | 'failed'>;
}

const KEEP_MS = 15_000;

export function createReadiness(
  env: StorefrontEnv,
  resolver: TenantResolver,
  fetchFn: typeof fetch = fetch,
  now: () => number = Date.now,
): () => Promise<Readiness> {
  let kept: { value: Readiness; until: number } | null = null;
  let pending: Promise<Readiness> | null = null;

  const answers = async (url: string, init: RequestInit, ok: (status: number) => boolean): Promise<boolean> => {
    try {
      const response = await fetchFn(url, { ...init, signal: AbortSignal.timeout(5000) });
      return ok(response.status);
    } catch {
      return false;
    }
  };

  const check = async (): Promise<Readiness> => {
    const checks: Readiness['checks'] = {};
    if (env.mode === 'single') {
      const store = await resolver.resolve(new URL(env.publicBaseUrl!).hostname).catch(() => null);
      checks['store'] = store ? 'ok' : 'failed';
    } else {
      const ping = await answers(
        `${env.internalApiBase}/internal/ping`,
        { headers: { 'Loom21-Host-Secret': env.hostSecret! } },
        s => s === 204,
      );
      checks['hostLookup'] = ping ? 'ok' : 'failed';
      // Any answer below 500 (without a key it is 401) means the API is there for the pages' catalog calls.
      const api = await answers(`${env.apiBase}/store`, { headers: { Accept: 'application/json' } }, s => s < 500);
      checks['api'] = api ? 'ok' : 'failed';
    }
    return { ready: Object.values(checks).every(c => c === 'ok'), checks };
  };

  return () => {
    if (kept && kept.until > now()) return Promise.resolve(kept.value);
    pending ??= check()
      .then(value => {
        kept = { value, until: now() + KEEP_MS };
        return value;
      })
      .finally(() => (pending = null));
    return pending;
  };
}
