import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { scriptJson } from '../app/core/json';
import { THEME_STYLES_TAG_ID, ThemeStyles } from '../app/core/tenant/tenant';

/**
 * The theme stylesheets' URLs (loom21 docs/THEMES_PLAN.md, T1). angular.json builds each src/themes/<id>/theme.scss as its own
 * stylesheet that no page links by itself (inject: false). The build names those theme-<id>.css without a content
 * hash, even with outputHashing "all", and with their version the static files are kept for a year (server/static-files.ts): so the server adds
 * it, the first 8 hex digits of the file's SHA-256, read once at start. StoreConfig links the store's theme only.
 * Without the files (ng serve: the dev server serves them itself), plain /theme-<id>.css.
 */
export function readThemeStyles(browserDir: string): ThemeStyles {
  let names: string[];
  try {
    names = readdirSync(browserDir);
  } catch {
    return {};
  }
  const styles: ThemeStyles = {};
  for (const name of names) {
    const match = /^(theme-[a-z0-9-]+)\.css$/.exec(name);
    if (!match) continue;
    const version = createHash('sha256')
      .update(readFileSync(join(browserDir, name)))
      .digest('hex')
      .slice(0, 8);
    styles[match[1]] = `/${name}?v=${version}`;
  }
  return styles;
}

/**
 * Writes the theme stylesheets' URLs into a page, for a client-rendered page (cart, checkout), whose StoreConfig links
 * its theme in the browser. Public: file names and versions.
 */
export function withThemeStyles(html: string, styles: ThemeStyles): string {
  const tag = `<script id="${THEME_STYLES_TAG_ID}" type="application/json">${scriptJson(styles)}</script>`;
  return html.includes('</head>') ? html.replace('</head>', () => `${tag}</head>`) : tag + html;
}
