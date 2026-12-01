// Contact form validation, shared by the browser form and the Cloudflare Pages Function
// (functions/api/contact.ts). No imports and only erasable TypeScript, so Node can run it directly in tests.

export const TITLES = ['', 'Mr', 'Mrs', 'Miss', 'Ms', 'Dr'];
export const SUBJECTS = ['General enquiry', 'Donations and receipts', 'Gift Aid', 'Volunteering'];

/** Simple human check (the old site used a sum). */
export const VERIFY_QUESTION = 'What is twenty five plus three?';
export const VERIFY_ANSWER = 28;

export type ContactValues = {
  title: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  verify: string;
};

export type ContactField = keyof ContactValues;
export type ContactErrors = Partial<Record<ContactField, string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Phone numbers and postcodes are not wanted: a message that looks like it contains one is flagged.
const PHONE_RE = /(?:\+?\d[\s-]?){10,}/;
const POSTCODE_RE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i;
const FIELDS: ContactField[] = ['title', 'name', 'email', 'subject', 'message', 'verify'];

/** Coerces untrusted input (JSON or form data) into strings; unknown keys are dropped. */
export function normaliseContact(input: unknown): ContactValues {
  const source = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out = {} as ContactValues;
  for (const key of FIELDS) {
    const value = source[key];
    out[key] = typeof value === 'string' ? value : '';
  }
  return out;
}

/** "Email me a copy" (T-012): true only for an explicit tick (JSON true, or "yes"/"on" from form data). */
export function wantsCopy(input: unknown): boolean {
  const value = input && typeof input === 'object' ? (input as Record<string, unknown>).sendCopy : undefined;
  return value === true || value === 'yes' || value === 'on';
}

/** Field errors use fixed messages and never repeat what the visitor typed. */
export function validateContact(v: ContactValues): ContactErrors {
  const errors: ContactErrors = {};
  if (!TITLES.includes(v.title)) errors.title = 'Choose a title from the list, or leave it blank.';
  if (!v.name.trim()) errors.name = 'Enter your name.';
  else if (v.name.trim().length > 100) errors.name = 'Name must be 100 characters or fewer.';
  if (!EMAIL_RE.test(v.email.trim()) || v.email.trim().length > 254)
    errors.email = 'Enter an email address in the correct format, with an @ and a domain.';
  if (!SUBJECTS.includes(v.subject)) errors.subject = 'Choose a subject.';
  const message = v.message.trim();
  if (message.length < 10) errors.message = 'Enter a message of at least 10 characters.';
  else if (message.length > 2000) errors.message = 'Message must be 2,000 characters or fewer.';
  else if (PHONE_RE.test(message) || POSTCODE_RE.test(message))
    errors.message = 'Please remove phone numbers, addresses and postcodes. We will reply by email.';
  if (Number(v.verify.trim()) !== VERIFY_ANSWER) errors.verify = 'Enter the answer as a number.';
  return errors;
}
