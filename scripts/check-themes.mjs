// The theme contract (loom21 docs/THEMES_PLAN.md, section 2), checked before the unit tests (npm test). For every theme folder
// under src/themes: its manifest's id is the folder's name, a theme id the API knows (the OpenAPI enum of Store.theme,
// npm run api:fetch; and every id there has a folder) and its stylesheet bundle is built by angular.json without being
// injected; its
// theme.scss compiles; under :root[data-theme=<id>] it defines every required token, in light and in dark (on top of
// styles.scss's :root, which every store loads); and --fg on --bg, --muted on --bg, --accent-text on --accent and
// --accent-ink on --bg reach 4.5:1 with the theme's default colours.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { compile } from 'sass';

const root = new URL('../', import.meta.url);
const path = p => new URL(p, root);

const REQUIRED = `
  --bg --surface --fg --muted --border
  --accent --accent-deep --accent-soft --accent-ink --accent-text
  --font-display --font-body --display-weight --display-features
  --radius --radius-sm
  --space-section --space-block --gap-grid
  --tile-ratio
  --card-bg --card-pad --card-line --card-shadow --card-shadow-hover
  --header-bg --header-fg --footer-bg --footer-fg
  --focus-ring`
  .trim()
  .split(/\s+/);

const PAIRS = [
  ['--fg', '--bg'],
  ['--muted', '--bg'],
  ['--accent-text', '--accent'],
  ['--accent-ink', '--bg'],
];

// Known contrast failures, kept as they are because T1 must not change a pixel. Each one is reported, not failed;
// remove an entry once the theme is fixed (the check then fails if it comes back).
const KNOWN = {
  // Default links are the accent itself, #1f6feb, on the dark page: 4.0:1. Fixing it changes default stores' look.
  'default dark --accent-ink on --bg': 'links on the dark default page are the accent (fix with a lighter --accent-ink)',
};

let problems = 0;
const fail = message => {
  console.error(`check-themes: ${message}`);
  problems++;
};

// --- A small CSS reader: rules with their selectors, inside @media or not. ---
function blocks(css) {
  const out = [];
  let i = 0;
  const parse = (media, end) => {
    let start = i;
    while (i < css.length) {
      const c = css[i];
      if (c === '/' && css[i + 1] === '*') {
        i = css.indexOf('*/', i + 2) + 2;
        start = i;
        continue;
      }
      if (c === '"' || c === "'") {
        i = css.indexOf(c, i + 1) + 1;
        continue;
      }
      if (c === '}') {
        i++;
        return;
      }
      if (c === ';' && end) {
        // a statement at this level (@charset, @import…)
        i++;
        start = i;
        continue;
      }
      if (c === '{') {
        const prelude = css.slice(start, i).trim();
        i++;
        if (prelude.startsWith('@media')) parse(prelude, true);
        else if (prelude.startsWith('@')) skip();
        else {
          const bodyStart = i;
          skip();
          out.push({ media, selector: prelude, body: css.slice(bodyStart, i - 1) });
        }
        start = i;
        continue;
      }
      i++;
    }
  };
  const skip = () => {
    let depth = 1;
    while (i < css.length && depth) {
      const c = css[i];
      if (c === '"' || c === "'") i = css.indexOf(c, i + 1);
      else if (c === '{') depth++;
      else if (c === '}') depth--;
      i++;
    }
  };
  parse(null, true);
  return out;
}

function declarations(body) {
  const decls = {};
  let depth = 0;
  let quote = null;
  let current = '';
  const push = () => {
    const at = current.indexOf(':');
    if (at > 0) {
      const name = current.slice(0, at).trim();
      if (name.startsWith('--')) decls[name] = current.slice(at + 1).trim();
    }
    current = '';
  };
  for (const c of body.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ';' && depth === 0) {
      push();
      continue;
    }
    current += c;
  }
  push();
  return decls;
}

const DARK = /prefers-color-scheme:\s*dark/;
const selectorsOf = rule => rule.selector.split(',').map(s => s.trim());

/** The custom properties on the root (`:root`, or the theme's root with or without `body`), light and dark. */
function tokens(css, isRoot) {
  const light = {};
  const dark = {};
  for (const rule of blocks(css)) {
    if (!selectorsOf(rule).some(isRoot)) continue;
    if (rule.media && !DARK.test(rule.media)) continue;
    Object.assign(rule.media ? dark : light, declarations(rule.body));
  }
  return { light, dark };
}

// --- Colours ---
function resolve(value, vars, seen = new Set()) {
  return value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/g, (_, name, fallback) => {
    if (seen.has(name)) return fallback ?? '';
    if (name in vars) return resolve(vars[name], vars, new Set([...seen, name]));
    return fallback !== undefined ? resolve(fallback.trim(), vars, seen) : '';
  });
}

function rgb(text) {
  const value = text.trim().toLowerCase();
  if (value === 'white') return [255, 255, 255];
  if (value === 'black') return [0, 0, 0];
  let m = /^#([0-9a-f]{3})$/.exec(value);
  if (m) return [...m[1]].map(h => parseInt(h + h, 16));
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(value);
  if (m) return [0, 2, 4].map(k => parseInt(m[1].slice(k, k + 2), 16));
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(value);
  if (m) return [m[1], m[2], m[3]].map(Number);
  return null;
}

const luminance = ([r, g, b]) =>
  [r, g, b]
    .map(c => c / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, k) => sum + c * [0.2126, 0.7152, 0.0722][k], 0);
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// --- The checks ---
const angular = JSON.parse(readFileSync(path('angular.json'), 'utf8'));
const styles = Object.values(angular.projects)[0].architect.build.options.styles;
const openapi = JSON.parse(readFileSync(path('openapi/storefront-v1.json'), 'utf8'));
const apiEnum = openapi.components?.schemas?.StoreResponse?.properties?.theme?.enum;
if (!Array.isArray(apiEnum)) fail('openapi/storefront-v1.json: StoreResponse.theme has no enum (npm run api:fetch)');
const knownIds = apiEnum ?? [];

// The dark tokens' root is guarded by the colorScheme setting (data-scheme="light": no dark tokens).
const LIGHT_GUARD = String.raw`:not\(\[data-scheme=["']?light["']?\]\)`;
const baseRoot = new RegExp(String.raw`^:root(?::where\(${LIGHT_GUARD}\))?$`);
const base = tokens(compile(new URL('src/styles.scss', root).pathname.replace(/^\/([A-Za-z]:)/, '$1')).css, s => baseRoot.test(s));

const themesDir = path('src/themes/');
const folders = readdirSync(themesDir, { withFileTypes: true })
  .filter(d => d.isDirectory())
  .map(d => d.name);
const ids = new Set();
for (const folder of folders) {
  const manifest = readFileSync(new URL(`${folder}/manifest.ts`, themesDir), 'utf8');
  const id = /\bid:\s*'([^']+)'/.exec(manifest)?.[1];
  const stylesheet = /\bstylesheet:\s*'([^']+)'/.exec(manifest)?.[1];
  const parent = /\bextends:\s*'([^']+)'/.exec(manifest)?.[1];
  ids.add(id);
  if (id !== folder) fail(`src/themes/${folder}: the manifest's id is "${id}", not the folder's name`);
  if (!knownIds.includes(id)) fail(`${id}: not a theme id the API knows (OpenAPI enum: ${knownIds.join(', ')})`);
  if (parent && !folders.includes(parent)) fail(`${id}: extends "${parent}", which is not a theme`);
  if (stylesheet !== `theme-${id}`) fail(`${id}: its stylesheet must be "theme-${id}", not "${stylesheet}"`);
  const entry = styles.find(s => typeof s === 'object' && s.bundleName === stylesheet);
  if (!entry || entry.input !== `src/themes/${folder}/theme.scss` || entry.inject !== false)
    fail(`${id}: angular.json must build src/themes/${folder}/theme.scss as { bundleName: "${stylesheet}", inject: false }`);

  const file = new URL(`${folder}/theme.scss`, themesDir);
  if (!existsSync(file)) {
    fail(`${id}: src/themes/${folder}/theme.scss is missing`);
    continue;
  }
  let css;
  try {
    css = compile(file.pathname.replace(/^\/([A-Za-z]:)/, '$1')).css;
  } catch (e) {
    fail(`${id}: theme.scss does not compile: ${e.message}`);
    continue;
  }
  const themeRoot = new RegExp(String.raw`^:root(?::where\()?\[data-theme=["']?${id}["']?\](?:${LIGHT_GUARD})?\)?$`);
  const own = tokens(css, s => themeRoot.test(s.replace(/\s+body$/, '')));
  if (!Object.keys(own.light).length) fail(`${id}: no tokens under :root[data-theme='${id}']`);

  for (const [scheme, vars] of [
    ['light', { ...base.light, ...own.light }],
    ['dark', { ...base.light, ...own.light, ...base.dark, ...own.dark }],
  ]) {
    for (const token of REQUIRED) if (!(token in vars)) fail(`${id} ${scheme}: ${token} is not defined`);
    for (const [fg, bg] of PAIRS) {
      const key = `${id} ${scheme} ${fg} on ${bg}`;
      const [a, b] = [fg, bg].map(t => rgb(resolve(vars[t] ?? '', vars)));
      if (!a || !b) {
        fail(`${key}: can't read the colours (${resolve(vars[fg] ?? '', vars)} / ${resolve(vars[bg] ?? '', vars)})`);
        continue;
      }
      const ratio = contrast(a, b);
      if (ratio >= 4.5) {
        if (KNOWN[key]) fail(`${key} is ${ratio.toFixed(2)}:1 now: remove it from KNOWN`);
      } else if (KNOWN[key]) console.warn(`check-themes: known: ${key} is ${ratio.toFixed(2)}:1 (${KNOWN[key]})`);
      else fail(`${key} is ${ratio.toFixed(2)}:1, under 4.5:1`);
    }
  }
}
for (const id of knownIds) if (!ids.has(id)) fail(`no theme folder for "${id}"`);

if (problems) process.exit(1);
console.log(`themes: ${[...ids].join(', ')}: every token in light and dark, contrast checked.`);
