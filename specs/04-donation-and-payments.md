# Donation and Payments

| Field | Value |
|---|---|
| Status | Draft |
| Owner | Treasurer |
| Reviewers | CEO, IT Director |
| Version | 0.2 |
| Last updated | 2026-12-01 |
| Depends on | constitution, 03-requirements |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Giving channels
Online checkout was designed with the owner on 2026-12-02 (`03` REQ-PAY-001) and is **built, and switched on for the sandbox trial only** (T-051 to T-058, T-109), apart from the `/donate/thank-you` page (T-055) and refunds (#178). The sandbox trial (#201) comes next. Nothing goes live until the Treasurer supplies the PayPal keys and amounts (T-058). JustGiving and MuslimGiving stay deferred.

| Channel | Purpose | Reference format | Receipt process |
|---|---|---|---|
| PayPal (website) | One-off online gifts to one or more funds (basket); PayPal or card, and Apple Pay once switched on (T-133) (owner, 2026-12-02, REQ-PAY-001; built, and switched on for the sandbox trial only, T-109) | PayPal capture ID, recorded per fund line in the Donations tab | charity receipt email from its own connected account (§3) plus PayPal's own receipt |
| Bank transfer / standing order (Santander UK) | One-off or monthly giving | fund name as the reference (Treasurer, 2026-12-02); account details on `/bank-transfer/` (`lib/site.ts` `BANK_DETAILS`, approved 2026-12-01) | email `info@mercywelfaretrust.com` |
| JustGiving | `[TBD – deferred: campaign URLs]` | `[TBD]` | `[TBD]` |
| MuslimGiving | `[TBD – deferred: campaign URLs]` | `[TBD]` | `[TBD]` |

## 2. Canonical fund catalogue
The 13 canonical funds: `content/funds.json` is the authoritative catalogue and all 13 funds in it are current (owner for the Treasurer, 2026-12-06). Slugs follow the existing `/product/<slug>` URLs. Qurbani items are removed. **Fund codes** (owner for the Treasurer, 2026-12-28, [#150](https://github.com/kamilshah/mwt-website/issues/150#issuecomment-8165162112)): `F01` to `F13` were given in alphabetical order. A new fund takes the next number when it is created, wherever its name falls in the alphabet. The number is written in `content/funds.json` with the new fund, through a pull request the Treasurer reviews; the site never works it out while running, so codes can't shift. `tests/unit/funds.test.mjs` fails, and names the next number, if a code is missing, skipped, used twice, moved to another fund or taken from a removed one. Don't change a code or give it to another fund: past donations are recorded with it. Zakat eligibility marked `[TBD]` needs Treasurer/scholarly confirmation. No donor data, addresses or postcodes belong in this table.

| Fund | Slug | Fund code | Zakat-eligible? | Amount rules | Active dates / stock |
|---|---|---|---|---|---|
| Ahlul Bayt Fund | `ahlul-bayth-fund` | `F01` | No (Ahlul Bayt / Syed families cannot receive Zakat) | Any amount; one-off or monthly | Ongoing |
| Education Fund | `education-fund` | `F02` | No (Treasurer, 2026-12-02) | Any amount | Ongoing |
| Fidyah | `fidya` | `F03` | `[TBD]` | £7 per day (£210 for 30 days) | Ongoing |
| General Donation | `general-donation` | `F04` | Yes (Treasurer, 2026-12-02) | Any amount | Ongoing |
| Housing Project | `housing-project` | `F05` | `[TBD]` | `[TBD]` | Ongoing |
| Interest Money | `interest-money` | `F06` | No (separate fund; non-religious causes only) | Any amount | Ongoing |
| Kaffarah | `kaffarah` | `F07` | `[TBD]` | £7 per day (confirmed by the Treasurer, 2026-12-02; the guide is hidden pending a scholar's check) | Ongoing |
| Lillah | `lillah` | `F08` | No (Treasurer, 2026-12-02) | Any amount | Ongoing |
| Madinah Project | `madinah-project` | `F09` | Yes (one-off, recurring, Sadaqah or Zakat) | Any amount | Ongoing |
| Orphans / Needy Children Fund | `orphans-needy-children-fund` | `F10` | Yes (Treasurer, 2026-12-02) | Any amount | Ongoing |
| Ramadan 2027 | `ramadan-2027` | `F11` | Yes (Treasurer, 2026-12-02) | `[TBD]` | Seasonal: Ramadan 2027 (dates `[TBD]`) |
| Sadaqah | `sadaqah` | `F12` | `[TBD]` | Any amount | Ongoing |
| Zakat | `zakat` | `F13` | Yes | 2.5% of qualifying wealth above nisab (see `02` §4) | Ongoing |

Legacy product slugs `fidya-6-day` and `kaffarah-6-day` redirect to `fidya` and `kaffarah` (`08` §2).

**In code:** the single source of truth is `content/funds.json`, read by the app through `lib/content/catalog.ts`. Unconfirmed Zakat eligibility stays `null` (shown as "To be confirmed"). `tests/unit/funds.test.mjs` checks the 13 names, unique slugs, no Qurbani, Fidyah (£210 for 30 days) and Kaffarah at £7/day, the dated nisab, and the approved fund codes.

## 3. Donation flow
Decided owner, 2026-12-02 (`03` REQ-PAY-001; steps 1–3 built in T-051 and T-104; what is built of the rest is said below). The Treasurer's settings are in `content/checkout.json`. The suggested amounts are not supplied yet, so they are `null`. The online payment switch is `true` for the sandbox trial only (owner, 2026-12-29, #201; T-109). The minimum gift is **£7** (owner for the Treasurer, 2026-12-28). It is checked for each fund's amount, not the basket total, and not for Fidyah or Kaffarah, which are priced by the day:
1. Selection: amount buttons (figures `[TBD – Treasurer]`) or "Other"; Fidyah and Kaffarah by the £7-per-day calculator.
2. Basket: several funds, kept in the browser (fund slug and amount only).
3. Checkout (`/donate/basket/`): optional title, name, email and home address with country (all required, owner 2026-12-02), optional phone number (owner 2026-12-06), unticked email marketing opt-in, unticked "no post" opt-out (updates and appeals by post otherwise), optional Gift Aid declaration (`05` §2–§3), 2% contribution box ticked by default. The next step shows the contribution and total from the server beside the PayPal and card buttons (owner 2026-12-06, #131; built, T-104, and hidden while online payment is off).
4. Server: amounts recalculated from `content/funds.json`, PayPal order created, captured and verified; one row per fund line written to the Donations tab; HTML receipt emailed from the charity's own connected account through `NotificationSender` (#126; built, T-088 and T-089).
   - Order creation, capture and verification are built (T-087, #161; `docs/DONATION-WORKFLOW.md`) and connected to the ledger and the encrypted store (T-106). They stay off until their settings exist. The optional donor contribution is `donorContributionPercent` (2%, owner decision 2026-12-06, #131 and #161; Treasurer to review), worked out on the server and never described as PayPal's fee. Sandbox by default; live only with `PAYPAL_MODE=live` and the owner's `PAYPAL_LIVE_APPROVED=true` (#129).
5. Confirmation: the basket page itself says the donation is paid, with the funds and amounts (T-104). A separate `/donate/thank-you` page is planned (T-055).
- **Live payments need two independent switches (owner, 2026-12-06, #129).** Sandbox is the default. The live PayPal API is used only when all of these hold; any other combination is a configuration error and no PayPal call is made, with the one exception below for checking earlier payments:
  - online payment is on: `onlinePayment` is `true` in `content/checkout.json`, changed only through a pull request the Treasurer reviews;
    - **For the sandbox trial (owner, 2026-12-29, #201; T-109)** it is `true`. The switch is the same for every copy of the site, so what keeps the others safe is that only the trial project gets PayPal settings. A site without them answers 503, and its basket page takes no payment and offers bank transfer. It goes back to `false` when the trial ends, and before any build is promoted to production unless live payments are approved;
  - live mode is on: the Cloudflare **Production** settings `PAYPAL_MODE` is `live` **and** `PAYPAL_LIVE_APPROVED` is `true`. Only the owner sets the second, by hand, after isolated sandbox trial testing has been completed successfully and the owner has then separately recorded the approval. No developer, AI agent, CI job, deployment or the Treasurer sets it (`09` §7).
  - Sandbox and live credentials are separate and never mixed: a credential PayPal refuses for the chosen mode stops the payment, and nothing falls back to the other mode.
  - **Switching online payment off stops new payments, not the checking of earlier ones (owner, 2026-12-28, #161).** While `onlinePayment` is not `true`, no PayPal order is created and no payment is captured. Read-only calls that settle an earlier payment are still allowed: verifying a PayPal webhook's signature and looking up an existing order. They can't take money, and the mode settings above must still be valid.
- **Apple Pay (owner, 2027-01-01; T-133; built, switched off).** Apple Pay goes through PayPal, for the same order. The server's price, capture check, records, Gift Aid declaration and receipt don't change. The button shows only in a browser with Apple Pay (Safari, and browsers on an iPhone that offer it), beside PayPal's own buttons.
  - **The switch** is the Cloudflare setting `PAYPAL_APPLE_PAY`, separate for the trial and live sites. Only the owner sets it, and only exactly `on` turns it on. It doesn't replace the two live switches above: Apple Pay is never live unless PayPal is.
  - **Before it is on for live gifts:** the sandbox test passes, PayPal has enabled Apple Pay on the charity's account and registered the domain, and Apple has approved the charity to take donations ([Apple's rules](https://developer.apple.com/apple-pay/nonprofits), read 2027-01-01), or has confirmed in writing that going through PayPal makes that unnecessary. Steps: `docs/APPLE-PAY-SETUP.md`.
- Cancel: the basket is kept and the donor returns to checkout. Errors: a plain message with info@mercywelfaretrust.com; nothing is recorded as paid.
- Recurring: no online subscriptions; monthly giving is by standing order (`/bank-transfer/`).
- Refunds and disputes: `[TBD – Treasurer]`.

## 4. Campaign lifecycle
Start/end dates, what happens when a campaign expires or is out of stock, archive behaviour.
- Seasonal funds (currently Ramadan 2027) are renamed or retired each season by the Treasurer and CEO; the previous season's slug redirects to the current one (`/product/ramadan-2026` → `/product/ramadan-2027`).
- Expiry rules: `[TBD]`.

## 5. 100% donation policy handling
Draft wording: `02-content-migration.md` §5a (`/100-donation-policy`). Link it from the footer, `/donate` and every fund page. The excess-fund reallocation notice ("we reserve the right to use excess funds where most needed") appears on the policy page and next to the donate button.

## 6. Reconciliation and reporting
- CSV columns: date, channel, fund code, amount, Gift Aid flag, reference (no donor PII)
- Online donations (built, switched on for the sandbox trial only, T-109): the private Donations tab also holds donor name, email, home address and country, email marketing consent, postal opt-out, fee covered and the PayPal capture ID (owner, 2026-12-02), and the phone number if given (owner, 2026-12-06). Retention: `05` §5; reports and exports drawn from it stay counts and totals only (REQ-REPORT-001).
- Frequency and owner:

## 7. Open questions
