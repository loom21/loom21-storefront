import { SETTINGS } from '../settings';
import type { ThemeManifest } from '../types';

/** Any store: system fonts, white or dark ground, the accent for links and buttons. */
export const DEFAULT_THEME: ThemeManifest = {
  id: 'default',
  name: { bg: 'Основна', en: 'Default' },
  visibility: 'public',
  stylesheet: 'theme-default',
  layout: {
    header: 'split',
    nav: 'pages',
    // The merchant's hero photo beside the text (as market's); without one, the store's name and description.
    hero: 'split-photo',
    home: ['collections-bar', 'spotlights', 'new'],
    // The default grid fills columns of at least 200px: 5 on a desktop, 3 on a tablet, 1 on a phone.
    grid: { desktop: 5, tablet: 3, phone: 1, density: 'airy' },
    card: 'plain',
    cardAction: 'none',
    showSatsInGrid: true,
    collectionFilters: 'chips',
    productLayout: 'gallery-left',
    stickyBuyBar: false,
    footer: 'plain',
    newCount: 12,
  },
  // fontPairing: modern keeps the system fonts here (no download, as before); classic is Cormorant Garamond and Inter.
  settings: [SETTINGS.accent, SETTINGS.fontPairing, SETTINGS.colorScheme],
  defaults: { accent: '#1F6FEB', fontPairing: 'modern', colorScheme: 'auto' },
  preview: '/themes/default/preview.webp',
};
