// T-050: monthly nisab refresh (scripts/update-nisab.mjs). Uses recorded-shape answers; never calls the network.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  checkPlausible,
  computeNisab,
  formatAsOf,
  parsePrices,
  updateFundsJson,
  updateZakatPage,
} from '../../scripts/update-nisab.mjs';
import { formatAsOf as pageFormat } from '../../lib/content/nisab.ts';

const SILVER = { name: 'Silver', price: 32.5, symbol: 'XAG', updatedAt: '2027-01-01T06:00:00Z' };
const FX = { amount: 1, base: 'USD', date: '2027-01-01', rates: { GBP: 0.8 } };

describe('nisab refresh (T-050)', () => {
  it('reads the silver price and GBP rate, and refuses unexpected answers', () => {
    assert.deepEqual(parsePrices(SILVER, FX), { usdPerOunce: 32.5, gbpPerUsd: 0.8 });
    assert.throws(() => parsePrices({ price: 'n/a' }, FX), /Silver price/);
    assert.throws(() => parsePrices(SILVER, { base: 'USD', rates: {} }), /GBP rate/);
    assert.throws(() => parsePrices(SILVER, { base: 'EUR', rates: { GBP: 0.85 } }), /USD base/);
  });

  it('converts US$ per troy ounce to £ per gram, and the £ value from the rounded per-gram price', () => {
    const { silverGbpPerGram, approxGbp } = computeNisab({ usdPerOunce: 32.5, gbpPerUsd: 0.8, silverGrams: 612.36 });
    assert.equal(silverGbpPerGram, 0.836); // 32.5 × 0.8 / 31.1034768 = 0.8359…
    assert.equal(approxGbp, Math.round(0.836 * 612.36 * 100) / 100);
  });

  it('stops for a person when the price is implausible or jumps', () => {
    const previous = { approxGbp: 651.55 };
    assert.doesNotThrow(() => checkPlausible(previous, { silverGbpPerGram: 1.1, approxGbp: 673.6 }));
    assert.throws(() => checkPlausible(previous, { silverGbpPerGram: 0.01, approxGbp: 6.12 }), /outside/);
    assert.throws(() => checkPlausible(previous, { silverGbpPerGram: 2, approxGbp: 1224.72 }), /check by hand/);
  });

  it('updates only the £ value, price per gram and date: never the 612.36g / 87.48g rule', () => {
    const before = readFileSync('content/funds.json', 'utf8');
    const after = updateFundsJson(before, { approxGbp: 511.94, silverGbpPerGram: 0.836, asOf: '2027-01-01' });
    const z = JSON.parse(after).funds.find((f) => f.slug === 'zakat').nisab;
    const z0 = JSON.parse(before).funds.find((f) => f.slug === 'zakat').nisab;
    assert.deepEqual(z, { ...z0, approxGbp: 511.94, silverGbpPerGram: 0.836, asOf: '2027-01-01' });
    assert.equal(after.split('\n').length, before.split('\n').length, 'formatting kept');
  });

  it('updates only the dated sentence in the Zakat guide', () => {
    const before = readFileSync('content/pages/zakat.md', 'utf8');
    const after = updateZakatPage(before, { approxGbp: 511.9, asOf: '2027-01-01' });
    assert.ok(after.includes('As of 1 January 2027, the nisab based on the silver standard was approximately £511.90.'));
    const changed = before.split('\n').filter((line, i) => line !== after.split('\n')[i]);
    assert.equal(changed.length, 1);
    assert.ok(after.includes('87.48 grams of gold or 612.36 grams of silver'));
    assert.throws(() => updateZakatPage('No sentence here.', { approxGbp: 1, asOf: '2027-01-01' }), /dated nisab sentence/);
  });

  it('formats dates the way the site shows them', () => {
    assert.equal(formatAsOf('2026-11-30'), '30 November 2026');
    assert.equal(formatAsOf('2027-01-01'), '1 January 2027');
    assert.throws(() => formatAsOf('30/11/2026'));
    for (const d of ['2026-11-30', '2027-01-01', '2027-02-09']) assert.equal(pageFormat(d), formatAsOf(d), 'fund page and guide agree');
  });
});
