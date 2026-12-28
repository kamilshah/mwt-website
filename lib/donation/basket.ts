// Donation basket (T-051, REQ-PAY-001): pure helpers shared by the browser components and tests.
// The basket holds fund slugs and amounts only. Names, emails and Gift Aid details are never stored in
// the browser; they live only in the checkout form's memory (constitution: no PII in client storage).

export type BasketLine = { slug: string; amountPence: number };

/** Treasurer-owned settings from content/checkout.json (null = [TBD – Treasurer]). */
export type CheckoutSettings = {
  suggestedAmountsGbp: number[] | null;
  minimumGiftGbp: number | null;
  /** The charity's PayPal rate: a percentage plus a fixed fee per payment. */
  processingFee: { percent: number; fixedGbp: number } | null;
  onlinePayment: boolean;
  /**
   * The optional donor contribution as a flat percentage of the donation (owner decision 2026-12-06, #131 and
   * #161; Treasurer to review). The server works it out (lib/donation/pricing.ts); it is not PayPal's fee.
   * Optional here because the browser checkout does not use it yet (#164).
   */
  donorContributionPercent?: number | null;
};

export const BASKET_KEY = 'mwt-basket-v1';
/** Fired on window when this tab changes the basket ("storage" covers other tabs). */
export const BASKET_EVENT = 'mwt-basket-change';
/** A basket line per fund; more lines than funds would be a corrupt basket. */
export const MAX_LINES = 50;
/** Largest amount the form accepts (six digits of pounds): a typing guard, not a giving limit. */
export const MAX_AMOUNT_PENCE = 99_999_999;

export function toPence(gbp: number): number {
  return Math.round(gbp * 100);
}

/** Parses "25", "£25.50" or "1,000" into pence; null if it is not a valid amount of at least minPence. */
export function parseAmount(input: string, minPence = 1): number | null {
  const clean = input.trim().replace(/^£\s*/, '').replace(/,/g, '');
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(clean)) return null;
  const pence = Math.round(Number(clean) * 100);
  return pence >= Math.max(1, minPence) && pence <= MAX_AMOUNT_PENCE ? pence : null;
}

const GBP = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
export function formatPence(pence: number): string {
  return GBP.format(pence / 100);
}

/** Adds a fund, or replaces its amount if it is already in the basket (one line per fund). */
export function addLine(lines: BasketLine[], line: BasketLine): BasketLine[] {
  return lines.some((l) => l.slug === line.slug)
    ? lines.map((l) => (l.slug === line.slug ? line : l))
    : [...lines, line];
}

export function removeLine(lines: BasketLine[], slug: string): BasketLine[] {
  return lines.filter((l) => l.slug !== slug);
}

export function totalPence(lines: BasketLine[]): number {
  return lines.reduce((sum, l) => sum + l.amountPence, 0);
}

/** Gift Aid on the donations themselves (25p per £1); never on the processing fee. */
export function giftAidPence(donationPence: number): number {
  return Math.round(donationPence * 0.25);
}

/**
 * Extra a donor adds so the charity still receives the full donation after the payment provider's fee:
 * gross = (donation + fixed) / (1 - percent / 100), rounded up to the penny. null when no rate is set.
 */
export function coverFeePence(donationPence: number, fee: CheckoutSettings['processingFee']): number | null {
  if (!fee || donationPence <= 0) return null;
  const rate = fee.percent / 100;
  if (!(rate >= 0 && rate < 1) || !(fee.fixedGbp >= 0)) return null;
  const gross = Math.ceil((donationPence + toPence(fee.fixedGbp)) / (1 - rate));
  return gross - donationPence;
}

/** Keeps only well-formed lines for known funds (the stored basket is untrusted input). */
export function sanitiseBasket(raw: unknown, knownSlugs: ReadonlySet<string>): BasketLine[] {
  if (!Array.isArray(raw)) return [];
  let lines: BasketLine[] = [];
  for (const item of raw.slice(0, MAX_LINES)) {
    if (!item || typeof item !== 'object') continue;
    const { slug, amountPence } = item as Record<string, unknown>;
    if (typeof slug !== 'string' || !knownSlugs.has(slug)) continue;
    if (typeof amountPence !== 'number' || !Number.isInteger(amountPence) || amountPence < 1 || amountPence > MAX_AMOUNT_PENCE) continue;
    lines = addLine(lines, { slug, amountPence });
  }
  return lines;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Reads the basket; an unavailable or corrupt store gives an empty basket. */
export function loadBasket(store: Store | null, knownSlugs: ReadonlySet<string>): BasketLine[] {
  try {
    const text = store?.getItem(BASKET_KEY);
    return text ? sanitiseBasket(JSON.parse(text), knownSlugs) : [];
  } catch {
    return [];
  }
}

/** Saves fund slugs and amounts only. Returns false if the browser refuses storage (private mode). */
export function saveBasket(store: Store | null, lines: BasketLine[]): boolean {
  try {
    if (!store) return false;
    store.setItem(BASKET_KEY, JSON.stringify(lines.map(({ slug, amountPence }) => ({ slug, amountPence }))));
    return true;
  } catch {
    return false;
  }
}
