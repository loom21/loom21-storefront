import { Injectable, inject, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { StoreConfig } from './store-config';

/**
 * A demo store (GET /store's isDemo, loom21 D1/D2): browsing, the cart and quick-add work, but an order can't be placed.
 * Whatever would start one opens the demo dialog (DemoDialogComponent, in the shell) instead: the cart's checkout,
 * opening /checkout, and any API call the API refuses with 409 demo_store (api.interceptor.ts).
 */
@Injectable({ providedIn: 'root' })
export class DemoGate {
  /** The demo dialog is open. */
  readonly open = signal(false);

  show(): void {
    this.open.set(true);
  }

  close(): void {
    this.open.set(false);
  }
}

/**
 * /checkout on a demo store: the demo dialog instead of the checkout. From the cart the navigation just doesn't happen;
 * opened directly (a link, a reload), the page is the cart.
 */
export const demoCheckoutGuard: CanActivateFn = () => {
  if (!inject(StoreConfig).store()?.isDemo) return true;
  inject(DemoGate).show();
  const router = inject(Router);
  return router.navigated ? false : router.createUrlTree(['/cart']);
};
