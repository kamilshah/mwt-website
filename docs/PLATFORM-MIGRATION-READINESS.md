# Platform migration readiness register

**Living document.** Update it in the same PR whenever a capability's interface, data, configuration or readiness changes. **Owner:** IT Director. **Last reviewed:** 2026-12-05 (Stage 2).

**Why it exists:** this website is the **reference implementation** (constitution §5; the owner's decisions Q-1 to Q-10 and B1–B7, 2026-12-05). Gift Aid, donations, contact and notifications are completed and proven here first, then extracted into the Charity Platform (kamilshah/Charity-platform) deliberately, without building anything twice. This register records, for each capability:
- where it stands;
- its contract;
- what is MWT-specific;
- what data exists and must **not** be assumed to move with the code.

**Where the decisions come from.** The owner's approved architecture decisions are **Q-1 to Q-10** (§6). They are recorded in the Charity Platform repository, which is the authoritative reference: [gap assessment §7](https://github.com/kamilshah/charity-platform/blob/main/docs/architecture/PLATFORM-GAP-ASSESSMENT.md), [ADR-019](https://github.com/kamilshah/charity-platform/blob/main/docs/adr/019-no-persistent-donor-data.md), [ADR-009](https://github.com/kamilshah/charity-platform/blob/main/docs/adr/009-charity-ai-credentials.md) and [Website Module §9](https://github.com/kamilshah/charity-platform/blob/main/docs/architecture/WEBSITE-MODULE.md). Charity-platform [PR #20](https://github.com/kamilshah/charity-platform/pull/20) merged that text into its `main` on 2026-12-05 (merge commit dd7fc9c).

**Status today:** the Charity Platform is **not deployed**, and MWT has **not** migrated. No capability below is above R1 in production, because this website has no production deployment yet.

**Binding decisions for this programme (owner, 2026-12-05),** consistent with Q-1 to Q-10:
- **B1:** MWT first, then extract.
- **B2:** the charity's own Google Drive is the permanent record system for donor, donation and Gift Aid records. **The platform keeps no donations database or permanent donor-data store.**
- **B3:** Donations use a storage adapter.
- **B4:** Gift Aid is independent of PayPal.
- **B5:** Gmail sending is reused behind a notification interface, with a separate sender identity per charity.
- **B6:** AI editing makes drafts only, and a person approves publication.
- **B7:** this website runs on its own until migration is tested and approved.

B1–B7 don't replace Q-1 to Q-10. Where the two differ in detail, Q-1 to Q-10 and the charity-platform documents apply (§6).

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
| Charity configuration (identity, logo, contact, bank details, "ways to give") | `content/charity.json`, `lib/tenant/config.ts`, `lib/site.ts` (T-070) | R1 (on the trial site since 2026-12-05, not in production, `specs/09` §2), close to R3 | Page copy in `app/**/page.tsx`; colours in `app/globals.css` | Colours to a validated theme (the platform's `TenantTheme`) |
| Spam protection (Turnstile) | `lib/contact/turnstile.ts`, `components/forms/TurnstileWidget.tsx` (T-045) | R1 | None | Owner sets the keys; prove on the trial site, then production |
| Contact | `functions/api/contact.ts`, `lib/contact/{validate,sheet,emailTemplate,environment}.ts`, `integrations/google-sheet/Code.gs` (T-011 to T-013) | R1 (email) / R1 (Sheet) | Email template wording and colour; the "verify" question | Owner activation (`specs/11` §5.4); templates read `content/charity.json`. Storage complies with Q-2 (§3.2) |
| Notifications (email) | `lib/contact/gmail.ts` (`sendWithGmail`), templates per capability | R1 | Templates (contact and Gift Aid) hard-code the charity | Wrap as a `NotificationSender` interface (§3.3); templates from configuration |
| Gift Aid | `functions/api/gift-aid.ts`, `lib/giftaid/*`, `integrations/google-sheet/GiftAid.gs` (T-042, T-047, T-049) | R1 | Declaration wording (`lib/giftaid/declaration.ts`, by design tenant data); Treasurer-specific steps | Activation and Treasurer validation (T-046, T-047); then R2 |
| Donations: basket and checkout UI | `lib/donation/{basket,donor,settings}.ts`, `components/donation/*` (T-051) | R1 (payment step shows bank transfer) | Fund list is data (`content/funds.json`); faith-specific fields (Zakat eligibility, nisab, daily rates) | Stage 4 |
| Donations: payment and recording | **Not built** (T-052 to T-056) | R0 | n/a | Stage 4: provider and store adapters (§3.5) |
| Monitoring and failure alerts | `functions/api/health.ts`, `lib/contact/opsEvent.ts`, `Code.gs` `checkOpsAlerts` (T-035) | R1 | None (the alert email names the form, not the charity) | Owner setup; prove with a forced failure on the trial site |
| CMS content model and rules | `lib/cms/*`, `components/cms/*` (T-061, T-062, T-066 and T-067 rules; ported from the platform's W-1) | R1 (code only). **Storage and editor paused by Q-8** (T-063 to T-067) | None (a test enforces this) | Extract with the Website Module. Meanwhile content is edited through pull requests (§3.7) |
| Apps Script deployment | `.github/workflows/deploy-apps-script.yml`, `scripts/apps-script-deploy.mjs` (T-039) | R1 | Script IDs are configuration | Owner setup (`docs/APPS-SCRIPT-DEPLOY.md`) |
| Security headers, privacy scan, secrets register | `public/_headers`, `scripts/privacy-scan.mjs`, `specs/09` §7 | R1 (checked in CI; not yet in production) | Allowed public email address | The platform has its own equivalents; reconcile, don't copy |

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
- **Q-2 (approved):** enquiries go by email to the charity's mailbox, with an optional copy in the charity's own Google Drive that the charity controls, and no central enquiry database. MWT's Sheet copy is that optional copy: it is off by default (`QUERIES_STORED`) and lives in MWT's Drive.
- **Migration:** MWT's existing queries stay in MWT's Sheet; the platform's Contact module points at the charity's own Drive.

### 3.3 Notifications
- **Interface today:** `sendWithGmail({ from, to, replyTo, subject, html, text }, env, fetch)`. It throws `GmailError(stage, status)` and never logs content.
- **Config:** `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` (the `gmail.send` scope only), `CONTACT_FROM_EMAIL` (the sender identity).
- **External:** Google OAuth and the Gmail API, on the charity's own Google Workspace.
- **Planned contract (Q-4 and B5; extract before donation receipts, Stage 4):** `NotificationSender.send(message)` with this Gmail adapter.
  - **Q-4 (approved):** at first the platform reuses this Google sign-in **code**, with a separate platform sending identity or domain inside MWT's Google account, as Google allows. Each charity connects its own account later. MWT keeps sending as itself. Whether other charities' donor emails may go through MWT's account is charity-platform question S-4 (open).
  - Templates stay with each capability: contact (`lib/contact/emailTemplate.ts`), Gift Aid (`lib/giftaid/emailTemplate.ts`), receipts (planned), and operational alerts (sent by Apps Script today).
- **Migration:** credentials **never move or get copied**; they are issued again for each connection. The templates' MWT wording becomes tenant data.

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
  2. **Q-1 and Q-7 (approved):** the records stay in the charity's Drive; MWT's historic Gift Aid records and evidence stay in its Google Workspace, with no bulk migration. ADR-019 is amended accordingly (charity-platform PR #20, merged).
  3. **Q-3 (approved):** complete and prove MWT's Gift Aid first, then extract it; work on real data stays subject to privacy, security and Treasurer approval.
  4. Retention: six years decided (owner, 2026-12-06, #120), four years built. The Treasurer and trustees must validate the period before it changes (`specs/05` §5).

### 3.5 Donations (planned for Stage 4: **not built**; contract proposed under Q-1, Q-5 and B3)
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
  - **Other:** `giftAid` (declared, declaration reference `GA-…`), `receiptSent`. A telephone number is **optional** (Q-1).
  - **Consent is a separate record (Q-1):** communication preferences and marketing consent are kept apart from the donation and the declaration, with the wording version and the time.
  - **Never stored:** card data. PayPal holds it.
- **Q-1 (approved) for MWT:**
  - the charity gets donor information by HTML email only;
  - after a verified payment, the donor gets an HTML confirmation and an **HTML** receipt. Q-1 asked for HTML and PDF; for MWT the owner dropped the PDF on 2026-12-06 (#126);
  - processing is temporary, with secure retries, and data is deleted after a successful transfer. For MWT it is held encrypted in Cloudflare D1 (OD-3, #150, 2026-12-23);
  - Drive must be connected and verified before online donations are switched on.
- **Q-5 (approved) for MWT:** the charity owns its PayPal account and credentials, with sandbox and live kept separate, in secure secret storage (Cloudflare secrets for MWT), never in the repository.
- **Live payments:** off unless `onlinePayment` is true **and** the separate live switch is set (`PAYPAL_MODE` and the owner's `PAYPAL_LIVE_APPROVED`, `specs/04` §3), with the owner's explicit written authorisation (Q-5, #129). Sandbox until then.
- **Migration:** the provider and store adapters are the extraction points; the platform supplies tenant configuration. The donor data stays in the charity's Drive (Q-1). **Q-6 (approved):** no bulk migration of historic PayPal transactions; each charity keeps access in its own PayPal account, and new donations use the standard record format.

### 3.6 Monitoring
- **Interface:** `GET` and `HEAD /api/health` → `{ status, contactForm, giftAidForm, failureAlerts }`, each `ready` or `not-configured`.
- **Failure events:** `reportFailure(kind, outcome, status, env, fetch)`, sending fixed fields only, with reference `E-xxxxxxxx`.
- **Alerts:** `checkOpsAlerts` in `Code.gs`.
- **Tests:** `tests/unit/health.test.mjs`, `tests/unit/ops-events.test.mjs`.
- **Migration:** generic. On the platform, events go to the platform's own monitoring instead of a charity's Sheet.

### 3.7 Charity configuration and CMS
- **Configuration:** `CharityConfig`, checked by `checkCharityConfig` and loaded by `loadCharityConfig` (`docs/TENANT-CONFIG.md`). Its fields follow the platform's site settings.
- **CMS code:** `lib/cms` (`checkPage`, `checkSiteSettings`, `buildSnapshot`, approval rules, claims check) is the platform's W-1 code, ported unchanged. The approval rules in `lib/cms/workflow.ts` encode "AI drafts only; a person approves".
- **Q-8 (approved):** the separate CMS infrastructure (R2, D1, Cloudflare Access; T-063 to T-067) is **paused**. MWT keeps prompt-driven editing: AI drafts, authorised people preview and approve publication, with change comparison, version history and rollback, designed for later extraction into the Website Module. MWT's launch is not delayed.
- **Interim editing (in place today):** AI-assisted changes arrive as pull requests; each gets a preview address; the pull request shows the change; git keeps the history; a person (the CEO) approves and merges; and production needs a separate, approved promotion (`specs/09` §2 and §3). Rollback is a Cloudflare rollback or a re-promotion. AI can't publish, as long as automatic merging stays off (`GATEKEEPER_MERGE_ENABLED` unset).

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
| Operational records | Contact queries (`Q-…`), Gift Aid declarations (`GA-…`), donations (`D-…`, PayPal order and capture IDs), failure events (`E-…`) | The **charity's Google Sheets**, in its Drive (Q-1, Q-2) | **No.** They stay in the charity's Drive; the platform's adapters point at them |
| Historical records | WordPress database and uploads; old Gift Aid paper records | WordPress backup; the charity's files | No. They stay with the charity under its retention policy (Q-6, Q-7) |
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

## 6. The owner's decisions Q-1 to Q-10 and what they mean for MWT
**Approved project-owner decisions (2026-12-05).** Source: [charity-platform gap assessment §7.1](https://github.com/kamilshah/charity-platform/blob/main/docs/architecture/PLATFORM-GAP-ASSESSMENT.md) and the ADR amendments it names, from charity-platform [PR #20](https://github.com/kamilshah/charity-platform/pull/20), merged into its `main` on 2026-12-05 (merge commit dd7fc9c). This table summarises them for MWT; the charity-platform text is authoritative. Checked against PR #20 at commit 7ea6139, which is the merged text. The charity-platform repository is private, so these links work only for people with access to it.

| Decision | Summary | What it means for MWT |
|---|---|---|
| Q-1 | Donor records: the charity's own Google Drive is the permanent store; no central donor database. HTML email to the charity; after verified payment, an HTML confirmation plus a receipt in both HTML and PDF to the donor; telephone optional; consent recorded separately; temporary processing with secure retries and deletion after transfer; Drive connected and verified before online donations | Donations (T-052 to T-058) follow it (§3.5), except that MWT's receipts are HTML only (#126). MWT's Sheets are already in its Drive |
| Q-2 | Enquiries: email to the charity's mailbox, optional copy in the charity's own Drive, no central enquiry database | MWT's Sheet copy complies (off by default, §3.2) |
| Q-3 | Gift Aid: complete and prove MWT's implementation first, then extract it; historic records stay in MWT's Google Workspace; real-data work needs privacy, security and Treasurer approval | T-046 and T-047 continue in MWT under Treasurer approval (§3.4) |
| Q-4 | Email: reuse MWT's Google sign-in code, with a separate platform sending identity inside MWT's Google account at first; charities connect their own accounts later | MWT keeps sending as itself; the notification interface is extracted (§3.3) |
| Q-5 | PayPal: each charity owns its account and credentials; set by authorised administrators, stored separately per charity, sandbox apart from live, in secure secrets storage; live payments need explicit approval | MWT's PayPal keys are Cloudflare secrets, sandbox and live separate; live only with approval (T-058) |
| Q-6 | No bulk migration of historic PayPal transactions; standard record format for new donations | Nothing to migrate from MWT (no online payments yet) |
| Q-7 | MWT's historic Gift Aid records stay in its Google Workspace; no bulk migration; reconciliation with Treasurer approval | No data leaves MWT's Workspace |
| Q-8 | Pause the duplicate CMS infrastructure (T-063 to T-067); keep prompt-driven editing with AI drafts and human approval, preview, comparison, history and rollback; design for extraction; don't delay launch | T-063 to T-067 paused (`specs/11`); interim editing through pull requests (§3.7) |
| Q-9 | W8 stays deferred until after MWT's migration, unless a critical dependency needs it sooner | No change to where MWT's Gift Aid and donate pages are served |
| Q-10 | ADR governance: keep the seven existing accepted ADRs as the baseline; incorporate ADR-020 into an existing ADR where it covers an established decision; a separate ADR only for genuinely new architecture; preserve decision history and avoid duplication and contradictions | Charity-platform only. MWT adds no conflicting ADRs |

**Documentation gaps (charity-platform):** the decisions above are on charity-platform's `main` (PR #20, merged 2026-12-05). Its follow-up questions S-1 to S-8 are still **open there** and are not decisions. Its gap assessment §7.5 lists three of its own documents still to be aligned.

**Unresolved technical details for MWT** (open questions, not decisions):
1. **Gift Aid script changes for donations (S-7): decided for MWT** (owner, 2026-12-06, #127). Additive changes to `GiftAid.gs` are allowed, such as recording PayPal donations (T-053). The existing columns, declarations, matching and claim rules, and their golden test cases, stay as they are. Each change is a reviewed PR with the Treasurer's review; deployment needs the Treasurer, then the owner (#135).
2. **Retries after a taken payment (Q-1):** MWT's functions finish in one request and hold nothing. A payment captured by PayPal but not yet written to the Sheet needs a short, encrypted holding place and a retry. **Decided 2026-12-23 (OD-3, #150):** encrypted Cloudflare D1; design in #189 and #194.
3. **Drive record format (S-3):** proposed in charity-platform as "shaped like MWT's Donations tab".
4. **Interim credential entry (Q-5):** MWT has no protected settings page, so the owner enters PayPal keys in Cloudflare directly until the platform's settings exist. Needs the owner's confirmation.
5. **Drive as an HMRC record:** ADR-019's open question for the Treasurer, with specialist confirmation.

## 7. Recommended extraction sequence
1. **Charity configuration and the CMS model:** already compatible (R3 close).
2. **Spam protection and shared security:** generic now. Extract once proven in MWT production (R2).
3. **Notifications:** introduce `NotificationSender` in MWT before receipts are built, then extract (Q-4).
4. **Contact:** extract under Q-2 (email, optional Drive copy).
5. **Gift Aid:** after Treasurer validation in MWT production (R2). Port the rules with the golden tests; the storage adapter points at each charity's Drive (Q-1, Q-3).
6. **Donations:** after PayPal has run in MWT production for at least one claim cycle. Extract the provider and store adapters; PayPal per charity (Q-5).
7. **Website templates and components:** with the platform's public-site service.
8. **MWT onto the platform (T-060):** after each capability is extracted and the migration is tested and approved. This website stays live until then (B7).

This order differs from charity-platform's revised sequence (gap assessment §7.2: Notification, Contact, Donation, Gift Aid), which puts donations before Gift Aid and is itself marked proposed there. Which comes first is to be settled at extraction.

## 8. Outstanding migration risks
- **Rules in Apps Script:** two copies of the Gift Aid rules could drift. Mitigation: port with the same golden tests, and retire one copy at extraction.
- **Retention not yet confirmed:** Gift Aid's 4-year rule versus HMRC's record-keeping period.
- **One Workspace account owns the Apps Scripts:** if that person leaves, the scripts and web apps stop. Mitigation: move ownership to a role account (owner action).
- **Personal data in URLs:** the forms send what visitors type only in a POST body. Since T-083, `tests/unit/url-privacy.test.mjs` and `tests/e2e/url-privacy.spec.mjs` check that no form value reaches a page address or request URL (`specs/08` §6).
- **No production evidence yet:** every capability is at R1 or below for production. The trial site was first deployed on 2026-12-05 (the PR #104 merge) but has no recorded smoke test, and a trial deployment is not production evidence. Extraction before R2 would move unproven code.
