# Platform migration readiness register

**Living document.** Update it in the same PR whenever a capability's interface, data, configuration or readiness changes. **Owner:** IT Director. **Last reviewed:** 2026-12-05 (Stage 2).

**Why it exists:** this website is the **reference implementation** (constitution §5, decisions B1–B7, 2026-12-05). Gift Aid, donations, contact and notifications are completed and proven here first, then extracted into the Charity Platform (kamilshah/Charity-platform) deliberately, without building anything twice. This register records, for each capability:
- where it stands;
- its contract;
- what is MWT-specific;
- what data exists and must **not** be assumed to move with the code.

**Binding decisions (owner, 2026-12-05):**
- **B1:** MWT first, then extract.
- **B2:** the charity's own Google Drive is the permanent record system for donor, donation and Gift Aid records. **The platform keeps no donations database or permanent donor-data store.**
- **B3:** Donations use a storage adapter.
- **B4:** Gift Aid is independent of PayPal.
- **B5:** Gmail sending is reused behind a notification interface, with a separate sender identity per charity.
- **B6:** AI editing makes drafts only, and a person approves publication.
- **B7:** this website runs on its own until migration is tested and approved.

## 1. Readiness levels

| Level | Meaning |
|---|---|
| **R0** | Not built |
| **R1** | Built and tested in MWT, **not active** (needs owner setup) |
| **R2** | Active and proven in MWT production (evidence recorded in `specs/11` §5.4) |
| **R3** | Contract stable: interfaces and data documented below, MWT-specific values only in configuration or content, adapters in place |
| **R4** | Extracted into the Charity Platform and used by a second tenant or test tenant |
| **R5** | MWT itself running on the platform version |

## 2. Capability register

| Capability | Where in MWT | Level | MWT-specific parts still in code | Next step to the next level |
|---|---|---|---|---|
| Charity configuration (identity, logo, contact, bank details, "ways to give") | `content/charity.json`, `lib/tenant/config.ts`, `lib/site.ts` (T-070) | R2 (live on the trial site), close to R3 | Page copy in `app/**/page.tsx`; colours in `app/globals.css` | Colours to a validated theme (the platform's `TenantTheme`) |
| Spam protection (Turnstile) | `lib/contact/turnstile.ts`, `components/forms/TurnstileWidget.tsx` (T-045) | R1 | None | Owner sets the keys; prove on the trial site, then production |
| Contact | `functions/api/contact.ts`, `lib/contact/{validate,sheet,emailTemplate,environment}.ts`, `integrations/google-sheet/Code.gs` (T-011 to T-013) | R1 (email) / R1 (Sheet) | Email template wording and colour; the "verify" question | Owner activation (`specs/11` §5.4); templates read `content/charity.json` |
| Notifications (email) | `lib/contact/gmail.ts` (`sendWithGmail`), templates per capability | R1 | Templates (contact and Gift Aid) hard-code the charity | Wrap as a `NotificationSender` interface (§3.3); templates from configuration |
| Gift Aid | `functions/api/gift-aid.ts`, `lib/giftaid/*`, `integrations/google-sheet/GiftAid.gs` (T-042, T-047, T-049) | R1 | Declaration wording (`lib/giftaid/declaration.ts`, by design tenant data); Treasurer-specific steps | Activation and Treasurer validation (T-046, T-047); then R2 |
| Donations: basket and checkout UI | `lib/donation/{basket,donor,settings}.ts`, `components/donation/*` (T-051) | R1 (payment step shows bank transfer) | Fund list is data (`content/funds.json`); faith-specific fields (Zakat eligibility, nisab, daily rates) | Stage 4 |
| Donations: payment and recording | **Not built** (T-052 to T-056) | R0 | n/a | Stage 4: provider and store adapters (§3.5) |
| Monitoring and failure alerts | `functions/api/health.ts`, `lib/contact/opsEvent.ts`, `Code.gs` `checkOpsAlerts` (T-035) | R1 | None (the alert email names the form, not the charity) | Owner setup; prove with a forced failure on the trial site |
| CMS content model and rules | `lib/cms/*`, `components/cms/*` (T-061, T-062, T-066 and T-067 rules; ported from the platform's W-1) | R1 (no storage or editor yet) | None (a test enforces this) | See §6: Q-8 asks whether to continue T-063 to T-065 here |
| Apps Script deployment | `.github/workflows/deploy-apps-script.yml`, `scripts/apps-script-deploy.mjs` (T-039) | R1 | Script IDs are configuration | Owner setup (`docs/APPS-SCRIPT-DEPLOY.md`) |
| Security headers, privacy scan, secrets register | `public/_headers`, `scripts/privacy-scan.mjs`, `specs/09` §7 | R2 | Allowed public email address | The platform has its own equivalents; reconcile, don't copy |

## 3. Module contracts

Each contract lists only what exists, or what is **planned** and marked so. **Error rule for every public endpoint:**
- **Visitors** get fixed messages and a `code` (`verification`, `unavailable`) or field errors (422). No internal detail.
- **Logs** hold fixed labels and status codes only, never anything typed.

### 3.1 Spam protection
- **Interface:** `verifyTurnstile(secret, token, fetch, { action?, idempotencyKey? }) → { outcome: 'passed' | 'rejected' | 'unavailable' | 'misconfigured', reason }`, and `turnstileToken(input) → string | null`.
- **Config:** `TURNSTILE_SECRET_KEY` (server); `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (public, at build).
- **External:** Cloudflare Turnstile siteverify.
- **Security:** mandatory; one `action` per form; no IP address sent; the token and secret are never logged.
- **Tests:** `tests/unit/turnstile.test.mjs`, plus the handler and component tests.
- **Migration:** generic as it stands. The platform needs one widget per tenant hostname, or a widget listing all tenant hostnames.

### 3.2 Contact
- **Interface:** `POST /api/contact` (JSON or form-encoded) → 200 `{ ok, copySent? }` | 403 `code: verification` | 422 `errors` | 503 `code: unavailable` | 502.
- **Code:** `handleContact(request, env, fetch)`, `normaliseContact`, `validateContact`, `wantsCopy` (`lib/contact/validate.ts`).
- **Input:** title, name, email, subject (one of `SUBJECTS`), message, verify answer, `turnstileToken`, `sendCopy`.
- **Storage adapter:** `saveToSheet(record, env, fetch) → { saved, status, id }`.
  - **Mechanism:** an HMAC-signed POST to the charity's Apps Script (`Code.gs`). The record has fixed key order: title, name, email, subject, message, copyRequested, emailed.
  - **Reference:** `Q-xxxxxxxx`.
  - **Retention:** 12 months.
- **Config:** `CONTACT_TO_EMAIL`, `CONTACT_FROM_EMAIL`, the Gmail settings, `SHEETS_WEBHOOK_URL` and `SHEETS_WEBHOOK_SECRET`, `CONTACT_COPY_ENABLED`, `TURNSTILE_SECRET_KEY`.
- **Data model** (Queries tab): Received, Reference, Title, Name, Email, Subject, Message, Copy requested, Status (New or Done), Notes, Emailed.
- **Tests:** `tests/unit/contact-handler.test.mjs`, `tests/unit/queries-sheet.test.mjs`, `components/forms/ContactForm*.test.tsx`.
- **Migration:** **conflicts with platform decision W6** (email-only, no storage). See §6, Q-2.

### 3.3 Notifications
- **Interface today:** `sendWithGmail({ from, to, replyTo, subject, html, text }, env, fetch)`. It throws `GmailError(stage, status)` and never logs content.
- **Config:** `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` (the `gmail.send` scope only), `CONTACT_FROM_EMAIL` (the sender identity).
- **External:** Google OAuth and the Gmail API, on the charity's own Google Workspace.
- **Planned contract (B5; extract before donation receipts, Stage 4):** `NotificationSender.send(message)` with this Gmail adapter.
  - Each tenant has its **own** sender identity and Gmail credentials.
  - Templates stay with each capability: contact (`lib/contact/emailTemplate.ts`), Gift Aid (`lib/giftaid/emailTemplate.ts`), receipts (planned), and operational alerts (sent by Apps Script today).
- **Migration:** credentials are per charity and **never move**: each charity authorises its own mailbox on the platform. The templates' MWT wording becomes tenant data.

### 3.4 Gift Aid
- **Interface:** `POST /api/gift-aid` → 200 `{ ok, reference: 'GA-xxxxxxxx', confirmationSent }` | 403 | 422 | 503 | 502.
- **Code:** `handleGiftAid`, `normaliseGiftAid`, `validateGiftAid`, `normalisePostcode`, `declared` (`lib/giftaid/validate.ts`).
- **Storage adapter:** `saveDeclaration(record, env, fetch, now) → { saved, status, id }`, an HMAC-signed POST to the Gift Aid Apps Script (`GiftAid.gs`). **The Sheet is the record:** nothing is emailed unless it was saved.
- **Data model** (Declarations tab): Received, Reference, Title, First name, Surname, House name or number, Street, Town or city, Postcode, Email, Declaration wording, Last donation date, Status, Notes. It also records the declaration version (`DECLARATION_VERSION`).
- **Rules** (in `GiftAid.gs`, tested in Node through a sandbox):
  - **Matching** (`matchDonations`): exact rules only, the same email or the same surname and postcode. One match is recorded; none or several are highlighted.
  - **HMRC claim export** (`exportGiftAidClaim`): at most 1,000 rows; marks "Claimed in".
  - **Retention review** (`flagForReview`): flags after 4 years; never deletes automatically.
- **Independence from PayPal (B4):** matching reads the **Donations** tab, whatever the channel (bank, cash or, later, PayPal). It never calls a payment provider.
- **Tests:** `tests/unit/giftaid.test.mjs`, `tests/unit/giftaid-golden.test.mjs`, `components/forms/GiftAidForm.test.tsx`.
- **Migration considerations:**
  1. The rules are in Apps Script. The platform plans to port them as a library (its MVP-06) with these tests as the golden cases. Port the rules, not the data.
  2. B2 keeps the records in the charity's Drive, which **amends** the platform's ADR-019 (records in the mailbox). See §6.
  3. The 4-year retention needs the Treasurer to check it against HMRC's record-keeping period [verify] (`specs/05` §5).

### 3.5 Donations (planned for Stage 4: **not built**; contract proposed under B3)
- **Built today:**
  - basket maths: `toPence`, `parseAmount`, `totalPence`, `giftAidPence`, `coverFeePence`, `sanitiseBasket`;
  - donor details: `normaliseDonor`, `validateDonor`;
  - checkout settings: `CHECKOUT_SETTINGS` from `content/checkout.json`, Treasurer-owned, with `onlinePayment: false`.
- **Payment provider interface (planned):** `PaymentProvider`, with the PayPal Orders API adapter first:
  - `createOrder({ donationId, lines: [{ fundSlug, amountPence }], currency: 'GBP' }) → { orderId }`. The amounts are recalculated on the server from `content/funds.json` and checkout settings; the browser's totals are never trusted.
  - `captureOrder(orderId) → { captureId, status, amountPence, currency }`. Only a server-side capture with status `COMPLETED` and the expected amount and currency counts as paid.
  - `verifyWebhook(headers, rawBody) → boolean`, using PayPal's signature verification.
- **Donation store interface (planned):** `DonationStore`, with the Google Workspace adapter (a signed post to the Apps Script's **Donations** tab) first:
  - `record(donation) → { stored, duplicate }`;
  - **idempotent on the PayPal capture ID**, so a repeated capture or webhook is reported as a duplicate, never stored twice.
- **Donation record (planned):**
  - **IDs and payment:** `donationId` (`D-xxxxxxxx`), `createdAt`, `channel`, `provider`, `orderId`, `captureId` (both kept verbatim), `status` (created, captured, failed, refunded);
  - **Amounts:** `lines` (fund slug, fund code and amount in pence), `feePence`, `totalPence`, `currency`;
  - **Donor details:** stored **only in the charity's Drive**;
  - **Other:** `giftAid` (declared, declaration reference `GA-…`), `marketingOptIn`, `receiptSent`.
  - **Never stored:** card data. PayPal holds it.
- **Live payments:** off unless `onlinePayment` is true **and** a separate live-mode setting is set, with explicit written authorisation. Sandbox until then.
- **Migration:** the provider and store adapters are the extraction points. The platform supplies tenant configuration (its own PayPal app per charity, platform question Q-5). The donor data stays in the charity's Drive (B2).

### 3.6 Monitoring
- **Interface:** `GET` and `HEAD /api/health` → `{ status, contactForm, giftAidForm, failureAlerts }`, each `ready` or `not-configured`.
- **Failure events:** `reportFailure(kind, outcome, status, env, fetch)`, sending fixed fields only, with reference `E-xxxxxxxx`.
- **Alerts:** `checkOpsAlerts` in `Code.gs`.
- **Tests:** `tests/unit/health.test.mjs`, `tests/unit/ops-events.test.mjs`.
- **Migration:** generic. On the platform, events go to the platform's own monitoring instead of a charity's Sheet.

### 3.7 Charity configuration and CMS
- **Configuration:** `CharityConfig`, checked by `checkCharityConfig` and loaded by `loadCharityConfig` (`docs/TENANT-CONFIG.md`). Its fields follow the platform's site settings.
- **CMS:** `lib/cms` (`checkPage`, `checkSiteSettings`, `buildSnapshot`, approval rules, claims check) is the platform's W-1 code, ported unchanged. **B6** (AI makes drafts only; a person approves) is built into `lib/cms/workflow.ts`.

## 4. MWT-specific components (stay MWT's; become tenant data on the platform)
- **Content:** page copy, fund descriptions, photos and videos, religious guidance pages (protected content), the nisab figure job.
- **Configuration:** `content/charity.json`, `content/funds.json`, `content/checkout.json`, the Decap configuration.
- **Gift Aid wording:** the declaration wording and version (`lib/giftaid/declaration.ts`).
- **Email wording:** in the templates.
- **Accounts:** the Cloudflare projects (`mwt-website*`), the domain and DNS (IONOS today), the Google Workspace (mailbox, Sheets, Apps Scripts and their properties), and later the PayPal app.

## 5. Data and identifiers (migration inventory)
**Moving code never moves data. No data is migrated by this programme until a separate, approved data plan exists.**

| Kind | What | Where it lives | Moves to the platform? |
|---|---|---|---|
| Code | Everything in this repository | GitHub | Extracted deliberately, capability by capability (§7) |
| Configuration | Setting **names**, `content/*.json`, Cloudflare and GitHub settings | Repository (names), Cloudflare, GitHub | Re-created as the platform's tenant configuration; values re-entered by the owner |
| Content | Pages, funds, photos, CMS pages | Repository (`content/`, `public/`) | Imported as tenant content when the website migrates (T-060) |
| Operational records | Contact queries (`Q-…`), Gift Aid declarations (`GA-…`), donations (`D-…`, PayPal order and capture IDs), failure events (`E-…`) | The **charity's Google Sheets** (B2) | **No.** They stay in the charity's Drive; the platform's adapters point at them |
| Historical records | WordPress database and uploads; old Gift Aid paper records | WordPress backup; the charity's files | No. They are archived under the charity's retention policy |
| Credentials | Gmail OAuth, Turnstile, Apps Script secrets, PayPal (later), Cloudflare, clasp | Cloudflare, GitHub environments, Google | **Never moved or copied.** Issued again per tenant |

**Identifiers to preserve exactly:**

| Identifier | Format |
|---|---|
| Query reference | `Q-` + 8 hex |
| Declaration reference | `GA-` + 8 hex |
| Declaration version | `DECLARATION_VERSION` |
| Failure event | `E-` + 8 hex |
| Donation ID (planned) | `D-` + 8 hex |
| PayPal order and capture IDs | Verbatim |
| Funds | Slug and Treasurer fund code; campaigns are funds with an availability window, e.g. `ramadan-2027` |
| Timestamps | ISO / Sheet date-times, Europe/London display |
| Statuses | Query New or Done; declaration Status and "Last donation date"; donation "Matched declaration" and "Claimed in" |

**Audit history:** Google Sheets version history, the Ops events tab, Apps Script versions, and git history.

## 6. Open conflicts with the platform's questions (charity-platform repository, file docs/architecture/PLATFORM-GAP-ASSESSMENT.md, §6)
The answers to Q-1 to Q-10 aren't recorded in either repository. Decisions B1–B7 resolve or change several of them; **those that remain need recording in the platform repository**:

| Question | Effect of B1–B7 | Remaining action |
|---|---|---|
| Q-1 (donor data vs ADR-019) | **B2:** no platform donor database. That is consistent with ADR-019 point 1, but records live in the charity's **Google Drive (Sheets)**, not only its mailbox (ADR-019 points 3 and 4) | **Amend ADR-019** in the platform to name charity-owned Drive storage as the record system. This also bears on its open question O-1 (the donation-to-declaration audit trail): MWT's Sheets already link donations to declarations |
| Q-2 (contact records vs W6) | MWT stores queries in its own Sheet (T-011), which W6 doesn't allow on the platform | Decide: W6 stays (MWT's Sheet stays MWT's, outside the platform), or W6 is amended to allow charity-owned storage, consistent with B2 |
| Q-3 (Gift Aid freeze) | B1 has Gift Aid completed in MWT now | Record that the freeze applies to **platform** Gift Aid code only |
| Q-4 (email sending) | **B5:** the charity's own mailbox through Gmail | Resolved for MWT; record it for the platform |
| Q-5 (per-charity PayPal secrets) | Unchanged | Decide before extracting Donations |
| Q-6 (PayPal references to migrate) | Only references created after MWT goes live exist; they stay in MWT's Sheet (B2) | Confirm |
| Q-7 (historic declarations) | Stay in MWT's Sheet (B2); no migration | Confirm |
| Q-8 (MWT's own CMS, T-063 to T-067) | Not decided by B1–B7. B6 is already built into `lib/cms` | **Decide:** pause T-063 to T-065 (static content until migration) or continue |
| Q-9 (W8) | Unchanged | Keep deferred until the cutover plan |
| Q-10 (ADR set) | Unchanged | Platform-side decision |

## 7. Recommended extraction sequence
1. **Charity configuration and the CMS model:** already compatible (R3 close).
2. **Spam protection and shared security:** generic now. Extract once proven in MWT production (R2).
3. **Notifications:** introduce `NotificationSender` in MWT before receipts are built, then extract with per-tenant sender identities.
4. **Contact:** after Q-2 is decided.
5. **Gift Aid:** after Treasurer validation in MWT production (R2) and the ADR-019 amendment. Port the rules with the golden tests; the storage adapter points at each charity's Drive.
6. **Donations:** after PayPal has run in MWT production for at least one claim cycle. Extract the provider and store adapters; set up PayPal per tenant (Q-5).
7. **Website templates and components:** with the platform's public-site service.
8. **MWT onto the platform (T-060):** after each capability is extracted and the migration is tested and approved. This website stays live until then (B7).

## 8. Outstanding migration risks
- **Rules in Apps Script:** two copies of the Gift Aid rules could drift. Mitigation: port with the same golden tests, and retire one copy at extraction.
- **Retention not yet confirmed:** Gift Aid's 4-year rule versus HMRC's record-keeping period.
- **One Workspace account owns the Apps Scripts:** if that person leaves, the scripts and web apps stop. Mitigation: move ownership to a role account (owner action).
- **Contact storage:** the platform's W6 conflicts with MWT's Sheet (Q-2).
- **No production evidence yet:** every capability is at R1 or below for production. Extraction before R2 would move unproven code.
