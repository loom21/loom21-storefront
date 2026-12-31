import { RESPONSE_INIT, inject } from '@angular/core';

/** The header a page tells the store server with that loom21 refused the store (server.ts takes it off). */
export const STORE_REFUSED_HEADER = 'x-loom21-store-refused';

/** Marks the server-rendered page as refused: the store is turned off, so no older copy of its pages may be shown. */
export function storeRefused(): () => void {
  const init = inject(RESPONSE_INIT, { optional: true });
  return () => {
    if (!init) return;
    const headers = new Headers(init.headers);
    headers.set(STORE_REFUSED_HEADER, '1');
    init.headers = headers;
  };
}

/**
 * Sets the server-rendered page's HTTP status (404 for an unknown product, so search engines drop it). Call it in an
 * injection context; in the browser it does nothing.
 */
export function responseStatus(): (status: number) => void {
  const init = inject(RESPONSE_INIT, { optional: true });
  return status => {
    if (init) init.status = status;
  };
}
