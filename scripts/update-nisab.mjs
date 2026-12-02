#!/usr/bin/env node
// T-050: refreshes the £ value of the silver nisab (specs/02 §4) from free, keyless price sources.
// The rule itself (612.36g of silver, 87.48g of gold) never changes here; only the £ value and its date.
//
//   Silver: https://api.gold-api.com/price/XAG   (US$ per troy ounce, spot)
//   GBP:    https://api.frankfurter.app/latest?from=USD&to=GBP   (European Central Bank reference rate)
//
// Run monthly by .github/workflows/update-nisab.yml, which opens a pull request for a person to check and merge.
// Updates content/funds.json (Zakat "nisab") and the dated sentence in content/pages/zakat.md.
// Refuses to write anything (exit 1) if a source answers in an unexpected shape, the price is outside a
// sane range, or the value moved more than MAX_CHANGE since the last update: a person then checks by hand.
// Usage: node scripts/update-nisab.mjs [--dry-run]
import { readFileSync, writeFileSync } from 'node:fs';

export const SILVER_URL = 'https://api.gold-api.com/price/XAG';
export const FX_URL = 'https://api.frankfurter.app/latest?from=USD&to=GBP';
export const GRAMS_PER_TROY_OUNCE = 31.1034768;
/** Sane bounds for silver in £ per gram, and the largest change allowed without a person looking first. */
export const PER_GRAM_RANGE = [0.3, 10];
export const MAX_CHANGE = 0.3;

const FUNDS = 'content/funds.json';
const ZAKAT_PAGE = 'content/pages/zakat.md';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-11-30" → "30 November 2026". */
export function formatAsOf(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new Error(`Not a date: ${iso}`);
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/** Validates the two API answers and returns plain numbers. */
export function parsePrices(silverJson, fxJson) {
  const usdPerOunce = silverJson?.price;
  const gbpPerUsd = fxJson?.rates?.GBP;
  if (typeof usdPerOunce !== 'number' || !(usdPerOunce > 0)) throw new Error('Silver price: unexpected answer from the source');
  if (typeof gbpPerUsd !== 'number' || !(gbpPerUsd > 0)) throw new Error('GBP rate: unexpected answer from the source');
  if (fxJson.base !== 'USD') throw new Error('GBP rate: expected a USD base');
  return { usdPerOunce, gbpPerUsd };
}

/** £ per gram (3 dp) and the silver nisab in £ (2 dp), worked out from the rounded per-gram price shown on the page. */
export function computeNisab({ usdPerOunce, gbpPerUsd, silverGrams }) {
  const silverGbpPerGram = Math.round(((usdPerOunce * gbpPerUsd) / GRAMS_PER_TROY_OUNCE) * 1000) / 1000;
  return { silverGbpPerGram, approxGbp: Math.round(silverGbpPerGram * silverGrams * 100) / 100 };
}

/** Throws if the new value is implausible or moved too far, so nothing is written. */
export function checkPlausible(previous, next) {
  const [lo, hi] = PER_GRAM_RANGE;
  if (next.silverGbpPerGram < lo || next.silverGbpPerGram > hi) {
    throw new Error(`Silver at £${next.silverGbpPerGram}/g is outside £${lo}–£${hi}/g: check the sources by hand`);
  }
  const change = Math.abs(next.approxGbp - previous.approxGbp) / previous.approxGbp;
  if (change > MAX_CHANGE) {
    throw new Error(
      `Nisab moved ${(change * 100).toFixed(0)}% (£${previous.approxGbp} → £${next.approxGbp}): check by hand before updating`,
    );
  }
}

/** Returns the updated funds.json text, keeping its formatting. */
export function updateFundsJson(text, { approxGbp, silverGbpPerGram, asOf }) {
  const out = text
    .replace(/("approxGbp":\s*)[0-9.]+/, `$1${approxGbp}`)
    .replace(/("silverGbpPerGram":\s*)[0-9.]+/, `$1${silverGbpPerGram}`)
    .replace(/("asOf":\s*")\d{4}-\d{2}-\d{2}(")/, `$1${asOf}$2`);
  const zakat = JSON.parse(out).funds.find((f) => f.slug === 'zakat');
  if (zakat?.nisab?.approxGbp !== approxGbp || zakat.nisab.asOf !== asOf) throw new Error('Could not update the Zakat nisab in funds.json');
  return out;
}

/** Returns the Zakat guide with its dated nisab sentence updated (only that sentence changes). */
export function updateZakatPage(text, { approxGbp, asOf }) {
  const re = /As of \d{1,2} [A-Z][a-z]+ \d{4}, the nisab based on the silver standard was approximately £[0-9,.]+\./;
  if (!re.test(text)) throw new Error('Could not find the dated nisab sentence in the Zakat guide');
  return text.replace(re, `As of ${formatAsOf(asOf)}, the nisab based on the silver standard was approximately £${approxGbp.toFixed(2)}.`);
}

async function getJson(url, fetchImpl) {
  const res = await fetchImpl(url, { headers: { accept: 'application/json', 'user-agent': 'mwt-website-nisab-update' } });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.json();
}

export async function run({ fetchImpl = fetch, today = new Date().toISOString().slice(0, 10), dryRun = false } = {}) {
  const fundsText = readFileSync(FUNDS, 'utf8');
  const previous = JSON.parse(fundsText).funds.find((f) => f.slug === 'zakat').nisab;
  const prices = parsePrices(await getJson(SILVER_URL, fetchImpl), await getJson(FX_URL, fetchImpl));
  const next = { ...computeNisab({ ...prices, silverGrams: previous.silverGrams }), asOf: today };
  checkPlausible(previous, next);
  if (!dryRun) {
    writeFileSync(FUNDS, updateFundsJson(fundsText, next));
    writeFileSync(ZAKAT_PAGE, updateZakatPage(readFileSync(ZAKAT_PAGE, 'utf8'), next));
  }
  return { previous, next, prices };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run({ dryRun: process.argv.includes('--dry-run') })
    .then(({ previous, next, prices }) => {
      console.log(
        `Silver US$${prices.usdPerOunce}/oz × £${prices.gbpPerUsd}/US$ = £${next.silverGbpPerGram}/g. ` +
          `Nisab £${previous.approxGbp} (${previous.asOf}) → £${next.approxGbp} (${next.asOf}).`,
      );
    })
    .catch((err) => {
      console.error(`Nisab not updated: ${err.message}`);
      process.exit(1);
    });
}
