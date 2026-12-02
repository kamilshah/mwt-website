// Pure calculators shared by the UI and node:test unit tests (imported directly as .ts by Node 22).
// Keep this file free of imports and non-erasable TypeScript syntax.

/** Gift Aid adds 25p for every £1 donated by a UK taxpayer. */
export const GIFT_AID_RATE = 0.25;

/** Fidyah: £7 per day (specs/02 §4, confirmed 2026-12-01). */
export const FIDYA_GBP_PER_DAY = 7;

function roundPence(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Gift Aid the charity can reclaim on a donation, or null for invalid input. */
export function giftAidOnTop(donationGbp: number): number | null {
  if (!Number.isFinite(donationGbp) || donationGbp < 0) return null;
  return roundPence(donationGbp * GIFT_AID_RATE);
}

/** Donation plus Gift Aid, or null for invalid input. */
export function totalWithGiftAid(donationGbp: number): number | null {
  const extra = giftAidOnTop(donationGbp);
  return extra === null ? null : roundPence(donationGbp + extra);
}

/** Fidyah due for a number of days, or null unless days is a whole number from 0 to 366. */
export function fidyaTotal(days: number): number | null {
  if (!Number.isInteger(days) || days < 0 || days > 366) return null;
  return days * FIDYA_GBP_PER_DAY;
}

/** Formats an amount as pounds, e.g. 25 -> "£25.00". */
export function formatGbp(value: number): string {
  return `£${value.toFixed(2)}`;
}
