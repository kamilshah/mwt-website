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
| Preview (per PR/branch) | `https://<branch>.mwt-website-preview.pages.dev` (posted on each PR) | CEO/volunteer review. Deleted automatically when the PR is merged or closed (workflow *Clean Up Cloudflare Preview*, `scripts/delete-branch-previews.mjs`) |
| Trial (test) | `https://mwt-website-test.pages.dev` (noindex) | User trials. Deployed from `main` by *Deploy Trial Site* on every merge (off with `TEST_DEPLOY_ENABLED=false`; project name `CF_TEST_PROJECT`, default `mwt-website-test`). Shows a "Test version" banner (`components/layout/TestSiteBanner.tsx`, build variable `NEXT_PUBLIC_SITE_ENV=test`). Emails from any `*.pages.dev` or local host get "[TEST]" in the subject (`lib/contact/environment.ts`). Its forms need the production Cloudflare settings added to this project. |
| Production | `https://mercywelfaretrust.com` (until DNS is switched: `https://<CF_PRODUCTION_PROJECT>.pages.dev`, noindex) | Deployed from `main` by *Deploy Production* once `PRODUCTION_DEPLOY_ENABLED=true`; DNS switch at IONOS `[TBD]` |

## 2. Branching and release
Branch naming, PR template, merge rules, who may merge.

## 3. Content publishing flow
Draft → AI-assisted Markdown → PR → preview URL → Treasurer fund-code check → CEO approval → merge → deploy → revalidate.
- Campaign media arrives through Google Drive `Campaigns/<slug>/` with alt text and a consent reference (`06-content-model.md` §5).
- Periodic refresh: the Zakat pages' silver nisab £ value (612.36g × current silver price) is refreshed **monthly** by workflow *Update nisab* (`.github/workflows/update-nisab.yml`, `scripts/update-nisab.mjs`, T-050): on the 1st it reads the silver spot price (api.gold-api.com, US$ per troy ounce) and the ECB US$→£ rate (api.frankfurter.app), both free and keyless, and opens a pull request changing only the £ value, £ per gram and date in `content/funds.json` and the dated sentence in the Zakat guide; a person checks and merges it. It refuses to update (the run fails, nothing changes) if a source answers oddly, silver is outside £0.30–£10/g, or the value moves more than 30%. The value is always shown with its "as of" date; seasonal funds (Ramadan 2027) are reviewed before each season.
- Deferred until confirmed: checkout details (PayPal, Santander, JustGiving, MuslimGiving) and GA4/Google Ads conversion mappings.

Non-technical editing: staff use the website editor at `/admin/` (guide: `docs/EDITING.md`). Each saved page is a pull request ("draft" → "ready") that runs the checks above and gets a preview link; the CEO approves by merging.

## 4. Approval matrix
| Change type | Author | Reviewer | Approver |
|---|---|---|---|
| Seasonal campaign | Volunteer | Treasurer | CEO |
| Policy text (100% donation, Gift Aid, privacy) | IT Director | Treasurer | CEO + Trustees |
| Code/infra | | | IT Director |

## 5. CI checks
- [x] Privacy scan (addresses/postcodes/email) — `npm run privacy:scan`, on source and built output
- [x] CSpell — `npm run spellcheck` (the same all-files command CI runs, so `.gs` and other files are checked locally too)
- [x] Type check, lint, build — `npm run typecheck`, `npm run lint`, `npm run build`
- [x] Unit and component tests — `npm test` (Vitest + `node:test` in `tests/unit/`)
- [x] End-to-end tests — `npm run test:e2e` locally (builds first); in CI the `e2e` job runs `npx playwright test` on the build job's artifact, so the tested site is the deployed site
- [x] Spec lint — `npm run spec:lint` (also part of `npm test`)
- [x] Image upload check — `npm run images:check`
- [x] Content page check — `npm run content:check` (front matter and body rules)
- [x] Accessibility (axe) — `tests/e2e/a11y.spec.mjs`
- [x] Lighthouse thresholds — job `report` in Build on Pass
- [ ] Link check
- [x] Frontmatter validation for `content/pages` (campaign Markdown: `[TBD]`)

### Pipeline shape (T-032)
*Build on Pass*: `verify` (lint, types, all unit tests, spellcheck, privacy scan) → `build` (one build per run, privacy scan of the output, artifact `mwt-preview-dist`; on `main` also caches page weights) → in parallel `e2e` (Playwright on the artifact), `report` (Lighthouse and page weight vs `main`, PR comment) and `deploy-preview-comment` (Cloudflare preview). A new push to a PR cancels its older run. Job `ai-spellcheck` (AI spelling report as a PR comment, never pushes) runs only when CSpell failed in `verify`.

### CI minutes (T-059)
Actions minutes are billed once the repository is private, so CI does only the work a change needs:
- A PR that only changes docs (`specs/`, `docs/`, `.claude/` or Markdown at the root) runs `verify` only; `build`, `e2e`, the preview and the report skip. Anything else, including tests, scripts and workflows, runs the full pipeline.
- `report` (Lighthouse, about 3 minutes) runs only when the built pages could change: `app/`, `components/`, `content/`, `lib/`, `public/`, the packages, `next.config`, `lighthouserc.cjs` or the build and report scripts.
- The Playwright browser is cached per Playwright version.
- The *Unit Tests* and *AI Spell Check* workflows were removed: `verify` already runs every test and CSpell (the `main` ruleset requires no status checks).
- The Merge Gatekeeper runs only after *Build on Pass* or *AI PR Reviewer*, not after every workflow.
- Every job has `timeout-minutes`, so a stuck job cannot use up the allowance.
- Dependabot opens its PRs monthly (security updates still arrive when published).

### Dependencies (T-033)
`.github/dependabot.yml` opens grouped PRs once a month (weekly until T-059): npm (framework, runtime and dev tools, minor and patch; majors arrive separately) and GitHub Actions. Every npm version is exact and every action is pinned to a commit SHA with a version comment; `tests/scripts/dependencies.test.mjs` enforces both. Dependabot PRs get no secrets and a read-only token, so the preview deploy, the quality report comment, AI review and AI spell check skip them; verify, build (with the privacy scan of the output), E2E and Lighthouse still run. A human reviews and merges every Dependabot PR; read the release notes for any major version. TypeScript major versions are held (ignored) until typescript-eslint supports them: TypeScript 7 failed lint on 2026-12-01.

### AI review (T-031)
Workflow *AI PR Reviewer* runs the address scan and `scripts/ai-review.mjs`, both taken from the base branch together with AGENTS.md and the specs, so a PR is never reviewed by its own changed copy. PRs that change the reviewer, the agent scripts, spec lint, the tooling and guardrail tests in `tests/scripts/`, AGENTS.md or GEMINI.md are NEEDS_HUMAN, and the Merge Gatekeeper (which runs from `main`) escalates them too. The reply schema is sent to the model (Gemini `responseJsonSchema`, Claude structured outputs); an invalid Gemini reply falls through to the next model, and the log records only statuses and reasons, never reply or diff text. The model must quote the diff for every finding; findings without matching evidence are dropped. The script decides the verdict: APPROVED, CHANGES_REQUESTED (verified blocker or major), NEEDS_HUMAN (sensitive areas such as functions, CI, headers, the constitution, religious guidance or fund amounts; a diff too large to review in full; an incomplete checklist; adds the `needs-human` label) or NONE (could not run). It is advisory and never fails the job; only the address scan does. Provider: the one AI configuration in `scripts/lib/ai-defaults.mjs` (T-038): `AI_PROVIDER` = `gemini` (default, `GEMINI_API_KEY`, `GEMINI_MODELS`) or `claude` (`ANTHROPIC_API_KEY`, `CLAUDE_MODEL`). AI dictionary suggestions are off unless `AI_DICTIONARY_SUGGESTIONS=true`.

## 6. Rollback and incident response
## 7. Access and secrets management
**Secrets register (T-034, reviewed 2026-12-05).** Every secret and setting the site, its functions, its workflows and its Google scripts use. **No value is ever written here or anywhere in the repository.**
- **Owners are roles:** the IT Director, Treasurer and CEO (constitution).
- **Rotation periods are proposals:** they need the owner's confirmation.
- **The inventory test:** `tests/scripts/secrets-inventory.test.mjs` fails if a workflow, or a Pages Function, uses a name that isn't in these tables.

### Cloudflare Pages: function settings
Cloudflare → Workers & Pages → project → Settings → Variables and Secrets. Set them in Production. Only the settings marked "Preview too" may go in Preview, and **never** with production values. For local work they go in `.dev.vars` (git-ignored). Names are listed, without values, in `.env.example`.

| Name | Kind | Used by | Purpose | Owner | Rotation |
|---|---|---|---|---|---|
| `CONTACT_TO_EMAIL` | Variable | `functions/api/contact.ts` | Inbox that receives enquiries | IT Director | When the inbox changes |
| `CONTACT_FROM_EMAIL` | Variable | contact and Gift Aid functions | Google Workspace mailbox that sends the emails (owner of the refresh token) | IT Director | When the mailbox changes |
| `GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET` | Secret | `lib/contact/gmail.ts` | Google OAuth client for the Gmail API (Internal consent screen) | IT Director | Yearly, and at once if exposed or a holder leaves |
| `GMAIL_REFRESH_TOKEN` | Secret | `lib/contact/gmail.ts` | Refresh token with only the `gmail.send` scope (can send, cannot read). Setup: `docs/GMAIL-SETUP.md` | IT Director | When the mailbox's password changes, when someone with access leaves, or at once if exposed. Revoke in the Google account first |
| `SHEETS_WEBHOOK_URL` / `SHEETS_WEBHOOK_SECRET` | Variable / Secret | `lib/contact/sheet.ts` | Queries Sheet (T-011): Apps Script web app URL and HMAC secret. Setup: `docs/QUERIES-SHEET-SETUP.md` | IT Director | Secret: yearly, and at once if exposed. Change it in the Script properties and here together |
| `CONTACT_COPY_ENABLED` | Variable | contact function | `true` allows "Email me a copy" (T-012; needs Turnstile) | IT Director | n/a (switch) |
| `TURNSTILE_SECRET_KEY` | Secret | contact and Gift Aid functions | Spam check for the contact and Gift Aid forms, **required by both** (T-045): without it they refuse every submission. Production environments only, never Preview. Setup and test keys: `docs/TURNSTILE-SETUP.md`. Used with the GitHub variable `TURNSTILE_SITE_KEY` (public, built into the pages) | IT Director | At once if exposed (Turnstile → Rotate secret key) |
| `GIFTAID_SHEETS_WEBHOOK_URL` / `GIFTAID_SHEETS_WEBHOOK_SECRET` | Variable / Secret | `lib/giftaid/sheet.ts` | Gift Aid Sheet (T-042): Apps Script web app URL and HMAC secret. Setup: `docs/GIFT-AID-SETUP.md` | Treasurer, with the IT Director | Secret: yearly, and at once if exposed |
| `GIFTAID_NOTIFY_EMAIL` | Variable | Gift Aid function | Internal Gift Aid mailbox that gets a copy of each declaration (never in code or on the site) | Treasurer | When the mailbox changes |
| `GITHUB_OAUTH_CLIENT_ID` / `GITHUB_OAUTH_CLIENT_SECRET` | Variable / Secret | `functions/api/auth.ts`, `functions/api/callback.ts` | Sign-in for the website editor (`/admin/`). Callback URL `https://<host>/api/callback`. Preview too: a separate OAuth app is preferred | IT Director | Yearly, and at once if exposed |

### Google Apps Script: Script properties
These are in each script's **Project Settings → Script properties**, and never in the repository.

| Name | Script | Purpose | Owner | Rotation |
|---|---|---|---|---|
| `SHEETS_WEBHOOK_SECRET` | Queries (`integrations/google-sheet/Code.gs`) | Checks each signed query (same value as in Cloudflare) | IT Director | As the Cloudflare secret |
| `REPORT_RECIPIENTS` | Queries | Who gets the weekly summary (counts only) | IT Director | When staff change |
| `GIFTAID_SHEETS_WEBHOOK_SECRET` | Gift Aid (`integrations/google-sheet/GiftAid.gs`) | Checks each signed declaration | Treasurer, with the IT Director | As the Cloudflare secret |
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
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Secret | Preview deploy, preview clean-up, test and production deploy | Deploy to Cloudflare Pages | IT Director | Yearly, and at once if exposed | Keep. **Review (too broad):** the same token deploys PR previews and production. Recommended: a second token in the `production` GitHub environment, which then overrides the repository one for production deploys, and narrow the repository token |
| `AGENT_TOKEN` | Secret | Dev & Tester and review-fix pushes (falls back to `GITHUB_TOKEN`) | Lets agent commits trigger CI | IT Director | 90 days (fine-grained token) | **Review:** delete unless the paused agents are re-enabled |
| `GDRIVE_CLIENT_ID`, `GDRIVE_CLIENT_SECRET`, `GDRIVE_REFRESH_TOKEN`, `GDRIVE_PREVIEW_FOLDER_ID` | Secret | None (Drive preview removed) | Old Drive preview | IT Director | n/a | **Delete** (unused since T-040, kamilshah/mwt-website#58); also revoke the Google OAuth client |
| `OPENAI_API_KEY` | Secret | None | Old fallback | IT Director | n/a | **Delete** (unused since T-038, kamilshah/mwt-website#59) |
| `AI_PROVIDER` | Variable | AI review and Dev & Tester | `gemini` (default) or `claude` | IT Director | n/a | Keep |
| `GEMINI_MODELS`, `CLAUDE_MODEL`, `CLAUDE_EFFORT` | Variable | Model choice (`scripts/lib/ai-defaults.mjs`) | Optional | IT Director | n/a | Keep |
| `AGENT_PROVIDER`, `AI_REVIEW_PROVIDER`, `CLAUDE_REVIEW_MODEL`, `SPELLCHECK_MODEL`, `PR_DESCRIPTION_MODEL`, `OPENAI_BASE_URL` | Variable | Older AI settings. `AGENT_PROVIDER`, `AI_REVIEW_PROVIDER` and `CLAUDE_REVIEW_MODEL` are still read as fallbacks | None once `AI_PROVIDER` is set | IT Director | n/a | **Review, then delete:** set `AI_PROVIDER` first if any was `claude`. Then the fallbacks can be removed from the workflows in a follow-up PR |
| `AI_DICTIONARY_SUGGESTIONS` | Variable | AI spell check | `true` turns on dictionary suggestions | IT Director | n/a | Keep (optional) |
| `GATEKEEPER_MERGE_ENABLED` | Variable | Merge Gatekeeper | `true` lets it auto-merge | IT Director | n/a | Keep **unset** (auto-merge off) |
| `TURNSTILE_SITE_KEY`, `QUERIES_STORED`, `CONTACT_COPY_ENABLED`, `GIFTAID_FORM_ENABLED` | Variable | Builds (preview, test, production) | Build-time form switches and the public Turnstile site key | IT Director | n/a | Keep |
| `PRODUCTION_DEPLOY_ENABLED`, `CF_PRODUCTION_PROJECT` | Variable | Production deploy | Production deploy switch and Pages project (default `mwt-website`) | IT Director, with CEO approval | n/a | Keep |
| `TEST_DEPLOY_ENABLED`, `CF_TEST_PROJECT` | Variable | Trial site deploy | Switch (`false` turns it off) and Pages project (default `mwt-website-test`) | IT Director | n/a | Keep |
| `CLASP_CREDENTIALS` | Secret, **in the `apps-script` GitHub environment only** | `deploy-apps-script.yml` (T-039) | Google sign-in (the `.clasprc.json` contents) of the account that maintains the two scripts | IT Director | When that person leaves, and at once if exposed. Revoke at myaccount.google.com → Security → Third-party access | Not created yet (owner action, `docs/APPS-SCRIPT-DEPLOY.md`) |
| `QUERIES_SCRIPT_ID`, `QUERIES_DEPLOYMENT_ID`, `GIFTAID_SCRIPT_ID`, `GIFTAID_DEPLOYMENT_ID` | Variable, in the `apps-script` environment | `deploy-apps-script.yml` (T-039) | Which Apps Script project and web app deployment to update. Identifiers, not secrets | IT Director | n/a | Not created yet |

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

**Website editor sign-in (`functions/api/auth.ts`):** the repository is public (owner decision, 2026-12-02), so the GitHub OAuth app asks for the `public_repo` scope only: the editor can open pull requests here but cannot reach any private repository the signed-in account has. If the repository is ever made private again, the scope must go back to `repo`. `[TBD]` Replace it with a GitHub App installed on this repository only (Contents and Pull requests: read and write) when the editor is used by people other than the owner.

**Public repository (2026-12-02):** the code is public; keys stay in GitHub and Cloudflare settings, whose values nobody can read back. Guardrails:
- No workflow uses `pull_request_target`. A job run for a pull request may only use a secret (other than `GITHUB_TOKEN`) behind a same-repository check, so forks run the tests without secrets (`tests/scripts/workflow-guardrails.test.mjs`).
- `/ai-fix` comments only run for the owner, members and collaborators, on same-repository PRs.
- `SECURITY.md` says how to report a problem privately; `.github/CODEOWNERS` names the owner for CI, scripts, server code, headers, the editor config, agent rules and dependencies.
- Owner settings (not in code): secret scanning and push protection on; Dependabot alerts on; private vulnerability reporting on; fork PR workflows need approval for all external contributors; "Require review from Code Owners" in the `main` ruleset; write access only for trusted people.

The preview deploy job checks out `functions/`, `lib/contact/` and `lib/giftaid/` (sparse checkout) so `wrangler pages deploy dist` uploads the Pages Function with the static site. Production deployment: `[TBD]`.
## 8. DNS and hosting runbook (IONOS)
Not yet. The launch gate, target environments and cutover/WordPress removal plan are in `11-plan-and-tasks.md` §5. Do not change DNS or IONOS until that gate is fully ticked.
