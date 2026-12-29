// T-085 (#142): the charity's identity and colours as its emails show them. Every email template takes the
// charity's name, website, registration line and colours from here, which reads content/charity.json through
// lib/site.ts, so no template hard-codes the charity (tests/unit/notification-sender.test.mjs checks).
// Only details already public on the website: never a postal address or another contact email.
// Relative imports only, so Node tests and the Pages Functions can load it.

import funds from '../../content/funds.json' with { type: 'json' };
import { CHARITY_LABEL, CHARITY_NUMBER, CONTACT_EMAIL, EMAIL_THEME, LOCALE, SITE_NAME, SITE_URL } from '../site.ts';

export type EmailBrand = {
  /** The charity's name, e.g. as the heading of an email. */
  readonly name: string;
  /** The canonical website origin, shown as text. */
  readonly url: string;
  /** The public contact address (the only address shown to people). */
  readonly contactEmail: string;
  /** The registration as written in footers, e.g. "<label> No. <number>". */
  readonly registration: string;
  /** "<name>, <registration>." — the last sentence of every footer. */
  readonly footerLine: string;
  readonly colours: typeof EMAIL_THEME;
};

export const EMAIL_BRAND: EmailBrand = {
  name: SITE_NAME,
  url: SITE_URL,
  contactEmail: CONTACT_EMAIL,
  registration: `${CHARITY_LABEL} No. ${CHARITY_NUMBER}`,
  footerLine: `${SITE_NAME}, ${CHARITY_LABEL} No. ${CHARITY_NUMBER}.`,
  colours: EMAIL_THEME,
};

/** This charity's side of a donation receipt (ReceiptCharity in lib/donation/receipt.ts, T-108). */
export const DONATION_RECEIPT = {
  brand: EMAIL_BRAND,
  locale: LOCALE,
  timeZone: 'Europe/London',
  paymentProvider: 'PayPal',
  fundNames: new Map(funds.funds.map((f): [string, string] => [f.slug, f.name])) as ReadonlyMap<string, string>,
};
