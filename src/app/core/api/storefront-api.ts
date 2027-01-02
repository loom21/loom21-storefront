import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams, HttpUrlEncodingCodec } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, throwError } from 'rxjs';
import { TENANT } from '../tenant/tenant';
import { ApiError } from './api-error';
import type {
  CartRestore,
  Category,
  Checkout,
  CheckoutRequest,
  CheckoutStatus,
  MessageReceived,
  MessageRequest,
  Page,
  PageSummary,
  PageType,
  Paged,
  Payment,
  CheckoutMethod,
  Post,
  PostSummary,
  Product,
  ProductFacets,
  ProductSort,
  ProductSummary,
  Quote,
  QuoteRequest,
  Store,
} from './types';

export interface ProductQuery {
  category?: string | null;
  q?: string | null;
  sort?: ProductSort | null;
  /** Products with no stock left come after the others, each part in `sort`'s order. */
  soldLast?: boolean;
  /** Only products with stock (services always count). */
  available?: boolean;
  /** An exact product code: a print finds its original. */
  code?: string | null;
  /** A public custom field's value, "name:value": an original finds its prints (original_code:RH-013). */
  field?: string | null;
  /** The price as shown (with VAT), both bounds inclusive. */
  priceMin?: number | null;
  priceMax?: number | null;
  /** Brand slugs, joined with joinValues (only while the store shows brands). */
  brand?: string | null;
  /** Filterable fields: name → values, joined with joinValues; sent as f.<name>=. */
  fields?: Record<string, string> | null;
  page?: number;
  pageSize?: number;
}

/** Angular leaves "=" as it is, also in a parameter's name, where it would end the name: a merchant's field may have one. */
class ParamEncoder extends HttpUrlEncodingCodec {
  override encodeKey(key: string): string {
    return encodeURIComponent(key);
  }
}

function productParams(query: ProductQuery): HttpParams {
  let params = new HttpParams({ encoder: new ParamEncoder() });
  const set = (name: string, value: unknown) => {
    if (value !== null && value !== undefined && value !== '' && value !== false) params = params.set(name, String(value));
  };
  for (const [name, value] of Object.entries(query)) {
    if (name !== 'fields') set(name, value);
    else for (const [field, values] of Object.entries((value ?? {}) as Record<string, string>)) set(`f.${field}`, values);
  }
  return params;
}

/** A status poll's answer: the status, or null when it hasn't changed since `etag` (304). */
export interface StatusPoll {
  status: CheckoutStatus | null;
  etag: string | null;
}

/**
 * The public Storefront API (/storefront/v1), typed. Errors come out as ApiError. GET calls made while the server
 * renders a page are handed to the browser (HTTP transfer cache), so hydration doesn't repeat them.
 */
@Injectable({ providedIn: 'root' })
export class StorefrontApi {
  private readonly http = inject(HttpClient);
  private readonly base = inject(TENANT).apiBase;

  private get<T>(path: string, params?: HttpParams): Observable<T> {
    return this.http.get<T>(this.base + path, { params }).pipe(catchError(e => throwError(() => ApiError.from(e))));
  }

  private post<T>(path: string, body: unknown, headers?: HttpHeaders): Observable<T> {
    return this.http.post<T>(this.base + path, body, { headers }).pipe(catchError(e => throwError(() => ApiError.from(e))));
  }

  /** The store; with a theme preview token from the page's ?preview= (the admin's Preview button), the previewed look. */
  store(preview?: string | null): Observable<Store> {
    return this.get<Store>('/store', preview ? new HttpParams().set('preview', preview) : undefined);
  }

  categories(): Observable<Category[]> {
    return this.get<Category[]>('/categories');
  }

  products(query: ProductQuery = {}): Observable<Paged<ProductSummary>> {
    return this.get<Paged<ProductSummary>>('/products', productParams(query));
  }

  /** What the list can be narrowed by (categories with counts, brands, price, availability, filterable fields). */
  facets(query: Omit<ProductQuery, 'sort' | 'soldLast' | 'page' | 'pageSize'> = {}): Observable<ProductFacets> {
    return this.get<ProductFacets>('/products/facets', productParams(query));
  }

  /**
   * A variant's id gives its group, with it as selectedVariantId (view=group); with `group: false`, only the variant itself,
   * under its full name ("T-shirt — M / Black"): what a message about it names.
   */
  product(idOrSlug: string, { group = true }: { group?: boolean } = {}): Observable<Product> {
    const path = `/products/${encodeURIComponent(idOrSlug)}`;
    return group && /^\d+$/.test(idOrSlug) ? this.get<Product>(path, new HttpParams().set('view', 'group')) : this.get<Product>(path);
  }

  pages(): Observable<PageSummary[]> {
    return this.get<PageSummary[]>('/pages');
  }

  page(type: PageType | string): Observable<Page> {
    return this.get<Page>(`/pages/${encodeURIComponent(type)}`);
  }

  /** The journal's published posts in the store's language, newest first; pageSize at most 24. */
  journalPosts(page = 1, pageSize = 12): Observable<Paged<PostSummary>> {
    return this.get<Paged<PostSummary>>('/posts', new HttpParams().set('page', page).set('pageSize', pageSize));
  }

  /** One published journal post; a draft or a scheduled one is a 404 (not_found). */
  journalPost(slug: string): Observable<Post> {
    return this.get<Post>(`/posts/${encodeURIComponent(slug)}`);
  }

  /** A reminder email's cart link: product ids and quantities only. An unknown or expired token is a 404 (not_found). */
  cartRestore(token: string): Observable<CartRestore> {
    return this.get<CartRestore>(`/cart-restore/${encodeURIComponent(token)}`);
  }

  quote(request: QuoteRequest): Observable<Quote> {
    return this.post<Quote>('/quotes', request);
  }

  /** One Idempotency-Key per checkout attempt: a retry with the same key and body gets the same checkout back. */
  createCheckout(request: CheckoutRequest, idempotencyKey: string): Observable<Checkout> {
    return this.post<Checkout>('/checkouts', request, new HttpHeaders({ 'Idempotency-Key': idempotencyKey }));
  }

  /** Opens an online payment, or (cash_on_delivery) confirms the order: a repeat answers the same. */
  pay(token: string, method: CheckoutMethod): Observable<Payment> {
    return this.post<Payment>(`/checkouts/${encodeURIComponent(token)}/payments`, { method });
  }

  /** The checkout's status; with `etag`, a 304 (unchanged) comes back as `status: null`. */
  status(token: string, etag: string | null = null): Observable<StatusPoll> {
    const headers = etag ? new HttpHeaders({ 'If-None-Match': etag }) : undefined;
    return this.http.get<CheckoutStatus>(`${this.base}/checkouts/${encodeURIComponent(token)}`, { headers, observe: 'response' }).pipe(
      map(response => ({ status: response.body, etag: response.headers.get('ETag') ?? etag })),
      catchError((e: unknown) =>
        e instanceof HttpErrorResponse && e.status === 304 ? of({ status: null, etag }) : throwError(() => ApiError.from(e)),
      ),
    );
  }

  cancel(token: string): Observable<CheckoutStatus> {
    return this.post<CheckoutStatus>(`/checkouts/${encodeURIComponent(token)}/cancel`, {});
  }

  /** A contact or commission message (browser only, from a submit). The API answers 202, also to a filled honeypot. */
  sendMessage(body: MessageRequest): Observable<MessageReceived> {
    return this.post<MessageReceived>('/messages', body);
  }
}
