import { DEFAULT_THEME } from './default/manifest';
import { GALLERY_THEME } from './gallery/manifest';
import { ROSHA_THEME } from './rosha/manifest';
import { TEST_BLOCKS_THEME } from './test-blocks';
import type { CardStyle, HomeSection, LayoutSwitches, ResolvedTheme, SettingDef, ThemeManifest } from './types';

/** Every theme this storefront knows, by id. Their ids must be the API's theme enum (scripts/check-themes.mjs). */
export const THEMES: Readonly<Record<string, ThemeManifest>> = Object.fromEntries(
  [DEFAULT_THEME, GALLERY_THEME, ROSHA_THEME].map(t => [t.id, t]),
);

export const DEFAULT_THEME_ID = DEFAULT_THEME.id;

/**
 * Themes only the e2e tests use (test-blocks.ts): not in THEMES, nor in the API's theme enum, so no merchant can pick
 * one; resolved like the others when the mock names it.
 */
const TEST_THEMES: Readonly<Record<string, ThemeManifest>> = { [TEST_BLOCKS_THEME.id]: TEST_BLOCKS_THEME };
const KNOWN: Readonly<Record<string, ThemeManifest>> = { ...THEMES, ...TEST_THEMES };

/** The theme a store's id names; an unknown id, null or missing is the default theme. */
export function themeManifest(id: string | null | undefined): ThemeManifest {
  return (id && Object.hasOwn(KNOWN, id) ? KNOWN[id] : null) ?? DEFAULT_THEME;
}

/** The theme, then the theme it extends, and so on (a loop or an unknown parent ends the chain). */
export function lineageOf(id: string | null | undefined): ThemeManifest[] {
  const chain: ThemeManifest[] = [];
  for (let theme: ThemeManifest | null = themeManifest(id); theme && !chain.includes(theme); ) {
    chain.push(theme);
    theme = theme.extends && Object.hasOwn(KNOWN, theme.extends) ? KNOWN[theme.extends] : null;
  }
  return chain;
}

const LATER_HOME: Partial<Record<HomeSection, HomeSection | null>> = { journal: null };

/**
 * The switches as the templates render them (loom21 docs/THEMES_PLAN.md, 2.2): values typed for later themes become the
 * nearest built one: a split hero → full, the home journal → nothing yet, quick-add → none and sidebar filters → chips
 * (both M4). Every header, card style and home section but the journal is built (loom21 docs/MARKET_PLAN.md, M3).
 */
export function renderable(layout: LayoutSwitches): LayoutSwitches {
  const home: HomeSection[] = [];
  for (const section of layout.home) {
    const shown = section in LATER_HOME ? LATER_HOME[section] : section;
    if (shown && !home.includes(shown)) home.push(shown);
  }
  return {
    ...layout,
    hero: layout.hero === 'split' ? 'full' : layout.hero,
    home,
    cardAction: 'none',
    collectionFilters: layout.collectionFilters === 'sidebar' ? 'chips' : layout.collectionFilters,
  };
}

/** A setting's value as the theme takes it: a #rrggbb colour, one of the enum's values, true or false; else null. */
export function settingValue(def: SettingDef, value: unknown): unknown {
  switch (def.type) {
    case 'color':
      return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim() : null;
    case 'boolean':
      return typeof value === 'boolean' ? value : null;
    default:
      return typeof value === 'string' && def.values?.includes(value) ? value : null;
  }
}

/**
 * A theme with everything it inherits (following `extends`): the parent's switches, slots, settings and defaults, with
 * the theme's own over them, then the store's settings (GET /store's themeSettings) over the defaults: only keys the
 * theme offers, with a value of the setting's type (anything else keeps the default). The cardStyle setting is the card
 * switch. A theme without a parent must set every switch; the default theme's fill any gap so a broken manifest still
 * renders.
 */
export function resolveTheme(id: string | null | undefined, settings: Record<string, unknown> | null = null): ResolvedTheme {
  const chain = lineageOf(id);
  const root = [...chain].reverse();
  const layout = Object.assign({}, DEFAULT_THEME.layout, ...root.map(t => t.layout)) as LayoutSwitches;
  const slots = Object.assign({}, ...root.map(t => t.slots ?? {}));
  const defs = new Map<string, SettingDef>();
  for (const theme of root) for (const def of theme.settings) defs.set(def.key, def);
  const merged: Record<string, unknown> = Object.assign({}, ...root.map(t => t.defaults));
  for (const [key, value] of Object.entries(settings ?? {})) {
    const def = defs.get(key);
    const checked = def ? settingValue(def, value) : null;
    if (checked !== null) merged[key] = checked;
  }
  if (defs.has('cardStyle') && typeof merged['cardStyle'] === 'string') layout.card = merged['cardStyle'] as CardStyle;
  return {
    id: chain[0].id,
    lineage: chain.map(t => t.id),
    stylesheet: chain[0].stylesheet,
    layout: renderable(layout),
    slots,
    settings: merged,
  };
}

/**
 * The theme's settings as attributes for <html> (StoreConfig sets them, on the server too), which the theme stylesheets
 * read: data-fonts (fontPairing), data-scheme="light" (colorScheme light: no dark tokens), data-tile-ratio, data-card
 * (the card switch) and data-paper (paperTexture on); null removes one. The gallery family's only: tile ratio, card and
 * paper. The accent is set as CSS variables instead (StoreConfig).
 */
export function themeAttributes(theme: ResolvedTheme): Record<string, string | null> {
  const s = theme.settings;
  const gallery = theme.lineage.includes('gallery');
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  return {
    'data-fonts': text(s['fontPairing']),
    'data-scheme': s['colorScheme'] === 'light' ? 'light' : null,
    'data-tile-ratio': gallery ? text(s['tileRatio']) : null,
    'data-card': gallery ? theme.layout.card : null,
    'data-paper': gallery && s['paperTexture'] === true ? '' : null,
  };
}
