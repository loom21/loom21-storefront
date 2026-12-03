import type { ThemeManifest } from '../types';

/**
 * Nadya Roshá's private theme: the gallery theme with her botanicals, the sprig over section titles and a cyanotype
 * print along the footer band, and Cormorant's standard Cyrillic forms ("locl" off, in theme.scss).
 */
export const ROSHA_THEME: ThemeManifest = {
  id: 'rosha',
  name: { bg: 'Роша', en: 'Rosha' },
  visibility: 'private',
  extends: 'gallery',
  stylesheet: 'theme-rosha',
  layout: {},
  settings: [],
  defaults: { paperTexture: true },
  slots: {
    'section-divider': () => import('./section-divider.component').then(m => m.SectionDividerComponent),
    'footer-art': () => import('./footer-art.component').then(m => m.FooterArtComponent),
  },
  preview: '/themes/rosha/preview.webp',
};
