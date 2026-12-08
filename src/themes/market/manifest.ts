import { SETTINGS } from '../settings';
import type { ThemeManifest } from '../types';

/**
 * Retailers, wholesalers and catalogue shops with hundreds of products (loom21 docs/MARKET_PLAN.md, section 1): a search
 * field in the bar, the collections as tiles, the filters sidebar, bordered cards with a stock badge and quick-add, in
 * a neutral white and grey with one accent. Inter only.
 */
export const MARKET_THEME: ThemeManifest = {
  id: 'market',
  name: { bg: 'Пазар', en: 'Market' },
  visibility: 'public',
  stylesheet: 'theme-market',
  layout: {
    header: 'compact-search',
    nav: 'collections',
    // The picture beside the tagline and the hero link (only what the merchant set; nothing without any of them).
    hero: 'split',
    // Spotlights only when the merchant has active ones.
    home: ['spotlights', 'collections-grid', 'new', 'available'],
    // 5 columns from 1440px too (theme.scss).
    grid: { desktop: 4, tablet: 3, phone: 2, density: 'compact' },
    card: 'bordered',
    cardAction: 'quick-add',
    showSatsInGrid: true,
    newCount: 8,
    collectionFilters: 'sidebar',
    productLayout: 'gallery-left',
    stickyBuyBar: true,
    footer: 'plain',
  },
  settings: [SETTINGS.accent, SETTINGS.colorScheme, SETTINGS.tileRatio, SETTINGS.gridDensity, SETTINGS.showSatsInGrid],
  // As the backend's registry.
  defaults: { accent: '#0f766e', colorScheme: 'auto', tileRatio: '1/1', gridDensity: 'compact', showSatsInGrid: true },
  preview: '/themes/market/preview.webp',
};
