// T-087 (#161): the authoritative price of a donation order, worked out on the server. The browser sends only fund
// slugs, amounts in pence and whether the donor keeps the optional contribution ticked. Fund identity, names and
// codes come from content/funds.json; the minimum gift, the contribution percentage and the online-payment switch
// come from content/checkout.json. The browser never sends a price, a total or a currency we trust.
//
// Integer pence throughout. GBP only.
// Fails closed: if a Treasurer setting the order needs is missing, the result is "not-ready" with the NAMES of the
// missing settings (never their values), and no order may be created.
//
// Pure functions; settings and catalogue are parameters, so tests use synthetic fixtures. Relative imports only.

import { MAX_AMOUNT_PENCE, MAX_LINES } from './basket.ts';

export type PricingSettings = {
  onlinePayment: boolean;
  minimumGiftGbp: number | null;
  /** Owner decision 2026-12-06 (#131, #161): a flat percentage of the donation, Treasurer to review. */
  donorContributionPercent?: number | null;
};

export type CatalogueFund = { slug: string; name: string; code: string | null; dailyRateGbp?: number };
export type Catalogue = { funds: readonly CatalogueFund[] };

/**
 * How a daily-rate line (Fidyah, Kaffarah) was priced, kept with the donation so a later rate change never alters it
 * (T-111, #180). Both are null for a fund without a daily rate.
 */
export type DailyRate = { dailyRatePence: number; days: number } | { dailyRatePence: null; days: null };

export type PricedLine = { slug: string; name: string; code: string; amountPence: number } & DailyRate;

export type PricedOrder = {
  currency: 'GBP';
  lines: PricedLine[];
  /** Sum of the fund lines: the underlying donation. */
  donationPence: number;
  /** The donor's optional contribution (0 when unticked). Never described as, or equal by design to, PayPal's fee. */
  contributionPence: number;
  contributionPercent: number;
  totalPence: number;
};

export type PricingError =
  | 'bad-shape'
  | 'empty-basket'
  | 'too-many-lines'
  | 'unknown-fund'
  | 'duplicate-fund'
  | 'bad-amount'
  | 'below-minimum'
  | 'not-whole-days'
  | 'unsupported-currency';

export type PricingResult =
  | { ok: true; order: PricedOrder }
  | { ok: false; reason: 'invalid'; error: PricingError }
  | { ok: false; reason: 'not-ready'; missing: string[] };

const DAYS_MAX = 366;

/** Both null, or a whole number of days from 1 to 366 at a rate in whole pence that make up the line's amount exactly. */
export function validDailyRate(line: { amountPence: number; dailyRatePence: unknown; days: unknown }): boolean {
  const { amountPence, dailyRatePence, days } = line;
  if (dailyRatePence === null || days === null) return dailyRatePence === days;
  return Number.isSafeInteger(dailyRatePence) && Number.isSafeInteger(days) && (days as number) >= 1 && (days as number) <= DAYS_MAX && (dailyRatePence as number) * (days as number) === amountPence;
}

/** The rate and days behind an amount already checked against today's rate. */
function dailyRateOf(fund: CatalogueFund, amountPence: number): DailyRate {
  if (!fund.dailyRateGbp) return { dailyRatePence: null, days: null };
  const dailyRatePence = Math.round(fund.dailyRateGbp * 100);
  return { dailyRatePence, days: amountPence / dailyRatePence };
}

/**
 * The donor contribution for a donation: `percent` of it, rounded to the nearest penny with halves rounded up
 * (2% of £10.25 = 20.5p → 21p). Worked out in whole hundredths of a percent, so no floating-point rounding is
 * involved: contribution = floor((donation × basisPoints + 5000) / 10000).
 */
export function contributionPence(donationPence: number, percent: number): number {
  const basisPoints = Math.round(percent * 100);
  return Math.floor((donationPence * basisPoints + 5000) / 10000);
}

/** A percentage the server will apply: more than 0, less than 100, at most two decimal places. */
export function validPercent(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 100 && Math.abs(value * 100 - Math.round(value * 100)) < 1e-9;
}

/** Names of the global settings an online order needs that are missing or unusable (empty when ready). */
export function missingSettings(settings: PricingSettings): string[] {
  const missing: string[] = [];
  if (settings.onlinePayment !== true) missing.push('onlinePayment');
  if (typeof settings.minimumGiftGbp !== 'number' || !Number.isFinite(settings.minimumGiftGbp) || settings.minimumGiftGbp <= 0) missing.push('minimumGiftGbp');
  if (!validPercent(settings.donorContributionPercent)) missing.push('donorContributionPercent');
  return missing;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const invalid = (error: PricingError): PricingResult => ({ ok: false, reason: 'invalid', error });

/**
 * Prices an untrusted basket `{ lines: [{ slug, amountPence }], contribution, currency? }`.
 * Input checks come first (a malformed request is a 422 whatever the settings), then readiness (fail closed).
 */
export function priceOrder(input: unknown, settings: PricingSettings, catalogue: Catalogue): PricingResult {
  if (!isRecord(input)) return invalid('bad-shape');
  const { lines, contribution } = input;
  if ('currency' in input && input.currency !== 'GBP') return invalid('unsupported-currency');
  if (!Array.isArray(lines) || typeof contribution !== 'boolean') return invalid('bad-shape');
  if (lines.length === 0) return invalid('empty-basket');
  if (lines.length > MAX_LINES) return invalid('too-many-lines');

  const bySlug = new Map(catalogue.funds.map((f) => [f.slug, f]));
  const seen = new Set<string>();
  const chosen: { fund: CatalogueFund; amountPence: number }[] = [];
  for (const line of lines) {
    if (!isRecord(line) || Object.keys(line).some((k) => k !== 'slug' && k !== 'amountPence')) return invalid('bad-shape');
    const { slug, amountPence } = line;
    if (typeof slug !== 'string') return invalid('bad-shape');
    const fund = bySlug.get(slug);
    if (!fund) return invalid('unknown-fund');
    if (seen.has(slug)) return invalid('duplicate-fund');
    seen.add(slug);
    if (typeof amountPence !== 'number' || !Number.isSafeInteger(amountPence) || amountPence <= 0 || amountPence > MAX_AMOUNT_PENCE) return invalid('bad-amount');
    chosen.push({ fund, amountPence });
  }

  const missing = missingSettings(settings);
  for (const { fund } of chosen) if (!fund.code) missing.push(`fundCode:${fund.slug}`);
  if (missing.length > 0) return { ok: false, reason: 'not-ready', missing };

  const minimumPence = Math.round((settings.minimumGiftGbp as number) * 100);
  for (const { fund, amountPence } of chosen) {
    if (fund.dailyRateGbp) {
      // Mirrors the basket's day calculator (components/donation/AddToBasket.tsx): whole days from 1 to 366.
      const ratePence = Math.round(fund.dailyRateGbp * 100);
      const days = amountPence / ratePence;
      if (!Number.isInteger(days) || days < 1 || days > DAYS_MAX) return invalid('not-whole-days');
    } else if (amountPence < minimumPence) return invalid('below-minimum');
  }

  const percent = settings.donorContributionPercent as number;
  const donationPence = chosen.reduce((sum, l) => sum + l.amountPence, 0);
  const extra = contribution ? contributionPence(donationPence, percent) : 0;
  return {
    ok: true,
    order: {
      currency: 'GBP',
      lines: chosen.map(({ fund, amountPence }) => ({ slug: fund.slug, name: fund.name, code: fund.code as string, amountPence, ...dailyRateOf(fund, amountPence) })),
      donationPence,
      contributionPence: extra,
      contributionPercent: percent,
      totalPence: donationPence + extra,
    },
  };
}

/** "12.34" for 1234 pence: the decimal string PayPal expects. */
export function penceToValue(pence: number): string {
  if (!Number.isSafeInteger(pence) || pence < 0) throw new RangeError('pence must be a non-negative whole number');
  return `${Math.floor(pence / 100)}.${String(pence % 100).padStart(2, '0')}`;
}

/** 1234 for "12.34" (or "12.3", "12"); null for anything else. No floating-point arithmetic. */
export function valueToPence(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(value);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}
