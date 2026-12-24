import { storeIconHref } from './store-icon';

const svgOf = (href: string) => decodeURIComponent(href.replace('data:image/svg+xml,', ''));

describe('storeIconHref', () => {
  it('shows the first letter of the name on the accent', () => {
    const svg = svgOf(storeIconHref('bees & honey', '#24456e'));
    expect(svg).toContain('fill="#24456e"');
    expect(svg).toContain('fill="#ffffff">B</text>');
  });

  it('takes a whole Cyrillic letter, skipping leading punctuation', () => {
    expect(svgOf(storeIconHref('  „пчелин“', '#24456e'))).toContain('>П</text>');
  });

  it('uses dark text on a light accent', () => {
    expect(svgOf(storeIconHref('Rosha', '#f5d76e'))).toContain('fill="#111111">R</text>');
  });

  it('escapes the letter and falls back for a bad accent or no letter', () => {
    const svg = svgOf(storeIconHref('***', 'red'));
    expect(svg).toContain('fill="#1f6feb"');
    expect(svg).not.toContain('<text');
  });
});
