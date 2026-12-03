import { DEFAULT_THEME } from './default/manifest';
import { GALLERY_THEME } from './gallery/manifest';
import { ROSHA_THEME } from './rosha/manifest';
import type { HomeSection, LayoutSwitches, ResolvedTheme, SettingDef, ThemeManifest } from './types';

/** Every theme this storefront knows, by id. Their ids must be in the API's theme enum (scripts/check-themes.mjs). */
export const THEMES: Readonly<Record<string, ThemeManifest>> = Object.fromEntries(
  [DEFAULT_THEME, GALLERY_THEME, ROSHA_THEME].map(t => [t.id, t]),
);

export const DEFAULT_THEME_ID = DEFAULT_THEME.id;

/** The theme a store's id names; an unknown id, null or missing is the default theme. */
export function themeManifest(id: string | null | undefined): ThemeManifest {
  return (id && Object.hasOwn(THEMES, id) ? THEMES[id] : null) ?? DEFAULT_THEME;
}

/**
 * The theme id for GET /store's `theme`: a known id, else the default. `override` (THEME_OVERRIDE, local/dev only until
 * the API returns rosha) replaces "gallery" only, so a store switched to another theme is never forced back.
 */
export function storeThemeId(apiTheme: string | null | undefined, override?: string | null): string {
  if (override && apiTheme === 'gallery' && Object.hasOwn(THEMES, override)) return override;
  return themeManifest(apiTheme).id;
}

/** The theme, then the theme it extends, and so on (a loop or an unknown parent ends the chain). */
export function lineageOf(id: string | null | undefined): ThemeManifest[] {
  const chain: ThemeManifest[] = [];
  for (let theme: ThemeManifest | null = themeManifest(id); theme && !chain.includes(theme); ) {
    chain.push(theme);
    theme = theme.extends && Object.hasOwn(THEMES, theme.extends) ? THEMES[theme.extends] : null;
  }
  return chain;
}

const LATER_HOME: Partial<Record<HomeSection, HomeSection | null>> = { 'collections-grid': 'collections-bar', journal: null };

/**
 * The switches as the templates render them (docs/THEMES_PLAN.md, 2.2): values typed for later themes become the
 * nearest built one: compact-search → split, a split hero → full, collections-grid → collections-bar, the home journal
 * → nothing yet, bordered cards → plain, quick-add → none, sidebar filters → chips.
 */
export function renderable(layout: LayoutSwitches): LayoutSwitches {
  const home: HomeSection[] = [];
  for (const section of layout.home) {
    const shown = section in LATER_HOME ? LATER_HOME[section] : section;
    if (shown && !home.includes(shown)) home.push(shown);
  }
  return {
    ...layout,
    header: layout.header === 'compact-search' ? 'split' : layout.header,
    hero: layout.hero === 'split' ? 'full' : layout.hero,
    home,
    card: layout.card === 'bordered' ? 'plain' : layout.card,
    cardAction: 'none',
    collectionFilters: layout.collectionFilters === 'sidebar' ? 'chips' : layout.collectionFilters,
  };
}

/**
 * A theme with everything it inherits (following `extends`): the parent's switches, slots, settings and defaults, with
 * the theme's own over them, then the store's settings over the defaults (only keys the theme offers). A theme without a
 * parent must set every switch; the default theme's fill any gap so a broken manifest still renders.
 */
export function resolveTheme(id: string | null | undefined, settings: Record<string, unknown> | null = null): ResolvedTheme {
  const chain = lineageOf(id);
  const root = [...chain].reverse();
  const layout = Object.assign({}, DEFAULT_THEME.layout, ...root.map(t => t.layout)) as LayoutSwitches;
  const slots = Object.assign({}, ...root.map(t => t.slots ?? {}));
  const defs = new Map<string, SettingDef>();
  for (const theme of root) for (const def of theme.settings) defs.set(def.key, def);
  const merged: Record<string, unknown> = Object.assign({}, ...root.map(t => t.defaults));
  for (const [key, value] of Object.entries(settings ?? {})) if (defs.has(key)) merged[key] = value;
  return {
    id: chain[0].id,
    lineage: chain.map(t => t.id),
    stylesheet: chain[0].stylesheet,
    layout: renderable(layout),
    slots,
    settings: merged,
  };
}
