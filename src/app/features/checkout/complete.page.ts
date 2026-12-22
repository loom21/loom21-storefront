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
 * GET /checkouts/{token} how it stands: still awaiting the cash, paid (with the receipt), or not collected.
 *
 * A courier delivery (loom21 docs/loom21-couriers-plan.md §7) says where it goes: the office's name and address, or the
 * street address, as the buyer chose it at checkout (kept with the checkout in the tab).
 */
@Component({
  selector: 'app-complete-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe],
  template: `
    <div class="container section complete" data-testid="complete">
      @if (order(); as o) {
        @if (o.method === 'cash_on_delivery') {
          @switch (o.paymentStatus) {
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
      } @else {
        <h1>{{ 'complete.title' | t }}</h1>
      }
      @if (order()?.delivery; as d) {
        <section class="complete__delivery" data-testid="delivery-to">
          <h2 class="small muted">{{ (d.kind === 'office' ? 'complete.deliveryToOffice' : 'complete.deliveryTo') | t }}</h2>
          <p>
            <strong>{{ d.title }}</strong>
            @if (d.locker) {
              <span class="badge">{{ 'checkout.locker' | t }}</span>
            }
            @for (line of d.lines; track $index) {
              <br />{{ line }}
            }
          </p>
        </section>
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
    // Paid or placed: the cart's items are bought, so it is emptied once per order. (Opened without an order, or again
    // later for the same one, the cart stays.)
    if (this.checkoutStore.takeCartClear()) inject(CartStore).clear();
    const i18n = inject(I18n);
    inject(SeoService).set({ title: `${i18n.t('complete.title')} | ${this.config.store()?.name ?? ''}`, noindex: true });
    void this.checkoutStore.refreshCompleted().then(fresh => fresh && this.order.set(fresh));
  }
}
