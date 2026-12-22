import { HttpErrorResponse } from '@angular/common/http';

/** The API's problem details (application/problem+json) as the store switches on them. */
export interface Problem {
  status?: number;
  code?: string;
  detail?: string;
  errors?: Record<string, string[]>;
  lines?: { productId: number; requested: number; available: number }[];
  /** 422 variant_required: the items that are groups of variants. */
  productIds?: number[];
  /** 422 cod_not_available: why (CodReason). */
  reason?: string;
}

/** A failed API call: `code` is the API's stable code, or "network" / "unknown". */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly problem: Problem | null,
    /** Seconds to wait before trying again (a 429's Retry-After). */
    readonly retryAfter: number | null = null,
  ) {
    super(problem?.detail ?? code);
    this.name = 'ApiError';
  }

  static from(error: unknown): ApiError {
    if (error instanceof ApiError) return error;
    if (error instanceof HttpErrorResponse) {
      if (error.status === 0) return new ApiError(0, 'network', null);
      const problem = typeof error.error === 'object' && error.error ? (error.error as Problem) : null;
      const code = problem?.code ?? (error.status === 404 ? 'not_found' : error.status === 429 ? 'rate_limited' : 'unknown');
      return new ApiError(error.status, code, problem, Number(error.headers?.get('Retry-After')) || null);
    }
    return new ApiError(0, 'unknown', null);
  }
}

/**
 * What a page shows when loading its data failed. Only the API's 404 means the page doesn't exist. Anything else
 * (a refused origin, a 5xx, no connection) is a page that couldn't load, so it isn't reported as "Page not found".
 * The API's reason goes to the console for the developer.
 */
export function loadFailure(error: unknown): { kind: 'missing' } | { kind: 'failed' } {
  const e = ApiError.from(error);
  if (e.status === 404) return { kind: 'missing' };
  console.error(`Loom21 Storefront API: ${e.status || ''} ${e.code}${e.problem?.detail ? ` (${e.problem.detail})` : ''}`.trim());
  return { kind: 'failed' };
}

/** The codes the store has a buyer-facing text for (i18n key "error.<code>"). */
export const KNOWN_ERRORS = [
  'insufficient_stock',
  'storefront_unavailable',
  'checkout_expired',
  'checkout_paid',
  'checkout_not_awaiting',
  'cod_not_available',
  'rate_limited',
  'validation_failed',
  'not_found',
  'too_many_open_checkouts',
  'reservation_limit',
  'too_many_payment_attempts',
  'payment_method_unavailable',
  'payment_provider_error',
  'form_unavailable',
  'demo_store',
  'delivery_invalid',
  'name_required',
  'phone_required',
  'network',
] as const;
