import { Locator, Page, expect, test } from '@playwright/test';

// What the buyer presses in the cart and at checkout reads (4.5:1) in light and dark mode, in each theme with colour roles
// of its own. check-themes.mjs checks the tokens; this checks that the buttons use the right ones.
const MOCK = 'http://localhost:5179';
const STORES = [
  { name: 'gallery', base: 'http://localhost:4104', product: 'pulsatilla-vulgaris' },
  { name: 'rosha', base: 'http://localhost:4103', product: 'pulsatilla-vulgaris' },
  { name: 'market', base: 'http://localhost:4106', product: 'raw-honey' },
];

/** Each element's text and its contrast with the first solid colour behind it. */
const contrasts = (locator: Locator) =>
  locator.evaluateAll(elements => {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    // Painted, so any notation (oklab from color-mix too) comes out as red, green, blue, alpha.
    const paint = (colour: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = colour;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data];
    };
    const luminance = (colour: number[]) => {
      const [r, g, b] = colour.map(v => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    return elements.map(element => {
      let ground: Element = element;
      while (paint(getComputedStyle(ground).backgroundColor)[3] < 255 && ground.parentElement) ground = ground.parentElement;
      const colours = [getComputedStyle(element).color, getComputedStyle(ground).backgroundColor];
      const [hi, lo] = colours.map(c => luminance(paint(c))).sort((x, y) => y - x);
      // Its own text only: a child's is the child's. What is off is dimmed on purpose, and the hero's text is on a photo.
      const own = [...element.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent!.trim());
      const off = element.closest('script, style, option, :disabled, [aria-disabled="true"], .visually-hidden, .ghero');
      return { text: off ? '' : own.join(' ').trim(), ratio: (hi + 0.05) / (lo + 0.05) };
    });
  });
const textContrast = async (locator: Locator) => {
  await expect(locator).toBeVisible();
  return (await contrasts(locator))[0].ratio;
};

/** The page's texts under 4.5:1. */
async function unreadable(page: Page): Promise<string[]> {
  const texts = (await contrasts(page.locator('body *:visible'))).filter(t => t.text);
  expect(texts.length).toBeGreaterThan(10);
  return texts.filter(t => t.ratio < 4.5).map(t => `${t.text}: ${t.ratio.toFixed(2)}`);
}

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__test/reset`, { data: {} });
});

// A merchant's own accent, from very light to very dark: every text on the page reads, on the accent and as a link.
for (const { name, base, product } of STORES)
  for (const colorScheme of ['light', 'dark'] as const)
    for (const accent of ['#ffe600', '#c47f00', '#101a40'])
      test(`${name}, ${colorScheme}: every text reads with the accent ${accent}`, async ({ page, request }) => {
        await request.post(`${MOCK}/__test/config`, { data: { themeSettings: { accent } } });
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        for (const path of ['/', `/p/${product}`, '/cart', '/checkout']) {
          await page.goto(base + path);
          await page.waitForLoadState('networkidle');
          await page.addStyleTag({ content: '* { transition: none !important; }' });
          if (path.startsWith('/p/')) {
            await page.getByTestId('add-to-cart').click();
            await expect(page.getByTestId('cart-count')).toHaveText('1');
          }
          if (path === '/checkout') await expect(page.getByTestId('pay')).toBeEnabled();
          expect(await unreadable(page), path).toEqual([]);
        }
        const pay = page.getByTestId('pay');
        await pay.hover();
        expect(await textContrast(pay), 'pay, hovered').toBeGreaterThanOrEqual(4.5);
      });

for (const { name, base, product } of STORES)
  for (const colorScheme of ['light', 'dark'] as const)
    test(`${name}, ${colorScheme}: the cart's and checkout's buttons read`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto(`${base}/p/${product}`);
      await page.waitForLoadState('networkidle');
      await page.getByTestId('add-to-cart').click();
      await expect(page.getByTestId('cart-count')).toHaveText('1');

      await page.goto(`${base}/cart`);
      await expect(page.getByTestId('cart-total')).toBeVisible();
      // No transition half way through the measuring.
      await page.addStyleTag({ content: '* { transition: none !important; }' });
      expect(await textContrast(page.getByTestId('checkout')), 'to checkout').toBeGreaterThanOrEqual(4.5);
      expect(await textContrast(page.locator('.link-button').first()), 'remove').toBeGreaterThanOrEqual(4.5);

      await page.goto(`${base}/checkout`);
      await expect(page.getByTestId('pay')).toBeEnabled();
      await page.addStyleTag({ content: '* { transition: none !important; }' });
      const pay = page.getByTestId('pay');
      expect(await textContrast(pay), 'pay').toBeGreaterThanOrEqual(4.5);
      expect(await textContrast(page.getByTestId('promo-have')), 'promo code').toBeGreaterThanOrEqual(4.5);
      await pay.hover();
      expect(await textContrast(pay), 'pay, hovered').toBeGreaterThanOrEqual(4.5);
    });

for (const { name, base, product } of [...STORES, { name: 'default', base: 'http://localhost:4100', product: 'raw-honey' }])
  for (const colorScheme of ['light', 'dark'] as const)
    test(`${name}, ${colorScheme}: the buttons that keep or cancel an order read`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto(`${base}/p/${product}`);
      await page.waitForLoadState('networkidle');
      await page.getByTestId('add-to-cart').click();
      await expect(page.getByTestId('cart-count')).toHaveText('1');
      await page.goto(`${base}/checkout`);
      await page.getByTestId('email').fill('maria@example.com');
      await page.getByTestId('shipping').getByRole('radio').first().check();
      await page.getByTestId('pay').click();
      await page.getByTestId('cancel').click();
      await page.addStyleTag({ content: '* { transition: none !important; }' });
      expect(await textContrast(page.getByTestId('cancel-no')), 'keep').toBeGreaterThanOrEqual(4.5);
      const yes = page.getByTestId('cancel-yes');
      expect(await textContrast(yes), 'cancel').toBeGreaterThanOrEqual(4.5);
      await yes.hover();
      expect(await textContrast(yes), 'cancel, hovered').toBeGreaterThanOrEqual(4.5);
    });
