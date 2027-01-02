# Loom21 Storefront

An open-source online store for [Loom21](https://loom21.com) merchants: home, categories, product pages, search, cart, and checkout with **Bitcoin (Lightning and on-chain) and card**. It is an Angular app rendered on the server, and it talks to Loom21 **only through the public [Storefront API](https://app.loom21.com/storefront/v1/openapi.json)**, the same API anyone gets.

- **Own your money:** every payment goes to the merchant's own processor (their Lightning wallet, BTCPay Server, Stripe).
- **Own your data:** the store keeps nothing. Products, stock, orders and customers live in Loom21, which exports them.
- **Own your integrations:** MIT licensed, on a public API. Don't like it? Fork it.

No cookies, no analytics, no third-party scripts or fonts. The browser keeps only what the shop needs to work, so there is no consent banner to show:

- until it is ordered or emptied: the cart (product ids and quantities) and the promo code typed for it;
- for that tab only, until it is closed: the open checkout with its payment, and the last order for its confirmation page (its number, the buyer's email with most of it hidden, the receipt link, and the promo code with its discount).

If your privacy page says what the store keeps, list both.

## Quick start with Docker

1. In Loom21, open **Online store** in the main menu and create a storefront (or open yours):
   - **Developer → Publishable key**: copy it.
   - **Developer → Server secret → Generate**: copy it now; it is shown once.
   - **Developer → Allowed websites**: add your store's address, e.g. `https://shop.example.com`. The cart and checkout call the API from the shopper's browser, so without it they can't load.
   - Publish some products (Products → Storefront tab, or tick them and Publish).
2. Copy `.env.example` to `.env` and fill it in.
3. Copy `docker-compose.example.yml` to `docker-compose.yml`, and put your domain in `deploy/single/Caddyfile`.
4. Point your domain's DNS at the server and run `docker compose up -d`. Caddy gets the HTTPS certificate by itself.

Or without Compose: `docker run --env-file .env -p 4000:4000 --stop-timeout 10 ghcr.io/loom21/loom21-storefront`, behind your own proxy. The stop timeout gives the store time to finish the pages in progress when it is stopped.

## Settings (environment variables)

| Variable                 | Default                                |                                                                                                                                                                                                                                                             |
| ------------------------ | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `STOREFRONT_MODE`        | `single`                               | One store from the key below. `hosted` is loom21's own multi-store deployment (below).                                                                                                                                                                      |
| `LOOM21_API_BASE`        | `https://app.loom21.com/storefront/v1` | The Storefront API.                                                                                                                                                                                                                                         |
| `LOOM21_PUBLISHABLE_KEY` | required                               | `l21_pk_live_…` from the storefront's Developer tab. Public by design: browsers send it.                                                                                                                                                                    |
| `LOOM21_SERVER_SECRET`   | strongly recommended                   | `l21_ss_…`. **Server only, never sent to a browser.** See below.                                                                                                                                                                                            |
| `PUBLIC_BASE_URL`        | required                               | Your store's address, for canonical URLs and `sitemap.xml`.                                                                                                                                                                                                 |
| `HTML_CACHE_SECONDS`     | `30`                                   | How long catalog pages are cached in memory (0 = off).                                                                                                                                                                                                      |
| `TRUST_PROXY`            | `false`                                | Behind proxies, so the shopper's IP comes from `X-Forwarded-For`: `true` behind one proxy you control (Caddy), or the number of proxies in front (`2` behind Cloudflare and Azure's ingress), so a shopper can't fake their IP. Any other value is refused. |
| `PORT`                   | `4000`                                 |                                                                                                                                                                                                                                                             |
| `DEMO_SIGNUP_URL`        | `https://loom21.com/`                  | Demo stores only (`isDemo` in `GET /store`): where "Create your own store" in the demo banner and dialog leads.                                                                                                                                             |
| `EDGE_HOST_HEADER`       | empty                                  | Hosted mode only. The header loom21's edge (Cloudflare) puts the shop's host in, e.g. `Loom21-Store-Host`. When set, the store is looked up by it only (first value, lower case, without a port), never by `Host` or `X-Forwarded-Host`.                    |
| `EDGE_SECRET`            | empty                                  | Hosted mode only. The secret the edge adds to every request; any other request gets 403 before a store is looked up (`/healthz` and `/readyz` aside). Two comma-separated values while changing it. It never reaches the pages, the logs or the page cache. |
| `EDGE_SECRET_HEADER`     | `Loom21-Edge-Secret`                   | Hosted mode only. The header `EDGE_SECRET` comes in.                                                                                                                                                                                                        |

**Why the server secret.** The store renders its pages on your server, so every catalog request reaches the API from your server's IP, and the API's per-IP limit (120 reads a minute) would throttle your whole store as if it were one shopper. With the secret, the server also sends each shopper's IP (`Loom21-Client-IP`), and the API counts shoppers instead. The API refuses a wrong secret (401 `invalid_server_secret`), so a typo shows up at once. Browsers never see it: it isn't in the pages or the scripts (the tests check), and the API doesn't let a browser send it.

## Pages

| Address                                                       | Rendered |                                                                                                                                                                                             |
| ------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                                           | server   | The store, its categories, the 12 newest products                                                                                                                                           |
| `/c/:slug`                                                    | server   | A category, 24 a page, sortable                                                                                                                                                             |
| `/p/:slug`                                                    | server   | A product, with JSON-LD; a real 404 when it isn't published. With variants (size, colour…): option pickers, the picked one in `?v=`                                                         |
| `/search?q=`                                                  | server   | Search (no text: every product). Not indexed.                                                                                                                                               |
| `/pages/:type`                                                | server   | About, terms, privacy, returns, shipping, seller details: written in Loom21 (Online store → Pages)                                                                                          |
| `/journal?page=`                                              | server   | The journal: published posts, newest first, 12 a page; linked in the header once there is one (Online store → Journal)                                                                      |
| `/journal/:slug`                                              | server   | A post, with Article JSON-LD, the works in it and share links (plain links, no scripts); a real 404 for a draft                                                                             |
| `/cart`, `/checkout`, `/checkout/pay`, `/checkout/complete`   | browser  | Not indexed                                                                                                                                                                                 |
| `/cart/restore?t=`                                            | browser  | A checkout reminder email's cart link: fills the cart with the order's products (asking first if the cart holds something else), then opens `/cart`, priced afresh. Not indexed.            |
| `/sitemap.xml`, `/robots.txt`, `/journal/rss.xml`, `/healthz` | server   | The sitemap lists the journal's posts; the RSS feed has the 20 newest                                                                                                                       |
| `/readyz`                                                     | server   | Readiness: 200 when the store's key works (hosted mode: the host secret and loom21's internal port), else 503, with which check failed. `/healthz` is liveness only and never calls loom21. |

Prices are the server's: the cart holds only ids and quantities, and every total comes from the API's quote, so a stale cart can't show a wrong price. Product pages show prices with VAT, in fiat, sats or both as the merchant's Bitcoin settings say; the cart and checkout list them before VAT (and say so), with the VAT on its own line; the delivery and cash-on-delivery options and the confirmation page's discount include it, marked "incl. VAT". Availability on a product page is as of when the page was rendered (up to `HTML_CACHE_SECONDS` old); the quote and the checkout always check again.

The footer carries a small "Powered by Loom21" link on every store, whatever the merchant's plan (the API's `showPoweredBy`).

Paying works like the [Buy button](https://github.com/loom21/loom21-buy-button): a Lightning invoice as a QR code with "Open in wallet", an on-chain address as a QR code, or the card payment page in a new tab. The page checks every 2 seconds until the order is paid, and survives a reload.

When things go wrong:

- **A Lightning invoice runs out before the order does:** the shopper chooses how to pay again and gets a new invoice for the same order.
- **The payment can't be opened** (the merchant's payment provider refused it): the order is already made, so the pay page says why and offers the methods again; trying again never makes a second order.
- **The shopper goes back and checks out again:** the first order is cancelled, so its stock isn't held twice.
- **Too many status checks (429):** the next check waits for the answer's `Retry-After`. A checkout the API no longer knows (404) ends the wait.
- **Addresses from the API** (the card pay page, the receipt) are opened only when they are `http(s)`.

A storefront that is turned off (or whose key was revoked) gets a neutral "isn't taking orders" page with status 503.

## Hosted mode

loom21 runs this same code for every merchant (`STOREFRONT_MODE=hosted`): one deployment, the store chosen by the request's host, on `{label}.loom21.shop` and on custom domains merchants verify in Online store → Domains. The host is looked up through loom21's internal endpoint with a platform secret (`LOOM21_HOST_SECRET`, `LOOM21_INTERNAL_API_BASE`), cached for 5 minutes. How it's deployed: [deploy/hosted/README.md](deploy/hosted/README.md).

## Run it locally

Against the mock API in this repo (no Loom21 account needed):

```bash
npm ci
npm run build
npm run mock-api &           # http://localhost:5179/storefront/v1, key l21_pk_live_test
LOOM21_API_BASE=http://localhost:5179/storefront/v1 LOOM21_PUBLISHABLE_KEY=l21_pk_live_test \
  LOOM21_SERVER_SECRET=l21_ss_test PUBLIC_BASE_URL=http://localhost:4000 npm run serve
```

Against your own Loom21 (a dev API on your machine works too): put its values in `.env` and run `npm run build && npm run serve`. Add `http://localhost:4000` to the storefront's Allowed websites.

For development with live reload: `npm start`, with the same variables set in your shell.

## Tests

- `npm run lint`: types, the English and Bulgarian texts have the same keys, formatting.
- `npm test`: unit tests (Vitest).
- `npm run build && npm run e2e`: Playwright against the mock API. It starts the mock and eight store servers: English on 4100, Bulgarian on 4101, hosted mode on 4102 (stores at `bees.localhost:4102`, `pchelin.localhost:4102`, `rosha.localhost:4102`, `gallery.localhost:4102`, `market.localhost:4102`), the artist's store in the rosha theme on 4103 and the same store in plain gallery on 4104, a catalogue shop in the market theme on 4106 (120 products, brands and filters), a hosted store behind the edge on 4105 (`Loom21-Store-Host` and `Loom21-Edge-Secret`, for `e2e/edge.spec.ts`), and the market store as a demo store on 4107 (`isDemo`, for `e2e/demo.spec.ts`).
- `npm run lighthouse`: performance, SEO and accessibility of the home and product pages (4100, 4103) and the market store's home and a 48-product collection (4106), with the mock and those three stores running (as CI starts them).

## The API's types

`src/app/core/api/types.ts` has the API's models. They are checked against the API's OpenAPI document at build time (`schema-check.ts`): when the API adds or drops a field, the build fails until the types follow.

```bash
LOOM21_API_BASE=https://app.loom21.com/storefront/v1 npm run api:fetch
npm run api:types
```

## Fork it, theme it

- **Colours and spacing:** the tokens at the top of `src/styles.scss`. The merchant's accent colour (Online store → Look & SEO → Theme settings) overrides `--accent`.
- **Themes**: each theme is a folder in `src/themes/<id>/`: `manifest.ts` (its layout switches, settings, defaults and slot components), `theme.scss` (its tokens and rules under `:root[data-theme='<id>']`, light and dark) and optional slot components; its images are in `public/themes/<id>/`. `src/themes/registry.ts` resolves a store's theme, following `extends`. The store's theme (Look & SEO, `theme` in `GET /store`) is set as `data-theme` on `<html>` while the server renders, and the server links that theme's stylesheet only (`theme-<id>.css`, built by angular.json without being injected, versioned by its content), so the first paint is right and a store loads no other theme's CSS, fonts or images. `default` uses system fonts, and shows the store's hero photo beside its tagline when there is one. `gallery`, for artists: a paper ground, tiles that never crop the work, sold work last and marked "Sold", a hero photo and tagline, and Cormorant Garamond and Inter, self-hosted in `public/fonts/` (latin and cyrillic, OFL licences included). `rosha` extends gallery with one artist's botanical sprig and footer print. `market`, for retailers and catalogue shops: a search field in the header, the collections as tiles with their counts, the newest and in-stock products, a filters sidebar (a bottom sheet on phones) with 24 or 48 products a page, bordered cards with a stock badge and an Add button, a phone buy bar, a neutral white and grey with one accent (teal by default), and Inter only. Templates follow `StoreConfig.layout()` (header, hero, home sections, grid, card, footer, buy bar, filters) and `<app-slot>`; the gallery family's own markup checks `StoreConfig.gallery()`. The store's theme settings (`themeSettings` in `GET /store`: accent, font pairing, tile ratio, card style, paper texture, colour scheme; market's grid density and sats in the grid) are applied the same way, as `data-*` attributes on `<html>` that the theme's stylesheet reads; a store loads only its font pairing's fonts. **Preview:** the admin's Preview button opens the store with `?preview=<token>`; the token goes to `GET /store` (on the server and in the browser), the page shows a small "Preview" label, is `noindex` and is never cached. An expired token shows the saved look with a notice. **Demo stores** (`isDemo` in `GET /store`, set by loom21 for a theme's showcase): a banner above the header on every page, "Create your own store" leading to `DEMO_SIGNUP_URL`; the cart and quick-add work, but checkout opens a dialog instead (as does any 409 `demo_store` from the API); every page is `noindex,nofollow` (meta and `X-Robots-Tag`), `robots.txt` is `Disallow: /` and the sitemap is empty. `npm test` first runs `scripts/check-themes.mjs`: every theme defines every token of the contract, light and dark, with readable contrast, and every theme id is the API's (`openapi/storefront-v1.json`).
- **Texts:** `src/app/core/i18n/en.json` and `bg.json`. A new language is a new file with the same keys, and its code in `I18n`.
- **Pages:** `src/app/features/`. Each fetches what it needs from `StorefrontApi`.
- Keep the rules that protect the merchant and the shopper: never put the server secret in browser code (`Tenant` must stay public), never trust a price from the cart, and render the merchant's Markdown only through `MarkdownPipe` (raw HTML is escaped, images load only from `https:` or a relative address on the store, and Angular's sanitiser removes the rest).

## Installing

`npm ci` uses `legacy-peer-deps` (`.npmrc`): Vite lists an optional Vitest 5 peer that conflicts with the Vitest 4 Angular's test runner needs, and npm 11 fails on it otherwise.

## Licence

MIT. See [LICENSE](LICENSE).
