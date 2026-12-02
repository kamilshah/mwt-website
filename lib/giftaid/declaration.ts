// Gift Aid declaration wording (T-042). Copied verbatim from specs/05-gift-aid.md §2; do not edit here.
// tests/unit/giftaid.test.mjs fails if this text and the spec drift apart.
// Status: confirmed by the Treasurer against HMRC's model declaration (2026-12-02, T-043).
// No imports except the public address, so Node can run it in tests and Cloudflare in the function.

import { CONTACT_EMAIL } from '../site.ts';

/** Bump when the wording changes, so each stored declaration records which wording the donor agreed to. */
export const DECLARATION_VERSION = '05-v0.2';

export const DECLARATION =
  'I want to Gift Aid my donation and any donations I make in the future or have made in the past 4 years to Mercy Welfare Trust (UK Registered Charity No. 1147907). I am a UK taxpayer and understand that if I pay less Income Tax and/or Capital Gains Tax than the amount of Gift Aid claimed on all my donations in that tax year it is my responsibility to pay any difference.';

export const DECLARATION_NOTES = `Please tell us at ${CONTACT_EMAIL} if you want to cancel this declaration, change your name or home address, or no longer pay sufficient tax. If you pay higher or additional rate tax, you can claim further relief through your Self Assessment tax return or by asking HMRC to adjust your tax code.`;

/** From specs/05-gift-aid.md §5 (also shown on /gift-aid-form/). */
export const RETENTION_NOTE = 'We keep Gift Aid records for 4 years from your last donation.';
