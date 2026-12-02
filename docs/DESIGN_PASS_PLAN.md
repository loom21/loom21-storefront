# Artist website (Nadya Roshá): design pass plan, direction A "Хартия"

**Date:** 2026-12-01
**Decided:** direction A (calm paper gallery, blue as ink), on the canvas https://claude.ai/artifact/KyTGKTMXAaGAqzEE6WTXZo (artboards "A · Хартия: начало / творба" and their phone frames).
**Builds on:** `claude/artist-website-design-audit.md` (issue numbers #1–#23 below), `claude/artist-website-design-brief.md`, `claude/artist-website-plan.md` §3 and §6 (S2 file table), `claude/loom21-product-image-ratio-plan.md` (done: width/height, `--tile-ratio`).
**Repos:** storefront `C:\Code\temp\loom21-storefront-site` (branch `artist-site`), backend `C:\Code\temp\loom21`.

The file paths come from the main plan's S2 table, not from reading the repo. Every prompt starts by checking them.

---

## 1. Decisions

| # | Decision | Fixes |
|---|---|---|
| 1 | Header on paper (`--bg`), hairline bottom border, logo left, **one** nav row (Магазин · Дневник · За мен · По поръчка · Контакт), search + cart right. Categories leave the header | #3, #5 |
| 2 | Phone header: logo, search, cart, menu button. The menu is a `<details>` disclosure, server-rendered, no JS needed | #5 |
| 3 | The account logo (black on white JPG) is shown with `mix-blend-mode: multiply` on paper, and inverted + `screen` on the blue footer and in dark mode, so no white box. A transparent PNG from Nadya later needs no code change | #6 |
| 4 | Collections bar once: on home under the intro, on `/c/:slug`, on search | #3 |
| 5 | Colour roles instead of one accent: `--accent`, `--accent-deep`, `--accent-soft`, `--accent-ink`, `--accent-text`. Links, the current nav/collection item, eyebrows, the status pill, the cart count, focus ring, checkbox `accent-color` and the footer band use them | #4, #20, #22 |
| 6 | Display type: Cormorant Garamond with `font-feature-settings: "locl" 0` (standard Cyrillic) until Nadya says otherwise | #7 |
| 7 | Square tiles (`--tile-ratio: 1 / 1`) until uncropped photos arrive | #2 |
| 8 | Zero price → "Цена при запитване" / "Price on request", no cart button, "Попитай за тази творба" as the main action | #1 |
| 9 | EUR only in grids; sats only on the product page, as a muted line with a bolt icon | #13 |
| 10 | Product page: no product code; status pill; specs list from public custom fields; arrows + swipe + zoom on the main photo; "Още от <категория>" | #9 |
| 11 | Grids: 3 columns desktop, **2 columns** below 900 px | #12 |
| 12 | One title block (eyebrow + serif h1) on every page type: collection, search, content, journal, cart, checkout, 404 | #11, #21 |
| 13 | Footer: blue band, 4 columns (brand line, Магазин, Ателие, Контакт + Информация), legal links from `group: "legal"` pages | #8 |
| 14 | Merch at stock 0 shows "Изчерпан" (out of stock), not "Продадена" (sold); only originals say Sold | #16 |

## 2. Tokens (`src/styles.scss`, under `:root[data-theme='gallery']`)

| Token | Light | Dark (`prefers-color-scheme: dark`) | Used for |
|---|---|---|---|
| `--bg` | `#F4F1EA` | `#14202E` | page |
| `--surface` | `#EAE5DA` | `#1C2B3C` | tiles, photo boxes, fields |
| `--fg` | `#22211F` | `#F4F1EA` | text |
| `--muted` | `#625E56` (4.9:1 on `--bg`) | `#A9A59C` | prices on request, captions, labels |
| `--border` | `#D9D3C6` | `#2C3D51` | hairlines, collections-bar rules |
| `--accent` | `#24456E` (merchant accent) | `#24456E` | buttons, footer band, cart count |
| `--accent-deep` | `#1B3554` | `#10243A` | button hover, footer base |
| `--accent-soft` | `#DFE5EC` | `#22364D` | status pill, chips, selection |
| `--accent-ink` | `#24456E` | `#8FB0D8` | links, current item, eyebrows, icons |
| `--accent-text` | `#F4F1EA` | `#F4F1EA` | text on accent |
| `--tile-ratio` | `1 / 1` | | tiles and the product photo box |
| `--font-display` | Cormorant Garamond, `"locl" 0` | | h1–h3, tile titles, prices on the product page |
| `--font-body` | Inter | | everything else |

`--accent` stays the merchant's accent from Look & SEO. `--accent-deep`, `--accent-soft` and `--accent-ink` are derived from it in `store-config.ts`, so another colour still works:

```ts
// src/app/core/store/store-config.ts, next to where --accent is set (server and browser)
const accent = store.accentColor ?? '#24456E';
style.setProperty('--accent', accent);
style.setProperty('--accent-deep', `color-mix(in oklab, ${accent} 78%, black)`);
style.setProperty('--accent-soft', `color-mix(in oklab, ${accent} 14%, #F4F1EA)`);
style.setProperty('--accent-ink', accent);
// dark: --accent-ink and --accent-soft are overridden in styles.scss's dark block
```

Type scale (display / sans):

| Step | Size | Where |
|---|---|---|
| D1 | `clamp(38px, 5vw, 64px)` / 300 | page titles, home intro |
| D2 | `clamp(44px, 5vw, 68px)` / 300 | product title |
| D3 | 44px (32px phone) | section heads ("Налични сега") |
| D4 | 34px | product price |
| D5 | 26px (19px phone) | tile titles |
| S1 | 16–17px / 1.65–1.75 | body |
| S2 | 15px | nav, links, prices in grids |
| S3 | 12px, `.14em`, uppercase | eyebrows, footer heads |

## 3. Changes per file (storefront)

| File | Change |
|---|---|
| `src/styles.scss` | Tokens above; button styles (`.btn`, `.btn.ghost`), `.eyebrow`, `.title-block`, focus ring, form field styles; `locl` off on display rules; dark block |
| `src/app/core/store/store-config.ts` | Derived accent roles |
| `src/app/core/gallery.ts` | Helpers: `isOriginal(product)` (in a category or custom field marked original; check what exists), `priceLabel(product)` → amount, "on request" (price 0), sold, out of stock |
| `src/app/shared/layout/header.component.ts` | Decisions 1–3 |
| `src/app/shared/layout/footer.component.ts` (or wherever the footer is) | Decision 13; logo treatment |
| `src/app/features/home/home.page.ts` | Hero → intro (tagline lines) → collections bar → "Налични сега" (6, 3 columns, "Всички творби →") → "За Надя" block (About page's first paragraph and first image) → payment/delivery strip |
| `src/app/shared/collections-bar.component.ts` | Current item in `--accent-ink`, semibold; scrolls sideways on phones without a scrollbar |
| `src/app/shared/product-card.component.ts` | `priceLabel`, no sats, title D5 |
| `src/app/features/catalog/category.page.ts` | Title block, toolbar (count · Само налични · sort), 2 columns on phones |
| `src/app/features/product/product.page.ts` | Decision 10, layout from artboard "A · Хартия: творба" |
| `src/app/features/search/*` | Title block, collections bar, `soldLast=true` |
| `src/app/features/pages/legal.page.ts`, journal pages, cart, checkout, not-found | Title block, h2 scale, boxed fields, journal card without cover, empty states with a primary button and the collections |
| `src/app/core/i18n/bg.json`, `en.json` | New keys (each prompt lists them) |

---

## 4. Claude Code prompts (one area per session)

Copy this file into the storefront repo as `docs/DESIGN_PASS_PLAN.md` first; the prompts refer to it. Copy `C:\Code\temp\loom21\.claude\skills\frontend-design\` to the storefront repo's `.claude/skills/` for these sessions.

Rules for every prompt (also in the storefront's `CLAUDE.md`): default-theme stores look and behave as before; gallery changes stay behind `data-theme="gallery"` / `config.theme()`; no cookies, analytics, third-party scripts, fonts or requests; every text in `bg.json` and `en.json`; server-rendered pages stay server-rendered; Lighthouse budgets hold; frames are never cropped.

**D1: tokens, type and buttons**

```
Read docs/DESIGN_PASS_PLAN.md (sections 1–2), CLAUDE.md, src/styles.scss and src/app/core/store/store-config.ts. In the gallery
theme only: replace the single accent with the colour roles in section 2 (light and dark values), derive --accent-deep and
--accent-soft from the merchant's accent with color-mix in store-config.ts (server and browser, so first paint is right), set
font-feature-settings: "locl" 0 on every rule that uses --font-display, add the type scale as classes or mixins, .btn /
.btn.ghost / .eyebrow / .title-block, a 2px --accent-ink focus ring, and accent-color: var(--accent) on checkboxes and radios.
Links use --accent-ink. Check contrast: --muted on --bg and --surface ≥ 4.5:1, --accent-ink on --bg in dark ≥ 4.5:1. Don't change
any template yet. Default-theme stores must render exactly as before (compare e2e screenshots if the suite has them).
```

**D2: header and footer**

```
Read docs/DESIGN_PASS_PLAN.md (decisions 1–3, 13) and src/app/shared/layout/*. Gallery header: paper background with a 1px
--border bottom line, logo left (account logo with mix-blend-mode: multiply; dark mode: filter: invert(1) and mix-blend-mode:
screen; store name in display serif when there's no logo), one nav row centred: Магазин (/search or the first collection; check
what exists), Дневник (only when store.journal), and the content pages with group "content" in API order, search and cart on the
right, cart count in --accent. Categories leave the header. Below 900px: logo, search, cart and a menu button; the menu is a
<details>/<summary> disclosure that lists the same links plus the collections, server-rendered and usable without JS, closes on
navigation. Gallery footer: --accent band, four columns (brand line from the store tagline, Магазин = collections, Ателие =
content pages + journal, Контакт = email and social links from GET /store, Информация = pages with group "legal"), base line
"© {year} {store name}" and "Powered by Loom21"; two columns on phones; the logo inverted and screen-blended. i18n keys in both
files: nav.shop, nav.menu, footer.shop, footer.studio, footer.contact, footer.info. e2e: menu opens and lists the links on a
390px viewport; no categories in the gallery header.
```

**D3: home page**

```
Read docs/DESIGN_PASS_PLAN.md (decisions 4, 7, 9, 11) and src/app/features/home/home.page.ts. Gallery home, in this order:
hero (heroImage.large, full width, height clamp(300px, 46vw, 560px), object-fit: cover, fetchpriority high, explicit width and
height; it stays the LCP image), intro (tagline lines: first line as D1 h1, the rest as one muted paragraph), collections bar,
"Налични сега" section head with "Всички творби →" on the right, 6 products from products({ available: true, soldLast: true,
pageSize: 6 }) in the 3-column grid (2 below 900px), then a "За Надя" block: image left, eyebrow + h2 + the About page's first
paragraph right, links to the process page and the commissions page when those pages exist (fetch GET /pages/about on the server;
skip the block when there's no About page), then a strip with two items: "Плащане с карта или с Биткойн (Lightning)" when the store
has a Lightning method (check what GET /store returns about payment methods; drop the Bitcoin part when it doesn't) and the
shipping page's title as a link. Remove the second collections bar and any category list in the hero. i18n keys: home.availableNow,
home.allWork, home.about, home.process, home.commission, home.payCardOrBitcoin. e2e on the gallery mock: order of sections, one
collections bar, 6 tiles.
```

**D4: product cards, collection and search**

```
Read docs/DESIGN_PASS_PLAN.md (decisions 8, 9, 11, 14), src/app/core/gallery.ts, src/app/shared/product-card.component.ts,
src/app/features/catalog/category.page.ts and the search page. Add priceLabel(product) in gallery.ts: price > 0 → the formatted
EUR price only (no sats), price 0 and available → "Цена при запитване" (muted), no stock and an original → "Продадена" (muted
italic), no stock and not an original → "Изчерпан". Find out how an original can be told apart (a public custom field, the
category, or isService/stock rules) and say what you chose. Card: tile title D5, label under it. Collection page: title block,
collections bar, a toolbar row (count · "Само налични" checkbox · sort), grid 3 columns / 2 below 900px with gap 48/40 → 28/14.
Search: same title block, collections bar, soldLast=true. Plural keys for the count ("1 творба", "37 творби"). e2e: price 0 shows
"Цена при запитване" and no price; sold original after available ones; 2 columns at 390px.
```

**D5: product page**

```
Read docs/DESIGN_PASS_PLAN.md (decision 10) and src/app/features/product/product.page.ts. Gallery layout, as the canvas artboard
"A · Хартия: творба": breadcrumbs (Магазин / category / title); left 7/12: photo box with aspect-ratio var(--tile-ratio),
max-height min(80vh, 900px), width auto, object-fit: contain on --surface; prev/next buttons (48px, round, paper at 92%) and a
zoom button that opens the large image in a full-screen <dialog> (Esc and click close; no library); swipe with CSS scroll-snap on
touch (one slide per image, arrows scroll it); thumbnails under it, the current one with a --accent border. Right 5/12: eyebrow
(category, plus the "series" field only if it is public), title D2, price D4 (or the priceLabel text), the sats line
"или ≈ {sats} сат. с Биткойн (Lightning)" with a bolt icon when the store has Lightning and the price > 0, a status pill
(--accent-soft: "Налична · един екземпляр" for originals in stock, "Продадена" for sold), a specs <dl> from public custom fields
(size_cm → Размер, year → Година, others by their label), the description, actions ("Добави в количката" only when it can be
bought; otherwise "Попитай за тази творба" as the main button, linking to the contact form prefilled with the product), and an
assurance list (payment, the shipping page link, "Право на връщане в 14 дни" only for products that aren't made to order).
Remove the product code from the page. "Още от {category}": 3 products, same category, soldLast, minus this one, with a link to the
collection. Keep the Product JSON-LD and og tags. Phone: photo first, info under it, arrows 44px. e2e: zoom opens and closes with
Esc; no "Код на продукта"; price 0 has no cart button.
```

**D6: content pages, journal, cart, checkout, 404, forms**

```
Read docs/DESIGN_PASS_PLAN.md (decisions 12, 5) and the pages, journal, cart, checkout and not-found components. Gallery only:
the same title block on all of them (eyebrow optional, D1 h1, centred on collection-like pages, left on reading pages in a 680px
column); Markdown h2 at 32px display serif, h3 at 24px; images in pages full column width with the alt as a caption. Journal list:
a post without a cover becomes a text-only card (date, title, excerpt) instead of an empty 16:9 box. Cart and checkout empty
states: title block, one line, a primary button "Към магазина" and the collections bar. 404: the same plus the 3 newest available
products. Forms (contact, commissions, checkout): boxed fields on --surface with a 1px --border, 13px labels above, 48px height,
--accent-ink focus ring, a 20px consent checkbox aligned with its text, the date input with lang from the store. Also the "isn't
taking orders" fallback: themed like the rest, and a separate message with a retry button when the store config simply failed to
load. i18n keys for the new strings. e2e: journal card without cover has no image box; empty cart shows the button.
```

**API-1 (loom21): journal survives a language change (#15)**

```
Read CLAUDE.md, docs/STOREFRONT_API.md and the StorefrontPosts service and controller. Today GET /posts and /store's journal flag
only count posts in the storefront's Language, so switching a one-language store to another language hides its journal. Until a
storefront has extra languages: when the request's language (or the default) has no published posts, return the store's published
posts in any language, and set journal true when there is at least one. Keep the per-language behaviour for stores with
ExtraLanguages. Also warn in Settings → Storefronts → General when the language is changed and N posts or pages are in the old
language. Tests for both cases. Update docs/STOREFRONT_API.md.
```

**API-2 (loom21): search matches categories and descriptions (#17)**

```
Read docs/STOREFRONT_API.md and Services/Storefront/StorefrontCatalog.cs (ProductsAsync, the q filter). q matches only product
names. Also match the category name and the public description (case-insensitive, Cyrillic-safe; the same collation the name
filter uses), ranking name matches first. Tests: "цианотипия" finds products in the Цианотипии category; a word only in a public
description finds that product; non-public fields are never searched. Update docs/STOREFRONT_API.md.
```

Order: D1 → D2 → D3 → D4 → D5 → D6. API-1 and API-2 can run any time. After each session, compare with the canvas artboard at 1440 and 390 px.

## 5. Content still needed from Nadya (not code)

- Prices for the pieces at 0 (#1), and which pieces are still available.
- Uncropped photos, then `--tile-ratio: 4 / 5` and `load-catalogue.ps1 -ReplacePhotos` (`claude/loom21-product-image-ratio-plan.md`).
- A transparent logo (optional; decision 3 works without it).
- About text and portrait; technique and frame per piece (or per series); delivery terms; the BG page titles (За мен, Как се прави, По поръчка, Работилници, Контакт) and the legal pages.
- A or B lettering (`cormorant-bg-letterforms.png`).

---

## 6. Status after D1–D6, API-1, API-2 (checked in Chrome, 2026-12-02)

**Matches the design:** paper header with one nav row and the logo without a box; phone menu (pages + Колекции); blue footer; home order (hero, intro, one collections bar, Налични сега 3/2 columns, За художника block, payment strip); product page (eyebrow, title, EUR + sats line, status pill, specs, cart only when priced, ask as the main action at price 0, assurance list, no product code, zoom dialog with Esc, arrows + scroll-snap + thumbnails, Още от…); title block on collection, search, cart, 404 (404 also shows the newest pieces); boxed form fields with 20px blue checkbox; journal back after the language switch (API-1); search matches the category ("цианотипия" → 39, API-2); contrast passes in light and dark.

**Still to fix (code):**

| # | Issue | Fix |
|---|---|---|
| F1 | Merch at stock 0 (Календар 2027, cards, candle) says "Продадена" and "Поръчай нещо подобно" instead of "Изчерпан" (decision 14) | An explicit public custom field, e.g. `kind` = original / edition / made-to-order, read by `priceLabel`; default "original" only in Хербарии and Цианотипии |
| F2 | Search puts sold items first ("цианотипия": two sold pieces lead) | Availability first, then name match, then the sort |
| F3 | Current collection in the bar is `--fg` 500, not `--accent-ink` 600 | Collections bar style |
| F4 | Dark mode: the primary button is `#24456E` on `#14202E` (1.69:1), so it barely stands out | In dark: button background `--accent-ink` with `--bg` text, or a 1px paper border |
| F5 | Date field shows mm/dd/yyyy (Chrome uses its own UI language, not `lang`) | Text input with a `дд.мм.гггг` mask, or day/month/year selects |
| F6 | Optional: the hero is 560px of an 806px laptop screen, so the intro starts below the fold | `height: clamp(300px, 46vw, min(560px, 58vh))` |

**Content (Look & SEO, Pages, products):** store name "Rosha Store" → "Roshá" (© line, titles); tagline; About page text and its heading (shows "Rosha Store" in the home block); footer text (English bio); legal pages published with BG titles (only "Shipping" shows); prices for the pieces at 0; replace the test journal post.

**Prompt F (storefront, one session):**

```
Read docs/DESIGN_PASS_PLAN.md section 6 and fix F1–F6 in the gallery theme. F1: replace the original/merch guess in
src/app/core/gallery.ts with a public custom field "kind" (original | edition | made-to-order; missing = original only for
products in the categories listed in a GALLERY_ORIGINAL_CATEGORIES constant, else edition): sold originals say "Продадена" with
"Поръчай нещо подобно"; editions at stock 0 say "Изчерпан" with "Попитай кога ще има отново"; made-to-order never shows a stock
state and keeps the cart. Say which field name you used so the custom field can be created in Settings → Custom fields (public).
F2: search results: products with stock first, then name matches, then the chosen sort (if the ordering is in the API, write
the change there instead and tell me). F3: collections bar current item --accent-ink, weight 600, aria-current="page". F4: in
dark mode the primary button uses --accent-ink as background and --bg as text (check 4.5:1 for the text and 3:1 against the page).
F5: replace the date input in the commission form with a text field (placeholder дд.мм.гггг, inputmode numeric, validated,
sent as ISO). F6: hero height clamp(300px, 46vw, min(560px, 58vh)). i18n in both files, e2e for F1–F3.
```