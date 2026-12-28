import { Locator, expect, test } from '@playwright/test';

// What the buyer presses in the cart and at checkout reads (4.5:1) in light and dark mode, in each theme with colour roles
// of its own. check-themes.mjs checks the tokens; this checks that the buttons use the right ones.
const MOCK = 'http://localhost:5179';
const STORES = [
  { name: 'gallery', base: 'http://localhost:4104', product: 'pulsatilla-vulgaris' },
  { name: 'rosha', base: 'http://localhost:4103', product: 'pulsatilla-vulgaris' },
  { name: 'market', base: 'http://localhost:4106', product: 'raw-honey' },
];

/** The contrast of an element's text with the first solid colour behind it. */
const textContrast = (locator: Locator) =>
  locator.evaluate(element => {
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
    let ground: Element = element;
    while (paint(getComputedStyle(ground).backgroundColor)[3] < 255 && ground.parentElement) ground = ground.parentElement;
    const colours = [getComputedStyle(element).color, getComputedStyle(ground).backgroundColor];
    const [hi, lo] = colours.map(c => luminance(paint(c))).sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  });

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__test/reset`, { data: {} });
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
