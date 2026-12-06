# Prototype audit: Cloudflare usage, CI/CD and scripts

Written as part of the platform MVP specification, which now lives in the **charity-platform** repository (`charity-platform:docs/product/README.md`; see `docs/PLATFORM.md`). This audit stays here because it owns this repository's cleanup backlog. This is a **read-only audit** of this repository (the MWT website prototype) on 3 December 2026, at commit `0f2ce4d` on `main`. Nothing was changed, deleted or deployed.

**Update (T-059, PR #84):** that PR acts on findings F3, F4 and F5 and cleanup items C1 and C3. It removes the duplicate Unit Tests and AI Spell Check workflows (the AI spell check now runs inside Build on Pass, only when CSpell fails), and docs-only PRs no longer build, run browser tests, deploy a preview or run Lighthouse. The findings below describe the repository before that change.

**Update (2026-12-05, after PRs #104 and #105):** the audit text below is kept as written on 3 December. Since then, the trial deploy has succeeded, which supersedes the `mwt-website-test` row in §1, finding F6 and the "never succeeded" item in §5. Merging PR #104 (commit `3be8bc9`) ran *Deploy Trial Site* successfully for the first time (run 47542262516). It created the `mwt-website-test` Pages project and deployed the trial site. Merging PR #105 (commit `d083b06`) deployed it again (run 47543389200). This was a trial deployment, not a production launch: no production Pages project exists, and production promotion stays manual, separately approved and off (`specs/09-editorial-and-delivery.md` §2).

**What was checked:**
- the code and workflow files
- GitHub's workflow-run history through the API
- Cloudflare's public documentation

**What wasn't checked:**
- **The Cloudflare account and dashboard,** which this audit can't reach. Every row marked **[dashboard]** needs checking there before anything is retired.
- **The repository's Actions variables,** which the GitHub API refused through this session's proxy.

## 1. Cloudflare resource inventory

| Resource | Defined in | Used by | Actively required? | Prototype or reusable | Cost | Recommendation |
|---|---|---|---|---|---|---|
| **Pages project `mwt-website-preview`** | `.github/workflows/build-on-pass.yml` (job `deploy-preview-comment`), `.github/workflows/cleanup-cloudflare-preview.yml`, `package.json` (`preview:wrangler`) | A preview per PR branch, for CEO and volunteer review (`specs/09-editorial-and-delivery.md`) | Yes, while the prototype changes | Prototype | £0 on the Free plan. **Deploy volume:** about 100 Build on Pass runs in the 38 hours to 3 December, most deploying a preview. Cloudflare's limits page lists 500 builds a month on Free. Whether direct uploads from Wrangler count is **[unverified; dashboard]** | **Retain for now, deploy less:** only when the PR changes site files (§6, C1). Retire after MWT moves to the platform |
| **Pages project `mwt-website-test`** (trial site) | `.github/workflows/deploy-test.yml` | A stable trial address with a "Test version" banner (`specs/11-plan-and-tasks.md` §5.2) | Intended, but **has never deployed**: 19 failures and 3 cancellations, no success. It fails at `npm test`, because the job-wide `NEXT_PUBLIC_SITE_ENV=test` breaks the "renders nothing on previews and production" test in `components/layout/TestSiteBanner.test.tsx`. The workflow would create the project on its first successful run, so the project probably **doesn't exist yet [dashboard]** | Prototype | £0 | **Fix** (one-line test change, C2) or switch off with `TEST_DEPLOY_ENABLED=false`. Retire with the prototype |
| **Pages project `mwt-website`** (production) | `.github/workflows/deploy-production.yml` | Production site after go-live | **Off:** the job only runs when `PRODUCTION_DEPLOY_ENABLED` is `true`, and it was skipped on every recent `main` push. It creates the project on first run, so it may not exist **[dashboard]** | Prototype | £0 | **Retain, off.** Its future depends on the launch decision (§7) |
| **Pages Functions** | `functions/api/contact.ts`, `functions/api/gift-aid.ts`, `functions/api/auth.ts`, `functions/api/callback.ts` | Contact form (Sheet and Gmail); Gift Aid declaration form (Sheet and Gmail); GitHub sign-in for the Decap content editor at `/admin/` | Yes, on previews; production is off | Prototype code; the validation, signing and no-PII logging patterns are reusable | Counted as Workers requests: 100,000 a day on Free. Prototype traffic is tiny | **Retain** until each form moves to the platform; **replace** then (§7) |
| **Pages project environment variables and secrets** | Read by the functions: `TURNSTILE_SECRET_KEY`, `CONTACT_FROM_EMAIL`, `CONTACT_TO_EMAIL`, `CONTACT_COPY_ENABLED`, `SHEETS_WEBHOOK_URL`, `SHEETS_WEBHOOK_SECRET`, `GIFTAID_SHEETS_WEBHOOK_URL`, `GIFTAID_SHEETS_WEBHOOK_SECRET`, `GIFTAID_NOTIFY_EMAIL`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET` | The four functions | Yes on whichever projects have them | Prototype | £0 | **Check which projects hold them [dashboard].** Delete them from a project only when it is retired. Rotate the Gmail refresh token and GitHub OAuth secret at retirement |
| **Turnstile widget** | Site key from the repository variable `TURNSTILE_SITE_KEY` (build time); secret key in Pages | Spam protection on the contact and Gift Aid forms | Yes | **Reusable** for the platform's public forms (a new widget per hostname) | £0 (free) | **Reuse** the approach; create new widgets for the platform's hostnames |
| **Headers and redirects** | `public/_headers`, `public/_redirects` (51 lines) | Security headers, `noindex` on `*.pages.dev`, the old WordPress address redirects | Yes | Headers: reusable policy. Redirects: **MWT data to migrate** | £0 | **Migrate** the redirects as MWT tenant data; reuse the stricter header policy (already planned in M1-1) |
| **Wrangler** | Run with `npx --yes wrangler@4.169.1` in the workflows; `package.json` `preview:wrangler` uses an **unpinned** `npx wrangler` | Deploys and preview cleanup | Yes | n/a | n/a | Remove `preview:wrangler` (C4); keep the pinned version in workflows |
| **D1, R2, KV, Queues, Durable Objects, Analytics Engine, cron Workers, standalone Workers** | **None in the code:** no `wrangler.toml` and no bindings in `functions/` | Nothing | No | n/a | £0 | Check the dashboard for resources created by hand **[dashboard]**. Don't delete anything found without tracing its use |
| **DNS and custom domains** | None in the code. The workflow comments say `mercywelfaretrust.com` still points at the WordPress site through IONOS, and no custom domain is attached to Pages | Nothing yet | No | n/a | n/a | **No change.** DNS is behind the launch gate (`specs/11-plan-and-tasks.md` §5.1). Check whether a Cloudflare zone exists **[dashboard]** |
| **Cloudflare API token and account ID** (GitHub secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) | `build-on-pass.yml`, `cleanup-cloudflare-preview.yml`, `deploy-test.yml`, `deploy-production.yml` | Deploys and preview cleanup | Yes | Prototype account | £0 | **Check the token's scope** (it should be Pages: Edit on this account only) and its expiry **[dashboard]**. **Never reuse it** for the platform (separate account, D2) |
| **Non-Cloudflare services in the same flows** | Google Apps Script web apps (`integrations/google-sheet/`), Gmail API, GitHub OAuth app (Decap), Decap from the unpkg CDN, Gemini and Anthropic APIs (AI workflows), PostHog (planned, T-027) | Forms, email, editing, AI review | Partly | Prototype | Gemini API calls on every PR push are the only likely **cash** cost **[check Google billing]** | See §6 and §7 |

## 2. Current architecture and deployment flow

```
Pull request (same-repo branch)
  ├─ Build on Pass: verify (lint, types, tests, CSpell, privacy) → build (next build → out → dist + preview.zip)
  │     ├─ e2e (Playwright, desktop + mobile, on the built site served locally)
  │     ├─ report (Lighthouse + page weight)        ← runs on every PR push, ~3.5 min
  │     └─ deploy-preview-comment → wrangler pages deploy → <branch>.mwt-website-preview.pages.dev
  ├─ Unit Tests (node --test only)                   ← duplicates verify
  ├─ AI PR Reviewer (Gemini; Claude if configured)
  ├─ AI Spell Check (CSpell again + Gemini)          ← CSpell duplicates verify
  └─ Merge Gatekeeper (after the above; auto-merge off)
PR closed → Clean Up Cloudflare Preview (deletes that branch's preview deployments; refuses "main")

Push to main
  ├─ Build on Pass (verify, build, e2e; caches page weights)
  ├─ Deploy Trial Site → mwt-website-test   ← always fails at npm test (§1)
  └─ Deploy Production → mwt-website        ← skipped (PRODUCTION_DEPLOY_ENABLED not true)

Monthly: Update nisab (GitHub schedule) · Manual only: Dev & Tester agent, review-fix agent, AI PR description
```

## 3. CI/CD findings

| # | Finding | Evidence | Effect |
|---|---|---|---|
| F1 | **The repository is public,** so GitHub Actions minutes on standard runners are free | Repository settings | Minutes cost nothing here. The concern is noise and Cloudflare deploy volume. The private platform repository is designed separately (`charity-platform:docs/architecture/TESTING.md` §7) |
| F2 | **Heavy run volume** | 100 Build on Pass runs in about 38 hours; one PR run is about 7.6 job-minutes (verify 52 s, build 44 s, e2e 112 s, report 205 s, preview 43 s) | Most of the volume comes from agent and AI-driven pushes |
| F3 | **Duplicate tests** (fixed by T-059): the former `unit-tests.yml` workflow ran `node --test`, which `verify` already runs through `npm test` | Both workflows, before T-059 | About 22 minutes per 100 PR pushes, for no extra assurance. It is not a required check (the ruleset requires only a review), so removing it doesn't block merges |
| F4 | **Duplicate spell check** (fixed by T-059): CSpell runs in `verify` and again in AI Spell Check | Both workflows | Small. Keep `verify`'s; AI Spell Check adds only Gemini suggestions, which are off by default |
| F5 | **Docs-only PRs build, run Lighthouse and deploy a preview** (fixed by T-059) | PR #87 (documents only) got previews and a Lighthouse report | Unnecessary Cloudflare deploys and about 5 job-minutes per push |
| F6 | **The trial deploy always fails** | 22 runs, 0 successes | Noise on every `main` push; the trial site doesn't exist |
| F7 | **Dormant agent workflows hold write-capable secrets:** `agent-dev-tester.yml` (paused, manual), `agent-review-fix.yml`, `ai-pr-description.yml`, `ai-comment-responder.yml`, plus `AGENT_TOKEN` and `ANTHROPIC_API_KEY` | Workflow files; `specs/09-editorial-and-delivery.md` secrets table | Attack surface and maintenance with no current use |
| F8 | **Action versions differ between workflows:** `deploy-test.yml` uses older `checkout` and `setup-node` pins than `deploy-production.yml` | Workflow files | Harmless, but Dependabot should keep them aligned |
| F9 | **Production deploy is safely gated:** a repository variable, a GitHub environment (reviewers can be required), and `npm test` plus a privacy scan before deploying | `.github/workflows/deploy-production.yml` | Good; keep it |

## 4. Scripts and configuration audit

| Item | Finding | Recommendation |
|---|---|---|
| `preview:wrangler` | Deploys from a laptop with **unpinned** Wrangler to the shared preview project, under whatever branch is checked out. CI already does previews | **Remove** (C4) |
| `start` and `preview:local` | Identical commands | Keep `preview:local`; make `start` an alias or remove it (C4) |
| `quality` (Lighthouse), `legacy:check` (network) | Local tools, documented in `AGENTS.md` | Keep |
| `scripts/delete-branch-previews.mjs` | **Destructive, but guarded:** preview deployments only; refuses `main`; has `--dry-run`; logs only counts | Keep. Document `--dry-run` as the first step for manual use |
| `scripts/package-preview.mjs` | Deletes and recreates `dist/` (local, gitignored) | Safe |
| `scripts/dump-source.sh`, `agent-generate.sh`, `gemini-generate.mjs`, `claude-generate.mjs`, `apply-agent-files.mjs`, `validate-agent-patch.mjs`, `merge-pr-body.mjs`, `ai-pr-body.mjs`, `ai-dictionary-sync.mjs` | Used only by the AI agent workflows | **Retire with those workflows** (C6), with their tests in `tests/scripts/` |
| `scripts/ai-review.mjs`, `ai-spellcheck.mjs`, `privacy-scan-diff.mjs` | Used by AI review and AI spell check | Keep while AI review is kept; decide in C6 |
| No `clean` script | Generated folders: `.next/`, `out/`, `dist/`, `test-results/`, `playwright-report/`, `.lighthouseci/`, `public/img/` | **Add** a `clean` script that deletes only that explicit list, never `git clean -fdx` (C4) |
| Dependencies | All are referenced. `@anthropic-ai/sdk` is used only by the paused Claude agent script; `@lhci/cli` only by `quality` and the report job | Remove `@anthropic-ai/sdk` with C6 |
| Hard-coded values | Project names default in workflows but can be overridden by variables. `public/admin/config.yml` hard-codes the repository and site address | Acceptable for a single-charity prototype |
| Documentation | Secrets and variables are documented in `specs/09-editorial-and-delivery.md`, with a test (`tests/scripts/secrets-inventory.test.mjs`). Cloudflare projects are listed in `specs/11-plan-and-tasks.md` §5.2 | Good. Add the **[dashboard]** checks from §1 to the runbook when they are done |

**Recommended minimal command set for the prototype** (unchanged unless noted):
- **Develop:** `npm run dev`
- **Check everything:** `npm run check`
- **Test:** `npm test`, and `npm run test:e2e`
- **Build:** `npm run build`
- **Preview:** `npm run preview:local`
- **Clean:** `npm run clean` (new; safe list only)
- **Deploy:** through CI only

**For the platform:** the command set is defined in `charity-platform:docs/architecture/TESTING.md` and `charity-platform:docs/delivery/MILESTONE-1.md`:
- **Develop:** `dev`
- **Check everything:** `check`
- **Test:** `test`, `test:unit`, `test:int`, `test:e2e`
- **Database:** `db:migrate:local`, `db:seed:local`
- **Clean:** `clean`
- **Inspect:** `inspect`, which runs read-only `wrangler` listings
- **Deploy:** through the workflow only

## 5. Cost and unused-resource assessment

- **Cash today:** Cloudflare looks entirely free-plan: static assets free, Functions within the free daily requests, no D1, R2 or KV **[confirm in the dashboard's billing page]**. GitHub Actions is free (public repository). The only likely recurring cash cost is **Gemini API usage** by AI review and AI spell check on every PR push **[check Google billing]**.
- **Unused or failing:**
  - the trial deploy (never succeeded)
  - the duplicate Unit Tests workflow
  - dormant agent workflows and their secrets
  - possibly hand-made Cloudflare resources **[dashboard]**
- **Redundant work:** previews and Lighthouse on docs-only PRs; CSpell twice; Gemini review on every push even when it then says "needs human".
- **Excessive logging or storage:** none found. Preview deployments are deleted when PRs close.
- **Possible savings:**
  - fewer Cloudflare deploys (perhaps half, given how many recent PRs were documents only)
  - less Gemini spend
  - fewer secrets to rotate
  - quieter CI

## 6. Prioritised cleanup backlog (prototype repository)

**Freeze rule:** no new features in the prototype unless they are needed to retire WordPress safely or to keep a legal or compliance duty (decision pending, see the PR #87 review).

| # | Item | Value | Risk | Effort |
|---|---|---|---|---|
| C1 | **Done in T-059.** Skip `report` and `deploy-preview-comment` when a PR changes no site files. Site files are `app/`, `components/`, `content/`, `lib/`, `public/`, `functions/`, `package*.json` and `next.config.ts` | Fewer Cloudflare deploys | Low: a path check | 0.5 day |
| C2 | Fix the trial deploy: make `TestSiteBanner.test.tsx` independent of the job's environment. Clear the variable in the "renders nothing" case | The trial site deploys at last; `main` goes green | Low | 0.25 day |
| C3 | **Done in T-059.** Remove the duplicate `unit-tests.yml` workflow | Less noise | Low: not a required check | 0.1 day |
| C4 | Scripts: remove `preview:wrangler`; alias `start`; add a safe `clean` | Removes a laptop-deploy path | Low | 0.25 day |
| C5 | Dashboard checks (owner, read-only): which Pages projects exist, their variables and secrets, token scope and expiry, any D1, R2, KV or Workers resources, deploy count against plan limits, the billing page | Confirms the **[dashboard]** rows before anything is retired | None | 1 hour |
| C6 | Decide the AI workflows' future. Retire the paused agents (`agent-dev-tester.yml`, `agent-review-fix.yml`, `ai-pr-description.yml`, `ai-comment-responder.yml`), their scripts and tests, `AGENT_TOKEN`, `ANTHROPIC_API_KEY` and `@anthropic-ai/sdk`. Keep or drop the AI review | Smaller attack surface; lower API spend | Medium: touches `AGENTS.md` and the specs, so it needs a human review | 1 day |
| C7 | Align action pins across workflows (Dependabot or by hand) | Consistency | Low | 0.1 day |

## 7. Migration and retirement plan

| Resource | Reuse in the platform | Reconfigure | Replace | Retire after MWT moves |
|---|---|---|---|---|
| Cloudflare account | No: the platform has its own (D2) | n/a | n/a | Keep until the last prototype project is retired |
| `mwt-website-preview` | No | Deploy only on site changes (C1) | Platform previews on demand (`charity-platform:docs/architecture/TESTING.md` §6) | Yes |
| `mwt-website-test` | No | Fix (C2) | Platform staging | Yes |
| `mwt-website` (production) | No | Stays off unless the CEO decides to launch the prototype in place of WordPress | The platform's public site, **if** the website moves (decision pending) | Yes, after the platform serves MWT's public pages, or never created |
| Pages Functions (contact, Gift Aid) | Validation, signing and no-PII logging patterns | n/a | Platform endpoints with settings for each charity | Yes, after each form switches (one change of endpoint, with the Sheet kept for one claim cycle) |
| GitHub OAuth and Decap CMS | No | n/a | Platform content editing, **if** the website moves | Yes; rotate and delete the OAuth app |
| Turnstile | Approach | New widgets for platform hostnames | n/a | Delete old widgets after the switch |
| `_redirects` data | Migrate as MWT tenant data | n/a | n/a | n/a |
| Google Sheet and Apps Script webhooks | No | n/a | D1 (MVP-09 import, MVP-20 parallel run) | Archive read-only, **never delete** (HMRC: 6 years) |
| Gmail API refresh token | No | n/a | An email provider, when the platform needs one (BACKLOG M8) | Revoke after the switch |
| Cloudflare API token (prototype) | **Never** | Narrow scope if wider than Pages: Edit | n/a | Revoke when the account's projects are retired |
| AI workflows and keys | No | n/a | Platform AI is charity-paid and metered (`charity-platform:docs/architecture/OBSERVABILITY.md` §4) | C6 |

**Not provisioned in advance:** nothing for 100 charities. The platform starts with one Worker, one D1 database (`eu`) and staging only (`charity-platform:docs/delivery/MILESTONE-1.md`).

## 8. Proposed first cleanup PR (not opened)

**Title:** `CI: stop docs-only previews, fix the trial deploy, remove duplicate workflow and laptop deploy script`

**Covers:** C2 and C4 only. C1 and C3 were done by T-059 (PR #84), so the bullets for them below no longer apply.

**Doesn't touch:** production deploy, security headers, the privacy scanner, AI workflows or any Cloudflare resource.

**Changes:**
- `.github/workflows/build-on-pass.yml`: a `changes` step whose output gates `report` and `deploy-preview-comment`.
- `components/layout/TestSiteBanner.test.tsx`: the "renders nothing" case clears `NEXT_PUBLIC_SITE_ENV`.
- ~~Delete the `unit-tests.yml` workflow~~ (done by T-059).
- `package.json`: remove `preview:wrangler`, alias `start`, add `clean`.
- `specs/09-editorial-and-delivery.md` and `AGENTS.md`: update the command table.

**Tests:**
- Extend `tests/scripts/build-on-pass.test.mjs`: preview and report are gated on site changes; `main` pushes are unaffected.
- A test that `clean` lists only gitignored folders.
- The banner test passes with `NEXT_PUBLIC_SITE_ENV=test` set for the whole job (reproduces the trial failure).
- `npm run check` passes.

**Rollback:** revert the PR. No Cloudflare resource is changed, so reverting restores the previous behaviour exactly.

**Needs:** the owner's go-ahead, because `AGENTS.md` §6 says not to change CI unless the task says so.
