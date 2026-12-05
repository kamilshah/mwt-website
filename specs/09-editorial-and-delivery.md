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
Contact form function settings (Cloudflare Pages → Settings → Variables and secrets, Production and Preview; local: `.dev.vars`, git-ignored). Names are listed in `.env.example`, which never holds values:

| Name | Kind | Purpose |
|---|---|---|
| `CONTACT_TO_EMAIL` | Variable | Inbox that receives enquiries |
| `CONTACT_FROM_EMAIL` | Variable | Google Workspace mailbox that sends the notification (owner of the refresh token) |
| `GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET` | Secret | Google OAuth client for the Gmail API (Internal consent screen) |
| `GMAIL_REFRESH_TOKEN` | Secret | Refresh token with only the `gmail.send` scope (can send, cannot read). Setup: `docs/GMAIL-SETUP.md` |
| `SHEETS_WEBHOOK_URL` / `SHEETS_WEBHOOK_SECRET` | Variable / Secret | Queries Sheet (T-011): Apps Script web app URL and HMAC secret; setup `docs/QUERIES-SHEET-SETUP.md` |
| `CONTACT_COPY_ENABLED` | Variable | `true` allows "Email me a copy" (T-012; needs Turnstile) |
| `TURNSTILE_SECRET_KEY` | Secret | Spam check for the contact and Gift Aid forms, **required by both** (T-045): without it they refuse every submission. Production environments only, never Preview. Setup and test keys: `docs/TURNSTILE-SETUP.md`. Used with the GitHub variable `TURNSTILE_SITE_KEY` (public, built into the pages) |
| `GIFTAID_SHEETS_WEBHOOK_URL` / `GIFTAID_SHEETS_WEBHOOK_SECRET` | Variable / Secret | Gift Aid Sheet (T-042): Apps Script web app URL and HMAC secret; setup `docs/GIFT-AID-SETUP.md` |
| `GIFTAID_NOTIFY_EMAIL` | Variable | Internal Gift Aid mailbox that gets a copy of each declaration (never in code or on the site) |
| `GITHUB_OAUTH_CLIENT_ID` / `GITHUB_OAUTH_CLIENT_SECRET` | Variable / Secret | Sign-in for the website editor (`/admin/`); callback URL `https://<host>/api/callback` |

### GitHub secrets and variables (inventory, T-034)
Every secret and variable the workflows use (Settings → Secrets and variables → Actions). `tests/scripts/secrets-inventory.test.mjs` fails if a workflow uses a name that is not in this table, or a Pages Function reads a setting missing from the table above. "Delete" rows are no longer used once the named PR is merged; delete them in GitHub then. The values are never in the repository.

| Name | Kind | Used by | Status |
|---|---|---|---|
| `GITHUB_TOKEN` | Built-in | Every workflow (PR comments, labels, API reads) | Keep (automatic) |
| `GEMINI_API_KEY` | Secret | AI review, spell check, PR description, Dev & Tester, review-fix, comment responder | Keep (BAU provider) |
| `ANTHROPIC_API_KEY` | Secret | AI review and Dev & Tester when `AI_PROVIDER=claude` | Keep only if Claude is used |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Secret | Preview deploy, preview clean-up, production (and trial) deploy | Keep |
| `AGENT_TOKEN` | Secret | Dev & Tester and review-fix pushes, so CI runs on agent commits (falls back to `GITHUB_TOKEN`) | Keep only if the paused agents are re-enabled; a fine-grained token for this repository only |
| `GDRIVE_CLIENT_ID`, `GDRIVE_CLIENT_SECRET`, `GDRIVE_REFRESH_TOKEN`, `GDRIVE_PREVIEW_FOLDER_ID` | Secret | Drive Preview workflows | Delete after T-040 (kamilshah/mwt-website#58); also revoke the Google OAuth client |
| `OPENAI_API_KEY` | Secret | Old fallback for spell check and PR description | Delete after T-038 (kamilshah/mwt-website#59) |
| `AI_PROVIDER` | Variable | `gemini` (default) or `claude` for the AI review and Dev & Tester | Added by T-038; set only for Claude |
| `GEMINI_MODELS`, `CLAUDE_MODEL`, `CLAUDE_EFFORT` | Variable | Model choice (`scripts/lib/ai-defaults.mjs`) | Keep (optional) |
| `AGENT_PROVIDER`, `AI_REVIEW_PROVIDER`, `CLAUDE_REVIEW_MODEL`, `SPELLCHECK_MODEL`, `PR_DESCRIPTION_MODEL`, `OPENAI_BASE_URL` | Variable | Older AI settings | Delete after T-038 (set `AI_PROVIDER` first if any was `claude`) |
| `AI_DICTIONARY_SUGGESTIONS` | Variable | `true` turns on AI dictionary suggestions | Keep (optional) |
| `GATEKEEPER_MERGE_ENABLED` | Variable | `true` lets the Merge Gatekeeper auto-merge | Keep unset (auto-merge off) |
| `TURNSTILE_SITE_KEY`, `QUERIES_STORED`, `CONTACT_COPY_ENABLED`, `GIFTAID_FORM_ENABLED` | Variable | Build-time form switches | Keep |
| `PRODUCTION_DEPLOY_ENABLED`, `CF_PRODUCTION_PROJECT` | Variable | Production deploy switch and Pages project (default `mwt-website`) | Keep |
| `TEST_DEPLOY_ENABLED`, `CF_TEST_PROJECT` | Variable | Trial site deploy switch (`false` turns it off) and Pages project (default `mwt-website-test`) | Keep (added with the trial site, kamilshah/mwt-website#56) |

**Website editor sign-in (`functions/api/auth.ts`):** the repository is public (owner decision, 2026-12-02), so the GitHub OAuth app asks for the `public_repo` scope only: the editor can open pull requests here but cannot reach any private repository the signed-in account has. If the repository is ever made private again, the scope must go back to `repo`. `[TBD]` Replace it with a GitHub App installed on this repository only (Contents and Pull requests: read and write) when the editor is used by people other than the owner.

**Public repository (2026-12-02):** the code is public; keys stay in GitHub and Cloudflare settings, whose values nobody can read back. Guardrails:
- No workflow uses `pull_request_target`. A job run for a pull request may only use a secret (other than `GITHUB_TOKEN`) behind a same-repository check, so forks run the tests without secrets (`tests/scripts/workflow-guardrails.test.mjs`).
- `/ai-fix` comments only run for the owner, members and collaborators, on same-repository PRs.
- `SECURITY.md` says how to report a problem privately; `.github/CODEOWNERS` names the owner for CI, scripts, server code, headers, the editor config, agent rules and dependencies.
- Owner settings (not in code): secret scanning and push protection on; Dependabot alerts on; private vulnerability reporting on; fork PR workflows need approval for all external contributors; "Require review from Code Owners" in the `main` ruleset; write access only for trusted people.

The preview deploy job checks out `functions/`, `lib/contact/` and `lib/giftaid/` (sparse checkout) so `wrangler pages deploy dist` uploads the Pages Function with the static site. Production deployment: `[TBD]`.
## 8. DNS and hosting runbook (IONOS)
Not yet. The launch gate, target environments and cutover/WordPress removal plan are in `11-plan-and-tasks.md` §5. Do not change DNS or IONOS until that gate is fully ticked.
