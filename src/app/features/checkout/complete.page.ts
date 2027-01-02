import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CartStore } from '../../core/cart/cart.store';
import { CheckoutStore, CompletedOrder } from '../../core/checkout/checkout.store';
import { I18n, TPipe } from '../../core/i18n/i18n.service';
import { SeoService } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';

/**
 * /checkout/complete (rendered in the browser): the order number, where the receipt went, and back to the store.
 *
 * A cash-on-delivery order (loom21 docs/loom21-cash-on-delivery-plan.md §7) is placed, not paid: its number, what to
 * pay the courier and the merchant's instructions, no receipt until it is paid. Opened again later, the page asks
 * GET /checkouts/{token} how it stands: still awaiting the cash, paid (with the receipt), not collected, or cancelled.
 *
 * Opened with no finished order in this tab, it says so: a "Thank you!" would read as an order placed.
 */
@Component({
  selector: 'app-complete-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe],
  template: `
    <div class="container section complete" data-testid="complete">
      @if (order(); as o) {
        @if (o.method === 'cash_on_delivery') {
          @switch (o.cancelled ? 'cancelled' : o.paymentStatus) {
            @case ('cancelled') {
              <h1>{{ 'complete.cod.notCollectedTitle' | t }}</h1>
              <p data-testid="order-number">{{ 'complete.cod.cancelled' | t: { order: o.orderNumber } }}</p>
            }
            @case ('paid') {
              <h1>{{ 'complete.title' | t }}</h1>
              <p data-testid="order-number">{{ 'complete.cod.paid' | t: { order: o.orderNumber } }}</p>
              @if (o.receiptUrl) {
                <p>
                  <a [href]="o.receiptUrl" target="_blank" rel="noopener">{{ 'complete.receipt' | t }}</a>
                </p>
              }
            }
            @case ('not_collected') {
              <h1>{{ 'complete.cod.notCollectedTitle' | t }}</h1>
              <p data-testid="order-number">{{ 'complete.cod.notCollected' | t: { order: o.orderNumber } }}</p>
            }
            @default {
              <h1>{{ 'complete.title' | t }}</h1>
              <p data-testid="order-number">{{ 'complete.cod.placed' | t: { order: o.orderNumber } }}</p>
              @if (o.amountDueOnDelivery != null) {
                <p class="complete__due">
                  {{ 'complete.cod.due' | t }}: <strong data-testid="cod-due">{{ config.amount(o.amountDueOnDelivery) }}</strong>
                </p>
              }
              @if (instructions()) {
                <p class="notice" data-testid="cod-instructions">{{ instructions() }}</p>
              }
              <p class="muted">{{ 'complete.cod.emailed' | t }}</p>
            }
          }
        } @else {
          <h1>{{ 'complete.title' | t }}</h1>
          @if (o.orderNumber) {
            <p data-testid="order-number">{{ 'complete.paid' | t: { order: o.orderNumber } }}</p>
          }
          @if (o.buyerEmail) {
            <p class="muted">{{ 'complete.receiptTo' | t: { email: o.buyerEmail } }}</p>
          }
          @if (o.receiptUrl) {
            <p>
              <a [href]="o.receiptUrl" target="_blank" rel="noopener">{{ 'complete.receipt' | t }}</a>
            </p>
          }
        }
        <!-- The discount as the buyer saved it, with VAT (the totals showed it before VAT, beside the subtotal). -->
        @if (o.cancelled || o.paymentStatus === 'not_collected' ? null : o.promo; as p) {
          <p class="complete__promo" data-testid="complete-promo">
            @if (p.type === 'free_delivery') {
              {{ 'complete.promoFreeDelivery' | t: { code: p.code } }}
            } @else {
              {{ 'complete.promo' | t: { code: p.code, amount: config.amount(config.gross(p.amount)) } }}
              @if (config.vatNote()) {
                ({{ config.vatNote() }})
              }
            }
          </p>
        }
      } @else {
        <h1>{{ 'complete.noneTitle' | t }}</h1>
        <p class="muted" data-testid="complete-none">{{ 'complete.none' | t }}</p>
      }
      <a class="button button--primary" routerLink="/">{{ 'complete.continue' | t }}</a>
    </div>
  `,
})
export class CompletePage {
  readonly config = inject(StoreConfig);
  private readonly checkoutStore = inject(CheckoutStore);
  readonly order = signal<CompletedOrder | null>(this.checkoutStore.completed());
  /** The merchant's, as they were when the order was placed, else as the store says them now. */
  readonly instructions = computed(() => this.order()?.instructions ?? this.config.store()?.cashOnDelivery?.instructions ?? null);

  constructor() {
    // Paid or placed: its items are bought, so they leave the cart, once per order. (Opened without an order, or again
    // later for the same one, the cart stays.) What the buyer added after ordering stays too.
    const cart = inject(CartStore);
    const bought = this.order()?.items;
    if (this.checkoutStore.takeCartClear()) {
      if (bought) cart.takeOut(bought);
      else cart.clear();
    }
    const i18n = inject(I18n);
    inject(SeoService).set({
      title: `${i18n.t(this.order() ? 'complete.title' : 'complete.noneTitle')} | ${this.config.store()?.name ?? ''}`,
      noindex: true,
    });
    void this.checkoutStore.refreshCompleted().then(fresh => fresh && this.order.set(fresh));
  }
}
