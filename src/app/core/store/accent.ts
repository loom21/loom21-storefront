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

/** The colour itself when it reads on the ground, else the least mix with black or white that does. */
function readable(color: string, ground: string, towards: '#000000' | '#ffffff'): string {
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
    if (contrast(mixed, ground) >= READABLE) return mixed;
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
    '--store-accent-ink': readable(accent, SURFACE, '#000000'),
    '--store-accent-ink-dark': readable(accent, SURFACE_DARK, '#ffffff'),
  };
}
