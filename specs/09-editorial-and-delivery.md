# Editorial and Delivery Workflow

| Field | Value |
|---|---|
| Status | Draft |
| Owner | IT Director |
| Reviewers | CEO, Treasurer |
| Version | 0.2 |
| Last updated | 2026-12-01 |
| Depends on | constitution, 06-content-model |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Environments
| Environment | URL | Purpose |
|---|---|---|
| Local | `npm run dev` (http://localhost:3000) or `npm run preview:local` for the built site | Development |
| Preview (per PR/branch) | `https://<branch>.mwt-website-preview.pages.dev` (posted on each PR) | CEO/volunteer review. Built by *Build on Pass* with no secrets; deployed by *Deploy Preview*, which runs `main`'s copy after the build passes and holds the preview-only token (§2, `docs/CLOUDFLARE-CREDENTIALS.md`). Deleted daily once the PR is merged or closed (*Clean Up Cloudflare Preview*, `scripts/delete-branch-previews.mjs`). Test settings only (§7) |
| Trial (test) | `https://mwt-website-test.pages.dev` (noindex) | User trials. Deployed from `main` by *Deploy Trial Site* on every merge, **only while `TEST_DEPLOY_ENABLED` is `true`** (unset or any other value: off), in the `trial` GitHub environment with the trial-only token (project name `CF_TEST_PROJECT`, default `mwt-website-test`; a deploy never creates it). Shows a "Test version" banner on any `*.pages.dev` address (`components/layout/TestSiteBanner.tsx`, decided in the browser, so the same build can be promoted). Each successful run keeps its build as the artifact `site` for 30 days (§2). Emails from any `*.pages.dev` or local host get "[TEST]" in the subject (`lib/contact/environment.ts`). Its forms use test settings only (a test mailbox, test Sheets), never production Gmail credentials, donor data or production integrations (§7, `docs/CLOUDFLARE-CREDENTIALS.md` §4). |
| Production | `https://mercywelfaretrust.com` (until DNS is switched: `https://<CF_PRODUCTION_PROJECT>.pages.dev`, noindex) | Manual promotion only (§2): *Deploy Production* deploys a build already tested on the trial site, after approval in the `production` GitHub environment. Off until `PRODUCTION_DEPLOY_ENABLED=true` (separate written approval). DNS switch at IONOS `[TBD]` |

## 2. Branching and release
Branch naming, PR template, merge rules, who may merge.

**Production releases: manual promotion of a tested build (decided 2026-12-05, constitution decision log).**
1. A merge to `main` deploys to the trial site only (*Deploy Trial Site*, when `TEST_DEPLOY_ENABLED=true`). That run bundles the Pages Functions once (`dist/_worker.js/`, `dist/_routes.json`) and keeps the exact build it deployed as the artifact `site`, with the commit (`site-commit.txt`), the run (`site-run.txt`) and a SHA-256 checksum of every file, the bundle included (`site-manifest.sha256`, written by `scripts/site-artifact.mjs`). Nothing reaches production on a push.
2. The same run then checks the trial site in a browser, without sending anything (job `trial-tests`, T-116, `docs/TRIAL-SITE-TESTS.md`). If a check fails, the run fails and its build can't be promoted.
   Then test it by hand on `https://mwt-website-test.pages.dev`. Start with the smoke test, `npm run smoke:trial` (T-071, `docs/TRIAL-SMOKE-TEST.md`).
3. To release, run *Deploy Production* (Actions → Deploy Production → Run workflow) with that trial run's ID (shown in its summary). The workflow:
   - checks that the run is a successful *Deploy Trial Site* run in this repository, started by a push to `main` or by hand on `main`, and that its commit is on `main`;
   - waits for approval by a required reviewer of the `production` GitHub environment (the CEO, `[TBD: approvers]`);
   - downloads that run's build, checks that it records the same commit and the same run ID, checks every checksum, that there are no extra files or symbolic links and that the Functions bundle is listed, and runs the privacy scan again. **It never rebuilds or re-bundles**: it checks out only `scripts/` and `tools/deploy/` of that commit, never `functions/`;
   - uploads the build exactly as tested (`--no-bundle`, with the lockfile-pinned Wrangler in `tools/deploy/`), using the production-only token `CLOUDFLARE_PRODUCTION_API_TOKEN` and account `CLOUDFLARE_PRODUCTION_ACCOUNT_ID`.
4. Only builds from the last 30 days can be promoted (artifact retention). For an older commit, re-run *Deploy Trial Site* first. Trial runs from before the T-034 change have no Functions bundle and can't be promoted.
5. The workflow runs only from `main`'s copy of itself (`github.ref` check). Because a person with write access could dispatch a changed copy from another branch, the real protection is the `production` environment: restricted to `main`, with required reviewers, it never gives the production token to a run from another branch.

**What the checks prove, and what they don't:** the checksums and the recorded commit and run ID are written by the trial run itself and fetched from GitHub by run ID, so they show the files weren't changed after that run. They are not a signature: they rely on GitHub's own artifact storage and on nobody being able to change `main`'s workflows without review.

**Credential separation (T-034, after the post-merge audit of #104 and #105):** no Cloudflare token is stored at repository level, and none is available to a job a pull request can start. Each token is an environment secret: `preview` and `trial` (non-production Cloudflare account) and `production` (a separate Cloudflare account, because Pages token permissions appear to be account-wide [verify when creating the tokens]). Each environment is restricted to `main`. The old repository token `CLOUDFLARE_API_TOKEN` is treated as exposed and is revoked by the owner at cutover. Design, token permissions, audit logging and cutover order: `docs/CLOUDFLARE-CREDENTIALS.md`. Tests: `tests/scripts/cloudflare-credentials.test.mjs`.

**Trial deployment history (updated 2026-12-05, after PRs #104 and #105).** Before 2026-12-05, *Deploy Trial Site* failed on every push to `main`, on the banner test that PR #103 replaced. `TEST_DEPLOY_ENABLED` was not set to `false` when PR #104 merged, so:
- merging **PR #104** (merge commit `3be8bc9`) ran *Deploy Trial Site* successfully for the first time (run 47542262516). That run **created the `mwt-website-test` Pages project** and deployed it to `https://mwt-website-test.pages.dev`;
- merging **PR #105** (merge commit `d083b06`) deployed the trial site again (run 47543389200).

Both runs kept their build as the artifact `site`. The trial site is noindex and shows the "Test version" banner. **This is not a production launch:** no production Pages project has been created, `mercywelfaretrust.com` still points at the old site, and production promotion stays manual, separately approved and off (`PRODUCTION_DEPLOY_ENABLED` is not `true`). No smoke test of the trial site has been recorded yet.

One build serves both sites, so the build-time switches (`TURNSTILE_SITE_KEY`, `QUERIES_STORED`, `CONTACT_COPY_ENABLED`, `GIFTAID_FORM_ENABLED`) are the same on the trial site and production, and the Turnstile widget must list both hostnames (`docs/TURNSTILE-SETUP.md`). Server settings (secrets and email addresses) stay per Pages project (§7).

**Owner setup before the first promotion** (none of it done yet):
- add required reviewers to the `production` environment and restrict it to the `main` branch;
- create a **separate production Cloudflare account**, and in it the production Pages project (`CF_PRODUCTION_PROJECT`, default `mwt-website`); a promotion never creates it;
- create a Cloudflare API token limited to Pages edits on that account only, and store it as the environment secret `CLOUDFLARE_PRODUCTION_API_TOKEN`, with the account ID as `CLOUDFLARE_PRODUCTION_ACCOUNT_ID`, in `production` only (`docs/CLOUDFLARE-CREDENTIALS.md` §3);
- set `PRODUCTION_DEPLOY_ENABLED=true` only with separate written approval.

## 3. Content publishing flow
This is the flow for website content. Google Ads campaign files follow §4 and `docs/GOOGLE-ADS-SETUP.md`.

Draft → AI-assisted Markdown → PR → preview URL → Treasurer fund-code check → CEO approval → merge → deploy → revalidate.
- Campaign media arrives through Google Drive `Campaigns/<slug>/` with alt text and a consent reference (`06-content-model.md` §5).
- Periodic refresh: the Zakat pages' silver nisab £ value (612.36g × current silver price) is refreshed **monthly** by workflow *Update nisab* (`.github/workflows/update-nisab.yml`, `scripts/update-nisab.mjs`, T-050): on the 1st it reads the silver spot price (api.gold-api.com, US$ per troy ounce) and the ECB US$→£ rate (api.frankfurter.app), both free and keyless, and opens a pull request changing only the £ value, £ per gram and date in `content/funds.json` and the dated sentence in the Zakat guide; a person checks and merges it. It refuses to update (the run fails, nothing changes) if a source answers oddly, silver is outside £0.30–£10/g, or the value moves more than 30%. The value is always shown with its "as of" date; seasonal funds (Ramadan 2027) are reviewed before each season.
- Deferred until confirmed: checkout details (PayPal, Santander, JustGiving, MuslimGiving) and GA4/Google Ads conversion mappings (not the campaign check, T-117, which is built).

Non-technical editing: staff use the website editor at `/admin/` (guide: `docs/EDITING.md`). Each saved page is a pull request ("draft" → "ready") that runs the checks above and gets a preview link; the CEO approves by merging.

**Page maker (T-128, switched off until set up):** ordinary pages made in it don't follow the flow above. A website editor checks the draft, resolves every flagged fact and consent, and publishes; no pull request or release is needed. Religious guidance, fund details and policy text can't be published this way.

## 4. Approval matrix
| Change type | Author | Reviewer | Approver |
|---|---|---|---|
| Seasonal campaign (a page on the website) | Volunteer | Treasurer | CEO |
| Ordinary page made in the page maker (T-128, not yet switched on) | Website editor, with AI drafting | Not required | The same website editor |
| Google Ads campaign file (`integrations/google-ads/campaigns/`), including its mentions of the policies below | Builder or Owner | Not required | Owner |
| Google ads made on the staff ads page (T-129, not yet switched on) | Any website editor, with AI drafting | Not required | The Owner, or an approver the Owner names who didn't work on them |
| Policy text (100% donation, Gift Aid, privacy), except mentions in ads | IT Director | Treasurer | CEO + Trustees |
| Code/infra | | | IT Director |

## 5. CI checks
- [x] Privacy scan (addresses/postcodes/email) — `npm run privacy:scan`, on source and built output
- [x] CSpell — `npm run spellcheck` (the same all-files command CI runs, so `.gs` and other files are checked locally too)
- [x] Type check, lint, build — `npm run typecheck`, `npm run lint`, `npm run build`
- [x] Unit and component tests — `npm test` (Vitest + `node:test` in `tests/unit/`)
- [x] End-to-end tests — `npm run test:e2e` locally (builds first); in CI the `e2e` job runs `npx playwright test` on the build job's artifact, so the tested site is the deployed site. The donation journeys (T-106) are the exception: they need checkout switched on and a verification key, whatever the deployed site's settings, so they use a second local build of the same code (`tests/e2e/journey-site.mjs`), which is never packaged or deployed
- [x] Spec lint — `npm run spec:lint` (also part of `npm test`)
- [x] Image upload check — `npm run images:check`
- [x] Content page check — `npm run content:check` (front matter and body rules)
- [x] Google Ads campaign files — `npm run ads:check` (T-117; also run by `npm test`)
- [x] Accessibility (axe) — `tests/e2e/a11y.spec.mjs`
- [x] Lighthouse thresholds — job `report` in Build on Pass
- [ ] Link check
- [x] Frontmatter validation for `content/pages` (campaign Markdown: `[TBD]`)

### Pipeline shape (T-032)
*Build on Pass*: `verify` (lint, types, all unit tests, spellcheck, privacy scan) → `build` (one build per run, privacy scan of the output, artifact `mwt-preview-dist`; on `main` also caches page weights) → in parallel `e2e` (Playwright on the artifact), `report` (Lighthouse and page weight vs `main`, PR comment) and the preview package (the site plus its pre-built Functions bundle, artifact `preview-site`, same-repository PRs only; no secrets). *Deploy Preview* then deploys it from `main`'s copy (§2). A new push to a PR cancels its older run. Job `ai-spellcheck` (AI spelling report as a PR comment, never pushes) runs only when CSpell failed in `verify`.

### CI minutes (T-059)
Actions minutes are billed once the repository is private, so CI does only the work a change needs:
- A PR that only changes docs (`specs/`, `docs/`, `.claude/` or Markdown at the root) runs `verify` only; `build`, `e2e`, the preview and the report skip. Anything else, including tests, scripts and workflows, runs the full pipeline.
- `report` (Lighthouse, about 3 minutes: 5 pages × 3 runs, budgets checked on the median, `08` §7.1) runs only when the built pages could change: `app/`, `components/`, `content/`, `lib/`, `public/`, the packages, `next.config`, `lighthouserc.cjs` or the build and report scripts.
- The Playwright browser is cached per Playwright version.
- The *Unit Tests* and *AI Spell Check* workflows were removed: `verify` already runs every test and CSpell (the `main` ruleset requires no status checks today; requiring them was decided on 2026-12-06, §7).
- The Merge Gatekeeper runs only after *Build on Pass* or *AI PR Reviewer*, not after every workflow.
- Every job has `timeout-minutes`, so a stuck job cannot use up the allowance.
- Dependabot opens its PRs monthly (security updates still arrive when published).

### Dependencies (T-033)
`.github/dependabot.yml` opens grouped PRs once a month (weekly until T-059): npm (framework, runtime and dev tools, minor and patch; majors arrive separately) and GitHub Actions. Every npm version is exact and every action is pinned to a commit SHA with a version comment; `tests/scripts/dependencies.test.mjs` enforces both. Dependabot PRs get no secrets and a read-only token, so the preview deploy, the quality report comment, AI review and AI spell check skip them; verify, build (with the privacy scan of the output), E2E and Lighthouse still run. A human reviews and merges every Dependabot PR; read the release notes for any major version. TypeScript major versions are held (ignored) until typescript-eslint supports them: TypeScript 7 failed lint on 2026-12-01.

### AI review (T-031)
Workflow *AI PR Reviewer* runs the address scan and `scripts/ai-review.mjs`, both taken from the base branch together with AGENTS.md and the specs, so a PR is never reviewed by its own changed copy. PRs that change the reviewer, the agent scripts, spec lint, the tooling and guardrail tests in `tests/scripts/`, AGENTS.md or GEMINI.md are BLOCKED, and the Merge Gatekeeper (which runs from `main`) blocks them too. The reply schema is sent to the model (Gemini `responseJsonSchema`, Claude structured outputs); an invalid Gemini reply falls through to the next model, and the log records only statuses and reasons, never reply or diff text. The model must quote the diff for every finding; findings without matching evidence are dropped. The script decides the verdict: APPROVED, CHANGES_REQUESTED (verified blocker or major), BLOCKED (sensitive areas such as functions, CI, headers, the constitution, religious guidance or fund amounts; a diff too large to review in full; an incomplete checklist; the comment gives the reason, no label is added, and the Checker required by the risk tier in AGENTS.md §10 still applies) or NONE (could not run). It is advisory and never fails the job; only the address scan does. Provider: the one AI configuration in `scripts/lib/ai-defaults.mjs` (T-038): `AI_PROVIDER` = `gemini` (default, `GEMINI_API_KEY`, `GEMINI_MODELS`) or `claude` (`ANTHROPIC_API_KEY`, `CLAUDE_MODEL`). AI dictionary suggestions are off unless `AI_DICTIONARY_SUGGESTIONS=true`.

## 6. Rollback and incident response
Operational runbook (T-035, M2, written 2026-12-05).
- **Owners:** roles from the constitution. The **IT Director** is the first responder for anything technical. The **Treasurer** is told about anything touching Gift Aid or donations. The **CEO** approves production releases and is told about any incident that affects visitors' data.
- **Not yet chosen:** named people and an out-of-hours contact `[TBD: owner decision]` (`specs/11` §5.4).

### 6.1 When an alert arrives
| Alert (`specs/08` §7.0) | First checks | Fix | Tell |
|---|---|---|---|
| **Site down** (uptime monitor) | Open the site. Check the Cloudflare status page and Workers & Pages → project → Deployments | Bad deployment: **roll back** (§6.2). Cloudflare outage: wait, and post a notice on social media if it is long | CEO if over 1 hour |
| **`/api/health` keyword missing** | Open `/api/health`, which shows which form says `not-configured` | A setting was removed or renamed: restore it from the register (§7), then redeploy | — |
| **Contact or Gift Aid failures** (alert email) | The alert names the form and failure. Look at the "Ops events" tab in the failure-events Sheet. Watch the live log: Workers & Pages → project → deployment → Functions → real-time logs | `email-failed`: Gmail token expired or revoked; renew it (`docs/GMAIL-SETUP.md`). `sheet-failed`: the Apps Script deployment or secret changed; check its web app deployment and Script properties. `verification-unavailable`: Cloudflare Turnstile is having an incident; wait. `verification-misconfigured`: `TURNSTILE_SECRET_KEY` is wrong; reset it (`docs/TURNSTILE-SETUP.md`) | Treasurer for Gift Aid; the inbox owner for contact |
| **Website problem** (trial site email, T-120) | The email names the step and any PayPal code. Find the events around it with the queries in `docs/TELEMETRY.md` | `paypal token misconfigured`: check the PayPal settings (§7). Other PayPal codes: look the code up in PayPal's documentation, and give PayPal support the debug ID. `not configured`: restore the setting it names | Treasurer if a donation is affected |
| **Deployment failed** (Cloudflare notification) | The deployment log in Cloudflare and in the GitHub Actions run | The live site is unaffected: the previous deployment keeps serving. Fix in a pull request | — |
| **Suspected data exposure or leaked secret** | Which data, since when, and who could see it | **Rotate** the secret at once (§7 register, "Rotation"). Take the affected function or form off: delete its setting, so it answers "temporarily unavailable" | **CEO the same day**. The CEO decides on reporting to the ICO, which has a **72-hour** limit for reportable breaches (UK GDPR Art. 33) |

### 6.2 Rollback
| What | How | Time |
|---|---|---|
| **Website and functions** | Cloudflare → Workers & Pages → project → **Deployments** → choose the last good deployment → **Rollback to this deployment**. Or run *Deploy Production* again with the trial run ID of the last good build (within 30 days); it still needs approval | Minutes |
| **A Cloudflare setting** | Set it back from the register (§7), then redeploy so the functions pick it up | Minutes |
| **Apps Script** (queries or Gift Aid) | Redeploy the previous **version** to the same web app deployment, so the URL is unchanged: run the *Deploy Apps Script* workflow with `version` set to the previous version number (`docs/APPS-SCRIPT-DEPLOY.md`), or use Deploy → Manage deployments → edit → version in the editor | Minutes |
| **DNS / domain** (after cutover) | During the 1–3 month safety window, point DNS back at the frozen WordPress site (`specs/11` §5.3) | Up to the DNS cache time (5 minutes, lowered before cutover) |

### 6.3 Backup and recovery
| Asset | What is backed up | Where | Owner | How often | Restore tested |
|---|---|---|---|---|---|
| **Website code, content, configuration and media** (`app/`, `content/`, `public/`, `specs/`, `.github/`) | Everything, with full history | GitHub (the repository itself), plus every Cloudflare deployment as an immutable snapshot | IT Director | Every commit | Every PR builds the site from scratch. A restore is a deploy of a commit |
| **CMS content** (Decap) | The same files: the CMS writes to the repository through pull requests | GitHub | IT Director | Every edit | As above |
| **Apps Script source** | `integrations/google-sheet/*.gs`. With T-039, the deployed version number is recorded in each deploy | GitHub. Apps Script keeps its own version history | IT Director | Every change | A redeploy of a previous version (§6.2) |
| **Failure-events Sheet** (no personal data) | Nothing: events are deleted after 90 days and can be lost without harm. Contact enquiries are in the charity's mailbox only (#133), covered by the Workspace review (#136) | Google Workspace | IT Director | — | — |
| **Gift Aid Sheet** (donor data, kept 4 years, HMRC record-keeping) | Version history, plus a **monthly** encrypted export by the Treasurer | As above: Treasurer and info@ owner only. **Never in GitHub** (constitution) | Treasurer | Monthly `[proposal]`, and before every HMRC claim | Yearly, and before T-047 goes live |
| **Cloudflare configuration** (projects, custom domains, setting names, Turnstile widget, notifications) | Names and structure: the register (§7) and this runbook. Secret values can't be exported by design, so they are re-created from their source (Google, GitHub, Turnstile) | This repository (names only) | IT Director | Whenever a setting changes | The register is checked against workflows and functions by `tests/scripts/secrets-inventory.test.mjs` |
| **GitHub settings** (rulesets, environments, variables) | Names and purpose in §7 | This repository | IT Director | When changed | — |
| **WordPress** (until decommissioned) | A full backup (files and database) before cutover | An encrypted store outside the repository (`specs/11` §5.3) | IT Director | Once, before cutover, and again before deletion | Restore check before the backup is relied on |

**Rules:**
- **No donor, Gift Aid or contact personal data in GitHub**, in issues, in CI logs or in chat. This is enforced by `npm run privacy:scan` and the privacy surface tests.
- **Encrypted exports:** they live only where access is limited to named staff, and are deleted on the same schedule as the Sheet rows they copy.

## 7. Access and secrets management
**Secrets register (T-034, reviewed 2026-12-05).** Every secret and setting the site, its functions, its workflows and its Google scripts use. **No value is ever written here or anywhere in the repository.**
- **Owners are roles:** the IT Director, Treasurer and CEO (constitution).
- **Rotation periods are proposals:** they need the owner's confirmation.
- **The inventory test:** `tests/scripts/secrets-inventory.test.mjs` fails if a workflow, or a Pages Function, uses a name that isn't in these tables.

### Cloudflare Pages: function settings
Cloudflare → Workers & Pages → project → Settings → Variables and Secrets. Set them in Production. The preview and trial projects (`mwt-website-preview`, `mwt-website-test`) hold test values only, never the production Gmail credentials, the real Sheets webhooks or the production editor sign-in (`docs/CLOUDFLARE-CREDENTIALS.md` §4). Only the settings marked "Preview too" may go in Preview, and **never** with production values. For local work they go in `.dev.vars` (git-ignored). Names are listed, without values, in `.env.example`.

| Name | Kind | Used by | Purpose | Owner | Rotation |
|---|---|---|---|---|---|
| `CONTACT_TO_EMAIL` | Variable | `functions/api/contact.ts` | Inbox that receives enquiries | IT Director | When the inbox changes |
| `CONTACT_FROM_EMAIL` | Variable | contact and Gift Aid functions | Google Workspace mailbox that sends the emails (owner of the refresh token) | IT Director | When the mailbox changes |
| `GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET` | Secret | `lib/contact/gmail.ts` | Google OAuth client for the Gmail API (Internal consent screen) | IT Director | Yearly, and at once if exposed or a holder leaves |
| `GMAIL_REFRESH_TOKEN` | Secret | `lib/contact/gmail.ts` | Refresh token with only the `gmail.send` scope (can send, cannot read). Setup: `docs/GMAIL-SETUP.md` | IT Director | When the mailbox's password changes, when someone with access leaves, or at once if exposed. Revoke in the Google account first |
| `SHEETS_WEBHOOK_URL` / `SHEETS_WEBHOOK_SECRET` | Variable / Secret | `lib/contact/sheet.ts` | Failure events only (T-035; enquiries are never stored, #133): Apps Script web app URL and HMAC secret. Setup: `docs/QUERIES-SHEET-SETUP.md` | IT Director | Secret: yearly, and at once if exposed. Change it in the Script properties and here together |
| `CONTACT_COPY_ENABLED` | Variable | contact function | `true` allows "Email me a copy" (T-012; needs Turnstile) | IT Director | n/a (switch) |
| `TURNSTILE_SECRET_KEY` | Secret | contact and Gift Aid functions | Spam check for the contact and Gift Aid forms, **required by both** (T-045): without it they refuse every submission. Production environments only, never Preview. Setup and test keys: `docs/TURNSTILE-SETUP.md`. Used with the GitHub variable `TURNSTILE_SITE_KEY` (public, built into the pages) | IT Director | At once if exposed (Turnstile → Rotate secret key) |
| `GIFTAID_SHEETS_WEBHOOK_URL` / `GIFTAID_SHEETS_WEBHOOK_SECRET` | Variable / Secret | `lib/giftaid/sheet.ts`, `lib/donation/recording.ts` | Gift Aid Sheet (T-042; also the online donations feed, T-088): Apps Script web app URL and HMAC secret. Setup: `docs/GIFT-AID-SETUP.md` | Treasurer, with the IT Director | Secret: yearly, and at once if exposed |
| `DONATION_LEDGER_URL` / `DONATION_LEDGER_SECRET` | Variable / Secret | `lib/donation/appsScriptLedger.ts` | Donations Sheet (T-086 ledger, T-088 recording; one web app for both): Apps Script web app URL and HMAC secret. Not set yet: nothing is provisioned until the owner's go-ahead (#132). Access and secret-ownership assumptions: `docs/DONATION-WORKFLOW.md` | Treasurer, with the IT Director | Secret: yearly, and at once if exposed |
| `DONATION_STORE_DB` | D1 binding | `lib/donation/d1Store.ts` | Database for encrypted, short-lived donor details (T-102, OD-3). A separate database for trial and production. Not created yet. Table: `integrations/cloudflare-d1/donation-store/` | Owner | n/a (binding) |
| `DONATION_STORE_KEY` / `DONATION_STORE_KEY_PREVIOUS` | Secret | `lib/donation/d1Store.ts` | Encryption key for those details, as `<version>:<32 random bytes in base64>`; the second is set only while old records still need the last key. Different keys for trial and production, never shared. Not created yet. How to change it: `docs/DONATION-WORKFLOW.md` | Owner | Yearly, and at once if exposed or a holder leaves |
| `GIFTAID_NOTIFY_EMAIL` | Variable | Gift Aid function | Internal Gift Aid mailbox that gets a copy of each declaration (never in code or on the site) | Treasurer | When the mailbox changes |
| `RECEIPT_TEST_RECIPIENTS` | Variable | `functions/api/gift-aid.ts`, `lib/donation/receipt.ts` | Approved test addresses, comma-separated. The Gift Aid form on `*.pages.dev` accepts only these (T-113), and donation receipts go only to these unless `RECEIPT_MODE` is `live`. Unset: none are accepted | Owner | When the test mailboxes change. Not created yet |
| `RECEIPT_MODE` | Variable, **Production only** | `lib/donation/receipt.ts` | `live` sends donation receipts to any donor; anything else restricts them to the list above. It doesn't affect the Gift Aid form | Owner | n/a (switch). Not created yet |
| `PAYPAL_MODE` | Variable | PayPal functions (built, T-087) | `sandbox` (default) or `live`. One of the two controls for live payments (`04` §3, #129) | Owner | n/a (switch). Not created yet |
| `PAYPAL_LIVE_APPROVED` | Variable, **Production only** | PayPal functions (built, T-087) | The owner's own switch: `true` only after isolated sandbox trial testing has been completed successfully and the owner has then separately recorded the approval. Never set by CI, a deployment, a developer, an AI agent or the Treasurer | Owner | n/a (switch). Not created yet; unset means no live payments |
| `PAYPAL_CLIENT_ID` / `PAYPAL_CLIENT_SECRET` / `PAYPAL_WEBHOOK_ID` | Variable / Secret / Variable | PayPal functions (built, T-087) | The charity's own PayPal app. Sandbox values on the trial project; live values in Production only, never both in one place | Owner | Secret: yearly, and at once if exposed. Not created yet |
| `DONATION_PROCESSING` | Variable | `functions/api/donate/run.ts` | The switch for the donation scheduler (T-096): only `on` turns it on. Trial first | Owner | n/a (switch). Not created yet |
| `DONATION_RUN_SECRET` | Secret | `functions/api/donate/run.ts` | Signs the scheduler's requests. The same value as `RUN_SECRET` in the donations script; made by `generateRunSecret`. Never the ledger's secret. Setup: `docs/DONATION-RECOVERY.md` | Treasurer, with the IT Director | Yearly, and at once if exposed. Not created yet |
| `DONATION_ALERT_TO` / `DONATION_INTEGRATION_ALERT_TO` | Variables | `lib/donation/alertRouting.ts` | Mailboxes for donation alerts (T-100), each a comma-separated list of 1 to 20 addresses: recording and receipt problems; and PayPal, ledger, details store and mail problems. No donor data is in an alert | Owner | When staff or mailboxes change. Not created yet |
| `TELEMETRY_DB` | D1 binding, **trial only** | `lib/telemetry/store.ts` | The trial site's event record (T-120): codes and pseudonymous donation references, normally removed before 30 days. Its own database. Table: `integrations/cloudflare-d1/telemetry/`. Setup: `docs/TELEMETRY.md` | Owner | n/a (binding). Not created yet |
| `TELEMETRY_ALERT_TO` | Variable, **trial only** | `lib/telemetry/store.ts` | Who gets the trial site's problem emails: one to five addresses, comma-separated | Owner | When staff change. Not created yet |
| `GITHUB_OAUTH_CLIENT_ID` / `GITHUB_OAUTH_CLIENT_SECRET` | Variable / Secret | `functions/api/auth.ts`, `functions/api/callback.ts` | Sign-in for the website editor (`/admin/`). Callback URL `https://<host>/api/callback`. Preview too: a separate OAuth app is preferred | IT Director | Yearly, and at once if exposed |

### Google Apps Script: Script properties
These are in each script's **Project Settings → Script properties**, and never in the repository.

| Name | Script | Purpose | Owner | Rotation |
|---|---|---|---|---|
| `WEBHOOK_SECRET` | Failure events (`integrations/google-sheet/Code.gs`) | Checks each signed failure event. The same value as `SHEETS_WEBHOOK_SECRET` in Cloudflare; made by `generateSecret` | IT Director | As the Cloudflare secret |
| `RECOVERY_OWNER` | Donations (`integrations/google-sheet/Donations.gs`) | The one Google account that can retry or settle a step from the "Donation recovery" menu (T-101). A list, or anything that isn't one address, lets nobody act. Not set yet | Owner | When the owner changes |
| `ALERT_RECIPIENTS` | Failure events | Who gets failure alerts from the website (T-035; counts only). No alert is sent without it | IT Director | When staff change |
| `WEBHOOK_SECRET` | Gift Aid (`integrations/google-sheet/GiftAid.gs`) | Checks each signed declaration and online donations feed request. The same value as `GIFTAID_SHEETS_WEBHOOK_SECRET` in Cloudflare | Treasurer, with the IT Director | As the Cloudflare secret |
| `WEBHOOK_SECRET` | Donations (`integrations/google-sheet/Donations.gs`) | Checks each signed workflow request. The same value as `DONATION_LEDGER_SECRET` in Cloudflare; made by `generateSecret` | Treasurer, with the IT Director | As the Cloudflare secret |
| `RUN_URL` / `RUN_SECRET` | Donations | Where and how the one-minute trigger asks the website to do due work (T-096). `RUN_SECRET` is the same value as `DONATION_RUN_SECRET` in Cloudflare | Treasurer, with the IT Director | As the Cloudflare secret |
| `REVIEW_RECIPIENTS` | Gift Aid | Who gets the monthly and weekly counts | Treasurer | When staff change |

### GitHub secrets and variables (inventory, T-034)
These are in GitHub → Settings → Secrets and variables → Actions, or a GitHub **environment** where noted.
- **"Delete" rows** are unused once the named PR is merged. The owner deletes them in GitHub. Agents can't see or delete secrets.
- **"Review" rows** need the owner's decision first.

| Name | Kind | Used by | Purpose | Owner | Rotation | Status |
|---|---|---|---|---|---|---|
| `GITHUB_TOKEN` | Built-in | Every workflow (PR comments, labels, API reads) | Automatic, short-lived token | n/a | Automatic | Keep |
| `GEMINI_API_KEY` | Secret | AI review, spell check, PR description, Dev & Tester, review-fix, comment responder | BAU AI provider | IT Director | Yearly, and at once if exposed | Keep |
| `ANTHROPIC_API_KEY` | Secret | AI review and Dev & Tester when `AI_PROVIDER=claude` | Optional AI provider | IT Director | Yearly | **Review:** delete if Claude isn't used |
| `CLOUDFLARE_API_TOKEN` | Secret (repository) | **None** since T-034 | Old token for previews and the trial site | IT Director | n/a | **Treat as exposed. Revoke** in Cloudflare and **delete** in GitHub at cutover (`docs/CLOUDFLARE-CREDENTIALS.md` §6) |
| `CLOUDFLARE_ACCOUNT_ID` | Secret (repository, or the `preview` and `trial` environments) | Preview deploy, preview clean-up, trial deploy | The non-production Cloudflare account | IT Director | n/a (an identifier) | Keep |
| `CLOUDFLARE_PREVIEW_API_TOKEN` | Secret, **in the `preview` GitHub environment only** (restricted to `main`) | `deploy-preview.yml`, `cleanup-cloudflare-preview.yml` | Pages Edit on the non-production account only | IT Director | 90 days to a year, and at once if exposed | Not created yet (owner action) |
| `CLOUDFLARE_TRIAL_API_TOKEN` | Secret, **in the `trial` GitHub environment only** (restricted to `main`) | `deploy-test.yml` | Pages Edit on the non-production account only | IT Director | 90 days to a year, and at once if exposed | Not created yet (owner action) |
| `CLOUDFLARE_PRODUCTION_API_TOKEN` | Secret, **in the `production` GitHub environment only** | `deploy-production.yml` (manual promotion, §2) | Pages Edit on the **separate production Cloudflare account** only | IT Director | 90 days to a year, and at once if exposed | Not created yet (owner action, §2; later, with the production account) |
| `CLOUDFLARE_PRODUCTION_ACCOUNT_ID` | Secret, **in the `production` GitHub environment only** | `deploy-production.yml` | The production Cloudflare account | IT Director | n/a (an identifier) | Not created yet (with the production account) |
| `AGENT_TOKEN` | Secret | Dev & Tester and review-fix pushes (falls back to `GITHUB_TOKEN`) | Lets agent commits trigger CI | IT Director | 90 days (fine-grained token) | **Review:** delete unless the paused agents are re-enabled |
| `GDRIVE_CLIENT_ID`, `GDRIVE_CLIENT_SECRET`, `GDRIVE_REFRESH_TOKEN`, `GDRIVE_PREVIEW_FOLDER_ID` | Secret | None (Drive preview removed) | Old Drive preview | IT Director | n/a | **Delete** (unused since T-040, kamilshah/mwt-website#58); also revoke the Google OAuth client |
| `OPENAI_API_KEY` | Secret | None | Old fallback | IT Director | n/a | **Delete** (unused since T-038, kamilshah/mwt-website#59) |
| `AI_PROVIDER` | Variable | AI review and Dev & Tester | `gemini` (default) or `claude` | IT Director | n/a | Keep |
| `GEMINI_MODELS`, `CLAUDE_MODEL`, `CLAUDE_EFFORT` | Variable | Model choice (`scripts/lib/ai-defaults.mjs`) | Optional | IT Director | n/a | Keep |
| `AGENT_PROVIDER`, `AI_REVIEW_PROVIDER`, `CLAUDE_REVIEW_MODEL`, `SPELLCHECK_MODEL`, `PR_DESCRIPTION_MODEL`, `OPENAI_BASE_URL` | Variable | Older AI settings. `AGENT_PROVIDER`, `AI_REVIEW_PROVIDER` and `CLAUDE_REVIEW_MODEL` are still read as fallbacks | None once `AI_PROVIDER` is set | IT Director | n/a | **Review, then delete:** set `AI_PROVIDER` first if any was `claude`. Then the fallbacks can be removed from the workflows in a follow-up PR |
| `AI_DICTIONARY_SUGGESTIONS` | Variable | AI spell check | `true` turns on dictionary suggestions | IT Director | n/a | Keep (optional) |
| `GATEKEEPER_MERGE_ENABLED` | Variable | Merge Gatekeeper | `true` lets it auto-merge | IT Director | n/a | Keep **unset** (auto-merge off) |
| `TURNSTILE_SITE_KEY`, `QUERIES_STORED`, `CONTACT_COPY_ENABLED`, `GIFTAID_FORM_ENABLED` | Variable | Builds (preview, test, production) | Build-time form switches and the public Turnstile site key | IT Director | n/a | Keep, except `QUERIES_STORED`: no effect since #133, so it can be deleted |
| `PRODUCTION_DEPLOY_ENABLED`, `CF_PRODUCTION_PROJECT` | Variable | Production promotion | Production switch and Pages project (default `mwt-website`) | IT Director, with CEO approval | n/a | Keep (`PRODUCTION_DEPLOY_ENABLED` unset: production off) |
| `TEST_DEPLOY_ENABLED`, `CF_TEST_PROJECT` | Variable | Trial site deploy | Switch (only `true` turns it on; unset means off) and Pages project (default `mwt-website-test`) | IT Director | n/a | Keep |
| `CLASP_CREDENTIALS` | Secret, **in the `apps-script` and `gift-aid-deploy` GitHub environments only**, from two different Google accounts (#135) | `deploy-apps-script.yml` (T-039) | Google sign-in (the `.clasprc.json` contents) of the account that maintains that script. The Gift Aid one is used only after the Treasurer and then, separately, the owner approve (two different people) | IT Director | When that person leaves, and at once if exposed. Revoke at myaccount.google.com → Security → Third-party access | Not created yet (owner action, `docs/APPS-SCRIPT-DEPLOY.md`) |
| `QUERIES_SCRIPT_ID`, `QUERIES_DEPLOYMENT_ID`, `GIFTAID_SCRIPT_ID`, `GIFTAID_DEPLOYMENT_ID` | Variable, in the `apps-script` (queries) and `gift-aid-deploy` (Gift Aid) environments | `deploy-apps-script.yml` (T-039) | Which Apps Script project and web app deployment to update. Identifiers, not secrets | IT Director | n/a | Not created yet |
| `GIFTAID_TREASURER_GITHUB_ID` | Variable, in the `gift-aid-deploy` environment | `deploy-apps-script.yml` (#135) | The Treasurer's numeric GitHub account ID. Gift Aid runs stop unless that account is the only reviewer of `gift-aid-treasurer` and approved the run | IT Director | When the Treasurer changes | Not created yet |
| `GOOGLE_ADS_WIF_PROVIDER` | Secret, **in the `google-ads` GitHub environment only** | `google-ads-check.yml` (T-117) | Which Google trust rule the job signs in through. No key is stored: Google accepts only this workflow, started by hand, in that environment on `main` | Owner | n/a (an identifier). To stop access: `docs/GOOGLE-ADS-SETUP.md` §7 | Created by the owner; changed on 2026-12-31 with the Google Cloud project, after the passing test run |
| `GOOGLE_ADS_TEST_SERVICE_ACCOUNT`, `GOOGLE_ADS_TEST_MANAGER_ID`, `GOOGLE_ADS_TEST_CUSTOMER_ID` | Secret, in the `google-ads` environment | `google-ads-check.yml` (T-117) | The test service account and the test Google Ads accounts. Identifiers, kept as secrets because GitHub prints variables in public logs | Owner | n/a | Created by the owner; the service account changed on 2026-12-31 with the Google Cloud project, after the passing test run |
| `GOOGLE_ADS_LIVE_SERVICE_ACCOUNT`, `GOOGLE_ADS_LIVE_CUSTOMER_ID` | Secret, in the `google-ads` environment | `google-ads-check.yml` (T-117) | The live service account and the charity's Google Ads account. Added only after the test-account run passes | Owner | n/a. Remove the service account in Google Ads at once if misused | Created by the owner on 2026-12-31 |
| `ADS_GOOGLE_CLIENT_ID`, `ADS_GOOGLE_CLIENT_SECRET`, `ADS_ACCOUNT`, `ADS_CUSTOMER_ID`, `ADS_LOGIN_CUSTOMER_ID`, `ADS_OWNER`, `ADS_APPROVERS` | Cloudflare Pages settings of each environment, not GitHub; the client secret, account numbers and emails as secrets | `functions/api/staff/` (T-129) | The staff ads page's Google sign-in, which account it uploads to, and who may approve. The client can't reach Google Ads without an approver signing in | Owner | The client secret at once if exposed; the approver list when people change | Not created yet (`docs/STAFF-ADS-SETUP.md` §3) |

**Editor (CMS) access (T-034, checked 2026-12-05):**
- **Who can edit:** anyone can sign in with GitHub at `/admin/`, but **saving needs write access to this repository**. The editor works through branches and pull requests (`publish_mode: editorial_workflow`; open authoring is off). So the people who can edit are exactly the repository's collaborators with write access. Every change still needs an approved pull request to reach `main`.
- **Sign-in safety:** the sign-in uses a one-time `state` cookie. The token is posted only to this site's own window. Failures show fixed messages only (`tests/unit/cms-auth.test.mjs`).
- **Defence in depth (owner action, free):** put `/admin/*` behind Cloudflare Access for named staff accounts.

**Private endpoints:** the site has none of its own. The two Apps Script web apps must be "Anyone" so the website can reach them, but they accept only requests signed with their HMAC secret and less than 5 minutes old (`integrations/google-sheet/*.gs`; tests in `tests/unit/giftaid.test.mjs` and `tests/unit/queries-sheet.test.mjs`).

**Secrets never reach the browser:**
- Browser code reads only `NEXT_PUBLIC_*` settings, and none of those is a secret (the Turnstile site key is public by design).
- Browser code never imports the server-only modules.
- Workflows never pass a `secrets.*` value into a `NEXT_PUBLIC_*` setting.

`tests/scripts/secret-leakage.test.mjs` checks all three.

**PayPal on the basket page only (T-105, #197; owner, DD-3 on #150, 2026-12-28):**
- `public/_headers` gives `/donate/basket` and `/donate/basket/` their own Content-Security-Policy: the site-wide one plus `https://*.paypal.com` and `https://*.paypalobjects.com` for scripts, styles, images, connections and frames, as PayPal documents for its buttons (developer.paypal.com/sdk/js/csp). The third domain on PayPal's list, for its US-only service, is left out. Every other header, and every other page, stays as strict as before, including `payment=()`; the sandbox trial checks that PayPal's buttons work with it.
- PayPal's script loads only while `onlinePayment` is true. The page asks `GET /api/donate/config` for the public client ID, which is given out only when the two-switch rule (`04` §3) is met.
- The site moves between pages without a full load, and the browser then keeps the first page's policy. So while online payment is on, the basket page loads itself afresh when it is reached from another page, and so does the page a donor moves on to. If the browser refused to save the basket, loading afresh would lose it, so the page keeps the basket and offers bank transfer instead (T-109). While online payment is off nothing is reloaded, so a page reached from the basket keeps the basket's policy until its next full load; no page asks for PayPal's script then.

**Website editor sign-in (`functions/api/auth.ts`):** the repository is public (owner decision, 2026-12-02), so the GitHub OAuth app asks for the `public_repo` scope only: the editor can open pull requests here but cannot reach any private repository the signed-in account has. If the repository is ever made private again, the scope must go back to `repo`. `[TBD]` Replace it with a GitHub App installed on this repository only (Contents and Pull requests: read and write) when the editor is used by people other than the owner.

**Public repository (2026-12-02):** the code is public; keys stay in GitHub and Cloudflare settings, whose values nobody can read back. Guardrails:
- No workflow uses `pull_request_target`. A job run for a pull request may only use a secret (other than `GITHUB_TOKEN`) behind a same-repository check, so forks run the tests without secrets (`tests/scripts/workflow-guardrails.test.mjs`).
- `/ai-fix` comments only run for the owner, members and collaborators, on same-repository PRs.
- `SECURITY.md` says how to report a problem privately; `.github/CODEOWNERS` names the owner for CI, scripts, server code, headers, the editor config, agent rules and dependencies, and (T-078) the pinned deploy toolchain `tools/`, the guardrail tests `tests/scripts/`, npm and Wrangler configuration and `next.config.ts`; `tests/scripts/codeowners.test.mjs` keeps every entry.
- Owner settings (not in code): secret scanning and push protection on; Dependabot alerts on; private vulnerability reporting on; fork PR workflows need approval for all external contributors; write access only for trusted people.
- **The `main` ruleset** (owner decision, 2026-12-06, #125; the owner applies it in GitHub, `11` §5.4 decision 9):
  - Required status checks must pass (owner, OD-4): `verify`, `build` and `e2e` from *Build on Pass* (docs-only PRs skip `build` and `e2e`, §5, and GitHub counts a skipped required check as passing), not `report` (Lighthouse timing varies between runs) and not the AI review (advisory, `AGENTS.md` §8a).
  - "Require review from Code Owners" is on, for paths in `.github/CODEOWNERS`.
  - No routine administrator bypass (owner, 2026-12-09, and OD-4 on #150, 2026-12-23; this replaces the 2026-12-06 bypass setting). GitHub doesn't let authors approve their own PRs, so implementation PRs are opened from a contributor account other than the owner's.
  - One one-off exception covers the PRs already opened from the owner's account. The owner records exactly which PRs, and why, when applying the ruleset. It isn't a standing permission. Any later emergency exception is separately authorised and recorded on the PR.

The Pages Functions are bundled once from a full checkout: in the PR build for previews, and in *Deploy Trial Site* for the trial site and production. Every deploy uploads that bundle with `--no-bundle` (§2).
## 8. DNS and hosting runbook (IONOS)
Not yet. The launch gate, target environments and cutover/WordPress removal plan are in `11-plan-and-tasks.md` §5. Do not change DNS or IONOS until that gate is fully ticked.
