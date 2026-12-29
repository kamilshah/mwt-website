// T-087: synthetic catalogue and settings for the donation tests. The real content/checkout.json has
// online payment off, so real order creation refuses; these fixtures stand in for settings with it switched on. The codes below are made up and never used outside tests.
import { priceOrder } from '../../lib/donation/pricing.ts';
import { FORM_POSTCODE } from './privacy-samples.mjs';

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

/** What a line of a fund without a daily rate holds (T-111). */
export const NO_RATE = { dailyRatePence: null, days: null };

/** £25 + £10 with the 2% contribution: £35.70. */
export function pricedFixture({ contribution = true } = {}) {
  const r = priceOrder({ lines: BASKET, contribution }, READY_SETTINGS, CATALOGUE);
  if (!r.ok) throw new Error('fixture did not price');
  return r.order;
}

/** Exactly the fields checkout sends, holding plain tokens that pass the form's checks. The email is put together at runtime, and the postcode isn't a real one. */
export const DONOR = {
  title: 'Mr',
  firstName: 'Token-Alpha',
  surname: 'Token-Bravo',
  email: ['donor', 'example.org'].join('@'),
  phone: '999 999 999 999',
  houseNameOrNumber: 'Token-Charlie',
  street: 'Token-Delta',
  town: 'Token-Echo',
  postcode: FORM_POSTCODE,
  country: 'United Kingdom',
};

let submissions = 0;
/** A page's random submission id: a new one each call. */
export const newSubmissionId = () => `${(++submissions).toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;

/** A complete order request, as checkout sends it. `turnstileToken` is added by the test. */
export const checkoutBody = (over = {}) => ({
  lines: BASKET,
  contribution: true,
  submissionId: newSubmissionId(),
  donor: DONOR,
  giftAid: true,
  declaration: true,
  emailUpdates: true,
  noPost: false,
  ...over,
});
