// T-087 (#161, REQ-PAY-001): server-side pricing. The browser sends fund slugs and amounts only; names, codes,
// the contribution and totals come from the catalogue and settings. Fails closed when settings are missing.
// Synthetic catalogue and settings, and one check of the real ones.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import funds from '../../content/funds.json' with { type: 'json' };
import checkout from '../../content/checkout.json' with { type: 'json' };
import { MAX_AMOUNT_PENCE, MAX_LINES } from '../../lib/donation/basket.ts';
import { contributionPence, missingSettings, penceToValue, priceOrder, valueToPence } from '../../lib/donation/pricing.ts';

const CATALOGUE = {
  funds: [
    { slug: 'fund-a', name: 'Fund A', code: 'SYN-A' },
    { slug: 'fund-b', name: 'Fund B', code: 'SYN-B' },
    { slug: 'daily', name: 'Daily Fund', code: 'SYN-D', dailyRateGbp: 7 },
    { slug: 'no-code', name: 'No Code Fund', code: null },
  ],
};
const READY = { onlinePayment: true, minimumGiftGbp: 1, donorContributionPercent: 2 };
const basket = (lines, contribution = true, extra = {}) => ({ lines, contribution, ...extra });
const invalid = (error) => ({ ok: false, reason: 'invalid', error });

describe('donation pricing (T-087)', () => {
  it('prices from the catalogue, itemises the 2% contribution and totals in pence', () => {
    const r = priceOrder(basket([{ slug: 'fund-a', amountPence: 2500 }, { slug: 'fund-b', amountPence: 1000 }]), READY, CATALOGUE);
    assert.deepEqual(r, {
      ok: true,
      order: {
        currency: 'GBP',
        lines: [
          { slug: 'fund-a', name: 'Fund A', code: 'SYN-A', amountPence: 2500, dailyRatePence: null, days: null },
          { slug: 'fund-b', name: 'Fund B', code: 'SYN-B', amountPence: 1000, dailyRatePence: null, days: null },
        ],
        donationPence: 3500,
        contributionPence: 70,
        contributionPercent: 2,
        totalPence: 3570,
      },
    });
  });

  it('a daily-rate line keeps the rate and the number of days it was priced at (T-111, #180)', () => {
    const lineAt = (dailyRateGbp, amountPence) => priceOrder(basket([{ slug: 'daily', amountPence }]), READY, { funds: [{ slug: 'daily', name: 'Daily Fund', code: 'SYN-D', dailyRateGbp }] }).order.lines[0];
    assert.deepEqual(lineAt(7, 21000), { slug: 'daily', name: 'Daily Fund', code: 'SYN-D', amountPence: 21000, dailyRatePence: 700, days: 30 });
    assert.deepEqual([lineAt(4.35, 435).dailyRatePence, lineAt(4.35, 435).days], [435, 1]);
  });

  it('contribution: false removes it', () => {
    const r = priceOrder(basket([{ slug: 'fund-a', amountPence: 2500 }], false), READY, CATALOGUE);
    assert.equal(r.order.contributionPence, 0);
    assert.equal(r.order.totalPence, 2500);
  });

  it('rounds the contribution to the nearest penny, halves up, in integer arithmetic', () => {
    assert.equal(contributionPence(1025, 2), 21); // 20.5p → 21p
    assert.equal(contributionPence(1024, 2), 20); // 20.48p → 20p
    assert.equal(contributionPence(1074, 2), 21); // 21.48p → 21p
    assert.equal(contributionPence(1, 2), 0); // 0.02p → 0p
    assert.equal(contributionPence(25, 2), 1); // 0.5p → 1p
    assert.equal(contributionPence(999, 2.5), 25); // 24.975p → 25p
    assert.equal(contributionPence(MAX_AMOUNT_PENCE * MAX_LINES, 2), Math.round((MAX_AMOUNT_PENCE * MAX_LINES * 2) / 100));
  });

  it('ignores any price, total or name the browser tries to send (only slug and amount are accepted)', () => {
    assert.deepEqual(priceOrder(basket([{ slug: 'fund-a', amountPence: 2500, price: 1 }]), READY, CATALOGUE), invalid('bad-shape'));
    // Extra top-level fields such as a total are not read: the total is always the server's.
    const r = priceOrder(basket([{ slug: 'fund-a', amountPence: 2500 }], true, { totalPence: 1 }), READY, CATALOGUE);
    assert.equal(r.order.totalPence, 2550);
  });

  it('rejects unknown and duplicate funds', () => {
    assert.deepEqual(priceOrder(basket([{ slug: 'not-a-fund', amountPence: 100 }]), READY, CATALOGUE), invalid('unknown-fund'));
    assert.deepEqual(priceOrder(basket([{ slug: '__proto__', amountPence: 100 }]), READY, CATALOGUE), invalid('unknown-fund'));
    assert.deepEqual(
      priceOrder(basket([{ slug: 'fund-a', amountPence: 100 }, { slug: 'fund-a', amountPence: 200 }]), READY, CATALOGUE),
      invalid('duplicate-fund'),
    );
  });

  it('rejects bad amounts', () => {
    for (const amountPence of [0, -100, 12.5, '100', null, Number.NaN, Infinity, MAX_AMOUNT_PENCE + 1, 2 ** 60]) {
      assert.deepEqual(priceOrder(basket([{ slug: 'fund-a', amountPence }]), READY, CATALOGUE), invalid('bad-amount'), String(amountPence));
    }
    assert.equal(priceOrder(basket([{ slug: 'fund-a', amountPence: MAX_AMOUNT_PENCE }]), READY, CATALOGUE).ok, true);
    assert.deepEqual(priceOrder(basket([{ slug: 'fund-a', amountPence: 99 }]), READY, CATALOGUE), invalid('below-minimum'));
  });

  it('takes £7.00 and refuses £6.99 for every real fund with the real minimum; Fidyah and Kaffarah take whole days instead (T-058)', () => {
    const settings = { ...READY, minimumGiftGbp: checkout.minimumGiftGbp };
    for (const { slug, dailyRateGbp } of funds.funds) {
      assert.equal(priceOrder(basket([{ slug, amountPence: 700 }]), settings, funds).ok, true, slug);
      assert.deepEqual(priceOrder(basket([{ slug, amountPence: 699 }]), settings, funds), invalid(dailyRateGbp ? 'not-whole-days' : 'below-minimum'), slug);
    }
    assert.deepEqual(priceOrder(basket([{ slug: 'zakat', amountPence: 5000 }, { slug: 'general-donation', amountPence: 699 }]), settings, funds), invalid('below-minimum'), 'the total is above £7, one fund is not');
  });

  it('daily-rate funds take whole days from 1 to 366, as the basket calculator does', () => {
    assert.equal(priceOrder(basket([{ slug: 'daily', amountPence: 2100 }]), READY, CATALOGUE).ok, true);
    assert.deepEqual(priceOrder(basket([{ slug: 'daily', amountPence: 2000 }]), READY, CATALOGUE), invalid('not-whole-days'));
    assert.deepEqual(priceOrder(basket([{ slug: 'daily', amountPence: 700 * 367 }]), READY, CATALOGUE), invalid('not-whole-days'));
  });

  it('rejects bad shapes, empty and oversized baskets and other currencies', () => {
    for (const input of [null, [], 'x', {}, { lines: [] , contribution: 'yes' }, { lines: {}, contribution: true }, { lines: [null], contribution: true }, { lines: [{ slug: 1, amountPence: 1 }], contribution: true }]) {
      const r = priceOrder(input, READY, CATALOGUE);
      assert.equal(r.ok, false);
      assert.equal(r.reason, 'invalid');
    }
    assert.deepEqual(priceOrder(basket([]), READY, CATALOGUE), invalid('empty-basket'));
    const many = Array.from({ length: MAX_LINES + 1 }, (_, i) => ({ slug: `s${i}`, amountPence: 100 }));
    assert.deepEqual(priceOrder(basket(many), READY, CATALOGUE), invalid('too-many-lines'));
    assert.deepEqual(priceOrder(basket([{ slug: 'fund-a', amountPence: 100 }], true, { currency: 'USD' }), READY, CATALOGUE), invalid('unsupported-currency'));
    assert.equal(priceOrder(basket([{ slug: 'fund-a', amountPence: 100 }], true, { currency: 'GBP' }), READY, CATALOGUE).ok, true);
  });

  it('fails closed, naming the missing settings only', () => {
    assert.deepEqual(missingSettings(READY), []);
    assert.deepEqual(missingSettings({ onlinePayment: false, minimumGiftGbp: null, donorContributionPercent: null }), [
      'onlinePayment',
      'minimumGiftGbp',
      'donorContributionPercent',
    ]);
    for (const bad of [undefined, 0, -1, 100, 2.345, Number.NaN, '2']) assert.deepEqual(missingSettings({ ...READY, donorContributionPercent: bad }), ['donorContributionPercent'], String(bad));
    assert.deepEqual(priceOrder(basket([{ slug: 'no-code', amountPence: 100 }, { slug: 'fund-a', amountPence: 100 }]), READY, CATALOGUE), {
      ok: false,
      reason: 'not-ready',
      missing: ['fundCode:no-code'],
    });
  });

  it('prices every fund in the real repository, and refuses each one once online payment is off', () => {
    const settings = { onlinePayment: checkout.onlinePayment, minimumGiftGbp: checkout.minimumGiftGbp, donorContributionPercent: checkout.donorContributionPercent };
    for (const fund of funds.funds) {
      const lines = basket([{ slug: fund.slug, amountPence: 2100 }]);
      assert.equal(priceOrder(lines, settings, funds).ok, true, fund.slug);
      const r = priceOrder(lines, { ...settings, onlinePayment: false }, funds);
      assert.equal(r.ok, false, fund.slug);
      assert.equal(r.reason, 'not-ready', fund.slug);
      assert.deepEqual(r.missing, ['onlinePayment'], fund.slug);
    }
  });

  it('converts between pence and PayPal decimal strings without floating point', () => {
    assert.equal(penceToValue(1), '0.01');
    assert.equal(penceToValue(3570), '35.70');
    assert.equal(penceToValue(MAX_AMOUNT_PENCE), '999999.99');
    assert.equal(valueToPence('35.70'), 3570);
    assert.equal(valueToPence('35.7'), 3570);
    assert.equal(valueToPence('35'), 3500);
    for (const bad of ['35.701', '-1.00', '1e3', '', ' 1.00', 1.0, null]) assert.equal(valueToPence(bad), null, String(bad));
  });
});
