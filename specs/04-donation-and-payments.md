# Donation and Payments

| Field | Value |
|---|---|
| Status | Draft |
| Owner | Treasurer |
| Reviewers | CEO, IT Director |
| Version | 0.1 |
| Last updated | YYYY-MM-DD |
| Depends on | constitution, 03-requirements |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Giving channels
| Channel | Purpose | Reference format | Receipt process |
|---|---|---|---|
| PayPal (website) | | | |
| Bank transfer / standing order (Santander UK) | | project name in reference | email `info@mercywelfaretrust.com` |
| JustGiving | `[campaign URLs]` | | |
| MuslimGiving | `[campaign URLs]` | | |

## 2. Canonical fund catalogue
| Fund | Slug | Fund code | Zakat-eligible? | Amount rules | Active dates / stock |
|---|---|---|---|---|---|
| Ahlul Bayth Fund | `[slug]` | `[code]` | | | |
| Education Fund | `[slug]` | `[code]` | | | |
| Fidya | `[slug]` | `[code]` | | | |
| General Donation | `[slug]` | `[code]` | | | |
| Interest Money | `[slug]` | `[code]` | | | |
| Kaffarah | `[slug]` | `[code]` | | | |
| Lillah | `[slug]` | `[code]` | | | |
| Madinah Project | `[slug]` | `[code]` | | | |
| Orphans / Needy Children Fund | `[slug]` | `[code]` | | | |
| Qurbani – 1 Part Cow | `[slug]` | `[code]` | | | |
| Qurbani – Goat / Sheep | `[slug]` | `[code]` | | | |
| Ramadan 2026 | `[slug]` | `[code]` | | | |
| Sadaqah | `[slug]` | `[code]` | | | |
| Zakat | `[slug]` | `[code]` | | | |

## 3. Donation flow
1. Selection → 2. Basket/express → 3. PayPal → 4. Confirmation (`/donate/thank-you`) → 5. Optional Gift Aid prompt.
- Error and cancel states:
- Recurring/standing-order handling:

## 4. Campaign lifecycle
Start/end dates, what happens when a campaign expires or is out of stock, archive behaviour.

## 5. 100% donation policy handling
Wording, link placement, excess-fund reallocation notice.

## 6. Reconciliation and reporting
- CSV columns: date, channel, fund code, amount, Gift Aid flag, reference (no donor PII)
- Frequency and owner:

## 7. Open questions
