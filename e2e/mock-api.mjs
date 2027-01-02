// A fake Loom21 Storefront API (/storefront/v1) for local runs and the Playwright tests: a small bee shop, prices
// before VAT, a checkout that is paid when the test says so; and an artist's store whose photos the mock serves itself
// (/img/…), so its pages load nothing from anywhere else: in the rosha theme for key l21_pk_live_rosha (4103,
// rosha.localhost) and in the public gallery theme for l21_pk_live_gallery (4104, gallery.localhost); and a catalogue
// shop in the market theme for l21_pk_live_market (4106, market.localhost): the bee shop's catalogue with 120 products,
// brands and filterable fields on, its photos the mock's own (config.market changes its setup: see MARKET); and the
// same market store as a demo store for l21_pk_live_demo (4107): isDemo, and 409 demo_store on POST /checkouts,
// POST /checkouts/{token}/payments and POST /messages.
// Not the real thing: the real API's rules live in loom21.
//   node e2e/mock-api.mjs            → http://localhost:5179/storefront/v1
// Test controls (not part of the real API):
//   GET  /__test/log       every API request seen, with the headers that matter
//   POST /__test/reset     forget requests, checkouts and overrides
//   POST /__test/config    { storeDisabled, checkoutAvailable, language, bitcoinOnly, hidePrices, stock: { [id]: n },
//                            exactStock (the bee shop shows how many are left: availability.quantity),
//                            unpublished: [ids] (products gone off sale: 404, left out of lists, quotes and checkouts),
//                            price: { [id]: before VAT } (0 = price on request),
//                            theme (the bee shop's; the artist's store is "gallery" or "rosha" by its key),
//                            themeSettings (every store's saved settings; GET /store merges the theme's defaults),
//                            previews ({ [token]: { theme, themeSettings } }: GET /store?preview=<token> shows it with
//                            preview: true; any other token is expired: the saved look, preview: false),
//                            paymentSeconds (how long a payment lives, 600 when not set),
//                            failPayments (that many POST …/payments answer 502 payment_provider_error),
//                            failProducts (GET /products answers 500; the facets and single products still answer;
//                            'available': only the lists asked for with available=true fail),
//                            failStore (GET /store answers 500, as when the API is down; storeDisabled is a refusal),
//                            forms: { contact, commission } (both stores; both off when not set),
//                            commissionQuestions (both stores' commission questions; null = as not set: the artist's
//                            five from before the questions were the merchant's, the bee shop's the default set in its
//                            language), beeCommissionsPage (the bee shop gets a commissions page),
//                            rateLimitMessages (POST /messages answers 429 rate_limited),
//                            journal (the bee shop's two posts are published; the artist's journal always is),
//                            heroLink ({ href, text } or null) and spotlights (a list) for both stores: the artist's
//                            has a hero link and three spotlights when not set, the bee shop none (the market store
//                            a hero link and two spotlights: market: { heroLink: null, spotlights: [] } takes them
//                            away; set the market store's own with market: { spotlights }),
//                            heroImage (a ProductImage or null) and tagline (text or null) for the bee shop: none
//                            when not set; the market store has both (market: { heroImage: null, tagline: null }),
//                            allowedOrigins (a list: a browser call from any other Origin answers 403
//                            origin_not_allowed, as the real API does; the store server sends no Origin),
//                            extraProducts (that many more bee-shop products, newest first, sold out / low / in
//                            stock by turn; brands Acme and Hive & Co, a size S–XL and one of eight colours by turn),
//                            sizes (four values for those products' size field by turn, S–XL when not set: '1,5 kg'),
//                            kinds ({ [id]: text or null }: a product's public field kind in the artist's store, on its
//                            page and in its summaries; null = none. Only the made-to-order piece 202 has one when not set),
//                            categoryPictures ({ [slug]: url } for the bee shop's categories),
//                            showBrands (the bee shop shows brands: brandSlug, brand=, the brands facet; ShowBrands),
//                            filterableFields (the bee shop's public fields that are filters: 'size', 'color', 'material'),
//                            colorField (the colour field's name in the extra products: 'цвят'),
//                            variants (products with variants, loom21 docs/loom21-variants-plan.md: for the bee shop and
//                            the market store a T-shirt in sizes and colours, M / Black sold out, Black with its own
//                            photos, and boots in ten sizes; for the artist's store a print in three sizes; stock and
//                            price above take a variant's id too),
//                            cod (cash on delivery for every store: { fee, minOrderTotal, maxOrderTotal, requiresPhone,
//                            instructions, shipping: ids that allow it (the courier when not set), alone: no online methods }),
//                            promoCodes (replaces PROMO_CODES below: { code, type, value, minSubtotal, ended, usedUp,
//                            usedBy: emails, maxUses (open checkouts count, as the API's) }), promoRateLimited (every code answers promo_rate_limited, as after 10
//                            unknown codes, which the mock also counts until reset),
//                            remindersOffered (every store's GET /store says so: the checkout shows the reminder box),
//                            cartLinks ({ [token]: [{ productId, quantity }] }: GET /cart-restore/{token} answers them;
//                            any other token is 404 not_found, as an expired or unknown link) }
// GET /products/facets answers like the API's (M1): each facet counted with the other filters (its own left out). In brand
// and f.<field>, here and in GET /products, "\," is a comma inside a value and "\\" a backslash, as in the API.
//   GET  /__test/messages  the messages POST /messages kept (never a filled honeypot's)
//   GET  /__test/promo     { failures }: the unknown promo codes sent (quotes and checkouts), each a wrong try
//   GET  /__test/checkouts what each checkout was created with: { email, items, reminderConsent, language, source }
//   POST /__test/pay       pays every open checkout, and an expired one whose payment was on its way
//   POST /__test/processing  every open or expired checkout has a Bitcoin payment seen, not confirmed yet: paying again (a
//                          card too), cancelling and confirming cash on delivery answer 409 payment_processing, and
//                          nothing changes, until it is paid (/__test/pay) or given up ({ processing: false })
//   POST /__test/expire    every open checkout runs out
//   POST /__test/cod       { paymentStatus: 'paid' | 'not_collected' } for every confirmed cash-on-delivery order
//   POST /__test/forget    forgets every checkout (their status is then 404, as after a long time)
// loom21's internal host lookup for hosted mode (on the same port here; loom21 serves it on its internal port only):
//   GET  /internal/storefront-hosts/{hostname}   needs Loom21-Host-Secret
//   GET  /internal/ping                          204 with Loom21-Host-Secret, else 404 (the store's /readyz)
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';

const PORT = Number(process.env.MOCK_API_PORT || 5179);
const KEY = process.env.MOCK_API_KEY || 'l21_pk_live_test';
// A second store on the same API, in Bulgarian (the tests run a second store server with it).
const BG_KEY = 'l21_pk_live_bg';
// An artist's store in the gallery theme: originals (stock 0 = sold), a print linked to its original by original_code.
const GALLERY_KEY = 'l21_pk_live_gallery';
// The same artist's store on her private theme: the API says "rosha" for this key (as for Nadya's storefront).
const ROSHA_KEY = 'l21_pk_live_rosha';
// A catalogue shop in the market theme (loom21 docs/MARKET_PLAN.md, M5): the bee shop's catalogue with 116 more products
// (120 in all), brands and three filterable fields on, its photos from this mock (MARKET below).
const MARKET_KEY = 'l21_pk_live_market';
// A demo store (D1/D2: a theme's showcase): the market store with isDemo, which refuses checkouts, payments and
// messages with 409 demo_store before anything else, as the real API does; quotes work.
const DEMO_KEY = 'l21_pk_live_demo';
const SECRET = process.env.MOCK_API_SECRET || 'l21_ss_test';
// The platform's host secret (hosted mode): the host lookup needs it, and the API takes it as any store's server secret.
const HOST_SECRET = 'host-secret-test';
// The hosts of the hosted stores (*.localhost resolves to this machine in browsers).
const HOSTS = {
  'bees.localhost': { storefrontId: 1, publishableKey: KEY, language: 'en', isEnabled: true },
  'pchelin.localhost': { storefrontId: 2, publishableKey: BG_KEY, language: 'bg', isEnabled: true },
  'closed.localhost': { storefrontId: 3, publishableKey: KEY, language: 'en', isEnabled: false },
  // The artist's store twice: rosha.localhost on her private rosha theme, gallery.localhost on the public gallery theme.
  'rosha.localhost': { storefrontId: 4, publishableKey: ROSHA_KEY, language: 'en', isEnabled: true },
  'gallery.localhost': { storefrontId: 5, publishableKey: GALLERY_KEY, language: 'en', isEnabled: true },
  'market.localhost': { storefrontId: 6, publishableKey: MARKET_KEY, language: 'en', isEnabled: true },
  // Looked up by one test only, so the store server hasn't cached it.
  'fresh.localhost': { storefrontId: 1, publishableKey: KEY, language: 'en', isEnabled: true },
};
const BASE = '/storefront/v1';
const now = '2026-10-20T10:00:00Z';

const categories = [
  { id: '11111111-1111-1111-1111-111111111111', slug: 'honey', name: 'Honey', pictureUrl: null, updatedAt: now },
  { id: '22222222-2222-2222-2222-222222222222', slug: 'candles', name: 'Candles', pictureUrl: null, updatedAt: now },
];

// A product photo has its large size's pixels, like the API's.
const image = name => ({
  thumb: `https://picsum.photos/seed/${name}/160/160`,
  normal: `https://picsum.photos/seed/${name}/400/400`,
  large: `https://picsum.photos/seed/${name}/800/800`,
  width: 800,
  height: 800,
});

const baseProducts = [
  {
    id: 100,
    slug: 'raw-honey',
    name: 'Raw Honey 500g',
    categoryId: categories[0].id,
    category: 'Honey',
    categorySlug: 'honey',
    brand: 'Bee shop',
    model: null,
    measure: 'jar',
    isService: false,
    price: 10,
    code: 'H-500',
    publicDescription: 'Cold-extracted **acacia** honey from the Balkans.\n\n<script>alert(1)</script>',
    stock: 5,
    created: 3,
    customFields: [{ name: 'material', label: 'Jar', value: 'glass' }],
    priceTiers: [{ minQuantity: 3, unitPrice: 8 }],
    images: 2,
  },
  {
    id: 101,
    slug: 'beeswax-candle',
    name: 'Beeswax Candle',
    categoryId: categories[1].id,
    category: 'Candles',
    categorySlug: 'candles',
    brand: null,
    model: null,
    measure: 'pc',
    isService: false,
    price: 6,
    code: null,
    publicDescription: null,
    stock: 1,
    created: 2,
    customFields: [],
    priceTiers: [],
    images: 1,
  },
  {
    id: 102,
    slug: 'hive-inspection',
    name: 'Hive inspection',
    categoryId: null,
    category: null,
    categorySlug: null,
    brand: null,
    model: null,
    measure: 'h',
    isService: true,
    price: 50,
    code: null,
    publicDescription: 'An hour with a beekeeper.',
    stock: null,
    created: 1,
    customFields: [],
    priceTiers: [],
    images: 0,
  },
  {
    id: 103,
    slug: 'sold-out-jar',
    name: 'Chestnut Honey (sold out)',
    categoryId: categories[0].id,
    category: 'Honey',
    categorySlug: 'honey',
    brand: null,
    model: null,
    measure: 'jar',
    isService: false,
    price: 12,
    code: null,
    publicDescription: null,
    stock: 0,
    created: 0,
    customFields: [],
    priceTiers: [],
    images: 1,
  },
];

const pages = [
  { type: 'about', group: 'content', title: 'About us', bodyMarkdown: '# About us\n\nBees since 1990.', updatedAt: now },
  { type: 'contact', group: 'content', title: 'Contact', bodyMarkdown: '# Contact\n\nQuestions about bees?', updatedAt: now },
  {
    type: 'terms',
    group: 'legal',
    title: 'Terms and conditions',
    bodyMarkdown: '# Terms\n\n1. You may withdraw within **14 days**.\n\n[evil](javascript:alert(1))',
    updatedAt: now,
  },
];

// The artist's store. Photos are SVGs from this mock (/img/{seed}/{width}/{height}.svg), portrait like her frames.
const MOCK_ORIGIN = `http://localhost:${PORT}`;
// A hero or a cover keeps no size (width and height null, like the API's); an artwork's photo has its large size's pixels.
const art = (name, w = 4, h = 5) => ({
  thumb: `${MOCK_ORIGIN}/img/${name}/${w * 40}/${h * 40}.svg`,
  normal: `${MOCK_ORIGIN}/img/${name}/${w * 100}/${h * 100}.svg`,
  large: `${MOCK_ORIGIN}/img/${name}/${w * 300}/${h * 300}.svg`,
  width: null,
  height: null,
});
const artPhoto = (name, [w, h] = [4, 5]) => ({ ...art(name, w, h), width: w * 300, height: h * 300 });
const galleryCategories = [
  { id: '33333333-3333-3333-3333-333333333331', slug: 'pressed-flowers', name: 'Pressed flowers', pictureUrl: null, updatedAt: now },
  { id: '33333333-3333-3333-3333-333333333332', slug: 'cyanotypes', name: 'Cyanotypes', pictureUrl: null, updatedAt: now },
  { id: '33333333-3333-3333-3333-333333333333', slug: 'prints', name: 'Prints & cards', pictureUrl: null, updatedAt: now },
];
const artwork = (id, slug, name, category, code, stock, created, fields, images = 1, description = null) => ({
  id,
  slug,
  name,
  categoryId: category.id,
  category: category.name,
  categorySlug: category.slug,
  brand: null,
  model: null,
  measure: 'pc',
  isService: false,
  price: { 'RH-': 120, 'P-0': 25 }[code.slice(0, 3)] ?? 60,
  code,
  publicDescription: description,
  stock,
  created,
  customFields: fields,
  priceTiers: [],
  images,
  art: true,
});
const size = v => ({ name: 'size_cm', label: 'Size', value: v });
const year = v => ({ name: 'year', label: 'Year', value: v });
const frame = v => ({ name: 'frame', label: 'Frame', value: v });
const care = v => ({ name: 'care', label: 'Care', value: v });
const [flowers, cyanotypes, prints] = galleryCategories;
const galleryProducts = [
  artwork(205, 'papaver-rhoeas', 'Papaver rhoeas', flowers, 'RH-040', 0, 11, [size('21×30'), year(2025)]),
  artwork(
    200,
    'helleborus',
    'Helleborus',
    flowers,
    'RH-013',
    0,
    10,
    [size('30×40'), year(2025)],
    2,
    'Hellebores from the garden, pressed on **handmade paper**.',
  ),
  artwork(203, 'helleborus-print', 'Helleborus, print', prints, 'P-013', 8, 9, [
    size('21×30'),
    { name: 'original_code', label: 'Original', value: 'RH-013' },
  ]),
  // Framed: the public field frame fills the product page's "Frame and size" section.
  artwork(
    201,
    'pulsatilla-vulgaris',
    'Pulsatilla vulgaris',
    flowers,
    'RH-020',
    1,
    8,
    [size('21×30'), year(2026), frame('Black wooden frame, glass')],
    3,
  ),
  artwork(204, 'octopus', 'Octopus', cyanotypes, 'RH-102', 1, 7, [size('20×25'), year(2026), care('Dust the glass with a dry cloth.')]),
  // A landscape frame (3:2) among the portrait ones, made to order (the public field kind): never sold or out of stock.
  {
    ...artwork(202, 'eschscholzia-californica', 'Eschscholzia californica', flowers, 'RH-031', 1, 6, [
      year(2026),
      { name: 'kind', label: 'Kind', value: 'made-to-order' },
    ]),
    ratio: [3, 2],
  },
  // Older cyanotypes, all available: with them, more than the home page's six works are available.
  // Its description has "print" (the search tests: a match by description, after one by name).
  artwork(206, 'fern', 'Fern', cyanotypes, 'RH-103', 1, 5, [size('20×25'), year(2026)], 1, 'A sun print on cotton paper.'),
  artwork(207, 'queen-annes-lace', "Queen Anne's lace", cyanotypes, 'RH-104', 1, 4, [size('20×25'), year(2025)]),
  artwork(208, 'ginkgo', 'Ginkgo', cyanotypes, 'RH-105', 1, 3, [size('20×25'), year(2025)]),
];
// The artist's journal: 14 published posts (12 a page, so two pages), newest first, and a draft that answers 404. The
// newest has a cover, a captioned image, a <script> that must show as text, and three works; the second has no cover.
const day = n => new Date(Date.UTC(2026, 10, 20 - n, 9)).toISOString().replace('.000', '');
const post = (slug, title, n, extra = {}) => ({
  slug,
  language: 'en',
  title,
  excerpt: `${title}: notes from the studio.`,
  cover: art(`post-${slug}`, 3, 2),
  publishedAt: day(n),
  updatedAt: day(n),
  bodyMarkdown: `Notes from the studio about ${title.toLowerCase()}.`,
  productIds: [],
  published: true,
  ...extra,
});
const galleryPosts = [
  post('toned-cyanotypes', 'Toned cyanotypes', 0, {
    excerpt: 'Turmeric, paprika and coffee turn the blue into warm browns.',
    updatedAt: day(-1),
    bodyMarkdown: [
      'Cyanotypes are blue. **Toning** them with things from the kitchen changes that.',
      '',
      // The real API's images are https: URLs; the mock's are http:, which the store doesn't load. A path on the store
      // itself is allowed (and it serves this one).
      '![Turmeric, paprika and coffee](/favicon.ico)',
      '',
      '<script>alert(1)</script>',
    ].join('\n'),
    productIds: [204, 201, 205],
  }),
  post('one-gallery-show', 'Botanical wishlist at One Gallery', 1, { cover: null }),
  ...Array.from({ length: 12 }, (_, i) => post(`studio-notes-${i + 1}`, `Studio notes ${i + 1}`, i + 2)),
  post('draft-wreaths', 'Christmas wreaths (draft)', -5, { published: false }),
];
// The bee shop's, when __test/config { journal: true }: a default-theme store with a journal.
const beePosts = [
  post('spring-harvest', 'Spring harvest', 0, { cover: null, productIds: [100], bodyMarkdown: 'The first **acacia** honey is in.' }),
  post('swarm-season', 'Swarm season', 3, { cover: null }),
];
/** The current store's published posts, newest first; the bee shop's are in its language (en or bg). */
const postsOf = () =>
  isGallery()
    ? galleryPosts.filter(p => p.published)
    : state.config.journal
      ? beePosts.map(p => ({ ...p, language: state.language ?? 'en' }))
      : [];
const postSummary = ({ slug, language, title, excerpt, cover, publishedAt, updatedAt }) => ({
  slug,
  language,
  title,
  excerpt,
  cover,
  publishedAt,
  updatedAt,
});

// The fields a store shows publicly (config.galleryPublicFields replaces them); GET /products?field= on any other answers 422, like the real API.
const GALLERY_PUBLIC_FIELDS = ['size_cm', 'year', 'original_code', 'kind', 'frame', 'care'];
const galleryPages = [
  {
    type: 'about',
    group: 'content',
    title: 'About',
    bodyMarkdown: `# About\n\nFlowers from my own garden.\n\n![The garden](${MOCK_ORIGIN}/img/garden/8/5.svg)`,
    updatedAt: now,
  },
  { type: 'contact', group: 'content', title: 'Contact', bodyMarkdown: '# Contact\n\nWrite to me.', updatedAt: now },
  {
    type: 'commissions',
    group: 'content',
    title: 'Commissions',
    bodyMarkdown: '# Commissions\n\nA piece from your own flowers.',
    updatedAt: now,
  },
  { type: 'terms', group: 'legal', title: 'Terms', bodyMarkdown: '# Terms\n\nOriginals are one of a kind.', updatedAt: now },
  { type: 'shipping', group: 'legal', title: 'Delivery', bodyMarkdown: '# Delivery\n\nFramed and insured.', updatedAt: now },
];

// The bee shop's commissions page, only when a test asks for it (beeCommissionsPage), so its other pages stay as they are.
const BEE_COMMISSIONS = {
  type: 'commissions',
  group: 'content',
  title: 'Gift hampers',
  bodyMarkdown: '# Gift hampers\n\nHoney for your guests.',
  updatedAt: now,
};

/**
 * config.extraProducts: that many more bee-shop products, newer than the others, in Honey and Candles by turn, with
 * stock 0, 2 and 8 by turn (sold out, low, in stock): a catalogue big enough for the building blocks' tests.
 */
const extraProducts = () =>
  Array.from({ length: Math.min(200, conf().extraProducts ?? 0) }, (_, i) => ({
    id: 200 + i,
    slug: `extra-${i + 1}`,
    name: `Extra product ${i + 1} with a name long enough to need two lines`,
    categoryId: categories[i % 2].id,
    category: categories[i % 2].name,
    categorySlug: categories[i % 2].slug,
    brand: ['Acme', 'Hive & Co'][Math.floor(i / 2) % 2],
    model: null,
    measure: 'pc',
    isService: false,
    price: 5 + i,
    code: null,
    publicDescription: null,
    stock: [0, 2, 8][i % 3],
    created: 10 + i,
    customFields: [
      { name: 'size', label: 'Size', value: (conf().sizes ?? ['S', 'M', 'L', 'XL'])[i % 4] },
      {
        name: conf().colorField ?? 'color',
        label: 'Colour',
        value: ['Amber', 'Black', 'Blue', 'Green', 'Grey', 'Red', 'White', 'Yellow'][i % 8],
      },
    ],
    priceTiers: [],
    images: 1,
  }));

/**
 * config.variants: groups of variants, newer than the other products. A variant is sold under its own id, with its own
 * code, price, stock and (a few) photos; the rest is its group's. In the Bulgarian store their texts are Bulgarian.
 */
const group = ({ options, variants, ...fields }) => {
  const g = { brand: null, model: null, isService: false, customFields: [], priceTiers: [], stock: null, price: null, ...fields };
  return {
    ...g,
    options,
    variants: variants.map(v => ({ ...g, ...v, name: `${g.name} — ${v.values.join(' / ')}`, images: v.photo ? 1 : 0 })),
  };
};
const variantProducts = () => {
  const bg = state.language === 'bg';
  const t = (en, bulgarian) => (bg ? bulgarian : en);
  const candles = { categoryId: categories[1].id, category: 'Candles', categorySlug: 'candles' };
  const [white, black] = [t('White', 'Бяла'), t('Black', 'Черна')];
  const shirt = (id, size, colour, price, stock, extra = {}) => ({
    id,
    values: [size, colour],
    code: `TS-${size}-${colour === white ? 'W' : 'B'}`,
    price,
    stock,
    photo: colour === black ? 'bee-t-shirt-black' : null,
    ...extra,
  });
  return [
    group({
      ...candles,
      id: 900,
      slug: 'bee-t-shirt',
      name: t('Bee T-shirt', 'Тениска „Пчела“'),
      measure: t('pc', 'бр.'),
      code: 'TS',
      publicDescription: t('Organic cotton, printed by hand.', 'Органичен памук, ръчно щампована.'),
      created: 500,
      images: 2,
      options: [t('Size', 'Размер'), t('Colour', 'Цвят')],
      variants: [
        shirt(901, 'S', white, 20, 5),
        shirt(902, 'S', black, 24, 2),
        shirt(903, 'M', white, 20, 8, { priceTiers: [{ minQuantity: 3, unitPrice: 18 }] }),
        shirt(904, 'M', black, 24, 0),
        shirt(905, 'L', white, 22, 8),
        shirt(906, 'L', black, 26, 8),
      ],
    }),
    group({
      ...candles,
      id: 910,
      slug: 'beekeeper-boots',
      name: t('Beekeeper boots', 'Ботуши за пчелари'),
      measure: t('pair', 'чифт'),
      code: 'BT',
      publicDescription: null,
      created: 499,
      images: 1,
      options: [t('EU size', 'Номер')],
      variants: Array.from({ length: 10 }, (_, i) => ({
        id: 911 + i,
        values: [String(36 + i)],
        code: `BT-${36 + i}`,
        price: 40,
        stock: i === 1 ? 0 : 3,
      })),
    }),
  ];
};
/** The artist's: a print in three sizes, the largest sold out. */
const galleryVariantProducts = () => [
  group({
    ...artwork(920, 'fern-print', 'Fern, print', prints, 'P-103', null, 12, [], 2, 'Printed on cotton paper.'),
    options: ['Size'],
    variants: [
      { id: 921, values: ['21×30'], code: 'P-103-S', price: 25, stock: 4 },
      { id: 922, values: ['30×40'], code: 'P-103-M', price: 40, stock: 4, photo: 'fern-print-framed' },
      { id: 923, values: ['50×70'], code: 'P-103-L', price: 70, stock: 0 },
    ],
  }),
];

/** The current request's store: the artist's for the gallery and rosha keys, the bee shop for the others. */
const isGallery = () => state.key === GALLERY_KEY || state.key === ROSHA_KEY;
/** The market store (MARKET_KEY): the bee shop's catalogue, set up as a catalogue shop. */
const isMarket = () => state.key === MARKET_KEY || state.key === DEMO_KEY;
const isDemo = () => state.key === DEMO_KEY;
// GET /store's remindersOffered (config.remindersOffered, every store): the checkout shows the reminder box.
const remindersOffered = () => state.config.remindersOffered === true;
const MARKET = {
  theme: 'market',
  extraProducts: 116,
  showBrands: true,
  filterableFields: ['size', 'color', 'material'],
  categoryPictures: { honey: `${MOCK_ORIGIN}/img/honey/800/600.svg`, candles: `${MOCK_ORIGIN}/img/candles/800/600.svg` },
  // The split hero (M5b): a picture (no size, as the API's hero), a tagline and a hero link to a collection.
  heroImage: art('market-hero', 16, 9),
  tagline: 'Everything for your workshop, in stock today',
  heroLink: { href: '/c/honey', text: 'Shop new arrivals' },
  // Two active spotlights with pictures (landscape, with their sizes, like the API's). The theme picker's preview
  // (loom21 ClientApp/src/assets/themes/market.webp) is a screenshot of this home.
  spotlights: [
    { eyebrow: 'New', title: 'Smokers and hive tools', href: '/c/honey', image: artPhoto('spot-smokers', [4, 3]) },
    { eyebrow: null, title: 'Wax for candle makers', href: '/c/candles', image: artPhoto('spot-wax', [4, 3]) },
  ],
};
/**
 * The bee shop's settings for this request: the tests' (POST /__test/config); for the market store its own (MARKET),
 * which config.market changes (the tests' other settings, as stock or themeSettings, apply to it too).
 */
const conf = () => (isMarket() ? { ...state.config, ...MARKET, ...(state.config.market ?? {}) } : state.config);
const catalog = () => {
  const all = wholeCatalog();
  const gone = state.config.unpublished ?? [];
  return gone.length ? { ...all, products: all.products.filter(p => !gone.includes(p.id)) } : all;
};
const wholeCatalog = () =>
  isGallery()
    ? {
        categories: galleryCategories,
        products: [...galleryProducts, ...(state.config.variants ? galleryVariantProducts() : [])],
        pages: galleryPages,
        publicFields: state.config.galleryPublicFields ?? GALLERY_PUBLIC_FIELDS,
      }
    : {
        categories: categories.map(c => ({ ...c, pictureUrl: conf().categoryPictures?.[c.slug] ?? c.pictureUrl })),
        products: [...baseProducts, ...extraProducts(), ...(state.config.variants ? variantProducts() : [])],
        pages: state.config.beeCommissionsPage ? [...pages, BEE_COMMISSIONS] : pages,
        publicFields: ['material', 'size', conf().colorField ?? 'color'],
      };
const allProducts = [...baseProducts, ...galleryProducts];

/** A Bitcoin payment of it is seen but not confirmed (/__test/processing); its late payment counts after it expired too. */
const inFlight = c => !!c.processing && ['awaiting_payment', 'expired'].includes(c.status);

/** A flat colour per seed with its name on it: enough to see which photo is which. */
function svg(seed, width, height) {
  let hash = 0;
  for (const c of seed) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  const hue = hash % 360;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect width="100%" height="100%" fill="hsl(${hue} 35% 72%)"/>` +
    `<rect x="10%" y="10%" width="80%" height="80%" fill="none" stroke="hsl(${hue} 40% 35%)" stroke-width="${Math.max(2, width / 100)}"/>` +
    `</svg>`
  );
}

const SHIPPING = [
  { id: 1, name: 'Pickup', price: 0, requiresAddress: false },
  { id: 2, name: 'Courier', price: 5, requiresAddress: true },
];
/** The store's shipping methods; with cash on delivery on, the ones in cod.shipping allow it (the courier when not set). */
const shippingMethodsOf = () => {
  const c = cod();
  return SHIPPING.map(m => ({ ...m, allowsCashOnDelivery: !!c && !state.config.bitcoinOnly && (c.shipping ?? [2]).includes(m.id) }));
};

/**
 * Cash on delivery (loom21 docs/loom21-cash-on-delivery-plan.md §4), on for every store when __test/config sets cod:
 * { fee, minOrderTotal, maxOrderTotal, requiresPhone, instructions, shipping (ids that allow it), alone (no online
 * methods) }; null or unset = off.
 */
const cod = () => state.config.cod ?? null;
/** The settings as the API holds them (on even for a Bitcoin-only store, whose quotes then say why it can't be used). */
const codSettings = () => {
  const c = cod();
  if (!c) return null;
  return {
    fee: c.fee ?? 0,
    minOrderTotal: c.minOrderTotal ?? null,
    maxOrderTotal: c.maxOrderTotal ?? null,
    requiresPhone: c.requiresPhone ?? true,
    instructions: c.instructions ?? null,
  };
};
/** GET /store's cashOnDelivery: never for a Bitcoin-only store (StorefrontShop.OffersCashOnDelivery). */
const codOfStore = () => (state.config.bitcoinOnly ? null : codSettings());
const onlineMethods = () => (cod()?.alone ? [] : state.config.bitcoinOnly ? ['lightning', 'onchain'] : ['lightning', 'onchain', 'card']);

/**
 * Why this order can't be paid on delivery (null = it can), in CodEligibility.Check's order: disabled, a Bitcoin-only
 * store, the delivery method (none chosen doesn't allow it either), the phone (only when confirming: `phone` given),
 * then the limits on the total with VAT, before the fee.
 */
function codReason(total, shippingMethodId, phone) {
  const c = codSettings();
  if (!c) return 'disabled';
  if (state.config.bitcoinOnly) return 'bitcoin_only_store';
  if (!shippingMethodsOf().find(m => m.id === shippingMethodId)?.allowsCashOnDelivery) return 'shipping_method_not_allowed';
  if (phone !== undefined && c.requiresPhone && !phone?.trim()) return 'phone_required';
  if (c.minOrderTotal != null && total < c.minOrderTotal) return 'below_minimum';
  if (c.maxOrderTotal != null && total > c.maxOrderTotal) return 'above_maximum';
  return null;
}

const BTC_RATE = 100_000; // EUR per BTC
const sats = eur => Math.round((eur / BTC_RATE) * 1e8);

/**
 * Promo codes (loom21 docs/loom21-storefront-promo-codes-plan.md §4), every store's (config.promoCodes replaces them),
 * one for each answer: SAVE10 10% off, MINUS5 5 € off (before VAT), SHIPFREE free delivery, BIG50 10% off orders of 50 €
 * or more (before VAT), OLD10 ended, GONE used up, ALL100 100% off (nothing left to pay without delivery), ЛЯТО 15% off
 * (Cyrillic: any case matches), ONCE 10% off, already used by used@example.com (refused at checkout for that email).
 */
const PROMO_CODES = [
  { code: 'SAVE10', type: 'percentage', value: 10 },
  { code: 'MINUS5', type: 'fixed', value: 5 },
  { code: 'SHIPFREE', type: 'free_delivery' },
  { code: 'BIG50', type: 'percentage', value: 10, minSubtotal: 50 },
  { code: 'OLD10', type: 'percentage', value: 10, ended: true },
  { code: 'GONE', type: 'percentage', value: 10, usedUp: true },
  { code: 'ALL100', type: 'percentage', value: 100 },
  { code: 'ЛЯТО', type: 'percentage', value: 15 },
  { code: 'ONCE', type: 'percentage', value: 10, usedBy: ['used@example.com'] },
];
/** Unknown codes an IP may send in the window before every code is refused (promo-failure: 10 per 10 minutes). */
const PROMO_FAILURES = 10;
const round2 = n => Math.round(n * 100) / 100;

/**
 * A promo code against the products' subtotal and the delivery (both before VAT), with the buyer's email at checkout:
 * the quote's `promo`, the warning when it doesn't apply, the discount and free delivery. Checks in the API's order.
 */
function promoOf(input, subtotal, shipping, email = null) {
  const sent = String(input ?? '').trim();
  const refused = (warning, code = sent.toUpperCase(), type = null, minSubtotal = null) => ({
    warning,
    promo: { code, type, amount: 0, amountSats: null, applied: false, minSubtotal },
    discount: 0,
    freeDelivery: false,
  });
  if (state.config.promoRateLimited || state.promoFailures >= PROMO_FAILURES) return refused('promo_rate_limited');
  const found = (state.config.promoCodes ?? PROMO_CODES).find(p => p.code.toUpperCase() === sent.toUpperCase());
  if (!found) {
    state.promoFailures++;
    return refused('promo_invalid');
  }
  if (found.ended) return refused('promo_expired', found.code, found.type);
  if (found.minSubtotal && subtotal < found.minSubtotal) return refused('promo_min_subtotal', found.code, found.type, found.minSubtotal);
  const uses = [...state.checkouts.values()].filter(c => c.promoCode === found.code && !['cancelled', 'expired'].includes(c.status)).length;
  if (found.usedUp || (found.maxUses && uses >= found.maxUses) || (email && found.usedBy?.includes(email.trim().toLowerCase())))
    return refused('promo_used_up', found.code, found.type);
  const freeDelivery = found.type === 'free_delivery';
  const discount =
    found.type === 'percentage' ? round2((subtotal * found.value) / 100) : found.type === 'fixed' ? Math.min(found.value, subtotal) : 0;
  if (round2(subtotal - discount + (freeDelivery ? 0 : shipping)) <= 0) return refused('promo_zero_total', found.code, found.type);
  return {
    warning: null,
    promo: {
      code: found.code,
      type: found.type,
      amount: discount,
      amountSats: discount ? sats(discount * 1.2) : null,
      applied: true,
      minSubtotal: null,
    },
    discount,
    freeDelivery,
  };
}

/** The discount spread over the lines in whole cents, in proportion to each line's total (the API's DiscountAllocator). */
function allocate(lines, discount) {
  const cents = Math.round(discount * 100);
  const total = lines.reduce((s, l) => s + l.lineTotal, 0);
  let left = cents;
  lines.forEach((l, i) => {
    const share = i === lines.length - 1 ? left : Math.min(left, Math.round((cents * l.lineTotal) / (total || 1)));
    left -= share;
    l.discountAmount = share / 100;
  });
}

let state;
function reset() {
  state = {
    log: [],
    checkouts: new Map(),
    idempotency: new Map(),
    messages: [],
    promoFailures: 0,
    config: { storeDisabled: false, checkoutAvailable: true, language: 'en', bitcoinOnly: false, hidePrices: false, stock: {}, price: {} },
  };
}
reset();

// A group's stock and price are its best-stocked and its cheapest variant's on sale (a price above 0), as the API's.
// Like the real API (StorefrontCheckoutRepository.GetAvailableAsync), what open checkouts hold isn't available to anybody,
// the buyer who holds it included.
const stockOf = p =>
  p.variants ? Math.max(...p.variants.map(stockOf)) : (p.id in state.config.stock ? state.config.stock[p.id] : p.stock) - heldOf(p.id);
const heldOf = id =>
  [...state.checkouts.values()]
    .filter(c => c.status === 'awaiting_payment' && Date.parse(c.expiresAt) > Date.now())
    .flatMap(c => c.items)
    .reduce((n, i) => n + (i.productId === id ? i.quantity : 0), 0);
const priceOf = p => (p.variants ? cheapestOnSale(p.variants) : p.id in (state.config.price ?? {}) ? state.config.price[p.id] : p.price);
const cheapestOnSale = variants => {
  const prices = variants.map(priceOf).filter(price => price > 0);
  return prices.length ? Math.min(...prices) : 0;
};
/** What a cart may hold: a simple product or a variant, by its id; a group's id gives the group (variant_required). */
const sellable = id => {
  const { products } = catalog();
  return products.find(p => p.id === id) ?? products.flatMap(p => p.variants ?? []).find(v => v.id === id);
};
const MAX_LINE = 10;

function availability(p) {
  if (p.isService) return { status: 'in_stock', quantity: null, maxQuantity: MAX_LINE };
  const s = stockOf(p);
  const quantity = state.config.exactStock && !p.art ? Math.max(0, s) : null;
  if (s <= 0) return { status: 'out_of_stock', quantity, maxQuantity: 0 };
  // The artist's store shows stock as "hidden": available or sold, never a count.
  if (p.art) return { status: 'available', quantity: null, maxQuantity: Math.min(s, MAX_LINE) };
  return { status: s <= 2 ? 'low_stock' : 'in_stock', quantity, maxQuantity: Math.min(s, MAX_LINE) };
}

function unitPrice(p, quantity) {
  const tier = [...p.priceTiers].reverse().find(t => quantity >= t.minQuantity);
  return tier ? tier.unitPrice : priceOf(p);
}

/** A product's custom fields; the artist's store takes its kind from config.kinds when a test sets it. */
const customFieldsOf = p => {
  const kinds = state.config.kinds ?? {};
  if (!isGallery() || !(p.id in kinds)) return p.customFields;
  const rest = p.customFields.filter(f => f.name !== 'kind');
  return kinds[p.id] == null ? rest : [...rest, { name: 'kind', label: 'Kind', value: kinds[p.id] }];
};
/** A summary's kind: the public field's value, trimmed; null without one. */
const kindOf = p =>
  (catalog().publicFields.includes('kind') && String(customFieldsOf(p).find(f => f.name === 'kind')?.value ?? '').trim()) || null;

function summary(p) {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    categoryId: p.categoryId,
    brand: p.brand,
    measure: p.measure,
    isService: p.isService,
    price: priceOf(p),
    priceSats: state.config.hidePrices ? null : sats(priceOf(p)),
    currency: 'EUR',
    // The market store's photos are this mock's, square, so its pages (and Lighthouse) load nothing from elsewhere.
    image: p.images ? (p.art ? artPhoto(p.slug, p.ratio) : isMarket() ? artPhoto(p.slug, [1, 1]) : image(p.slug)) : null,
    availability: availability(p),
    updatedAt: now,
    // ShowBrands: off unless a test turns it on for the bee shop.
    brandSlug: brandsShown() && p.brand ? slugify(p.brand) : null,
    // A price above 0 and one unit can be bought now; never a group: its buyer picks a variant first.
    canQuickAdd: !p.variants && priceOf(p) > 0 && (p.isService || stockOf(p) > 0),
    hasVariants: !!p.variants,
    priceFrom: !!p.variants?.some(v => priceOf(v) > priceOf(p)),
    kind: kindOf(p),
  };
}

const inStock = p => p.isService || stockOf(p) > 0;
const slugify = name =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const brandsShown = () => !isGallery() && !!conf().showBrands;
const filterable = () => (isGallery() ? [] : (conf().filterableFields ?? []));
/** One parameter split at its commas; "\," is a comma inside a value, "\\" a backslash, any other backslash itself. */
const splitValues = text => {
  const out = [''];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\' && [',', '\\'].includes(text[i + 1])) out[out.length - 1] += text[++i];
    else if (text[i] === ',') out.push('');
    else out[out.length - 1] += text[i];
  }
  return out;
};
/** A repeated or comma-separated parameter's values, trimmed and lower-cased. */
const values = (params, name) =>
  params
    .getAll(name)
    .flatMap(splitValues)
    .map(v => v.trim().toLowerCase())
    .filter(Boolean);
const fieldValue = (p, name) => p.customFields.find(f => f.name === name)?.value;
/** The price as shown, with VAT (the bee shop charges 20%, the artist none). */
const gross = p => Math.round(priceOf(p) * (isGallery() ? 1 : 1.2) * 100) / 100;

/**
 * GET /products' and /products/facets' filters: category, q, available, code, field, priceMin and priceMax (as shown,
 * with VAT), brand and f.<field> (M1). `skip` leaves one out ('category', 'available', 'price', 'brand' or 'f.<field>'),
 * for its facet. { list, byName } or { error }.
 */
function filtered(params, skip = null) {
  const { products, categories: cats, publicFields } = catalog();
  let list = [...products];
  const category = params.get('category');
  if (category && skip !== 'category') {
    const c = cats.find(x => x.slug === category || x.id === category);
    list = c ? list.filter(p => p.categoryId === c.id) : [];
  }
  // q: the name, the category's name or the public description, like the API (without its Bulgarian stemming).
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const byName = p => !!q && p.name.toLowerCase().includes(q);
  if (q) list = list.filter(p => byName(p) || [p.category, p.publicDescription].some(t => t?.toLowerCase().includes(q)));
  if (params.get('available') === 'true' && skip !== 'available') list = list.filter(inStock);
  const code = params.get('code')?.trim();
  if (code) list = list.filter(p => p.code === code || p.variants?.some(v => v.code === code));
  const field = params.get('field');
  if (field) {
    const at = field.indexOf(':');
    const name = at > 0 ? field.slice(0, at) : '';
    if (!publicFields.includes(name)) return { error: { field: ['not a public field'] } };
    const value = field.slice(at + 1);
    list = list.filter(p => p.customFields.some(f => f.name === name && String(f.value) === value));
  }
  if (skip !== 'price') {
    const min = Number(params.get('priceMin') ?? NaN);
    const max = Number(params.get('priceMax') ?? NaN);
    if (Number.isFinite(min)) list = list.filter(p => gross(p) >= min);
    if (Number.isFinite(max)) list = list.filter(p => gross(p) <= max);
  }
  if (params.has('brand')) {
    if (!brandsShown()) return { error: { brand: ['the store does not show brands'] } };
    const brands = values(params, 'brand');
    if (skip !== 'brand') list = list.filter(p => p.brand && brands.includes(slugify(p.brand)));
  }
  for (const key of new Set(params.keys())) {
    if (!key.startsWith('f.')) continue;
    const name = key.slice(2);
    const wanted = values(params, key);
    if (!filterable().includes(name) || !wanted.length) return { error: { [key]: ['not a filterable field'] } };
    if (skip !== key) list = list.filter(p => wanted.includes(String(fieldValue(p, name) ?? '').toLowerCase()));
  }
  return { list, byName };
}

/** A variant's own photos ([] = the group's show). */
const variantPhotos = v => (!v.photo ? [] : [v.art || isMarket() ? artPhoto(v.photo, v.art ? v.ratio : [1, 1]) : image(v.photo)]);

function full(p, selectedVariantId = null) {
  // One product has brandSlug but not canQuickAdd, hasVariants, priceFrom or kind (a summary's only), as the API's.
  const { canQuickAdd: _, hasVariants: _h, priceFrom: _f, kind: _k, ...rest } = summary(p);
  return {
    ...rest,
    category: p.category,
    model: p.model,
    priceTiers: p.priceTiers,
    images: Array.from({ length: p.images }, (_, i) =>
      p.art
        ? artPhoto(i ? `${p.slug}-${i}` : p.slug, p.ratio)
        : isMarket()
          ? artPhoto(i ? `${p.slug}-${i}` : p.slug, [1, 1])
          : image(`${p.slug}-${i}`),
    ),
    customFields: customFieldsOf(p),
    code: p.code,
    publicDescription: p.publicDescription,
    categorySlug: p.categorySlug,
    options: (p.options ?? []).map((name, i) => ({ name, values: [...new Set(p.variants.map(v => v.values[i]))] })),
    variants: (p.variants ?? []).map(v => ({
      id: v.id,
      optionValues: v.values,
      code: v.code,
      price: priceOf(v),
      priceSats: state.config.hidePrices ? null : sats(priceOf(v)),
      priceTiers: v.priceTiers,
      availability: availability(v),
      images: variantPhotos(v),
    })),
    selectedVariantId,
  };
}

// The commission form's questions (loom21: StorefrontCommissionQuestions): the default set in the store's language
// while the merchant wrote none; the artist's store has the five StorefrontCommissionQuestions.sql gave live forms.
const DEFAULT_QUESTIONS = {
  en: [
    { key: 'budget', label: 'Budget', type: 'number', required: false, help: null, options: [] },
    { key: 'deadline', label: 'Wanted by', type: 'date', required: false, help: null, options: [] },
  ],
  bg: [
    { key: 'budget', label: 'Бюджет', type: 'number', required: false, help: null, options: [] },
    { key: 'deadline', label: 'Нужна до', type: 'date', required: false, help: null, options: [] },
  ],
};
const ARTIST_QUESTIONS = [
  {
    key: 'occasion',
    label: 'Occasion',
    type: 'select',
    required: false,
    help: null,
    options: ['Birthday', 'Wedding', 'Anniversary', 'In memory', 'Shop or corporate gifts', 'Something else'],
  },
  {
    key: 'plants',
    label: 'Plants that matter',
    type: 'text',
    required: false,
    help: 'For example lavender and sage from a garden',
    options: [],
  },
  {
    key: 'size',
    label: 'Size',
    type: 'select',
    required: false,
    help: null,
    options: ['10×15 cm', '13×18 cm', '21×30 cm', '30×40 cm', 'Larger', 'Not sure yet'],
  },
  {
    key: 'budget',
    label: 'Budget',
    type: 'select',
    required: false,
    help: null,
    options: ['Up to €30', '€30–60', '€60–120', '€120 or more', 'Not sure yet'],
  },
  { key: 'deadline', label: 'Wanted by', type: 'date', required: false, help: null, options: [] },
];
const commissionQuestions = () =>
  state.config.commissionQuestions ??
  (isGallery() ? ARTIST_QUESTIONS : DEFAULT_QUESTIONS[(state.language ?? state.config.language) === 'bg' ? 'bg' : 'en']);
const forms = () => {
  const f = { contact: false, commission: false, ...state.config.forms };
  return { ...f, commissionQuestions: f.commission ? commissionQuestions() : [] };
};

// GET /store's heroLink and spotlights: the artist's December ones (a store path with a query, two store paths and an
// https address; landscape photos with their sizes, like the API's), or what __test/config sets.
const GALLERY_HERO_LINK = { href: '/search?q=glass', text: 'Glass trees for Christmas' };
const GALLERY_SPOTLIGHTS = [
  { eyebrow: 'New', title: 'Sea creatures in cyanotype', href: '/c/cyanotypes', image: artPhoto('spot-sea', [4, 3]) },
  { eyebrow: 'Made to order', title: 'Wreaths from the garden', href: '/pages/commissions', image: artPhoto('spot-wreath', [4, 3]) },
  { eyebrow: null, title: 'Gift cards', href: 'https://gifts.rosha.example/cards', image: artPhoto('spot-gift', [4, 3]) },
];
const heroLinkOf = fallback => ('heroLink' in conf() ? conf().heroLink : fallback);
const spotlightsOf = fallback => conf().spotlights ?? fallback;

// POST /messages: the answers' checks the real API makes against the questions.
function answerProblem(q, v) {
  if (typeof v !== 'string') return 'not text';
  if (q.type === 'textarea') return v.length > 2000 ? 'length' : null;
  if (q.type === 'number') return /^-?\d{1,15}(\.\d{1,4})?$/.test(v) ? null : 'not a number';
  // A day's grace either side of midnight: the shopper's today may be the API's yesterday.
  if (q.type === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(v) && Date.parse(v) >= Date.now() - 2 * 86_400_000 ? null : 'past';
  if (q.type === 'select') return q.options.includes(v) ? null : 'not an option';
  return v.length > 200 || /[\r\n]/.test(v) ? 'length' : null;
}

/** The 422's errors per field, or null when the message is fine. */
function messageErrors(b) {
  const errors = {};
  const bad = (field, why) => (errors[field] ??= []).push(why);
  const text = v => (typeof v === 'string' ? v.trim() : '');
  if (text(b.name).length < 1 || text(b.name).length > 100) bad('name', 'length');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text(b.email)) || text(b.email).length > 254) bad('email', 'invalid');
  if (text(b.message).length < 10 || text(b.message).length > 4000) bad('message', 'length');
  if (b.consent !== true) bad('consent', 'required');
  const details = b.details ?? {};
  if (b.type === 'contact' && Object.keys(details).length) bad('details', 'not for a contact message');
  if (b.type === 'commission') {
    const questions = commissionQuestions();
    for (const k of Object.keys(details)) if (!questions.some(q => q.key === k)) bad(`details.${k}`, 'unknown');
    for (const q of questions) {
      const v = details[q.key];
      if (v == null || (typeof v === 'string' && !v.trim())) {
        if (q.required) bad(`details.${q.key}`, 'required');
      } else {
        const why = answerProblem(q, v);
        if (why) bad(`details.${q.key}`, why);
      }
    }
  }
  // A published product or one of its variants, as the API's.
  if (b.productId != null && !sellable(b.productId)) bad('productId', 'unknown');
  return Object.keys(errors).length ? errors : null;
}

// The backend's theme registry (loom21: StorefrontThemes.cs): each theme's settings with their defaults (rosha's are
// gallery's with the paper grain on).
const GALLERY_SETTINGS = {
  accent: '#24456e',
  fontPairing: 'classic',
  tileRatio: '1/1',
  cardStyle: 'mat',
  paperTexture: false,
  colorScheme: 'auto',
};
const THEME_SETTINGS = {
  default: { accent: '#1f6feb', fontPairing: 'modern', colorScheme: 'auto' },
  gallery: GALLERY_SETTINGS,
  rosha: { ...GALLERY_SETTINGS, paperTexture: true },
  market: { accent: '#0f766e', colorScheme: 'auto', tileRatio: '1/1', gridDensity: 'compact', showSatsInGrid: true },
};

/**
 * GET /store's theme, themeSettings and accentColor, as the API merges them: the theme's defaults, then the store's old
 * accent colour, then its saved settings (config.themeSettings) or a preview's; a key the theme doesn't take is left out.
 */
function look(savedTheme, legacyAccent, preview) {
  const theme = preview ? preview.theme : savedTheme;
  const chosen = (preview ? preview.themeSettings : state.config.themeSettings) ?? {};
  const defaults = THEME_SETTINGS[theme] ?? THEME_SETTINGS.default;
  const themeSettings = { ...defaults };
  for (const [key, value] of Object.entries({ accent: legacyAccent, ...chosen }))
    if (key in defaults && value != null) themeSettings[key] = value;
  return { theme, themeSettings, accentColor: chosen.accent ?? legacyAccent, preview: !!preview };
}

/** The store; `preview` ({ theme, themeSettings }) shows instead of the saved look, as for a good ?preview= token. */
function store(preview = null) {
  const c = state.config;
  if (isGallery())
    return {
      name: 'Rosha',
      logoUrl: null,
      supportEmail: 'studio@rosha.example',
      currency: 'EUR',
      // bitcoinOnly here only takes the card away (the home page's payment line).
      paymentMethods: onlineMethods(),
      shippingMethods: shippingMethodsOf(),
      bitcoin: { hidePrices: false, bitcoinOnly: false },
      vat: { charged: false, rate: 0 },
      stockDisplay: 'hidden',
      checkoutAvailable: c.checkoutAvailable,
      showPoweredBy: true,
      language: 'en',
      seoTitle: 'Rosha: pressed flowers and cyanotypes',
      seoDescription: 'Pressed flowers, cyanotypes and glass, made in Sofia.',
      socialLinks: [],
      footerText: null,
      ...look(state.key === ROSHA_KEY ? 'rosha' : 'gallery', '#24456e', preview),
      heroImage: art('hero', 16, 9),
      tagline: 'Pressed flowers from my own garden\nCyanotypes and glass\nMade slowly in Sofia',
      forms: forms(),
      journal: true,
      heroLink: heroLinkOf(GALLERY_HERO_LINK),
      spotlights: spotlightsOf(GALLERY_SPOTLIGHTS),
      isDemo: false,
      cashOnDelivery: codOfStore(),
      remindersOffered: remindersOffered(),
    };
  return {
    name: isMarket() ? 'Hive Supply' : 'Bee shop',
    logoUrl: null,
    supportEmail: 'help@bees.example',
    currency: 'EUR',
    paymentMethods: onlineMethods(),
    shippingMethods: shippingMethodsOf(),
    bitcoin: { hidePrices: c.hidePrices, bitcoinOnly: c.bitcoinOnly },
    vat: { charged: true, rate: 20 },
    stockDisplay: 'bucket',
    checkoutAvailable: c.checkoutAvailable,
    showPoweredBy: true,
    language: state.language ?? c.language,
    seoTitle: 'Bee shop: raw honey from the Balkans',
    seoDescription: 'Honey, candles and hive inspections.',
    socialLinks: ['https://instagram.com/bees'],
    footerText: 'Bee shop Ltd, Sofia',
    // The market store is new: no accent colour from before theme settings, so its theme's default shows.
    ...look(conf().theme ?? 'default', isMarket() ? null : '#c47f00', preview),
    heroImage: conf().heroImage ?? null,
    tagline: conf().tagline ?? null,
    forms: forms(),
    journal: postsOf().length > 0,
    heroLink: heroLinkOf(null),
    spotlights: spotlightsOf([]),
    isDemo: isDemo(),
    cashOnDelivery: codOfStore(),
    remindersOffered: remindersOffered(),
  };
}

function quote(items, shippingMethodId, paymentMethod = null, promoCode = null, email = null) {
  const lines = [];
  const warnings = [];
  for (const item of items) {
    const p = sellable(item.productId);
    if (!p) {
      warnings.push({ code: 'product_unavailable', productId: item.productId, message: 'Not available.' });
      continue;
    }
    if (p.variants) {
      warnings.push({ code: 'variant_required', productId: p.id, message: 'Choose an option for this product first.' });
      continue;
    }
    // Like the real API (StorefrontPricing.PriceAsync): the line keeps the quantity asked for, also when sold out, and
    // maxQuantity says how many can be bought. Bringing the cart down is the store's.
    const a = availability(p);
    const quantity = item.quantity;
    if (a.maxQuantity === 0) warnings.push({ code: 'out_of_stock', productId: p.id, message: 'Sold out.' });
    else if (quantity > a.maxQuantity) warnings.push({ code: 'quantity_over_max', productId: p.id, message: 'Over the maximum.' });
    const u = unitPrice(p, quantity);
    lines.push({
      productId: p.id,
      name: p.name,
      quantity,
      unitPrice: u,
      lineTotal: +(u * quantity).toFixed(2),
      priceSource: 'base',
      availability: a.status,
      maxQuantity: a.maxQuantity,
      discountAmount: 0,
    });
  }
  const subtotal = +lines.reduce((s, l) => s + l.lineTotal, 0).toFixed(2);
  const method = shippingMethodsOf().find(m => m.id === shippingMethodId);
  if (shippingMethodId != null && !method) warnings.push({ code: 'shipping_method_unknown', productId: null, message: 'Unknown method.' });
  // The promo code: after the prices, products only (free delivery makes the delivery 0); its warning when it doesn't apply.
  const promo = promoCode != null && String(promoCode).trim() ? promoOf(promoCode, subtotal, method?.price ?? 0, email) : null;
  if (promo?.warning) warnings.push({ code: promo.warning, productId: null, message: 'The promo code does not apply.' });
  const discount = promo?.discount ?? 0;
  if (discount) allocate(lines, discount);
  const shipping = promo?.freeDelivery ? 0 : (method?.price ?? 0);
  const vat = +((subtotal - discount + shipping) * 0.2).toFixed(2);
  const before = +(subtotal - discount + shipping + vat).toFixed(2);
  // Cash on delivery: whether this order may use it, and with paymentMethod cash_on_delivery its fee (and the fee's VAT).
  const reason = cod() ? codReason(before, shippingMethodId) : null;
  const codFee = paymentMethod === 'cash_on_delivery' && cod() && !reason ? codSettings().fee || null : null;
  const total = codFee ? +(before + codFee * 1.2).toFixed(2) : before;
  return {
    currency: 'EUR',
    lines,
    subtotal,
    shipping,
    vat: { rate: 20, amount: codFee ? +(vat + codFee * 0.2).toFixed(2) : vat },
    total,
    totalSats: state.config.hidePrices || paymentMethod === 'cash_on_delivery' ? null : sats(total),
    btcRate: { value: BTC_RATE, source: 'mock', asOf: now },
    warnings,
    codFee,
    cashOnDelivery: cod() ? { available: !reason, reason } : null,
    promo: promo?.promo ?? null,
  };
}

const problem = (res, status, code, extra = {}, headers = {}) =>
  send(
    res,
    status,
    { type: `https://loom21.com/docs/storefront-api/errors#${code}`, title: 'Error', status, detail: code, code, ...extra },
    'application/problem+json',
    headers,
  );

function send(res, status, body, type = 'application/json', headers = {}) {
  res.writeHead(status, { 'Content-Type': type, ...headers });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

function cors(req, res) {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Expose-Headers', 'ETag, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After');
  }
}

async function body(req) {
  let text = '';
  for await (const chunk of req) text += chunk;
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return null;
  }
}

const statusOf = c => ({
  status: c.status,
  orderNumber: c.status === 'paid' || c.status === 'confirmed' ? '0000000042' : null,
  expiresAt: c.expiresAt,
  paidAt: c.status === 'paid' ? new Date().toISOString() : null,
  method: c.payment?.method ?? null,
  total: c.total,
  currency: 'EUR',
  buyerEmail: c.email.replace(/^(.).*(@.*)$/, '$1***$2'),
  receiptUrl: c.status === 'paid' ? 'https://app.loom21.com/receipt/test' : null,
  hostedPaymentUrl: c.cod ? null : (c.payment?.hostedPaymentUrl ?? null),
  paymentStatus: c.cod?.paymentStatus ?? null,
  amountDueOnDelivery: c.cod?.paymentStatus === 'awaiting_cash_on_delivery' ? c.cod.amountDueOnDelivery : null,
});

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;
  cors(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': req.headers.origin ?? '*',
      'Access-Control-Allow-Methods': 'GET, POST',
      // Like the real API: never Loom21-Server-Secret.
      'Access-Control-Allow-Headers': 'Loom21-Publishable-Key, Content-Type, Idempotency-Key, If-None-Match',
      'Access-Control-Max-Age': '600',
    });
    return res.end();
  }

  if (path.startsWith('/__test/')) {
    if (path === '/__test/log') return send(res, 200, state.log);
    if (path === '/__test/promo') return send(res, 200, { failures: state.promoFailures });
    if (path === '/__test/reset') {
      reset();
      return send(res, 204);
    }
    if (path === '/__test/config') {
      Object.assign(state.config, (await body(req)) ?? {});
      return send(res, 204);
    }
    if (path === '/__test/messages') return send(res, 200, state.messages);
    if (path === '/__test/checkouts')
      return send(
        res,
        200,
        [...state.checkouts.values()].map(c => ({
          email: c.email,
          items: c.items,
          reminderConsent: c.reminderConsent,
          language: c.language,
          source: c.source,
        })),
      );
    if (path === '/__test/pay') {
      for (const c of state.checkouts.values()) if (c.status === 'awaiting_payment' || inFlight(c)) c.status = 'paid';
      return send(res, 204);
    }
    if (path === '/__test/processing') {
      const processing = (await body(req))?.processing !== false;
      for (const c of state.checkouts.values()) if (['awaiting_payment', 'expired'].includes(c.status)) c.processing = processing;
      return send(res, 204);
    }
    if (path === '/__test/expire') {
      for (const c of state.checkouts.values())
        if (c.status === 'awaiting_payment') Object.assign(c, { status: 'expired', expiresAt: new Date().toISOString() });
      return send(res, 204);
    }
    // The merchant's side of a cash-on-delivery order: { paymentStatus: 'paid' } (cash collected: the checkout is paid)
    // or 'not_collected' (refused or returned: it stays confirmed), for every confirmed checkout. null after 'paid': the
    // merchant credited it in full (the real API then says paid, without a paymentStatus).
    if (path === '/__test/cod') {
      const paymentStatus = (await body(req))?.paymentStatus;
      for (const c of state.checkouts.values())
        if (c.cod) {
          c.cod.paymentStatus = paymentStatus;
          if (paymentStatus === 'paid') c.status = 'paid';
        }
      return send(res, 204);
    }
    if (path === '/__test/forget') {
      state.checkouts.clear();
      return send(res, 204);
    }
    return send(res, 404, { error: 'unknown test control' });
  }

  let host;
  if (req.method === 'GET' && path === '/internal/ping') {
    if (req.headers['loom21-host-secret'] !== HOST_SECRET) return send(res, 404, {});
    return send(res, 204);
  }
  if (req.method === 'GET' && (host = path.match(/^\/internal\/storefront-hosts\/([^/]+)$/))) {
    state.log.push({ method: 'GET', path, key: null, secret: req.headers['loom21-host-secret'] ?? null, clientIp: null, origin: null });
    if (req.headers['loom21-host-secret'] !== HOST_SECRET) return send(res, 404, {});
    const found = HOSTS[decodeURIComponent(host[1]).toLowerCase()];
    return found ? send(res, 200, found) : send(res, 404, {});
  }

  let img;
  if (req.method === 'GET' && (img = path.match(/^\/img\/([\w-]+)\/(\d{1,4})\/(\d{1,4})\.svg$/))) {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' });
    return res.end(svg(img[1], Number(img[2]), Number(img[3])));
  }

  if (!path.startsWith(BASE)) return send(res, 404, { error: 'not the storefront API' });
  const route = path.slice(BASE.length) || '/';
  state.log.push({
    method: req.method,
    path: route + url.search,
    key: req.headers['loom21-publishable-key'] ?? null,
    secret: req.headers['loom21-server-secret'] ?? null,
    clientIp: req.headers['loom21-client-ip'] ?? null,
    origin: req.headers.origin ?? null,
  });

  const origin = req.headers.origin;
  if (origin && state.config.allowedOrigins && !state.config.allowedOrigins.includes(origin))
    return problem(res, 403, 'origin_not_allowed', { detail: `Origin ${origin} isn't allowed for this storefront.` });

  const key = req.headers['loom21-publishable-key'];
  if (![KEY, BG_KEY, GALLERY_KEY, ROSHA_KEY, MARKET_KEY, DEMO_KEY].includes(key) || state.config.storeDisabled)
    return problem(res, 401, 'invalid_key');
  state.key = key;
  state.language = key === BG_KEY ? 'bg' : state.config.language;
  const serverSecret = req.headers['loom21-server-secret'];
  if (serverSecret && serverSecret !== SECRET && serverSecret !== HOST_SECRET) return problem(res, 401, 'invalid_server_secret');

  let m;
  if (req.method === 'GET' && route === '/store') {
    if (state.config.failStore) return problem(res, 500, 'internal_error');
    // Like the real API: a preview is never cached; a token it doesn't know gives the saved look with preview: false.
    const token = url.searchParams.get('preview');
    if (token === null) return send(res, 200, store());
    return send(res, 200, store(state.config.previews?.[token] ?? null), 'application/json', { 'Cache-Control': 'no-store' });
  }
  if (req.method === 'GET' && route === '/categories') return send(res, 200, catalog().categories);
  if (req.method === 'GET' && route === '/pages')
    return send(
      res,
      200,
      catalog().pages.map(({ type, group, title, updatedAt }) => ({ type, group, title, updatedAt })),
    );
  if (req.method === 'GET' && (m = route.match(/^\/pages\/([^/]+)$/))) {
    const page = catalog().pages.find(p => p.type === decodeURIComponent(m[1]));
    return page ? send(res, 200, page) : problem(res, 404, 'not_found');
  }
  if (req.method === 'GET' && route === '/sitemap')
    return send(res, 200, {
      categories: catalog().categories.map(c => ({ slug: c.slug, updatedAt: now })),
      products: catalog().products.map(p => ({ slug: p.slug, updatedAt: now })),
      // The artist's also has a Bulgarian translation (B4), which this one-language site leaves out of its sitemap.
      posts: [
        ...postsOf().map(({ slug, language, updatedAt }) => ({ slug, language, updatedAt })),
        ...(isGallery() ? [{ slug: 'tonirani-cianotipii', language: 'bg', updatedAt: now }] : []),
      ],
    });

  if (req.method === 'GET' && route === '/posts') {
    const list = postsOf();
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const pageSize = Math.min(24, Math.max(1, Number(url.searchParams.get('pageSize')) || 12));
    return send(res, 200, {
      items: list.slice((page - 1) * pageSize, page * pageSize).map(postSummary),
      page,
      pageSize,
      totalCount: list.length,
    });
  }
  if (req.method === 'GET' && (m = route.match(/^\/posts\/([^/]+)$/))) {
    const list = postsOf();
    const at = list.findIndex(p => p.slug === decodeURIComponent(m[1]).toLowerCase());
    if (at < 0) return problem(res, 404, 'not_found');
    const p = list[at];
    const link = q => (q ? { slug: q.slug, title: q.title } : null);
    return send(res, 200, {
      ...postSummary(p),
      bodyMarkdown: p.bodyMarkdown,
      products: p.productIds
        .map(id => allProducts.find(x => x.id === id))
        .filter(Boolean)
        .map(summary),
      alternates: [],
      previous: link(list[at + 1]),
      next: link(list[at - 1]),
    });
  }

  if (req.method === 'GET' && route === '/products/facets') {
    // Like the API's: each facet counted with every other filter (its own left out). Brands with showBrands, fields
    // with filterableFields (the bee shop's only).
    const all = filtered(url.searchParams);
    if (all.error) return problem(res, 422, 'validation_failed', { errors: all.error });
    const byCategory = filtered(url.searchParams, 'category').list;
    const byAvailability = filtered(url.searchParams, 'available').list;
    const prices = filtered(url.searchParams, 'price').list.map(gross);
    return send(res, 200, {
      total: all.list.length,
      categories: catalog()
        .categories.map(c => ({ slug: c.slug, name: c.name, count: byCategory.filter(p => p.categoryId === c.id).length }))
        .filter(c => c.count > 0),
      brands: brandsShown()
        ? [
            ...new Set(
              catalog()
                .products.filter(p => p.brand)
                .map(p => p.brand),
            ),
          ]
            .sort()
            .map(name => ({
              slug: slugify(name),
              name,
              count: filtered(url.searchParams, 'brand').list.filter(p => p.brand === name).length,
            }))
            .filter(b => b.count > 0)
        : [],
      price: { min: prices.length ? Math.min(...prices) : null, max: prices.length ? Math.max(...prices) : null },
      availability: { inStock: byAvailability.filter(inStock).length, outOfStock: byAvailability.filter(p => !inStock(p)).length },
      fields: filterable()
        .map(name => {
          const counts = new Map();
          let label = name;
          for (const p of filtered(url.searchParams, `f.${name}`).list) {
            const field = p.customFields.find(f => f.name === name);
            if (!field) continue;
            label = field.label;
            counts.set(String(field.value), (counts.get(String(field.value)) ?? 0) + 1);
          }
          const values = [...counts]
            .map(([value, count]) => ({ value, count }))
            .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
          return { name, label, values: values.slice(0, 50) };
        })
        .filter(f => f.values.length),
    });
  }
  if (req.method === 'GET' && route === '/products') {
    const fail = state.config.failProducts;
    if (fail && (fail !== 'available' || url.searchParams.get('available') === 'true')) return problem(res, 500, 'internal_error');
    const { list, error, byName } = filtered(url.searchParams);
    if (error) return problem(res, 422, 'validation_failed', { errors: error });
    const q = (url.searchParams.get('q') ?? '').trim();
    const sort = url.searchParams.get('sort') || 'newest';
    if (!['newest', 'name', 'price_asc', 'price_desc'].includes(sort))
      return problem(res, 422, 'validation_failed', { errors: { sort: ['bad sort'] } });
    const by = {
      newest: (a, b) => b.created - a.created,
      name: (a, b) => a.name.localeCompare(b.name),
      price_asc: (a, b) => priceOf(a) - priceOf(b),
      price_desc: (a, b) => priceOf(b) - priceOf(a),
    }[sort];
    // With soldLast what's in stock first, then name matches, then the sort's order (stable sorts keep each part's order).
    list.sort(by);
    if (q) list.sort((a, b) => Number(byName(b)) - Number(byName(a)));
    if (url.searchParams.get('soldLast') === 'true') list.sort((a, b) => Number(inStock(b)) - Number(inStock(a)));
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const pageSize = Math.min(50, Math.max(1, Number(url.searchParams.get('pageSize')) || 20));
    return send(res, 200, {
      items: list.slice((page - 1) * pageSize, page * pageSize).map(summary),
      page,
      pageSize,
      totalCount: list.length,
    });
  }
  if (req.method === 'GET' && (m = route.match(/^\/products\/([^/]+)$/))) {
    const key = decodeURIComponent(m[1]);
    const p = catalog().products.find(x => x.slug === key || String(x.id) === key);
    if (p) return send(res, 200, full(p));
    // A variant's id answers with the variant, like a product without variants (under its group's slug, with its group's
    // photos when it has none); with view=group, with its group, the variant selected.
    const parent = catalog().products.find(x => x.variants?.some(v => String(v.id) === key));
    if (!parent) return problem(res, 404, 'not_found');
    if (url.searchParams.get('view')?.toLowerCase() === 'group') return send(res, 200, full(parent, Number(key)));
    const variant = parent.variants.find(v => String(v.id) === key);
    const photos = variantPhotos(variant);
    return send(res, 200, { ...full(variant), images: photos.length ? photos : full(parent).images });
  }

  if (req.method === 'POST' && route === '/quotes') {
    const b = await body(req);
    if (!b?.items?.length) return problem(res, 422, 'validation_failed', { errors: { items: ['required'] } });
    if (b.paymentMethod != null && !['lightning', 'onchain', 'card', 'cash_on_delivery'].includes(b.paymentMethod))
      return problem(res, 422, 'validation_failed', { errors: { paymentMethod: ['unknown'] } });
    return send(res, 200, quote(b.items, b.shippingMethodId ?? null, b.paymentMethod ?? null, b.promoCode ?? null));
  }

  // A demo store refuses whatever would make an order or a message, first (the real API: StorefrontApiException.DemoStore).
  if (
    isDemo() &&
    req.method === 'POST' &&
    (route === '/messages' || route === '/checkouts' || /^\/checkouts\/[^/]+\/payments$/.test(route))
  )
    return problem(res, 409, 'demo_store', { detail: 'This is a demo store: orders and messages are switched off.' });

  if (req.method === 'POST' && route === '/messages') {
    const b = await body(req);
    if (!b || typeof b !== 'object') return problem(res, 400, 'bad_request');
    // The honeypot: answered like any message, kept nowhere.
    if (typeof b.website === 'string' && b.website !== '') return send(res, 202, { received: true });
    if (state.config.rateLimitMessages) return problem(res, 429, 'rate_limited', {}, { 'Retry-After': '600' });
    if (!['contact', 'commission'].includes(b.type) || !forms()[b.type]) return problem(res, 409, 'form_unavailable');
    const errors = messageErrors(b);
    if (errors) return problem(res, 422, 'validation_failed', { errors });
    state.messages.push({ store: isGallery() ? 'gallery' : 'bees', body: b });
    return send(res, 202, { received: true });
  }

  // A reminder email's cart link (loom21 docs/loom21-abandoned-cart-plan.md §5): product ids and quantities, nothing else.
  if (req.method === 'GET' && (m = route.match(/^\/cart-restore\/([^/]+)$/))) {
    const items = state.config.cartLinks?.[decodeURIComponent(m[1])];
    if (!items) return problem(res, 404, 'not_found');
    return send(res, 200, { items });
  }

  if (req.method === 'POST' && route === '/checkouts') {
    if (!state.config.checkoutAvailable) return problem(res, 409, 'storefront_unavailable');
    const idem = req.headers['idempotency-key'];
    if (!idem) return problem(res, 422, 'validation_failed', { errors: { 'Idempotency-Key': ['required'] } });
    const b = await body(req);
    if (!b?.buyer?.email || !b.items?.length) return problem(res, 422, 'validation_failed', { errors: { 'buyer.email': ['required'] } });
    const known = state.idempotency.get(idem);
    if (known) return send(res, 201, known);
    const groups = b.items.filter(i => sellable(i.productId)?.variants).map(i => i.productId);
    if (groups.length) return problem(res, 422, 'variant_required', { productIds: groups });
    // The cart's own errors come before the stock (StorefrontCheckouts.Validate).
    const errors = {};
    b.items.forEach((item, i) => {
      if (!sellable(item.productId)) errors[`items[${i}].productId`] = ["This product isn't available."];
      else if (item.quantity > MAX_LINE) errors[`items[${i}].quantity`] = [`At most ${MAX_LINE} per line.`];
    });
    if (!Object.keys(errors).length && quote(b.items, b.shippingMethodId ?? null).total <= 0)
      errors.items = ['The order total must be more than zero.'];
    if (Object.keys(errors).length) return problem(res, 422, 'validation_failed', { errors });
    const short = [];
    for (const item of b.items) {
      const p = sellable(item.productId);
      if (p && !p.isService && stockOf(p) < item.quantity)
        short.push({ productId: p.id, requested: item.quantity, available: Math.max(0, stockOf(p)) });
    }
    if (short.length) return problem(res, 409, 'insufficient_stock', { lines: short });
    // The code is checked again, with the buyer's email: any problem refuses the checkout, nothing is created.
    const q = quote(b.items, b.shippingMethodId ?? null, null, b.promoCode ?? null, b.buyer.email);
    const promoWarning = q.warnings.find(w => w.code.startsWith('promo_'));
    if (promoWarning) return problem(res, 422, 'promo_invalid', { reason: promoWarning.code });
    const token = 'chk_' + randomUUID().replace(/-/g, '');
    const checkout = {
      token,
      id: randomUUID(),
      status: 'awaiting_payment',
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      total: q.total,
      email: b.buyer.email,
      phone: b.buyer.phone ?? null,
      items: b.items,
      shippingMethodId: b.shippingMethodId ?? null,
      promoCode: q.promo?.applied ? q.promo.code : null,
      // Kept only when the store offers reminders (the real API ignores the box otherwise, without an error).
      reminderConsent: remindersOffered() && b.reminderConsent === true,
      language: b.language ?? null,
      source: b.source ?? null,
      payment: null,
      payments: 0,
    };
    state.checkouts.set(token, checkout);
    const response = {
      checkoutToken: token,
      checkoutId: checkout.id,
      status: checkout.status,
      orderNumber: null,
      expiresAt: checkout.expiresAt,
      total: q.total,
      currency: 'EUR',
      paymentMethods: onlineMethods(),
    };
    state.idempotency.set(idem, response);
    return send(res, 201, response);
  }

  if ((m = route.match(/^\/checkouts\/([^/]+)(\/payments|\/cancel)?$/))) {
    const c = state.checkouts.get(decodeURIComponent(m[1]));
    if (!c) return problem(res, 404, 'not_found');
    if (req.method === 'POST' && m[2] === '/payments') {
      const method = (await body(req))?.method;
      // Cash on delivery confirms the order: number, stock taken, no invoice; a repeat answers the same.
      if (method === 'cash_on_delivery') {
        if (c.cod) return send(res, 201, c.cod.response);
        if (inFlight(c)) return problem(res, 409, 'payment_processing');
        if (c.status === 'expired') return problem(res, 409, 'checkout_expired');
        if (c.status !== 'awaiting_payment') return problem(res, 409, 'checkout_not_awaiting');
        // Its own use of the code doesn't count against it (promoOf counts the checkouts with the code).
        const code = c.promoCode;
        c.promoCode = null;
        const q = quote(c.items, c.shippingMethodId, null, code);
        const priced = quote(c.items, c.shippingMethodId, 'cash_on_delivery', code);
        c.promoCode = code;
        const reason = codReason(q.total, c.shippingMethodId, c.phone);
        if (reason) return problem(res, 422, 'cod_not_available', { reason });
        const response = {
          paymentId: 'cod_' + c.id,
          method,
          processor: 'cash_on_delivery',
          amountSats: null,
          bolt11: null,
          onchainAddress: null,
          bip21: null,
          expiresAt: null,
          hostedPaymentUrl: null,
          status: 'confirmed',
          orderNumber: '0000000042',
          codFee: priced.codFee,
          amountDueOnDelivery: priced.total,
          currency: 'EUR',
          instructions: codSettings().instructions,
        };
        c.status = 'confirmed';
        c.total = priced.total;
        c.payment = response;
        c.cod = { response, paymentStatus: 'awaiting_cash_on_delivery', amountDueOnDelivery: priced.total };
        return send(res, 201, response);
      }
      if (c.status === 'paid') return problem(res, 409, 'checkout_paid');
      if (c.status === 'confirmed') return problem(res, 409, 'checkout_not_awaiting');
      if (c.status !== 'awaiting_payment') return problem(res, 409, 'checkout_expired');
      if (!onlineMethods().includes(method)) return problem(res, 409, 'payment_method_unavailable');
      // As in the API, a refused card uses no attempt.
      if (method === 'card' && inFlight(c)) return problem(res, 409, 'payment_processing');
      if (++c.payments > 5) return problem(res, 409, 'too_many_payment_attempts');
      if (inFlight(c)) return problem(res, 409, 'payment_processing');
      if (state.config.failPayments > 0) {
        state.config.failPayments--;
        return problem(res, 502, 'payment_provider_error');
      }
      const amountSats = sats(c.total);
      const hostedPaymentUrl = `http://localhost:${PORT}/__pay/${c.token}`;
      c.payment = {
        paymentId: 'pay_' + c.payments,
        method,
        processor: method === 'card' ? 'stripe' : method === 'onchain' ? 'btcpay' : 'lightning_address',
        amountSats: method === 'card' ? null : amountSats,
        bolt11: method === 'lightning' ? 'lnbc' + amountSats + 'n1pmockinvoice' + c.payments : null,
        onchainAddress: method === 'onchain' ? 'bc1qmockaddress0000000000000000000000000' : null,
        bip21: method === 'onchain' ? `bitcoin:bc1qmockaddress0000000000000000000000000?amount=${(amountSats / 1e8).toFixed(8)}` : null,
        expiresAt: new Date(Date.now() + (state.config.paymentSeconds ?? 600) * 1000).toISOString(),
        hostedPaymentUrl,
      };
      return send(res, 201, c.payment);
    }
    if (req.method === 'POST' && m[2] === '/cancel') {
      if (c.status === 'paid') return problem(res, 409, 'checkout_paid');
      if (c.status === 'confirmed') return problem(res, 409, 'checkout_not_awaiting');
      if (inFlight(c)) return problem(res, 409, 'payment_processing');
      // One that ran out stays expired, as in the API.
      if (c.status === 'awaiting_payment') c.status = 'cancelled';
      return send(res, 200, statusOf(c));
    }
    if (req.method === 'GET' && !m[2]) {
      const s = statusOf(c);
      // A hash of what the poll shows (a prefix of it would miss a change of paymentStatus alone).
      const etag =
        '"' +
        createHash('sha256')
          .update(JSON.stringify([s.status, s.method, s.paymentStatus]))
          .digest('base64url')
          .slice(0, 16) +
        '"';
      if (req.headers['if-none-match'] === etag) return send(res, 304, undefined, 'application/json', { ETag: etag });
      return send(res, 200, s, 'application/json', { ETag: etag, 'Cache-Control': 'no-cache' });
    }
  }
  return problem(res, 404, 'not_found');
});

server.listen(PORT, () => console.log(`Mock Loom21 Storefront API on http://localhost:${PORT}${BASE} (key ${KEY})`));
