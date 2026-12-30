import { APIRequestContext, Locator, Page, expect, test } from '@playwright/test';

// The gallery theme: the artist's store of the mock API on port 4103 in the rosha theme (key l21_pk_live_rosha; it
// extends gallery), and on 4104 in the plain gallery theme (key l21_pk_live_gallery) (the "themes" tests at
// the end). Its photos come from the mock itself, so every request a page makes goes to the store or the API.
const MOCK = 'http://localhost:5179';
const GALLERY = 'http://localhost:4103';
const DEFAULT = 'http://localhost:4100';

interface Logged {
  method: string;
  path: string;
  origin: string | null;
}

async function log(request: APIRequestContext): Promise<Logged[]> {
  return (await request.get(`${MOCK}/__test/log`)).json();
}

const productCalls = async (request: APIRequestContext) =>
  (await log(request)).filter(c => c.method === 'GET' && c.path.startsWith('/products?')).map(c => c.path);

const tileNames = (page: Page) => page.getByTestId('tile').locator('.tile__name').allTextContents();

/** Every URL a page loads, until the network is quiet. */
async function requestsOf(page: Page, url: string): Promise<string[]> {
  const urls: string[] = [];
  page.on('request', r => urls.push(r.url()));
  await page.goto(url);
  await page.waitForLoadState('networkidle');
  return urls;
}

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__test/reset`, { data: {} });
});

test.describe('gallery theme', () => {
  test('the server renders the theme, the hero, the tagline and the header with content pages', async ({ request }) => {
    const html = await (await request.get(`${GALLERY}/`)).text();
    expect(html).toMatch(/<html[^>]* data-theme="rosha"/);
    expect(html).toContain('data-testid="gallery-header"');
    // The hero is the largest paint: the only image fetched with high priority, with its size given.
    const high = html.match(/<img[^>]*fetchpriority="high"[^>]*>/g) ?? [];
    expect(high).toHaveLength(1);
    expect(high[0]).toContain('src="http://localhost:5179/img/hero/');
    expect(high[0]).toMatch(/width="\d+" height="\d+"/);
    for (const line of ['Pressed flowers from my own garden', 'Cyanotypes and glass', 'Made slowly in Sofia']) expect(html).toContain(line);
    // The tagline's first line is the page title; the other lines are one paragraph under it.
    expect(html).toMatch(/<h1[^>]*>\s*Pressed flowers from my own garden\s*<\/h1>/);
    expect(html).toMatch(/<p class="gintro__text">\s*Cyanotypes and glass · Made slowly in Sofia\s*<\/p>/);
    // One nav row: Shop, Journal and the content pages; no legal pages and no categories (only the phone menu has those).
    const header = html.slice(html.indexOf('data-testid="gallery-header"'), html.indexOf('</header>'));
    const nav = header.slice(header.indexOf('data-testid="header-nav"'), header.indexOf('</nav>'));
    expect(nav).toContain('href="/search"');
    expect(nav).toContain('href="/pages/about"');
    expect(nav).toContain('href="/pages/contact"');
    expect(nav).not.toContain('href="/pages/terms"');
    expect(nav).not.toContain('href="/c/');
  });

  test('desktop header: one nav row in order, no categories, the menu hidden', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${GALLERY}/c/cyanotypes`);
    const header = page.getByTestId('gallery-header');
    await expect(header.getByTestId('header-nav').getByRole('link')).toHaveText(['Shop', 'Journal', 'About', 'Contact', 'Commissions']);
    // Shop is the current item on a collection.
    await expect(header.getByRole('link', { name: 'Shop' })).toHaveAttribute('aria-current', 'page');
    await expect(header.getByTestId('menu')).toBeHidden();
    for (const name of ['Pressed flowers', 'Cyanotypes', 'Prints & cards']) await expect(header.getByRole('link', { name })).toBeHidden();
  });

  test('phone header: the menu opens, lists the links and the collections, and closes on navigation', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${GALLERY}/`);
    const header = page.getByTestId('gallery-header');
    await expect(header.getByTestId('header-nav')).toBeHidden();
    await expect(header.getByTestId('search-link')).toBeVisible();
    await expect(header.getByTestId('cart-link')).toBeVisible();
    const panel = header.getByTestId('menu-panel');
    await expect(panel).toBeHidden();
    await header.getByTestId('menu').locator('summary').click();
    await expect(panel.getByRole('link')).toHaveText([
      'Shop',
      'Journal',
      'About',
      'Contact',
      'Commissions',
      'Pressed flowers',
      'Cyanotypes',
      'Prints & cards',
    ]);
    await panel.getByRole('link', { name: 'Cyanotypes' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cyanotypes');
    await expect(panel).toBeHidden();
  });

  test('phone header: the menu works without JavaScript', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto(`${GALLERY}/`);
    const panel = page.getByTestId('menu-panel');
    await expect(panel).toBeHidden();
    await page.getByTestId('menu').locator('summary').click();
    await expect(panel.getByRole('link', { name: 'About' })).toBeVisible();
    await panel.getByRole('link', { name: 'About' }).click();
    await expect(page).toHaveURL(`${GALLERY}/pages/about`);
    await context.close();
  });

  test('the footer: collections, studio pages and journal, contact, legal pages, the base line', async ({ page }) => {
    await page.goto(`${GALLERY}/`);
    const footer = page.getByTestId('gallery-footer');
    await footer.scrollIntoViewIfNeeded();
    const column = (name: string) => footer.getByRole('heading', { name, exact: true }).locator('..');
    await expect(column('Shop').getByRole('link')).toHaveText(['Pressed flowers', 'Cyanotypes', 'Prints & cards']);
    await expect(column('Studio').getByRole('link')).toHaveText(['About', 'Contact', 'Commissions', 'Journal']);
    await expect(column('Contact').getByRole('link', { name: 'studio@rosha.example' })).toHaveAttribute(
      'href',
      'mailto:studio@rosha.example',
    );
    await expect(column('Information').getByRole('link')).toHaveText(['Terms', 'Delivery']);
    await expect(footer).toContainText('Pressed flowers from my own garden');
    await expect(footer).toContainText(`© ${new Date().getFullYear()} Rosha`);
  });

  test('home shows only work that is available now', async ({ page, request }) => {
    await page.goto(`${GALLERY}/`);
    await expect(page.getByTestId('available-now')).toBeVisible();
    const names = await tileNames(page);
    expect(names).toContain('Pulsatilla vulgaris');
    expect(names).not.toContain('Helleborus');
    expect(names).not.toContain('Papaver rhoeas');
    await expect(page.getByTestId('available-now').getByTestId('sold')).toHaveCount(0);
    expect(await productCalls(request)).toContain('/products?sort=newest&available=true&soldLast=true&pageSize=5');
  });

  test('home: hero, intro, one collections bar, the wall of five, About, then the promise band', async ({ page, request }) => {
    const html = await (await request.get(`${GALLERY}/`)).text();
    const at = (id: string) => html.indexOf(`data-testid="${id}"`);
    const order = ['hero', 'intro', 'home-collections', 'available-now', 'home-about', 'home-promise'];
    for (const id of order) expect(at(id), id).toBeGreaterThan(-1);
    expect(order.map(at)).toEqual(order.map(at).sort((a, b) => a - b));
    expect(html).not.toContain('home-strip');

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${GALLERY}/`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('collections-bar')).toHaveCount(1);
    const now = page.getByTestId('available-now');
    await expect(now.getByRole('heading', { level: 2 })).toHaveText('Available now');
    await expect(now.getByRole('link', { name: 'All work →' })).toHaveAttribute('href', '/search');
    // Seven works are available: the five newest, the first large with its size.
    const tiles = now.getByTestId('tile');
    await expect(tiles).toHaveCount(5);
    await expect(tiles.last().locator('.tile__name')).toHaveText('Fern');
    await expect(tiles.first().locator('.tile__name')).toHaveText('Helleborus, print');
    await expect(tiles.first().locator('.tile__name')).toHaveCSS('font-size', '34px');
    await expect(tiles.first().locator('.tile__price')).toHaveText(/^\s*€25\.00\s*·\s*21×30 cm\s*$/);
    await expect(now.getByTestId('tile-size')).toHaveCount(1);
    // A wall: four columns, the first piece 2×2, four beside it in two rows.
    const wall = now.locator('.gwall');
    expect(await wall.evaluate(e => getComputedStyle(e).gridTemplateColumns.split(' ').length)).toBe(4);
    const boxes = await tiles.evaluateAll(ts => ts.map(t => t.getBoundingClientRect()));
    expect(boxes[0].width).toBeGreaterThan(boxes[1].width * 2);
    for (const b of boxes.slice(1)) expect(b.left).toBeGreaterThan(boxes[0].right);
    expect(Math.round(boxes[1].top)).toBe(Math.round(boxes[2].top));
    expect(boxes[3].top).toBeGreaterThan(boxes[1].bottom);
    // H2: the large tile is as tall as the two small rows, its photo covering the stretched box.
    expect(Math.abs(boxes[0].bottom - Math.max(boxes[3].bottom, boxes[4].bottom))).toBeLessThanOrEqual(1);
    await expect(tiles.first().locator('img')).toHaveCSS('object-fit', 'cover');
    // Mounted prints: each photo in a mat.
    await expect(now.locator('.gmat > .tile__photo')).toHaveCount(5);

    // About: the About page's first paragraph, its links (no process page in this store); its image isn't https: here.
    const about = page.getByTestId('home-about');
    await expect(about.locator('.eyebrow')).toHaveText('About the artist');
    await expect(about.getByRole('heading', { level: 2 })).toHaveText('Rosha');
    await expect(about).toContainText('Flowers from my own garden.');
    await expect(about.getByRole('link')).toHaveText(['More about me →', 'A piece made for you →']);
    await expect(about.locator('img')).toHaveCount(0);

    // The promise band: three columns with serif headings, delivery and the originals linked.
    const promise = page.getByTestId('home-promise');
    await expect(promise.getByRole('heading', { level: 2 })).toHaveText(['Card or Bitcoin', 'Delivery', 'One of a kind']);
    await expect(promise.getByRole('heading', { level: 2 }).first()).toHaveCSS('font-family', /Cormorant Garamond/);
    await expect(promise.getByTestId('promise-payment')).toContainText('Pay by card, or with Bitcoin over Lightning');
    await expect(promise.getByTestId('promise-delivery').getByRole('link', { name: 'Delivery →' })).toHaveAttribute(
      'href',
      '/pages/shipping',
    );
    await expect(promise.getByTestId('promise-original').getByRole('link')).toHaveAttribute('href', '/c/pressed-flowers');
    const columns = await promise.locator('.gpromise > li').evaluateAll(items => items.map(i => Math.round(i.getBoundingClientRect().top)));
    expect(new Set(columns).size).toBe(1);
    // H6: 96px from the band to the footer, nothing more under the band.
    const gap = () =>
      page.evaluate(
        () =>
          document.querySelector('[data-testid="gallery-footer"]')!.getBoundingClientRect().top -
          document.querySelector('.gpromise')!.getBoundingClientRect().bottom,
      );
    expect(Math.round(await gap())).toBe(96);
    // The browser repeats none of the server's calls (the About page and the first piece included).
    expect((await log(request)).filter(c => c.origin && c.method === 'GET')).toEqual([]);

    // Below 900px: the first piece across the width, then two columns; the promises one under the other.
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await wall.evaluate(e => getComputedStyle(e).gridTemplateColumns.split(' ').length)).toBe(2);
    const phone = await tiles.evaluateAll(ts => ts.map(t => t.getBoundingClientRect()));
    expect(Math.round(phone[0].width)).toBe(Math.round(await wall.evaluate(e => e.getBoundingClientRect().width)));
    expect(phone[1].top).toBeGreaterThan(phone[0].bottom);
    expect(Math.round(phone[1].top)).toBe(Math.round(phone[2].top));
    await expect(tiles.first().locator('img')).toHaveCSS('object-fit', 'contain');
    expect(Math.round(await gap())).toBe(64);
    const stacked = await promise.locator('.gpromise > li').evaluateAll(items => items.map(i => Math.round(i.getBoundingClientRect().top)));
    expect(new Set(stacked).size).toBe(3);
  });

  test('home: a store without card payments promises only Bitcoin (Lightning)', async ({ page, request }) => {
    await request.post(`${MOCK}/__test/config`, { data: { bitcoinOnly: true } });
    await page.goto(`${GALLERY}/`);
    const payment = page.getByTestId('promise-payment');
    await expect(payment.getByRole('heading')).toHaveText('Bitcoin');
    await expect(payment).toContainText('Pay with Bitcoin over Lightning');
  });

  test('cash on delivery is named on the home page and on the product, only when a delivery allows it', async ({ page, request }) => {
    await request.post(`${MOCK}/__test/config`, { data: { cod: {} } });
    await page.goto(`${GALLERY}/`);
    const payment = page.getByTestId('promise-payment');
    await expect(payment.getByRole('heading', { level: 2 }).first()).toHaveText('Card, Bitcoin or cash on delivery');
    await expect(payment.getByTestId('promise-btc')).toBeVisible();
    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await expect(page.getByTestId('assurances')).toContainText('Pay by card, with Bitcoin (Lightning) or cash on delivery');

    // Cash on delivery alone: no Bitcoin help beside it.
    await request.post(`${MOCK}/__test/config`, { data: { cod: { alone: true } } });
    await page.goto(`${GALLERY}/`);
    await expect(payment.getByRole('heading')).toHaveText('Cash on delivery');
    await expect(payment.getByTestId('promise-btc')).toHaveCount(0);

    await request.post(`${MOCK}/__test/config`, { data: { cod: { shipping: [] } } });
    await page.goto(`${GALLERY}/`);
    await expect(payment).toContainText('Card or Bitcoin');
    await expect(payment).not.toContainText('cash on delivery');
  });

  test('home: no payment promise while the store takes no orders', async ({ page, request }) => {
    await request.post(`${MOCK}/__test/config`, { data: { checkoutAvailable: false } });
    await page.goto(`${GALLERY}/`);
    await expect(page.getByTestId('promise-delivery')).toBeVisible();
    await expect(page.getByTestId('promise-payment')).toHaveCount(0);
  });

  test('section titles sit centred under an inline sprig in --accent-ink (G3)', async ({ page }) => {
    await page.goto(`${GALLERY}/`);
    const accentInk = await page.locator('html').evaluate(e => getComputedStyle(e).getPropertyValue('--accent-ink').trim());
    for (const id of ['intro', 'available-now']) {
      const heading = page.getByTestId(id).locator('.gsechead');
      const sprig = heading.locator('svg.gsechead__sprig');
      await expect(sprig).toHaveAttribute('aria-hidden', 'true');
      await expect(sprig.locator('path[fill="currentColor"]')).toHaveCount(1);
      // H3: 120×26 with a 1.6 stem.
      const box = (await sprig.boundingBox())!;
      expect([Math.round(box.width), Math.round(box.height)]).toEqual([120, 26]);
      await expect(sprig.locator('path[fill="none"]')).toHaveAttribute('stroke-width', '1.6');
      await expect(heading).toHaveCSS('text-align', 'center');
      expect(await sprig.evaluate(e => getComputedStyle(e).color)).toBe(
        await page.evaluate(c => {
          const probe = document.createElement('i');
          probe.style.color = c;
          document.body.append(probe);
          const color = getComputedStyle(probe).color;
          probe.remove();
          return color;
        }, accentInk),
      );
    }
    await page.goto(`${GALLERY}/c/cyanotypes`);
    await expect(page.locator('.title-block .gsechead svg')).toHaveCount(1);
    await page.goto(`${GALLERY}/p/helleborus`);
    await expect(page.getByTestId('more').locator('.gsechead svg')).toHaveCount(1);
  });

  test('signature styling: paper grain, a sticky translucent header, the cyanotype footer, muted breadcrumbs', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await expect(page.locator('body')).toHaveCSS('background-image', /\/themes\/gallery\/paper-grain\.png/);
    const header = page.getByTestId('gallery-header');
    await expect(header).toHaveCSS('position', 'sticky');
    // 92% of --bg (#f4f1ea); color-mix serialises as color(srgb …).
    await expect(header).toHaveCSS('background-color', /^color\(srgb 0\.956\d* 0\.945\d* 0\.917\d* \/ 0\.92\)$/);
    await expect(header).toHaveCSS('backdrop-filter', /blur\(6px\)/);
    // G9: the trail is --muted, underlined only on hover.
    const crumb = page.locator('.gcrumbs').getByRole('link', { name: 'Pressed flowers' });
    await expect(crumb).toHaveCSS('color', 'rgb(98, 94, 86)');
    await expect(crumb).toHaveCSS('text-decoration-line', 'none');
    await crumb.hover();
    await expect(crumb).toHaveCSS('text-decoration-line', 'underline');
    // G4/G11: the photo in a mat (still contain), the text sticky beside it.
    await expect(page.locator('.gphoto__mat .gphoto__stage')).toHaveCount(1);
    await expect(page.locator('img.gphoto__img').first()).toHaveCSS('object-fit', 'contain');
    await expect(page.locator('.gbuy')).toHaveCSS('position', 'sticky');
    await expect(page.locator('.gbuy')).toHaveCSS('top', '104px');
    await expect(page.locator('.gphoto')).toHaveCSS('position', 'sticky');
    // G8: the print is decoration at the band's bottom.
    const print = page.getByTestId('gallery-footer').locator('img.gfooter__print');
    await expect(print).toHaveAttribute('alt', '');
    await expect(print).toHaveAttribute('aria-hidden', 'true');
    await expect(print).toHaveAttribute('src', '/themes/rosha/cyanotype-botanicals.svg');
    await expect(print).toHaveCSS('opacity', '0.09');
    // H1: masked to the left edge, clear behind the columns of links.
    await expect(print).toHaveCSS('mask-image', /^linear-gradient\(to right, rgb\(0, 0, 0\) .*20%, rgba\(0, 0, 0, 0\) 32%\)$/);
    await expect(page.locator('.gfooter__cols')).toHaveCSS('padding-top', '88px');

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.gbuy')).toHaveCSS('position', 'static');
    // Phones: the links fill the width, so no print.
    await expect(print).toBeHidden();
  });

  test('dark mode: no paper grain; reduced motion: no lift and no fade', async ({ browser }) => {
    const dark = await browser.newContext({ colorScheme: 'dark' });
    const page = await dark.newPage();
    await page.goto(`${GALLERY}/`);
    await expect(page.locator('body')).toHaveCSS('background-image', 'none');
    await dark.close();

    const calm = await browser.newContext({ reducedMotion: 'reduce' });
    const still = await calm.newPage();
    await still.goto(`${GALLERY}/c/cyanotypes`);
    await still.waitForLoadState('networkidle');
    const tile = still.getByTestId('tile').first();
    await tile.hover();
    await expect(tile.locator('.gmat')).toHaveCSS('transform', 'none');
    await expect(tile.locator('img')).toHaveCSS('opacity', '1');
    await calm.close();
  });

  test('photos fade in once loaded; a page without JavaScript shows them at once', async ({ page, browser }) => {
    await page.goto(`${GALLERY}/c/cyanotypes`);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('html')).toHaveClass(/\bgfade\b/);
    const img = page.getByTestId('tile').first().locator('img');
    await expect(img).toHaveClass(/\bis-loaded\b/);
    await expect(img).toHaveCSS('opacity', '1');

    const context = await browser.newContext({ javaScriptEnabled: false });
    const noJs = await context.newPage();
    await noJs.goto(`${GALLERY}/c/cyanotypes`);
    await expect(noJs.locator('html')).not.toHaveClass(/\bgfade\b/);
    await expect(noJs.getByTestId('tile').first().locator('img')).toHaveCSS('opacity', '1');
    await context.close();
  });

  test('home leaves "Available now" out when nothing is available', async ({ page, request }) => {
    await request.post(`${MOCK}/__test/config`, { data: { stock: { 201: 0, 202: 0, 203: 0, 204: 0, 206: 0, 207: 0, 208: 0 } } });
    await page.goto(`${GALLERY}/`);
    await expect(page.getByTestId('intro').getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByTestId('available-now')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /All work/ })).toBeVisible();
  });

  test('a collection lists sold work last, marked "Sold"', async ({ page, request }) => {
    await page.goto(`${GALLERY}/c/pressed-flowers`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pressed flowers');
    await expect(page.getByTestId('collections-bar').getByRole('link', { name: 'Pressed flowers' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // Newest first, but the two sold originals (the newest ones) after the rest.
    expect(await tileNames(page)).toEqual(['Pulsatilla vulgaris', 'Eschscholzia californica', 'Papaver rhoeas', 'Helleborus']);
    await expect(page.getByTestId('sold')).toHaveCount(2);
    await expect(page.getByTestId('tile').nth(2).getByTestId('sold')).toHaveText('Sold');
    expect(await productCalls(request)).toContain('/products?category=pressed-flowers&sort=newest&page=1&pageSize=24&soldLast=true');
  });

  test('a collection: title block, toolbar with the count, prices in euro only, sold in italics', async ({ page }) => {
    await page.goto(`${GALLERY}/c/pressed-flowers`);
    await expect(page.locator('.title-block .eyebrow')).toHaveText('Collection');
    const bar = page.locator('.list-bar');
    await expect(bar.getByTestId('count')).toHaveText('4 works');
    await expect(bar.getByTestId('available-only')).toBeVisible();
    await expect(bar.getByTestId('sort')).toBeVisible();
    const first = page.getByTestId('tile').first();
    // Euro only, never the sats a store with Lightning shows elsewhere.
    await expect(first.getByTestId('price')).toHaveText('€120.00');
    await expect(page.getByTestId('sold').first()).toHaveCSS('font-style', 'italic');

    await page.goto(`${GALLERY}/search?q=pulsatilla`);
    await expect(page.getByTestId('count')).toHaveText('1 work');
  });

  test('price 0: "Price on request" and no price', async ({ page, request }) => {
    await request.post(`${MOCK}/__test/config`, { data: { price: { 201: 0 } } });
    await page.goto(`${GALLERY}/c/pressed-flowers`);
    const tile = page.getByTestId('tile').filter({ hasText: 'Pulsatilla vulgaris' });
    await expect(tile.getByTestId('on-request')).toHaveText('Price on request');
    await expect(tile.getByTestId('price')).toHaveCount(0);
    await expect(tile).not.toContainText('€');
  });

  test('grids have 3 columns on a desktop and 2 on a 390px phone', async ({ page }) => {
    const columns = async () => {
      const tops = await page
        .getByTestId('tile')
        .evaluateAll(tiles => tiles.slice(0, 4).map(t => Math.round(t.getBoundingClientRect().top)));
      return tops.filter(top => top === tops[0]).length;
    };
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${GALLERY}/c/pressed-flowers`);
    expect(await columns()).toBe(3);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${GALLERY}/c/pressed-flowers`);
    expect(await columns()).toBe(2);
  });

  test('search: title block, collections bar, sold work last', async ({ page, request }) => {
    await page.goto(`${GALLERY}/search`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('All work');
    await expect(page.getByTestId('collections-bar')).toBeVisible();
    const names = await tileNames(page);
    // Every sold original (Papaver rhoeas, Helleborus) comes after every available work.
    expect(names.slice(-2).sort()).toEqual(['Helleborus', 'Papaver rhoeas']);
    await expect(page.getByTestId('tile').last().getByTestId('sold')).toHaveText('Sold');
    expect(await productCalls(request)).toContain('/products?sort=newest&page=1&pageSize=24&soldLast=true');
  });

  test('search: work with stock first, then name matches, then the sort (F2)', async ({ page, request }) => {
    // "print": the print by its name, the fern only by its description ("A sun print"). By name, Fern would come first.
    await page.goto(`${GALLERY}/search?q=print&sort=name`);
    expect(await tileNames(page)).toEqual(['Helleborus, print', 'Fern']);
    // The print sold out: the fern, which has stock, now leads although only its description matches.
    await request.post(`${MOCK}/__test/config`, { data: { stock: { 203: 0 } } });
    await page.goto(`${GALLERY}/search?q=print&sort=name`);
    expect(await tileNames(page)).toEqual(['Fern', 'Helleborus, print']);
    // Both match by name, newest first: the sold original after the print that has stock.
    await request.post(`${MOCK}/__test/reset`, { data: {} });
    await page.goto(`${GALLERY}/search?q=helleborus`);
    expect(await tileNames(page)).toEqual(['Helleborus, print', 'Helleborus']);
  });

  test('an edition at stock 0 is "Out of stock" and asks when it will be back; an original is "Sold" (F1)', async ({ page, request }) => {
    await request.post(`${MOCK}/__test/config`, { data: { stock: { 203: 0 }, forms: { contact: true, commission: true } } });
    // Prints & cards isn't an original collection, and the print has no kind field: an edition.
    await page.goto(`${GALLERY}/c/prints`);
    const tile = page.getByTestId('tile').filter({ hasText: 'Helleborus, print' });
    await expect(tile.getByTestId('out-of-stock')).toHaveText('Out of stock');
    await expect(tile.getByTestId('sold')).toHaveCount(0);

    await page.goto(`${GALLERY}/p/helleborus-print`);
    await expect(page.getByTestId('status')).toHaveText('Out of stock');
    const ask = page.getByTestId('ask-link');
    await expect(ask).toHaveText('Ask when it will be back');
    await expect(ask).toHaveClass(/\bbtn\b/);
    await expect(ask).toHaveAttribute('href', '/pages/contact?product=helleborus-print');
    await expect(page.getByTestId('commission-link')).toHaveCount(0);
    await expect(page.getByTestId('add-to-cart')).toHaveCount(0);
    await expect(page.locator('.gbuy')).not.toContainText('Sold');

    // Pressed flowers is an original collection: the helleborus there is sold, with "Commission something similar".
    await page.goto(`${GALLERY}/c/pressed-flowers`);
    await expect(
      page
        .getByTestId('tile')
        .filter({ hasText: /^Helleborus/ })
        .getByTestId('sold'),
    ).toHaveText('Sold');
    await page.goto(`${GALLERY}/p/helleborus`);
    await expect(page.getByTestId('status')).toHaveText('Sold');
    await expect(page.getByTestId('commission-link')).toHaveText('Commission something similar');
  });

  test('a tile says what the product page says: made to order, sold or out of stock by the kind field, else the collection', async ({
    page,
    request,
  }) => {
    const stores = [GALLERY, 'http://localhost:4103'];
    // 202 is made to order in an originals' collection; 203 an original among the prints; 204 an edition among the
    // cyanotypes; 206 has no kind, in an originals' collection.
    await request.post(`${MOCK}/__test/config`, {
      data: { stock: { 202: 0, 203: 0, 204: 0, 206: 0 }, kinds: { 203: 'original', 204: 'edition' } },
    });
    const cases = [
      { collection: 'pressed-flowers', slug: 'eschscholzia-californica', tile: /€120\.00\s*· Made to order\s*$/, status: 'Made to order' },
      { collection: 'prints', slug: 'helleborus-print', tile: /Sold\s*$/, status: 'Sold' },
      { collection: 'cyanotypes', slug: 'octopus', tile: /Out of stock\s*$/, status: 'Out of stock' },
      { collection: 'cyanotypes', slug: 'fern', tile: /Sold\s*$/, status: 'Sold' },
    ];
    for (const store of stores)
      for (const c of cases) {
        await page.goto(`${store}/c/${c.collection}`);
        await expect(page.locator(`a.tile[href="/p/${c.slug}"]`)).toHaveText(c.tile);
        await page.goto(`${store}/p/${c.slug}`);
        await expect(page.getByTestId('status')).toHaveText(c.status);
      }
  });

  test('made to order (kind field) never shows a stock state; without stock it is asked about, not a dead button (F1)', async ({
    page,
    request,
  }) => {
    await page.goto(`${GALLERY}/p/eschscholzia-californica`);
    await expect(page.getByTestId('status')).toHaveText('Made to order');
    await expect(page.getByTestId('product-price')).toContainText('€120.00');
    await expect(page.getByTestId('add-to-cart')).toBeVisible();
    // Made for the buyer: no 14-day right of withdrawal under Delivery.
    await expect(page.getByTestId('fold-delivery').getByTestId('shipping-link')).toBeVisible();
    await expect(page.getByTestId('returns')).toHaveCount(0);
    await expect(page.locator('.gbuy')).not.toContainText('14-day');

    await request.post(`${MOCK}/__test/config`, { data: { stock: { 202: 0 } } });
    await page.goto(`${GALLERY}/p/eschscholzia-californica`);
    await expect(page.getByTestId('status')).toHaveText('Made to order');
    await expect(page.getByTestId('product-price')).toContainText('€120.00');
    await expect(page.locator('.gbuy')).not.toContainText(/Sold|Out of stock/);
    // The API takes no order for goods without stock: no cart, and without the forms the page says so.
    await expect(page.getByTestId('add-to-cart')).toHaveCount(0);
    await expect(page.getByTestId('not-for-sale')).toBeVisible();
    await request.post(`${MOCK}/__test/config`, { data: { stock: { 202: 0 }, forms: { commission: true } } });
    await page.reload();
    await expect(page.getByTestId('commission-link')).toBeVisible();
    await request.post(`${MOCK}/__test/config`, { data: { stock: { 202: 0 }, forms: { contact: true, commission: true } } });
    await page.reload();
    await expect(page.getByTestId('ask-link')).toHaveText('Ask about this piece');
    await expect(page.getByTestId('commission-link')).toHaveCount(0);
  });

  test('the collections bar marks the current collection in --accent-ink, 600, aria-current (F3)', async ({ page }) => {
    await page.goto(`${GALLERY}/c/cyanotypes`);
    const bar = page.getByTestId('collections-bar');
    const current = bar.getByRole('link', { name: 'Cyanotypes' });
    await expect(current).toHaveAttribute('aria-current', 'page');
    await expect(current).toHaveCSS('font-weight', '600');
    // The eyebrow is --accent-ink too.
    const ink = await page.locator('.title-block .eyebrow').evaluate(e => getComputedStyle(e).color);
    await expect(current).toHaveCSS('color', ink);
    const other = bar.getByRole('link', { name: 'Pressed flowers' });
    await expect(other).not.toHaveAttribute('aria-current', 'page');
    await expect(other).not.toHaveCSS('color', ink);
  });

  test('on a phone the collections are one row to swipe, starting at the current one', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(`${GALLERY}/c/prints`);
    await page.waitForLoadState('networkidle');
    const bar = page.getByTestId('collections-bar');
    const tops = await bar.locator('li').evaluateAll(items => items.map(i => Math.round(i.getBoundingClientRect().top)));
    expect(tops.length).toBeGreaterThan(2);
    expect(new Set(tops).size).toBe(1);
    await expect(bar.locator('[aria-current]')).toBeInViewport({ ratio: 0.99 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

    // An arrow while more follow, gone at the end; none where they all fit.
    await bar.locator('ul').evaluate(e => (e.scrollLeft = 0));
    await expect(bar).toHaveClass(/has-more/);
    await bar.locator('ul').evaluate(e => (e.scrollLeft = e.scrollWidth));
    await expect(bar).not.toHaveClass(/has-more/);
    await bar.locator('ul').evaluate(e => (e.scrollLeft = 0));
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(bar).not.toHaveClass(/has-more/);
  });

  test('a search that finds nothing shows the newest works under it', async ({ page }) => {
    await page.goto(`${GALLERY}/search?q=zzzz`);
    await expect(page.getByText('Nothing matches “zzzz”.')).toBeVisible();
    await expect(page.getByTestId('search-newest').getByTestId('tile')).toHaveCount(3);
    await page.goto(`${GALLERY}/search?q=pulsatilla`);
    await expect(page.getByTestId('search-newest')).toHaveCount(0);
  });

  test('beside a longer text the photos stay in view, their bottom too', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 700 });
    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await page.waitForLoadState('networkidle');
    await page.addStyleTag({ content: '.gbuy { min-height: 2400px; }' });
    await page.evaluate(() => window.scrollTo(0, 900));
    const box = (await page.locator('.gphoto').boundingBox())!;
    expect(box.y).toBeLessThanOrEqual(104);
    expect(box.y + box.height).toBeGreaterThan(300);
    expect(box.y + box.height).toBeLessThanOrEqual(700);
  });

  test('"Available only" is in the URL: shareable, rendered on the server, and it toggles back', async ({ page, request }) => {
    await page.goto(`${GALLERY}/c/pressed-flowers`);
    await page.waitForLoadState('networkidle');
    await page.getByTestId('available-only').click();
    await expect(page).toHaveURL(/\/c\/pressed-flowers\?available=1$/);
    await expect.poll(() => tileNames(page)).toEqual(['Pulsatilla vulgaris', 'Eschscholzia californica']);
    await expect(page.getByTestId('available-only')).toHaveClass(/is-on/);

    const html = await (await request.get(`${GALLERY}/c/pressed-flowers?available=1`)).text();
    expect(html).toContain('Pulsatilla vulgaris');
    expect(html).not.toContain('Helleborus');

    await page.reload();
    expect(await tileNames(page)).toEqual(['Pulsatilla vulgaris', 'Eschscholzia californica']);
    await page.getByTestId('available-only').click();
    await expect(page).toHaveURL(/\/c\/pressed-flowers$/);
    await expect.poll(() => tileNames(page)).toHaveLength(4);
  });

  test('a sold original: "Sold", no buy box, specs without the code, its prints, three more from its collection', async ({ page }) => {
    await page.goto(`${GALLERY}/p/helleborus`);
    const product = page.getByTestId('gallery-product');
    await expect(product.locator('.gcrumbs')).toHaveText('Shop / Pressed flowers / Helleborus');
    await expect(product.locator('.gcrumbs').getByRole('link', { name: 'Shop' })).toHaveAttribute('href', '/search');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Helleborus');
    await expect(product.locator('.gbuy__eyebrow')).toHaveText('Pressed flowers');
    await expect(page.getByTestId('status')).toHaveText('Sold');
    await expect(product.getByTestId('product-price')).toHaveCount(0);
    await expect(page.getByTestId('sats')).toHaveCount(0);
    await expect(page.getByTestId('add-to-cart')).toHaveCount(0);
    await expect(page.getByTestId('assurances')).toHaveCount(0);
    await expect(page.getByTestId('specs')).toHaveText(/^\s*Size\s*30×40 cm\s*Year\s*2025\s*$/);
    await expect(page.getByTestId('description')).toContainText('handmade paper');
    // No product code anywhere on the page.
    await expect(product).not.toContainText('RH-013');
    await expect(product).not.toContainText('Product code');

    const prints = page.getByTestId('prints');
    await expect(prints.locator('.tile__name')).toHaveText(['Helleborus, print']);
    const more = page.getByTestId('more');
    await expect(more.getByRole('heading', { level: 2 })).toHaveText('More from Pressed flowers');
    await expect(more.getByTestId('more-link')).toHaveAttribute('href', '/c/pressed-flowers');
    // H5: one arrow, from the template (the text has none of its own).
    await expect(more.getByTestId('more-link')).toHaveText('The whole collection →');
    expect(await more.locator('.tile__name').allTextContents()).toEqual([
      'Pulsatilla vulgaris',
      'Eschscholzia californica',
      'Papaver rhoeas',
    ]);
  });

  test('prints link both ways: original → its print → "Print of" the original', async ({ page, request }) => {
    await page.goto(`${GALLERY}/p/helleborus`);
    await page
      .getByTestId('prints')
      .getByRole('link', { name: /Helleborus, print/ })
      .click();
    await expect(page).toHaveURL(`${GALLERY}/p/helleborus-print`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Helleborus, print');
    // A print is merch: "In stock", not "one of a kind".
    await expect(page.getByTestId('status')).toHaveText('In stock');
    const printOf = page.getByTestId('print-of').getByRole('link');
    await expect(printOf).toHaveText('Print of Helleborus');
    await printOf.click();
    await expect(page).toHaveURL(`${GALLERY}/p/helleborus`);

    const calls = await productCalls(request);
    expect(calls).toContain('/products?field=original_code:RH-013&pageSize=12');
    expect(calls).toContain('/products?code=RH-013&pageSize=1');
    expect(calls).toContain('/products?category=prints&soldLast=true&pageSize=4');
  });

  test('a store without the original_code field: only the server asks for prints, never the browser', async ({ page, request }) => {
    await request.post(`${MOCK}/__test/config`, { data: { galleryPublicFields: ['kind'] } });
    const failed: string[] = [];
    page.on('response', r => r.status() >= 400 && failed.push(r.url()));
    const urls = await requestsOf(page, `${GALLERY}/p/helleborus`);
    expect((await productCalls(request)).filter(c => c.includes('original_code'))).toHaveLength(1);
    expect(urls.filter(u => u.includes('original_code'))).toEqual([]);
    await expect(page.getByTestId('prints')).toHaveCount(0);

    // Another product, opened in the browser: not asked again.
    await page.getByTestId('more').locator('a[href^="/p/"]').first().click();
    await expect(page).not.toHaveURL(/helleborus$/);
    await page.waitForLoadState('networkidle');
    expect((await productCalls(request)).filter(c => c.includes('original_code'))).toHaveLength(1);
    expect(failed).toEqual([]);
  });

  test('an available original can be bought, without a quantity stepper', async ({ page }) => {
    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('product-price')).toHaveText('€120.00');
    await expect(page.getByTestId('sats')).toHaveText(/^\s*or ≈ [\d,]+\ssats with Bitcoin \(Lightning\)\s*$/);
    await expect(page.getByTestId('status')).toHaveText('Available · one of a kind');
    const assurances = page.getByTestId('assurances');
    await expect(assurances).toContainText('Pay by card or with Bitcoin (Lightning)');
    const delivery = page.getByTestId('fold-delivery');
    await expect(delivery.getByTestId('shipping-link')).toHaveAttribute('href', '/pages/shipping');
    await expect(delivery.getByTestId('returns')).toHaveText('14-day right of return');
    await expect(page.getByRole('group', { name: 'Quantity' })).toHaveCount(0);
    await expect(page.locator('.gphoto__thumb')).toHaveCount(3);
    await page.getByTestId('add-to-cart').click();
    await expect(page.getByText('Added to your cart')).toBeVisible();
    await expect(page.getByTestId('add-to-cart')).toBeDisabled();
    await expect(page.getByTestId('max-in-cart')).toContainText('You have the most you can order of this in your cart.');
    await expect(page.getByTestId('cart-count')).toHaveText('1');
  });

  test("photos carry their own width and height; the boxes are --tile-ratio (square) and don't crop", async ({ page, request }) => {
    // Rendered on the server, so the browser reserves the space before any photo loads.
    const html = await (await request.get(`${GALLERY}/`)).text();
    const tileImg = (alt: string) => html.match(new RegExp(`<img[^>]*alt="${alt}"[^>]*>`))?.[0] ?? '';
    expect(tileImg('Eschscholzia californica')).toMatch(/width="400" height="267"/); // landscape 3:2
    expect(tileImg('Pulsatilla vulgaris')).toMatch(/width="400" height="500"/); // portrait 4:5
    // The hero is still the only high-priority image.
    expect(html.match(/<img[^>]*fetchpriority="high"[^>]*>/g)).toHaveLength(1);

    await page.goto(`${GALLERY}/p/eschscholzia-californica`);
    const img = page.locator('img.gphoto__img');
    await expect(img).toHaveAttribute('width', '800');
    await expect(img).toHaveAttribute('height', '533');
    await expect(img).toHaveCSS('object-fit', 'contain');
    // A single photo: no arrows, but a zoom button.
    await expect(page.getByTestId('photo-next')).toHaveCount(0);
    await expect(page.getByTestId('zoom')).toBeVisible();
    // A square box no taller than min(80vh, 900px), centred in its column: no bands beside a square photo.
    const main = page.locator('.gphoto__stage');
    const viewport = page.viewportSize()!;
    const fits = async () => {
      const box = (await main.boundingBox())!;
      const column = (await page.locator('.gphoto').boundingBox())!;
      expect(Math.abs(box.width - box.height)).toBeLessThan(2);
      expect(box.height).toBeLessThan(Math.min(viewport.height * 0.8, 900) + 1);
      expect(Math.abs(box.x - column.x - (column.x + column.width - box.x - box.width))).toBeLessThan(2);
      return box;
    };
    const loaded = await fits();
    expect(loaded.height).toBeGreaterThan(Math.min(viewport.height * 0.8, 900) - 2);
    // The box doesn't wait for the photo: the same size before it loads.
    const blocked = await page.context().newPage();
    await blocked.route('**/img/**', route => (route.request().resourceType() === 'image' ? undefined : route.continue()));
    await blocked.goto(`${GALLERY}/p/eschscholzia-californica`, { waitUntil: 'domcontentloaded' });
    const empty = (await blocked.locator('.gphoto__stage').boundingBox())!;
    expect(Math.round(empty.width)).toBe(Math.round(loaded.width));
    expect(Math.round(empty.height)).toBe(Math.round(loaded.height));
    await blocked.close();

    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await expect(page.locator('.gphoto__thumb img').first()).toHaveAttribute('height', '100');
    const tile = (await page.getByTestId('more').locator('.tile__photo').first().boundingBox())!;
    expect(Math.abs(tile.width - tile.height)).toBeLessThan(2);
  });

  test('photos: the arrows and thumbnails scroll the track; zoom opens full screen and closes with Esc or a click', async ({ page }) => {
    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await page.waitForLoadState('networkidle');
    const thumbs = page.locator('.gphoto__thumb');
    const track = page.locator('.gphoto__track');
    await expect(thumbs.nth(0)).toHaveClass(/is-active/);
    await expect(page.getByTestId('photo-prev')).toBeDisabled();
    await expect(page.locator('.gphoto__slide')).toHaveCount(3);

    await page.getByTestId('photo-next').click();
    await expect(thumbs.nth(1)).toHaveClass(/is-active/);
    await expect.poll(() => track.evaluate(t => Math.round(t.scrollLeft / t.clientWidth))).toBe(1);
    await thumbs.nth(2).click();
    await expect.poll(() => track.evaluate(t => Math.round(t.scrollLeft / t.clientWidth))).toBe(2);
    await expect(page.getByTestId('photo-next')).toBeDisabled();
    // A swipe is a scroll of the track: the current photo follows it.
    await track.evaluate(t => t.scrollTo({ left: 0 }));
    await expect(thumbs.nth(0)).toHaveClass(/is-active/);

    // Zoom: the large photo in a modal dialog over the whole viewport, loaded only once it opens.
    const dialog = page.getByTestId('zoom-dialog');
    await expect(dialog.locator('img')).toHaveCount(0);
    await page.getByTestId('zoom').click();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('img')).toHaveAttribute('src', /\/img\/pulsatilla-vulgaris\/1200\/1500\.svg$/);
    const box = (await dialog.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(Math.round(box.width)).toBe(viewport.width);
    expect(Math.round(box.height)).toBe(viewport.height);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(dialog.locator('img')).toHaveCount(0);

    await page.getByTestId('zoom').click();
    await expect(dialog).toBeVisible();
    await dialog.click();
    await expect(dialog).toBeHidden();
  });

  test('price 0: "Price on request", no sats, no cart button, "Ask about this piece" as the main action', async ({ page, request }) => {
    await request.post(`${MOCK}/__test/config`, { data: { price: { 201: 0 }, forms: { contact: true } } });
    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await expect(page.getByTestId('on-request')).toHaveText('Price on request');
    await expect(page.getByTestId('sats')).toHaveCount(0);
    await expect(page.getByTestId('add-to-cart')).toHaveCount(0);
    await expect(page.getByTestId('status')).toHaveText('Available · one of a kind');
    const ask = page.getByTestId('ask-link');
    await expect(ask).toHaveClass(/\bbtn\b/);
    await expect(ask).toHaveAttribute('href', '/pages/contact?product=pulsatilla-vulgaris');
    // Nothing to pay, so no payment line; delivery and returns still apply.
    await expect(page.getByTestId('assurances')).toHaveCount(0);
    await expect(page.getByTestId('returns')).toBeVisible();
    // Nothing to put in the cart, so no buy bar either.
    await expect(page.getByTestId('buy-bar')).toHaveCount(0);
  });

  test('phone: the photo first, the text under it, 44px arrows', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    const photo = (await page.locator('.gphoto__stage').boundingBox())!;
    const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
    expect(title.y).toBeGreaterThan(photo.y + photo.height);
    const arrow = (await page.getByTestId('photo-next').boundingBox())!;
    expect(Math.round(arrow.width)).toBe(44);
    expect(Math.round(arrow.height)).toBe(44);
    await context.close();
  });

  test("hydration repeats none of the server's API calls, the related lists included", async ({ page, request }) => {
    await page.goto(`${GALLERY}/p/helleborus`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('prints')).toBeVisible();
    expect((await log(request)).filter(c => c.origin && c.method === 'GET')).toEqual([]);
  });

  test('pages load nothing but the store, its fonts and the API', async ({ page }) => {
    const urls = [
      ...(await requestsOf(page, `${GALLERY}/`)),
      ...(await requestsOf(page, `${GALLERY}/c/cyanotypes`)),
      ...(await requestsOf(page, `${GALLERY}/p/pulsatilla-vulgaris`)),
    ];
    const hosts = new Set(urls.map(u => new URL(u).origin));
    expect([...hosts].sort()).toEqual([GALLERY, MOCK]);
    const fonts = urls.filter(u => u.includes('/fonts/'));
    expect(fonts.length).toBeGreaterThan(0);
    expect(fonts.every(u => u.startsWith(`${GALLERY}/fonts/`) && u.endsWith('.woff2'))).toBe(true);
  });

  test('a content page renders; an image from a non-https address shows its alt text', async ({ page }) => {
    await page.goto(`${GALLERY}/pages/about`);
    // The Markdown's "# About" is the title block's h1, not repeated in the body.
    await expect(page.getByTestId('page-title')).toHaveText('About');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByTestId('page-body')).toContainText('The garden');
    await expect(page.getByTestId('page-body').locator('img')).toHaveCount(0);
  });

  test('a page the browser cannot load is not "Page not found": it says so and offers to try again', async ({ page, request }) => {
    // The API refuses the browser's origin (403 origin_not_allowed) but serves the store server, so the first page
    // renders and the next one, loaded in the browser, fails.
    await request.post(`${MOCK}/__test/config`, { data: { allowedOrigins: ['https://rosha.example'] } });
    await page.goto(`${GALLERY}/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pressed flowers from my own garden');
    await page.getByTestId('collections-bar').getByRole('link', { name: 'Pressed flowers' }).click();
    await expect(page.getByTestId('load-failed')).toBeVisible();
    await expect(page.getByTestId('not-found')).toHaveCount(0);
    // Once the API lets the browser in, "Try again" loads the page.
    await request.post(`${MOCK}/__test/config`, { data: { allowedOrigins: null } });
    await page.getByTestId('load-failed').getByRole('button').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pressed flowers');
  });
});

test.describe('gallery theme: title blocks, empty states and forms (design pass D6)', () => {
  test('a journal post without a cover is a text-only card: no image box', async ({ page }) => {
    await page.goto(`${GALLERY}/journal`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Journal');
    const textCard = page.getByTestId('journal-card').filter({ hasText: 'Botanical wishlist at One Gallery' });
    await expect(textCard).toHaveClass(/jcard--text/);
    await expect(textCard.locator('.jcard__cover')).toHaveCount(0);
    await expect(textCard.locator('time')).toBeVisible();
    await expect(textCard.locator('.jcard__excerpt')).toBeVisible();
    // A post with a cover keeps its box.
    await expect(page.getByTestId('journal-card').nth(1).locator('.jcard__cover img')).toHaveCount(1);
  });

  test('an empty cart: the title block, one line, "Go to the shop" and the collections', async ({ page }) => {
    await page.goto(`${GALLERY}/cart`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your cart');
    await expect(page.getByTestId('cart-empty')).toHaveText('Your cart is empty.');
    const shop = page.getByTestId('to-shop');
    await expect(shop).toHaveText('Go to the shop');
    await expect(shop).toHaveAttribute('href', '/search');
    await expect(page.getByTestId('collections-bar')).toBeVisible();
    await shop.click();
    await expect(page).toHaveURL(`${GALLERY}/search`);
  });

  test('an empty checkout looks the same', async ({ page }) => {
    await page.goto(`${GALLERY}/checkout`);
    const empty = page.getByTestId('checkout-empty');
    await expect(empty.getByRole('heading', { level: 1 })).toHaveText('Checkout');
    await expect(empty.getByTestId('to-shop')).toBeVisible();
    await expect(empty.getByTestId('collections-bar')).toBeVisible();
  });

  test('the 404: the empty state and the three newest available works', async ({ page }) => {
    const response = await page.goto(`${GALLERY}/nowhere/at/all`);
    expect(response?.status()).toBe(404);
    const notFound = page.getByTestId('not-found');
    await expect(notFound.getByRole('heading', { level: 1 })).toHaveText('Page not found');
    await expect(notFound.getByTestId('to-shop')).toBeVisible();
    await expect(notFound.getByTestId('collections-bar')).toBeVisible();
    await expect(page.getByTestId('not-found-newest').getByTestId('tile')).toHaveCount(3);
    await expect(page.getByTestId('not-found-newest')).not.toContainText('Sold');
  });

  test('form fields are boxed, 48px high; the consent box is 20px; the date is text as dd.mm.yyyy', async ({ page, request }) => {
    await request.post(`${MOCK}/__test/config`, { data: { forms: { contact: true, commission: true } } });
    await page.goto(`${GALLERY}/pages/commissions`);
    const name = page.getByTestId('form-name');
    expect((await name.boundingBox())?.height).toBe(48);
    const consent = await page.getByTestId('form-consent').boundingBox();
    expect(consent?.width).toBe(20);
    expect(consent?.height).toBe(20);
    // Text, not a date input: Chrome shows a date input in its own UI language's format, whatever the page's lang.
    const date = page.getByTestId('form-q-deadline');
    await expect(date).toHaveAttribute('type', 'text');
    await expect(date).toHaveAttribute('inputmode', 'numeric');
    await expect(date).toHaveAttribute('placeholder', 'dd.mm.yyyy');
    expect((await date.boundingBox())?.height).toBe(48);
  });

  test('a store whose settings failed to load says so and offers to try again', async ({ page, request }) => {
    await request.post(`${MOCK}/__test/config`, { data: { failStore: true } });
    const response = await page.goto(`${GALLERY}/`);
    expect(response?.status()).toBe(503);
    await expect(page.getByTestId('store-failed')).toBeVisible();
    await expect(page.getByTestId('store-unavailable')).toHaveCount(0);
    await request.post(`${MOCK}/__test/config`, { data: { failStore: false } });
    await page.getByTestId('store-failed').getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pressed flowers from my own garden');
  });
});

test.describe('hero link and spotlights (loom21 docs/SPOTLIGHT_PLAN.md)', () => {
  const box = async (page: Page, testId: string) => (await page.getByTestId(testId).first().boundingBox())!;
  const spotImage = {
    thumb: `${MOCK}/img/spot/160/120.svg`,
    normal: `${MOCK}/img/spot/400/300.svg`,
    large: `${MOCK}/img/spot/1200/900.svg`,
    width: 1200,
    height: 900,
  };

  test('the caption: "Now", the link text and →, one link to heroLink.href, on the hero lower left', async ({ page, request }) => {
    const html = await (await request.get(`${GALLERY}/`)).text();
    // Rendered on the server, inside the hero, after its photo; the photo stays the only high-priority image.
    expect(html).toMatch(/<a[^>]*class="gcap"[^>]*href="\/search\?q=glass"/);
    expect(html.match(/<img[^>]*fetchpriority="high"[^>]*>/g)).toHaveLength(1);

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${GALLERY}/`);
    const caption = page.getByTestId('hero-link');
    await expect(caption).toHaveCount(1);
    await expect(caption).toHaveAttribute('href', '/search?q=glass');
    await expect(caption.locator('.eyebrow')).toHaveText('Now');
    await expect(caption.locator('.gcap__text')).toHaveText('Glass trees for Christmas →');
    await expect(caption).toHaveCSS('padding', '20px 28px');
    await expect(caption).toHaveCSS('max-width', '420px');
    // Over the photo, at its lower left.
    const hero = await page.getByTestId('hero').locator('img').boundingBox();
    const cap = await box(page, 'hero-link');
    expect(cap.x).toBeGreaterThan(hero!.x);
    expect(cap.x).toBeLessThan(hero!.x + hero!.width / 3);
    expect(cap.y + cap.height).toBeLessThan(hero!.y + hero!.height);
    expect(cap.y + cap.height).toBeGreaterThan(hero!.y + hero!.height - 80);

    // The router follows it, query included.
    await caption.click();
    await expect(page).toHaveURL(`${GALLERY}/search?q=glass`);
  });

  test('phone: the caption sits under the hero photo at full width', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto(`${GALLERY}/`);
    const hero = (await page.getByTestId('hero').locator('img').boundingBox())!;
    const cap = await box(page, 'hero-link');
    expect(cap.y).toBeGreaterThanOrEqual(hero.y + hero.height - 1);
    expect(cap.width).toBeCloseTo(hero.width, 0);
    await context.close();
  });

  test('three tiles in order after the collections bar, before "Available now"; each one link', async ({ page, request }) => {
    const html = await (await request.get(`${GALLERY}/`)).text();
    const at = (id: string) => html.indexOf(`data-testid="${id}"`);
    expect(at('home-collections')).toBeLessThan(at('spotlights'));
    expect(at('spotlights')).toBeLessThan(at('available-now'));
    // Photos load lazily, never with high priority, with their sizes from the API.
    const photos = html.slice(at('spotlights'), at('available-now')).match(/<img[^>]*>/g) ?? [];
    expect(photos).toHaveLength(3);
    for (const img of photos) {
      expect(img).toContain('loading="lazy"');
      expect(img).not.toContain('fetchpriority');
      expect(img).toMatch(/width="1200"/);
      expect(img).toMatch(/height="900"/);
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${GALLERY}/`);
    const tiles = page.getByTestId('spotlight');
    await expect(tiles).toHaveCount(3);
    await expect(tiles.locator('.gspot__title')).toHaveText(['Sea creatures in cyanotype →', 'Wreaths from the garden →', 'Gift cards →']);
    // A tile without an eyebrow has none.
    await expect(tiles.locator('.gspot__eyebrow')).toHaveText(['New', 'Made to order']);
    await expect(tiles.nth(0)).toHaveAttribute('href', '/c/cyanotypes');
    await expect(tiles.nth(1)).toHaveAttribute('href', '/pages/commissions');
    // An https address: the same tab, rel="noopener".
    await expect(tiles.nth(2)).toHaveAttribute('href', 'https://gifts.rosha.example/cards');
    await expect(tiles.nth(2)).toHaveAttribute('rel', 'noopener');
    await expect(tiles.nth(2)).not.toHaveAttribute('target', /.*/);
    await expect(tiles.nth(0)).not.toHaveAttribute('target', /.*/);
    // Each tile is one link (the photo, the eyebrow and the title in it).
    await expect(page.getByTestId('spotlights').getByRole('link')).toHaveCount(3);

    // Three equal columns, 24px apart; the photo 4:3, cropped to fill, on --surface.
    const boxes = await Promise.all([0, 1, 2].map(async i => (await tiles.nth(i).boundingBox())!));
    expect(boxes[1].x - (boxes[0].x + boxes[0].width)).toBeCloseTo(24, 0);
    expect(boxes[1].width).toBeCloseTo(boxes[0].width, 0);
    expect(boxes[1].y).toBeCloseTo(boxes[0].y, 0);
    const photo = tiles.first().locator('.gspot__photo');
    await expect(photo).toHaveCSS('aspect-ratio', '4 / 3');
    await expect(photo.locator('img')).toHaveCSS('object-fit', 'cover');

    // The router follows a store path.
    await tiles.first().click();
    await expect(page).toHaveURL(`${GALLERY}/c/cyanotypes`);
  });

  test('one or two spotlights keep a third of the row each, centred', async ({ page, request }) => {
    const tile = (title: string, href: string) => ({ eyebrow: null, title, href, image: spotImage });
    await request.post(`${MOCK}/__test/config`, { data: { spotlights: [tile('One', '/c/cyanotypes'), tile('Two', '/c/prints')] } });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${GALLERY}/`);
    const tiles = page.getByTestId('spotlight');
    await expect(tiles).toHaveCount(2);
    const row = page.getByTestId('spotlights');
    const inner = await row.evaluate(e => {
      const r = e.getBoundingClientRect();
      const s = getComputedStyle(e);
      return { left: r.left + parseFloat(s.paddingLeft), right: r.right - parseFloat(s.paddingRight) };
    });
    const [a, b] = await Promise.all([0, 1].map(async i => (await tiles.nth(i).boundingBox())!));
    // A third of the row less the two gaps, as with three.
    expect(a.width).toBeCloseTo((inner.right - inner.left - 48) / 3, 0);
    expect(b.width).toBeCloseTo(a.width, 0);
    expect(Math.abs(a.x - inner.left - (inner.right - (b.x + b.width)))).toBeLessThan(2);
  });

  test('phone: a row that scrolls sideways, tiles 78% wide, no scrollbar, reachable by keyboard', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto(`${GALLERY}/`);
    const row = page.getByTestId('spotlights');
    await expect(row).toHaveCSS('overflow-x', 'auto');
    await expect(row).toHaveCSS('scroll-snap-type', 'x mandatory');
    await expect(row).toHaveCSS('scrollbar-width', 'none');
    const width = await row.evaluate(
      e => e.clientWidth - parseFloat(getComputedStyle(e).paddingLeft) - parseFloat(getComputedStyle(e).paddingRight),
    );
    const tile = (await page.getByTestId('spotlight').first().boundingBox())!;
    expect(tile.width).toBeCloseTo(width * 0.78, 0);
    // The first tile starts at the row's padding, not centred out of reach.
    expect(tile.x).toBeCloseTo(await row.evaluate(e => parseFloat(getComputedStyle(e).paddingLeft)), 0);
    // The page itself doesn't scroll sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    // Tab from the first tile to the third: the row scrolls it into view.
    await page.getByTestId('spotlight').first().focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('spotlight').nth(2)).toBeFocused();
    await expect.poll(() => row.evaluate(e => e.scrollLeft)).toBeGreaterThan(0);
    await expect(page.getByTestId('spotlight').nth(2)).toBeInViewport();
    await context.close();
  });

  test('none rendered without a hero link and with spotlights []', async ({ page, request }) => {
    await request.post(`${MOCK}/__test/config`, { data: { heroLink: null, spotlights: [] } });
    const html = await (await request.get(`${GALLERY}/`)).text();
    expect(html).not.toContain('data-testid="hero-link"');
    expect(html).not.toContain('data-testid="spotlights"');
    expect(html).not.toMatch(/class="[^"]*\bg(spot|cap)\b/);
    await page.goto(`${GALLERY}/`);
    await expect(page.getByTestId('hero').locator('img')).toBeVisible();
    await expect(page.getByTestId('hero-link')).toHaveCount(0);
    await expect(page.getByTestId('spotlight')).toHaveCount(0);
  });

  test('nothing is fetched for them before the hero: no API call, the photos lazily after the hero photo', async ({ page, request }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${GALLERY}/`);
    await page.waitForLoadState('networkidle');
    const lcp = await page.evaluate(
      () =>
        new Promise<string>(resolve =>
          new PerformanceObserver(list => resolve((list.getEntries().at(-1) as PerformanceEntry & { url: string }).url)).observe({
            type: 'largest-contentful-paint',
            buffered: true,
          }),
        ),
    );
    expect(lcp).toContain('/img/hero/');
    const resources = await page.evaluate(() => performance.getEntriesByType('resource').map(r => ({ name: r.name, start: r.startTime })));
    const hero = resources.find(r => r.name.includes('/img/hero/'))!;
    expect(hero).toBeTruthy();
    // The hero is requested first (from the HTML, high priority); the spotlight photos only once laid out.
    const first = resources.find(r => r.name.includes('/img/'));
    expect(first?.name).toBe(hero.name);
    for (const spot of resources.filter(r => r.name.includes('/img/spot-'))) expect(spot.start).toBeGreaterThan(hero.start);
    // No preload for them, and no API call for them: they come with GET /store; the browser repeats nothing.
    expect(await page.locator('link[rel="preload"][href*="/img/spot-"]').count()).toBe(0);
    const calls = await log(request);
    expect(calls.filter(c => /spotlight/i.test(c.path))).toEqual([]);
    expect(calls.filter(c => c.origin && c.method === 'GET')).toEqual([]);
  });

  test('default theme: nothing new without them; with them, a "Now" chip and cards with 4:3 photos', async ({ page, request }) => {
    const before = await (await request.get(`${DEFAULT}/`)).text();
    expect(before).not.toContain('data-testid="hero-link"');
    expect(before).not.toContain('data-testid="spotlights"');
    expect(before).not.toContain('card__photo--wide');

    await request.post(`${MOCK}/__test/config`, {
      data: {
        heroLink: { href: '/c/candles', text: 'Candles for winter' },
        spotlights: [{ eyebrow: 'New', title: 'Beeswax candles', href: '/c/candles', image: spotImage }],
      },
    });
    await page.goto(`${DEFAULT}/`);
    const chip = page.getByTestId('hero-link');
    await expect(chip).toHaveText('Now Candles for winter →');
    await expect(chip).toHaveAttribute('href', '/c/candles');
    await expect(chip).toHaveClass(/chip/);
    const card = page.getByTestId('spotlight');
    await expect(card).toHaveCount(1);
    await expect(card).toHaveClass(/card/);
    await expect(card.locator('.card__name')).toHaveText('Beeswax candles →');
    await expect(card.locator('.card__photo')).toHaveCSS('aspect-ratio', '4 / 3');
    await expect(card.locator('img')).toHaveAttribute('loading', 'lazy');
    await expect(page.locator('[data-theme="gallery"], .gspot, .gcap')).toHaveCount(0);
  });
});

test.describe('product page: fold-outs, phone buy bar, paying with Bitcoin (loom21 docs/SIGNATURE_PLAN.md G12-G14)', () => {
  const afterSign = (details: Locator) => details.locator('summary').evaluate(s => getComputedStyle(s, '::after').content);

  test('Delivery is open with the shipping page’s first paragraph; Frame and Care open on a click', async ({ page, request }) => {
    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('fold').locator('summary')).toHaveText(['Delivery', 'Frame', 'Caring for the work']);
    const delivery = page.getByTestId('fold-delivery');
    await expect(delivery).toHaveAttribute('open', '');
    await expect(delivery.getByTestId('shipping-summary')).toHaveText('Framed and insured.');
    await expect(delivery.getByTestId('shipping-link')).toHaveAttribute('href', '/pages/shipping');
    await expect(delivery.getByTestId('returns')).toHaveText('14-day right of return');
    expect(await afterSign(delivery)).toBe('"−"');
    await expect(delivery.locator('summary')).toHaveCSS('font-family', /Cormorant Garamond/);

    // The frame comes out of the specs into its own section; the size stays in them, said once.
    await expect(page.getByTestId('specs')).toContainText('21×30 cm');
    await expect(page.getByTestId('specs')).not.toContainText('Black wooden frame');
    const frame = page.getByTestId('fold-frame');
    await expect(frame).not.toHaveAttribute('open');
    expect(await afterSign(frame)).toBe('"+"');
    await expect(frame.locator('p')).toBeHidden();
    await frame.locator('summary').click();
    await expect(frame.locator('p')).toHaveText('Black wooden frame, glass');
    expect(await afterSign(frame)).toBe('"−"');
    await delivery.locator('summary').click();
    await expect(delivery).not.toHaveAttribute('open');

    const care = page.getByTestId('fold-care');
    await care.locator('summary').click();
    await expect(care).toContainText('Keep it out of direct sunlight: pressed flowers fade in strong sun.');

    // The shipping page is fetched on the server, and the browser doesn't fetch it again.
    const calls = await log(request);
    expect(calls.some(c => c.method === 'GET' && c.path === '/pages/shipping' && !c.origin)).toBe(true);
    expect(calls.filter(c => c.origin && c.method === 'GET')).toEqual([]);
  });

  test('Care shows the product’s own text; without one, only pressed flowers have advice', async ({ page }) => {
    // Its own public field care, which isn't repeated in the specs.
    await page.goto(`${GALLERY}/p/octopus`);
    await page.waitForLoadState('networkidle');
    const care = page.getByTestId('fold-care');
    await care.locator('summary').click();
    await expect(care.locator('p')).toHaveText('Dust the glass with a dry cloth.');
    await expect(page.getByTestId('specs')).not.toContainText('Dust the glass');

    // Neither the field nor pressed flowers: no section, and no word about flowers.
    await page.goto(`${GALLERY}/p/fern`);
    await expect(page.getByTestId('fold-delivery')).toBeVisible();
    await expect(page.getByTestId('fold-care')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('pressed flowers fade');
  });

  test('the fold-outs work without JavaScript; Frame is left out without a frame', async ({ page, browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const noJs = await context.newPage();
    await noJs.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await expect(noJs.getByTestId('fold-delivery').getByTestId('shipping-summary')).toBeVisible();
    await noJs.getByTestId('fold-care').locator('summary').click();
    await expect(noJs.getByTestId('fold-care')).toHaveAttribute('open', '');
    await context.close();

    // Made to order, without the field: no Frame, and no 14-day return line.
    await page.goto(`${GALLERY}/p/eschscholzia-californica`);
    await expect(page.getByTestId('fold-frame')).toHaveCount(0);
    await expect(page.getByTestId('fold-delivery').getByTestId('returns')).toHaveCount(0);
    // A sold original keeps the facts about the piece but not Delivery.
    await page.goto(`${GALLERY}/p/helleborus`);
    await expect(page.getByTestId('fold-delivery')).toHaveCount(0);
    await expect(page.getByTestId('fold-frame')).toHaveCount(0);
    await expect(page.getByTestId('specs')).toContainText('30×40 cm');
  });

  test('checkout: the summary has each piece’s photo and a title larger than its lines; labels are 15px', async ({ page }) => {
    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await page.waitForLoadState('networkidle');
    await page.getByTestId('add-to-cart').click();
    await expect(page.getByTestId('cart-count')).toHaveText('1');
    await page.goto(`${GALLERY}/checkout`);
    const summary = page.locator('.checkout__summary');
    await expect(summary.getByTestId('summary-photo').locator('img')).toHaveAttribute('src', /pulsatilla/);
    await expect(summary.getByRole('heading', { level: 2 })).toHaveCSS('font-size', '26px');
    await expect(page.locator('.checkout__form .field > span').first()).toHaveCSS('font-size', '15px');
  });

  test('phone: the buy bar appears once "Add to cart" has scrolled away, hides when it is back, and adds to the cart', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await page.waitForLoadState('networkidle');
    const bar = page.getByTestId('buy-bar');
    const toBottom = () => page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    // The button starts below the fold: no bar yet.
    await expect(bar).toBeHidden();
    // A jump from the top straight past the button (End, a fling) shows it too.
    await toBottom();
    await expect(bar).toBeVisible();
    await page.getByTestId('add-to-cart').scrollIntoViewIfNeeded();
    await expect(bar).toBeHidden();

    await toBottom();
    await expect(bar).toBeVisible();
    const price = bar.locator('.gbar__price');
    await expect(price).toHaveText('€120.00');
    await expect(price).toHaveCSS('font-family', /Cormorant Garamond/);
    const box = (await bar.boundingBox())!;
    expect(Math.round(box.y + box.height)).toBe(844);
    // At the very bottom the page has room for it: the footer ends above the bar.
    const footer = (await page.getByTestId('gallery-footer').boundingBox())!;
    expect(footer.y + footer.height).toBeLessThanOrEqual(box.y + 1);

    await bar.getByRole('button', { name: 'Add to cart' }).click();
    await expect(page.getByTestId('cart-count')).toHaveText('1');
    // The box under the main button is out of sight, so the bar has its own message, above it.
    const toast = page.getByTestId('toast');
    await expect(toast).toContainText('Added to your cart');
    await expect(page.getByTestId('added-box')).toHaveCount(0);
    const toastBox = (await toast.boundingBox())!;
    expect(toastBox.y + toastBox.height).toBeLessThanOrEqual((await bar.boundingBox())!.y);
    // One of a kind: now in the cart, so both buttons are spent.
    await expect(bar.getByRole('button')).toBeDisabled();
    await expect(page.getByTestId('add-to-cart')).toBeDisabled();

    await page.getByTestId('add-to-cart').scrollIntoViewIfNeeded();
    await expect(bar).toBeHidden();

    // A desktop never shows it.
    await page.setViewportSize({ width: 1280, height: 800 });
    await toBottom();
    await expect(bar).toBeHidden();
    await context.close();
  });

  test('no buy bar for a piece that cannot be bought', async ({ page, request }) => {
    await request.post(`${MOCK}/__test/config`, { data: { stock: { 203: 0 } } });
    await page.setViewportSize({ width: 390, height: 844 });
    for (const slug of ['helleborus', 'helleborus-print']) {
      await page.goto(`${GALLERY}/p/${slug}`);
      await expect(page.getByTestId('gallery-product')).toBeVisible();
      await expect(page.getByTestId('buy-bar'), slug).toHaveCount(0);
    }
    await request.post(`${MOCK}/__test/config`, { data: { checkoutAvailable: false } });
    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await expect(page.getByTestId('checkout-unavailable')).toBeVisible();
    await expect(page.getByTestId('buy-bar')).toHaveCount(0);
  });

  test('"How?" after the sats line explains paying with Bitcoin; Esc, × and "Got it" close it and focus returns', async ({ page }) => {
    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await page.waitForLoadState('networkidle');
    const how = page.getByTestId('btc-how');
    await expect(how).toHaveText('How?');
    const dialog = page.getByTestId('btc-dialog');
    await expect(dialog).toBeHidden();

    await how.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { level: 2 })).toHaveText('How do I pay with Bitcoin?');
    await expect(dialog.locator('ol b')).toHaveText(['Open a Lightning wallet', 'Scan the QR code', 'Done']);
    // H4: the numbers in 40px --accent-soft circles, 22px display numerals in --accent-ink.
    const n = dialog.locator('.gbtc__n').first();
    await expect(n).toHaveCSS('width', '40px');
    await expect(n).toHaveCSS('height', '40px');
    await expect(n).toHaveCSS('font-size', '22px');
    await expect(n).toHaveCSS('font-family', /Cormorant Garamond/);
    const [soft, ink, bg, color] = await n.evaluate(e => {
      const resolve = (v: string) => {
        const probe = document.createElement('i');
        probe.style.color = getComputedStyle(document.documentElement).getPropertyValue(v);
        document.body.append(probe);
        const c = getComputedStyle(probe).color;
        probe.remove();
        return c;
      };
      return [resolve('--accent-soft'), resolve('--accent-ink'), getComputedStyle(e).backgroundColor, getComputedStyle(e).color];
    });
    expect([bg, color]).toEqual([soft, ink]);
    await expect(dialog).toContainText('straight to the wallet of Rosha, with no bank in between');
    await expect(dialog.getByTestId('btc-card')).toHaveText('No wallet? Pay by card.');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(how).toBeFocused();

    await how.click();
    await dialog.getByTestId('btc-close').click();
    await expect(dialog).toBeHidden();
    await expect(how).toBeFocused();

    await how.click();
    await dialog.getByRole('button', { name: 'Got it' }).click();
    await expect(dialog).toBeHidden();
    await expect(how).toBeFocused();
  });

  test('home: the promise band opens the same explainer; a Bitcoin-only store leaves out "Pay by card"', async ({ page, request }) => {
    await page.goto(`${GALLERY}/`);
    await page.waitForLoadState('networkidle');
    const open = page.getByTestId('promise-payment').getByTestId('promise-btc');
    await expect(open).toHaveText('How do I pay with Bitcoin?');
    const dialog = page.getByTestId('promise-payment').getByTestId('btc-dialog');
    await open.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(open).toBeFocused();

    await expect(dialog.getByTestId('btc-card')).toHaveCount(1);

    await request.post(`${MOCK}/__test/config`, { data: { bitcoinOnly: true } });
    await page.goto(`${GALLERY}/`);
    await page.waitForLoadState('networkidle');
    await open.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('ol > li')).toHaveCount(3);
    await expect(dialog.getByTestId('btc-card')).toHaveCount(0);
  });
});

test.describe('default theme', () => {
  test('looks as before: no gallery markup, no fonts, no gallery-only API calls', async ({ page, request }) => {
    const urls = [
      ...(await requestsOf(page, `${DEFAULT}/`)),
      ...(await requestsOf(page, `${DEFAULT}/c/honey?available=1`)),
      ...(await requestsOf(page, `${DEFAULT}/p/raw-honey`)),
    ];
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'default');
    await expect(page.getByTestId('gallery-header')).toHaveCount(0);
    await expect(page.locator('.header')).toBeVisible();
    expect(urls.filter(u => u.includes('/fonts/'))).toEqual([]);
    // Square photos, cropped to fill, with their sizes from the API (800×800 here, as before).
    const main = page.locator('img.gallery__main');
    await expect(main).toHaveAttribute('width', '800');
    await expect(main).toHaveAttribute('height', '800');
    await expect(main).toHaveCSS('object-fit', 'cover');
    await expect(main).toHaveCSS('aspect-ratio', '1 / 1');

    const calls = await productCalls(request);
    expect(calls).toContain('/products?sort=newest&pageSize=12');
    expect(calls).toContain('/products?category=honey&sort=newest&page=1&pageSize=24');
    expect(calls.filter(c => /soldLast|available|code=|field=/.test(c))).toEqual([]);
    // GET /categories only from the pages that list them, not for the header.
    const categoryCalls = (await log(request)).filter(c => c.path === '/categories' && !c.origin);
    expect(categoryCalls).toHaveLength(2); // home, category page
  });
});

test.describe('themes (loom21 docs/THEMES_PLAN.md)', () => {
  const PLAIN = 'http://localhost:4104';
  const themeFiles = (urls: string[]) => urls.filter(u => /\/theme-[a-z-]+\.css/.test(u)).map(u => new URL(u).pathname);

  test("the server links the store's theme stylesheet only, preloaded, versioned by its content", async ({ request }) => {
    for (const [base, id] of [
      [GALLERY, 'rosha'],
      [PLAIN, 'gallery'],
      [DEFAULT, 'default'],
    ] as const) {
      const html = await (await request.get(`${base}/`)).text();
      expect(html, id).toMatch(new RegExp(`<html[^>]* data-theme="${id}"`));
      // The <link>s (the l21-themes tag lists every theme's URL, for client-rendered pages).
      const links = (html.match(/<link [^>]*>/g) ?? []).filter(l => /theme-[a-z-]+\.css/.test(l));
      const href = String.raw`href="/theme-${id}\.css\?v=[0-9a-f]{8}"`;
      expect(links[0], id).toMatch(new RegExp(String.raw`^<link rel="preload" as="style" ${href}>$`));
      expect(links[1], id).toMatch(new RegExp(String.raw`^<link rel="stylesheet" ${href} data-theme-style`));
      expect(
        links.every(l => l.includes(`/theme-${id}.css?v=`)),
        id,
      ).toBe(true);
    }
  });

  test('a default store loads its theme sheet, and no theme fonts or assets', async ({ page }) => {
    const urls = [...(await requestsOf(page, `${DEFAULT}/`)), ...(await requestsOf(page, `${DEFAULT}/p/raw-honey`))];
    expect([...new Set(themeFiles(urls))]).toEqual(['/theme-default.css']);
    expect(urls.filter(u => u.includes('/fonts/') || u.includes('/themes/'))).toEqual([]);
  });

  test("the plain gallery theme: a thin rule over section titles, no footer art, none of rosha's files", async ({ page }) => {
    const urls = await requestsOf(page, `${PLAIN}/`);
    expect([...new Set(themeFiles(urls))]).toEqual(['/theme-gallery.css']);
    expect(urls.some(u => u.includes('/themes/rosha/'))).toBe(false);
    expect(urls.some(u => u.includes('/fonts/cormorant-garamond'))).toBe(true);
    const heading = page.getByTestId('available-now').locator('.gsechead');
    await expect(heading.locator('svg')).toHaveCount(0);
    const rule = heading.locator('.gsechead__rule');
    await expect(rule).toHaveCSS('height', '1px');
    await expect(page.getByTestId('gallery-footer')).toBeVisible();
    await expect(page.getByTestId('gallery-footer').locator('img.gfooter__print')).toHaveCount(0);
    // The gallery's display face keeps the language's own forms; rosha turns "locl" off.
    await expect(page.getByTestId('intro').locator('h1')).toHaveCSS('font-feature-settings', 'normal');
    await page.goto(`${GALLERY}/`);
    await expect(page.getByTestId('intro').locator('h1')).toHaveCSS('font-feature-settings', '"locl" 0');
  });

  test('a client-rendered page (the cart) links its theme in the browser before it shows', async ({ page }) => {
    const html = await (await page.request.get(`${GALLERY}/cart`)).text();
    expect(html).not.toContain('data-theme=');
    expect(html).toContain('<script id="l21-themes" type="application/json">');
    await page.goto(`${GALLERY}/cart`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'rosha');
    await expect(page.locator('link[data-theme-style]')).toHaveAttribute('href', /^\/theme-rosha\.css\?v=[0-9a-f]{8}$/);
    await expect(page.locator('body')).toHaveCSS('background-image', /paper-grain\.png/);
  });
});
