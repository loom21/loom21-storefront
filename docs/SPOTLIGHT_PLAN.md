# Storefront: hero link and spotlights (instead of a slideshow)

**Date:** 2026-12-02
**Why:** a homepage slideshow gets ~1% clicks, mostly on slide one, and hurts LCP and accessibility. Instead: one linked hero message plus up to 3 spotlight tiles, all visible at once, changed by the merchant per season.
**Design:** canvas https://claude.ai/artifact/KyTGKTMXAaGAqzEE6WTXZo, artboard "A · Хартия: начало" (and its phone frame).
**Repos:** backend `C:\Code\temp\loom21`, storefront `C:\Code\temp\loom21-storefront-site` (branch `artist-site`).

## What the merchant gets (Settings → Storefronts → Look & SEO)

- **Hero link:** a link (product, collection, page, journal post or search) and a short label, e.g. "Стъклени елхички за Коледа · Към подаръците". Shown as a caption on the hero; the whole caption is the link. Both optional.
- **Spotlights:** up to 3 active tiles, each: picture, eyebrow (optional, ≤ 40 chars), title (≤ 80), link, optional start and end date (seasonal: a December tile switches itself off on 6 January), active toggle, order by drag.
- Links are picked from the store's own products, collections, pages and posts (stored as the store path, e.g. `/c/sezonni`), or an `https://` address.

## Data (loom21, database-first)

`Loom21.Data/Scripts/StorefrontSpotlights.sql` (idempotent):

```sql
IF COL_LENGTH('dbo.Storefronts', 'HeroLink') IS NULL
    ALTER TABLE [dbo].[Storefronts] ADD [HeroLink] NVARCHAR(400) NULL;
IF COL_LENGTH('dbo.Storefronts', 'HeroLinkText') IS NULL
    ALTER TABLE [dbo].[Storefronts] ADD [HeroLinkText] NVARCHAR(120) NULL;

IF OBJECT_ID('dbo.StorefrontSpotlights', 'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[StorefrontSpotlights] (
        [Id] INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_StorefrontSpotlights] PRIMARY KEY,
        [OwnerId] INT NOT NULL,
        [StorefrontId] INT NOT NULL CONSTRAINT [FK_StorefrontSpotlights_Storefront] REFERENCES [dbo].[Storefronts]([Id]),
        [Position] TINYINT NOT NULL,
        [Eyebrow] NVARCHAR(40) NULL,
        [Title] NVARCHAR(80) NOT NULL,
        [Link] NVARCHAR(400) NOT NULL,
        [ImagePath] NVARCHAR(400) NULL,
        [ImageWidth] INT NULL,
        [ImageHeight] INT NULL,
        [StartsAt] DATETIME2 NULL,
        [EndsAt] DATETIME2 NULL,
        [IsActive] BIT NOT NULL CONSTRAINT [DF_StorefrontSpotlights_IsActive] DEFAULT (1),
        [Created] DATETIME2 NOT NULL,
        [Updated] DATETIME2 NOT NULL);
    CREATE INDEX [IX_StorefrontSpotlights_Storefront] ON [dbo].[StorefrontSpotlights] ([StorefrontId], [IsActive], [Position]);
END
```

Rules: at most 3 active per storefront (6 stored, so next season's can wait inactive); `Link` is a store path starting with `/` (no `//`, no `..`) or an `https://` URL; dates in UTC, `EndsAt` > `StartsAt`.

## Storefront API

`GET /store` adds:

```json
"heroLink": { "href": "/c/podaratsi", "text": "Стъклени елхички за Коледа" },
"spotlights": [
  { "eyebrow": "Ново", "title": "Морски създания в цианотипия", "href": "/c/tsianotipii",
    "image": { "thumb": "…", "normal": "…", "large": "…", "width": 1200, "height": 900 } }
]
```

`heroLink` is null when there's no link. `spotlights` holds only active ones, inside their dates (checked at request time, so `/store`'s cache max-age bounds how late a tile switches), in `Position` order, at most 3; `[]` when none.

---

## Prompt S1 (loom21): data, API, admin

```
Read CLAUDE.md, docs/STOREFRONT_API.md, docs/FILE_STORAGE.md, the Storefront entity, the GET /store code and the Look & SEO tab
under ClientApp (Settings → Storefronts). Implement docs/SPOTLIGHT_PLAN.md (copy of claude/artist-website-spotlight-plan.md):
1) Loom21.Data/Scripts/StorefrontSpotlights.sql exactly as in the plan (check the Storefronts key type first), entity updates
(database-first, no EF migrations), and add the script to docs/ROADMAP.md's rollout list.
2) Admin API under api/storefronts/{id}/spotlights (Administrators, per-owner scoping): GET (all, incl. inactive), POST, PUT
{spotlightId}, DELETE {spotlightId}, PUT order (list of ids). Validation: title required ≤ 80, eyebrow ≤ 40, link = store path
starting with "/" (reject "//", "..", "javascript:") or https:// URL, EndsAt after StartsAt, at most 3 active and 6 stored
(422 validation_failed with the field). Images through RecordImagesController with a new kind storefront-spotlights, path
owners/{ownerId}/storefront-spotlights/{spotlightId}/{imageId}/{size}.webp, same ImageProcessor sizes, Width/Height stored; the
weekly clean-up removes unreferenced ones. HeroLink/HeroLinkText on the existing storefront PUT with the same link validation.
3) GET /store: heroLink {href, text} or null, spotlights [] as in the plan (active, inside dates at request time, Position order,
max 3, image with width/height).
4) Look & SEO tab: under the hero image, "Hero link" (link picker + label); a "Spotlights" section: list with drag to reorder,
add/edit dialog (image upload with preview, eyebrow, title, link picker, start/end date, active), a note "Up to 3 shown at
once", and the count. The link picker searches the account's published products, categories, content pages and journal posts
and stores their store path (/p/{slug}, /c/{slug}, /pages/{type}, /journal/{slug}); a "Custom address" option takes an https URL.
EN and BG texts in the admin's i18n.
5) api/storefronts/exportJson includes heroLink and spotlights.
Tests: validation (bad links, 4th active, dates), date window on GET /store, ordering, other owners can't read or write,
image upload path. Update docs/STOREFRONT_API.md and docs/FILE_STORAGE.md.
```

## Prompt S2 (loom21-storefront-site): hero caption and spotlight row

```
Run npm run api:fetch && npm run api:types so Store has heroLink and spotlights. Read docs/SPOTLIGHT_PLAN.md,
src/app/features/home/home.page.ts and src/styles.scss, and match the canvas artboard "A · Хартия: начало".
1) Hero caption (gallery): when store.heroLink exists, a caption box on the hero's lower left (paper at 94% opacity, 20px 28px
padding, max-width 420px): eyebrow-style label "Сега" / "Now" (i18n home.now), the link text in display serif 26px, and "→";
the whole box is one <a>. On phones the caption sits under the hero image, full width, not over it. The hero image stays the LCP
image (unchanged).
2) Spotlight row (gallery): after the collections bar, before "Налични сега", only when store.spotlights is not empty: a
3-column grid (gap 24px); each tile is one <a>: image 4:3 with object-fit cover on --surface (width/height attributes from the
API, loading lazy, never fetchpriority), eyebrow in --accent-ink, title in display serif 26px, and "→". 1–2 spotlights: the same
column width, centred. Below 900px: a horizontal scroll-snap row, tiles 78% wide, no visible scrollbar, keyboard reachable.
Links starting with "/" use routerLink; https links open in the same tab with rel="noopener".
3) Default theme: render the same two pieces with the default theme's existing card styles, only when the data is present, so
existing stores without spotlights render exactly as before.
4) Extend e2e/mock-api.mjs (gallery store with heroLink and 3 spotlights; a default store with none) and add e2e: caption
links to heroLink.href; 3 tiles in order; none rendered when spotlights is []; no extra request before LCP. Keep the Lighthouse
budgets. No new i18n strings beyond home.now.
```

Order: S1, then S2. Copy this file into both repos as `docs/SPOTLIGHT_PLAN.md` first.

## First content (ask Nadya)

2–3 December spotlights, each a photo (landscape or square, the subject centred), a title of ≤ 6 words and where it should lead. For example: new cyanotypes → Цианотипии; Christmas wreaths to order → Сезонни or the commissions page; glass ornaments → Подаръци. And one hero line for December.
