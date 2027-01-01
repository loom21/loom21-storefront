import { ChangeDetectionStrategy, Component, afterNextRender, computed, inject, input, output, signal } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiError } from '../core/api/api-error';
import { StorefrontApi } from '../core/api/storefront-api';
import type { CommissionQuestion, MessageType } from '../core/api/types';
import { I18n, TPipe, TextKey, TextParams } from '../core/i18n/i18n.service';
import { MessageField, buildMessage, fieldErrors, isValidDeadline, maskDate, parseDeadline, parseNumber } from '../core/messages';
import { StoreConfig } from '../core/store/store-config';
import { injectFocusInvalid } from './focus-invalid';

/** The piece a message is about ("Ask about this piece", "Commission something similar"). */
export interface MessageProduct {
  id: number;
  name: string;
  thumb: string | null;
}

type State = { kind: 'idle' } | { kind: 'sending' } | { kind: 'sent'; email: string } | { kind: 'error'; text: string };

/** Required, and between min and max characters once trimmed (what the API counts). */
const text =
  (min: number, max: number): ValidatorFn =>
  (control: AbstractControl): ValidationErrors | null => {
    const length = String(control.value ?? '').trim().length;
    if (!length) return { required: true };
    if (length < min) return { minlength: { requiredLength: min } };
    if (length > max) return { maxlength: { requiredLength: max } };
    return null;
  };

/** Empty, or at most max characters on one line (a text question). */
const oneLine =
  (max: number): ValidatorFn =>
  control => {
    const value = String(control.value ?? '');
    if (/[\r\n]/.test(value.trim())) return { oneLine: true };
    return value.trim().length > max ? { maxlength: { requiredLength: max } } : null;
  };

/** Empty, or a number (notNumber otherwise). */
const numeric: ValidatorFn = control => {
  const text = String(control.value ?? '').trim();
  return !text || parseNumber(text) ? null : { notNumber: true };
};

/** The checks of a question's type; required when the merchant ticked it. */
function validatorsFor(q: CommissionQuestion): ValidatorFn[] {
  const own =
    q.type === 'textarea'
      ? [Validators.maxLength(2000)]
      : q.type === 'number'
        ? [numeric]
        : q.type === 'date'
          ? [deadline]
          : q.type === 'select'
            ? []
            : [oneLine(200)];
  return q.required ? [Validators.required, notBlank, ...own] : own;
}

/** Spaces only count as empty, as the API counts them. */
const notBlank: ValidatorFn = control => (String(control.value ?? '').trim() ? null : { required: true });

/** Empty, or dd.mm.yyyy (badDate otherwise) of today or later (pastDate). */
const deadline: ValidatorFn = control => {
  const text = String(control.value ?? '').trim();
  if (!text) return null;
  const iso = parseDeadline(text);
  if (!iso || !isValidDeadline(iso, '0000-01-01')) return { badDate: true };
  return isValidDeadline(iso) ? null : { pastDate: true };
};

/**
 * The contact form, or the commission form with the merchant's questions (GET /store's forms.commissionQuestions:
 * labels, help and options as written, in the store's language; each type its own input). Posts to
 * POST /messages from the browser with the publishable key, like checkout; nothing from anywhere else. A hidden
 * "website" field catches bots: the API answers it like any message and keeps nothing. Rendered on the server, the
 * Send button stays off until the page is live, so a form can't be submitted without JavaScript (it would put the
 * message in the URL); the store's email address under it works without.
 */
@Component({
  selector: 'app-message-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, TPipe],
  template: `
    @let st = state();
    <div class="mform" [class.mform--commission]="kind() === 'commission'" data-testid="message-form" [attr.data-kind]="kind()">
      @if (product(); as p) {
        <div class="mform__about" data-testid="form-about">
          @if (p.thumb) {
            <img [src]="p.thumb" alt="" width="48" height="60" loading="lazy" />
          }
          <span>{{ 'form.about' | t: { name: p.name } }}</span>
          @if (st.kind !== 'sent') {
            <button
              type="button"
              class="mform__remove"
              (click)="takeOffProduct()"
              [attr.aria-label]="'form.removeProduct' | t: { name: p.name }"
              data-testid="form-remove-product"
            >
              ×
            </button>
          }
        </div>
      }

      @if (st.kind === 'sent') {
        <p class="notice mform__sent" role="status" data-testid="form-sent">
          {{ 'form.sent' | t: { name: storeName(), email: st.email } }}
        </p>
      } @else {
        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <label class="field">
            <span>{{ 'form.name' | t }} *</span>
            <input
              type="text"
              formControlName="name"
              autocomplete="name"
              maxlength="100"
              required
              [attr.aria-invalid]="!!error('name')"
              [attr.aria-describedby]="error('name') ? 'mform-name-error' : null"
              data-testid="form-name"
            />
            @if (error('name'); as e) {
              <small class="field__error" id="mform-name-error">{{ e }}</small>
            }
          </label>
          <label class="field">
            <span>{{ 'form.email' | t }} *</span>
            <input
              type="email"
              formControlName="email"
              autocomplete="email"
              maxlength="254"
              required
              [attr.aria-invalid]="!!error('email')"
              [attr.aria-describedby]="error('email') ? 'mform-email-error' : null"
              data-testid="form-email"
            />
            @if (error('email'); as e) {
              <small class="field__error" id="mform-email-error">{{ e }}</small>
            }
          </label>

          @if (kind() === 'commission' && questions().length) {
            <fieldset class="mform__details" data-testid="form-details" [formGroup]="answers">
              <legend>
                {{ (gallery() ? 'form.details' : 'form.detailsShop') | t }}
                @if (allOptional()) {
                  <span class="muted">({{ 'form.optional' | t }})</span>
                }
              </legend>
              @for (q of questions(); track q.key) {
                @let id = 'mq-' + q.key;
                @let err = answerError(q);
                <label class="field" [attr.data-type]="q.type">
                  <span>{{ q.label }}{{ q.required ? ' *' : '' }}</span>
                  @switch (q.type) {
                    @case ('textarea') {
                      <textarea
                        [id]="id"
                        [formControlName]="q.key"
                        rows="4"
                        maxlength="2000"
                        [required]="q.required"
                        [attr.aria-invalid]="!!err"
                        [attr.aria-describedby]="describedBy(q, err)"
                        [attr.data-testid]="'form-q-' + q.key"
                      ></textarea>
                    }
                    @case ('select') {
                      <select
                        [id]="id"
                        [formControlName]="q.key"
                        [required]="q.required"
                        [attr.aria-invalid]="!!err"
                        [attr.aria-describedby]="describedBy(q, err)"
                        [attr.data-testid]="'form-q-' + q.key"
                      >
                        <option value="">{{ 'form.choose' | t }}</option>
                        @for (option of q.options ?? []; track option) {
                          <option [value]="option">{{ option }}</option>
                        }
                      </select>
                    }
                    @case ('date') {
                      <input
                        [id]="id"
                        type="text"
                        inputmode="numeric"
                        autocomplete="off"
                        maxlength="10"
                        [formControlName]="q.key"
                        [placeholder]="'form.datePlaceholder' | t"
                        (input)="maskDateInput(q.key, $event)"
                        [required]="q.required"
                        [attr.aria-invalid]="!!err"
                        [attr.aria-describedby]="describedBy(q, err)"
                        [attr.data-testid]="'form-q-' + q.key"
                      />
                    }
                    @case ('number') {
                      <input
                        [id]="id"
                        type="text"
                        inputmode="decimal"
                        autocomplete="off"
                        maxlength="20"
                        [formControlName]="q.key"
                        [required]="q.required"
                        [attr.aria-invalid]="!!err"
                        [attr.aria-describedby]="describedBy(q, err)"
                        [attr.data-testid]="'form-q-' + q.key"
                      />
                    }
                    @default {
                      <input
                        [id]="id"
                        type="text"
                        maxlength="200"
                        [formControlName]="q.key"
                        [required]="q.required"
                        [attr.aria-invalid]="!!err"
                        [attr.aria-describedby]="describedBy(q, err)"
                        [attr.data-testid]="'form-q-' + q.key"
                      />
                    }
                  }
                  @if (q.help) {
                    <small class="field__help" [id]="id + '-help'">{{ q.help }}</small>
                  }
                  @if (err) {
                    <small class="field__error" [id]="id + '-error'">{{ err }}</small>
                  }
                </label>
              }
            </fieldset>
          }

          <label class="field">
            <span>{{ messageLabel() | t }} *</span>
            <textarea
              formControlName="message"
              rows="6"
              maxlength="4000"
              required
              [attr.aria-invalid]="!!error('message')"
              [attr.aria-describedby]="error('message') ? 'mform-message-error' : null"
              data-testid="form-message"
            ></textarea>
            @if (error('message'); as e) {
              <small class="field__error" id="mform-message-error">{{ e }}</small>
            }
          </label>

          @if (kind() === 'commission') {
            <p class="small muted mform__note" data-testid="form-commission-note">{{ 'form.commissionNote' | t: { name: storeName() } }}</p>
          }

          <div class="hp" aria-hidden="true">
            <label
              >{{ 'form.website' | t }} <input type="text" name="website" formControlName="website" tabindex="-1" autocomplete="off"
            /></label>
          </div>

          <label class="choice mform__consent">
            <input
              type="checkbox"
              formControlName="consent"
              [attr.aria-invalid]="!!error('consent')"
              [attr.aria-describedby]="error('consent') ? 'mform-consent-error' : null"
              data-testid="form-consent"
            />
            <span>
              <span>{{ 'form.consentBefore' | t }}</span>
              @if (privacyPage()) {
                <span>
                  (<a routerLink="/pages/privacy" target="_blank">{{ 'form.consentLink' | t }}</a
                  >)</span
                >
              }
              <span>{{ 'form.consentAfter' | t }}</span>
            </span>
          </label>
          @if (error('consent'); as e) {
            <small class="field__error mform__consent-error" id="mform-consent-error">{{ e }}</small>
          }

          @if (st.kind === 'error') {
            <p class="notice notice--error" role="alert" data-testid="form-error">{{ st.text }}</p>
          }

          <button
            type="submit"
            class="button button--primary mform__send"
            [disabled]="!ready() || st.kind === 'sending'"
            data-testid="form-send"
          >
            {{ (st.kind === 'sending' ? 'form.sending' : 'form.send') | t }}
          </button>
        </form>
      }

      @if (supportEmail(); as email) {
        <p class="small muted mform__alt" data-testid="form-alt">
          {{ 'form.orWrite' | t }} <a [href]="'mailto:' + email">{{ email }}</a>
        </p>
      }
    </div>
  `,
})
export class MessageFormComponent {
  private readonly api = inject(StorefrontApi);
  private readonly i18n = inject(I18n);
  private readonly config = inject(StoreConfig);
  private readonly focusInvalid = injectFocusInvalid();

  readonly kind = input.required<MessageType>();
  readonly product = input<MessageProduct | null>(null);
  /** The shopper took the piece off the message (the page drops ?product=). */
  readonly removeProduct = output<void>();

  /** What the commission form asks besides the name, email and message (GET /store's forms), in order. */
  readonly questions = computed<CommissionQuestion[]>(() => this.config.store()?.forms?.commissionQuestions ?? []);
  /** "(optional)" after the section's title only when no question is required. */
  readonly allOptional = computed(() => this.questions().every(q => !q.required));

  /** A "piece" and "me" are an artist's words (the gallery family); a shop's form speaks of what it makes, as "us". */
  readonly gallery = this.config.gallery;
  readonly messageLabel = computed<TextKey>(() =>
    this.kind() !== 'commission' ? 'form.message' : this.gallery() ? 'form.commissionMessage' : 'form.commissionMessageShop',
  );

  readonly storeName = computed(() => this.config.store()?.name ?? '');
  readonly supportEmail = computed(() => this.config.store()?.supportEmail ?? null);
  readonly privacyPage = computed(() => this.config.pages().some(p => p.type === 'privacy'));

  readonly state = signal<State>({ kind: 'idle' });
  /** On once the page is live in the browser (never on the server). */
  readonly ready = signal(false);
  private readonly submitted = signal(false);
  /** What the API's 422 named of this form (fieldErrors): fields, and the piece as productId. */
  private readonly serverErrors = signal<string[]>([]);

  readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', text(1, 100)],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    message: ['', text(10, 4000)],
    website: [''],
    consent: [false, Validators.requiredTrue],
  });

  /** One control per question, by its key, with the checks of its type (the API checks them again). */
  readonly answers = new FormGroup<Record<string, FormControl<string>>>({});

  constructor() {
    for (const q of this.questions())
      this.answers.addControl(q.key, new FormControl('', { nonNullable: true, validators: validatorsFor(q) }));
    this.watch(this.form, '');
    this.watch(this.answers, 'details.');
    afterNextRender(() => this.ready.set(true));
  }

  /**
   * What the API said of a field holds until that field is changed, and "check the highlighted fields" goes with the last
   * of them. A control tells of its change before its group does, so the group's word comes with the lists up to date.
   */
  private watch(group: FormGroup, prefix: string): void {
    for (const [name, control] of Object.entries(group.controls))
      control.valueChanges.subscribe(() => this.serverErrors.update(list => list.filter(f => f !== prefix + name)));
    group.statusChanges.subscribe(() => {
      const state = this.state();
      if (state.kind !== 'error' || state.text !== this.i18n.t('error.validation_failed')) return;
      if (this.form.invalid || (this.kind() === 'commission' && this.answers.invalid) || this.serverErrors().length) return;
      this.state.set({ kind: 'idle' });
    });
  }

  /** × on the piece: what the API said of it goes too. */
  takeOffProduct(): void {
    this.removeProduct.emit();
    if (!this.serverErrors().includes('productId')) return;
    this.serverErrors.update(list => list.filter(f => f !== 'productId'));
    if (this.state().kind !== 'error') return;
    this.state.set(this.serverErrors().length ? { kind: 'error', text: this.i18n.t('error.validation_failed') } : { kind: 'idle' });
  }

  /** The help line and the error, for the field's aria-describedby; null when it has neither. */
  describedBy(q: CommissionQuestion, error: string | null): string | null {
    const ids = [q.help ? `mq-${q.key}-help` : null, error ? `mq-${q.key}-error` : null].filter(Boolean);
    return ids.length ? ids.join(' ') : null;
  }

  /** The text under a question, once it was left or the form was sent; null when it's fine. */
  answerError(q: CommissionQuestion): string | null {
    const control = this.answers.controls[q.key];
    if (!control) return null;
    if (control.invalid && (control.touched || this.submitted())) return this.describeErrors(control.errors ?? {});
    return this.serverErrors().includes(`details.${q.key}`) ? this.i18n.t('form.invalid') : null;
  }

  private describeErrors(e: ValidationErrors): string {
    const say = (key: TextKey, params?: TextParams) => this.i18n.t(key, params);
    if (e['required']) return say('form.required');
    if (e['email']) return say('form.invalidEmail');
    if (e['minlength']) return say('form.tooShort', { n: e['minlength'].requiredLength });
    if (e['maxlength']) return say('form.tooLong', { n: e['maxlength'].requiredLength });
    if (e['badDate']) return say('form.badDate');
    if (e['pastDate']) return say('form.pastDate');
    if (e['notNumber']) return say('form.notNumber');
    if (e['oneLine']) return say('form.oneLine');
    return say('form.invalid');
  }

  /** The text under a field, once it was left or the form was sent; null when it's fine. */
  error(name: MessageField): string | null {
    const control = this.form.controls[name];
    if (control.invalid && (control.touched || this.submitted())) {
      if (name === 'consent') return this.i18n.t('form.consentRequired');
      return this.describeErrors(control.errors ?? {});
    }
    if (this.serverErrors().includes(name)) return this.i18n.t(name === 'email' ? 'form.invalidEmail' : 'form.invalid');
    return null;
  }

  /** A date field's dots as the shopper types (not while deleting, so a dot can be taken back). */
  maskDateInput(key: string, event: Event): void {
    if (!(event as InputEvent).inputType?.startsWith('insert')) return;
    const input = event.target as HTMLInputElement;
    const masked = maskDate(input.value);
    if (masked !== input.value) this.answers.controls[key]?.setValue(masked);
  }

  async submit(): Promise<void> {
    if (!this.ready() || this.state().kind === 'sending') return;
    this.submitted.set(true);
    this.serverErrors.set([]);
    this.form.markAllAsTouched();
    const commission = this.kind() === 'commission';
    if (commission) this.answers.markAllAsTouched();
    if (this.form.invalid || (commission && this.answers.invalid)) {
      this.state.set({ kind: 'error', text: this.i18n.t('error.validation_failed') });
      this.focusInvalid();
      return;
    }
    const body = buildMessage(
      this.kind(),
      this.form.getRawValue(),
      this.product()?.id ?? null,
      this.i18n.language,
      this.questions(),
      this.answers.getRawValue(),
    );
    this.state.set({ kind: 'sending' });
    try {
      await firstValueFrom(this.api.sendMessage(body));
      this.state.set({ kind: 'sent', email: body.email });
    } catch (e) {
      const error = ApiError.from(e);
      if (error.status === 422) {
        const keys = commission ? this.questions().map(q => q.key) : [];
        this.serverErrors.set(fieldErrors(error.problem, keys));
      }
      this.state.set({ kind: 'error', text: this.describe(error) });
      if (error.status === 422) this.focusInvalid();
    }
  }

  private describe(error: ApiError): string {
    if (error.status === 429) {
      const email = this.supportEmail();
      return email ? this.i18n.t('form.rateLimited', { email }) : this.i18n.t('error.rate_limited');
    }
    if (error.status === 422) {
      const name = this.product()?.name;
      if (name && this.serverErrors().includes('productId')) return this.i18n.t('form.productGone', { name });
      // Nothing here is highlighted: the merchant changed the form's questions after the page was opened.
      return this.i18n.t(this.serverErrors().length ? 'error.validation_failed' : 'form.changed');
    }
    return this.i18n.error(error);
  }
}
