# Plan and Tasks
<!-- cspell:words DMARC domainkey -->

| Field | Value |
|---|---|
| Status | Draft |
| Owner | IT Director |
| Reviewers | CEO |
| Version | 0.1 |
| Last updated | YYYY-MM-DD |
| Depends on | All other specs |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Milestones
| Milestone | Target date | Exit criteria |
|---|---|---|
| M1 Foundations | | repo, CI, guardrails, layout |
| M2 Content pages | | |
| M3 Donation and Gift Aid | | |
| M4 SEO, analytics, redirects | | |
| M5 UAT and launch | | |

## 2. Task template (one task = one agent-sized change)
```
ID: T-###
Title:
Spec refs: (file + section)
Depends on:
Files to create/change:
Acceptance criteria:
Tests to add/run:
Out of scope:
Definition of done: CI green, privacy scan clean, preview reviewed
```

## 3. Task list
| ID | Title | Spec refs | Depends on | Owner | Status |
|---|---|---|---|---|---|
| T-001 | Scaffold Next.js app, CI, privacy guardrails | constitution | | | Done |
| T-002 | Layout, header, footer | 07 | T-001 | | Done |
| T-010 | Write the Gift Aid storage user story and strategy (storage, access, retention, HMRC export) | 03 REQ-GA-STORE-001, 05 §3–§7 | | Treasurer | Done (2026-12-01; HMRC export still [TBD]) |
| T-042 | Online Gift Aid declaration form prototype: private Google Sheet, confirmation to the donor and the Gift Aid mailbox from info@ (Gmail API) | 03 REQ-GA-FORM-001, 05 | T-010 | IT Director | Done (2026-12-01; switched off until T-043 to T-046) |
| T-043 | Gift Aid wording check: Treasurer checks the declaration in 05 §2 against HMRC's current model declaration; if it changes, update 05 and `lib/giftaid/declaration.ts` together and bump `DECLARATION_VERSION` | 05 §2 | T-042 | Treasurer | Done (2026-12-02; wording confirmed by the Treasurer) |
| T-044 | Privacy policy: CEO approves the "Where it is stored" wording (Google Workspace Sheet, confirmation emails, Cloudflare hosting; draft in kamilshah/mwt-website#48) and it replaces the [To be confirmed] marker | 02 §5a, 05 §8 | T-042 | CEO | Done (2026-12-02; CEO approved; added to /privacy-policy/) |
| T-045 | Turnstile spam check: create the widget in Cloudflare (hostnames: preview and mercywelfaretrust.com); GitHub variable `TURNSTILE_SITE_KEY`, Cloudflare secret `TURNSTILE_SECRET_KEY` (also protects the contact form) | 05 §4, 09 §7 | | IT Director | Blocked (code done 2026-12-05: mandatory server-side Turnstile verification on the contact and Gift Aid forms, `docs/TURNSTILE-SETUP.md`; owner creates the widget and sets the keys, §5.4) |
| T-046 | Gift Aid form switch-on. **Code complete:** form and function (T-042), mandatory Turnstile (T-045), failure alerts (T-035). **Operational activation** (`docs/GIFT-AID-SETUP.md` steps 1–7): private Sheet shared with the Treasurer, Apps Script web app, Cloudflare `GIFTAID_SHEETS_WEBHOOK_URL` / `GIFTAID_SHEETS_WEBHOOK_SECRET` / `GIFTAID_NOTIFY_EMAIL`, Turnstile keys, rate limit on `/api/gift-aid`, then a test declaration on the trial site (and delete the test row). **Treasurer approval** of the operational process. **CEO switch-on** with `GIFTAID_FORM_ENABLED=true` | 05 §4, 09 §7 | T-043, T-044, T-045 | IT Director, Treasurer, CEO | Blocked (code complete; activation, Treasurer approval and CEO switch-on outstanding, §5.4) |
| T-047 | Gift Aid follow-ups: HMRC claim export (format, frequency, owner) and clearing Gift Aid emails from the two mailboxes after 4 years | 05 §5, §6 | T-046 | Treasurer | Blocked (claim export built 2026-12-02, see 05 §6; the Treasurer checks the columns against HMRC's template and sets the claim frequency; clearing old Gift Aid emails needs the mailbox owners) |
| T-049 | Automatic "last donation date": a "Donations" tab in the private Gift Aid Sheet for offline donations (online ones added by checkout, T-014); a daily Apps Script job matches each donation to a declaration by exact rules (same email, or surname + postcode), no AI and no data leaving Google; unmatched rows highlighted and counted in the weekly email | 05 §5 | T-046 | IT Director | Done (2026-12-02, kamilshah/mwt-website#63; goes live with the Gift Aid Sheet, T-046) |
| T-050 | Automatic nisab: a monthly job updates the silver nisab figure on the Zakat pages from a free UK silver price source (source to be approved by the owner) | 02 §4 | | IT Director | Done (2026-12-02; monthly pull request from workflow *Update nisab*, sources in 09 §3) |
| T-051 | Basket and checkout page: add funds from `/donate/` and fund pages, change or remove lines, amount buttons (hidden until figures approved) and "Other", name and email, marketing opt-in, Gift Aid fields, fee box with total by the button; no personal data in browser storage | 03 REQ-PAY-001, 04 §3 | T-037 | IT Director | Done (2026-12-02; `/donate/basket/`, because the old shop's `/basket` and `/checkout` keep redirecting; payment step shows bank transfer until T-052) |
| T-052 | PayPal server functions (Cloudflare): create order with amounts recalculated from `content/funds.json`, capture and verify; PayPal script and security policy on `/donate/basket/` only; sandbox first | 03 REQ-PAY-001, 09 §7 | T-051, T-058 sandbox keys | IT Director | Todo |
| T-053 | Record each verified capture in the Donations tab (signed request to Apps Script, one row per fund line, never twice for one capture) and save any Gift Aid declaration with its PayPal reference | 03 REQ-PAY-001, 05 §3–§5 | T-052, T-046 | IT Director, Treasurer | Todo |
| T-054 | Receipt email from Apps Script (info@ mailbox): funds, amounts, total, date, PayPal and Gift Aid references | 03 REQ-PAY-001 | T-053 | IT Director | Todo |
| T-055 | Thank-you, cancel and error states; e2e tests with PayPal mocked (no real payments in CI) | 03 REQ-PAY-001, 10 | T-052 | IT Director | Todo |
| T-056 | Retention: extend the monthly 4-year review to donor names, emails and home addresses in the Donations tab | 05 §5 | T-053 | IT Director, Treasurer | Todo |
| T-057 | Privacy policy: add PayPal as a processor, donor names, emails and home addresses kept with donations for 4 years, receipt emails, the email marketing opt-in and post about our work with an opt-out (legitimate interests) (CEO approval before go-live) | 02 §5a, 05 §8 | T-044 | CEO | Todo |
| T-058 | Treasurer inputs before go-live: PayPal REST app (sandbox, then live; keys as Cloudflare secrets, never in the repository), suggested amounts and minimum gift, processing-fee rate, fund codes (T-036), refunds and disputes process | 04 §1–§3 | | Treasurer | Todo |
| T-059 | Cut GitHub Actions minutes before the repository goes private: docs-only PRs skip the build, Lighthouse only when pages change, AI spell check only when spelling fails, cached Playwright browser, no duplicate workflows, gatekeeper after the last checks only, job time limits, monthly Dependabot | 09 §5 | | IT Director | Done (2026-12-02) |
| T-060 | **MWT first, then extraction (owner decisions Q-1 to Q-10 and B1–B7, 2026-12-05; `docs/PLATFORM-MIGRATION-READINESS.md` §6).** This website is the reference implementation: complete and prove Gift Aid, donations (PayPal), contact and notifications **here**, behind storage and provider adapters, with donor records in the charity's own Google Drive. Then extract the proven capabilities into the Charity Platform deliberately (`docs/PLATFORM-MIGRATION-READINESS.md`). Move this website onto the platform only after the migration is tested and approved. Until then this repository stays the live, independently deployable site; Decap CMS is retired only after cutover | constitution §5 (2026-12-05) | platform W-1 to W-10 | IT Director | In progress |
| T-061 | CMS content schemas and published-snapshot builder in `lib/cms/`, ported from the charity platform's Website Module (W-1), with the protected-content flag; pure code, no Cloudflare resources | 03 REQ-CMS-001, 06 §9 | T-060 | IT Director | Done (2026-12-05) |
| T-062 | CMS rendering components (templates and blocks) without next/link or next/image, so the platform's public site can reuse them; component tests | 03 REQ-CMS-001, 07 | T-061 | IT Director | Done (2026-12-05; `components/cms/CmsPage.tsx`) |
| T-063 | Pages Function that serves CMS pages from the published snapshot for paths with no static page; snapshot pointer and versions in R2 | 03 REQ-CMS-001, 09 | T-062; owner creates the R2 bucket | IT Director | Blocked (paused 2026-12-05 by owner decision Q-8: no R2 bucket for MWT; see the Q-8 note below the task list) |
| T-064 | Drafts and revisions in D1, and the editor API, behind Cloudflare Access (MWT Google Workspace accounts) | 03 REQ-CMS-001 | T-061; owner creates the D1 database and the Access application | IT Director | Blocked (paused 2026-12-05 by owner decision Q-8: no D1 or Cloudflare Access for MWT; see the Q-8 note below the task list) |
| T-065 | Editor screens: page list, block editor, draft preview with the same components | 03 REQ-CMS-001 | T-062, T-064 | IT Director | Blocked (paused 2026-12-05 by owner decision Q-8; see the Q-8 note below the task list) |
| T-066 | Publishing: approval rules (one authorised publisher; a second person for AI-written revisions; the named reviewer for protected content), audit record, rollback to an earlier snapshot | 03 REQ-CMS-001 | T-063, T-064 | IT Director, CEO | Blocked (paused 2026-12-05 by owner decision Q-8; approval rules built in `lib/cms/workflow.ts` and kept for extraction) |
| T-067 | AI assist (drafts only, through one provider adapter compatible with the platform's AI gateway; no access to protected content) and a deterministic claims check against approved facts | 03 REQ-CMS-001 | T-064, T-066; owner adds the AI key as a Cloudflare secret | IT Director | Blocked (paused 2026-12-05 by owner decision Q-8; claims check built in `lib/cms/claims.ts` and kept for extraction) |
| T-068 | Accessibility audit (2026-12-05): every sitemap page at desktop and phone widths with axe (all impacts, including best practice), keyboard focus, the menu by keyboard, and reflow at 320px. Fixed: Escape left focus on a hidden link (focus now returns to the Menu or dropdown button); no focus ring on videos; `/donate/` scrolled sideways at 320px. Not a site issue: the browser's built-in video controls draw their own focus ring | constitution §4, 10 | | IT Director | Done (2026-12-05) |
| T-069 | Accessibility follow-up to T-068 (review of PR #98): a focused video's ring is drawn around its frame on the page background, so its contrast never depends on the footage (WCAG 1.4.11, at least 3:1; 4.49:1 on the warm section), using `:focus-within` so it also stays while Tab is in the player's built-in controls. The reflow check also covers 375 and 768px | constitution §4, 10 | T-068 | IT Director | Done (2026-12-05) |
| T-011 | Save contact queries to a Google Sheet in a restricted Drive folder | 03 REQ-DATA-001 | approval of REQ-DATA-001; privacy policy update | IT Director | Done (2026-12-01; off until set up per docs/QUERIES-SHEET-SETUP.md; switching on also needs the privacy-policy update in §4, T-045 and the named owners in its "Responsibilities" section) |
| T-012 | "Email me a copy" option on the contact form | 03 REQ-CONTACT-002 | T-011; Turnstile and rate limiting live | IT Director | Done (2026-12-01; off until set up per docs/QUERIES-SHEET-SETUP.md; switching on also needs the privacy-policy update in §4, T-045 and the named owners in its "Responsibilities" section) |
| T-013 | Weekly summary email to the accounts team (script in the spreadsheet) | 03 REQ-REPORT-001 | T-011; recipients and day decided | Treasurer, IT Director | Done (2026-12-01; off until set up per docs/QUERIES-SHEET-SETUP.md; switching on also needs the privacy-policy update in §4, T-045 and the named owners in its "Responsibilities" section) |
| T-014 | **Umbrella only:** PayPal checkout, donation records and automatic receipts (designed with the owner 2026-12-02). All work is tracked in T-051 to T-058; this row has no work of its own | 03 REQ-PAY-001, 04 | T-010 | Treasurer, IT Director | In progress |
| T-020 | Per-PR quality report: Lighthouse CI budgets and page-weight comparison as a PR comment (dev dependency `@lhci/cli`) | 08 §7.1, constitution §4 | | IT Director | Done (2026-12-01) |
| T-021 | Accessibility checks with axe-core in the E2E tests (dev dependency `@axe-core/playwright`); "Which KPI?" line in the PR template | 08 §7.1, 10 §5 | | IT Director | Done (2026-12-01) |
| T-022 | `POST /api/event` function: allow-list, privacy checks, forward to PostHog EU without IP; production only | 08 §6.1–6.2 | | IT Director | Blocked (on hold since 2026-12-05, T-060: the platform uses Cloudflare Web Analytics instead of PostHog, subject to the T-026 privacy check) |
| T-023 | Browser events: page views, CTA impressions and clicks (CTR), fund views, outbound donate clicks, contact funnel, calculators, web vitals, 404s | 08 §6.2 | T-022 | IT Director | Blocked (on hold since 2026-12-05, T-060: the platform uses Cloudflare Web Analytics instead of PostHog, subject to the T-026 privacy check) |
| T-024 | PostHog dashboards for the KPIs in 08 §6.3, including CTR and the donate funnel | 08 §6.3 | T-023 | IT Director | Blocked (on hold since 2026-12-05, T-060: the platform uses Cloudflare Web Analytics instead of PostHog, subject to the T-026 privacy check) |
| T-025 | Enable Cloudflare Web Analytics (allow its script in the CSP) | 08 §6.1 | | IT Director | Todo |
| T-026 | Privacy policy update and PECR/GDPR check for analytics (processor: Cloudflare, for Cloudflare Web Analytics) before analytics go live | 08 §6.1, 02 §5a | | Treasurer, CEO | Todo |
| T-027 | Add the PostHog key to the production Cloudflare Pages project (`mwt-website`, Production environment): `POSTHOG_PROJECT_KEY` as an encrypted secret and `POSTHOG_HOST` = `https://eu.i.posthog.com`; confirm "Discard client IP data" is on in PostHog. Never on `mwt-website-preview`. The key is held by the owner until then, never in GitHub or chat | 08 §6.1 | Production project exists (§5.3); T-022 | Owner | Blocked (on hold since 2026-12-05, T-060: the platform uses Cloudflare Web Analytics instead of PostHog, subject to the T-026 privacy check) |
| T-030 | Spec sync and spec lint (`scripts/spec-lint.mjs` in `npm test`): specs, AGENTS.md, skills and docs must match the code | 01, 04, 06, 10, 11, constitution | | IT Director | Done (2026-12-01) |
| T-031 | AI review gives evidence-based findings, never blanket approval; AI dictionary suggestions off; gatekeeper auto-merge stays off | 09, AGENTS §8a | T-030 | IT Director | Done (2026-12-01) |
| T-032 | CI builds once per PR and reuses the build (e2e, preview, quality report); remove the duplicate Unit Tests workflow | 09 §5 | | IT Director | Done (2026-12-01; Unit Tests workflow removed by T-059) |
| T-033 | Dependabot for npm and GitHub Actions (weekly, grouped); pin all versions exactly | 09 §5 | | IT Director | Done (2026-12-01) |
| T-034 | Secrets audit: delete unused secrets; narrow the editor sign-in scope (GitHub App for one repository) | 09 §7 | | IT Director | Blocked (secrets register and leakage test done 2026-12-05, 09 §7; owner deletes the unused secrets, decides the "Review" rows and adds a production-only Cloudflare token, §5.4) |
| T-035 | Alerts for `/api/*` errors and an uptime monitor; failed-query count in the weekly report | 08 §7 | | IT Director | Blocked (code done 2026-12-05: `/api/health`, failure events and hourly alerts, runbook 09 §6; owner chooses the uptime monitor and alert recipients, redeploys the queries script and runs setup, §5.4) |
| T-036 | Clear the visitor-facing "[To be confirmed]" markers (amounts, Zakat eligibility, seasonal dates) | 04 §2 | Treasurer and CEO decisions | Treasurer, CEO | In progress |
| T-037 | One file per fund: summary, photos and description in `content/funds/<slug>.md`, edited in the website editor; codes, Zakat eligibility, amounts and rates stay in `content/funds.json` (Treasurer-reviewed PRs, owner decision 2026-12-02); editor sections for funds, home and About | 06 | T-030 | IT Director | Done |
| T-038 | AI agents: one provider configuration and one instruction file (AGENTS.md) ready for Gemini BAU; retire unused provider secrets | AGENTS §8a | T-031 | IT Director | Done (2026-12-01; delete the unused settings listed in the PR) |
| T-039 | Deploy the Apps Script with clasp from CI (versioned), so the live script matches `integrations/google-sheet/Code.gs` | 09 | | IT Director | Blocked (code done 2026-12-05: manual, approved workflow `.github/workflows/deploy-apps-script.yml`; owner creates the apps-script environment, credentials and IDs, `docs/APPS-SCRIPT-DEPLOY.md` §2) |
| T-040 | Remove the Google Drive preview channel (Cloudflare previews cover it) | 09 §1 | T-032 | IT Director | Done (2026-12-01; delete the `GDRIVE_*` secrets in GitHub) |
| T-041 | Tests: one layout, fail instead of skip in CI, counts derived from data (Lighthouse median of 3 runs: done in T-030) | 10 | T-032 | IT Director | Done (2026-12-01) |
| T-048 | Illustrations: original token-coloured SVG scenes for page banners and funds without photos, echoing the previous website's imagery | 07 §6 | | IT Director | Done (2026-12-01) |
| T-070 | Charity configuration: the charity's identity, contact details, logo, website metadata, bank details and "ways to give" funds move into `content/charity.json`, checked by `lib/tenant/config.ts`; shared components read them through `lib/site.ts` instead of hard-coding them. Every page's text, links, metadata and structured data are unchanged (`docs/TENANT-CONFIG.md`) | `docs/TENANT-CONFIG.md`, 01, 06 | | IT Director | Done (2026-12-05) |
| T-076 | CI reliability: the Turnstile form tests waited a fixed 5 ms for the widget's token, which failed on busy runners and kept *Build on Pass* red on `main` after #107 (#123). A shared fake widget (`tests/helpers/fake-turnstile.ts`) now records when it has handed over its token, and the contact, copy and Gift Aid form tests wait for that instead. No product code changed | 10 | T-045 | IT Director | Done (2026-12-06) |
| T-077 | Setup guides follow the credential-isolation rule (#124): `docs/GIFT-AID-SETUP.md`, `docs/GMAIL-SETUP.md`, `docs/QUERIES-SHEET-SETUP.md` and `docs/APPS-SCRIPT-DEPLOY.md` put the real Gmail and Sheet settings in Production only, and test against test copies with made-up details, never on a PR preview (`docs/CLOUDFLARE-CREDENTIALS.md` §4). How the trial site's test copies are set up is an owner decision (#132). Documentation and a docs test only | `docs/CLOUDFLARE-CREDENTIALS.md`, 09, 10 | T-034 | IT Director | Done (2026-12-06) |
| T-078 | CODEOWNERS covers the deploy guarantees (#125): `/tools/` (the pinned Wrangler every deploy installs), `/tests/scripts/` (workflow and credential guardrails), `/.npmrc`, `/wrangler.*` and `/next.config.ts` need the owner's review, and `tests/scripts/codeowners.test.mjs` keeps every entry. CODEOWNERS only takes effect once the owner turns on "Require review from Code Owners" in the `main` ruleset, so the task stays open until the owner applies §5.4 decision 9 (decided 2026-12-06, 09 §7) | 09 §7 | T-034 | IT Director, owner | Blocked (code done 2026-12-06: CODEOWNERS entries and their test; §5.4 decision 9 decided 2026-12-06; the owner applies the ruleset settings) |
| T-073 | Launch content-readiness report (#111): `npm run content:readiness` (`scripts/content-readiness.mjs`) lists every placeholder a visitor can see, by route, with the role that must supply or approve it (Treasurer for fund data, CEO for the privacy policy and page content, Treasurer and CEO for the Gift Aid form switch-on). Advisory only, not in `npm run check`; exact-count allow-list for the shared rendering code; prints no page text or personal data (`docs/CONTENT-READINESS.md`). Making items blocking needs a separate, owner-approved change | 01, 04, 10, §5.1 | T-036 | IT Director | Done (2026-12-06) |
| T-074 | CMS renderer coverage (#112): `components/cms/CmsPage.templates.test.tsx` takes a page for every template (home, information, project, appeal, campaign, contact, policy), using every block type, through `checkPage`, `buildSnapshot`, `findPage` and `CmsPage`: one h1, no skipped heading levels, semantic links, lists, FAQs and alt text, unsafe links and media refused, protected and consent data kept and never shown, `lib/cms` framework-neutral and `components/cms` charity-neutral. Tests only; the CMS infrastructure stays paused (Q-8) | 06 §9, 10 | T-061, T-062 | IT Director | Done (2026-12-06) |
| T-075 | Content and route parity audit (#113): `npm run routes:audit` (`scripts/route-audit.mjs`) compares the approved inventory (`01` §3 "Routes as built", `02` §2 URL disposition map), the fund catalogue (`content/funds.json`, counted from the file, never inferred), editor pages and `public/_redirects` with the built site (`out/`) and its sitemap. It reports missing and unexpected routes, noindex settings that differ from `01` §3 (either way), duplicate or foreign canonical URLs, indexable pages absent from the sitemap, fund pages not built or not listed, and inventory entries the site contradicts; redirects, retired addresses, drafts, noindex pages and old addresses still to triage are classified, not counted as missing. Report-only, not in `npm run check` or CI; prints paths only (`docs/ROUTE-AUDIT.md`). Making it blocking or running it in CI needs a separate, owner-approved change | 01, 02, 04, 08, §5.1 | — | IT Director | Done (2026-12-06) |
| T-083 | Form values never reach a URL (#140; constitution R4, 08 §6, the follow-up named for T-025): `tests/unit/url-privacy.test.mjs` (every form posts or has no named fields; no client code navigates to or builds a URL; submissions are POST bodies, including the Gift Aid form that is off in the default build) and `tests/e2e/url-privacy.spec.mjs` (contact form and checkout with synthetic values on the built site). Tests only | 08 §6, 10 | T-025 | IT Director | Done (2026-12-06) |


**Q-8 (owner decision, 2026-12-05; [charity-platform gap assessment §7.1](https://github.com/kamilshah/charity-platform/blob/main/docs/architecture/PLATFORM-GAP-ASSESSMENT.md)):** the separate CMS infrastructure for MWT (T-063 to T-067: R2, D1, Cloudflare Access, editor screens and the AI key) is **paused**, so the owner doesn't create those resources. The code already built (T-061, T-062, and the T-066 and T-067 rules) stays, for extraction into the platform's Website Module. **Interim content editing stays required and is in place:**
- AI may draft changes, as pull requests only. It can't publish: automatic merging stays off (`GATEKEEPER_MERGE_ENABLED` unset), and an authorised person approves and merges.
- Every change has a preview address, and the pull request shows exactly what changes.
- Git keeps the version history. Rollback is a Cloudflare rollback or a re-promotion of an earlier tested build (`specs/09` §2 and §6.2).
- Production needs a separate, approved promotion (`specs/09` §2).
- AI never drafts protected content such as religious guidance.

This doesn't delay MWT's launch: no launch-gate item (§5.1) depends on T-063 to T-067.

**Donations (T-052 to T-058) follow the owner's decisions Q-1 and Q-5** (`docs/PLATFORM-MIGRATION-READINESS.md` §3.5 and §6):
- records in the charity's Drive;
- an optional telephone number, with consent recorded separately;
- after verified payment, an HTML confirmation plus a receipt in both HTML and PDF;
- temporary processing with retries;
- Drive verified before online donations go on;
- sandbox and live keys kept apart, and live only with explicit approval.

## 4. Risks and dependencies
- **Email:** the info@mercywelfaretrust.com mailbox is hosted by Google Workspace for Nonprofits (confirmed 2026-12-01), not IONOS, so removing the IONOS hosting package does not delete it. Risks that remain: (1) when DNS moves to Cloudflare, every Google mail record (MX, SPF, DKIM `google._domainkey`, DMARC and any `google-site-verification` TXT) must be copied exactly from IONOS before the nameservers change; (2) the contact form sends through the Gmail API of the same Workspace, so it needs no extra DNS or SPF records (keep a single SPF record if another sender is ever added); (3) check IONOS for mail forwarding or aliases that would stop working.
- **Payment integrations:** payment providers may send notifications to, or return donors to, WordPress addresses. Update them before WordPress is removed.
- **Google Drive access for the website (T-011):** resolved by design: the website has no Google Drive credentials at all; it can only post signed queries to the Sheet's own Apps Script. The Drive Preview workflow was removed (T-040), so the `GDRIVE_*` GitHub secrets are no longer used and can be deleted.
- **Privacy policy before switching on T-011:** `/privacy-policy/` still says contact messages are not stored; it must be updated (CEO approval) before `SHEETS_WEBHOOK_URL` and `QUERIES_STORED` are set. `[TBD]`
- **Stored data in WordPress:** the database may hold form submissions or donor details. Export securely (never into the repository) before deletion; retention follows `05-gift-aid.md`. Decided 2026-12-02 (Treasurer): export it securely to the private Google Workspace Sheets, check it, then delete it from the old server.

## 5. Launch checklist and cutover plan

> **Launch gate. Do not configure IONOS, DNS or custom domains until every item below is ticked.**
> Until then, anyone (human or AI agent) asked to work on DNS, IONOS or go-live must remind the owner that the new site does not yet match today's website.

### 5.1 Launch gate (the new site matches today's website)
- [ ] Every page and section in `00-existing-site-content.md` exists on the new site with approved copy from `02-content-migration.md`. *Audited 2026-12-02 (`docs/LAUNCH-GATE-AUDIT.md`, checked by `tests/unit/old-site-parity.test.mjs`): all present except the Kaffarah guide (scholar).*
- [ ] Full URL inventory of the WordPress site (its sitemap and Google Search Console) taken, and every old address either redirects (`public/_redirects`) or is deliberately retired; checked automatically against the new site. *Sitemap part done 2026-12-01 (`tests/fixtures/legacy-urls.json`, 38 addresses, checked in unit and E2E tests); Re-checked 2026-12-05: the sitemap matches, and one published page missing from it, `/blog`, now redirects to the home page. Google Search Console export still needed.*
- [ ] Approved images and PDFs migrated from `/wp-content/uploads/` through the image pipeline (consent reference for photos of people). *Inventory 2026-12-02 (`docs/LAUNCH-GATE-AUDIT.md` §3): three photos await the owner's consent decision; nothing else needs migrating.*
- [ ] Every WordPress plugin and form (donations, contact, newsletter, anything that stores data) is replaced on the new site or deliberately dropped. *Audited 2026-12-02 (`docs/LAUNCH-GATE-AUDIT.md` §2): open items are online checkout (T-014), the Gift Aid form switch-on (T-046) and analytics (T-025 and T-026, Cloudflare Web Analytics, after the 2026-12-05 decision). Re-checked 2026-12-05: checkout and the Gift Aid form are paused by the Gift Aid freeze (T-060), so launching needs an owner decision on them (`docs/LAUNCH-GATE-AUDIT.md` §5).*
- [ ] Payment provider links and settings checked against the new site (PayPal account still current: Treasurer, 2026-12-02).
- [ ] Treasurer has reviewed fund codes; CEO has signed off the whole site on the test environment.
- [ ] Decisions recorded: test subdomain name (`[TBD]`); test site open to anyone with the link, noindex, during the trial (CEO, 2026-12-02; staff-only decided before launch); the CEO approves every production release (CEO, 2026-12-02). Email hosting: Google Workspace for Nonprofits (decided).

### 5.4 M2: production security and operations (acceptance, 2026-12-05)
**Code complete** means built, tested and reviewed, but **not active**. A task is **Done** only when the owner actions are complete **and** the verification has passed and been recorded here with a date.

| Task | Code complete (evidence) | Owner actions (external accounts) | Verification needed before "Done" |
|---|---|---|---|
| T-045 Turnstile | Yes: `lib/contact/turnstile.ts`, both functions, widget; `tests/unit/turnstile.test.mjs`, handler and component tests | Create the widget (production and trial hostnames); set GitHub variable `TURNSTILE_SITE_KEY`; set `TURNSTILE_SECRET_KEY` in **Production only** for `mwt-website` and `mwt-website-test` (`docs/TURNSTILE-SETUP.md` §3) | On the trial site: the form sends; a reused token is refused ("expired"); a blocked check shows "could not load" with a retry |
| T-034 Secrets and access | Yes: register (09 §7); `tests/scripts/secret-leakage.test.mjs`, `tests/scripts/secrets-inventory.test.mjs`; Cloudflare credential isolation (`tests/scripts/cloudflare-credentials.test.mjs`) | Delete `GDRIVE_*` and `OPENAI_API_KEY` (and revoke the Drive OAuth client). Decide `AGENT_TOKEN`, `ANTHROPIC_API_KEY` and the old AI variables. Cloudflare credential isolation (`docs/CLOUDFLARE-CREDENTIALS.md` §6): create the `preview` and `trial` environments (`main` only) with `CLOUDFLARE_PREVIEW_API_TOKEN` and `CLOUDFLARE_TRIAL_API_TOKEN`; check that the preview and trial Pages projects hold no production values; revoke and delete the old repository `CLOUDFLARE_API_TOKEN` (treated as exposed) and review the Cloudflare audit log. Later, with production: a separate Cloudflare account, `CLOUDFLARE_PRODUCTION_API_TOKEN` and `CLOUDFLARE_PRODUCTION_ACCOUNT_ID` in the `production` environment only. Optional: Cloudflare Access on `/admin/*`. Confirm the rotation periods | Settings screenshots or notes, dated, with **no values** |
| T-035 Monitoring | Yes: `functions/api/health.ts`, `lib/contact/opsEvent.ts`, `Code.gs` `checkOpsAlerts`; `tests/unit/health.test.mjs`, `tests/unit/ops-events.test.mjs`; runbook 09 §6 | Choose a free uptime monitor and point it at the trial site's `/` and `/api/health` (keyword `"contactForm":"ready"`). Set `ALERT_RECIPIENTS`. Deploy the updated `Code.gs` and run `setup`. Turn on Cloudflare Notifications → Pages → Deployment failed. Name the first responder | A forced failure on the trial site produces an alert email; the uptime monitor alerts when `/api/health` is changed |
| T-011–T-013 Contact queries | Yes (since 2026-12-01; failure alerts added) | Privacy-policy update for stored queries (CEO; §4, "Privacy policy before switching on T-011"); Sheet in a restricted shared drive; owners named (`docs/QUERIES-SHEET-SETUP.md` "Responsibilities"); switch on via `QUERIES_STORED` | The test in `docs/QUERIES-SHEET-SETUP.md` §7 passes on the trial site |
| T-039 Apps Script from CI | Yes: workflow and `scripts/apps-script-deploy.mjs`; `tests/scripts/apps-script-deploy.test.mjs` | Create the `apps-script` environment with required reviewers, `CLASP_CREDENTIALS` and the four IDs (`docs/APPS-SCRIPT-DEPLOY.md` §2) | `check` reports "matches" or a known difference for both scripts; one deploy and one rollback done on the queries script |
| Backup and recovery | Yes: plan in 09 §6.3 | Confirm export frequency and the encrypted store; name owners | First restore test recorded (09 §6.3) |

**Open owner decisions:**
1. The uptime provider.
2. Alert recipients and the out-of-hours contact.
3. Who answers queries, and the reply target.
4. The `apps-script` reviewers.
5. The rotation periods.
6. Backup frequency and encrypted store.
7. The "Review" rows in 09 §7.
8. CEO approval of the constitution's analytics note.
9. The `main` ruleset (#125). **Decided 2026-12-06 (owner):** require passing status checks, require review from Code Owners, and allow administrator bypass as a recorded exception, "For pull requests only" where GitHub offers it (details, fallback and safeguards in 09 §7). Still open: the owner confirms which checks are required (09 §7 proposes `verify`, `build` and `e2e`) and applies the settings in GitHub. CODEOWNERS entries only take effect once code-owner review is on.

### 5.5 Readiness status after the 2026-12-05 merges (post-merge verification)

Checked against `main` and GitHub Actions on 2026-12-05. These categories don't replace the Status column in §3; they say how far each item has actually got. An item sits in the first category that is **not** yet true for it.

**Finding from this check:** PRs #102 and #103 were merged into `m2/production-foundations` **after** PR #101 had already merged that branch into `main`. Their changes (the manual production promotion, the run-time test banner, the Stage 2 documents and this register's §5.4 token row) reached `main` only through the recovery PR that adds this section.

| Category | Items |
|---|---|
| **1. Merged and code-complete** | <ul><li>T-045 Turnstile</li><li>T-034 secrets register and leakage test</li><li>T-035 health, alerts and runbook</li><li>T-011 to T-013 contact queries</li><li>T-039 Apps Script deploy workflow</li><li>T-042 Gift Aid form</li><li>T-047 claim export</li><li>T-049 Donations tab</li><li>T-050 nisab</li><li>T-051 basket</li><li>T-061 and T-062 CMS schemas and components</li><li>T-070 charity configuration</li><li>Manual production promotion and the run-time test banner (#103, `specs/09` §2)</li></ul> |
| **2. Locally or CI tested** | <ul><li>`npm run check` passes on `main` (it failed on `main` after #107 from a timing-dependent Turnstile test, fixed by T-076) (lint, types, 26 Vitest files with 149 tests, 333 `node:test` tests, CSpell, privacy, images, content). With #102 and #103 brought in: 150 Vitest tests and 341 `node:test` tests pass. The banner test also passes with `NEXT_PUBLIC_SITE_ENV=test` set.</li><li>The promotion and banner tests are in `tests/scripts/deploy-production.test.mjs`, `tests/scripts/deploy-test.test.mjs` and `components/layout/TestSiteBanner.test.tsx`.</li><li>**Trial deploy (updated after this check):** before #104, all 38 trial runs failed or were cancelled, because the job set `NEXT_PUBLIC_SITE_ENV=test`, which broke a banner test; #103 removed that variable. Merging #104 then deployed the trial site for the first time (run 47542262516, commit `3be8bc9`), and merging #105 deployed it again (run 47543389200, commit `d083b06`). This is a trial deployment, not a production launch (`specs/09` §2). No smoke test is recorded yet</li></ul> |
| **3. Externally configured and verified** | <ul><li>**From workflow runs:** `PRODUCTION_DEPLOY_ENABLED` is not `true` (Deploy Production was skipped on every push), and `TEST_DEPLOY_ENABLED` is not `false` (Deploy Trial Site ran on push).</li><li>**From the trial run's log:** the `mwt-website-test` Pages project exists; run 47542262516 (the #104 merge) created it.</li><li>**Not verifiable from the repository:** variables, secrets, the `production` environment's reviewers and branch rule, the Cloudflare tokens, and both Pages projects. The owner confirms them (§5.4)</li></ul> |
| **4. Awaiting owner approval or action** | <ul><li>§5.4 owner actions:<ul><li>Turnstile widget and keys</li><li>delete unused secrets</li><li>create `CLOUDFLARE_PRODUCTION_API_TOKEN` in the `production` environment, then narrow `CLOUDFLARE_API_TOKEN`</li><li>`production` environment: required reviewers (CEO), and restricted to `main`</li><li>uptime monitor and alert recipients</li><li>`apps-script` environment</li><li>backups</li></ul></li><li>T-046 Gift Aid activation (Treasurer approval, CEO switch-on)</li><li>T-047 claim columns and frequency (Treasurer)</li><li>T-044 and T-057 privacy wording (CEO)</li><li>Launch-gate sign-offs (§5.1)</li><li>Turning on `PRODUCTION_DEPLOY_ENABLED` (separate written approval)</li><li>Charity-platform S-1 to S-8 (S-7 governs Gift Aid script changes for T-053)</li></ul> |
| **5. Still outstanding** | <ul><li>T-052 to T-058 PayPal (Todo)</li><li>T-025 and T-026 analytics</li><li>T-036 "[To be confirmed]" markers</li><li>The Kaffarah guide (scholar)</li><li>Google Search Console export (§5.1)</li><li>A smoke test of the trial site (first deployed by the #104 merge, `specs/09` §2)</li><li>T-063 to T-067 (paused, Q-8)</li></ul> |

### 5.2 Environments (target)
| | Dev | Test | Production |
|---|---|---|---|
| Address | Local and PR previews (`*.mwt-website-preview.pages.dev`) | `mwt-website-test.pages.dev` now (built); `test.mercywelfaretrust.com` after the gate `[TBD: name]` | `mercywelfaretrust.com` and `www.` |
| Deployed from | Each PR (deleted on merge) | Automatically on merge to `main` | Manual promotion of a commit already on test, approved by the CEO `[TBD: approvers]` |
| Cloudflare Pages project | `mwt-website-preview` | `mwt-website-test` | `mwt-website` |
| Visibility | Link only, `noindex` | Staff only (Cloudflare Access) `[TBD]`, `noindex` | Public |

**Built for user trials (2026-12-01):** `main` deploys to `mwt-website-test` (`.github/workflows/deploy-test.yml`), `noindex` through the existing `*.pages.dev` header rule, a "Test version" banner, and "[TEST]" in the subject of contact and Gift Aid emails from test hosts. Still needed after the gate's decisions: the custom test subdomain and staff-only access `[TBD]`.

**Built (2026-12-05): manual promotion.** `.github/workflows/deploy-production.yml` runs only by hand, promotes a trial run's build unchanged after approval in the `production` GitHub environment, and uses its own production token (`specs/09` §2, `tests/scripts/deploy-production.test.mjs`). Production stays off (`PRODUCTION_DEPLOY_ENABLED` unset) until separately approved; the owner setup is listed in `specs/09` §2.

### 5.3 Cutover and WordPress removal (after the gate)
1. **Test subdomain:** create the test Pages project and custom domain; add one CNAME at IONOS; run UAT. The live WordPress site is untouched.
2. **Prepare (1–2 weeks before):** copy every DNS record (especially MX, SPF, DKIM, DMARC and verification records) into Cloudflare and move the nameservers; the domain registration stays at IONOS. Confirm email still works. Take a full WordPress backup. Lower the DNS cache time (TTL) to 5 minutes 48 hours before the switch. Avoid Ramadan, Dhul Hijjah and active appeals.
3. **Switch over:** confirm the production Cloudflare settings are in place (contact email, Turnstile, editor sign-in, and Cloudflare Web Analytics if T-025 and T-026 are approved); add the apex and `www.` domains to the production project; check the home, donate and contact pages, sample old addresses and email delivery; submit the sitemap in Google Search Console. Retire WordPress-only paths (`/wp-admin`, `/wp-login.php`, `/xmlrpc.php`, `/feed/`) with a 410 response.
4. **Safety window (1–3 months):** WordPress kept on IONOS, hidden and frozen, so DNS can be pointed back if needed. Watch 404s in Cloudflare analytics and add redirects.
5. **Remove WordPress and PHP:** final secure backup (outside the repository); delete the WordPress files and MySQL databases; remove FTP/SFTP users, old API keys and plugin licences; turn off PHP; downgrade the IONOS package to domain only (email is on Google Workspace; first confirm no mail forwarding or aliases remain at IONOS). Optional: move the domain to Cloudflare Registrar.
