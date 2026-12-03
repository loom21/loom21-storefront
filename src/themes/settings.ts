import type { SettingDef } from './types';

/**
 * The first set of theme settings (docs/THEMES_PLAN.md, 2.5), as the backend's registry defines them. Each manifest
 * lists the ones its theme offers. The storefront applies them from T4 on; until then only the defaults matter.
 */
export const SETTINGS = {
  accent: { key: 'accent', type: 'color' },
  fontPairing: { key: 'fontPairing', type: 'enum', values: ['classic', 'modern'] },
  tileRatio: { key: 'tileRatio', type: 'enum', values: ['1/1', '4/5', '3/4'] },
  cardStyle: { key: 'cardStyle', type: 'enum', values: ['plain', 'mat', 'bordered'] },
  paperTexture: { key: 'paperTexture', type: 'boolean' },
  colorScheme: { key: 'colorScheme', type: 'enum', values: ['auto', 'light'] },
} as const satisfies Record<string, SettingDef>;
