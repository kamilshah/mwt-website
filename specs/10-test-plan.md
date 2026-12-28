# Test Plan

| Field | Value |
|---|---|
| Status | Draft |
| Owner | IT Director |
| Reviewers | Treasurer, CEO |
| Version | 0.1 |
| Last updated | YYYY-MM-DD |
| Depends on | 03-requirements and all feature specs |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Strategy
Unit, component, end-to-end, accessibility, performance, privacy scanning, manual UAT.

**Test layout and rules (T-041), enforced by `tests/scripts/test-hygiene.test.mjs`:**
- Component and page tests (Vitest, `*.test.tsx`/`*.test.ts`) sit next to their code in `app/`, `components/` and `lib/`.
- Node tests: `tests/unit/` for site code, content and functions; `tests/scripts/` for CI, tooling and guardrail tests. `tests/scripts/` is a sensitive area: AI agents can't write there, and a PR that changes it always needs a human.
- End-to-end tests (Playwright): `tests/e2e/*.spec.mjs`.
- Never commit `.only` (Playwright also refuses it in CI). A test may only skip for a documented reason: the image tests (sharp) and the fund front-matter tests (gray-matter: `tests/unit/fund-files.test.mjs`, `tests/unit/fund-copy.test.mjs`, `tests/unit/fund-images.test.mjs`) when the guardrail tests are run without installing dependencies (`NO_DEPS_TESTS=1`; CI always installs them and runs them in full) and E2E checks scoped to desktop. Anywhere else a missing dependency or setting makes the test fail.
- Counts that depend on content (funds, project cards, photos, list items) are worked out from `content/` in the test, never hard-coded.

## 2. Acceptance tests (mapped to requirements)
| Test ID | Requirement | Steps | Expected result | Type | Status |
|---|---|---|---|---|---|
| T-DON-001 | REQ-PAY-001 (there is no REQ-DON-001) | Basket and checkout as built; the full payment journey is deferred until T-087 to T-091 are joined up (#198) | Each REQ-PAY-001 criterion that is built holds; nothing is charged while online payment is off | E2E | Built part automated (`tests/e2e/checkout.spec.mjs`); payment journey deferred |
| T-GA-001 | REQ-GA-001 | Open `/gift-aid-form/`; use the estimator | 25p for every £1, the 4-year rules and the estimator match the requirement | E2E | Automated (`tests/e2e/pages.spec.mjs`) |
| T-CEO-001 | Launch gate, `11` §5.1 (there is no REQ-CEO-001) | Complete the UAT checklist in §6 on the trial site | The CEO signs off the whole site | Manual | Deferred until UAT |

### Implemented automated tests
| Requirement | Unit (`npm test`) | E2E (`npm run test:e2e`) |
|---|---|---|
| REQ-HOME-001 | `app/page.test.tsx`, `components/layout/*.test.tsx` | `tests/e2e/pages.spec.mjs` (home, header logo, footer) |
| REQ-FUNDS-001 | `tests/unit/funds.test.mjs`, `components/donation/FundCatalog.test.tsx`, `components/calculators/calculators.test.tsx` | `tests/e2e/funds.spec.mjs` (13 funds, sort/filter, Fidya £7/day, Zakat nisab) |
| REQ-PAY-001 basket and checkout (T-051) | `lib/donation/basket.test.ts` (amount parsing, one line per fund, Gift Aid 25%, fee gross-up, untrusted stored basket, storage refused), `lib/donation/donor.test.ts` (name, email and home address required for every donor; UK postcode checked, overseas postal code optional; Gift Aid needs a UK address and the declaration), `components/donation/Checkout.test.tsx` (add, update, days × rate, suggested buttons only when set, required name, email and address, overseas address, "no post" opt-out unticked, Gift Aid declaration, fee box ticked with total shown only once a rate is set, empty basket, other tabs; personal details never stored), `tests/unit/checkout-settings.test.mjs` (Treasurer settings stay `null`, online payment off) | `tests/e2e/checkout.spec.mjs` (add from fund pages, change and remove, Gift Aid, payment-off message, no personal data in browser storage or the URL, `noindex` and not in the sitemap) |
| REQ-PAY-001 basket feedback (T-093) | `components/donation/AddToBasket.test.tsx` (added, updated and unchanged messages; a new announcement for every press; change or removal in another tab; errors announced, focused and clearing the old confirmation; a refused save used on the fund and basket pages, and replaced once another tab changes or removes the fund) | `tests/e2e/checkout.spec.mjs` (confirmation in view from a button at the bottom of the screen, focus kept, error state, refused save carried to the basket page, and replaced by another tab’s basket) |
| REQ-PAY-001 replace note (T-094) | `components/donation/AddToBasket.test.tsx` (current amount and note shown before a press and tied to the field, absent when the fund is not in the basket, gone after a press, amounts replaced and never added, days calculator) | `tests/e2e/checkout.spec.mjs` (note after returning to a typed-amount fund and to Fidyah, replaced by the confirmation) |
| REQ-PAY-001 basket link in the header (T-095) | `components/donation/BasketLink.test.tsx` (number of funds in the name, current page, hidden when empty, nothing rendered on the server, changes on the page and in another tab, refused save) | `tests/e2e/checkout.spec.mjs` (two funds across pages with the menu closed, nothing else moves, 320px, removal, refused save), `tests/e2e/a11y.spec.mjs` (axe with the link showing) |
| REQ-PAY-001 donation workflow (T-086, #160) | `tests/unit/donation-workflow.test.mjs` (opaque references and PayPal idempotency keys, no personal fields in a work item, payment transitions, repeated events are no-ops, uncertain capture reconciled before retry, no second or mismatched capture, terminal payments stay terminal, recording and receipt independent of payment, retry schedule, uncertain stage looked up, manual resolution audited, payload removable only when settled), `tests/unit/donation-ledger.test.mjs` with `tests/helpers/ledger-contract.mjs` (idempotent create, compare-and-set, copies, expiring leases, due work, racing writers, conflicts, refused transitions) | — |
| REQ-PAY-001 live-payment switches (T-079, #129; planned with T-052) | Every combination of `onlinePayment`, `PAYPAL_MODE` and `PAYPAL_LIVE_APPROVED`: live mode is off, and no PayPal call is made, whenever any one is off, missing or misspelt; a credential for the other mode is refused in both directions with no fallback | — |
| REQ-PAY-001 delivery and recovery (#121; planned with T-087 to T-091 and #188 to #198) | Each rule in "Delivery and recovery": payment stays successful when recording or the receipt fails; the retry times; unknown outcomes looked up first; no second charge or resend; failed record written before the details are removed; alerts after 3 attempts, then daily, with no donor details | Mocked donation journey (#198) |
| REQ-GA-001 | `tests/unit/calculators.test.mjs`, `components/calculators/calculators.test.tsx` | `tests/e2e/pages.spec.mjs` (25p/£1, 4-year rules, estimator) |
| REQ-GA-FORM-001 (T-042) | `tests/unit/giftaid.test.mjs` (wording matches spec 05, validation, Sheet first then emails, full details in both emails, escaping, no personal data in logs, Apps Script signing and 4-year review), `components/forms/GiftAidForm.test.tsx`, `tests/scripts/build-on-pass.test.mjs` (function libraries deployed) | `tests/e2e/pages.spec.mjs` (form off by default: "coming soon") |
| REQ-CONTACT-001 | `components/forms/ContactForm.test.tsx` | `tests/e2e/pages.spec.mjs` (mailto, no PII fields, nothing sent) |
| REQ-CORE-INFO-001 | `tests/unit/contact-handler.test.mjs` (server validation, same-origin, internal send payload, HTML escaping, header-safe values, 503/502 paths, zero PII in logs), `components/forms/ContactForm.test.tsx` (client validation, POST to `/api/contact`, no storage/logging), `components/layout/SiteHeader.test.tsx` | `tests/e2e/pages.spec.mjs` (About story, `/about` and `/contact` redirects, accessible errors, internal POST only, server errors and fallback, no PII in browser console) |
| REQ-POLICY-001 | — | `tests/e2e/pages.spec.mjs` (policy copy, `[TBD]` markers) |
| REQ-SEO-001 | `lib/seo/seo.test.ts`, `tests/unit/redirects.test.mjs` | `tests/e2e/seo.spec.mjs` (canonicals, Open Graph, titles, sitemap, robots, JSON-LD, breadcrumbs; the 404 page has one `noindex` tag and no canonical, #203) |
| REQ-CONTENT-001 | `tests/unit/content-pages.test.mjs`, `tests/unit/cms-config.test.mjs`, `tests/unit/cms-auth.test.mjs` | `tests/e2e/pages.spec.mjs` (content page), `tests/e2e/seo.spec.mjs` (sitemap, `/admin/` headers) |
| REQ-CMS-001 (T-061, T-062, T-066 and T-067 rules) | `lib/cms/settings.test.ts`, `lib/cms/page.test.ts` (two fictional charities, strict fields, safe links, consent, protected content, no charity names in the code), `lib/cms/snapshot.test.ts` (whole-site checks, duplicate and taken addresses, broken links, size limit), `lib/cms/workflow.test.ts` (approval rules: independent review of AI text, protected content, AI never an actor), `lib/cms/claims.test.ts` (claims found and matched against approved facts, whole figures only, expired facts), `components/cms/CmsPage.test.tsx` (one h1 and heading order, no words of its own, images and unsafe sources, server rendering, no next/* or client code), `components/cms/CmsPage.templates.test.tsx` (T-074: every template and block from check to snapshot to render; one h1 and no skipped heading levels; links, lists, FAQs and alt text; unsafe links refused in every link field and broken site links refused at publishing; unsafe and unresolved media left out, keeping captions; protected and consent data kept and never shown; `lib/cms` framework-neutral; no charity identifiers in `components/cms`) | Planned with T-063 |
| Charity configuration (T-070) | `lib/tenant/config.test.ts` (MWT's configuration and a second fictional charity are valid; missing, unknown and malformed fields are refused with paths), `tests/unit/charity-config.test.mjs` (loaded through `lib/site.ts` as the functions load it, logo file exists, "ways to give" funds exist, no shared component hard-codes the charity's name, number, domain or tagline) | Existing page, SEO and legacy-address E2E tests (unchanged output) |
| REQ-IMAGES-001 | `tests/unit/images.test.mjs` | `tests/e2e/pages.spec.mjs` (logo is a small WebP) |
| REQ-SEC-001 | `tests/unit/headers.test.mjs`, `tests/unit/contact-handler.test.mjs` (Turnstile), `components/forms/ContactForm.turnstile.test.tsx` | `tests/e2e/seo.spec.mjs` (headers, no CSP violations) |
| Request body limits (bug #149) | `tests/unit/body-limit.test.mjs` (contact 20,000 and Gift Aid 10,000 UTF-8 bytes, each endpoint separately: 1 byte under, at and 1 over for ASCII, 2-, 3- and 4-byte characters including an emoji surrogate pair; a body of 2- to 4-byte characters under the limit in string length but over it in bytes is refused; form-encoded and raw UTF-8 form bodies; invalid UTF-8 bytes counted as received; malformed, empty, unsupported and missing content types refused with the existing response; no body content in any log line) | — |
| REQ-DATA-001, REQ-CONTACT-002 | `tests/unit/contact-handler.test.mjs` (with the failure-events setting on, an enquiry is never sent to the Sheet, whether or not the email works), `tests/unit/queries-sheet.test.mjs` (runs the real Apps Script in a sandbox: it refuses a correctly signed enquiry), `components/forms/ContactForm.copy.test.tsx` | — |
| Fund photos and descriptions | `tests/unit/fund-images.test.mjs`, `tests/unit/fund-copy.test.mjs` | `tests/e2e/pages.spec.mjs` (fund photos, descriptions, Ramadan parcel list) |
| One file per fund (T-037): editors change text and photos only | `tests/unit/fund-files.test.mjs` (one Markdown file per fund; Markdown holds only `summary`, `image`, `gallery`, `source`; `content/funds.json` holds only Treasurer fields; editor Funds section has no code, eligibility, amount or rate fields; Home and About photo section; any “£N per day” matches the Treasurer’s rate) | `tests/e2e/pages.spec.mjs` (fund pages) |
| Navigation | `components/layout/SiteHeader.test.tsx` | `tests/e2e/pages.spec.mjs` (Projects dropdown, mobile menu) |
| Accessibility (constitution §4) | `components/layout/SiteHeader.test.tsx` (Escape returns focus to the button that opened the menu or dropdown, T-068) | `tests/e2e/a11y.spec.mjs` (axe-core, 12 pages and the open menu; the checkout form with a basket and the Gift Aid declaration open, and the checkout and contact forms showing validation errors; a focused video's ring is around its frame, not clipped, at least 3:1 against the background, T-069), `tests/e2e/site-sweep.spec.mjs` (no sideways scrolling at 320, 375 or 768px on any sitemap page, T-068 and T-069) |
| Dependency hygiene (T-033) | `tests/scripts/dependencies.test.mjs` (exact npm versions matching the lockfile, SHA-pinned actions, Dependabot config, Dependabot PRs skip only the jobs that need secrets) | `npm test` |
| Public repository: no secrets for forks (`09` §7) | `tests/scripts/workflow-guardrails.test.mjs` (no `pull_request_target`; every secret in a PR-triggered job sits behind a same-repository check); `tests/unit/cms-auth.test.mjs` (editor asks for `public_repo` only) | `npm test` |
| Spam protection (T-045) | `tests/unit/turnstile.test.mjs` (accepted, missing, invalid, expired, reused, wrong-form, unreachable with one retry, misconfigured; nothing secret in results), `tests/unit/contact-handler.test.mjs` and `tests/unit/giftaid.test.mjs` (each outcome at the endpoint; nothing processed; fixed messages; no personal data in logs), `components/forms/ContactForm.turnstile.test.tsx` and `components/forms/GiftAidForm.test.tsx` (action names, load failure with retry, "expired" message; the shared fake widget `tests/helpers/fake-turnstile.ts` makes the tests wait for its token, not a fixed delay, T-076) | `npm test` |
| Secrets never in the browser (T-034) | `tests/scripts/secret-leakage.test.mjs` (browser code reads only public settings, never imports server-only modules; workflows never feed public settings from secrets), `tests/scripts/secrets-inventory.test.mjs` | `npm test` |
| Monitoring (T-035) | `tests/unit/health.test.mjs` (readiness only, no values), `tests/unit/ops-events.test.mjs` (fixed-field events, throttling, signed storage, refusal of extra fields, alert thresholds and quiet period, counts-only emails, 90-day purge) | `npm test` |
| Apps Script deployment (T-039) | `tests/scripts/apps-script-deploy.test.mjs` (manual dispatch only, approved environment, private credentials file always removed, pinned clasp; check, deploy and rollback with a fake clasp; live manifest kept; refuses several code files) | `npm test` |
| Gift Aid deployment gates (#135, T-039) | `tests/scripts/check-deploy-gates.test.mjs` (Treasurer then owner for every mode, no secrets in the first gate, queries runs independent; a gate that is missing, empty, open to any branch or open to administrator bypass, a wrong or extra reviewer, a team, a missing or repeated approval, an approval by anyone else, one account for both roles, gates passed out of order, a re-run or an incomplete answer from GitHub stops the run) | `npm test`; a real run waits for the owner’s environments |
| AI review verdict rules (T-031) | `tests/scripts/ai-review.test.mjs` (evidence check, verdict rules, untrusted diff fencing, reply schema sent to Gemini and Claude, fall-through to the next Gemini model on an invalid reply, no reply text in logs, the reviewer and agent rules are sensitive; providers mocked); `tests/scripts/workflow-guardrails.test.mjs` (reviewer runs from the base branch; gatekeeper escalates reviewer and agent-rule changes) | workflow *AI PR Reviewer* |
| Quality report (T-020) | `tests/scripts/quality-report.test.mjs` | job `report` in *Build on Pass* |
| Specs match code (T-030) | `tests/unit/spec-lint.test.mjs` | — |
| Fund photo gallery | `tests/unit/fund-images.test.mjs` (files exist, alt text, caption, photos of people need a consent reference that is never shown, other photos say what was blurred, at most three shown per fund, no landscape flag; main photos of people and home/About banner photos carry the gallery photo's consent reference), `tests/unit/videos.test.mjs` (local MP4 under 10 MB, poster, no camera metadata, consent, timed transcript in order, captions with the same words) | `tests/e2e/pages.spec.mjs` (General Donation ambulance photos; Orphans, Education, Ramadan 2027 and Housing Project beneficiary photos, no consent details on the page; one 4:3 tile size; the Ramadan 2025 video in the home testimonials only, 16:9 on desktop and 9:16 on phones, with captions and an open-able transcript; home Recent work: three photos linking to their funds; no page in the sitemap shows the same picture twice), `lib/content/fundPhotos.test.ts` (fund-page banner is a different landscape photo from the card where one exists, else the card photo; hidden and portrait photos never chosen; gallery never repeats the banner, at most three), `lib/content/recentWork.test.ts` (photos already on the page are swapped for another photo of the same fund, never repeated; home and About photos all different and never a fund card photo) |
| Content decisions (2026-12-02) | `tests/unit/funds.test.mjs` (Zakat flags), `tests/unit/content-pages.test.mjs` (Ahlul Bayt consent), `tests/unit/redirects.test.mjs` (hidden Kaffarah guide) | `tests/e2e/pages.spec.mjs` (anonymous testimonials, Kaffarah redirect, Ahlul Bayt page) |
| Automatic last donation date (T-049) | `tests/unit/giftaid.test.mjs` (matching by email or surname and postcode, date only moves forward, unmatched and ambiguous rows highlighted and retried, cancelled declarations ignored, flagged records brought back, counts-only weekly email), `tests/unit/giftaid-golden.test.mjs` (golden cases in `tests/fixtures/giftaid-golden-cases.json`) | — |
| Secrets inventory (T-034) | `tests/scripts/secrets-inventory.test.mjs` (every workflow secret and variable, and every Pages Function setting, is listed in 09 §7) | — |
| CI minutes (T-059) | `tests/scripts/workflow-guardrails.test.mjs` (every job has a time limit; docs-only PRs skip the build, e2e, preview and Lighthouse; Lighthouse only when pages change; AI spell check only after a CSpell failure; cached Playwright browser; no Unit Tests or AI Spell Check workflow; gatekeeper triggers), `tests/scripts/dependencies.test.mjs` (monthly Dependabot) | — |
| Trial site and production promotion (11 §5.2, 09 §2) | `tests/unit/environment.test.mjs`, `tests/unit/contact-handler.test.mjs` ([TEST] subject), `components/layout/TestSiteBanner.test.tsx`, `tests/scripts/deploy-test.test.mjs` (fails closed, `main` only, Functions bundled once), `tests/scripts/deploy-production.test.mjs` (no rebuild or re-bundle), `tests/scripts/site-artifact.test.mjs` (the exact artifact, bundle included, round trip) | — |
| Cloudflare credential isolation (T-034, 09 §2 and §7) | `tests/scripts/cloudflare-credentials.test.mjs` (no repository token; no Cloudflare secret in any workflow a PR can start; each token only in its own `main`-only environment; no PR code, `npx` or bundling where a token is available), `tests/scripts/deploy-preview.test.mjs` (run, repository, PR and commit checked through the API; artifact verified, never run), `tests/unit/delete-branch-previews.test.mjs` (daily clean-up) | — |
| CODEOWNERS coverage (T-078, 09 §7) | `tests/scripts/codeowners.test.mjs` (every required path, including `tools/`, `tests/scripts/`, `.npmrc`, `wrangler.*` and `next.config.ts`, is owned by the owner; no entry names anyone else or nobody) | `npm test` |
| Trial site smoke test (T-071, 09 §2) | `tests/scripts/trial-smoke-test.test.mjs` (refuses every host but the trial one; each kind of broken deployment fails; the form probes reach the real handlers with every setting present and make no outbound call; the report holds no setting values) | Run by hand against the deployed trial site: `npm run smoke:trial` (`docs/TRIAL-SMOKE-TEST.md`) |
| Launch content readiness (T-073, `docs/CONTENT-READINESS.md`) | `tests/unit/content-readiness.test.mjs` (fund-data placeholders per route with the Treasurer as approver, including markers typed into fund fields, site metadata in `content/charity.json` and video data, never `_` note keys; page markers with the section heading only, never surrounding text; comments skipped; editor content and video transcripts; exact-count allow-list; advisory exit 0) | `npm test` |
| Route parity audit (T-075, `docs/ROUTE-AUDIT.md`) | `tests/unit/route-audit.test.mjs` (the real `01` §3 and `02` §2 tables parse; on a synthetic built site: missing and unexpected routes, a page `01` §3 keeps out of search built indexable and an unnoted noindex page, a catalogue fund page not built or not in the sitemap, a product page outside the catalogue, duplicate, foreign and absent canonical URLs, sitemap gaps and a noindex page listed, a draft built anyway, an inventory draft that is published, a redirect over a built page, retired, triage and noindex classifications; no page text in the report; report-only exit 0; a renamed spec heading fails loudly) | `npm test` |
| Setup guides keep real credentials out of previews (T-077, `docs/CLOUDFLARE-CREDENTIALS.md` §4) | `tests/unit/setup-guides.test.mjs` (in any section that names a real Gmail or Sheet setting, every sentence mentioning a preview or test project must forbid it, whatever the wording, with bad and safe examples; no guide asks for your own details in a test; every guide that sets one cites §4) | `npm test` |
| Whole-site sweep | `lib/seo/fitDescription.test.ts` | `tests/e2e/site-sweep.spec.mjs` (axe on every sitemap page; no sideways scrolling at 320, 375 or 768px; every internal link, image and video answers), `tests/e2e/seo.spec.mjs` (every description 50–160 characters and unique) |
| Old site parity (launch gate 5.1) | `tests/unit/old-site-parity.test.mjs` (every old page, form and plugin has a status; present ones are served; retired ones say why; pending ones name their task) | — |
| HMRC claim export (T-047) | `tests/unit/giftaid.test.mjs` (HMRC schedule columns and formats, only matched and unclaimed Gift Aid donations, each claimed once, uncovered or incomplete donations held back, counts only, nothing emailed), `tests/unit/giftaid-golden.test.mjs` (golden cases in `tests/fixtures/giftaid-golden-cases.json`: claim window, field lengths, 1,000-row limit, review flag; cases not yet approved are marked) | — |
| Monthly nisab (T-050) | `tests/scripts/update-nisab.test.mjs` (source answers checked, £/g maths, refuses implausible or >30% moves, only the £ value and date change, Zakat guide sentence), `tests/unit/funds.test.mjs` and `tests/unit/content-pages.test.mjs` (fund data and guide agree) | `tests/e2e/funds.spec.mjs`, `tests/e2e/pages.spec.mjs` (values from the data) |
| Old addresses (launch gate 5.1) | `tests/unit/legacy-urls.test.mjs`, `tests/scripts/legacy-url-inventory.test.mjs` | `tests/e2e/legacy-urls.spec.mjs` (every WordPress address ends on a real page) |
| Illustrations (T-048) | `components/illustrations/Illustration.test.tsx` (token colours only, hidden from screen readers, every fund and page covered) | `tests/e2e/pages.spec.mjs` (banners on each page, fund card and page art) |
| Privacy (T-PRIV-001..003) | `tests/unit/privacy-surface.test.mjs`, `tests/scripts/privacy-scan.test.mjs` | `tests/e2e/privacy.spec.mjs` (rendered HTML and text of every page) |
| Form values never in URLs (T-083, T-PRIV-008) | `tests/unit/url-privacy.test.mjs` (forms post or have no named fields; client code never navigates to or builds a URL; submissions are POST bodies) | `tests/e2e/url-privacy.spec.mjs` (contact form and checkout with synthetic values: no page address or request URL contains them; the contact values travel in the POST body) |

## 3. Privacy guardrail tests
| ID | Input | Expected |
|---|---|---|
| T-PRIV-001 | UK postcode string in content | Build fails |
| T-PRIV-002 | Numbered street address | Build fails |
| T-PRIV-003 | Non-approved email address | Build fails |
| T-PRIV-004 | PII in analytics payload | Blocked |
| T-PRIV-005 | Any analytics script, cookie or request before the visitor accepts, or after they decline (planned, #182) | None |
| T-PRIV-006 | Analytics on a preview, test or local host | No events sent |
| T-PRIV-007 | Personal or donor details in an analytics parameter (planned, #182) | Never present |
| T-PRIV-008 | A form value in a page address or request URL (T-083) | Never present: forms post or have no named fields |

## 4. Redirect tests
Each row of 08 redirect map returns 308 to the expected URL.

## 5. Accessibility and performance gates
- axe-core in the E2E tests (`tests/e2e/a11y.spec.mjs`, 12 key pages plus the open Projects menu, the checkout form (with a basket, the Gift Aid declaration open, and its error state) and the contact form's error state, desktop and mobile): no serious or critical WCAG 2.x A/AA issues (T-021, implemented).
- Lighthouse CI on every PR against the constitution §4 budgets (T-020, implemented: job `report` in *Build on Pass*; unit tests `tests/scripts/quality-report.test.mjs`, which also check that `lighthouserc.cjs` keeps the budgets and asserts them on the median of an odd number of runs (at least 3), and run Lighthouse CI's own assertion code to show one slow LCP run passes while a slow median fails).
## 6. UAT checklist
**Status: draft (#139). The CEO and Treasurer have not reviewed it yet.** Completing it is evidence, not launch approval: only the owner declares the trial complete, and the launch gate (`11` §5.1) still applies.

**Before starting:** run it on the trial site only, with made-up details, test mailboxes, test Sheets and PayPal's sandbox (#132). Never use a real donor's details, a real payment or an HMRC submission. Record the site's commit and date, and run `npm run smoke:trial` first once T-071 is merged. Mark each row PASS, FAIL, BLOCKED or NOT TESTED, on a phone and a computer.

| # | Area | Check | Requirement | Who |
|---|---|---|---|---|
| U-01 | Pages | Every page in the menus and footer opens, reads correctly and has working links | REQ-HOME-001, REQ-CORE-INFO-001 | CEO |
| U-02 | Content | Names, dates, facts, tagline, charity number and contact details are right | REQ-CORE-INFO-001 | CEO |
| U-03 | Religious content | Published guides match the approved text, and anything awaiting a scholar is not shown | constitution R5 | CEO |
| U-04 | Photos and video | Only consented images appear, on the right fund, with sensible captions | REQ-IMAGES-001, constitution R6 | CEO |
| U-05 | Funds | All funds are listed. Names, summaries, amounts, daily rates and Zakat labels are right, and unconfirmed ones say so | REQ-FUNDS-001 | Treasurer |
| U-06 | Calculators | Zakat, Fidyah and Gift Aid examples give the answers you expect | REQ-FUNDS-001, REQ-GA-001 | Treasurer |
| U-07 | Basket | Add, change and remove funds; the total is right; the basket survives moving between pages | REQ-PAY-001 | Treasurer |
| U-08 | Donation journey | In the sandbox: pay, cancel, fail, refresh and press twice. The donor sees the truth each time and is never charged twice. Then complete the failure and recovery checks in §6.1. **Not testable until it is built** | REQ-PAY-001 | Treasurer |
| U-09 | Contribution | The 2% box is clear, itemised and easy to untick, and isn't called PayPal's fee. **Not testable until it is built** | REQ-PAY-001 | CEO, Treasurer |
| U-10 | Records | Each test donation appears once in the test Sheet, with the right fund, amounts and Gift Aid status. **Not testable until it is built** | REQ-PAY-001 | Treasurer |
| U-11 | Receipt | The receipt arrives, is correct and reads well. A failed receipt doesn't change the donation. **Not testable until it is built** | REQ-PAY-001 | Treasurer |
| U-12 | Gift Aid form | A made-up declaration is saved, confirmed by email and matched, and can be cancelled | REQ-GA-FORM-001 | Treasurer |
| U-13 | Contact form | A message arrives in the test mailbox; errors and the spam check are clear | REQ-CONTACT-001 | CEO |
| U-14 | Privacy | The privacy policy matches what the site does. No personal details appear in page addresses | REQ-POLICY-001 | CEO |
| U-15 | Consent | Analytics stay off until accepted and stop when withdrawn. **Not testable until it is built (#182)** | `08` §6.1 | CEO |
| U-16 | Accessibility | Use the main journeys by keyboard only, at 200% zoom and with a screen reader | constitution §4 (WCAG 2.2 AA) | IT Director |
| U-17 | Old addresses | Important old web addresses reach the right page | REQ-SEO-001 | IT Director |

### 6.1 Donation failures and recovery (part of U-08)
These checks cover the delivery and recovery rules the owner accepted on #121 (`03` REQ-PAY-001, "Delivery and recovery"). **None is testable until T-087 to T-091 are built and joined up (#198).** The IT Director causes each failure on the trial site with test resources only (#132), and the Treasurer checks the result. Automated tests of the state rules (`tests/unit/donation-workflow.test.mjs`) support these checks but don't replace them.

| # | Cause this | Expect |
|---|---|---|
| R-01 | The payment succeeds, but the record can't be saved | The donor is told the payment succeeded. The payment stays successful, and the failed recording is visible to the owner. No receipt goes out until the recording is settled |
| R-02 | Let R-01 recover | Only the recording is tried again. The Sheet has the donation once, the receipt then goes out once, and PayPal shows one charge |
| R-03 | The record is saved, but the receipt fails | The donation and its record don't change and aren't repeated. Only the receipt is tried again |
| R-04 | Keep one step failing | Retries come after 1 minute, 5 minutes, 15 minutes and 1 hour, then every 6 hours, allowing about a minute for the timer. The item is never dropped |
| R-05 | The payment's result is unknown, and PayPal did take the money | After 5 minutes PayPal is asked. The donation is recorded once and never charged again |
| R-06 | The payment's result is unknown, and PayPal took nothing | The payment is marked failed. A failed record without an address is written before the temporary details are removed. No receipt is sent |
| R-07 | The result of saving the record is unknown | The Sheet is checked before anything is tried again, and has the donation once |
| R-08 | The result of sending the receipt is unknown | The receipt is never sent again automatically. The owner can see it and settle it |
| R-09 | Leave a checkout unfinished | It is closed after 24 hours, with a record that has no address. The temporary details are then removed |
| R-10 | Fail one step 3 times, then leave it for more than a day | The first alert comes after the third failure, then at most one a day. It reaches the right mailbox and holds no donor details. Alerts stop once the step is settled |
| R-11 | Settle a failed step by hand | Only the owner can do it: anyone else is refused, including the Treasurer, who can open the Sheet to look. A reason must be chosen from the fixed list, and the time, the role (`owner`) and the reason code are recorded. The payment and the permanent record don't change |
| R-12 | Start two recovery actions on one item at the same moment | Only one runs. Nothing is recorded, sent or charged twice |

After UAT, delete all made-up donor and Gift Aid records from every place they were stored, and keep only results without personal details (owner, 2026-12-06, #150).

## 7. Defect triage
**Status: draft (#139). The CEO and Treasurer have not reviewed it yet.** Report each defect as a bug issue, following `docs/engineering/MWT-WORKFLOW.md` §5, with no personal details or secrets. Report anything involving exposed data or a leaked secret privately at once (`SECURITY.md`, `09` §6.1).

| Level | Meaning | Examples | Effect on launch (proposed) |
|---|---|---|---|
| S1 Critical | Money, personal data, security or legal harm, or the site is down | A wrong or repeated charge; a lost donation; donor details shown | Stops UAT and launch until fixed and retested |
| S2 High | A main journey fails, or wrong information about money, Gift Aid or religion | A form can't be sent; a wrong Zakat label | Must be fixed and retested before launch |
| S3 Medium | A problem with a reasonable way round it | A layout fault on one screen size | Fixed before launch, or the owner records why it can wait |
| S4 Low | Cosmetic | A small spacing error | Can wait |

**Who decides:** whoever finds it suggests a level. Ali, as Delegate, checks it is reproducible and complete. The **owner** confirms the level and priority. The **Treasurer** is consulted on anything about funds, donations or Gift Aid, and the **CEO** on content, privacy or religious text. If the level is unclear, use the higher one. A defect closes only after the fix is retested and recorded, and only the owner closes it.

