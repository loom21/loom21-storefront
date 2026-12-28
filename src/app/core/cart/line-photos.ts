import { Injectable, inject, signal } from '@angular/core';
import { catchError, from, map, mergeMap, of } from 'rxjs';
import { ApiError } from '../api/api-error';
import { StorefrontApi } from '../api/storefront-api';

/** How many photos are asked for at a time. */
const AT_ONCE = 4;

/**
 * The cart lines' photos, which a quote doesn't have: each product is asked for once and kept while the app is open, not
 * for each visit to the cart. The API allows an IP 120 reads a minute, and a full cart has 50 lines. In memory only.
 */
@Injectable({ providedIn: 'root' })
export class LinePhotos {
  private readonly api = inject(StorefrontApi);
  /** Each product's first photo by its id: null when it has none or didn't load, absent while it loads. */
  readonly photos = signal<Record<number, string | null>>({});
  private readonly asked = new Set<number>();
  private readonly failed = new Set<number>();

  /** A new visit to the cart: the photos that didn't load may be asked for again. */
  retryFailed(): void {
    for (const id of this.failed) this.asked.delete(id);
    this.failed.clear();
  }

  /** Asks for those not asked for yet; a cart without them works as well. A variant answers with its own or its group's. */
  load(ids: readonly number[]): void {
    const missing = ids.filter(id => !this.asked.has(id));
    missing.forEach(id => this.asked.add(id));
    // Too many requests: the rest aren't asked for, so the shop's other pages get what is left.
    let refused = false;
    from(missing)
      .pipe(
        mergeMap(id => {
          if (refused) return of({ id, photo: null, failed: true });
          return this.api.product(String(id), { group: false }).pipe(
            map(p => ({ id, photo: p.images[0]?.thumb ?? null, failed: false })),
            catchError(e => {
              if (ApiError.from(e).status === 429) refused = true;
              return of({ id, photo: null, failed: true });
            }),
          );
        }, AT_ONCE),
      )
      .subscribe(({ id, photo, failed }) => {
        if (failed) this.failed.add(id);
        this.photos.update(all => ({ ...all, [id]: photo }));
      });
  }
}
