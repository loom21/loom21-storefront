import { APIRequestContext, Locator, Page, expect, test } from '@playwright/test';

// Theme settings and previews (loom21 docs/THEMES_PLAN.md, T4). GET /store's themeSettings come from the mock's
// __test/config { themeSettings }, and a preview token from { previews: { [token]: { theme, themeSettings } } }; any other
// token is expired (the saved look, preview: false), as in the real API.
const MOCK = 'http://localhost:5179';
const DEFAULT = 'http://localhost:4100';
const CACHED = 'http://localhost:4101'; // Bulgarian, with the 30-second page cache
const ROSHA = 'http://localhost:4103';
const GALLERY = 'http://localhost:4104';

const config = (request: APIRequestContext, data: object) => request.post(`${MOCK}/__test/config`, { data });

/** Every URL a page loads, until the network is quiet. */
async function requestsOf(page: Page, url: string): Promise<string[]> {
  const urls: string[] = [];
  page.on('request', r => urls.push(r.url()));
  await page.goto(url);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  return urls;
}

const fonts = (urls: string[]) => [
  ...new Set(urls.filter(u => u.includes('/fonts/')).map(u => /\/fonts\/([a-z-]+?)-(latin|cyrillic)/.exec(u)![1])),
];
const bodyVar = (page: Page, name: string) => page.evaluate(n => getComputedStyle(document.body).getPropertyValue(n).trim(), name);

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__test/reset`, { data: {} });
});

test.describe('default theme hero', () => {
  const heroImage = {
    thumb: `${MOCK}/img/shop/400/225.svg`,
    normal: `${MOCK}/img/shop/1600/900.svg`,
    large: `${MOCK}/img/shop/3200/1800.svg`,
    width: null,
    height: null,
  };

  test('without a photo the home keeps the name and description, a tagline or not', async ({ page, request }) => {
    await config(request, { tagline: 'Honey from our own hives' });
    await page.goto('/');
    await expect(page.locator('section.hero').getByRole('heading', { level: 1 })).toHaveText('Bee shop');
    await expect(page.getByTestId('split-hero')).toHaveCount(0);
  });

  test('a photo and a tagline: the photo beside the text, on top of it on a phone', async ({ page, request }) => {
    await config(request, { heroImage, tagline: 'Honey from our own hives\nJarred by hand' });
    await page.goto('/');
    const hero = page.getByTestId('split-hero');
    const picture = hero.getByTestId('hero-picture');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(hero.getByRole('heading', { level: 1 })).toHaveText('Honey from our own hives');
    await expect(hero.locator('.shero__sub')).toHaveText('Jarred by hand');
    await expect(page.locator('section.hero')).toHaveCount(0);
    await expect(page.locator('img[loading="eager"]')).toHaveCount(0);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', heroImage.large);
    const wide = { pic: (await picture.boundingBox())!, text: (await hero.locator('.shero__text').boundingBox())! };
    expect(wide.text.x).toBeGreaterThan(wide.pic.x + wide.pic.width);

    await page.setViewportSize({ width: 390, height: 844 });
    const phone = { pic: (await picture.boundingBox())!, text: (await hero.locator('.shero__text').boundingBox())! };
    expect(phone.text.y).toBeGreaterThanOrEqual(phone.pic.y + phone.pic.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test('a photo without a tagline: the name and description beside it', async ({ page, request }) => {
    await config(request, { heroImage });
    const answer = await request.get(`${MOCK}/storefront/v1/store`, { headers: { 'Loom21-Publishable-Key': 'l21_pk_live_test' } });
    const store = await answer.json();
    await page.goto('/');
    const hero = page.getByTestId('split-hero');
    await expect(hero.getByRole('heading', { level: 1 })).toHaveText(store.name);
    await expect(hero.locator('.shero__sub')).toHaveText(store.seoDescription);
  });
});

test.describe('theme settings', () => {
  // Dark on the device: colorScheme light must keep the light look.
  test.use({ colorScheme: 'dark' });

  test('the public gallery theme with every setting changed', async ({ page, request }) => {
    await config(request, {
      themeSettings: {
        accent: '#7a1f2b',
        fontPairing: 'modern',
        tileRatio: '4/5',
        cardStyle: 'bordered',
        paperTexture: true,
        colorScheme: 'light',
      },
    });
    const html = await (await request.get(`${GALLERY}/c/cyanotypes`)).text();
    // On <html> in the server's page, so the first paint is right.
    expect(html).toMatch(/<html[^>]* data-theme="gallery"/);
    for (const attr of [
      'data-fonts="modern"',
      'data-scheme="light"',
      'data-tile-ratio="4/5"',
      'data-card="bordered"',
      'data-paper(?:="")?[ >]',
    ])
      expect(html, attr).toMatch(new RegExp(`<html[^>]* ${attr}`));
    expect(html).toContain('<meta name="color-scheme" content="light">');

    const urls = await requestsOf(page, `${GALLERY}/c/cyanotypes`);
    // fontPairing modern: Inter only, Cormorant never downloaded.
    expect(fonts(urls)).toEqual(['inter']);
    await expect(page.locator('h1').first()).toHaveCSS('font-family', /^Inter,/);
    // accent: the roles follow it.
    expect(await bodyVar(page, '--accent')).toBe('#7a1f2b');
    // colorScheme light: the paper ground on a dark device, with its grain (paperTexture).
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(244, 241, 234)');
    await expect(page.locator('body')).toHaveCSS('background-image', /paper-grain\.png/);
    // tileRatio 4/5 and cardStyle bordered: portrait boxes in a thin line, no mat.
    const tile = page.getByTestId('tile').first();
    await expect(tile.locator('.gmat')).toHaveCount(0);
    const photo = tile.locator('.tile__photo');
    await expect(photo).toHaveCSS('outline-style', 'solid');
    const box = (await photo.boundingBox())!;
    expect(box.width / box.height).toBeCloseTo(0.8, 2);
  });

  test("the gallery theme's defaults: square mats, the classic pairing, no paper grain (rosha's is on)", async ({ page }) => {
    const urls = await requestsOf(page, `${GALLERY}/c/cyanotypes`);
    expect(fonts(urls).sort()).toEqual(['cormorant-garamond', 'inter']);
    await expect(page.locator('html')).toHaveAttribute('data-card', 'mat');
    await expect(page.getByTestId('tile').first().locator('.gmat')).toHaveCount(1);
    await expect(page.locator('body')).toHaveCSS('background-image', 'none');
    // Dark on a dark device (colorScheme auto).
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(20, 32, 46)');
    const box = (await page.getByTestId('tile').first().locator('.tile__photo').boundingBox())!;
    expect(box.width / box.height).toBeCloseTo(1, 2);

    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(`${ROSHA}/`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'rosha');
    await expect(page.locator('body')).toHaveCSS('background-image', /paper-grain\.png/);
  });

  test('cardStyle plain: no mats anywhere, the photos on their own', async ({ page, request }) => {
    await config(request, { themeSettings: { cardStyle: 'plain' } });
    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await expect(page.locator('html')).toHaveAttribute('data-card', 'plain');
    const mat = page.locator('.gphoto__mat');
    await expect(mat).toHaveCSS('padding-top', '0px');
    await expect(mat).toHaveCSS('box-shadow', 'none');
  });

  test('the default theme: the classic pairing and light only, the rest of its look as before', async ({ page, request }) => {
    await config(request, { themeSettings: { fontPairing: 'classic', colorScheme: 'light' } });
    const urls = await requestsOf(page, `${DEFAULT}/`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'default');
    await expect(page.locator('html')).toHaveAttribute('data-fonts', 'classic');
    expect(fonts(urls).sort()).toEqual(['cormorant-garamond', 'inter']);
    await expect(page.locator('.brand')).toHaveCSS('font-family', /^"Cormorant Garamond"/);
    await expect(page.locator('body')).toHaveCSS('font-family', /^Inter,/);
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    // The bee shop's accent from before theme settings is still its accent.
    expect(await bodyVar(page, '--accent')).toBe('#c47f00');
  });
});

test.describe('default theme accent', () => {
  /** The contrast of an element's text with the first solid colour behind it. */
  const textContrast = (locator: Locator) =>
    locator.evaluate(element => {
      const parts = (colour: string) => (colour.match(/[\d.]+/g) ?? []).map(Number);
      const luminance = (colour: string) => {
        const [r, g, b] = parts(colour).map(v => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      let ground: Element = element;
      while (parts(getComputedStyle(ground).backgroundColor)[3] === 0 && ground.parentElement) ground = ground.parentElement;
      const colours = [getComputedStyle(element).color, getComputedStyle(ground).backgroundColor];
      const [hi, lo] = colours.map(luminance).sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    });

  for (const colorScheme of ['light', 'dark'] as const)
    for (const accent of ['#c47f00', '#ffe600', '#101a40'])
      test(`${accent} reads on buttons and links, ${colorScheme}`, async ({ page, request }) => {
        await page.emulateMedia({ colorScheme });
        await config(request, { themeSettings: { accent } });
        await page.goto(`${DEFAULT}/p/raw-honey`);
        await page.waitForLoadState('networkidle');
        // No transition half way through the measuring.
        await page.addStyleTag({ content: '* { transition: none !important; }' });
        const button = page.getByTestId('add-to-cart');
        const [r, g, b] = [1, 3, 5].map(i => parseInt(accent.slice(i, i + 2), 16));
        // The button keeps the merchant's colour.
        await expect(button).toHaveCSS('background-color', `rgb(${r}, ${g}, ${b})`);
        expect(await textContrast(button)).toBeGreaterThanOrEqual(4.5);
        expect(await textContrast(page.locator('.footer a').first())).toBeGreaterThanOrEqual(4.5);

        await button.click();
        expect(await textContrast(page.locator('.cart-link__count'))).toBeGreaterThanOrEqual(4.5);
        await page.goto(`${DEFAULT}/cart`);
        await expect(page.getByTestId('cart-lines')).toBeVisible();
        expect(await textContrast(page.locator('.line .link-button'))).toBeGreaterThanOrEqual(4.5);
        expect(await textContrast(page.getByTestId('checkout'))).toBeGreaterThanOrEqual(4.5);
      });
});

test.describe('theme preview', () => {
  const previews = { previews: { good: { theme: 'gallery', themeSettings: { accent: '#7a1f2b', cardStyle: 'plain' } } } };

  test('shows the previewed theme with a label, noindex, and is never cached', async ({ page, request }) => {
    await config(request, previews);
    for (let i = 0; i < 2; i++) {
      const response = await request.get(`${CACHED}/p/raw-honey?preview=good`);
      expect(response.headers()['x-cache']).toBeUndefined();
      expect(response.headers()['cache-control']).toBe('no-store');
      expect(response.headers()['x-robots-tag']).toBe('noindex');
      const html = await response.text();
      expect(html).toMatch(/<html[^>]* data-theme="gallery"/);
      expect(html).toContain('<meta name="robots" content="noindex">');
      expect(html).toContain('data-testid="preview-label"');
    }
    // The saved look is untouched, and cached as before.
    await request.get(`${CACHED}/p/raw-honey`);
    const saved = await request.get(`${CACHED}/p/raw-honey`);
    expect(saved.headers()['x-cache']).toBe('HIT');
    const savedHtml = await saved.text();
    expect(savedHtml).toMatch(/<html[^>]* data-theme="default"/);
    expect(savedHtml).not.toContain('preview-label');

    // In the browser: the label stays while the shopper moves around (the app keeps the previewed look).
    await page.goto(`${CACHED}/p/raw-honey?preview=good`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('preview-label')).toHaveText('Преглед');
    await page.getByTestId('gallery-header').locator('a').first().click();
    await expect(page).toHaveURL(`${CACHED}/`);
    await expect(page.getByTestId('preview-label')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'gallery');
  });

  test('a client-rendered page asks GET /store for the preview from the browser', async ({ page, request }) => {
    await config(request, previews);
    await page.goto(`${DEFAULT}/cart?preview=good`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'gallery');
    await expect(page.getByTestId('preview-label')).toHaveText('Preview');
    const log = (await (await request.get(`${MOCK}/__test/log`)).json()) as { path: string; origin: string | null }[];
    expect(log.some(c => c.path === '/store?preview=good' && c.origin === DEFAULT)).toBe(true);
  });

  test('an expired token shows the saved look and a notice, on that page view only', async ({ page, request }) => {
    const response = await request.get(`${CACHED}/p/raw-honey?preview=expired`);
    expect(response.headers()['cache-control']).toBe('no-store');
    const html = await response.text();
    expect(html).toMatch(/<html[^>]* data-theme="default"/);
    expect(html).not.toContain('<meta name="robots" content="noindex">');
    expect(html).toContain('Прегледът е изтекъл. Отворете нов от админа.');

    await page.goto(`${DEFAULT}/?preview=expired`);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'default');
    await expect(page.getByTestId('preview-expired')).toHaveText('This preview has expired. Open a new one from the admin.');
    await expect(page.getByTestId('preview-label')).toHaveCount(0);
    await page.locator('main a[href^="/p/"]').first().click();
    await expect(page).toHaveURL(/\/p\//);
    await expect(page.getByTestId('preview-expired')).toHaveCount(0);
  });
});
