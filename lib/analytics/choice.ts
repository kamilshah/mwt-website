// T-126 (#182): the visitor's choice about analytics cookies. It is kept in their own browser, never sent anywhere, and
// asked for again after six months. Relative imports only.
export type Choice = 'accepted' | 'declined';
/** The steps of the donation journey (specs/08 §6.1). None carries a parameter. */
export type DonationStep = 'basket_add' | 'checkout_review' | 'donation_paid';
export const MEASUREMENT_ID = /^G-[A-Z0-9]{6,14}$/;
export const CHOICE_KEY = 'mwt-analytics-choice';
export const CHOICE_DAYS = 182;
const DAY = 86_400_000;

/** The saved choice, or null when there is none, it is too old, or it can't be read. */
export function readChoice(text: string | null, now: number): Choice | null {
  try {
    const { choice, at } = JSON.parse(text ?? '') as { choice?: unknown; at?: unknown };
    if (choice !== 'accepted' && choice !== 'declined') return null;
    if (typeof at !== 'number' || at > now || now - at > CHOICE_DAYS * DAY) return null;
    return choice;
  } catch {
    return null;
  }
}

export const writeChoice = (choice: Choice, now: number): string => JSON.stringify({ choice, at: now });
