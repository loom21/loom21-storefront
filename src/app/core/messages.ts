import type { Problem } from './api/api-error';
import type { CommissionQuestion, MessageDetails, MessageRequest, MessageType } from './api/types';

/** The fixed fields of both forms; a commission's questions come from GET /store (forms.commissionQuestions). */
export interface MessageFormValues {
  name: string;
  email: string;
  message: string;
  website: string;
}

/** A commission's answers as typed, by question key: a date as dd.mm.yyyy (parseDeadline), a number with . or ,. */
export type AnswerValues = Record<string, string>;

/** A number as the API takes it (120, 12.5, -3): a comma is taken as the decimal point. Null when it isn't one. */
export function parseNumber(text: string): string | null {
  const value = text.trim().replace(',', '.');
  return /^-?\d{1,15}(\.\d{1,4})?$/.test(value) ? value : null;
}

/**
 * A date question is text (section 6, F5: a date input shows the browser's format, not the store's): the shopper
 * types dd.mm.yyyy, the API gets YYYY-MM-DD. Day and month may have one digit, and "/" or "-" may separate them; an ISO
 * date (pasted) is taken as it is. Null when it isn't a date written that way (a real day is checked by isValidDeadline).
 */
export function parseDeadline(text: string): string | null {
  const value = text.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const m = value.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

/**
 * While typing (digits only on a phone's number pad): dots after the day and the month, "1." becomes "01.", at most
 * dd.mm.yyyy. "12022027" → "12.02.2027", "1.2.2027" → "01.02.2027".
 */
export function maskDate(raw: string): string {
  if (/^\d{4}-/.test(raw)) return raw; // a pasted ISO date: parseDeadline takes it
  const sizes = [2, 2, 4];
  const groups: string[] = [];
  let current = '';
  for (const ch of raw) {
    if (groups.length === 3) break;
    if (ch >= '0' && ch <= '9') {
      current += ch;
      if (current.length === sizes[groups.length]) {
        groups.push(current);
        current = '';
      }
    } else if (current && groups.length < 2) {
      groups.push(current.padStart(2, '0'));
      current = '';
    }
  }
  const text = [...groups, ...(current ? [current] : [])].join('.');
  return groups.length && groups.length < 3 && !current ? `${text}.` : text;
}

/** Today in the shopper's own time zone, as YYYY-MM-DD. */
export function todayIso(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** A YYYY-MM-DD date that is a real day and not before today. */
export function isValidDeadline(value: string, today = todayIso()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return false;
  return value >= today;
}

/**
 * The request body: trimmed, a contact message without `details`, a commission with only the answers that are filled
 * (null when none are), a date as YYYY-MM-DD and a number with a decimal point. No phone: the forms don't ask for one.
 */
export function buildMessage(
  type: MessageType,
  v: MessageFormValues,
  productId: number | null,
  language: string,
  questions: readonly CommissionQuestion[] = [],
  answers: AnswerValues = {},
): MessageRequest {
  const body: MessageRequest = {
    type,
    name: v.name.trim(),
    email: v.email.trim(),
    phone: null,
    message: v.message.trim(),
    productId,
    language,
    consent: true,
    website: v.website,
  };
  if (type === 'commission') {
    const details: MessageDetails = {};
    for (const q of questions) {
      const raw = (answers[q.key] ?? '').trim();
      if (!raw) continue;
      const value = q.type === 'date' ? parseDeadline(raw) : q.type === 'number' ? parseNumber(raw) : raw;
      if (value) details[q.key] = value;
    }
    body.details = Object.keys(details).length ? details : null;
  }
  return body;
}

const FIELDS = ['name', 'email', 'message', 'consent'] as const;
export type MessageField = (typeof FIELDS)[number];

/**
 * What a 422's `errors` names that the form shows, in any case: the fixed fields ("Email", "consent") by name, a
 * question's as "details.<key>" with the key as the question has it, and the piece it is about as "productId". Others
 * are left out, also a question this form doesn't have (the merchant wrote it after the page was opened).
 */
export function fieldErrors(problem: Problem | null | undefined, questionKeys: readonly string[] = []): string[] {
  const found = new Set<string>();
  for (const key of Object.keys(problem?.errors ?? {})) {
    const name = key.replace(/^\$?\.?/, '');
    const answer = name.match(/^details\.(.+)$/i);
    if (answer) {
      const question = questionKeys.find(k => k.toLowerCase() === answer[1].toLowerCase());
      if (question) found.add(`details.${question}`);
    } else if (name.toLowerCase() === 'productid') found.add('productId');
    else if ((FIELDS as readonly string[]).includes(name.toLowerCase())) found.add(name.toLowerCase());
  }
  return [...found];
}
