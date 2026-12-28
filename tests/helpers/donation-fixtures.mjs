// T-087: synthetic catalogue and settings for the donation tests. The real content/funds.json has no fund codes
// yet (all null) and content/checkout.json has online payment off, so real order creation refuses; these fixtures
// stand in for approved Treasurer settings. The codes below are made up and never used outside tests.
import { priceOrder } from '../../lib/donation/pricing.ts';

export const CATALOGUE = {
  funds: [
    { slug: 'fund-a', name: 'Fund A', code: 'SYN-A' },
    { slug: 'fund-b', name: 'Fund B', code: 'SYN-B' },
  ],
};
export const READY_SETTINGS = { onlinePayment: true, minimumGiftGbp: 1, donorContributionPercent: 2 };
export const BASKET = [
  { slug: 'fund-a', amountPence: 2500 },
  { slug: 'fund-b', amountPence: 1000 },
];

/** £25 + £10 with the 2% contribution: £35.70. */
export function pricedFixture({ contribution = true } = {}) {
  const r = priceOrder({ lines: BASKET, contribution }, READY_SETTINGS, CATALOGUE);
  if (!r.ok) throw new Error('fixture did not price');
  return r.order;
}

let submissions = 0;
/** A page's random submission id: a new one each call. */
export const newSubmissionId = () => `${(++submissions).toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
