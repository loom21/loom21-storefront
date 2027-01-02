import { APIRequestContext, Page, expect, test } from '@playwright/test';

// The market theme (loom21 docs/MARKET_PLAN.md, M5) on its own store: 4106, key l21_pk_live_market, no page cache. The
// mock gives it the bee shop's catalogue with 116 more products (120 in all: Honey 60, Candles 59 and the hive
// inspection), brands and the size, colour and material filters on, and photos from the mock itself. The building blocks
// themselves are e2e/blocks.spec.ts's and e2e/filters.spec.ts's (the bee shop in this theme); here, the theme as a
// merchant gets it: its look, its settings, its columns, a catalogue that pages by 24 or 48, and the phone buy bar.
const MOCK = 'http://localhost:5179';
const STORE = 'http://localhost:4106';

const config = (request: APIRequestContext, data: object) => request.post(`${MOCK}/__test/config`, { data });
const columns = (page: Page) =>
  page
    .locator('.grid--cols')
    .first()
    .evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length);
const css = (page: Page, selector: string, property: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el, p) => getComputedStyle(el).getPropertyValue(p).trim(), property);

test.beforeEach(async ({ request, page }) => {
  await request.post(`${MOCK}/__test/reset`, { data: {} });
  await page.setViewportSize({ width: 1280, height: 900 });
});

test.describe('market store', () => {
  test('the server renders the market theme with its own stylesheet and nothing but Inter', async ({ page, request }) => {
    const html = await (await request.get(`${STORE}/`)).text();
    expect(html).toMatch(/<html[^>]* data-theme="market"/);
    expect(html).toMatch(/<html[^>]* data-tile-ratio="1\/1"/);
    expect(html).toMatch(/<link[^>]*href="\/theme-market\.css[^"]*"/);
    expect(html).not.toMatch(/<link[^>]*theme-default\.css/);
    expect(html).toContain('data-testid="search-header"');

    const requests: string[] = [];
    page.on('request', r => requests.push(r.url()));
    await page.goto(`${STORE}/`);
    await page.waitForLoadState('networkidle');
    // Nothing from anywhere else, and no font but Inter.
    expect(requests.filter(url => !url.startsWith('http://localhost:'))).toEqual([]);
    const fonts = requests.filter(url => url.endsWith('.woff2'));
    expect(fonts.length).toBeGreaterThan(0);
    for (const font of fonts) expect(font).toMatch(/\/fonts\/inter-/);
    expect(await css(page, 'body', 'font-family')).toMatch(/^Inter/);
    // The default teal accent, white page, 8px corners.
    expect(await css(page, 'html', '--accent')).toBe('#0f766e');
    expect(await css(page, 'html', 'background-color')).toBe('rgb(255, 255, 255)');
    await expect(page.getByTestId('bordered-card').first()).toHaveCSS('border-radius', '8px');
  });

  test('home: a tile per collection with its count, the newest 8, then 12 in stock', async ({ page }) => {
    await page.goto(`${STORE}/`);
    const tiles = page.getByTestId('collection-tile');
    await expect(tiles).toHaveCount(2);
    await expect(tiles.nth(0).getByTestId('collection-count')).toHaveText('60 products');
    await expect(tiles.nth(1).getByTestId('collection-count')).toHaveText('59 products');
    await expect(tiles.nth(0).locator('img')).toHaveAttribute('src', /\/img\/honey\//);

    const newest = page.locator('section').filter({ has: page.getByRole('heading', { name: 'New in' }) });
    await expect(newest.getByTestId('bordered-card')).toHaveCount(8);
    await expect(newest.getByTestId('bordered-card').first()).toContainText('Extra product 116');

    const available = page.getByTestId('available-grid');
    await expect(available.getByRole('heading', { name: 'Available now' })).toBeVisible();
    await expect(available.getByTestId('bordered-card')).toHaveCount(12);
    await expect(available.getByTestId('stock-badge').filter({ hasText: 'Sold out' })).toHaveCount(0);
    await available.getByRole('link', { name: 'All products →' }).click();
    await expect(page).toHaveURL(/\/search\?available=1$/);
    await expect(page.getByTestId('filter-chips')).toContainText('In stock only');
  });

  test('a collection pages by 24, or by 48 from the Per page choice, kept in the URL', async ({ page }) => {
    await page.goto(`${STORE}/c/honey`);
    await expect(page.getByTestId('count')).toHaveText('60 products');
    await expect(page.getByTestId('bordered-card')).toHaveCount(24);
    await page.getByTestId('per-page').selectOption('48');
    await expect(page).toHaveURL(/\/c\/honey\?pageSize=48$/);
    await expect(page.getByTestId('bordered-card')).toHaveCount(48);
    await expect(page.getByText('Page 1 of 2')).toBeVisible();
    // The filters keep it, and start again at page 1.
    await page.getByTestId('filters-sidebar').getByRole('checkbox', { name: 'In stock only' }).check();
    await expect(page).toHaveURL(/pageSize=48/);
    await expect(page).toHaveURL(/available=1/);

    // Rendered on the server too; any other size is 24.
    const html = await (await page.request.get(`${STORE}/c/honey?pageSize=48`)).text();
    expect(html.match(/data-testid="bordered-card"/g)?.length).toBe(48);
    // Page 2 at 48 names as its canonical the page at 24 that starts with the same product.
    const at = async (query: string) => {
      const text = await (await page.request.get(`${STORE}/c/honey${query}`)).text();
      return {
        canonical: /<link rel="canonical" href="([^"]+)">/.exec(text)?.[1],
        first: /data-testid="bordered-card"[^]*?href="(\/p\/[^"]+)"/.exec(text)?.[1],
      };
    };
    const second = await at('?pageSize=48&page=2');
    expect(second.canonical).toBe(`${STORE}/c/honey?page=3`);
    expect(second.first).toBeTruthy();
    expect(await at('?page=3')).toEqual(second);
    expect((await at('?pageSize=48')).canonical).toBe(`${STORE}/c/honey`);
    expect((await at('?page=2')).canonical).toBe(`${STORE}/c/honey?page=2`);
    const odd = await (await page.request.get(`${STORE}/c/honey?pageSize=100`)).text();
    expect(odd.match(/data-testid="bordered-card"/g)?.length).toBe(24);
  });

  test('filters, chips and quick-add on the 120-product catalogue', async ({ page }) => {
    await page.goto(`${STORE}/c/candles`);
    const sidebar = page.getByTestId('filters-sidebar');
    await sidebar.getByRole('checkbox', { name: /^Acme/ }).check();
    await expect(page).toHaveURL(/brand=acme/);
    await sidebar.getByTestId('filter-field-size').getByRole('checkbox', { name: /^M/ }).check();
    await expect(page).toHaveURL(/f\.size=M/);
    await expect(page.getByTestId('filter-chips').getByRole('link')).toHaveText(['Acme ×', 'Size: M ×']);
    const count = Number((await page.getByTestId('count').textContent())?.match(/\d+/)?.[0]);
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(59);

    const add = page.getByTestId('quick-add').first();
    await add.click();
    await expect(page.getByTestId('toast')).toContainText('Added to your cart');
    await expect(page.getByTestId('cart-count')).toHaveText('1');
  });

  test('2 columns on a phone, 3 on a tablet, 4 on a desktop and 5 from 1440px', async ({ page }) => {
    await page.goto(`${STORE}/c/honey`);
    await expect(page.locator('.grid--cols')).toHaveClass(/grid--compact/);
    expect(await columns(page)).toBe(4);
    await page.setViewportSize({ width: 1500, height: 900 });
    expect(await columns(page)).toBe(5);
    await page.setViewportSize({ width: 800, height: 900 });
    expect(await columns(page)).toBe(3);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await columns(page)).toBe(2);
  });

  test('its settings: comfortable grid, no sats on cards, portrait photos, a merchant accent', async ({ page, request }) => {
    await config(request, {
      themeSettings: { gridDensity: 'comfortable', showSatsInGrid: false, tileRatio: '4/5', accent: '#7a1f2b' },
    });
    await page.goto(`${STORE}/c/honey`);
    const grid = page.locator('.grid--cols');
    await expect(grid).not.toHaveClass(/grid--compact/);
    await expect(grid).toHaveCSS('column-gap', '24px');
    await expect(page.getByTestId('card-price').first()).not.toContainText('sats');
    await expect(page.locator('html')).toHaveAttribute('data-tile-ratio', '4/5');
    const box = await page.locator('.bcard__photo').first().boundingBox();
    expect(box!.width / box!.height).toBeCloseTo(0.8, 1);
    expect(await css(page, 'html', '--accent')).toBe('#7a1f2b');
    // The derived roles (as the gallery's): a deeper button hover.
    expect(await css(page, 'html', '--store-accent-deep')).toContain('#7a1f2b');

    // The defaults: compact, sats, square.
    await config(request, { themeSettings: {} });
    await page.goto(`${STORE}/c/honey`);
    await expect(grid).toHaveClass(/grid--compact/);
    await expect(page.getByTestId('card-price').first()).toContainText('sats');
  });

  test('dark mode follows the device unless colorScheme is light', async ({ page, request }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(`${STORE}/`);
    expect(await css(page, 'html', 'background-color')).toBe('rgb(17, 19, 22)');
    await config(request, { themeSettings: { colorScheme: 'light' } });
    await page.goto(`${STORE}/`);
    await expect(page.locator('html')).toHaveAttribute('data-scheme', 'light');
    expect(await css(page, 'html', 'background-color')).toBe('rgb(255, 255, 255)');
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`a link styled as a primary button keeps its white text (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto(`${STORE}/p/raw-honey`);
      await page.getByTestId('add-to-cart').click();
      await page.getByTestId('cart-count').click();
      const checkout = page.getByTestId('checkout');
      await expect(checkout).toHaveText('Check out');
      await expect(checkout).toHaveCSS('color', 'rgb(255, 255, 255)');
      await expect(checkout).toHaveCSS('background-color', 'rgb(15, 118, 110)');
      await checkout.hover();
      await expect(checkout).toHaveCSS('color', 'rgb(255, 255, 255)');
    });
  }

  test('on a phone the product page has the buy bar once the main button has scrolled away', async ({ page }) => {
    // A short screen, so the page scrolls the main button away under the header.
    await page.setViewportSize({ width: 390, height: 500 });
    await page.goto(`${STORE}/p/raw-honey`);
    await page.waitForLoadState('networkidle');
    const bar = page.getByTestId('buy-bar');
    await expect(bar).toBeAttached();
    await expect(bar).not.toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(bar).toBeInViewport();
    await bar.getByRole('button', { name: 'Add to cart' }).click();
    await expect(page.getByTestId('cart-count')).toHaveText('1');
    await expect(bar.getByRole('button')).toHaveText('✓ Added');
    // The box under the main button is out of sight, so the bar has its own message, above it.
    const toast = page.getByTestId('toast');
    await expect(toast).toContainText('Added to your cart');
    await expect(page.getByTestId('added-box')).toHaveCount(0);
    const toastBox = (await toast.boundingBox())!;
    expect(toastBox.y + toastBox.height).toBeLessThanOrEqual((await bar.boundingBox())!.y);
    // Again: a new message, so that it is seen and announced anew.
    const first = await toast.elementHandle();
    await bar.getByRole('button').click();
    await expect(page.getByTestId('cart-count')).toHaveText('2');
    await expect(toast).toHaveCount(1);
    expect(await first!.evaluate(element => element.isConnected)).toBe(false);
    // Not on a desktop.
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(bar).toBeHidden();
  });

  test('the default theme has no buy bar, per-page choice or available grid', async ({ page, request }) => {
    // The bee shop (4100) in the default theme, as before.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('http://localhost:4100/p/raw-honey');
    await expect(page.getByTestId('buy-bar')).toHaveCount(0);
    await page.goto('http://localhost:4100/c/honey');
    await expect(page.getByTestId('per-page')).toHaveCount(0);
    await page.goto('http://localhost:4100/');
    await expect(page.getByTestId('available-grid')).toHaveCount(0);
    const log = (await (await request.get(`${MOCK}/__test/log`)).json()) as { path: string }[];
    expect(log.some(e => e.path.includes('available=true') && e.path.includes('pageSize=12'))).toBe(false);
  });
});

// The split hero and the spotlights on the market store's home (loom21 docs/MARKET_PLAN.md, M5b). The mock gives the
// store a hero picture, a tagline, a hero link and two spotlights; market: { … null } (spotlights: []) takes them away.
test.describe('market home: split hero and spotlights', () => {
  const SPOTLIGHTS = ['smokers', 'wax', 'gift'].map((seed, i) => ({
    eyebrow: i === 0 ? 'New' : null,
    title: ['Smokers and tools', 'Wax for candle makers', 'Gift cards'][i],
    href: ['/c/honey', '/c/candles', 'https://gifts.bees.example/'][i],
    image: {
      thumb: `${MOCK}/img/spot-${seed}/160/120.svg`,
      normal: `${MOCK}/img/spot-${seed}/400/300.svg`,
      large: `${MOCK}/img/spot-${seed}/1200/900.svg`,
      width: 1200,
      height: 900,
    },
  }));

  /** The page's layout shifts (entries without input), whether one moved something in the hero, and the largest paint. */
  const vitals = (page: Page) =>
    page.evaluate(
      () =>
        new Promise<{ cls: number; heroShifted: boolean; lcp: string | null }>(resolve => {
          type Shift = PerformanceEntry & { value: number; hadRecentInput: boolean; sources: { node: Node | null }[] };
          let cls = 0;
          let heroShifted = false;
          let lcp: string | null = null;
          new PerformanceObserver(list => {
            const hero = document.querySelector('[data-testid="split-hero"]');
            for (const e of list.getEntries() as Shift[]) {
              if (e.hadRecentInput) continue;
              cls += e.value;
              if (e.sources.some(s => s.node && hero?.contains(s.node))) heroShifted = true;
            }
          }).observe({ type: 'layout-shift', buffered: true });
          new PerformanceObserver(list => {
            const last = list.getEntries().at(-1) as (PerformanceEntry & { element: Element | null }) | undefined;
            lcp = last?.element?.getAttribute('data-testid') ?? last?.element?.tagName ?? null;
          }).observe({ type: 'largest-contentful-paint', buffered: true });
          setTimeout(() => resolve({ cls, heroShifted, lcp }), 500);
        }),
    );

  /** The home on a phone (390px) and a desktop, attached to the test's report. */
  const shoot = async (page: Page, name: string) => {
    for (const [device, width, height] of [
      ['phone', 390, 844],
      ['desktop', 1280, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto(`${STORE}/`);
      await page.waitForLoadState('networkidle');
      await expect(page.locator('h1')).toHaveCount(1);
      const path = test.info().outputPath(`${name}-${device}.png`);
      await page.screenshot({ path, fullPage: true });
      await test.info().attach(`${name}-${device}`, { path, contentType: 'image/png' });
    }
  };

  test('a picture, a tagline and a link: the picture beside the text from 900px, on top below', async ({ page }) => {
    await page.goto(`${STORE}/`);
    const hero = page.getByTestId('split-hero');
    const picture = hero.getByTestId('hero-picture');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(hero.getByRole('heading', { level: 1 })).toHaveText('Everything for your workshop, in stock today');
    // The largest paint: high priority, not lazy, its size given, and the hero's two sizes.
    await expect(picture).toHaveAttribute('fetchpriority', 'high');
    expect(await picture.getAttribute('loading')).toBeNull();
    await expect(picture).toHaveAttribute('width', '1600');
    await expect(picture).toHaveAttribute('height', '900');
    await expect(picture).toHaveAttribute(
      'srcset',
      /\/img\/market-hero\/1600\/900\.svg 1280w, .*\/img\/market-hero\/4800\/2700\.svg 2560w$/,
    );
    // No product photo competes with it.
    await expect(page.locator('img[loading="eager"]')).toHaveCount(0);
    // The server renders it, so it is in the first paint.
    const html = await (await page.request.get(`${STORE}/`)).text();
    expect(html).toContain('data-testid="hero-picture"');
    expect(html).toMatch(/<h1[^>]*>\s*Everything for your workshop, in stock today/);

    // Desktop: picture 55%, text 45% (the gap aside), at most 420px high, cover.
    const pic = (await picture.boundingBox())!;
    const text = (await hero.locator('.shero__text').boundingBox())!;
    expect(text.x).toBeGreaterThan(pic.x + pic.width);
    expect(pic.width / (pic.width + text.width)).toBeCloseTo(0.55, 2);
    expect(pic.height).toBeLessThanOrEqual(420);
    await expect(picture).toHaveCSS('object-fit', 'cover');
    // The button: the accent, to the hero link.
    const button = hero.getByTestId('hero-link');
    await expect(button).toHaveText('Shop new arrivals →');
    await expect(button).toHaveCSS('background-color', 'rgb(15, 118, 110)');
    await expect(button).toHaveCSS('color', 'rgb(255, 255, 255)');

    // Phone: the picture on top (16:9, at most 40% of the screen high), the text under it.
    await page.setViewportSize({ width: 390, height: 844 });
    const phonePic = (await picture.boundingBox())!;
    const phoneText = (await hero.locator('.shero__text').boundingBox())!;
    expect(phoneText.y).toBeGreaterThanOrEqual(phonePic.y + phonePic.height);
    expect(phonePic.width / phonePic.height).toBeCloseTo(16 / 9, 1);
    expect(phonePic.height).toBeLessThanOrEqual(844 * 0.4 + 1);

    await button.click();
    await expect(page).toHaveURL(/\/c\/honey$/);
  });

  for (const [device, width, height] of [
    ['phone', 390, 844],
    ['desktop', 1280, 900],
  ] as const) {
    test(`with the 2 spotlights the hero moves nothing and its picture is the largest paint (${device})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto(`${STORE}/`);
      await page.waitForLoadState('networkidle');
      await expect(page.getByTestId('spotlight')).toHaveCount(2);
      expect(await page.getByTestId('hero-picture').getAttribute('loading')).toBeNull();
      const { cls, heroShifted, lcp } = await vitals(page);
      expect(heroShifted).toBe(false);
      expect(cls).toBeLessThan(0.02);
      expect(lcp).toBe('hero-picture');
    });
  }

  test('a text band with the spotlights on a phone: nothing shifts, the thumbnails load lazily', async ({ page, request }) => {
    await config(request, { market: { heroImage: null } });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${STORE}/`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('split-hero')).toHaveClass(/shero--band/);
    const pictures = page.getByTestId('spotlight').locator('img');
    await expect(pictures).toHaveCount(2);
    for (const img of await pictures.all()) await expect(img).toHaveAttribute('loading', 'lazy');
    const { cls } = await vitals(page);
    expect(cls).toBeLessThan(0.02);
  });

  test('below 600px a spotlight is a compact row, one link; from 600px the 4:3 card as before', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${STORE}/`);
    const tiles = page.getByTestId('spotlight');
    await expect(tiles).toHaveCount(2);
    // The whole row is the link: the picture, the eyebrow and the title inside it.
    await expect(tiles.nth(0).locator('img')).toHaveCount(1);
    await expect(tiles.nth(0)).toContainText('New');
    const photo = (await tiles.nth(0).locator('.card__photo').boundingBox())!;
    expect(photo.width).toBe(96);
    expect(photo.height).toBe(72);
    await expect(tiles.nth(0).locator('.card__photo')).toHaveCSS('border-radius', '8px');
    await expect(tiles.nth(0).locator('img')).toHaveCSS('object-fit', 'cover');
    await expect(tiles.nth(0).locator('img')).toHaveAttribute('width', '1200');
    await expect(tiles.nth(0).locator('img')).toHaveAttribute('height', '900');
    await expect(tiles.nth(0)).toHaveCSS('border-top-width', '1px');
    await expect(tiles.nth(0)).toHaveCSS('border-radius', '8px');
    // The text to the right of the picture, the title at most 2 lines.
    const title = (await tiles.nth(0).locator('.card__name').boundingBox())!;
    expect(title.x).toBeGreaterThan(photo.x + photo.width);
    const lineHeight = parseFloat(
      await tiles
        .nth(0)
        .locator('.card__name')
        .evaluate(el => getComputedStyle(el).lineHeight),
    );
    expect(title.height).toBeLessThanOrEqual(2 * lineHeight + 1);
    // Rows 8px apart, the row as high as the picture and its padding.
    const [a, b] = [(await tiles.nth(0).boundingBox())!, (await tiles.nth(1).boundingBox())!];
    expect(b.y - (a.y + a.height)).toBe(8);
    expect(a.height).toBe(90);
    expect(b.height).toBe(90);
    // A title without an eyebrow is centred beside the picture.
    const [photo2, title2] = [
      (await tiles.nth(1).locator('.card__photo').boundingBox())!,
      (await tiles.nth(1).locator('.card__name').boundingBox())!,
    ];
    expect(Math.abs(title2.y + title2.height / 2 - (photo2.y + photo2.height / 2))).toBeLessThan(2);
    await shoot(page, 'spotlight-rows');

    await page.setViewportSize({ width: 600, height: 900 });
    const card = (await tiles.nth(0).locator('.card__photo').boundingBox())!;
    expect(card.width / card.height).toBeCloseTo(4 / 3, 1);
    expect(card.width).toBeGreaterThan(200);
    const name = (await tiles.nth(0).locator('.card__name').boundingBox())!;
    expect(name.y).toBeGreaterThan(card.y + card.height);
  });

  test('a tagline only: a slim band with the text, no picture, no button', async ({ page, request }) => {
    await config(request, { market: { heroImage: null, heroLink: null } });
    await page.goto(`${STORE}/`);
    const hero = page.getByTestId('split-hero');
    await expect(hero).toHaveClass(/shero--band/);
    await expect(hero.locator('img')).toHaveCount(0);
    await expect(hero.getByTestId('hero-link')).toHaveCount(0);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(hero.getByRole('heading', { level: 1 })).toHaveText('Everything for your workshop, in stock today');
    await expect(hero.locator('.shero__text')).toHaveCSS('background-color', 'rgb(244, 245, 247)');
    // Slim: no room kept for a picture.
    expect((await hero.boundingBox())!.height).toBeLessThan(200);
    // Without a picture the first product photos load eagerly, as before.
    await expect(page.locator('img[loading="eager"]').first()).toBeAttached();
    await shoot(page, 'tagline-only');
  });

  test('a link only: the band with the store name as the heading and the button', async ({ page, request }) => {
    await config(request, { market: { heroImage: null, tagline: null } });
    await page.goto(`${STORE}/`);
    const hero = page.getByTestId('split-hero');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(hero.getByRole('heading', { level: 1 })).toHaveText('Hive Supply');
    await expect(hero.getByTestId('hero-link')).toHaveText('Shop new arrivals →');
  });

  test('nothing set: no hero, only the store name as the page h1 for screen readers', async ({ page, request }) => {
    await config(request, { market: { heroImage: null, tagline: null, heroLink: null, spotlights: [] } });
    await page.goto(`${STORE}/`);
    await expect(page.getByTestId('split-hero')).toHaveCount(0);
    const h1 = page.locator('h1');
    await expect(h1).toHaveCount(1);
    await expect(h1).toHaveText('Hive Supply');
    await expect(h1).toHaveClass(/visually-hidden/);
    // No empty space: the collections come right under the header.
    const header = (await page.locator('header').first().boundingBox())!;
    const grid = (await page.getByTestId('collections-grid').boundingBox())!;
    expect(grid.y - (header.y + header.height)).toBeLessThan(60);
    await shoot(page, 'nothing');
  });

  test('spotlights: bordered cards before the collections when the merchant has active ones, nothing otherwise', async ({
    page,
    request,
  }) => {
    // The store's own two.
    await page.goto(`${STORE}/`);
    await expect(page.getByTestId('spotlight')).toHaveCount(2);
    await expect(page.getByTestId('spotlight').nth(0)).toContainText('Smokers and hive tools →');

    await config(request, { market: { spotlights: [] } });
    await page.goto(`${STORE}/`);
    await expect(page.getByTestId('spotlights')).toHaveCount(0);
    await shoot(page, 'hero');

    await config(request, { market: { spotlights: SPOTLIGHTS } });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${STORE}/`);
    const tiles = page.getByTestId('spotlight');
    await expect(tiles).toHaveCount(3);
    await expect(tiles.nth(0)).toContainText('New');
    await expect(tiles.nth(0)).toContainText('Smokers and tools →');
    await expect(tiles.nth(2)).toHaveAttribute('href', 'https://gifts.bees.example/');
    await expect(tiles.nth(0)).toHaveCSS('border-radius', '8px');
    await expect(tiles.nth(0)).toHaveCSS('border-top-width', '1px');
    await expect(tiles.first().locator('img')).toHaveAttribute('loading', 'lazy');
    // After the hero, before the collections.
    const spot = (await page.getByTestId('spotlights').boundingBox())!;
    const hero = (await page.getByTestId('split-hero').boundingBox())!;
    const grid = (await page.getByTestId('collections-grid').boundingBox())!;
    expect(spot.y).toBeGreaterThan(hero.y + hero.height);
    expect(spot.y).toBeLessThan(grid.y);
    await expect(page.locator('h1')).toHaveCount(1);
    await shoot(page, 'hero-spotlights');
    await page.setViewportSize({ width: 1280, height: 900 });
    await tiles.nth(1).click();
    await expect(page).toHaveURL(/\/c\/candles$/);
  });
});
