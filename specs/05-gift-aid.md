# Gift Aid

| Field | Value |
|---|---|
| Status | Draft |
| Owner | Treasurer |
| Reviewers | CEO, Trustees, IT Director |
| Version | 0.2 |
| Last updated | 2026-12-01 |
| Depends on | constitution, 04-donation-and-payments |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Legal basis
HMRC requirements for declarations: Gift Aid adds **25p for every £1** donated (for example £20 becomes £25), reclaimed from UK Income Tax and/or Capital Gains Tax the donor has paid. A declaration can cover donations made in the **4 years before** the declaration and all future donations until cancelled. _(Confirm wording against current HMRC guidance.)_

## 2. Declaration wording
Draft (Treasurer to check against HMRC's current model declaration before use):

> I want to Gift Aid my donation and any donations I make in the future or have made in the past 4 years to Mercy Welfare Trust (UK Registered Charity No. 1147907). I am a UK taxpayer and understand that if I pay less Income Tax and/or Capital Gains Tax than the amount of Gift Aid claimed on all my donations in that tax year it is my responsibility to pay any difference.
>
> Please tell us at info@mercywelfaretrust.com if you want to cancel this declaration, change your name or home address, or no longer pay sufficient tax. If you pay higher or additional rate tax, you can claim further relief through your Self Assessment tax return or by asking HMRC to adjust your tax code.

**Implemented:** `/gift-aid-form/` shows the rules above and a Gift Aid estimator (`lib/calculators.ts`: 25p per £1, rounded to the penny). The online declaration form, its storage and HMRC export are **deferred**: the page says "coming soon" and collects nothing.

## 3. Form fields
| Field | Required | Validation | Stored? | Notes |
|---|---|---|---|---|
| Title | | | | |
| First name / Surname | | | | |
| Home address line / city | | | | collected, never displayed or logged |
| Postcode | | | | |
| Email / Phone | | | | |
| Declaration checkbox | Yes | | | |
| Date | auto | | | |

## 4. Storage and access
- Storage system: `[TBD]`
- Encryption at rest/in transit:
- Who can access (roles):
- Audit log:

## 5. Retention and deletion
Gift Aid records are kept for **4 years from the donor's last donation**, then deleted. Mechanism and owner for deletion: `[TBD]`

## 6. HMRC claim export
Format, frequency, owner.

## 7. Cancellation and changes
Donors email info@mercywelfaretrust.com to cancel or to update their name or home address. Process owner: `[TBD]`.

## 8. Privacy and consent
Link to `/privacy-policy` (draft in `02-content-migration.md` §5a). Analytics must not receive any field above; addresses and postcodes are collected for HMRC only and are never displayed, logged or included in builds.

## 9. Test cases
