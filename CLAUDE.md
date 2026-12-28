# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

An open-source Angular 21 storefront rendered on the server (Express + `@angular/ssr`) for Loom21 merchants. It talks to Loom21 **only** through the public Storefront API (`/storefront/v1`). It has no database and no cookies. The browser keeps the cart (product ids and quantities, and the buyer's promo code beside it, localStorage) and, for the tab only (sessionStorage), the open checkout and the last finished order for its confirmation page (`CheckoutStore`: the checkout token, the product ids and quantities it holds, the payment, the order number, the masked email the API gives, the receipt link, the promo code with its discount and the product ids and quantities bought); nothing else. The README covers environment variables, pages and deployment.

## Commands

```bash
npm ci                     # uses legacy-peer-deps (.npmrc) on purpose: Vitest 4 vs Vite's optional Vitest 5 peer
npm start                  # ng serve with live reload (set LOOM21_* env vars in the shell)
npm run build              # production build → dist/loom21-storefront/{browser,server}
npm run serve              # run the built server (reads .env if present), port 4000
npm run lint               # tsc (app + spec), scripts/check-i18n.mjs, prettier --check
npm run format             # prettier --write
npm test                   # scripts/check-themes.mjs (theme contract), then Vitest unit tests via @angular/build:unit-test
npx ng test --watch=false --include src/server/server.spec.ts   # one unit test file
npm run build && npm run e2e                                    # Playwright; needs a fresh build
npx playwright test e2e/journal.spec.ts -g "some test name"     # one e2e test
npm run mock-api           # fake API at http://localhost:5179/storefront/v1 (key l21_pk_live_test)
npm run api:fetch && npm run api:types   # refresh openapi/storefront-v1.json and src/app/core/api/schema.d.ts
```

To run locally against the mock: `npm run mock-api`, then `LOOM21_API_BASE=http://localhost:5179/storefront/v1 LOOM21_PUBLISHABLE_KEY=l21_pk_live_test LOOM21_SERVER_SECRET=l21_ss_test PUBLIC_BASE_URL=http://localhost:4000 npm run serve`.

CI (`.github/workflows/ci.yml`) runs lint, unit tests, build, e2e, and then Lighthouse on the default and gallery themes and on the market store (home, and a collection of 48).

Prettier settings: print width 140, single quotes, `arrowParens: avoid`.

## Rules

- Never put the server secret or host secret in anything the browser gets (`Tenant` must stay public; tests check it).
- Never trust a price from the cart: totals come from the API's quote.
- Merchant Markdown only through `MarkdownPipe` (raw HTML escaped, images `https:` or relative only).
- No cookies, no analytics, no third-party scripts, fonts or requests. Fonts are self-hosted in `public/fonts`.
- Default-theme stores must look and behave as before; theme changes go in `src/themes/<id>/` (its `theme.scss`, manifest
  switches or slot components), never into another theme's or the base stylesheet.
- Every text in both `src/app/core/i18n/en.json` and `bg.json` (`npm run lint` checks).
- API types in `src/app/core/api/types.ts` follow the OpenAPI (`npm run api:fetch && npm run api:types`); `schema-check` fails
  the build otherwise. The backend is `C:\Code\temp\loom21` (branch `artist-site`).
- Before finishing: `npm run lint`, `npm test`, `npm run build`, `npm run e2e`.
- Plans are kept private in the loom21 repo's `docs/` (not in this public repo): `artist-website-plan.md`, `artist-website-journal-contact-plan.md`, `THEMES_PLAN.md`, `SPOTLIGHT_PLAN.md`, `DESIGN_PASS_PLAN.md`, `SIGNATURE_PLAN.md`. Code comments cite them as `loom21 docs/<file>`. Don't add plans to this repo.
- Local run on Windows: `node --env-file-if-exists=.env dist/loom21-storefront/server/server.mjs`, with
  `NODE_TLS_REJECT_UNAUTHORIZED=0` in that window for the dev API's certificate (dev only).

## Architecture

**Server (`src/server.ts`, `src/server/`).** `createStoreServer` builds the Express app. It serves `/healthz` (liveness), `/readyz` (readiness, `server/readiness.ts`), `/robots.txt`, `/sitemap.xml` and `/journal/rss.xml` itself, plus the `/contact` and `/commissions` redirects (which keep their query string), then static files (`server/static-files.ts`: a year only for hashed files and versioned theme stylesheets, a day for the rest), then Angular rendering. An address the pages can't read (`//`, `/c/100%`) is first redirected to its readable form (`server/address.ts`). For each request: 0. Hosted mode: `edgeGuard` (`edge.ts`) takes the edge secret header off every request and, with `EDGE_SECRET`, answers 403 without it (`/healthz`, `/readyz` aside). The host comes only from `resolveRequestHost` (`EDGE_HOST_HEADER` when set, else `req.hostname`); never read `req.hostname` or `Host` for the store elsewhere.

1. `TenantResolver` (`tenant-resolver.ts`) maps the host to a store. In `single` mode the store comes from the env key. In `hosted` mode (`STOREFRONT_MODE=hosted`) it is looked up through Loom21's internal endpoint with `LOOM21_HOST_SECRET` and cached for 5 minutes. With no store, the response is 503 in single mode or 404 in hosted mode.
2. A `ServerRequestContext` (tenant, client IP, server secret) goes to `AngularNodeAppEngine.handle` as the request context.
3. `withTenant` (`tenant-tag.ts`) injects the **public** tenant into every HTML page as `<script id="l21-tenant">`.
4. `HtmlCache` caches catalog HTML per tenant and store address (`baseUrl`) for `HTML_CACHE_SECONDS`.
5. Demo stores (`GET /store`'s `isDemo`, D2; `server/demo.ts`, `DemoStores` asks GET /store, cached a minute per store): their pages get `<script id="l21-demo">` (the `DEMO_SIGNUP_URL` link) and `X-Robots-Tag: noindex, nofollow`, `robots.txt` is `Disallow: /`, the sitemap is empty. In the app, `isDemo` shows `DemoBannerComponent` above the header and `DemoDialogComponent`, which `DemoGate` (`core/store/demo.ts`) opens instead of a checkout: `demoCheckoutGuard` on `/checkout`, and `api.interceptor.ts` for any 409 `demo_store`. Stores without `isDemo` render exactly as before.

**Tenant (`src/app/core/tenant/tenant.ts`).** `TENANT` comes from the request context on the server and from the `l21-tenant` script tag in the browser. One build serves many stores in different languages. `Tenant` must stay public: never add the server secret or the host secret to it. `publicTenant()` whitelists its fields.

**API layer (`src/app/core/api/`).** `StorefrontApi` is the only HTTP client. `api.interceptor.ts` adds the key, and on the server it also adds the server secret and `Loom21-Client-IP`. `types.ts` holds the hand-written models. `schema-check.ts` is a compile-time assertion that each model has exactly the keys of its generated `schema.d.ts` type. When the API changes, run `api:fetch` and `api:types`, then update `types.ts` and add an assertion for each new model there.

**App state.** `StoreConfig` loads `GET /store` and `GET /pages` before the first render. It sets `--accent` and `data-theme` on `<html>` on the server too. `CartStore` holds only ids and quantities in localStorage under a key for each store, and the promo code under `l21:promo:{tenant}` (gone with the cart). Every price and total comes from the API's quote (`POST /quotes`), never from the cart. A quote prices the quantity it was asked for and gives the most in `maxQuantity` (0 = sold out, the line stays): the cart and checkout pages bring the cart down with `CartStore.reconcile` and say so (`cartWarnings`). A quote has no photos, so the cart page asks for each line's product, once while the app is open (`LinePhotos`: the API allows an IP 120 reads a minute). Pay waits while a quote is on its way. The API counts what the buyer's own open checkout holds as unavailable, so the pages ask through `CheckoutStore.quote`, which gives it back (`withHeld`), never `StorefrontApi.quote`; the product page adds `CheckoutStore.heldOf` to its most.

**Add to cart (`product.page.ts`).** The main button is confirmed by `AddedBoxComponent` under it (what was added, View cart, Continue shopping to the collection), the phone buy bar by a toast above the bar (the box is out of sight), and both buttons say "✓ Added" for 2 seconds. Every add makes a new box, so a repeat is seen and announced.

**Promo codes (`src/app/shared/promo-code.component.ts`, `loom21 docs/loom21-storefront-promo-codes-plan.md` §6).** One field for the cart and checkout; every quote is asked with the kept code, and `promoView` (`core/cart/promo.ts`) says where it stands (pending, applied, refused). Each unknown code sent takes one of the IP's 10 wrong tries per 10 minutes, so: the pages call `CartStore.settlePromo(quote)` first thing when a quote arrives (before anything can change the cart and ask again), which lets go of an unknown code (`promo_invalid`) or `promo_rate_limited` at once; the code is stored (and so seen by other tabs) only once a quote knew it. A known code that doesn't apply stays with its reason. The order sends the code its quote applied, or a kept code no quote answered for (a failed quote never locks paying online: the pay page shows the total first; cash on delivery is placed for good by the click, so it asks for the quote again instead), never a refused one; a 422 `promo_invalid` (the per-buyer limit, checked with the email) shows its `reason`. `CheckoutStore` drives payment, polling every 2 seconds and honouring `Retry-After`.

**Rendering modes (`app.routes.server.ts`).** Catalog, product, pages and journal pages render on the server for each request. Cart and checkout render in the browser only. Nothing is prerendered.

**Features (`src/app/features/*`).** Lazily loaded standalone page components. Shared UI is in `src/app/shared/`. The merchant's Markdown must be rendered only through `MarkdownPipe`, which escapes raw HTML and allows images only from `https:` or relative URLs.

**Variants (`src/app/core/variants.ts`, `loom21 docs/loom21-variants-plan.md` §7).** A product with `variants` is a group: one tile ("from" with `priceFrom`, never quick-add) and one page with `VariantPickerComponent`. `ProductPage.product()` is what the page shows and sells (the picked variant's id, price, stock, code and photos in the group's place); `base()` is the group as the API gave it. The cart takes the variant's id, never the group's (`variant_required`). The pick is `?v=` in the address; the canonical URL has no `?v=`. `/p/{variantId}` opens the group with it picked: `StorefrontApi.product` asks for `view=group` (without it the API answers with the variant alone, for Buy buttons).

**Message forms (`src/app/shared/message-form.component.ts`).** The commission form is built from GET /store's `forms.commissionQuestions`: labels shown as text, in that order, and answers sent as the option's text. Store-specific wording belongs in a question's help line, never in i18n.

**i18n.** Texts are chosen at runtime from `src/app/core/i18n/{en,bg}.json` with the `t` pipe or `I18n.t()`. Both files must have the same keys and no empty values, and `npm run lint` fails otherwise. Add every new text key to both files.

**Themes (`loom21 docs/THEMES_PLAN.md`).** `src/styles.scss` is the base every store loads (default tokens on `:root`, default rules). Each theme is `src/themes/<id>/`: `manifest.ts` (layout switches, settings, defaults, lazy slot components), `theme.scss` (tokens and rules under `:root:where([data-theme='<id>'])`, the same specificity as `[data-theme]`), assets in `public/themes/<id>/`. `registry.ts` has `THEMES` and `resolveTheme` (follows `extends`, renders values not built yet as their fallback). The themes: `default`, `gallery` and `market` public, `rosha` private. `market` (`loom21 docs/MARKET_PLAN.md`) is the default family's markup with every market switch on (compact-search, collections-grid, bordered cards, quick-add, filters sidebar with 24/48 per page, the `available` home grid, the phone buy bar `.buybar`); its settings `gridDensity` (the grid switch's density) and `showSatsInGrid` (that switch) are applied by `resolveTheme`, `tileRatio` as `data-tile-ratio`, its accent roles as the gallery's (`galleryAccentRoles`). These and `default`'s own (`defaultAccentRoles`), both in `core/store/accent.ts`, keep any accent readable at 4.5:1: light or black text on buttons, links a shade darker or lighter where needed. `rosha` extends `gallery`: `gallery/_gallery.scss` holds the gallery's fonts and rules as mixins, compiled under each theme's root. angular.json builds each `theme.scss` as `theme-<id>.css` with `inject: false` (unhashed; `src/server/theme-styles.ts` versions it by content). `StoreConfig.load` resolves the theme with GET /store's `themeSettings` (`resolveTheme` checks each value; `cardStyle` is the card switch), loads its slot components, sets `data-theme`, the settings as `data-fonts`/`data-scheme`/`data-tile-ratio`/`data-card`/`data-paper` (`themeAttributes`) and the accent as CSS variables, and links the stylesheet into `<head>` on the server (beasties inlines its critical part); a client-rendered page links it in the browser from the `l21-themes` tag. Templates use `StoreConfig.layout()` for switches (the default family's product grids use `StoreConfig.gridClass()`: the grid switch's columns in every theme but default), `<app-slot name="…">` for slots, and `StoreConfig.gallery()` (theme is gallery or extends it) for the gallery family's own markup. Dark rules are guarded by `:not([data-scheme='light'])` (gallery: the `dark` mixin), so colorScheme light drops them. Font faces are in `src/themes/_fonts.scss` (downloaded only when used). Theme preview: `?preview=<token>` goes to GET /store (server and browser); `StoreConfig.preview()` shows the "Preview" label and makes SeoService noindex, `previewExpired()` a notice for that page view; the server never caches a `?preview=` page (`isPreview`). `scripts/check-themes.mjs` checks the token contract and contrast, and that the theme ids are the OpenAPI enum. Component styles have a production budget of 4 kB (warning) and 8 kB (error).

## Tests

- Unit tests are `*.spec.ts` files under `src/`. `src/server/server.spec.ts` tests the Express server with an injected resolver and `fetchFn`.
- E2E tests (`e2e/*.spec.ts`) run against the **built** server and `e2e/mock-api.mjs`. Playwright starts the mock (5179) and eight stores (the one hosted behind the edge on 4105 is `e2e/edge.spec.ts`'s: `Loom21-Store-Host`, `Loom21-Edge-Secret`, 30 s cache), the others being: English on 4100 (no cache), Bulgarian on 4101 (30 s cache), hosted mode on 4102 (`bees.localhost`, `pchelin.localhost`, `rosha.localhost` (key `l21_pk_live_rosha`, the API says rosha), `gallery.localhost`, `market.localhost`), the artist's store in rosha on 4103 (`l21_pk_live_rosha`), the same store in plain gallery on 4104 (`l21_pk_live_gallery`) and the market store on 4106 (`l21_pk_live_market`: the bee shop's catalogue with 120 products, brands and filters on, the mock's own photos; mock config `market` changes its setup), which `e2e/market.spec.ts` covers, and the same store as a demo store on 4107 (`l21_pk_live_demo`: `isDemo`, 409 `demo_store` on checkouts, payments and messages, `DEMO_SIGNUP_URL` set), which `e2e/demo.spec.ts` covers. `e2e/variants.spec.ts` covers products with variants in all four themes (mock config `variants`). `e2e/usability.spec.ts` covers the cart's photos and quantity note, checkout's error descriptions and changed delivery, and the ways on from an empty search or a sold-out product. `e2e/promo.spec.ts` covers promo codes in all four themes and each refusal (the mock's `PROMO_CODES`; mock config `promoCodes`, `promoRateLimited`). `e2e/themes.spec.ts` covers theme settings and previews (mock config `themeSettings`, `previews`). `e2e/contrast.spec.ts` measures the cart's and checkout's buttons in light and dark mode in the gallery family and market, and every text on four pages with a light, a middle and a dark accent. `e2e/blocks.spec.ts` covers the market theme's building blocks (compact-search header, collections grid, bordered card, grid columns) on the bee shop in market (mock config `theme: 'market'`, `extraProducts`, `categoryPictures`); `e2e/filters.spec.ts` the filters sidebar, its phone sheet and quick-add the same way (mock config `showBrands`, `filterableFields`). Workers = 1. `e2e/visual.spec.ts` is an opt-in pixel check (`VISUAL=1`, exact: no pixel may differ). Its baselines in `e2e/visual.spec.ts-snapshots/` are per OS (the committed ones are `-win32`; elsewhere record your own with `--update-snapshots` before a change); accept an intended change with `--update-snapshots=changed`. To control the mock from tests, use its `/__test/*` endpoints (`reset`, `config`, `pay`, `log`, `messages`, `forget`), which are documented at the top of `mock-api.mjs`. When you add an API field or endpoint, update the mock as well.
- The tests check that the server secret never appears in pages or scripts.

## Context

The `artist-site` branch adds artist-website features (gallery theme, journal, contact/commission forms) in phases (P4, P8b, P9b…). The plans are in the loom21 repo (`docs/artist-website-plan.md`, `docs/artist-website-journal-contact-plan.md`), and the matching backend is the separate `loom21` repo.
