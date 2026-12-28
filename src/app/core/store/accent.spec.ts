import { MARKET_ROLES, contrast, defaultAccentRoles, galleryAccentRoles, mixOklab } from './accent';

/** A role as the browser paints it: a #rrggbb colour, or a color-mix in Oklab of two. */
const painted = (value: string): string => {
  const mix = /^color-mix\(in oklab, (\S+) (\d+)%, (\S+)\)$/.exec(value);
  const named: Record<string, string> = { white: '#ffffff', black: '#000000' };
  return mix ? mixOklab(mix[1], Number(mix[2]), named[mix[3]] ?? mix[3]) : value;
};

describe('galleryAccentRoles', () => {
  it('mixes as the browser does', () => {
    expect(mixOklab('#ff0000', 100, '#0000ff')).toBe('#ff0000');
    expect(mixOklab('#ffffff', 50, '#000000')).toBe('#636363');
    expect(mixOklab('#ff0000', 50, '#0000ff')).toBe('#8c53a2');
  });

  it("keeps the theme's own text and the accent as links where they read, as for the default accents", () => {
    expect(galleryAccentRoles('#24456e')).toMatchObject({
      '--store-accent-text': '#f4f1ea',
      '--store-accent-ink': '#24456e',
      '--store-accent-text-soft': 'color-mix(in oklab, #f4f1ea 82%, #24456e)',
      '--store-accent-deep': 'color-mix(in oklab, #24456e 85%, black)',
      '--store-logo-blend': 'screen',
    });
    expect(galleryAccentRoles('#0f766e', MARKET_ROLES)).toMatchObject({
      '--store-accent-text': '#ffffff',
      '--store-accent-ink': '#0f766e',
    });
  });

  it('puts black text and logo on a light accent, and lightens the deep one', () => {
    expect(galleryAccentRoles('#ffe600')).toMatchObject({
      '--store-accent-text': '#000000',
      '--store-accent-deep': 'color-mix(in oklab, #ffe600 85%, white)',
      '--store-accent-deep-dark': 'color-mix(in oklab, #ffe600 85%, white)',
      '--store-logo-invert': '0',
      '--store-logo-blend': 'multiply',
    });
  });

  it('gives 4.5:1 or more for any accent, light and dark, in the gallery family and market', () => {
    const steps = ['00', '33', '66', '99', 'cc', 'ff'];
    const themes = [
      { colours: undefined, light: ['#f4f1ea', '#eae5da'], dark: ['#14202e', '#1c2b3c'] },
      { colours: MARKET_ROLES, light: ['#ffffff', '#f4f5f7'], dark: ['#111316', '#1a1d21'] },
    ];
    for (const { colours, light, dark } of themes)
      for (const r of steps)
        for (const g of steps)
          for (const b of steps) {
            const accent = `#${r}${g}${b}`;
            const roles = galleryAccentRoles(accent, colours);
            const role = (name: string) => painted(roles[`--store-accent-${name}`]);
            const pairs: [string, string][] = [
              [role('text'), accent],
              [role('text-soft'), accent],
              [role('text'), role('deep')],
              [role('text'), role('deep-dark')],
              ...(colours ? light : [...light, role('soft')]).map((ground): [string, string] => [role('ink'), ground]),
              ...[...dark, role('soft-dark')].map((ground): [string, string] => [role('ink-dark'), ground]),
            ];
            for (const [text, ground] of pairs)
              expect(contrast(text, ground), `${accent}: ${text} on ${ground}`).toBeGreaterThanOrEqual(4.5);
          }
  });
});

describe('defaultAccentRoles', () => {
  it('keeps an accent that reads already, as links and under white text', () => {
    expect(defaultAccentRoles('#0f766e')).toMatchObject({ '--store-accent-text': '#ffffff', '--store-accent-ink': '#0f766e' });
    expect(defaultAccentRoles('#c47f00')['--store-accent-ink-dark']).toBe('#c47f00');
  });

  it('puts black text on an accent too light for white', () => {
    expect(contrast('#ffffff', '#c47f00')).toBeLessThan(4.5);
    expect(defaultAccentRoles('#c47f00')['--store-accent-text']).toBe('#000000');
  });

  it('gives 4.5:1 or more for any accent: on buttons, and as links on the page and the footer, light and dark', () => {
    const steps = ['00', '33', '66', '99', 'cc', 'ff'];
    for (const r of steps)
      for (const g of steps)
        for (const b of steps) {
          const accent = `#${r}${g}${b}`;
          const roles = defaultAccentRoles(accent);
          const pairs: [string, string][] = [
            [roles['--store-accent-text'], accent],
            [roles['--store-accent-ink'], '#ffffff'],
            [roles['--store-accent-ink'], '#f5f5f7'],
            [roles['--store-accent-ink-dark'], '#131316'],
            [roles['--store-accent-ink-dark'], '#1d1d22'],
          ];
          for (const [text, ground] of pairs) expect(contrast(text, ground), `${accent}: ${text} on ${ground}`).toBeGreaterThanOrEqual(4.5);
        }
  });
});
