# Artist website (Nadya Roshá): signature styling (A2)

**Date:** 2026-12-03
**Design:** canvas https://claude.ai/artifact/KyTGKTMXAaGAqzEE6WTXZo, the "A2" row to the right of direction A: `A2 · начало`, `A2 · творба`, both phone frames, and `A2 · Как да платя с Биткойн`.
**Builds on:** `claude/artist-website-design-pass-plan.md` (D1–D6, F done), `claude/artist-website-spotlight-plan.md` (done).
**Repo:** storefront `C:\Code\temp\loom21-storefront-site` (branch `artist-site`). No backend changes.

Same layout as direction A; what changes is the feel: handmade paper, mounted prints, a cyanotype footer, and a calmer, easier product page.

## 1. What changes

| # | Change | Where | Kind |
|---|---|---|---|
| G1 | Paper grain on the page background (240 px tile, ~57 KB, cached) | `styles.scss` | CSS + asset |
| G2 | Header: 92% paper with a light blur and a hairline shadow, so it reads over the page when scrolling | header | CSS |
| G3 | Botanical sprig above section titles (intro, "Налични сега", "Още от…"), titles centred under it | home, product, collection | CSS + asset |
| G4 | **Mounted-print tiles**: photo inside a light mat (`#FBFAF6`, 7% padding), 1px inner line, soft shadow; lifts 3px on hover. Also on spotlights, the About photo and the product photo | product card, spotlights, home, product page | CSS |
| G5 | **"Налични сега" as a wall**: 4-column grid, the first piece large (2×2) with title 34px and price · size, four small ones beside it; on phones the big one full width, then 2 columns | home | layout |
| G6 | About block: 5:6 columns, 4:5 photo in a mat, her logo as a signature under the text (`mix-blend-mode: multiply`) | home | layout |
| G7 | **Promise band** instead of the thin strip: three columns with a serif heading each (Карта или Биткойн / Доставка / Един екземпляр), the first with a "Как да платя с Биткойн?" link | home | layout |
| G8 | **Cyanotype footer**: white botanicals (fern, eucalyptus, lavender) at 16% opacity along the bottom of the blue band, like a sun print; more top padding | footer | CSS + asset |
| G9 | Breadcrumbs grey, no underline until hover | product | CSS |
| G10 | Photos fade in when loaded (opacity .4s), no motion with `prefers-reduced-motion` | all images | CSS |
| G11 | Product page: info column sticky (`top: 104px`) next to the photos on desktop | product | CSS |
| G12 | Product page: three fold-out sections under the buttons: **Доставка** (open; shipping page summary + link, the 14-day return line), **Рамка и размер** (public custom field `frame`, hidden when empty), **Грижа за творбата** (care text) | product | component |
| G13 | **Phone buy bar**: price + "Добави в количката", sticky at the bottom, shown only when the main button has scrolled out of view and the piece can be bought | product | component |
| G14 | **"Как да платя с Биткойн?"** dialog: three steps (open a Lightning wallet → scan the QR on the pay page → done in seconds), one line on why (straight to Nadya's wallet, no bank in between, lower fees than card), "Нямате портфейл? Платете с карта." Opened from the sats line ("Как?") and the promise band; only when the store has a Lightning method | product, home | component |

## 2. Assets (self-hosted)

Put in `public/images/gallery/` (made for this project, no licence needed):

| File | Size | Use |
|---|---|---|
| `paper-grain.png` | 240×240, 57 KB | `background-image` on `:root[data-theme='gallery'] body`, `background-size: 240px` |
| `cyanotype-botanicals.svg` | 18 KB | `<img>` in the footer, `aria-hidden`, absolutely positioned at the bottom, width 1400px (900px on phones), opacity .16 |
| `sprig.svg` | 0.6 KB | `<img alt="">` above section titles, 96×21px. The fill is `#24456E`; for a merchant accent, inline it as an `<svg>` with `fill="currentColor"` and `color: var(--accent-ink)` instead |

In dark mode: no paper grain (or the same tile at half opacity), mats `#1C2B3C`, the footer print unchanged.

## 3. Key CSS (from the canvas stylesheet, adapt names to the repo)

```scss
:root[data-theme='gallery'] {
  --mat: #FBFAF6;
  --mat-line: rgba(34, 33, 31, .12);
  --mat-shadow: 0 1px 2px rgba(34, 33, 31, .06), 0 18px 30px -22px rgba(34, 33, 31, .45);
  --mat-shadow-hover: 0 1px 2px rgba(34, 33, 31, .06), 0 26px 40px -24px rgba(34, 33, 31, .55);
  body { background: var(--bg) url('/images/gallery/paper-grain.png') repeat; background-size: 240px; }
}
@media (prefers-color-scheme: dark) {
  :root[data-theme='gallery'] { --mat: #1C2B3C; --mat-line: rgba(244, 241, 234, .12); }
  :root[data-theme='gallery'] body { background-image: none; }
}
.gallery-mat { background: var(--mat); padding: 7%; box-shadow: var(--mat-shadow); transition: transform .35s ease, box-shadow .35s ease; }
.gallery-mat__pic { aspect-ratio: var(--tile-ratio); overflow: hidden; outline: 1px solid var(--mat-line); background: var(--surface); }
.gallery-mat__pic img { width: 100%; height: 100%; object-fit: cover; }
a:hover > .gallery-mat { transform: translateY(-3px); box-shadow: var(--mat-shadow-hover); }
@media (prefers-reduced-motion: reduce) { .gallery-mat, a:hover > .gallery-mat { transition: none; transform: none; } }
```

The product photo box keeps `object-fit: contain` (the frame is never cropped); only grid tiles use `cover` inside the mat, as they do now.

---

## 4. Claude Code prompts

Copy this file into the storefront repo as `docs/SIGNATURE_PLAN.md` and the three assets into `public/images/gallery/` first. Same rules as before: gallery only, default theme unchanged, no third-party requests, BG + EN strings, SSR, Lighthouse budgets.

**G-A: styling (G1–G11)**

```
Read docs/SIGNATURE_PLAN.md and match the canvas row "A2". Gallery theme only. G1 paper grain on body from
/images/gallery/paper-grain.png (none in dark mode). G2 header background rgba(244,241,234,.92) with backdrop-filter blur(6px)
and a hairline shadow (dark-mode equivalent from --bg). G3 a SectionHeading component (sprig + centred h2 + optional link
under it) used for the home intro, "Налични сега", "Още от…" and the collection title; the sprig as inline SVG with
fill="currentColor" in --accent-ink. G4 a mat wrapper (CSS in section 3) on product cards, spotlights, the About photo and the
product photo (product photo keeps object-fit: contain). G5 home "Налични сега" as a 4-column wall: first product 2×2 with title
34px and "price · size_cm", four more beside it; below 900px the first full width then 2 columns; still products({ available:
true, soldLast: true, pageSize: 5 }). G6 About block 5fr/6fr, 4:5 mat, account logo as a signature (multiply; inverted in dark).
G7 replace the payment/shipping strip with a three-column promise band (serif headings: Карта или Биткойн / Доставка /
Един екземпляр; the first only when the store has Lightning, the third only when there are originals) with links. G8 footer:
/images/gallery/cyanotype-botanicals.svg as a decorative <img alt="" aria-hidden="true"> along the bottom at opacity .16,
padding-top 88px. G9 breadcrumbs --muted without underline until hover. G10 images fade in on load; G11 product info column
position: sticky; top: 104px on desktop. prefers-reduced-motion: no transforms or fades. New i18n keys in both files for the
promise band. Update e2e snapshots for the gallery mock only.
```

**G-B: product page behaviour (G12–G14)**

```
Read docs/SIGNATURE_PLAN.md (G12–G14) and src/app/features/product/product.page.ts. Gallery theme only.
G12: under the actions, three <details> sections styled as in the canvas (hairlines, "+"/"−" in --accent-ink): "Доставка"
(open by default: the shipping page's first paragraph fetched on the server, a link to the page, and the 14-day return line only
when the product isn't made to order), "Рамка и размер" (the public custom field "frame" plus size_cm; hidden when both are
empty), "Грижа за творбата" (i18n text: keep out of direct sunlight, pressed flowers fade). Works without JS.
G13: a phone-only (below 900px) sticky buy bar at the bottom: price in display serif + "Добави в количката"; rendered only
when the product can be bought, shown with an IntersectionObserver once the main add-to-cart button is out of view, hidden
again when it's back; add padding at the page bottom so it never covers the footer; same cart action as the main button.
G14: a <dialog> "Как да платя с Биткойн?" with three steps, the "why" line and "Нямате портфейл? Платете с карта.", opened
from a "Как?" link after the sats line and from the promise band on home; only when the store has a Lightning method; Esc and the
close button close it, focus returns to the opener. All texts in bg.json and en.json. e2e: details toggle, buy bar appears after
scrolling past the button at 390px and not for unavailable pieces, dialog opens/closes and returns focus.
```

## 5. Content that makes it land

- A portrait or studio photo for the About mat (4:5).
- A December spotlight photo of a wreath.
- Remove sizes from titles ("Сладък грах (21x30)" → "Сладък грах"); the size shows from `size_cm`.
- The public custom field `frame` (e.g. "Черна дървена рамка, стъкло") on the pieces that have one.

---

## 6. Status after G-A and G-B (checked in Chrome, 2026-12-03)

**Matches the canvas:** paper grain (off in dark mode), translucent header, sprig above titles, mats on tiles, spotlights, About and product photo (dark mats `#1C2B3C`), the 2×2 wall with a 34px title on the big piece, About with the logo as a signature, the promise band with "Как да платя с Биткойн?", the cyanotype footer, grey breadcrumbs, sticky info column (`top: 104px`), the three fold-outs (Доставка open), the explainer dialog (opens from "Как?", Esc closes, focus returns), the phone buy bar after scrolling past the button.

**Small fixes (one session):**

| # | Issue | Fix |
|---|---|---|
| H1 | Footer botanicals sit behind the link columns (eucalyptus behind Магазин, lavender behind Контакти), so text competes with the print | `mask-image: linear-gradient(to right, #000 0 20%, transparent 32% 68%, #000 80%)` on the print, so it lives at the two edges only |
| H2 | The wall's big piece ends ~84px above the second row of small ones | Big tile as a flex column, mat `flex: 1`, pic fills it (`aspect-ratio: auto; height: 100%`, `object-fit: cover`), so its bottom lines up with row 2 |
| H3 | The sprig reads as a thin squiggle at 96×21 | 120×26, stem stroke 1.6, leaves 20% larger |
| H4 | Explainer step numbers are tiny numerals in outline circles | 40px circles filled `--accent-soft`, numerals 22px display serif in `--accent-ink` (as on the canvas) |
| H5 | "Цялата колекция → →" on the product page (arrow in the string and in the template) | Keep the arrow in one place (the template) and remove it from bg.json/en.json |
| H6 | ~260px of empty space between the promise band and the footer | Promise band margin-bottom 0; footer margin-top 96px (64px on phones) |

**Prompt H (storefront):**

```
Read docs/SIGNATURE_PLAN.md section 6 and fix H1–H6 in the gallery theme: H1 mask the footer botanicals to the two edges
(mask-image as in the table, with -webkit-mask-image); H2 make the wall's big tile fill the height of the two small rows (flex
column, mat flex 1, picture fills, object-fit cover) at desktop only; H3 sprig 120×26, stem 1.6, leaves 20% larger; H4 explainer
step numbers: 40px circles in --accent-soft with 22px --font-display numerals in --accent-ink; H5 remove the duplicated arrow in
"Цялата колекция" (keep it in the template, drop it from bg.json and en.json, check other keys for the same pattern); H6 spacing
between the promise band and the footer: footer margin-top 96px desktop, 64px phones, no extra margin under the band. Update the
gallery e2e snapshots.
```

**Content:** the Shipping page is still the EN template ("[List each shipping method…]") and shows in the Доставка fold-out and the promise band; About text and heading; sizes in titles; footer bio (EN).