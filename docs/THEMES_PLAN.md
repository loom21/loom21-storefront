# Loom21 storefront themes: public, private, settings

**Date:** 2026-12-03
**Decided:** themes as packages in the storefront repo; per-store theme settings; public and private themes (private = granted to specific accounts, can extend a public one); no free-form custom CSS. Start with `default`, `gallery`, `rosha` (private, Nadya), and shape the contract now so `market` and later themes fit without refactoring.
**Repos:** storefront `C:\Code\temp\loom21-storefront-site` (branch `artist-site`), backend `C:\Code\temp\loom21`.
**Builds on:** `claude/artist-website-design-pass-plan.md`, `claude/artist-website-signature-plan.md`, `claude/artist-website-spotlight-plan.md` (all done).

The paths below follow the storefront and backend layout from the earlier plans; every prompt starts by checking them.

---

## 1. Concepts

| Layer | What | Changed by | Stored |
|---|---|---|---|
| **Theme** | Tokens, layout switches, optional assets and slot components | Loom21 (code) | `src/themes/<id>/` in the storefront |
| **Theme settings** | The merchant's choices inside a theme (accent, font pairing, tile ratio, card style…) | Merchant, Look & SEO | `Storefronts.ThemeSettings` (JSON) |
| **Content** | Logo, hero, tagline, spotlights, pages, posts | Merchant | as today |

- **Public** themes: in every merchant's picker. **Private** themes: only for owners with a grant.
- A theme may **extend** one other theme: it inherits its tokens, switches and slots, and overrides what it needs.
- **No custom CSS.** Bespoke looks are private themes (a Loom21 service) or the merchant's own frontend on the Storefront API.

## 2. The theme contract

### 2.1 Required tokens (every theme defines all, light and dark)

```
--bg --surface --fg --muted --border
--accent --accent-deep --accent-soft --accent-ink --accent-text
--font-display --font-body --display-weight --display-features
--radius --radius-sm
--space-section --space-block --gap-grid
--tile-ratio
--card-bg --card-pad --card-line --card-shadow --card-shadow-hover
--header-bg --header-fg --footer-bg --footer-fg
--focus-ring
```

A build-time test (`scripts/check-themes.mjs`, in `npm test`) compiles each theme, reads the variables on `:root[data-theme=<id>]` (light and dark) and fails when one is missing, or when `--fg` on `--bg`, `--muted` on `--bg`, `--accent-text` on `--accent` or `--accent-ink` on `--bg` is under 4.5:1.

### 2.2 Layout switches (typed, chosen by the theme, some overridable by settings)

```ts
// src/themes/types.ts
export type HeaderStyle = 'centered' | 'split' | 'compact-search';   // compact-search: search field in the bar (market)
export type NavSource = 'pages' | 'collections' | 'both';
export type HeroStyle = 'full' | 'split' | 'none';
export type HomeSection = 'spotlights' | 'collections-bar' | 'collections-grid' | 'available' | 'new' | 'about' | 'promise' | 'journal';
export type CardStyle = 'plain' | 'mat' | 'bordered';
export type CardAction = 'none' | 'quick-add';                         // quick-add: market (phase 5)
export type CollectionFilters = 'toggle' | 'chips' | 'sidebar';         // sidebar: market (phase 5)
export type ProductLayout = 'gallery-left' | 'stacked';
export type FooterStyle = 'plain' | 'band';

export interface LayoutSwitches {
  header: HeaderStyle; nav: NavSource; hero: HeroStyle;
  home: HomeSection[];                                  // order of home sections
  grid: { desktop: 3 | 4 | 5; tablet: 2 | 3; phone: 1 | 2; density: 'airy' | 'compact' };
  card: CardStyle; cardAction: CardAction; showSatsInGrid: boolean;
  collectionFilters: CollectionFilters; productLayout: ProductLayout;
  stickyBuyBar: boolean; footer: FooterStyle;
}
```

Values marked "phase 5" are typed now; templates render the nearest existing behaviour (`quick-add` → `none`, `sidebar` → `chips`) until they're built.

### 2.3 Slots (named places a theme can fill with its own component, lazy-loaded)

`section-divider`, `footer-art`, `home-after-hero`, `product-after-actions`. Empty by default.

### 2.4 Manifest

```ts
// src/themes/types.ts
export interface ThemeManifest {
  id: string;                         // matches the backend registry and the OpenAPI enum
  name: { bg: string; en: string };
  visibility: 'public' | 'private';
  extends?: string;
  stylesheet: string;                 // bundle name, e.g. 'theme-gallery'
  layout: LayoutSwitches;
  settings: SettingDef[];             // what the merchant can change (mirrors the backend schema)
  defaults: Record<string, unknown>;
  slots?: Partial<Record<SlotName, () => Promise<Type<unknown>>>>;
  preview: string;                    // /themes/<id>/preview.webp (admin picker)
}
```

`src/themes/registry.ts` exports `THEMES` and `resolveTheme(id, settings)` → merged tokens/switches/slots (following `extends`), with settings applied.

### 2.5 Settings (first set)

| Key | Type | Values | In themes |
|---|---|---|---|
| `accent` | color | hex; roles derived as today (`color-mix`) | all |
| `fontPairing` | enum | `classic` (Cormorant Garamond + Inter), `modern` (Inter only); more pairings later, always self-hosted | gallery, rosha, default |
| `tileRatio` | enum | `1/1`, `4/5`, `3/4` | gallery, rosha, market |
| `cardStyle` | enum | `plain`, `mat`, `bordered` | gallery, rosha |
| `paperTexture` | boolean | | gallery, rosha |
| `colorScheme` | enum | `auto`, `light` | all |

## 3. The first three themes

| | `default` | `gallery` (public) | `rosha` (private, extends gallery) |
|---|---|---|---|
| For | any store | artists, makers, small studios | Nadya Roshá |
| Header | split | split, paper, translucent | as gallery |
| Hero | full | full + caption | as gallery |
| Home | collections-bar, available | spotlights, collections-bar, available (wall), about, promise | as gallery |
| Grid | 3/2/2 airy | wall + 3/2/2 airy | as gallery |
| Card | plain | mat | mat |
| Footer | plain | band (accent), no art | band + `footer-art`: cyanotype botanicals |
| Divider | none | thin rule | `section-divider`: the sprig |
| Texture | none | paper grain (setting) | paper grain on |
| Defaults | accent `#1F6FEB`, modern | accent `#24456E`, classic, 1/1 | accent `#24456E`, classic, `locl` off |

`rosha`'s assets move to `public/themes/rosha/` (`cyanotype-botanicals.svg`, `sprig.svg`); `gallery` keeps `paper-grain.png` in `public/themes/gallery/`.

## 4. Later themes (keep in mind; build when a real store needs one)

| Theme | For | Needs beyond today | Switches |
|---|---|---|---|
| **`market`** | retailers, wholesalers, catalogue shops (100s of SKUs) | Faceted filters (category, price range, availability, public custom fields) in the Storefront API; quick-add on cards (variant-free products); search field in the header; compact card with price + stock badge; list/grid toggle | header `compact-search`, nav `collections`, hero `none` or `split`, home `[collections-grid, new, available]`, grid 4–5/3/2 compact, card `bordered`, cardAction `quick-add`, filters `sidebar`, sats in grid on |
| **`studio`** | services, workshops, makers who sell time (classes, commissions) | Booking/dates per product (not in Loom21 yet) or "request" flow on the contact form | hero `split`, home `[spotlights, about, available, journal]`, card `plain`, product `stacked` |
| **`menu`** | cafés, restaurants (pickup/pre-order) | Modifiers/options per product, opening hours, pickup times | header `compact-search`, home `[collections-grid]`, grid 1-column list on phones, quick-add |

`market` is the most likely next one; its API work (facets) is worth scoping as soon as a retailer is in the pipeline.

---

## 5. Data (loom21, database-first)

`Loom21.Data/Scripts/StorefrontThemes.sql` (idempotent):

```sql
IF COL_LENGTH('dbo.Storefronts', 'ThemeSettings') IS NULL
    ALTER TABLE [dbo].[Storefronts] ADD [ThemeSettings] NVARCHAR(MAX) NULL;   -- JSON, validated against the theme's schema

IF OBJECT_ID('dbo.StorefrontThemeGrants', 'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[StorefrontThemeGrants] (
        [ThemeId] NVARCHAR(40) NOT NULL,
        [OwnerId] INT NOT NULL,
        [Created] DATETIME2 NOT NULL CONSTRAINT [DF_StorefrontThemeGrants_Created] DEFAULT (SYSUTCDATETIME()),
        CONSTRAINT [PK_StorefrontThemeGrants] PRIMARY KEY ([ThemeId], [OwnerId]));
END
```

`Storefronts.Theme` (exists, `NVARCHAR(20)`) stays the theme id; widen to `NVARCHAR(40)` in the same script if needed.

Registry (backend source of truth for ids, visibility and settings schema): `Services/Storefront/StorefrontThemes.cs`

```csharp
public sealed record ThemeDef(string Id, string Visibility, string? Extends, IReadOnlyList<ThemeSettingDef> Settings, IReadOnlyDictionary<string, object> Defaults);
public sealed record ThemeSettingDef(string Key, string Type, IReadOnlyList<string>? Values = null);

public static class StorefrontThemes
{
    public const string Default = "default", Gallery = "gallery", Rosha = "rosha";
    public static readonly IReadOnlyList<ThemeDef> All = new[] { /* default, gallery (public), rosha (private, extends gallery) */ };
    // IsAvailable(themeId, ownerId): public, or private with a grant
    // ValidateSettings(themeId, json): keys known, types and enum values match, hex colours valid; unknown keys → 422
}
```

Nadya's storefront: `Theme = 'rosha'` and a grant row for her owner id (dev: owner 72, storefront 8; production: her own account at setup).

## 6. API

- `GET /storefront/v1/store`: `theme` (id) and `themeSettings` (object, defaults merged).
- Admin `GET api/storefronts/themes`: themes available to the signed-in owner (public + granted): id, names, visibility, preview URL, settings schema, defaults.
- Admin `PUT api/storefronts/{id}` (existing look update): `theme`, `themeSettings`; 422 when the theme isn't available to the owner or settings don't validate.
- **Preview:** admin `POST api/storefronts/{id}/theme-preview` with `{ theme, themeSettings }` → `{ url }` = the store URL with `?preview=<token>`; the token is an HMAC (`Storefront__TokenSecret`) over storefront id, theme, settings hash and expiry (15 min). `GET /store?preview=<token>` returns the previewed theme and settings when valid.
- `exportJson`: `theme`, `themeSettings`. OpenAPI: `theme` as an enum of all ids.
- Grants: no UI yet; documented SQL in `docs/STOREFRONT_API.md` → Themes (insert/delete a grant). A support-only endpoint later.

---

## 7. Prompts

Copy this file as `docs/THEMES_PLAN.md` into both repos first.

**T1 (storefront): theme structure, no visual change**

```
Read docs/THEMES_PLAN.md sections 1–4 and CLAUDE.md, then src/styles.scss, src/app/core/gallery.ts,
src/app/core/store/store-config.ts, angular.json and every place that checks config.theme() or data-theme. Goal: the same pixels
as today for default and for Nadya's store, with a theme system underneath.
1) Create src/themes/types.ts (section 2.2–2.4), src/themes/registry.ts (THEMES, resolveTheme following extends) and one folder
per theme: src/themes/default, src/themes/gallery, src/themes/rosha, each with manifest.ts and theme.scss scoped to
:root[data-theme='<id>'] (light + dark). Move the current gallery tokens and rules out of src/styles.scss into gallery/theme.scss;
move everything that is Nadya-specific (cyanotype footer print, sprig, locl off, her defaults) into rosha/theme.scss and rosha
slot components (footer-art, section-divider). rosha extends gallery. Assets to public/themes/<id>/.
2) Build each theme.scss as its own non-injected stylesheet bundle (angular.json styles with inject: false, bundleName
theme-<id>); find out how the built file names are hashed and make the server render <link rel="stylesheet"> for the store's
theme only (resolved before first paint, SSR), with a preload. Default stores must load no theme fonts or assets they don't use.
3) Replace config.theme() === 'gallery' checks with the resolved layout switches (header, hero, home section order, grid,
card, footer, stickyBuyBar, collectionFilters) and SlotOutlet components for the four slots. Values reserved for later
(quick-add, sidebar, compact-search) fall back as section 2.2 says.
4) scripts/check-themes.mjs in npm test: every theme defines every required token in light and dark (section 2.1), contrast
checks, every manifest id exists in the OpenAPI theme enum (or a local list until T2 lands).
5) Until the API returns "rosha", map the current "gallery" value for Nadya's storefront through an env override
THEME_OVERRIDE=8:rosha (storefront id:theme) used only in local/dev; remove it after T2.
Before/after e2e screenshots of home, collection, product and footer for default and for the gallery mock must be identical
(update the mock: one gallery store, one rosha store). Keep Lighthouse budgets.
```

**T2 (loom21): registry, settings, grants, preview**

```
Read docs/THEMES_PLAN.md sections 2.5, 5 and 6, CLAUDE.md, docs/STOREFRONT_API.md and the storefront look code (entity, GET
/store, Look & SEO API, exportJson). 1) Write Loom21.Data/Scripts/StorefrontThemes.sql exactly as in section 5 (widen Theme to
NVARCHAR(40) if needed), update the entity, add it to docs/ROADMAP.md's rollout list. 2) Services/Storefront/StorefrontThemes.cs:
registry with default, gallery (public) and rosha (private, extends gallery), settings schemas and defaults from sections 2.5 and 3,
IsAvailable(themeId, ownerId) using StorefrontThemeGrants, ValidateSettings. 3) GET /store returns theme and themeSettings (defaults
merged); the look update validates both (422 validation_failed on "theme" or "themeSettings.<key>"). 4) Admin GET
api/storefronts/themes (available to the owner). 5) Preview: POST api/storefronts/{id}/theme-preview → signed URL (HMAC with
Storefront__TokenSecret, 15 minutes); GET /store?preview=<token> applies it; previews are never cached (Cache-Control: no-store).
6) exportJson includes theme and themeSettings. 7) OpenAPI: theme as an enum of all registry ids. Tests: private theme refused
without a grant and accepted with one, settings validation (unknown key, bad enum, bad colour), defaults merge, preview token
(valid, expired, tampered, other storefront), export. Document the grant SQL under a Themes section in docs/STOREFRONT_API.md.
Dev data: set storefront 8 to rosha and add the grant for owner 72 in a separate dev-only script.
```

**T3 (loom21 ClientApp): theme picker and settings form** (updated after T2, see section 9)

```
Read docs/THEMES_PLAN.md sections 6 and 9 and the Look & SEO tab under ClientApp (Settings → Storefronts). Add a "Theme" section
at the top: cards for the themes from GET api/storefronts/themes (preview image from ClientApp/src/assets/themes/<id>.webp — make
the registry return that path and add 1200×750 webp screenshots for default, gallery and rosha; name in the UI language; a
"Private" badge for granted themes; the current one marked), and under it a settings form generated from the selected theme's
schema (color → colour picker, enum → segmented control or select, boolean → toggle), with "Reset to theme defaults". Replace the
old accent colour field with the theme's accent setting, and write Loom21.Data/Scripts/StorefrontThemeAccent.sql (idempotent)
that copies each storefront's AccentColor into ThemeSettings.accent where no accent is set; keep reading AccentColor as a fallback
only. "Preview" calls theme-preview and opens the returned URL in a new tab; when the URL is null, disable the button with the hint
"Preview needs a hosted address (yourstore.loom21.shop or your own domain)". "Save" stores theme + themeSettings through the
existing update. Changing theme keeps settings that exist in the new schema and drops the rest (say so in a hint). EN and BG
texts. Tests for the form generation, the save payload and the accent migration.
```

**T4 (storefront): use theme settings and preview** (updated after T2, see section 9)

```
After T2: npm run api:fetch && npm run api:types. Remove THEME_OVERRIDE. resolveTheme(store.theme, store.themeSettings) applies
the settings: accent (derived roles as today), fontPairing (switch --font-display/--font-body and load only that pairing's
fonts), tileRatio, cardStyle, paperTexture, colorScheme (light only: no dark tokens). Pass ?preview=<token> from the page URL to
GET /store on the server and in the browser; when a preview is active, bypass the HTML cache, add <meta name="robots"
content="noindex"> and show a small fixed "Preview" label. When the page URL has ?preview= but GET /store returns preview: false, show a small fixed
notice "Прегледът е изтекъл. Отворете нов от админа." / "This preview has expired. Open a new one from the admin." (i18n),
visible only on that page view. e2e: a store with each setting changed; preview URL shows the previewed theme and isn't cached;
an expired token shows the saved look plus the notice.
```

**T4 done (2026-12-05, storefront repository `cdd235c`).** The store applies `themeSettings` and passes `?preview=` on to `GET /store`; a preview page is never cached, is noindex and shows the Preview label, and an expired token shows the saved look with a notice.

Order: T1 → T2 → T3 and T4 (either order). T1 is safe before Nadya's launch (no visual change).

## 8. Pricing (gating decided and built 2026-12-05 via T2b/T3b; euro prices are launch prices to test)

Plans as on the website: Free €0, Starter €29, Growth €79, Pro €179 per month.

| | Free | Starter | Growth | Pro |
|---|---|---|---|---|
| All public themes | ✓ | ✓ | ✓ | ✓ |
| Accent, logo, hero, colour scheme (`accent`, `colorScheme`) | ✓ | ✓ | ✓ | ✓ |
| Preview before publishing (any setting, locked ones included) | ✓ | ✓ | ✓ | ✓ |
| `fontPairing`, `tileRatio`, `cardStyle`, `paperTexture` | preview only | ✓ | ✓ | ✓ |
| Private theme "Branded" (extends a public theme: palette, font pairing, 1–2 slot pieces) | | €390 one-off | €390 one-off | included with annual Pro |
| Private theme "Bespoke" (own layout switches and home sections, more slot pieces) | | from €990, quoted | from €990, quoted | from €990, quoted |

Why: public themes free on every plan (Shopify sells paid themes as one-off purchases, median ≈ $287; "every theme included, 0% fees" is the cleaner story); Free stores must look good because they carry "Powered by Loom21"; Starter already has the custom domain, so the "make it yours" settings sit beside it; lock saving, not previewing, so a Free merchant sees their own store improved before upgrading.

**Downgrades:** settings above the plan are kept but ignored at render (theme defaults used); upgrading restores them. A private theme needs Starter+; below that the store renders the parent (`extends`) theme with the stored settings.

**Launch partners:** the first 3–5 private themes free or at cost in exchange for a case study and a footer link. Nadya (`rosha`) is partner #1.

**Prompt T2b (loom21), after T2 and before T3:**

```
Read docs/THEMES_PLAN.md section 8. In Services/Storefront/StorefrontThemes.cs add MinPlan to ThemeSettingDef (accent,
colorScheme: free; fontPairing, tileRatio, cardStyle, paperTexture: starter) and a MinPlan for private themes (starter), using the
existing plan types/order. Saving a setting above the owner's plan → 422 validation_failed on "themeSettings.<key>" with code
"plan_required" and the required plan; theme-preview accepts any setting. GET /store merges theme defaults over settings the
current plan doesn't cover (stored values are kept, not deleted), and a private theme on a plan below its MinPlan renders its
parent (extends) theme with the stored settings. GET api/storefronts/themes returns minPlan per setting and per theme. Tests:
save refused on Free and accepted on Starter, preview allowed on Free, downgrade keeps values but renders defaults, private theme
falls back to its parent below Starter. The storefront must need no change: in the fallback case GET /store returns the parent's
id in "theme" (the stored theme stays unchanged in the database).
```

**T2b done (2026-12-04).** The 422 carries `problems: { "<field>": { code: "plan_required" | "invalid", plan } }`. On a save, a setting above the plan may be sent with its stored value or left out, and it stays stored; only a new value is refused, and null clears it. So the current app keeps saving after a downgrade, and T3b can drop the locked settings that changed without losing the stored ones. The plan comes from `GetEntitlementsAsync(...).PlanType`.

**Prompt T3b (loom21 ClientApp), after T2b** (T3 and T4 already ran without plan locks):

```
Read docs/THEMES_PLAN.md section 8 and the Theme section of the Look & SEO tab built in T3. Using minPlan from GET
api/storefronts/themes: settings above the owner's current plan show a small plan badge ("Starter") next to the label and stay
editable, so Preview works with them. On Save, if any changed setting is above the plan, don't send it: show a notice listing
those settings with an "Upgrade" link to Settings → Subscription, and save the rest. Private themes the owner can't use on their
plan show the badge on the card and can be previewed but not saved. When a store is currently rendering a fallback (private theme
below its plan, or settings ignored after a downgrade), show a one-line hint at the top of the Theme section explaining it and
that upgrading restores the saved look. EN and BG texts. Tests for the badges, the partial save and the fallback hint.
```

**T3b done (2026-12-04).** The plan is `planType` from `GET api/subscriptions/usage-summary` (unreadable = nothing badged or held back; the server still checks). `themeSaveForPlan` (`helpers/storefront-themes.ts`) builds the theme part of Save: a changed setting above the plan is sent with its stored value (or left out when it had none), a locked setting taken back to its default is sent as `null` (any plan may clear), and a locked theme other than the saved one sends the saved theme with its stored settings. What was held back stays in the form, so Preview keeps showing it, and the Theme section shows "Saved, except what needs the Starter plan: …" with Upgrade. `liveFallback` mirrors `StorefrontThemes.Rendered`/`Merged` for the one-line hint at the top of the section.

Check after T2b + T3b: on Free, change the font pairing → Preview shows it, Save keeps the rest with the upgrade notice, live store unchanged; on Starter it saves and shows; downgrade Nadya's dev account to Free → her store shows gallery with her accent and the admin shows the fallback hint; back on Starter, rosha returns exactly.

T3 addition (superseded by T3b): locked settings show a small plan badge ("Starter"), stay editable for Preview, and Save explains what needs an upgrade.

## 9. T2 outcome: decisions (2026-12-04)

| # | T2 chose | Decision | Follow-up |
|---|---|---|---|
| 1 | Accent order: theme default → old `Storefronts.AccentColor` → `themeSettings.accent`, so existing stores keep their colour | Keep for now; retire the old column | T3: Look & SEO's accent field writes `themeSettings.accent`; `StorefrontThemeAccent.sql` copies `AccentColor` into settings once; `AccentColor` only a fallback, drop it in a later cleanup |
| 2 | Settings omitted from a save are kept (when the theme supports them); `{}` clears them | Agree | none |
| 3 | A removed grant leaves the store on its private theme (still saveable, can't switch back once moved off) | Agree: never break a live store | Moving a store off a private theme is a deliberate support action (set theme to `gallery`) |
| 4 | Gallery's `paperTexture` defaults to off (rosha on) | Agree: public themes start neutral | none |
| 5 | Expired, altered or other-storefront preview tokens return the saved look with `preview: false` | Agree for visitors | T4: show "This preview has expired" when `?preview=` is in the URL but `preview` is false |
| 6 | Preview URL uses the verified custom domain, else the subdomain; null without a hosted address (token still returned) | Agree | T3: disable Preview with a hint when the URL is null |
| 7 | Theme `preview` image is a path on the hosted store (`/themes/<id>/preview.webp`) | **Change**: theme thumbnails are Loom21's own assets | T3: serve from `ClientApp/src/assets/themes/<id>.webp`; the registry returns that path; 1200×750 webp per theme |
| 8 | Other save errors (400) are reported before theme errors (422) | Agree | none |
