/**
 * The store's browser-tab icon: the first letter of its name on its accent colour, as an SVG data address. The
 * merchant's logo isn't used: loom21 logos are wide (up to 600×200) and unreadable at 16 px. public/favicon.ico is
 * only the fallback for a page rendered without a store and for browsers that ask for /favicon.ico by themselves.
 */
export function storeIconHref(name: string, accent: string): string {
  const color = /^#[0-9a-f]{6}$/i.test(accent) ? accent : '#1f6feb';
  const letter = initial(name);
  const ink = prefersDarkInk(color) ? '#111111' : '#ffffff';
  const glyph = letter
    ? `<text x="32" y="44" text-anchor="middle" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" font-size="38" font-weight="600" fill="${ink}">${escapeXml(letter)}</text>`
    : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${color}"/>${glyph}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** The name's first letter or digit (a whole character, so Cyrillic and emoji stay intact), upper case. */
function initial(name: string): string {
  for (const char of name.trim()) if (/[\p{L}\p{N}]/u.test(char)) return char.toLocaleUpperCase();
  return '';
}

/** Black text reads better than white on this colour (WCAG contrast of each against it). */
function prefersDarkInk(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (l + 0.05) / 0.05 > 1.05 / (l + 0.05);
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
