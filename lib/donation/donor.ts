// Donor details on the checkout form (T-051, REQ-PAY-001). Owner's decisions (2026-12-02): name, email and
// home address are required for every online donation, so the charity can send receipts and, unless the
// donor opts out, updates and appeals by post. Overseas donors give their country; Gift Aid needs a UK home
// address (HMRC). Gift Aid rules and messages come from lib/giftaid/validate.ts. Error messages are fixed
// and never repeat what the donor typed.
import { type GiftAidErrors, type GiftAidValues, normaliseGiftAid, validateGiftAid } from '../giftaid/validate.ts';

export const UK = 'United Kingdom';

export type DonorValues = GiftAidValues & {
  /** UK, or the donor's country typed in when they choose "Another country". */
  country: string;
};
export type DonorField = keyof DonorValues | 'phone' | 'declaration';
export type DonorErrors = Partial<Record<DonorField, string>>;

export const EMPTY_DONOR: DonorValues = {
  title: '',
  firstName: '',
  surname: '',
  houseNameOrNumber: '',
  street: '',
  town: '',
  postcode: '',
  email: '',
  country: UK,
};

export function normaliseDonor(v: DonorValues): DonorValues {
  const country = v.country.replace(/\s+/g, ' ').trim();
  const base = normaliseGiftAid(v);
  // Overseas postal codes keep the donor's own format.
  return { ...base, country, postcode: country === UK ? base.postcode : v.postcode.replace(/\s+/g, ' ').trim() };
}

/** Phone is optional (owner, #126). Spaces are tidied; the donor's own format is kept. */
export function normalisePhone(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** The problem with an optional phone number, or undefined. UK and overseas numbers, with or without an extension. */
export function phoneError(phone: string): string | undefined {
  if (!phone) return undefined;
  const digits = phone.replace(/\D/g, '').length;
  if (phone.length > 30 || digits < 7 || !/^\+?[\d ()./x-]+$/i.test(phone)) return 'Enter a phone number in the correct format, or leave it blank.';
  return undefined;
}

export function validateDonor(v: DonorValues, { giftAid, declared }: { giftAid: boolean; declared: boolean }): DonorErrors {
  const uk = v.country === UK;
  // validateGiftAid checks names, email, the address and (for UK addresses) the postcode format.
  const all: GiftAidErrors = validateGiftAid(v, declared);
  const errors: DonorErrors = { ...all };
  if (!giftAid) delete errors.declaration;
  if (!uk) {
    delete errors.postcode;
    if (v.postcode.length > 20) errors.postcode = 'Postal code must be 20 characters or fewer.';
    if (!v.country) errors.country = 'Enter your country.';
    else if (v.country.length > 60) errors.country = 'Country must be 60 characters or fewer.';
    if (giftAid) errors.country = 'Gift Aid needs a UK home address. Untick Gift Aid, or enter a UK address.';
  }
  return errors;
}
