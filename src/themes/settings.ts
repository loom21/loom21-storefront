import type { SettingDef } from './types';

/**
 * The first set of theme settings (loom21 docs/THEMES_PLAN.md, 2.5), as the backend's registry defines them. Each manifest
 * lists the ones its theme offers; resolveTheme applies the store's (themeAttributes and StoreConfig turn them into
 * <html> attributes and CSS variables).
 */
export const SETTINGS = {
  accent: { key: 'accent', type: 'color' },
  fontPairing: { key: 'fontPairing', type: 'enum', values: ['classic', 'modern'] },
  tileRatio: { key: 'tileRatio', type: 'enum', values: ['1/1', '4/5', '3/4'] },
  cardStyle: { key: 'cardStyle', type: 'enum', values: ['plain', 'mat', 'bordered'] },
  paperTexture: { key: 'paperTexture', type: 'boolean' },
  colorScheme: { key: 'colorScheme', type: 'enum', values: ['auto', 'light'] },
  // The market theme's (loom21 docs/MARKET_PLAN.md, section 1): the grid's density (compact: the grid switch's compact
  // gap; comfortable: its airy one) and the showSatsInGrid switch.
  gridDensity: { key: 'gridDensity', type: 'enum', values: ['compact', 'comfortable'] },
  showSatsInGrid: { key: 'showSatsInGrid', type: 'boolean' },
} as const satisfies Record<string, SettingDef>;
