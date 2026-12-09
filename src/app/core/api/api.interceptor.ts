import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { InjectionToken, inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { DemoGate } from '../store/demo';
import { TENANT } from '../tenant/tenant';

/** Headers only the server adds to its API calls (app.config.server.ts). Not provided in the browser. */
export const SERVER_API_HEADERS = new InjectionToken<Record<string, string>>('SERVER_API_HEADERS');

/**
 * Every call to the Storefront API carries the store's publishable key. On the server, also the server secret and the
 * shopper's IP (Loom21-Server-Secret, Loom21-Client-IP), so the API's per-IP limits count shoppers, not this server.
 * A 409 demo_store (a demo store refusing an order, a payment or a message, loom21 D1) opens the demo dialog, wherever
 * it came from; the caller still gets the error, which reads as the demo text (error.demo_store).
 */
export const apiInterceptor: HttpInterceptorFn = (req, next) => {
  const tenant = inject(TENANT);
  if (!req.url.startsWith(tenant.apiBase)) return next(req);
  const serverHeaders = inject(SERVER_API_HEADERS, { optional: true }) ?? {};
  const demo = inject(DemoGate);
  return next(req.clone({ setHeaders: { 'Loom21-Publishable-Key': tenant.publishableKey, ...serverHeaders } })).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 409 && (error.error as { code?: string } | null)?.code === 'demo_store')
        demo.show();
      return throwError(() => error);
    }),
  );
};
