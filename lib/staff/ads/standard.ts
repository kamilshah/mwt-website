// T-129: what every campaign made on the staff ads page shares. The sitelinks, callouts and general negative keywords are
// wording the Owner approved in integrations/google-ads/campaigns/ (#260). A change here needs the Owner's approval too.
import type { Campaign } from '../../../scripts/lib/ads-rules.mjs';
import { SITE_URL } from '../../site.ts';

/** Google's daily limit for the whole Ad Grants account, in US dollars. */
export const DAILY_LIMIT = 329;
export const CURRENCY = 'USD';

/**
 * Pages the ads may lead to. Each address works on today's website and on the new one. Left out: Fidyah and Kaffarah
 * (their rates and rulings need a scholar or the Owner first), Interest Money, Madinah Project, and pages that only one of the two sites has.
 */
export const PAGES = [
  { slug: 'zakat', name: 'Zakat', path: 'zakat' },
  { slug: 'sadaqah', name: 'Sadaqah', path: 'sadaqah' },
  { slug: 'lillah', name: 'Lillah', path: 'lillah' },
  { slug: 'general-donation', name: 'General Donation', path: 'general' },
  { slug: 'orphans-needy-children-fund', name: 'Orphans / Needy Children Fund', path: 'orphans' },
  { slug: 'education-fund', name: 'Education Fund', path: 'education' },
  { slug: 'ahlul-bayth-fund', name: 'Ahlul Bayt Fund', path: 'ahlul-bayt' },
] as const;
export const pageFor = (slug: string) => PAGES.find((p) => p.slug === slug);
export const pageUrl = (slug: string): string => `${SITE_URL}/product/${slug}`;

const NOT_FOR = ['jobs', 'vacancies', 'volunteer', 'salary', 'login', 'pdf', 'meaning', 'definition', 'wikipedia', 'images', 'quotes', 'apply', 'application', 'grants', 'loan', 'need help'];

export const STANDARD: Omit<Campaign, 'name' | 'budget' | 'adGroups'> = {
  bidding: { strategy: 'maximize-clicks' },
  searchPartners: false,
  languages: ['English'],
  locations: ['United Kingdom'],
  euPoliticalAds: false,
  negativeKeywords: NOT_FOR.map((text) => ({ text, match: 'phrase' })),
  sitelinks: [
    { text: 'Donate Online', description1: 'Give securely with PayPal', description2: 'Choose the cause you support', url: `${SITE_URL}/donate-2` },
    { text: 'Gift Aid Your Donation', description1: 'Boost your gift if you pay UK tax', description2: 'Complete a declaration online', url: `${SITE_URL}/gift-aid-form` },
    { text: 'About Our Charity', description1: 'Who we are and what we do', description2: 'Supporting vulnerable communities', url: `${SITE_URL}/about-us` },
    { text: 'Pay by Bank Transfer', description1: 'See our bank details', description2: 'Or set up a standing order', url: `${SITE_URL}/bank-transfer` },
  ],
  callouts: ['UK Registered Charity', 'Serving the Poor', 'Donate by Bank Transfer', 'Secure PayPal Donations', 'Gift Aid Available'],
};
