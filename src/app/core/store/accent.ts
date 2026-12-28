/** What small text needs against its ground (WCAG AA). */
const READABLE = 4.5;

const channels = (hex: string): number[] => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map(value => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The WCAG contrast of two #rrggbb colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** CSS's color-mix(in oklab, a percent%, b) of two #rrggbb colours, to measure what the browser will paint. */
export function mixOklab(a: string, percent: number, b: string): string {
  const [from, to] = [a, b].map(hex => {
    const [r, g, b] = channels(hex).map(value => {
      const c = value / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [l, m, s];
  });
  // Oklab is linear in these cube roots, so mixing them is mixing in Oklab.
  const [l, m, s] = from.map((c, i) => ((c * percent + to[i] * (100 - percent)) / 100) ** 3);
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return (
    '#' +
    rgb
      .map(c => {
        const encoded = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
        return Math.round(Math.min(1, Math.max(0, encoded)) * 255)
          .toString(16)
          .padStart(2, '0');
      })
      .join('')
  );
}

/** The colour itself when it reads on every ground, else the least mix with black or white that does. */
function readable(color: string, grounds: string[], towards: '#000000' | '#ffffff'): string {
  const from = channels(color);
  const to = channels(towards);
  for (let percent = 0; percent < 100; percent++) {
    const mixed = percent
      ? '#' +
        from
          .map((c, i) =>
            Math.round(c + ((to[i] - c) * percent) / 100)
              .toString(16)
              .padStart(2, '0'),
          )
          .join('')
      : color;
    if (grounds.every(ground => contrast(mixed, ground) >= READABLE)) return mixed;
  }
  return towards;
}

/** The default theme's --surface, light and dark (src/styles.scss): links stand on it and on --bg, which is easier to read on. */
const SURFACE = '#f5f5f7';
const SURFACE_DARK = '#1d1d22';

/**
 * The default theme's colour roles from the merchant's accent (a #rrggbb colour), so that any accent reads at 4.5:1 or
 * more. Buttons keep the accent: their text is white, or black where white doesn't read. Links and the focus ring are
 * the accent too, darker (lighter in dark mode) by as little as they need.
 */
export function defaultAccentRoles(accent: string): Record<string, string> {
  return {
    '--store-accent-text': contrast('#ffffff', accent) >= READABLE ? '#ffffff' : '#000000',
    '--store-accent-ink': readable(accent, [SURFACE], '#000000'),
    '--store-accent-ink-dark': readable(accent, [SURFACE_DARK], '#ffffff'),
  };
}

/** What a theme with the gallery's colour roles brings to them, from its theme.scss. */
interface RoleColours {
  /** Its light --surface, the darkest plain ground its links stand on in light mode. */
  surface: string;
  /** The dark ground its soft dark accent is mixed with. */
  darkGround: string;
  /** Its own text on the accent, where that reads. */
  text: string;
  /** Texts in the links' colour stand on the soft accent too (the gallery's status pill and step numbers). */
  inkOnSoft: boolean;
}
const GALLERY: RoleColours = { surface: '#eae5da', darkGround: '#14202e', text: '#f4f1ea', inkOnSoft: true };
export const MARKET_ROLES: RoleColours = { surface: '#f4f5f7', darkGround: '#1a1d21', text: '#ffffff', inkOnSoft: false };

/**
 * The gallery family's colour roles from the merchant's accent (a #rrggbb colour), so that any accent reads at 4.5:1 or
 * more. The ratios give the design plan's values for the default Prussian blue (#24456e). The market theme uses them too,
 * with its own colours.
 *
 * Text on the accent is the theme's own (cream, white), or white, or black, the first that reads. The deep accent (hover,
 * the footer's base) goes away from that text: darker, or lighter under black. Links in light mode are the accent, darker
 * by as little as they need; in dark mode they are mostly white: at 30% they stay above 5:1 on the dark --bg and --surface
 * even for a black accent.
 */
export function galleryAccentRoles(accent: string, theme: RoleColours = GALLERY): Record<string, string> {
  const { surface, darkGround, text, inkOnSoft } = theme;
  const onAccent = [text, '#ffffff'].find(color => contrast(color, accent) >= READABLE) ?? '#000000';
  const black = onAccent === '#000000';
  const deep = `color-mix(in oklab, ${accent} 85%, ${black ? 'white' : 'black'})`;
  return {
    '--store-accent': accent,
    '--store-accent-text': onAccent,
    // The footer's quieter text: a little of the band's colour in it, where that still reads.
    '--store-accent-text-soft':
      contrast(mixOklab(onAccent, 82, accent), accent) >= READABLE ? `color-mix(in oklab, ${onAccent} 82%, ${accent})` : onAccent,
    '--store-accent-deep': deep,
    '--store-accent-soft': `color-mix(in oklab, ${accent} 14%, white)`,
    '--store-accent-ink': readable(accent, inkOnSoft ? [surface, mixOklab(accent, 14, '#ffffff')] : [surface], '#000000'),
    '--store-accent-deep-dark': black ? deep : `color-mix(in oklab, ${accent} 65%, black)`,
    '--store-accent-soft-dark': `color-mix(in oklab, ${accent} 40%, ${darkGround})`,
    '--store-accent-ink-dark': `color-mix(in oklab, ${accent} 30%, white)`,
    // The logo on the footer's band is one colour with the text: white, or black on a light band.
    '--store-logo-invert': black ? '0' : '1',
    '--store-logo-blend': black ? 'multiply' : 'screen',
  };
}
