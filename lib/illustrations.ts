// T-048: which illustration (components/illustrations/Illustration.tsx) each page and fund uses.
// Kept as plain data so tests can check every route and fund has one. Funds with a photo in
// content/funds.json show the photo instead.

import type { IllustrationName } from '@/components/illustrations/Illustration';

/** Fixed routes, keyed by path. The home and About banners use photos instead (content/site-photos.json). */
export const PAGE_ILLUSTRATIONS: Record<string, IllustrationName> = {
  '/our-projects/': 'projects',
  '/our-projects/past/': 'houseHeart',
  '/donate/': 'donationBox',
  '/gift-aid-form/': 'giftAid',
  '/bank-transfer/': 'bank',
  '/contact-us/': 'envelope',
};

/** Editor-managed pages in content/pages/, keyed by slug. Others fall back to handsHeart. */
export const GUIDE_ILLUSTRATIONS: Record<string, IllustrationName> = {
  zakat: 'coinsScale',
  sadaqah: 'openHands',
  fidiyah: 'meal',
  kaffarah: 'meals',
  lillah: 'mosqueSunset',
  'ahlul-bayth-fund': 'handsHeart',
  'counselling-and-psychotherapy': 'conversation',
};

/** Funds in content/funds.json, keyed by slug. */
export const FUND_ILLUSTRATIONS: Record<string, IllustrationName> = {
  'ahlul-bayth-fund': 'handsHeart',
  'education-fund': 'books',
  fidya: 'meal',
  'general-donation': 'donationBox',
  'housing-project': 'houseSapling',
  'interest-money': 'coinsScale',
  kaffarah: 'meals',
  lillah: 'mosqueSunset',
  'madinah-project': 'mosqueSunset',
  'orphans-needy-children-fund': 'houseHeart',
  'ramadan-2027': 'lantern',
  sadaqah: 'openHands',
  zakat: 'coinsScale',
};

export const guideIllustration = (slug: string): IllustrationName => GUIDE_ILLUSTRATIONS[slug] ?? 'handsHeart';
export const fundIllustration = (slug: string): IllustrationName => FUND_ILLUSTRATIONS[slug] ?? 'handsHeart';
