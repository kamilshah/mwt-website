# Gift Aid

| Field | Value |
|---|---|
| Status | Draft |
| Owner | Treasurer |
| Reviewers | CEO, Trustees, IT Director |
| Version | 0.3 |
| Last updated | 2026-12-01 |
| Depends on | constitution, 04-donation-and-payments |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Legal basis
HMRC requirements for declarations: Gift Aid adds **25p for every £1** donated (for example £20 becomes £25), reclaimed from UK Income Tax and/or Capital Gains Tax the donor has paid. A declaration can cover donations made in the **4 years before** the declaration and all future donations until cancelled. _(The declaration wording in §2 is confirmed, T-043.)_

## 2. Declaration wording
Confirmed by the Treasurer against HMRC's model declaration on 2026-12-02 (T-043):

> I want to Gift Aid my donation and any donations I make in the future or have made in the past 4 years to Mercy Welfare Trust (UK Registered Charity No. 1147907). I am a UK taxpayer and understand that if I pay less Income Tax and/or Capital Gains Tax than the amount of Gift Aid claimed on all my donations in that tax year it is my responsibility to pay any difference.
>
> Please tell us at info@mercywelfaretrust.com if you want to cancel this declaration, change your name or home address, or no longer pay sufficient tax. If you pay higher or additional rate tax, you can claim further relief through your Self Assessment tax return or by asking HMRC to adjust your tax code.

**Implemented:** `/gift-aid-form/` shows the rules above and a Gift Aid estimator (`lib/calculators.ts`: 25p per £1, rounded to the penny).

**Online declaration form (T-042, prototype):** `components/forms/GiftAidForm.tsx` posts to `functions/api/gift-aid.ts`. The wording above is copied verbatim into `lib/giftaid/declaration.ts` (`DECLARATION_VERSION` 05-v0.2); a unit test fails if the two drift apart. The form is shown only when the GitHub variable `GIFTAID_FORM_ENABLED` is `true` and Turnstile is set up; otherwise the page says "coming soon". The Treasurer confirmed the wording against HMRC's model declaration on 2026-12-02 (T-043). Setup: `docs/GIFT-AID-SETUP.md`.

## 3. Form fields
Validation is shared by the browser and the server (`lib/giftaid/validate.ts`); lengths follow HMRC's Gift Aid schedule. Error messages are fixed and never repeat what the donor typed.

| Field | Required | Validation | Stored? | Notes |
|---|---|---|---|---|
| Title | No | Mr, Mrs, Miss, Ms, Dr | Sheet | |
| First name / Surname | Yes | letters, spaces, hyphens, apostrophes; 35 characters each | Sheet | |
| House name or number | Yes | 40 characters | Sheet | HMRC schedule column |
| Street / Town or city | Yes | 100 / 60 characters | Sheet | |
| Postcode | Yes | UK format, normalised to upper case | Sheet | UK addresses only in the prototype; overseas donors email us |
| Email | Yes | email format | Sheet | for the confirmation |
| Phone | Not collected | | | |
| Declaration checkbox | Yes | explicit tick | wording version in the Sheet | label is the §2 wording |
| Date | auto | server time, shown in UK time | Sheet (Received) | |
| Reference | auto | `GA-` and 8 hex characters | Sheet | shown to the donor |

Addresses and postcodes are never shown on the website, logged, sent to analytics or included in builds. They do appear in the two confirmation emails (§4).

Online checkout (`03` REQ-PAY-001, owner, 2026-12-02; built, T-110, and off with online payment): the same fields and wording are shown in checkout, before payment. Once the payment is verified, the declaration is saved in the same Sheet, once, with the donation's PayPal reference, so the claim can be matched. An unpaid checkout saves none. A repeat donor with the same name, address and email keeps their active declaration; if any of those differs, the new one is saved (owner, 2026-12-28, DD-4). Rules: `docs/DONATION-WORKFLOW.md`.

## 4. Storage and access
Decided 2026-12-01 (owner):
- **Storage system:** a private Google Sheet, "Gift Aid declarations", in the charity's Google Workspace, owned by the info@ account. Its Apps Script (`integrations/google-sheet/GiftAid.gs`) receives one HMAC-signed request per declaration from the website, refuses unsigned or stale requests (over 5 minutes) and stores text so it can't run as a formula. The website has no other access to Google Drive.
- **Encryption:** HTTPS in transit (browser to Cloudflare, Cloudflare to Google); Google Workspace encrypts at rest.
- **Who can access:** the Treasurer (Editor) and the info@ owner account. General access: Restricted.
- **Audit log:** Google Sheets version history records every change.
- **Order:** the declaration is saved to the Sheet first; nothing is emailed unless it was saved.
- **Emails** (Gmail API, sent as the info@ mailbox; `lib/giftaid/emailTemplate.ts`):
  - donor confirmation: §2 wording, their details including home address and postcode, date, reference, how to cancel, retention. Replies go to info@.
  - internal notice to the Gift Aid mailbox (Cloudflare setting `GIFTAID_NOTIFY_EMAIL`, never in code or on the site): the same details and the wording version. Replies go to the donor.
  - Both carry full details (owner's decision, 2026-12-01).
  - A declaration made at checkout sends the donor confirmation only, with the receipt (T-110).
- **Spam:** Turnstile is required; the function refuses requests without it.

## 5. Retention and deletion
**Decided, not yet in force (owner, 2026-12-06, #120):** Gift Aid declarations with their evidence, and donation records, are to be kept for **six years**. The Treasurer and trustees must first validate the period against HMRC and other legal requirements. Until that is recorded, the four-year rule below is what the script does and what the website says. Don't change `GiftAid.gs`, switch on deletion or alter public wording before then (T-056, T-057, #177).

**As built today (four years):**
Gift Aid records are kept for **4 years from the donor's last donation**, then deleted. Owner: Treasurer. "Last donation date" is kept automatically (T-049, decided 2026-12-02): offline donations are entered in the Sheet's "Donations" tab (online ones are added by the donations workflow's signed, idempotent feed, T-088, `docs/DONATION-WORKFLOW.md`; built, not yet deployed), and a daily Apps Script job (`matchDonations` in `integrations/google-sheet/GiftAid.gs`) matches each to one active declaration by exact rules (the same email, or the same surname and postcode), records the reference and moves the date forward. No AI is used and no data leaves the Sheet. Unmatched or ambiguous donations are highlighted and counted in a weekly email (counts only). Mechanism (decided 2026-12-01): on the 1st of each month `flagForReview` marks rows whose "Last donation date" (or, if blank, the declaration date) is over 4 years ago as "Review: over 4 years", highlights them, and emails the Treasurer a count only. The script never deletes; the Treasurer reviews and deletes each row. Donor names, emails and home addresses stored with online donations in the Donations tab (`03` REQ-PAY-001, planned) follow the same 4-year rule from the donor's last donation and the same review (owner, 2026-12-02). Copies in the two mailboxes follow the same period: `[TBD]` mailbox clean-up.

## 6. HMRC claim export
Format: HMRC's Charities Online Gift Aid schedule spreadsheet (Treasurer, 2026-12-02). Built (T-047): `exportGiftAidClaim` in `integrations/google-sheet/GiftAid.gs`, run by the Treasurer from the Sheet's **Gift Aid → Prepare HMRC claim** menu. It copies Gift Aid donations from the Donations tab that are matched to an active declaration (T-049) and not yet claimed into a new tab "HMRC claim <date>" with HMRC's schedule columns (Item, Title ≤4, First name ≤35, Last name ≤35, House name or number ≤40, Postcode, Aggregated donations, Sponsored event, Donation date DD/MM/YY, Amount to 2 decimal places; at most 1,000 rows) and marks each donation "Claimed in" that tab. Donations with missing details, dated in the future, or more than 4 years before the declaration are counted and left out. Nothing leaves the Sheet; the Treasurer copies the rows into HMRC's spreadsheet. `[TBD – Treasurer]`: check the columns against HMRC's current template before the first claim; claim frequency; retention of claim tabs (same 4-year rule as §5 unless HMRC requires longer).

## 7. Cancellation and changes
Donors email info@mercywelfaretrust.com to cancel or to update their name or home address. Process owner: Treasurer. In the Sheet, set Status to "Cancelled" or correct the details, and note the date.

## 8. Privacy and consent
Link to `/privacy-policy` (draft in `02-content-migration.md` §5a). Analytics must not receive any field above; addresses and postcodes are collected for HMRC only and are never displayed on the website, logged or included in builds; they appear only in the Sheet and the two confirmation emails (§4). The privacy policy's "Where it is stored" wording was approved by the CEO on 2026-12-02 (constitution §5, T-044). The later donation-era changes are T-057 (#177).

## 9. Test cases
`tests/unit/giftaid.test.mjs` (wording matches §2, validation, Sheet-first flow, both emails, escaping, no personal data in logs, Apps Script signing and the 4-year review) and `components/forms/GiftAidForm.test.tsx` (form behaviour). See `10-test-plan.md`.
