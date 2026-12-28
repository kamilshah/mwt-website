# mwt-website

Website for **Mercy Welfare Trust** (UK Registered Charity 1147907): a Next.js rebuild of the
existing site at <https://mercywelfaretrust.com>. Public contact: info@mercywelfaretrust.com.

## Getting started

Requires Node.js 22.18 or later: the tests load TypeScript files directly, which Node does without a flag from v22.18.0.

```bash
npm ci
npm run dev        # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm run build` | Static export to `out/`, copied to `dist/` with `dist/preview.zip` |
| `npm run preview:local` | Serves `dist/` at http://127.0.0.1:4173 |
| `npm test` | Vitest component tests and `node:test` unit/guardrail tests (`tests/unit/`) |
| `npm run test:e2e` | Builds the site, then runs Playwright end-to-end tests (`tests/e2e/`, desktop and mobile) |
| `npm run check` | Lint, type check, tests, spell check and privacy scan (run before every PR) |
| `npm run quality` | After `npm run build`: Lighthouse CI against `dist/` (budgets in `lighthouserc.cjs`) and page weights |

## Editing content

Staff and volunteers edit pages in the website editor at `/admin/` (no coding). See [docs/EDITING.md](docs/EDITING.md).

## How the project works

- **Specs first.** `specs/` is the contract and `specs/constitution.md` holds the rules. Start there.
- **Rules for AI agents:** see [`AGENTS.md`](AGENTS.md).
- **Privacy:** no UK street addresses, postcodes or personal data anywhere. `npm run privacy:scan` enforces this in CI.

## CI overview

| Workflow | Trigger | Purpose |
| --- | --- | --- |
| Build on Pass | PRs, `main` | Lint, types, tests, spell check, privacy scan, **one** build, then E2E tests, the quality report (Lighthouse, page weight vs `main`) and the preview package (the site plus its pre-built Pages Functions bundle, with no secrets), all from that build; *Deploy Preview* deploys it. Docs-only PRs stop after the checks; Lighthouse runs only when pages could change; the AI spell check report runs only when spelling fails (T-059) |
| AI PR Reviewer | PRs | Address scan plus evidence-based AI review (`scripts/ai-review.mjs`; Gemini by default, `AI_PROVIDER=claude` for Claude). Verdict: APPROVED, CHANGES_REQUESTED, BLOCKED (a clean result could not be established; the reason is in the comment) or NONE; advisory only |
| AI PR Description | PRs | Adds an AI summary block to the PR body, keeping what you wrote |
| Dev & Tester | Manual only (paused) | Writes feature code, then tests (Gemini by default); fixes failing tests in `fix-tests` mode; tests run in a job with no secrets before anything is pushed |
| Agent Review Fix / `/ai-fix` | Reviewer verdict, PR comments | Gemini proposes fixes |

All agent output is checked by `scripts/apply-agent-files.mjs` and `scripts/validate-agent-patch.mjs`.

### Secrets and variables

| Name | Kind | Used by |
| --- | --- | --- |
| `TURNSTILE_SITE_KEY` (variable) / `TURNSTILE_SECRET_KEY` (Cloudflare secret) | GitHub variable / Cloudflare Pages secret | Contact form spam check; off until both are set |
| `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET` | Cloudflare Pages variable / secret | Sign-in for the website editor at `/admin/` |
| `SHEETS_WEBHOOK_URL`, `SHEETS_WEBHOOK_SECRET`, `CONTACT_COPY_ENABLED` | Cloudflare Pages variables (`SHEETS_WEBHOOK_SECRET` secret) | Queries Sheet and "Email me a copy" (off until set); setup in `docs/QUERIES-SHEET-SETUP.md` |
| `GIFTAID_SHEETS_WEBHOOK_URL`, `GIFTAID_SHEETS_WEBHOOK_SECRET`, `GIFTAID_NOTIFY_EMAIL`; GitHub variable `GIFTAID_FORM_ENABLED` | Cloudflare Pages variables (`GIFTAID_SHEETS_WEBHOOK_SECRET` secret) | Online Gift Aid declaration form `functions/api/gift-aid.ts` (off until set); setup in `docs/GIFT-AID-SETUP.md` |
| `QUERIES_STORED`, `CONTACT_COPY_ENABLED` | GitHub variables | Build-time switches for the form's stored-queries notice and the "Email me a copy" box |
| `TEST_DEPLOY_ENABLED`, `CF_TEST_PROJECT` | GitHub variables | Turn on the trial site deploy (only `true`; unset means off) and name its Pages project (default `mwt-website-test`) |
| `PRODUCTION_DEPLOY_ENABLED`, `CF_PRODUCTION_PROJECT` | GitHub variables | Turn on the Deploy Production workflow (`true`) and name the production Pages project (default `mwt-website`) |
| `CONTACT_TO_EMAIL`, `CONTACT_FROM_EMAIL`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` | Cloudflare Pages variables (the `GMAIL_*` values as secrets) | Contact form function `functions/api/contact.ts` sends through the Gmail API; setup in `docs/GMAIL-SETUP.md` |
| `GEMINI_API_KEY` | Secret | Default provider: AI reviewer, review-fix, `/ai-fix`, Dev & Tester, spell check, PR description |
| `GEMINI_MODELS` | Variable (optional) | Gemini models for every AI job, tried in order (default `gemini-3.5-flash-lite,gemini-3.8-flash`) |
| `AI_PROVIDER` | Variable (optional) | `claude` to run the AI review and Dev & Tester on Claude instead of Gemini (`scripts/lib/ai-defaults.mjs`) |
| `ANTHROPIC_API_KEY`, `CLAUDE_MODEL`, `CLAUDE_EFFORT` | Secret / variables (optional) | Only when `AI_PROVIDER=claude` |
| `CLOUDFLARE_PREVIEW_API_TOKEN` | Secret in the `preview` GitHub environment only (`main` only) | PR previews (*Deploy Preview*) and preview clean-up. Never available to pull-request code (`docs/CLOUDFLARE-CREDENTIALS.md`) |
| `CLOUDFLARE_TRIAL_API_TOKEN` | Secret in the `trial` GitHub environment only (`main` only) | The trial site |
| `CLOUDFLARE_ACCOUNT_ID` | Secret | The non-production Cloudflare account (previews and the trial site) |
| `CLOUDFLARE_PRODUCTION_API_TOKEN`, `CLOUDFLARE_PRODUCTION_ACCOUNT_ID` | Secrets in the `production` GitHub environment only | Manual production promotion to a separate Cloudflare account (`specs/09` §2). Not created yet |
| `CLOUDFLARE_API_TOKEN` | Old repository secret | **No longer used.** Treat as exposed: revoke and delete it (`docs/CLOUDFLARE-CREDENTIALS.md` §6) |
| `AGENT_TOKEN` | Secret (optional) | Lets agent pushes trigger normal PR checks |
| Merge Gatekeeper | After Build on Pass or AI PR Reviewer finishes | Escalates risky PRs; optional auto-merge only after an AI review approves the head commit |
| Deploy Trial Site | Push to `main`, or by hand on `main` (only when `TEST_DEPLOY_ENABLED=true`) | Tests, builds, bundles the Pages Functions once and deploys to `https://mwt-website-test.pages.dev` for user trials (the "Test version" banner shows on any `*.pages.dev` address); keeps the build for promotion |
| Deploy Production | Manual only, with a *Deploy Trial Site* run ID (when `PRODUCTION_DEPLOY_ENABLED=true`), after approval in the `production` environment | Promotes that tested build, unchanged, including its pre-built Functions bundle (never rebuilt), to the production Pages project (`specs/09` §2) |
| Deploy Preview | After Build on Pass passes for a same-repository PR (`workflow_run`, `main`'s copy) | Checks the run, PR and commit, verifies the PR's build and deploys it to `mwt-website-preview` with the preview-only token; comments the address |
| Clean Up Cloudflare Preview | Daily from `main` (or manual, by branch) | Deletes the preview deployments of branches with no open PR, to stay within the free tier; never touches production |
