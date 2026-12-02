# mwt-website

Website for **Mercy Welfare Trust** (UK Registered Charity 1147907): a Next.js rebuild of the
existing site at <https://mercywelfaretrust.com>. Public contact: info@mercywelfaretrust.com.

## Getting started

Requires Node.js 22 or later.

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
| Build on Pass | PRs, `main` | Lint, types, tests, spell check, privacy scan, **one** build, then E2E tests, the quality report (Lighthouse, page weight vs `main`) and the Cloudflare Pages preview, all from that build |
| Unit Tests | PRs | Fast guardrail tests |
| AI PR Reviewer | PRs | Address scan plus evidence-based AI review (`scripts/ai-review.mjs`; Gemini by default, `AI_REVIEW_PROVIDER=claude` for Claude). Verdict: APPROVED, CHANGES_REQUESTED, NEEDS_HUMAN (adds the `needs-human` label) or NONE; advisory only |
| AI Spell Check | PRs | Spelling report and suggested dictionary words (never pushes) |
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
| `TEST_DEPLOY_ENABLED`, `CF_TEST_PROJECT` | GitHub variables | Turn off the trial site deploy (`false`) and name its Pages project (default `mwt-website-test`) |
| `PRODUCTION_DEPLOY_ENABLED`, `CF_PRODUCTION_PROJECT` | GitHub variables | Turn on the Deploy Production workflow (`true`) and name the production Pages project (default `mwt-website`) |
| `CONTACT_TO_EMAIL`, `CONTACT_FROM_EMAIL`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` | Cloudflare Pages variables (the `GMAIL_*` values as secrets) | Contact form function `functions/api/contact.ts` sends through the Gmail API; setup in `docs/GMAIL-SETUP.md` |
| `GEMINI_API_KEY` | Secret | Default provider: AI reviewer, review-fix, `/ai-fix`, Dev & Tester, spell check, PR description |
| `GEMINI_MODELS` | Variable (optional) | Dev & Tester Gemini model list (default `gemini-3.5-flash-lite,gemini-3.8-flash`) |
| `AGENT_PROVIDER` | Variable (optional) | `claude` to run Dev & Tester on Claude instead of Gemini |
| `ANTHROPIC_API_KEY`, `CLAUDE_MODEL`, `CLAUDE_EFFORT` | Secret / variables (optional) | Only when `AGENT_PROVIDER=claude` |
| `OPENAI_API_KEY` | Secret (optional) | Fallback for spell check / PR description when no Gemini key is set |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Secrets | PR previews |
| `AGENT_TOKEN` | Secret (optional) | Lets agent pushes trigger normal PR checks |
| Merge Gatekeeper | After the checks above | Escalates risky PRs; optional auto-merge only after an AI review approves the head commit |
| Deploy Trial Site | Push to `main` (unless `TEST_DEPLOY_ENABLED=false`) | Tests, builds (with the "Test version" banner) and deploys to `https://mwt-website-test.pages.dev` for user trials |
| Deploy Production | Push to `main` (when `PRODUCTION_DEPLOY_ENABLED=true`) | Tests, builds and deploys the site and its functions to the production Pages project |
| Clean Up Cloudflare Preview | PR merged or closed (or manual, by branch) | Deletes that branch's Cloudflare Pages preview deployments to stay within the free tier; never touches production |
| Drive Preview / Clean Up Drive Preview | Manual | Stage or remove a preview archive in Google Drive |
