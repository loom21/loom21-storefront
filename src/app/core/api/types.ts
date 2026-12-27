/**
 * The Storefront API's models with their real nullability. The generated `schema.d.ts` (npm run api:types) marks every
 * field optional because the API's OpenAPI document doesn't say which are never null; `schema-check.ts` makes the build
 * fail when these and the generated ones stop having the same fields.
 */

/** The online ways of paying: the store's and a checkout's paymentMethods. Cash on delivery is never among them. */
export type PaymentMethodName = 'lightning' | 'onchain' | 'card';
/** What a quote or a payment may name: an online method, or cash on delivery (offered when the store's cashOnDelivery is set). */
export type CheckoutMethod = PaymentMethodName | 'cash_on_delivery';
/** Why an order can't be paid on delivery (Quote.cashOnDelivery.reason; phone_required only when confirming). */
export type CodReason =
  | 'disabled'
  | 'shipping_method_not_allowed'
  | 'below_minimum'
  | 'above_maximum'
  | 'bitcoin_only_store'
  | 'phone_required';
/** A cash-on-delivery order's payment, once it is confirmed. */
export type CodPaymentStatus = 'awaiting_cash_on_delivery' | 'paid' | 'not_collected';
export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock' | 'available';
/** confirmed: a cash-on-delivery order is placed (the courier collects); it never expires. */
export type CheckoutState = 'awaiting_payment' | 'confirmed' | 'paid' | 'expired' | 'cancelled';
export type ProductSort = 'newest' | 'name' | 'price_asc' | 'price_desc';
export type PageType =
  | 'about'
  | 'process'
  | 'commissions'
  | 'workshops'
  | 'contact'
  | 'terms'
  | 'privacy'
  | 'returns'
  | 'shipping'
  | 'imprint';
/** Content pages (about, process, commissions, workshops, contact) go in a gallery store's header; legal ones in the footer. */
export type PageGroup = 'content' | 'legal';

export interface ShippingMethod {
  id: number;
  name: string;
  /** Before VAT. */
  price: number;
  requiresAddress: boolean;
  /** Buyers may pay cash on delivery with this method (false whenever the store doesn't offer it). */
  allowsCashOnDelivery: boolean;
}

/** The store's cash on delivery (GET /store), null when it isn't offered. */
export interface StoreCashOnDelivery {
  /** Before VAT; 0 = no fee. */
  fee: number;
  /** The order total with VAT, before the fee, must be at least / at most this (null = no limit). */
  minOrderTotal: number | null;
  maxOrderTotal: number | null;
  requiresPhone: boolean;
  /** The merchant's, in the store's language. */
  instructions: string | null;
}

export interface Store {
  name: string;
  logoUrl: string | null;
  supportEmail: string | null;
  currency: string;
  paymentMethods: PaymentMethodName[];
  shippingMethods: ShippingMethod[];
  bitcoin: { hidePrices: boolean; bitcoinOnly: boolean };
  vat: { charged: boolean; rate: number };
  stockDisplay: 'bucket' | 'exact' | 'hidden';
  checkoutAvailable: boolean;
  showPoweredBy: boolean;
  language: string;
  seoTitle: string | null;
  seoDescription: string | null;
  accentColor: string | null;
  socialLinks: string[];
  footerText: string | null;
  /** A theme id (src/themes/registry.ts: default, gallery, rosha); anything else, or null, is the default theme. */
  theme: string | null;
  /**
   * The theme's settings, its defaults merged (loom21 docs/THEMES_PLAN.md 2.5: accent, fontPairing, tileRatio, cardStyle,
   * paperTexture, colorScheme; only the ones the theme offers). resolveTheme checks each value again.
   */
  themeSettings: Record<string, unknown> | null;
  heroImage: ProductImage | null;
  /** Up to 3 lines, one per line break. */
  tagline: string | null;
  /** The message forms the store takes (POST /messages); both off unless the merchant turns them on. */
  forms: StoreForms;
  /** The store has at least one published journal post: the header links /journal. */
  journal: boolean;
  /** Where the hero's caption leads; null when the merchant set no link. */
  heroLink: HeroLink | null;
  /** Up to 3 tiles under the collections, active and inside their dates, in the merchant's order; [] when none. */
  spotlights: Spotlight[];
  /**
   * GET /store?preview=<token>: true while the token is good (theme and themeSettings are then the previewed ones);
   * false for an expired, altered or other store's token (the saved look) and without one.
   */
  preview: boolean;
  /**
   * A demo store, a theme's showcase (loom21 D1): the demo banner and noindex on every page, and checkout opens the demo
   * dialog. POST /checkouts, /checkouts/{token}/payments and /messages answer 409 demo_store; quotes work.
   */
  isDemo: boolean;
  /** Cash on delivery, when the store offers it (never in paymentMethods; a store may offer it alone). */
  cashOnDelivery: StoreCashOnDelivery | null;
  /** The checkout shows the reminder tick box: reminders are on and the plan has them (loom21 docs/loom21-abandoned-cart-plan.md §5). */
  remindersOffered: boolean;
}

/** GET /store's heroLink. `href` is a store path starting with "/" or an https:// address; `text` may be null. */
export interface HeroLink {
  href: string;
  text: string | null;
}

/** A spotlight tile. `href` as HeroLink's; the image has its large size's width and height (null for an outside address). */
export interface Spotlight {
  eyebrow: string | null;
  title: string;
  href: string;
  image: ProductImage;
}

export interface Category {
  id: string;
  slug: string;
  name: string;
  pictureUrl: string | null;
  updatedAt: string;
}

export interface ProductImage {
  thumb: string;
  normal: string;
  large: string;
  /** The large size's pixels (the smaller sizes have the same proportions). Set on product photos; null on a hero or a cover. */
  width: number | null;
  height: number | null;
}

export interface Availability {
  status: StockStatus;
  /** Only in exact mode. */
  quantity: number | null;
  /** What one line may order. */
  maxQuantity: number;
}

export interface ProductSummary {
  id: number;
  slug: string | null;
  name: string;
  categoryId: string | null;
  brand: string | null;
  measure: string | null;
  isService: boolean;
  /** One unit before VAT. */
  price: number;
  priceSats: number | null;
  currency: string;
  image: ProductImage | null;
  availability: Availability;
  updatedAt: string;
  /** The brand's slug while the store shows brands (ShowBrands), else null. */
  brandSlug: string | null;
  /** A price above 0 and one unit can be bought now (stock, or a service): one unit from a list is a whole order line. */
  canQuickAdd: boolean;
  /** A group of variants (sizes, colours): its buyer picks one on the product page. Its price is its cheapest variant's. */
  hasVariants: boolean;
  /** Another variant costs more than `price`: show "from". */
  priceFrom: boolean;
  /**
   * The public custom field `kind` (original, edition or made-to-order), as the merchant wrote it; null without one, and
   * missing from an API older than the field.
   */
  kind?: string | null;
}

/**
 * GET /products/facets: what the list can be narrowed by, with the same filters as GET /products. Each count has every
 * other filter applied (a facet's own selection doesn't zero its siblings).
 */
export interface ProductFacets {
  total: number;
  categories: FacetCategory[];
  /** [] unless the store shows brands. */
  brands: FacetBrand[];
  price: FacetPrice;
  availability: FacetAvailability;
  /** The store's public, filterable custom fields. */
  fields: FacetField[];
}

export interface FacetCategory {
  slug: string;
  name: string;
  count: number;
}

export interface FacetBrand {
  slug: string;
  name: string;
  count: number;
}

/** As shown (with VAT); null when nothing matches. */
export interface FacetPrice {
  min: number | null;
  max: number | null;
}

export interface FacetAvailability {
  inStock: number;
  outOfStock: number;
}

export interface FacetField {
  name: string;
  label: string;
  values: FacetValue[];
}

export interface FacetValue {
  value: string;
  count: number;
}

export interface PriceTier {
  minQuantity: number;
  unitPrice: number;
}

/** What a product's variants differ in ("Size"), its values in the merchant's order. */
export interface ProductOption {
  name: string;
  values: string[];
}

/** One variant (M / Red), a product of its own: its `id` is the productId the cart takes, never the group's. */
export interface ProductVariant {
  id: number;
  /** In the order of the product's options. */
  optionValues: string[];
  code: string | null;
  price: number;
  priceSats: number | null;
  priceTiers: PriceTier[];
  availability: Availability;
  /** [] = it has none of its own: show the product's. */
  images: ProductImage[];
}

export interface CustomField {
  name: string;
  label: string;
  value: unknown;
}

export interface Product {
  id: number;
  slug: string | null;
  name: string;
  categoryId: string | null;
  category: string | null;
  brand: string | null;
  model: string | null;
  measure: string | null;
  isService: boolean;
  price: number;
  priceSats: number | null;
  currency: string;
  priceTiers: PriceTier[];
  images: ProductImage[];
  customFields: CustomField[];
  availability: Availability;
  code: string | null;
  /** Plain text or simple Markdown, as the merchant wrote it. */
  publicDescription: string | null;
  categorySlug: string | null;
  updatedAt: string;
  /** The brand's slug while the store shows brands (ShowBrands), else null. */
  brandSlug: string | null;
  /** [] on a product without variants, as `variants`. */
  options: ProductOption[];
  variants: ProductVariant[];
  /** The variant asked for by its id with view=group (the answer is its group); null for one no longer sold. */
  selectedVariantId: number | null;
}

export interface Paged<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
}

export interface SitemapEntry {
  slug: string;
  updatedAt: string;
}

export interface SitemapPost {
  slug: string;
  language: string;
  updatedAt: string;
}

export interface Sitemap {
  categories: SitemapEntry[];
  products: SitemapEntry[];
  /** Published journal posts, in every language the store writes in. */
  posts: SitemapPost[];
}

/** A journal post in GET /posts, newest first. */
export interface PostSummary {
  slug: string;
  language: string;
  title: string;
  /** The merchant's, else the body's first paragraph as plain text (at most 300 characters): never null. */
  excerpt: string;
  /** Null without a cover. */
  cover: ProductImage | null;
  publishedAt: string;
  updatedAt: string;
}

/** The older (previous) or newer (next) post in the same language. */
export interface PostLink {
  slug: string;
  title: string;
}

/** The same post in another language (B4). Not linked yet: this site has one language. */
export interface PostAlternate {
  language: string;
  slug: string;
}

/** GET /posts/{slug}: a 404 for a draft or a post scheduled for later. */
export interface Post extends PostSummary {
  /** Raw Markdown, its images already public URLs: render it sanitised. */
  bodyMarkdown: string;
  /** "Works in this post": only the ones still published. */
  products: ProductSummary[];
  alternates: PostAlternate[];
  /** The older post; null for the oldest. */
  previous: PostLink | null;
  /** The newer post; null for the newest. */
  next: PostLink | null;
}

export interface PageSummary {
  type: PageType;
  group: PageGroup;
  title: string;
  updatedAt: string;
}

export interface Page extends PageSummary {
  /** Raw Markdown: render it sanitised. */
  bodyMarkdown: string;
}

export interface CartItem {
  productId: number;
  quantity: number;
}

export interface QuoteRequest {
  items: CartItem[];
  shippingMethodId?: number | null;
  /** cash_on_delivery adds its fee to the total when the order may use it. */
  paymentMethod?: CheckoutMethod | null;
  /** The buyer's promo code: the answer's `promo` says whether it applies, each line's `discountAmount` its share. */
  promoCode?: string | null;
}

export interface QuoteLine {
  productId: number;
  name: string;
  quantity: number;
  unitPrice: number;
  /** Before the promo code's discount. */
  lineTotal: number;
  priceSource: string;
  availability: StockStatus;
  maxQuantity: number;
  /** The line's share of the promo code's discount, before VAT; 0 without one. */
  discountAmount: number;
}

/** Why a promo code doesn't apply: a quote's warning, or a 422 promo_invalid's reason. */
export type PromoWarning =
  | 'promo_invalid'
  | 'promo_expired'
  | 'promo_min_subtotal'
  | 'promo_used_up'
  | 'promo_zero_total'
  | 'promo_rate_limited';

/** A quote's promo code (loom21 docs/loom21-storefront-promo-codes-plan.md §4, §6). */
export interface Promo {
  /** As matched (the merchant's spelling); an unknown code as sent, trimmed and upper-cased. Compare in any case. */
  code: string;
  /** Null for an unknown code. */
  type: 'percentage' | 'fixed' | 'free_delivery' | null;
  /** The discount before VAT; 0 for free delivery (the shipping is 0 instead). */
  amount: number;
  /** The discount with VAT, in indicative sats. */
  amountSats: number | null;
  /** False with one promo_* warning that says why. */
  applied: boolean;
  /** With promo_min_subtotal: the products' least subtotal before VAT. */
  minSubtotal: number | null;
}

export interface QuoteWarning {
  code: 'product_unavailable' | 'quantity_over_max' | 'out_of_stock' | 'variant_required' | 'shipping_method_unknown' | string;
  productId: number | null;
  message: string;
}

export interface Quote {
  currency: string;
  lines: QuoteLine[];
  subtotal: number;
  shipping: number;
  vat: { rate: number; amount: number };
  total: number;
  totalSats: number | null;
  btcRate: { value: number; source: string; asOf: string } | null;
  warnings: QuoteWarning[];
  /** The fee before VAT, only when the quote asked for cash_on_delivery and the order may use it (total includes it). */
  codFee: number | null;
  /** Whether this order may be paid on delivery; null when the store doesn't offer it. */
  cashOnDelivery: { available: boolean; reason: CodReason | null } | null;
  /** The promo code the quote was asked for, null without one: subtotal − promo.amount + shipping + vat.amount = total. */
  promo: Promo | null;
}

export interface BuyerAddress {
  line1: string;
  line2?: string | null;
  city: string;
  region?: string | null;
  postcode?: string | null;
  /** ISO 3166-1 alpha-2. */
  country: string;
}

export interface Buyer {
  email: string;
  name?: string | null;
  phone?: string | null;
  shippingAddress?: BuyerAddress | null;
}

export interface CheckoutRequest {
  items: CartItem[];
  shippingMethodId?: number | null;
  buyer: Buyer;
  note?: string | null;
  /** Checked again with the buyer's email: any problem is 422 promo_invalid with its reason. */
  promoCode?: string | null;
  /** The buyer ticked the reminder box; the API ignores it unless the store offers reminders. */
  reminderConsent?: boolean | null;
  /** The language the buyer used, for the reminder email. */
  language?: string | null;
  /** Who made the checkout: "store" here, "buy-button" from the Buy button. */
  source?: string | null;
}

export interface Checkout {
  /** Given in this answer only: it reads and pays the checkout. */
  checkoutToken: string;
  checkoutId: string;
  status: CheckoutState;
  orderNumber: string | null;
  expiresAt: string;
  total: number;
  currency: string;
  paymentMethods: PaymentMethodName[];
}

export interface Payment {
  paymentId: string | null;
  method: CheckoutMethod;
  processor: string;
  amountSats: number | null;
  bolt11: string | null;
  onchainAddress: string | null;
  bip21: string | null;
  expiresAt: string | null;
  hostedPaymentUrl: string | null;
  /** Cash on delivery: confirmed (the order is placed), with the fields below; null for an online payment. */
  status: 'confirmed' | null;
  orderNumber: string | null;
  /** Before VAT; null without a fee. */
  codFee: number | null;
  /** What the buyer pays the courier. */
  amountDueOnDelivery: number | null;
  currency: string | null;
  instructions: string | null;
}

export interface CheckoutStatus {
  status: CheckoutState;
  orderNumber: string | null;
  expiresAt: string;
  paidAt: string | null;
  method: CheckoutMethod | null;
  total: number;
  currency: string;
  /** Masked: m***@example.com */
  buyerEmail: string | null;
  receiptUrl: string | null;
  hostedPaymentUrl: string | null;
  /** A cash-on-delivery order's payment; null for other orders. */
  paymentStatus: CodPaymentStatus | null;
  /** What the buyer pays the courier, while it awaits the cash. */
  amountDueOnDelivery: number | null;
}

export type MessageType = 'contact' | 'commission';

export interface StoreForms {
  contact: boolean;
  commission: boolean;
  /**
   * What the commission form asks besides the name, email and message, in order ([] while it is off). Written by the
   * merchant in the store's language (labels, help and options shown as they are); with none written, a default set.
   */
  commissionQuestions: CommissionQuestion[] | null;
}

/** text: one line (200); textarea: several (2000); number; date: YYYY-MM-DD, not in the past; select: one of options. */
export type CommissionQuestionType = 'text' | 'textarea' | 'number' | 'date' | 'select';

export interface CommissionQuestion {
  /** What details answers it with. */
  key: string;
  label: string;
  /** Another value from a newer API is shown as text. */
  type: CommissionQuestionType | string;
  required: boolean;
  help: string | null;
  /** select only (the answer is sent as the option's text); else []. */
  options: string[] | null;
}

/** A commission's answers by question key: only the filled ones are sent. A contact message has none. */
export type MessageDetails = Record<string, string>;

export interface MessageRequest {
  type: MessageType;
  name: string;
  email: string;
  phone?: string | null;
  message: string;
  details?: MessageDetails | null;
  /** "Ask about this piece": a published product of this store. */
  productId: number | null;
  language: string;
  /** Must be true. */
  consent: boolean;
  /** The honeypot: empty from people. When filled, the API answers 202 and keeps nothing. */
  website: string;
}

export interface MessageReceived {
  received: boolean;
}

/** GET /cart-restore/{token}: what goes back in the cart (variant ids where the product has variants). Never buyer details. */
export interface CartRestoreItem {
  productId: number;
  quantity: number;
}

export interface CartRestore {
  items: CartRestoreItem[];
}
