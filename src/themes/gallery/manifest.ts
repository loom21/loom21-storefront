import { SETTINGS } from '../settings';
import type { ThemeManifest } from '../types';

/**
 * Artists, makers, small studios (loom21 docs/DESIGN_PASS_PLAN.md, loom21 docs/SIGNATURE_PLAN.md): paper, a display serif, mounted
 * tiles that never crop the work, an accent band for a footer. No slot components: section titles sit under a thin rule.
 */
export const GALLERY_THEME: ThemeManifest = {
  id: 'gallery',
  name: { bg: 'Галерия', en: 'Gallery' },
  visibility: 'public',
  stylesheet: 'theme-gallery',
  layout: {
    // Paper and translucent: the brand left, one nav row centred (Shop, Journal, the content pages), icons right.
    header: 'centered',
    nav: 'pages',
    hero: 'full',
    home: ['collections-bar', 'spotlights', 'available', 'about', 'promise'],
    grid: { desktop: 3, tablet: 2, phone: 2, density: 'airy' },
    card: 'mat',
    cardAction: 'none',
    showSatsInGrid: false,
    collectionFilters: 'toggle',
    productLayout: 'gallery-left',
    stickyBuyBar: true,
    footer: 'band',
    // Its home has no "new" section; as the default's.
    newCount: 12,
  },
  settings: [SETTINGS.accent, SETTINGS.fontPairing, SETTINGS.tileRatio, SETTINGS.cardStyle, SETTINGS.paperTexture, SETTINGS.colorScheme],
  // As the backend's registry: a public theme starts without the paper grain (rosha turns it on).
  defaults: { accent: '#24456E', fontPairing: 'classic', tileRatio: '1/1', cardStyle: 'mat', paperTexture: false, colorScheme: 'auto' },
  preview: '/themes/gallery/preview.webp',
};
