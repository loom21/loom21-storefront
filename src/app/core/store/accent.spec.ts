import { contrast, defaultAccentRoles } from './accent';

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
