import type { Type } from '@angular/core';

/**
 * The theme contract (loom21 docs/THEMES_PLAN.md, section 2). A theme is a folder under src/themes: manifest.ts (this file's
 * ThemeManifest), theme.scss (its tokens and rules under :root[data-theme='<id>'], built as the theme-<id> stylesheet)
 * and optional slot components. Values marked "later" are typed now; resolveTheme renders the nearest built one.
 */

/** split: brand, then search and links (default). centered: brand, a centred nav row, icons (gallery). compact-search: later (market), as split. */
export type HeaderStyle = 'centered' | 'split' | 'compact-search';
export type NavSource = 'pages' | 'collections' | 'both';
/** full: the hero photo with its caption and the tagline under it. none: the store's name and description. split: later, as full. */
export type HeroStyle = 'full' | 'split' | 'none';
/** collections-grid: later, as collections-bar. journal: later, nothing yet. */
export type HomeSection = 'spotlights' | 'collections-bar' | 'collections-grid' | 'available' | 'new' | 'about' | 'promise' | 'journal';
/**
 * The cardStyle setting, where a theme offers it. In the gallery family: mat, each photo in a mounted mat; plain, the
 * photo on its own; bordered, the photo in a thin line. The default grid's card is the same for all three.
 */
export type CardStyle = 'plain' | 'mat' | 'bordered';
/** quick-add: later (market), as none. */
export type CardAction = 'none' | 'quick-add';
/** toggle: "Available only" (gallery). chips: later, nothing yet. sidebar: later (market), as chips. */
export type CollectionFilters = 'toggle' | 'chips' | 'sidebar';
export type ProductLayout = 'gallery-left' | 'stacked';
/** band: the accent band with four columns (gallery). plain: links on the surface (default). */
export type FooterStyle = 'plain' | 'band';

export interface GridSwitch {
  desktop: 3 | 4 | 5;
  tablet: 2 | 3;
  phone: 1 | 2;
  density: 'airy' | 'compact';
}

export interface LayoutSwitches {
  header: HeaderStyle;
  nav: NavSource;
  hero: HeroStyle;
  /** The order of the home page's sections. */
  home: HomeSection[];
  grid: GridSwitch;
  card: CardStyle;
  cardAction: CardAction;
  showSatsInGrid: boolean;
  collectionFilters: CollectionFilters;
  productLayout: ProductLayout;
  stickyBuyBar: boolean;
  footer: FooterStyle;
}

/** Named places a theme can fill with its own component (empty by default; the page shows its fallback). */
export type SlotName = 'section-divider' | 'footer-art' | 'home-after-hero' | 'product-after-actions';
export const SLOT_NAMES: readonly SlotName[] = ['section-divider', 'footer-art', 'home-after-hero', 'product-after-actions'];

/** A setting the merchant can change (loom21 docs/THEMES_PLAN.md, 2.5); mirrors the backend's schema. */
export interface SettingDef {
  key: string;
  type: 'color' | 'enum' | 'boolean';
  /** An enum's values. */
  values?: readonly string[];
}

export type SlotLoader = () => Promise<Type<unknown>>;

export interface ThemeManifest {
  /** Matches the backend registry and the OpenAPI enum. */
  id: string;
  name: { bg: string; en: string };
  visibility: 'public' | 'private';
  /** A theme it builds on: its switches, slots and defaults are inherited, and its stylesheet compiles the parent's rules. */
  extends?: string;
  /** The stylesheet bundle (angular.json, inject: false), e.g. 'theme-gallery'. */
  stylesheet: string;
  /** All of them for a theme without `extends`; only the ones it changes otherwise. */
  layout: Partial<LayoutSwitches>;
  settings: SettingDef[];
  defaults: Record<string, unknown>;
  /** Lazy-loaded: a store loads only its own theme's components. */
  slots?: Partial<Record<SlotName, SlotLoader>>;
  /** /themes/<id>/preview.webp (the admin's picker). */
  preview: string;
}

/** A theme with its ancestors merged in (resolveTheme). */
export interface ResolvedTheme {
  id: string;
  /** The theme, then the one it extends, and so on: ['rosha', 'gallery']. */
  lineage: string[];
  stylesheet: string;
  /** As the templates render them: values not built yet are replaced by their fallback. */
  layout: LayoutSwitches;
  slots: Partial<Record<SlotName, SlotLoader>>;
  /** The theme's defaults with the store's settings over them (each checked: settingValue). */
  settings: Record<string, unknown>;
}
