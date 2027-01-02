import { APIRequestContext, Page, expect, test } from '@playwright/test';

// The contact and commission forms (POST /messages): mostly on the artist's store (gallery theme, port 4103), once on
// the bee shop (default theme, port 4100). Both forms are off in the mock until a test turns them on.
const MOCK = 'http://localhost:5179';
const GALLERY = 'http://localhost:4103';
const DEFAULT = 'http://localhost:4100';

interface Stored {
  store: 'gallery' | 'bees';
  body: Record<string, unknown>;
}

const config = (request: APIRequestContext, data: object) => request.post(`${MOCK}/__test/config`, { data });
const stored = async (request: APIRequestContext): Promise<Stored[]> => (await request.get(`${MOCK}/__test/messages`)).json();
const messagePosts = async (request: APIRequestContext): Promise<number> =>
  ((await (await request.get(`${MOCK}/__test/log`)).json()) as { method: string; path: string }[]).filter(
    c => c.method === 'POST' && c.path === '/messages',
  ).length;

/** A year from today: as the shopper types it (dd.mm.yyyy) and as the API gets it (ISO). */
function nextYear(): { typed: string; iso: string } {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  const iso = d.toISOString().slice(0, 10);
  const [y, m, day] = iso.split('-');
  return { typed: `${day}.${m}.${y}`, iso };
}

/** The form is live (hydrated): Send is off until then. */
async function ready(page: Page): Promise<void> {
  await expect(page.getByTestId('form-send')).toBeEnabled();
}

async function fill(page: Page, message = 'Is this one still available in May?'): Promise<void> {
  await page.getByTestId('form-name').fill('Maria Petrova');
  await page.getByTestId('form-email').fill('maria@example.com');
  await page.getByTestId('form-message').fill(message);
  await page.getByTestId('form-consent').check();
}

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__test/reset`, { data: {} });
});

test.describe('message forms', () => {
  test('a refused message box has the red border in the default theme too', async ({ page, request }) => {
    await config(request, { forms: { contact: true, commission: false } });
    await page.goto(`${DEFAULT}/pages/contact`);
    await ready(page);
    await fill(page, 'Hi');
    await page.getByTestId('form-email').fill('maria');
    await page.getByTestId('form-send').click();
    const border = (id: string) => page.getByTestId(id).evaluate(e => getComputedStyle(e).borderTopColor);
    await expect(page.getByTestId('form-message')).toHaveAttribute('aria-invalid', 'true');
    expect(await border('form-message')).toBe(await border('form-email'));
    expect(await border('form-message')).not.toBe(await border('form-name'));
  });

  test('forms that are off: no form on the pages and no links on the products', async ({ page, request }) => {
    await page.goto(`${GALLERY}/pages/contact`);
    await expect(page.getByTestId('page-body')).toContainText('Write to me.');
    await expect(page.getByTestId('message-form')).toHaveCount(0);
    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await expect(page.getByTestId('gallery-product')).toBeVisible();
    await expect(page.getByTestId('ask-link')).toHaveCount(0);
    await page.goto(`${GALLERY}/p/helleborus`);
    await expect(page.getByTestId('status')).toHaveText('Sold');
    await expect(page.getByTestId('commission-link')).toHaveCount(0);
    await page.goto(`${DEFAULT}/pages/contact`);
    await expect(page.getByTestId('page-body')).toContainText('Questions about bees?');
    await expect(page.getByTestId('message-form')).toHaveCount(0);

    // Contact on, commissions still off: only the contact page has a form.
    await config(request, { forms: { contact: true } });
    await page.goto(`${GALLERY}/pages/commissions`);
    await expect(page.getByTestId('page-body')).toContainText('A piece from your own flowers.');
    await expect(page.getByTestId('message-form')).toHaveCount(0);
    await page.goto(`${GALLERY}/p/helleborus`);
    await expect(page.getByTestId('status')).toHaveText('Sold');
    await expect(page.getByTestId('commission-link')).toHaveCount(0);
  });

  test('a contact message: /contact, sent from the browser with the key, exactly the fields the API takes', async ({ page, request }) => {
    await config(request, { forms: { contact: true } });
    // Rendered on the server, with Send off until the page is live.
    const html = await (await request.get(`${GALLERY}/pages/contact`)).text();
    expect(html).toContain('data-testid="message-form"');
    expect(html).toMatch(/<button[^>]*data-testid="form-send"[^>]*disabled|<button[^>]*disabled[^>]*data-testid="form-send"/);
    expect(html).toContain('href="mailto:studio@rosha.example"');

    const urls: string[] = [];
    page.on('request', r => urls.push(r.url()));
    await page.goto(`${GALLERY}/contact`);
    await expect(page).toHaveURL(`${GALLERY}/pages/contact`);
    await ready(page);
    await expect(page.getByTestId('form-details')).toHaveCount(0);
    await expect(page.getByTestId('form-commission-note')).toHaveCount(0);
    await fill(page);
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-sent')).toHaveText('Thank you. Rosha will reply to maria@example.com.');

    const [message] = await stored(request);
    expect(message.store).toBe('gallery');
    expect(message.body).toEqual({
      type: 'contact',
      name: 'Maria Petrova',
      email: 'maria@example.com',
      phone: null,
      message: 'Is this one still available in May?',
      productId: null,
      language: 'en',
      consent: true,
      website: '',
    });
    const log = (await (await request.get(`${MOCK}/__test/log`)).json()) as {
      method: string;
      path: string;
      key: string | null;
      origin: string | null;
    }[];
    const post = log.find(c => c.method === 'POST' && c.path === '/messages');
    expect(post?.key).toBe('l21_pk_live_rosha');
    expect(post?.origin).toBe(GALLERY);
    // Nothing from anywhere else.
    expect(urls.filter(u => !u.startsWith(GALLERY) && !u.startsWith(MOCK))).toEqual([]);
  });

  test('a sold piece: "Commission something similar" brings it onto the commission form with the details', async ({ page, request }) => {
    await config(request, { forms: { contact: true, commission: true } });
    await page.goto(`${GALLERY}/p/helleborus`);
    // A sold original: commissioning something similar is the main action, asking about it the other one.
    await expect(page.getByTestId('status')).toHaveText('Sold');
    await expect(page.getByTestId('commission-link')).toHaveClass(/\bbtn\b/);
    await expect(page.getByTestId('commission-link')).toHaveText('Commission something similar');
    await expect(page.getByTestId('ask-link')).not.toHaveClass(/\bbtn\b/);
    await expect(page.getByTestId('ask-link')).toHaveAttribute('href', '/pages/contact?product=helleborus');
    await page.getByTestId('commission-link').click();
    await expect(page).toHaveURL(`${GALLERY}/pages/commissions?product=helleborus`);
    const about = page.getByTestId('form-about');
    await expect(about).toContainText('About: Helleborus');
    await expect(about.locator('img')).toHaveAttribute('src', `${MOCK}/img/helleborus/160/200.svg`);
    await ready(page);

    // The artist's five questions (as StorefrontCommissionQuestions.sql gave live forms), all optional, with their help.
    await expect(page.getByTestId('form-details').locator('legend')).toHaveText(/About the piece\s*\(optional\)/);
    await expect(page.getByLabel('Tell me about the piece you have in mind')).toBeVisible();
    await expect(page.getByTestId('form-details').locator('.field > span:first-child')).toHaveText([
      'Occasion',
      'Plants that matter',
      'Size',
      'Budget',
      'Wanted by',
    ]);
    await expect(page.getByTestId('form-q-plants')).toHaveAccessibleDescription('For example lavender and sage from a garden');
    // The generic note under the message; a store asks for its own pictures in a question's help.
    await expect(page.getByTestId('form-commission-note')).toHaveText('Pictures or sketches help. You can send them when Rosha replies.');
    const deadline = nextYear();
    await page.getByTestId('form-q-occasion').selectOption('Shop or corporate gifts');
    await page.getByTestId('form-q-plants').fill('lavender, sage from her garden');
    await page.getByTestId('form-q-size').selectOption('21×30 cm');
    await page.getByTestId('form-q-budget').selectOption('€60–120');
    // Typed as digits on a phone's number pad: the dots come by themselves.
    await page.getByTestId('form-q-deadline').pressSequentially(deadline.typed.replaceAll('.', ''));
    await expect(page.getByTestId('form-q-deadline')).toHaveValue(deadline.typed);
    await fill(page, 'Twelve small framed pieces for our shop, like this one.');
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-sent')).toContainText('Rosha will reply to maria@example.com');

    const [message] = await stored(request);
    expect(message.body).toMatchObject({ type: 'commission', productId: 200, language: 'en', consent: true, website: '' });
    expect(message.body['details']).toEqual({
      occasion: 'Shop or corporate gifts',
      plants: 'lavender, sage from her garden',
      size: '21×30 cm',
      budget: '€60–120',
      deadline: deadline.iso,
    });
  });

  test('a commission with no details sends details: null; × takes the piece off', async ({ page, request }) => {
    await config(request, { forms: { commission: true } });
    // The short link is a server redirect that keeps the query.
    const short = await request.get(`${GALLERY}/commissions?product=helleborus`, { maxRedirects: 0 });
    expect(short.status()).toBe(302);
    expect(short.headers()['location']).toBe('/pages/commissions?product=helleborus');
    await page.goto(`${GALLERY}/commissions?product=helleborus`);
    await expect(page).toHaveURL(`${GALLERY}/pages/commissions?product=helleborus`);
    await expect(page.getByTestId('form-about')).toContainText('Helleborus');
    await ready(page);
    await page.getByTestId('form-remove-product').click();
    await expect(page).toHaveURL(`${GALLERY}/pages/commissions`);
    await expect(page.getByTestId('form-about')).toHaveCount(0);
    await fill(page, 'Something with poppies for my sister.');
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-sent')).toBeVisible();
    const [message] = await stored(request);
    expect(message.body).toMatchObject({ type: 'commission', productId: null, details: null });
  });

  test('an available piece: "Ask about this piece" opens the contact form about it', async ({ page, request }) => {
    await config(request, { forms: { contact: true, commission: true } });
    await page.goto(`${GALLERY}/p/pulsatilla-vulgaris`);
    await expect(page.getByTestId('commission-link')).toHaveCount(0);
    await expect(page.getByTestId('ask-link')).toHaveText('Ask about this piece');
    await expect(page.getByTestId('ask-link')).toHaveAttribute('href', '/pages/contact?product=pulsatilla-vulgaris');
    await page.getByTestId('ask-link').click();
    await expect(page.getByTestId('form-about')).toContainText('About: Pulsatilla vulgaris');
    await ready(page);
    await fill(page);
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-sent')).toBeVisible();
    const [message] = await stored(request);
    expect(message.body).toMatchObject({ type: 'contact', productId: 201 });
    expect('details' in message.body).toBe(false);
  });

  test('validation: the fields say what is wrong and nothing is sent', async ({ page, request }) => {
    await config(request, { forms: { commission: true } });
    await page.goto(`${GALLERY}/pages/commissions`);
    await ready(page);
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-error')).toHaveText('Please check the highlighted fields.');
    const form = page.getByTestId('message-form');
    await expect(form.locator('.field__error', { hasText: 'Required' })).toHaveCount(3);
    await expect(form).toContainText('Please agree, so the message can be kept and answered');
    await expect(page.getByTestId('form-name')).toHaveAttribute('aria-invalid', 'true');
    // Each is its field's description, so a screen reader says it with the field.
    for (const field of ['form-name', 'form-email', 'form-message'])
      await expect(page.getByTestId(field)).toHaveAccessibleDescription('Required');
    await expect(page.getByTestId('form-consent')).toHaveAccessibleDescription(/^Please agree, so the message can be kept/);
    // The first of them, on screen under the sticky header.
    await expect(page.getByTestId('form-name')).toBeFocused();
    await expect(page.getByTestId('form-name')).toBeInViewport({ ratio: 1 });

    await page.getByTestId('form-name').fill('Maria');
    await page.getByTestId('form-email').fill('maria@');
    await page.getByTestId('form-message').fill('Short');
    await page.getByTestId('form-q-deadline').fill('31.02.2027');
    await page.getByTestId('form-send').click();
    await expect(form).toContainText('Enter a valid email address');
    await expect(form).toContainText('Write at least 10 characters');
    await expect(page.getByTestId('form-email')).toHaveAccessibleDescription('Enter a valid email address');
    await expect(page.getByTestId('form-name')).toHaveAccessibleDescription('');
    await expect(form).toContainText('Enter the date as dd.mm.yyyy');
    await page.getByTestId('form-q-deadline').fill('01.01.2020');
    await expect(form).toContainText('Choose today or a later date');
    expect(await messagePosts(request)).toBe(0);

    await page.getByTestId('form-email').fill('maria@example.com');
    await page.getByTestId('form-message').fill('A wreath for the door, please.');
    await page.getByTestId('form-q-deadline').fill(nextYear().typed);
    // The message goes with the last of the fields it is about.
    await expect(page.getByTestId('form-error')).toBeVisible();
    await page.getByTestId('form-consent').check();
    await expect(page.getByTestId('form-error')).toHaveCount(0);
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-sent')).toBeVisible();
    expect(await messagePosts(request)).toBe(1);
  });

  test('a field the API refused is highlighted until it is changed', async ({ page, request }) => {
    await config(request, { forms: { contact: true } });
    await page.goto(`${GALLERY}/pages/contact`);
    await ready(page);
    await fill(page);
    await page.route('**/storefront/v1/messages', route =>
      route.fulfill({
        status: 422,
        contentType: 'application/problem+json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ code: 'validation_failed', errors: { email: ['bad'] } }),
      }),
    );
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-error')).toHaveText('Please check the highlighted fields.');
    await expect(page.getByTestId('form-email')).toHaveAttribute('aria-invalid', 'true');
    await page.getByTestId('form-name').fill('Maria');
    await expect(page.getByTestId('form-error')).toBeVisible();
    await page.getByTestId('form-email').fill('maria.petrova@example.com');
    await expect(page.getByTestId('form-email')).toHaveAttribute('aria-invalid', 'false');
    await expect(page.getByTestId('form-error')).toHaveCount(0);
  });

  test('a refused answer is marked under its question, whatever the case of its key', async ({ page, request }) => {
    const question = { key: 'frameSize', label: 'Frame size', type: 'select', required: false, help: null };
    await config(request, { forms: { commission: true }, commissionQuestions: [{ ...question, options: ['A4', 'A3'] }] });
    await page.goto(`${GALLERY}/pages/commissions`);
    await ready(page);
    await fill(page, 'A frame for our wedding invitation.');
    await page.getByTestId('form-q-frameSize').selectOption('A3');
    // The merchant takes the answer off while the form is open.
    await config(request, { commissionQuestions: [{ ...question, options: ['A4', 'A5'] }] });
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-error')).toHaveText('Please check the highlighted fields.');
    await expect(page.getByTestId('form-q-frameSize')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('form-q-frameSize')).toHaveAccessibleDescription('Please check this');
    await page.getByTestId('form-q-frameSize').selectOption('A4');
    await expect(page.getByTestId('form-error')).toHaveCount(0);
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-sent')).toBeVisible();
  });

  test('a piece no longer in the store: the form says so, and sends without it', async ({ page, request }) => {
    await config(request, { forms: { contact: true } });
    await page.goto(`${DEFAULT}/pages/contact?product=raw-honey`);
    await ready(page);
    await fill(page);
    await config(request, { unpublished: [100] });
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-error')).toContainText('is no longer in the store. Take it off the message with ×');
    await page.getByTestId('form-remove-product').click();
    await expect(page.getByTestId('form-error')).toHaveCount(0);
    await expect(page.getByTestId('form-message')).toHaveValue('Is this one still available in May?');
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-sent')).toBeVisible();
    expect((await stored(request))[0].body['productId']).toBeNull();
  });

  test('a question added after the form was opened: nothing to highlight, so it asks for a reload', async ({ page, request }) => {
    await config(request, { forms: { commission: true }, commissionQuestions: [] });
    await page.goto(`${GALLERY}/pages/commissions`);
    await ready(page);
    await fill(page, 'A frame for our wedding invitation.');
    const added = { key: 'event', label: 'Date of the event', type: 'date', required: true, help: null, options: [] };
    await config(request, { commissionQuestions: [added] });
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-error')).toContainText('This form has changed since you opened it.');
    await expect(page.locator('[data-testid=message-form] [aria-invalid=true]')).toHaveCount(0);
  });

  test("no questions written: the default set in the store's language (budget, wanted by)", async ({ page, request }) => {
    await config(request, { forms: { commission: true }, beeCommissionsPage: true });
    await page.goto(`${DEFAULT}/pages/commissions`);
    await ready(page);
    const details = page.getByTestId('form-details');
    // A shop's words, not an artist's "piece".
    await expect(details.locator('legend')).toHaveText(/^\s*Details\s*\(optional\)\s*$/);
    await expect(page.getByLabel('Tell us what you would like made')).toBeVisible();
    await expect(details.locator('.field > span:first-child')).toHaveText(['Budget', 'Wanted by']);
    await expect(page.getByTestId('form-q-budget')).toHaveAttribute('inputmode', 'decimal');

    await fill(page, 'A hamper of honey for our office.');
    await page.getByTestId('form-q-budget').fill('a lot');
    await page.getByTestId('form-send').click();
    await expect(details).toContainText('Enter a number, like 120 or 12.5');
    expect(await messagePosts(request)).toBe(0);
    await page.getByTestId('form-q-budget').fill('120,50');
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-sent')).toBeVisible();
    const [message] = await stored(request);
    expect(message.body['details']).toEqual({ budget: '120.50' });
  });

  test("the merchant's own questions: a required select, a long answer, a required date and help", async ({ page, request }) => {
    await config(request, {
      forms: { commission: true },
      commissionQuestions: [
        { key: 'frame', label: 'Frame <b>colour</b>', type: 'select', required: true, help: 'Pick one', options: ['Oak', 'Black'] },
        { key: 'story', label: 'Their story', type: 'textarea', required: false, help: null, options: [] },
        { key: 'event', label: 'Date of the event', type: 'date', required: true, help: null, options: [] },
      ],
    });
    await page.goto(`${GALLERY}/pages/commissions`);
    await ready(page);
    const details = page.getByTestId('form-details');
    // Labels as the merchant wrote them (as text, never HTML), required ones marked, no "(optional)".
    await expect(details.locator('.field > span:first-child')).toHaveText(['Frame <b>colour</b> *', 'Their story', 'Date of the event *']);
    await expect(details.locator('legend')).not.toContainText('optional');
    await expect(details.locator('b')).toHaveCount(0);
    await expect(page.getByTestId('form-q-story')).toHaveJSProperty('tagName', 'TEXTAREA');
    await expect(page.getByTestId('form-q-frame').locator('option')).toHaveText(['Choose…', 'Oak', 'Black']);

    await fill(page, 'A frame for our wedding invitation.');
    await page.getByTestId('form-send').click();
    await expect(details.locator('.field__error', { hasText: 'Required' })).toHaveCount(2);
    await expect(page.getByTestId('form-q-frame')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('form-q-frame')).toHaveAccessibleDescription('Pick one Required');
    expect(await messagePosts(request)).toBe(0);

    const event = nextYear();
    await page.getByTestId('form-q-frame').selectOption('Black');
    await page.getByTestId('form-q-story').fill('We met in the garden.\nTwenty years ago.');
    await page.getByTestId('form-q-event').fill(event.typed);
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-sent')).toBeVisible();
    const [message] = await stored(request);
    expect(message.body['details']).toEqual({ frame: 'Black', story: 'We met in the garden.\nTwenty years ago.', event: event.iso });
  });

  test('a Bulgarian store: the default questions and the errors in Bulgarian', async ({ page, request }) => {
    await config(request, { forms: { commission: true }, beeCommissionsPage: true });
    await page.goto('http://localhost:4101/pages/commissions');
    await ready(page);
    const details = page.getByTestId('form-details');
    await expect(details.locator('.field > span:first-child')).toHaveText(['Бюджет', 'Нужна до']);
    await expect(details.locator('legend')).toHaveText(/^\s*Подробности\s*\(по желание\)\s*$/);
    await expect(page.getByLabel('Разкажете какво искате да изработим')).toBeVisible();
    await expect(page.getByTestId('form-commission-note')).toContainText('Снимки или скици помагат. Можете да ги изпратите, когато');
    await page.getByTestId('form-q-budget').fill('много');
    await page.getByTestId('form-q-deadline').fill('31.02.2027');
    await page.getByTestId('form-send').click();
    await expect(details).toContainText('Въведете число, например 120 или 12,5');
    await expect(details).toContainText('Въведете датата като дд.мм.гггг');
  });

  test('a filled honeypot still reads "sent", and the API keeps nothing', async ({ page, request }) => {
    await config(request, { forms: { contact: true } });
    await page.goto(`${GALLERY}/pages/contact`);
    await ready(page);
    await fill(page);
    await page.locator('input[name="website"]').fill('https://spam.example', { force: true });
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-sent')).toBeVisible();
    expect(await messagePosts(request)).toBe(1);
    expect(await stored(request)).toEqual([]);
  });

  test('too many messages (429): try later or write to the store', async ({ page, request }) => {
    await config(request, { forms: { contact: true }, rateLimitMessages: true });
    await page.goto(`${GALLERY}/pages/contact`);
    await ready(page);
    await fill(page);
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-error')).toHaveText('Too many messages; try again later or write to studio@rosha.example.');
    await expect(page.getByTestId('form-sent')).toHaveCount(0);
    await expect(page.getByTestId('form-send')).toBeEnabled();
  });

  test('a shop asks about a product, not a piece, in its language', async ({ page, request }) => {
    await config(request, { forms: { contact: true } });
    for (const [store, text] of [
      [DEFAULT, 'Ask about this product'],
      ['http://localhost:4106', 'Ask about this product'],
      ['http://localhost:4101', 'Попитайте за този продукт'],
    ]) {
      await page.goto(`${store}/p/raw-honey`);
      await expect(page.getByTestId('ask-link')).toHaveText(text);
    }
  });

  test('a default-theme store gets the same form in its own style', async ({ page, request }) => {
    await config(request, { forms: { contact: true } });
    await page.goto(`${DEFAULT}/p/raw-honey`);
    await expect(page.getByTestId('ask-link')).toHaveAttribute('href', '/pages/contact?product=raw-honey');
    await page.goto(`${DEFAULT}/contact`);
    await expect(page).toHaveURL(`${DEFAULT}/pages/contact`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'default');
    await ready(page);
    await fill(page, 'Do you deliver to Plovdiv?');
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('form-sent')).toHaveText('Thank you. Bee shop will reply to maria@example.com.');
    const [message] = await stored(request);
    expect(message.store).toBe('bees');
  });
});
