// Gift Aid declaration form validation (T-042), shared by the browser form and the Cloudflare Pages
// Function (functions/api/gift-aid.ts). Fields follow specs/05-gift-aid.md §3; lengths follow HMRC's
// Gift Aid schedule (title 4, names 35, house name or number 40). Error messages are fixed and never
// repeat what the donor typed. No imports and only erasable TypeScript, so Node can run it in tests.

export const GIFT_AID_TITLES = ['', 'Mr', 'Mrs', 'Miss', 'Ms', 'Dr'];

export type GiftAidValues = {
  title: string;
  firstName: string;
  surname: string;
  houseNameOrNumber: string;
  street: string;
  town: string;
  postcode: string;
  email: string;
};

export type GiftAidField = keyof GiftAidValues | 'declaration';
export type GiftAidErrors = Partial<Record<GiftAidField, string>>;

export const GIFT_AID_FIELDS: (keyof GiftAidValues)[] = ['title', 'firstName', 'surname', 'houseNameOrNumber', 'street', 'town', 'postcode', 'email'];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Letters (any language), spaces, hyphens, apostrophes and full stops.
const NAME_RE = /^[\p{L}][\p{L}\s'’.-]*$/u;
// UK postcode format, checked after normalising (upper case, one space before the last three characters).
const UK_POSTCODE_RE = /^[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}$/;

/** Upper case, with one space before the last three characters (the inward code). */
export function normalisePostcode(value: string): string {
  const compact = value.replace(/\s+/g, '').toUpperCase();
  return compact.length > 3 ? `${compact.slice(0, -3)} ${compact.slice(-3)}` : compact;
}

/** Coerces untrusted input (JSON or form data) into trimmed strings; unknown keys are dropped. */
export function normaliseGiftAid(input: unknown): GiftAidValues {
  const source = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out = {} as GiftAidValues;
  for (const key of GIFT_AID_FIELDS) {
    const value = source[key];
    out[key] = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  }
  out.postcode = normalisePostcode(out.postcode);
  return out;
}

/** The declaration counts only as an explicit tick (JSON true, or "yes"/"on" from form data). */
export function declared(input: unknown): boolean {
  const value = input && typeof input === 'object' ? (input as Record<string, unknown>).declaration : undefined;
  return value === true || value === 'yes' || value === 'on';
}

function name(value: string, label: string, max: number): string | undefined {
  if (!value) return `Enter your ${label}.`;
  if (value.length > max) return `Your ${label} must be ${max} characters or fewer.`;
  if (!NAME_RE.test(value)) return `Your ${label} can only contain letters, spaces, hyphens and apostrophes.`;
  return undefined;
}

export function validateGiftAid(v: GiftAidValues, hasDeclared: boolean): GiftAidErrors {
  const errors: GiftAidErrors = {};
  if (!GIFT_AID_TITLES.includes(v.title)) errors.title = 'Choose a title from the list, or leave it blank.';
  const first = name(v.firstName, 'first name', 35);
  if (first) errors.firstName = first;
  const last = name(v.surname, 'surname', 35);
  if (last) errors.surname = last;
  if (!v.houseNameOrNumber) errors.houseNameOrNumber = 'Enter your house name or number.';
  else if (v.houseNameOrNumber.length > 40) errors.houseNameOrNumber = 'House name or number must be 40 characters or fewer.';
  if (!v.street) errors.street = 'Enter your street.';
  else if (v.street.length > 100) errors.street = 'Street must be 100 characters or fewer.';
  if (!v.town) errors.town = 'Enter your town or city.';
  else if (v.town.length > 60) errors.town = 'Town or city must be 60 characters or fewer.';
  if (!UK_POSTCODE_RE.test(v.postcode)) errors.postcode = 'Enter a UK postcode in the correct format.';
  if (!EMAIL_RE.test(v.email) || v.email.length > 254) errors.email = 'Enter an email address in the correct format, with an @ and a domain.';
  if (!hasDeclared) errors.declaration = 'Tick the box to make your Gift Aid declaration.';
  return errors;
}
