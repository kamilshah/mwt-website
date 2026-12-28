// The charity's identity and public details for this website (T-070). The values live in content/charity.json
// (tenant data) and are checked when the site builds; this file only exposes them, with the same names as before,
// so components never hard-code the charity. Relative imports only: functions and Node tests load it (specs/01).
import data from '../content/charity.json' with { type: 'json' };
import { loadCharityConfig } from './tenant/config.ts';

export const CHARITY = loadCharityConfig(data);

const registration = CHARITY.registrations[0];
if (!registration) throw new Error('content/charity.json: this website shows a charity registration, so registrations needs one entry');

export const SITE_URL = CHARITY.website.url;
export const SITE_NAME = CHARITY.name;
/** The domain as shown to people (for example in the footer). */
export const SITE_DOMAIN = CHARITY.website.displayDomain;
export const SITE_TAGLINE = CHARITY.tagline ?? '';
export const CONTACT_EMAIL = CHARITY.contact.email;
/** How the registration is introduced, e.g. "UK Registered Charity". */
export const CHARITY_LABEL = registration.label;
export const CHARITY_NUMBER = registration.number;
/** The site's language, e.g. "en-GB". */
export const LOCALE = CHARITY.locale;
/** The same in Open Graph's form, e.g. "en_GB". */
export const OG_LOCALE = CHARITY.locale.replace('-', '_');
export const TITLE_TEMPLATE = CHARITY.website.titleTemplate;
export const DEFAULT_DESCRIPTION = CHARITY.website.defaultDescription;
/** Local copy of the charity logo. */
export const LOGO_PATH = CHARITY.logo.path;
export const LOGO_URL = `${SITE_URL}${LOGO_PATH}`;
export const LOGO_WIDTH = CHARITY.logo.width;
export const LOGO_HEIGHT = CHARITY.logo.height;
export const LOGO_ALT = CHARITY.logo.alt;
/** Logo display size at a given height, keeping the logo's aspect ratio (for next/image srcset). */
export function logoSize(height: number): { width: number; height: number } {
  return { width: Math.round((LOGO_WIDTH / LOGO_HEIGHT) * height), height };
}

/**
 * Bank transfer / standing order details, as published on the previous website (specs/00 and 01).
 * Publishing them was approved by the owner on 2026-12-01 (constitution decision log).
 */
const bank = CHARITY.bankTransfer;
if (!bank) throw new Error('content/charity.json: this website has a bank transfer page, so bankTransfer is required');
export const BANK_DETAILS = bank;

/** Colours for the charity's emails (T-085): required, because this website sends contact and receipt emails. */
const emailTheme = CHARITY.emailTheme;
if (!emailTheme) throw new Error('content/charity.json: this website sends emails, so emailTheme is required');
export const EMAIL_THEME = emailTheme;

/** Funds in the old site's "Donation" category; every other fund was listed under "Our Projects". */
export const DONATION_CATEGORY_SLUGS = CHARITY.funds.donationCategorySlugs;
