import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideClientHydration, withEventReplay, withHttpTransferCacheOptions, withIncrementalHydration } from '@angular/platform-browser';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import { routes } from './app.routes';
import { ApiError } from './core/api/api-error';
import { apiInterceptor } from './core/api/api.interceptor';
import { responseStatus, storeRefused } from './core/http-status';
import { StoreConfig } from './core/store/store-config';
import { provideTenant } from './core/tenant/tenant';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideTenant(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled', anchorScrolling: 'enabled' }),
    ),
    provideHttpClient(withFetch(), withInterceptors([apiInterceptor])),
    // GET calls made while the server renders are handed to the browser, so hydration doesn't repeat them.
    provideClientHydration(withEventReplay(), withIncrementalHydration(), withHttpTransferCacheOptions({ includePostRequests: false })),
    // The store (name, currency, Bitcoin settings, look) before the first render. A refusal (storefront disabled, key
    // revoked) shows the unavailable notice; any other failure a "couldn't load" one with a retry. Both are 503.
    provideAppInitializer(() => {
      const setStatus = responseStatus();
      const refused = storeRefused();
      const config = inject(StoreConfig);
      return config.load().catch(e => {
        console.error('Loom21 storefront: GET /store failed', e);
        const { status } = ApiError.from(e);
        config.loadError.set(status >= 400 && status < 500 && status !== 429 ? 'unavailable' : 'failed');
        setStatus(503);
        if (config.loadError() === 'unavailable') refused();
      });
    }),
  ],
};
