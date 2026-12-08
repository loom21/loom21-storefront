import { SETTINGS } from './settings';
import type { ThemeManifest } from './types';

/**
 * Test only (loom21 docs/MARKET_PLAN.md, M3): every building block the market theme will use, switched on, so the e2e
 * tests (e2e/blocks.spec.ts) can show them before a public theme does. Not a theme merchants can pick: its id is not in
 * the API's theme enum, so no store's GET /store names it except the e2e mock's (config `theme: 'test-blocks'`). It has
 * no folder or stylesheet of its own: the default theme's bundle, with the base tokens (its rules don't apply under
 * this data-theme), which the blocks' styles fall back to.
 */
export const TEST_BLOCKS_THEME: ThemeManifest = {
  id: 'test-blocks',
  name: { bg: 'Тест на блоковете', en: 'Building blocks test' },
  visibility: 'private',
  stylesheet: 'theme-default',
  layout: {
    header: 'compact-search',
    nav: 'collections',
    hero: 'none',
    home: ['collections-grid', 'new'],
    grid: { desktop: 4, tablet: 3, phone: 2, density: 'compact' },
    card: 'bordered',
    // M4 builds quick-add and the sidebar; until then they render as none and chips.
    cardAction: 'quick-add',
    showSatsInGrid: true,
    collectionFilters: 'sidebar',
    productLayout: 'gallery-left',
    stickyBuyBar: false,
    footer: 'plain',
    newCount: 8,
  },
  settings: [SETTINGS.accent, SETTINGS.colorScheme],
  defaults: { accent: '#0F766E', colorScheme: 'auto' },
  preview: '/themes/default/preview.webp',
};
