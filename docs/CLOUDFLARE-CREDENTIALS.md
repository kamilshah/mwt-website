# Cloudflare credentials: design, permissions, audit and cutover (T-034)

Why this exists: the post-merge audit of PRs #104 and #105 (finding R3) found that the repository-level secret `CLOUDFLARE_API_TOKEN` was available to every workflow on every branch, including pull-request code. The preview job also ran `npx` in a checkout that contained the pull request's own root files. That token proved it could create Pages projects (it created `mwt-website-test`), so it can almost certainly deploy to, change or delete any Pages project in its Cloudflare account. **Treat it as potentially exposed.** This document describes the replacement, the owner actions, and the order in which to switch over.

Nothing here creates, rotates or deletes a credential, and nothing turns production on. Those are owner actions, listed in §6.

## 1. The design

| Workflow | Started by | Runs | GitHub environment | Token (environment secret) | Cloudflare account | Pages project |
|---|---|---|---|---|---|---|
| *Build on Pass* (`build-on-pass.yml`) | Pull request | The PR's code | none | **none** | n/a | n/a (builds and keeps the artifact `preview-site`) |
| *Deploy Preview* (`deploy-preview.yml`) | `workflow_run` after *Build on Pass* | `main`'s copy only | `preview` | `CLOUDFLARE_PREVIEW_API_TOKEN` | Non-production | `mwt-website-preview` |
| *Clean Up Cloudflare Preview* (`cleanup-cloudflare-preview.yml`) | Daily schedule, or by hand | `main`'s copy only | `preview` | `CLOUDFLARE_PREVIEW_API_TOKEN` | Non-production | `mwt-website-preview` |
| *Deploy Trial Site* (`deploy-test.yml`) | Push to `main`, or by hand on `main`; only when `TEST_DEPLOY_ENABLED` is exactly `true` | `main`'s code | `trial` | `CLOUDFLARE_TRIAL_API_TOKEN`; `CLOUDFLARE_TRIAL_D1_TOKEN` for one step, the telemetry database (T-124) | Non-production | `mwt-website-test` |
| *Deploy Production* (`deploy-production.yml`) | By hand only; only when `PRODUCTION_DEPLOY_ENABLED` is `true` | `main`'s copy; promotes a trial run's artifact | `production` (required reviewers) | `CLOUDFLARE_PRODUCTION_API_TOKEN`, with `CLOUDFLARE_PRODUCTION_ACCOUNT_ID` | **Production (separate account)** | `mwt-website` |

The non-production account ID, `CLOUDFLARE_ACCOUNT_ID`, is an identifier rather than a credential. It may stay at repository level or move into the `preview` and `trial` environments.

**Why this closes R3:**
- **No repository-level Cloudflare token.** A repository secret reaches every workflow on every branch. An environment secret reaches only jobs that name the environment, and the environment's branch rule (`main` only) refuses jobs from any other branch, including a changed copy of a workflow on a PR branch.
- **No credential in any job a pull request can start.** The PR build has no secrets. The preview is deployed by `main`'s copy of *Deploy Preview*, which never checks out, installs or runs PR code. Instead:
  - it treats the PR's artifact as data, downloaded outside the workspace;
  - it checks the run, repository, PR and commit with GitHub's API;
  - it verifies every file against the manifest (`scripts/site-artifact.mjs`);
  - it uploads the result with `--no-bundle`.
- **Production is in a separate Cloudflare account.** Cloudflare Pages token permissions appear to be account-wide, not per project **[verify when creating the tokens]**. If so, no non-production token can reach the production project, whatever happens on the GitHub side.
- **One pinned toolchain.** Wrangler comes from `tools/deploy/package-lock.json` (`npm ci --ignore-scripts`), never from `npx` at run time.
- **Tests.** `tests/scripts/cloudflare-credentials.test.mjs` checks all of the above in the workflow files.

**What it does not do:**
- **The two non-production tokens reach the same projects.** The preview and trial tokens are in the same account, so each could reach both `mwt-website-preview` and `mwt-website-test`. They are separate so they can be rotated, and their use told apart, independently. The protection between them is on the GitHub side: separate environments, and neither is available to PR code.
- **Previews run PR-written Functions.** They run on Cloudflare (not in CI) with the preview project's own settings. That is why the preview project must hold only test settings (§4).
- **Anyone who can change `main` can change these workflows.** That is the review-governance question, decided separately (see §7).

## 2. The Functions bundle: built once, deployed unchanged

The Pages Functions are bundled once with `wrangler pages functions build` into `dist/_worker.js/` and `dist/_routes.json`:
- **Trial site:** in the trial run. The SHA-256 manifest covers the bundle.
- **Previews:** in the PR build, which has no secrets.

Every deploy uploads from an empty folder with `--no-bundle`, so Wrangler compiles nothing. *Deploy Production* checks out only `scripts/` and `tools/deploy/`, never `functions/`, and refuses an artifact whose manifest doesn't list the bundle. Trial runs from before this change have no bundle, so they **can't be promoted**: promote a new trial run.

Two builds of the same commit differ by one comment (a random temporary file name), so the bundle is identified by its hash in the manifest, not rebuilt for comparison. Locally, with `wrangler pages dev`, the pre-built bundle answered the same as a `functions/` folder on every route checked (5 December 2026). **The first real upload with `--no-bundle` is still to be checked on the trial site** (§6, step 6).

## 3. Token permissions (owner creates them: Cloudflare → My Profile → API Tokens → Create Token → Custom token)

| Token | Permissions | Account resources | Zone resources | Expiry | Where it is stored |
|---|---|---|---|---|---|
| Preview | Account → **Cloudflare Pages → Edit** | **Only** the non-production account | None | 90 days to a year, with a calendar reminder | GitHub environment `preview` → secret `CLOUDFLARE_PREVIEW_API_TOKEN` |
| Trial | Account → **Cloudflare Pages → Edit** | **Only** the non-production account | None | As above | GitHub environment `trial` → secret `CLOUDFLARE_TRIAL_API_TOKEN` |
| Trial database (T-124) | Account → **D1 → Edit** | **Only** the non-production account | None | As above | GitHub environment `trial` → secret `CLOUDFLARE_TRIAL_D1_TOKEN` |
| Production (later, §6.2) | Account → **Cloudflare Pages → Edit** | **Only** the production account | None | As above; rotate after any doubt | GitHub environment `production` → secret `CLOUDFLARE_PRODUCTION_API_TOKEN` |

- **The database token is separate,** so the deploy tools never hold database access. D1 permissions cover every database in the account, so it could also reach the trial's encrypted donor details. Only `scripts/migrate-telemetry-db.mjs` gets it, and that script uses only the database connected as `TELEMETRY_DB`.
- **No other permissions** for the three deploy tokens: no Workers scripts, DNS or zone settings, R2, D1, KV, Access, member, billing or user permissions. Pages Edit is enough to deploy, list and delete deployments. It can also create, change and delete projects in its account, which is why the accounts are split.
- **Client IP filtering** isn't practical: GitHub-hosted runners have no fixed addresses.
- **Name each token** after its use (for example "mwt-website preview deploy (GitHub)"), so the audit log shows which one acted.
- **Never** paste a token into chat, an issue, a PR, a log or a file. Only the GitHub environment secret form and the Cloudflare dashboard see it.

## 4. Pages project settings (no production data or integrations outside production)

The settings each function reads are listed in `specs/09-editorial-and-delivery.md` §7. For `mwt-website-preview` and `mwt-website-test`:
- **No production Gmail credentials.** No `GMAIL_*` for the charity's real mailbox. Use a separate test mailbox and OAuth client, or leave them unset: the forms then say they are temporarily unavailable.
- **No donor data.** No `SHEETS_WEBHOOK_*` or `GIFTAID_SHEETS_WEBHOOK_*` pointing at the real Queries or Gift Aid Sheets. Use test copies of the scripts, or leave them unset.
- **No production integrations.** The editor sign-in uses a separate GitHub OAuth app (`GITHUB_OAUTH_*`), and the CMS uses only the test bindings (`docs/CMS-SETUP.md`).
- **Owner check:** open each project's Settings → Variables and Secrets (both Production and Preview tabs). Remove any production value. If one was there, rotate it as well, because PR-written Functions could have read it while the old token was exposed.

## 5. Audit logging

**Cloudflare:**
- The account audit log (Manage Account → Audit Log) records API actions with the token or user that made them. That includes deployments, project creation and deletion, setting changes and token changes. Retention and export depend on the plan **[verify on the account]**.
- **Now:** review each account's audit log since the old token was created. Look for projects, deployments or setting changes that no workflow run explains. Compare deployment times with the runs of *Build on Pass*, *Deploy Trial Site* and *Clean Up Cloudflare Preview*.
- **After each production promotion:** the production account's log should show exactly one deployment, by the production token, at the time of the approved run.
- **Monthly**, and when someone with access leaves: review both accounts' logs and the list of API tokens. Delete any token nobody can explain.

**GitHub:**
- Environment deployment history (repository → Environments) shows every job that received an environment's secrets, with its run, and the approver for `production`.
- Actions run logs are kept for 90 days by default. Record each production promotion, with its trial run ID, commit, approver and time, in the launch evidence (`specs/11-plan-and-tasks.md` §5.4).

## 6. Cutover order (design first, then revoke the old token quickly)

**Non-production, before or with this change:**
1. Create the GitHub environments `preview` and `trial`. Under deployment branches and tags, choose **Selected branches: `main`**.
2. Create the preview and trial tokens (§3) and store them as the environment secrets `CLOUDFLARE_PREVIEW_API_TOKEN` (in `preview`) and `CLOUDFLARE_TRIAL_API_TOKEN` (in `trial`).
3. Check both Pages projects' settings (§4).
4. **Revoke the old token** in Cloudflare (My Profile → API Tokens), and delete the repository secret `CLOUDFLARE_API_TOKEN`. Do this **just before or just after merging this change**, the same day. After the merge, nothing on `main` uses it. Revoking it first means open PRs' previews fail until they are updated, which is harmless.
5. Review the Cloudflare audit log (§5).
6. To test the trial site: set `TEST_DEPLOY_ENABLED=true`, run *Deploy Trial Site* by hand on `main`, and check the site and `/api/health`. Then set it back, or leave it on, as decided. Unset means off.

**Production, later and separately approved** (none of it is part of this change):
1. Create the production Cloudflare account, then the `mwt-website` Pages project in it, with production settings.
2. Create the production token (§3).
3. Create the `production` environment: `main` only, with required reviewers. Store `CLOUDFLARE_PRODUCTION_API_TOKEN` and `CLOUDFLARE_PRODUCTION_ACCOUNT_ID` there.
4. Turn `PRODUCTION_DEPLOY_ENABLED` on only with separate written approval (`specs/09-editorial-and-delivery.md` §2).

## 7. Not covered here

The second reviewer, the `main` ruleset's administrator bypass, code-owner review and required checks are **review governance**, decided separately by the owner (the `main` ruleset decision of 2026-12-06 is in `specs/09-editorial-and-delivery.md` §7). They matter here because anyone who can change `main` can change these workflows.
