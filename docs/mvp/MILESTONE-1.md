# Milestone 1 plan: Foundations (MVP-01 to MVP-05)

Status: **architecture and approach approved in principle by the owner (3 December 2026); final refinement before implementation.** No application code, repository, cloud account or database is created until the decisions in §6 are approved by the people named there.

**The effort in §3 (about 20 person-days, up from 18 after the observability and testing decisions) is an indicative effort estimate, not a delivery commitment.** Work proceeds one small PR at a time, and each PR is reviewed before the next starts.

**Real donor data is prohibited** until MWT's trustees approve the DPIA, the data processing arrangements, the data residency arrangement and the security controls (§4.7).

Part of the MVP specification (`docs/mvp/README.md`). It refines MVP-01 to MVP-05 in `docs/mvp/BACKLOG.md`.

**Aim.** The cheapest secure route to a working MWT pilot. Milestone 1 ends with a staging app where invited users sign in with MWT Google accounts and see a page allowed by their role. The foundations are tested:
- every action is written to a tamper-evident audit log
- donor fields can be encrypted with recoverable keys

No Gift Aid features yet, no real donor data, and no production deployment.

## 1. Architecture validation (checked 3 December 2026)

Facts below come from the providers' official pages (sources in §8). Anything not confirmed is marked **[unverified]**.

### 1.1 Cloudflare Workers, D1 and R2: pricing and limits

| Item | Free plan | Paid plan | What it means for the MWT pilot |
|---|---|---|---|
| Workers requests | 100,000 a day | No limit (US$5 a month plan, P1) | Far more than a handful of volunteers need |
| Workers CPU time | **10 ms per request**, and 10 ms per cron run | Up to 5 minutes (default 30 seconds) | Enough for sign-in, page rendering, encryption and hashing. Large CSV imports (Milestone 2) and audit-chain checks must work in small chunks, or move to Workers Paid |
| Cron triggers | **5 per account** | 1,000 | The MVP needs 2 or 3 (a 15-minute alert job that also runs the daily audit check and deadlines, and the nightly backup) |
| Environment variables and secrets | 64 per Worker, 5 KB each | 128 | Enough for keys and settings |
| D1 storage | 500 MB per database, 5 GB in total, 10 databases | 10 GB per database | MWT's data is far smaller [MWT volumes TBD] |
| D1 reads and writes | 5 million rows read and 100,000 rows written a day | 25 billion read and 50 million written a month included | Enough. A full import of a few thousand rows is well under the daily write limit |
| D1 transactions | A `batch()` of statements runs as one SQLite transaction: if any statement fails, none take effect. Interactive `BEGIN` and `COMMIT` aren't used | Same | The audit event and the change it records go in one batch (§4.4) |
| D1 Time Travel | Restore to any minute in the **last 7 days** | 30 days | Covers mistakes and failed migrations, but not long-term backups |
| D1 export | `wrangler d1 export` or the REST export API produce a SQL dump. **The database can't serve queries while an export runs**, and the export must be polled or it cancels | Same | Run backups at night. Fine for MWT's size |
| R2 | 10 GB-month storage, 1 million Class A and 10 million Class B operations a month, no egress charge | Pay as you go (P3) | Only needed for long-term backups. **Deferred to MVP-18**; not used in Milestone 1 |

**Conclusion:** the Free plan covers Milestone 1 and probably the whole MWT pilot. The first likely paid step is Workers Paid (US$5 a month, about £48 a year), if 10 ms of CPU is too tight for imports. The measured limits that would justify it are in §1.7.

### 1.2 Data residency for UK donor data

| Question | Finding |
|---|---|
| Is there a UK D1 jurisdiction? | **No.** D1 offers `eu` (European Union), `fedramp` and `us`. The jurisdiction is set when the database is created and can't be changed. R2 offers the same kind of jurisdiction restriction for buckets |
| Is EU storage acceptable for UK personal data? | The ICO says every country in the European Economic Area has full UK adequacy. A transfer to the EEA can rely on adequacy regulations without a transfer risk assessment |
| Can requests be processed only in a chosen region? | **Not on our plans.** Cloudflare's Regional Services, which keeps request processing in a region, is an Enterprise-only paid add-on. Workers run at Cloudflare's nearest data centre. A jurisdiction controls only where the database stores and processes its data |
| What it means | Create D1 (and later R2) with the `eu` jurisdiction. Record in the data protection impact assessment that data is stored in the EU, and that requests may pass through Cloudflare data centres elsewhere in transit, under Cloudflare's data processing terms [check them in the DPIA]. This is a decision for MWT's trustees as data controller (§6, D3) |

### 1.3 Sign-in options and costs

| Option | Cost | Security | Effort | Verdict |
|---|---|---|---|---|
| **A. Google OpenID Connect, restricted to MWT's Workspace domain** | £0. Needs a free Google Cloud project for the OAuth client | Google enforces MWT's multi-factor settings; the platform stores no passwords. The server must check the ID token's `hd` (hosted domain) claim after verifying its signature. Google says the request's `hd` parameter and the email's domain can't be trusted for this | About 3 days. No library: RS256 checks use WebCrypto. Reuses the state-cookie pattern in `functions/api/auth.ts` | **Recommended** |
| B. Cloudflare Access in front of the Worker | Free plan exists; **its user limit is [unverified]** (the pricing page didn't render). The account limits page lists 50 custom applications on Zero Trust Free | Strong; less code | About 1 day, plus validating Access's signed JWT in the Worker | A good fallback if the user limit is confirmed. Adds a second Cloudflare product to configure |
| C. Email magic links | An email provider (P37 free allowance; Basic P9 is US$15 a month) | Depends on mailbox security; MFA not enforced | About 3 days | Not recommended: adds a provider and is weaker |
| D. Passwords plus TOTP | £0 | Password storage and resets become our problem | About 5 days | Not recommended |

**MWT Workspace check [unverified]:** MWT's Google Workspace administrator may need to allow the platform's OAuth client under the Workspace's API controls. The Google Cloud project's consent screen type (internal or external) depends on whose organisation owns the project. Both need checking with the owner of the project (§6, D4).

### 1.4 Backup and recovery

- **Milestone 1 keeps synthetic data only.** D1 Time Travel (7 days) is enough, and no R2 bucket is created.
- **Before real data (MVP-18):**
  - A nightly export to an `eu` R2 bucket, with personal fields still encrypted.
  - Run at night, because export blocks queries.
  - The export is driven from a scheduled job that can poll for up to a few minutes. The Worker's 10 ms CPU limit applies to CPU, not waiting, but this is **[unverified for the export loop]** and needs a staging test.
  - If that fails, use a scheduled GitHub Actions job running `wrangler d1 export` (a minute or two a night of Actions time; check the private repository's included minutes).
- **Restore test before real data:** restore last night's export into a scratch D1 database, then verify:
  - row counts
  - the audit chain
  - decrypting a synthetic record with the recovered keys
- **Keys are part of the backup.** An export is useless without its keys, so key recovery (§4.3) is tested in the same drill.

### 1.5 Infrastructure the specification proposed but Milestone 1 doesn't need

| Item | Decision for Milestone 1 | Why |
|---|---|---|
| R2 bucket | **Defer** to MVP-18 | No real data to back up; Time Travel covers staging |
| Custom domain | **Defer.** Use the free `workers.dev` address for staging | Saves about £50 a year until the pilot. Cookies use the `__Host-` prefix, so they stay bound to the exact host |
| Sentry, Grafana Cloud or other external observability | **Don't add** | Cloudflare's Workers Logs, Traces and Analytics Engine are enough, and avoid a new processor (`docs/mvp/OBSERVABILITY.md`) |
| Email provider | **Don't add** | Sign-in through Google needs no email. Invitations are shown to the administrator as a link to pass on |
| Lint toolchain (ESLint and plugins) | **Don't add yet** | `tsc --strict`, tests and the privacy scan catch what matters; avoids about 100 transitive packages. Revisit if code review needs it |
| Test framework | **Superseded by `docs/mvp/TESTING.md`:** Vitest with Cloudflare's Workers-runtime plugin and Istanbul coverage, Playwright and axe. Earlier position: don't add | Node's built-in `node:test` runs TypeScript directly (as this repository does), and `node:sqlite` tests the SQL. Node 22 marks `node:sqlite` experimental, so it is used in tests only, with Node pinned in CI |
| Full Gift Aid data model | **Build each table in the milestone that uses it** | Milestone 1 creates only the charity, user, membership, invitation, session, audit, access-grant, job-run and alert tables |
| AI review and agent workflows, Lighthouse | **Don't copy** from this repository | They cost API money and CI minutes, and none is needed for a back-office app at this stage. Playwright and axe are adopted with a new, smaller harness (`docs/mvp/TESTING.md`) |
| Production environment | **Not created** in Milestone 1 | Production waits for explicit approval and G5 (`docs/mvp/BACKLOG.md` §1) |

### 1.6 Cheapest viable alternatives compared

| Option | Cash cost a year | Meets the security and audit requirements? | Fit with the community and multi-charity direction | Verdict |
|---|---|---|---|---|
| **1. Proposed: Workers, D1 (EU) and Google sign-in, no custom domain** | **£0** (Free plans), or about £48 if Workers Paid is needed | Yes: database constraints, transactions, server-side roles, an append-only HMAC-chained audit log, field encryption | Yes: one tenant-aware database with `charity_id` throughout; later options in §1.8 | **Recommended** |
| 2. Extend the existing Google Sheet and Apps Script | £0 | **No.** Anyone with edit access can change any cell, including an "audit" tab. There are no constraints to stop double claiming, and four-eyes can't be enforced | No: it can't serve other charities | Cheapest, but fails PRD R10, R12 and A1 |
| 3. A desktop app with a local database on the Treasurer's computer | £0 | Partly. It is single-user, backups depend on one person, and losing the device is a risk | No | Rejected |
| 4. Workers with Neon Postgres (P35) | £0 | Yes; adds row-level security | Yes | Adds a second provider; its free plan's restore window is 6 hours, against D1's 7 days. Keep as the fallback |
| 5. Add the platform to the existing MWT website project (Pages Functions) | £0 | Yes | No: it mixes MWT's production site with the platform and its IP (`docs/PRODUCT-STRATEGY.md` §6b) | Rejected: it would change MWT's production project |
| 6. A small rented server with its own database | A monthly fee [not priced] plus operating-system patching | Possible | Possible | Rejected: more cost and more volunteer maintenance time |

### 1.7 Cost controls: Free plans first

**Allowed without further approval:**
- Cloudflare Workers Free and D1 Free, in the platform's own Cloudflare account, including Workers Logs, Workers Traces and Analytics Engine within their free allowances (`docs/mvp/OBSERVABILITY.md` §7).
- A private GitHub repository on the founder's existing plan, with its included Actions minutes.
- A Google Cloud project used only for the OAuth client, with no billing account attached.

**Anything else needs the founder's written approval first** (recorded in §6). That includes Workers Paid, R2, a custom domain, any monitoring, email or AI service, and any paid add-on. Once the pilot handles MWT's data, the same applies to MWT's trustees for any new processor.

**Measured triggers for Workers Paid.** None of these is a reason on its own to upgrade. Each first gets a code fix (chunking, fewer queries or indexes). The upgrade is justified only if one still holds after that fix.

| # | What is measured | Where it is read | Threshold that justifies Workers Paid |
|---|---|---|---|
| T1 | CPU-limit failures on an essential operation (sign-in, import, audit check, export) | Workers analytics: requests ending in "exceeded CPU", and CPU-time percentiles | More than 1% of an essential operation's requests over 7 days, **or** a scheduled job (audit check, backup) failing on CPU on 2 nights in a row, after the operation has been split into chunks |
| T2 | D1 rows written a day | D1 metrics in the Cloudflare dashboard | Over 80,000 (80% of the 100,000 daily limit) on 3 days in any 30, after batching. On the Free plan, D1 returns errors once a daily limit is reached, until the limit resets |
| T3 | D1 rows read a day | D1 metrics | Over 4 million (80% of 5 million) on 3 days in any 30, after indexes and query fixes |
| T4 | D1 database size | D1 metrics | Over 400 MB (80% of the 500 MB per-database limit) |
| T5 | Workers requests a day | Workers analytics | Over 80,000 (80% of 100,000) on any day. Not expected for a handful of volunteers |
| T6 | Cron triggers needed | `wrangler.toml` | More than the 5 allowed on the Free plan, after combining jobs into one scheduled handler |

**How the upgrade is decided:**
- A tripped trigger is reported to the founder with the evidence: a screenshot of the metric, the date range, and the fix already tried.
- The founder approves Workers Paid at US$5 a month (about £48 a year) in writing, recorded in §6, D7.
- No other service is added at the same time.

Workers Paid also lifts D1 to paid limits and extends Time Travel to 30 days. Those are side benefits, not triggers.

**GitHub Actions.** The private repository uses the plan's included minutes [check the founder's plan allowance before M1-1]. CI is one job of about 2 minutes. If monthly use passes 75% of the allowance, cut runs (docs-only changes skip tests) before buying minutes.

### 1.8 Tenancy: one tenant-aware D1 database

**Decision (approved in principle, 3 December 2026):** start with **one D1 database** shared by all charities.

**What makes it safe:**
- **Every tenant-owned record carries `charity_id`,** declared `NOT NULL` and referencing `charity`. Tenant-owned means anything that belongs to one charity: memberships, invitations, access grants, audit events, and, from Milestone 2, donors, declarations, donations, claims and so on.
- **Platform tables are the only exceptions,** and they are listed in a test allow-list:
  - `charity` itself
  - `app_user` (a Google identity that may belong to several charities)
  - `session`, which holds no tenant data, so the charity is resolved from membership on every request
- **References between tenant tables include `charity_id`.** Each parent table has a unique (`charity_id`, `id`), and children reference (`charity_id`, `parent_id`) as a composite foreign key. The database itself then refuses a row that points at another charity's record [check on staging D1 that foreign keys are enforced, in M1-3].
- **The charity comes from the session, never from the request.** It is resolved from the signed-in user's membership on the server. A charity ID in a URL or form is ignored.
- **One data-access layer.** Every function takes `charityId` and adds it to the query; no other code issues SQL. Unique constraints include `charity_id`, for example (`charity_id`, `reference`).
- **Each charity has its own audit chain and sequence** (M1-4).

**Cross-tenant isolation tests (M1-3 onwards, extended in every milestone that adds a table):**
- **Schema test:** reads the schema and fails if any table outside the allow-list lacks `charity_id NOT NULL` or lacks a composite foreign key to its parent.
- **Data-access tests:** every data-access function is run with two synthetic charities, A and B. A read, update or delete with A's context never sees or changes B's rows.
- **Static check:** fails if SQL that touches a tenant table has no `charity_id` condition, or if any SQL string is built by concatenation.
- **Foreign key test:** inserting a child that points at another charity's parent fails in the database.
- **Route tests:** a user of charity A who asks for a record ID belonging to B gets 404, not 403, so the existence of B's records isn't revealed. A user with memberships in both sees each only in that charity's context.
- **Audit tests:** chains stay separate, and charity A's verifier never reads B's events.
- **Export test (MVP-18):** a charity's export contains only its own rows.

**Not committed:** a database per charity, at 100 customers or any other size. Options to weigh when the second charity joins (backlog C1):

| Option | When it would make sense | Costs and drawbacks |
|---|---|---|
| **A. Stay with one database** and stronger checks (current plan) | Small charities with modest data; one operator | Simplest. A Time Travel restore rolls back every charity at once, so a single charity's data is restored from its export instead. Size limit: 500 MB on Free, 10 GB on Paid |
| **B. A group of databases (shards),** each holding several charities | Total data nears a database's size limit, or one large charity slows the others | Routing by charity; migrations run on each shard. Same code as A |
| **C. A separate database for a charity that needs it** | A contract or a DPIA requires physical separation, or a charity needs restores of its own | Needs Workers Paid beyond about 8 charities (10 databases on Free, shared with staging). Migrations, backups and checks multiply per database |
| **D. A database per charity for everyone** | Only if most charities need C | Highest operating effort for a volunteer team. Cross-charity reporting (fees, health checks) becomes harder |
| **E. Postgres with row-level security** (for example Neon, P35) | If database-enforced isolation per row is needed and D1 can't meet it | A second provider, a migration, and a shorter free restore window |

**Signals that reopen the decision:** the database passes 80% of its size limit; a charity's contract or DPIA requires separation; restore needs differ between charities; or an isolation test ever fails in production. A failed isolation test is treated as a security incident.

## 2. What to reuse from this repository

| Component | Where | Reuse in Milestone 1? | Reason |
|---|---|---|---|
| Gift Aid field validation: names, HMRC field lengths, postcode normalisation | `lib/giftaid/validate.ts` | **Copy unchanged in Milestone 2** (MVP-06). Not needed in Milestone 1 | Pure, tested and erasable TypeScript, so it runs in Node and Workers as is |
| Gift Aid calculation | `lib/calculators.ts` (`giftAidOnTop`) | **Re-express in pence in Milestone 2**, with the same rounding tests | The website function works in pounds as floating-point numbers. Claims need whole pence so totals reconcile exactly. Same rule (25p per £1, to the penny), different number type |
| Declaration wording and version | `lib/giftaid/declaration.ts` | **Import as data in Milestone 2** | MWT-specific; stays in this repository as the source |
| OAuth state cookie and callback pattern | `functions/api/auth.ts`, `functions/api/callback.ts` | **Reuse the pattern** in PR M1-5 | Same one-time state in an HttpOnly cookie. Adds PKCE, a nonce, ID-token checks and server-side sessions, which a back-office app needs |
| HMAC signing with a timestamp | `lib/contact/sheet.ts` | **Reuse the approach** for the audit HMAC chain (M1-4); the code itself later, for the website form (M2) | Proven WebCrypto HMAC use |
| Security headers | `public/_headers` | **Reuse, made stricter** (M1-1) | Same CSP, `X-Frame-Options`, HSTS and `nosniff`. No `unsafe-inline` scripts, because there is no third-party widget |
| Privacy scanner and patterns | `scripts/privacy-scan.mjs`, `scripts/lib/privacy-patterns.mjs` | **Copy** (M1-1) | Same rules. Only file names and line numbers are printed |
| Synthetic privacy samples assembled at runtime | `tests/helpers/privacy-samples.mjs` | **Reuse the technique** (M1-3) | Lets tests use valid-format postcodes without any literal postcode in the repository. Synthetic donors use non-geographic `ZZ99` pseudo-postcodes |
| Exact version pins and SHA-pinned actions test | `tests/scripts/dependencies.test.mjs`, `.github/dependabot.yml` | **Copy** (M1-1) | Supply-chain controls that already work here |
| CI workflow shape (`verify` job, timeouts, docs-only skips) | `.github/workflows/build-on-pass.yml` | **Reuse the shape**, much smaller (M1-1) | One job of about 2 minutes: types, tests, privacy scan |
| Spec-driven docs and agent rules | `AGENTS.md`, `scripts/spec-lint.mjs` | **Adapt** (M1-1) | Same discipline; rules rewritten for a product rather than MWT's website |
| Gift Aid Sheet scripts | `integrations/google-sheet/GiftAid.gs` | **Not in Milestone 1.** Matching and export rules are ported in Milestones 2 to 4 | Working MWT functionality stays untouched in this repository |
| AI review, agents, Lighthouse, e2e workflows | `scripts/ai-*.mjs`, `.github/workflows/agent-*.yml` | **No** | Cost and complexity without benefit at this stage |

Nothing in this repository changes. MWT's production website, forms and Sheet keep working exactly as they do.

## 3. Refined Milestone 1 backlog: proposed PR sequence

All code PRs are in the **new platform repository** (decision D1).

Every PR must:
- be small and independently reviewable
- run `npm run check` (types, tests, privacy scan, dependency pins) in CI
- use only synthetic data
- have no AI workflows and no production deployment

Effort is in founder working days. "Ongoing cost" is cash a year plus maintenance.

### M1-0. Set-up by the owner (not a PR)

| | |
|---|---|
| Purpose | Create what code can't: the private repository, a Cloudflare account for the platform (separate from MWT's website account), the staging D1 database with the `eu` jurisdiction, and a Google Cloud project with an OAuth client (staging redirect URL only) |
| Dependencies | Decisions D1 to D5 approved by the people named in §6 |
| Acceptance criteria | Repository exists, with branch protection on `main`. Staging D1 shows jurisdiction `eu`. OAuth client restricted to the staging redirect URL. A Cloudflare API token limited to Workers scripts and D1 for that account, stored as a GitHub environment secret for staging only. The Google Cloud project has no billing account. No paid plan or extra service is enabled (§1.7). Once the deputy operator is appointed (D6), they are added as a second administrator on each account |
| Security | The platform account is separate from MWT's website account. Least-privilege token. Multi-factor sign-in on GitHub, Cloudflare and Google Cloud for everyone with access |
| Effort | 0.5 day (owner and founder) |
| Ongoing cost | £0 |

### M1-1. Repository skeleton and CI (MVP-01, part 1)

| | |
|---|---|
| Purpose | A Worker that answers a health page with security headers, plus CI. No database, no deploy |
| Files | Planned, in the platform repository: `package.json`, `package-lock.json`, `tsconfig.json`, `wrangler.toml` (no bindings yet), `src/index.ts`, `src/http/headers.ts`, `src/http/router.ts` (a few lines; no library), `scripts/privacy-scan.mjs`, `scripts/lib/privacy-patterns.mjs`, `tests/unit/headers.test.ts`, `tests/scripts/dependencies.test.mjs`, `.github/workflows/ci.yml`, `.github/dependabot.yml`, `AGENTS.md`, `README.md`, `SECURITY.md`, `docs/` (a copy of the MVP spec) |
| Dependencies | **Development only, exact versions:** `typescript`, `wrangler`, `@cloudflare/workers-types`, `vitest`, `@cloudflare/vitest-plugin`, `@vitest/coverage-istanbul`, `@playwright/test`, `@axe-core/playwright` (D5, revised by `docs/mvp/TESTING.md`). No runtime dependencies |
| Testing | Vitest `unit` and `integration` projects, Istanbul coverage with thresholds and ratchet, the outbound-network guard, and CI jobs `changes`, `check`, `e2e-smoke` and `gate` (`docs/mvp/TESTING.md` §7, T1 and T6) |
| Observability | Planned `src/telemetry/log.ts`: the telemetry module with the envelope and allow-list (`docs/mvp/OBSERVABILITY.md` §3); a `request_id` on every request, returned as `X-Request-Id`; Workers Logs on with structured JSON |
| Acceptance criteria | `npm run check` passes locally and in CI in under 3 minutes. Every log line has `env`, `service`, `release`, `request_id` and `tenant`; unknown fields are rejected. Every response carries CSP (`default-src 'none'` plus what pages need), HSTS, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` and `Cache-Control: no-store`. Unknown routes return 404 |
| Tests | Headers on every route; 404 handling; privacy scan of `src/`, `tests/`, `docs/`; exact pins and SHA-pinned actions; the telemetry envelope; sentinel values never appear in captured logs |
| Security | CI has read-only `contents` permission and no secrets. Actions pinned by SHA. Monthly Dependabot |
| Effort | 2.5 days (0.5 day for the telemetry module, 0.5 day for the test harness) |
| Ongoing cost | £0. CI is about 2 minutes per push [check the private repository's included Actions minutes]. Dependency updates about 1 hour a month |

### M1-2. Staging deployment (MVP-01, part 2)

| | |
|---|---|
| Purpose | Deploy the skeleton to staging on `workers.dev`, by manual dispatch only |
| Files | Planned, in the platform repository: `.github/workflows/deploy-staging.yml` (`workflow_dispatch`, `staging` environment), `wrangler.toml` (staging environment, D1 binding), `docs/runbooks/deploy.md` |
| Dependencies | M1-0, M1-1 |
| Acceptance criteria | A manual run deploys to the staging `workers.dev` address, and the health page returns 200 with the headers above. Workers Logs and Traces are on for staging at 100% sampling. **No production environment exists in the configuration.** Deployment is never automatic |
| Tests | A post-deploy smoke check in the workflow (curl the health page, check the headers) |
| Security | The token is scoped to staging. The workflow can only target `staging`. Staging holds synthetic data only |
| Effort | 1 day |
| Ongoing cost | £0 |

### M1-3. Database foundations and synthetic data (MVP-02, foundation tables only)

| | |
|---|---|
| Purpose | Migrations, a data-access layer that requires a `charity_id`, and a synthetic data generator |
| Files | Planned, in the platform repository: `migrations/0001_foundation.sql` (tables: `charity`, `app_user`, `membership`, `invitation`, `session`, `audit_event`, `access_grant`), `src/db/client.ts` (a small interface over D1's `prepare`, `bind` and `batch`; records each query's duration and rows read, logging slow queries without SQL values), `src/db/charity.ts`, `src/db/users.ts`, `test/support/d1.ts` (fresh local D1 per test file in the Workers runtime, migrations applied with `applyD1Migrations()`), `test/factories/` (`docs/mvp/TESTING.md` §4.4), `tests/helpers/synthetic.ts` (seeded generator: fictional names, `ZZ99` pseudo-postcodes assembled at runtime, `example.invalid` emails, all assembled at runtime so the privacy scanner never sees a literal postcode or email), `tests/unit/db.test.ts`, `scripts/seed-staging.mjs` |
| Dependencies | M1-1 |
| Acceptance criteria | Migrations apply cleanly to an empty database, and again with no change. Tenancy follows §1.8: every tenant-owned table has `charity_id NOT NULL`, composite foreign keys and charity-scoped unique constraints. Every data-access function takes `charityId` and adds it to the query. Roles are limited to `admin`, `approver`, `volunteer` and `viewer` by a `CHECK` constraint. Staging is seeded with two synthetic charities ("Example Charity A" and "B") and synthetic users only, so isolation can be shown on staging too |
| Tests | Migrations; constraints (unique membership, role check); the §1.8 isolation suite (schema test, two-charity data-access tests, static SQL check, cross-charity foreign key test); foreign-key enforcement checked once against staging D1; a check that the synthetic generator emits no literal postcode pattern into files |
| Security | Parameterised SQL only. No personal data in the seed. Times stored in UTC |
| Effort | 2.5 days (0.5 day more for the isolation suite) |
| Ongoing cost | £0 |

### M1-4. Tamper-evident audit log (MVP-03)

| | |
|---|---|
| Purpose | Every change writes an audit event in the same D1 batch. Events form a per-charity chain that can't be quietly edited |
| Files | Planned, in the platform repository: `src/audit/event.ts`, `src/audit/chain.ts`, `src/audit/verify.ts`, `migrations/0002_audit_guards.sql` (triggers that abort `UPDATE` and `DELETE` on `audit_event`), `src/cron.ts` (one scheduled handler: the 15-minute alert job, which also runs the daily audit check), `src/ops/job-run.ts`, `src/ops/alerts.ts`, `migrations/0003_ops.sql` (`job_run`, `alert`), `.github/workflows/health-check.yml` (hourly external check of an authenticated `/health` endpoint), `docs/runbooks/incidents.md` (severities and escalation), `tests/unit/audit.test.ts`, `tests/unit/alerts.test.ts` |
| Design | Per-charity sequence number, unique (`charity_id`, `seq`), so two writers can't fork the chain: the second fails and retries. Each event's `mac` is HMAC-SHA256 over the event's canonical JSON plus the previous `mac`, using `AUDIT_KEY` (a Worker secret). Someone with database access but not the key can't rewrite history undetected. Only field names are stored for personal fields, never values. The daily check verifies the events added since the last checkpoint, in chunks within the 10 ms limit |
| Dependencies | M1-3 |
| Observability | Every scheduled run writes a `job_run` row. The alert job raises P1 for a failed audit check, P2 for repeated job failures and missed runs (`docs/mvp/OBSERVABILITY.md` §6), and opens a GitHub issue with codes and IDs only. The hourly external check opens an issue if `/health` fails or reports the alert job as stale |
| Acceptance criteria | A change and its audit event commit together, or neither does. A failed or missed audit check produces an alert and a GitHub issue on staging; the issue holds no personal data. Updating or deleting an event fails. Altering any stored event, or removing one from the middle, is reported by the verifier, with the first bad sequence number. Concurrent writes produce a single unbroken chain. A synthetic sentinel value placed in a personal field never appears in `audit_event` |
| Tests | All of the above, run against a local D1 in the Workers runtime, plus a one-off check on staging D1 that the triggers behave the same |
| Security | `AUDIT_KEY` is generated offline, stored as a secret, and included in key recovery (M1-8). The verifier's result is shown to administrators (later, on the home page) |
| Effort | 3 days (0.5 day for job runs, alerts and the health check) |
| Ongoing cost | £0. Uses 1 of the 5 free cron triggers. Alert review about 1 hour a month |

### M1-5. Google sign-in and sessions (MVP-04, part 1)

| | |
|---|---|
| Purpose | Invited users sign in with MWT Google accounts, with server-side sessions |
| Files | Planned, in the platform repository: `src/auth/google.ts` (authorisation URL with state, nonce, PKCE S256 and `hd`), `src/auth/id-token.ts` (RS256 verification through WebCrypto, Google JWKS cached), `src/auth/session.ts`, `src/routes/auth.ts`, `tests/unit/auth.test.ts`, `tests/helpers/fake-google.ts` (a local RSA key and JWKS) |
| Rules | After the signature check, the ID token must have: the right `iss` and `aud`; an unexpired `exp`; a `nonce` matching the one sent; `email_verified` true; an `hd` equal to MWT's domain. The user is identified by Google's `sub`, not by email. A first sign-in is allowed only with an unexpired, unused invitation for that email; there is no automatic account creation |
| Sessions | 32 random bytes, sent in a `__Host-session` cookie (HttpOnly, Secure, SameSite=Lax, Path=/). Only the SHA-256 of the token is stored. Idle timeout 30 minutes; absolute timeout 8 hours. A new session ID is issued at sign-in. Sign-out deletes the row |
| Dependencies | M1-0 (OAuth client), M1-3, M1-4 (sign-ins and failures are audited, without the token or email) |
| Acceptance criteria | A valid invited MWT user signs in. Each of these is refused and logged with a reason code only: wrong state, reused code, wrong audience, expired token, wrong nonce, missing or other `hd`, unverified email, no invitation. Idle and absolute expiry work. A stolen cookie value doesn't match a database row unless it is the real token |
| Tests | Every refusal case above against the fake Google key; cookie flags; session expiry and rotation |
| Security | No library. Client secret and keys in Worker secrets. No ID token or email in logs. The redirect URL is fixed and not taken from the request |
| Testing | The Playwright and axe harness against `wrangler dev`, using the fake Google sign-in server; journey E1 (`docs/mvp/TESTING.md` §5, T4) |
| Effort | 3.5 days (0.5 day for the end-to-end harness) |
| Ongoing cost | £0 (Google OAuth client is free) |

### M1-6. Roles, server-side authorisation, CSRF protection and operator separation (MVP-04, part 2)

| | |
|---|---|
| Purpose | One place decides what each role may do. Forms are protected against cross-site requests. The founder's operator access is separate and audited |
| Files | Planned, in the platform repository: `src/auth/permissions.ts` (the matrix from `docs/mvp/PRD.md` §3), `src/auth/authorize.ts`, `src/http/csrf.ts`, `src/routes/admin-users.ts` (list users, invite, change role, revoke), `src/routes/access-grants.ts`, `src/ui/layout.ts` and minimal pages, `tests/unit/authorize.test.ts`, `tests/unit/routes-permissions.test.ts` |
| Rules | Default deny: every route declares its action, and a test fails if one doesn't. Every POST needs a CSRF token tied to the session and a matching `Origin` header. The operator identity has no membership. An administrator can grant it time-limited access (up to 24 hours), which is audited and shown to the administrator. Administrators can't remove the last administrator. Role changes are audited |
| Dependencies | M1-5 |
| Acceptance criteria | AC-W1-2 and AC-W1-3 (`docs/mvp/PRD.md` W1). A volunteer's request to an approver action returns 403 from the server even if crafted by hand. A POST without a valid CSRF token or with a foreign `Origin` returns 403. Operator access without an active grant returns 403; with a grant it works until expiry, and every request is audited |
| Tests | The permission matrix, every role against every route; CSRF; grant expiry; last-administrator protection; the §1.8 route tests (another charity's record ID returns 404; a user in two charities sees each only in its own context) |
| Security | Authorisation on the server only. Pages render only data the role may see |
| Testing | Journeys E2 and E3; scenarios S4, S5, S6 and S9 (`docs/mvp/TESTING.md` §4.2, T5) |
| Effort | 3.5 days (0.5 day for the journeys) |
| Ongoing cost | £0 |

### M1-7. Field encryption and blind indexes (MVP-05, part 1)

| | |
|---|---|
| Purpose | A tested library to encrypt donor fields and look them up by exact value, ready for the donor tables in Milestone 2 |
| Files | Planned, in the platform repository: `src/crypto/keyring.ts`, `src/crypto/fields.ts`, `src/crypto/blind-index.ts`, `tests/unit/crypto.test.ts` |
| Design | AES-256-GCM with a random 96-bit IV. Additional authenticated data is charity ID, table, column and row ID, so a ciphertext can't be moved to another row or field unnoticed. Versioned format `v1.<keyId>.<iv>.<ciphertext>`; the keyring supports several key IDs for rotation. Blind indexes are HMAC-SHA256 with a **separate** key over the normalised value: email lower-cased and trimmed; surname plus normalised postcode, reusing `normalisePostcode` from `lib/giftaid/validate.ts` |
| Dependencies | M1-1 |
| Acceptance criteria | Round trip works. A tampered ciphertext, IV or additional data fails to decrypt. The same value in two rows gives different ciphertexts but the same blind index. A record encrypted with an old key still decrypts after a new key is added |
| Tests | All of the above with synthetic values, plus known-answer tests |
| Security | WebCrypto only; no library. Keys never logged. Blind indexes are deliberately exact-match only, to limit guessing |
| Effort | 1.5 days |
| Ongoing cost | £0 |

### M1-8. Key management and recovery (MVP-05, part 2)

| | |
|---|---|
| Purpose | Keys can be generated, stored, rotated and recovered **without depending on the founder**, so neither the platform nor MWT loses data if the founder is unavailable. The full recovery model is in §4.3a |
| Files | Planned, in the platform repository: `scripts/generate-keys.mjs` (runs offline with Node's crypto; prints each key once with a short fingerprint), `scripts/decrypt-export.mjs` (offline tool: an export plus the keys gives readable CSV, with no platform, Cloudflare or network access needed), `src/crypto/canary.ts` (a synthetic canary record encrypted under each key, used to prove recovery without touching real data), `docs/runbooks/key-custody.md`, `docs/runbooks/recovery-drill.md` |
| Keys | `DATA_KEY_v1` (fields), `INDEX_KEY_v1` (blind indexes) and `AUDIT_KEY` (chain) are separate for staging and production. They are stored as Worker secrets |
| Recovery | Offline sealed copies held by two MWT key custodians, neither of them the founder, plus the founder's operational copy (§4.3a) |
| Rotation | Add a new key ID, re-encrypt in the background (later milestone), then retire the old key. Envelopes are reissued on every rotation |
| Dependencies | M1-4, M1-7 |
| Acceptance criteria | (1) `decrypt-export.mjs` turns a staging export into CSV on a computer with no network, using only the printed keys, and the canary decrypts to its known value. (2) **A rehearsal drill on staging is run by an MWT key custodian, not the founder,** following only the runbook: the custodian decrypts the canary, verifies the audit chain and checks row counts. The founder doesn't assist. (3) The result, date, time taken and any runbook fixes are recorded and reported to MWT's trustees |
| Tests | Generator output format and fingerprints; decrypt tool round trip on a synthetic export; the tool refuses a wrong key with a clear message; canary checks |
| Security | Keys generated offline, never committed, never in CI logs, never emailed or stored in cloud drives. Staging and production keys differ. Custodians' names are kept in MWT's private register, not in the repository |
| Effort | 1.5 days (0.5 day more for the offline decrypt tool and the canary) |
| Ongoing cost | £0. A quarterly seal check takes minutes; an independent drill takes about 2 hours every 6 months |

### Summary

| PR | Backlog item | Effort (days) |
|---|---|---|
| M1-0 (owner set-up) | All | 0.5 |
| M1-1 Skeleton, CI, telemetry module and test harness | MVP-01 | 2.5 |
| M1-2 Staging deploy | MVP-01 | 1 |
| M1-3 Database foundations, tenant isolation and synthetic data | MVP-02 | 2.5 |
| M1-4 Audit log, job runs and alerts | MVP-03 | 3 |
| M1-5 Google sign-in, sessions and the end-to-end harness | MVP-04 | 3.5 |
| M1-6 Roles, CSRF, operator separation and journeys E2 and E3 | MVP-04 | 3.5 |
| M1-7 Field encryption | MVP-05 | 1.5 |
| M1-8 Key management and independent recovery | MVP-05 | 1.5 |
| Contingency | | 0.5 |
| **Total** | | **About 20 person-days** (was 18; backlog estimate: 21). With two contributors, about 13 working days elapsed (`docs/mvp/EXECUTION-PLAN.md`) |

**Engineering baseline (proposed):** if the stack in `docs/mvp/ENGINEERING-BASELINE.md` is approved, M1-1 becomes PR1 (Next.js on Workers), M1-3 becomes PR2 (D1, Drizzle and tenancy), a UI shell PR3 is added for Contributor B, and the total rises to about 22 person-days (§14 there).

**This is an indicative effort estimate, not a delivery commitment.** The stronger isolation tests (M1-3) and the independent recovery tooling (M1-8) add a day between them, and the observability foundations (M1-1, M1-4) another day; both came from contingency. The testing decision (`docs/mvp/TESTING.md`) adds 1.5 days for the test and end-to-end harness (M1-1, M1-5, M1-6), and half a day of contingency is restored, giving about 20 person-days. If the work needs longer, the sequence stays the same and the PRs stay small; scope isn't cut to fit the estimate.

The saving against the backlog comes from:
- leaving R2 to MVP-18
- adding no lint or test frameworks
- creating only the foundation tables now; donor, declaration and donation tables move to the Milestone 2 items that use them (about 1 day moves there)

**Order and parallel work.** M1-1, then M1-2 and M1-3 in either order, then M1-4, then M1-5, then M1-6. M1-7 can start any time after M1-1. M1-8 comes last. The two-person schedule is in `docs/mvp/EXECUTION-PLAN.md`.

**Ongoing cost after Milestone 1:**
- **Cash:** £0 a year.
- **Founder time:** about 2 hours a month for dependency updates and a quarterly key and restore drill.

## 4. Security requirements for Milestone 1

### 4.1 Authentication and sessions
- **Google sign-in only**, with all the ID-token checks in M1-5. Invitations are required; there are no shared accounts.
- **Server-side sessions** store only a hashed token, with idle and absolute timeouts, rotation at sign-in and deletion at sign-out.
- **Failed sign-ins** are audited with a reason code. No email or token is logged.

### 4.2 Server-side authorisation
- **One permission matrix**, default deny, and every route declares its action (tested).
- **CSRF protection:** a token plus an `Origin` check on every state-changing request.
- **Operator access is a separate identity.** It is time-limited, granted by MWT's administrator, and audited.

### 4.3 Encryption, keys and recovery
- **Donor fields** use AES-256-GCM, bound to their row and field. Blind indexes use a separate key.
- **Three separate keys** per environment, generated offline.
- **Recovery doesn't depend on the founder** (§4.3a).
- **An independent recovery drill** is required before any real data (M1-8, MVP-18).

### 4.3a Key custody and recovery model

**Goal:** if the founder is unavailable, MWT can still read all its data, and the platform can keep running.

**Named responsibilities.** These are roles. The people are appointed by MWT's trustees, or by the founder for platform roles, and their names are recorded in MWT's private key-custody register, not in the repository.

| Role | Who (appointed by) | Responsibility |
|---|---|---|
| Platform operator | The founder | Generates keys offline, sets Worker secrets, rotates keys, keeps the runbooks current. Holds the operational copy in a password manager with multi-factor sign-in |
| Deputy operator | A named technical person (founder appoints; MWT trustees told) [TBD] | Second administrator on the platform's Cloudflare account, GitHub repository and Google Cloud project, so the platform can keep running without the founder. Has no standing access to donor data |
| MWT key custodian 1 | An MWT officer, for example the Treasurer or IT Director (MWT trustees) [TBD] | Holds sealed envelope 1. Runs or witnesses drills |
| MWT key custodian 2 | An MWT trustee independent of the founder (MWT trustees) [TBD] | Holds sealed envelope 2 in a different place from envelope 1. Runs or witnesses drills |
| Drill witness | The custodian not running the drill, or MWT's IT Director | Confirms the drill was done without the founder's help and signs the record |

**Offline recovery:**
- **Two sealed copies.** Each production key set is printed with key IDs and fingerprints, then sealed in two numbered tamper-evident envelopes held by the two MWT custodians in separate secure places.
- **Never in digital storage.** Envelopes are never photographed, scanned, emailed or stored in a cloud drive.
- **Each envelope is complete,** so either custodian alone can recover. This favours availability for a small charity. It is balanced by the opening rules below.
- **Split keys rejected for now.** Splitting a key between people (Shamir's scheme) would need a library or hand-written cryptography (D5).
- **MWT can read its data without the platform.** The planned `scripts/decrypt-export.mjs` (M1-8) turns an export plus the envelope keys into readable CSV on an offline computer, with no Cloudflare account or network needed.
  - From MVP-18, MWT keeps its own copies of the encrypted exports in storage it already controls [MWT's existing Google Workspace proposed; trustees decide, D6]. No new service is added.
- **Account continuity.** Every account the platform needs has at least two administrators: the founder and the deputy operator. Each has their own multi-factor sign-in, with recovery codes stored offline.

**Access controls:**
- **Who can change secrets:** only the operator and the deputy operator. Worker secrets can't be read back from the dashboard or Wrangler once set [confirm on Cloudflare's secrets documentation in M1-0], so account access alone doesn't reveal keys.
- **CI can't change or read secrets.** The CI token can deploy to staging only; it can't set or read secrets or touch production.
- **Every envelope opening is logged** in MWT's register: date, who, why and witness. Two people must be present.
- **An unscheduled opening** (anything other than a drill) means the keys are rotated and new envelopes issued within 30 days, and MWT's trustees are told.
- **The register is reviewed each year** by MWT's trustees: custodians, the deputy operator, and everyone with account access. A custodian who leaves triggers re-issue to a new custodian and rotation.

**Periodic independent recovery and restoration tests:**
- **Rehearsal in Milestone 1,** on staging keys (M1-8).
- **Before any real data,** a full drill with production envelopes. The independent test is part of gate G5, together with the backup restore in MVP-18.
- **After that, every 6 months,** and after any key rotation, custodian change or unscheduled opening.
- **Quarterly seal check:** custodians confirm the seal is intact and the serial matches the register, without opening the envelope.

**How a drill runs:**
- **Who and where:** an MWT custodian runs it, not the founder, with the runbook, one envelope and the latest export, on an offline computer.
- **What it must show:** the canary decrypts; the audit chain verifies in a scratch database; row counts match.
- **The founder may be told the result,** but doesn't assist.
- **Afterwards:** the envelope is resealed in a new numbered envelope. The result, time taken and runbook fixes are reported to MWT's trustees.
- **A failed drill** is fixed and repeated within 30 days. No real data is loaded, or loaded further, until it passes.

### 4.4 Audit integrity
- **Same transaction:** the audit event is written in the same D1 batch as the change.
- **No edits:** triggers block updates and deletes.
- **One chain:** a per-charity sequence prevents forks. The HMAC chain needs a secret key to forge.
- **Daily verification**, with the result shown to administrators.
- **No personal values** in audit events.

### 4.5 Backups and restoration
- **Milestone 1:** D1 Time Travel only, with synthetic data.
- **Before real data:** nightly encrypted exports to an `eu` R2 bucket and a tested restore, including keys (MVP-18).

### 4.6 Data minimisation
- **Milestone 1 stores no donor data.**
- **Users:** the platform keeps only Google's `sub`, the email used for the invitation, a display name and the role.
- **Logs:** no request bodies, query strings with personal data, tokens or emails.
- **Uploads:** imported files (later milestones) are processed in memory and not kept.

### 4.7 Delivery safeguards
- **Real donor data is prohibited.** Development and testing use synthetic data only. No real MWT donor data, not even a sample or an anonymised extract, is loaded, imported, copied to a developer's machine or used in a test until **all** of these are done (gate G5 in `docs/mvp/BACKLOG.md` §1):
  1. MWT's trustees approve the **data protection impact assessment**, with specialist data protection advice.
  2. MWT's trustees approve the **data processing arrangements**: the data processing agreement between MWT (controller) and the platform (processor), including Cloudflare as a sub-processor.
  3. MWT's trustees approve the **data residency arrangement** (D3): EU storage, and request processing at Cloudflare's edge.
  4. MWT's trustees approve the **security controls and operational safeguards**:
     - the Milestone 1 security controls in §4.1 to §4.6, working on staging
     - key custodians appointed and the independent recovery drill passed (§4.3a)
     - backups and a tested restore (MVP-18)
     - access reviewed (only invited MWT users; operator access by grant only)
     - an incident and breach runbook, including how MWT reports a breach as controller
     - a production environment approved by the owner
- **Who confirms the gate:** the independent MWT trustees, in writing. The founder doesn't approve it alone, because of the dual role (`docs/PRODUCT-STRATEGY.md` §6c).
- **How the gate is enforced in Milestone 1:**
  - No production environment exists.
  - Staging holds synthetic data only.
  - The privacy scanner and synthetic-data generator keep real-looking personal data out of the repository.
- **Every code PR** runs types, tests, the privacy scan and the dependency checks. No AI review or agent workflows; no Lighthouse or browser tests.
- **No production environment** in Milestone 1. Creating one needs the owner's explicit approval.
- **This repository stays as it is**, so MWT's website, forms and Gift Aid Sheet are unaffected.

## 5. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| The 10 ms CPU limit is too tight for some requests | Medium (imports in Milestone 2) | Low | Process in chunks. Workers Paid at about £48 a year if needed (D7) |
| Lost encryption or audit keys | Low | **High:** data unreadable, chain unverifiable | Two sealed envelopes held by MWT custodians plus the operator's copy; quarterly seal checks; independent drills every 6 months (§4.3a) |
| The founder becomes unavailable | Low | **High:** platform stops; MWT can't reach its data | A deputy operator with administrator access to every account; MWT holds the keys, its own export copies and an offline decrypt tool (§4.3a) |
| One charity's data is shown to another (from the second charity onwards) | Low | **High** | The §1.8 isolation suite in every milestone; charity resolved from the session only; composite foreign keys; a failed isolation test treated as an incident |
| Costs creep through unapproved services | Low | Medium | §1.7: only the listed free services; measured triggers and written approval for anything else |
| No UK-only hosting; requests may be processed outside the EU in transit | Certain (a fact of the platform) | Medium (compliance) | EU storage relies on UK adequacy for the EEA. Record it in the DPIA; MWT trustees decide (D3) |
| MWT's Workspace blocks the platform's OAuth client | Medium | Low | The Workspace administrator allows it, or use Cloudflare Access instead |
| Local D1 in tests behaves differently from hosted D1 | Low | Medium | Tests run in the Workers runtime with a local D1 (`docs/mvp/TESTING.md`), plus a staging check of migrations and triggers in M1-3 and M1-4 |
| A database export blocks queries | Certain during export | Low | Exports run at night (MVP-18) |
| Private repository CI minutes run out | Low | Low | One small job; docs-only changes skip tests; check the plan's included minutes |
| Founder's dual role (MWT trustee and platform operator) | Certain | Medium (governance) | Operator identity separated; MWT-granted access; independent trustee approvals (`docs/PRODUCT-STRATEGY.md` §6c) |
| Scope creep beyond Milestone 1 | Medium | Medium | Each PR is limited to the files listed; Milestone 2 starts only after the owner's review |

## 6. Decision register

**Already approved in principle by the owner (3 December 2026):**
- the overall architecture
- the Milestone 1 approach and small-PR sequence
- one tenant-aware D1 database (§1.8)
- Free plans first (§1.7)
- the effort as an indicative estimate, not a delivery commitment (18 days then; about 20 after the observability and testing decisions)

**Who decides what.** The founder approves what the bootstrap controls: the founder's own time, money, accounts and the platform's engineering. MWT's trustees approve anything about MWT's data, MWT's accounts or MWT's people; they are the data controller. Specialist advice informs decisions that carry legal or data protection risk.

| # | Decision | Founder can approve | Needs MWT trustee approval | Needs specialist advice | Proposed default |
|---|---|---|---|---|---|
| D1 | New **private repository** for the platform, and who owns it | **Yes:** a private repository under the founder's account during the bootstrap | The pilot licence MWT receives (part of G5) | **Legal:** IP ownership and licensing before any community structure or commercial use (`docs/PRODUCT-STRATEGY.md` §6b) | Founder's account now; ownership revisited with legal advice |
| D2 | **Cloudflare account for the platform**, separate from MWT's website account, on Free plans | **Yes** | No; MWT's website account isn't touched | No | Approve |
| D3 | **Data residency:** D1 (and later R2) in the `eu` jurisdiction, with request processing at Cloudflare's edge | **Yes, for synthetic-data development only** | **Yes, before real data:** recorded in the DPIA and data processing agreement | **Data protection:** DPIA, the processing agreement, and Cloudflare's processing terms and sub-processors | Approve for synthetic data now; trustees decide before real data |
| D4 | **Sign-in:** Google OpenID Connect restricted to MWT's Workspace domain, with Cloudflare Access as the fallback | **Yes:** the technical option, and a Google Cloud project with no billing | **Yes:** MWT's Workspace administrator allows the app. Trustees decide whether the Google Cloud project sits under the founder or MWT | No | Option A; project owner confirmed by MWT |
| D5 | **Proposed to be superseded by ADR-002 and ADR-005 in `docs/mvp/ENGINEERING-BASELINE.md`** (Next.js, React, the OpenNext adapter and Drizzle at runtime), pending the founder's approval. Until then: **Development dependencies only:** `typescript`, `wrangler`, `@cloudflare/workers-types`, plus the test tools in `docs/mvp/TESTING.md` §1 (Vitest, Cloudflare's Vitest plugin, Istanbul coverage, Playwright, axe). No runtime libraries | **Yes** | No | No | Approve |
| D6 | **Key custody and recovery** (§4.3a) | **Yes:** the design, and appointing a deputy operator | **Yes:** appoint the two MWT key custodians; approve where MWT keeps its export copies; receive drill results | **Optional security review** of the recovery model before real data | Approve the design; trustees appoint custodians |
| D7 | **Proposed to be amended by ADR-003 in `docs/mvp/ENGINEERING-BASELINE.md`** (Workers Paid from the first staging deploy, because a server-rendered Next.js Worker exceeds the Free plan's size and CPU limits; confirmed by PR1's measurements), pending approval. Until then: **Cost limit:** Free plans only; Workers Paid (about £48 a year) only on a measured trigger (§1.7, T1 to T6) with the founder's written approval; nothing else without approval | **Yes**: the founder funds it | Only if a service would process MWT's data (a new sub-processor) | No | Approve |
| D8 | **Staging only:** no production environment, real data or custom domain in Milestone 1 | **Yes** | **Yes, to lift it:** real data needs the §4.7 gate | **Data protection,** as in D3, before the gate is lifted | Approve |
| D9 | **Observability** (`docs/mvp/OBSERVABILITY.md`): Cloudflare-native telemetry with no personal data, alerts via GitHub issues and in-app banners, no Sentry or Grafana for now | **Yes:** the design and the free-plan tooling | **Yes, before real data:** the DPIA records that Cloudflare may store telemetry outside the EU, which is acceptable only because it holds no personal data | **Data protection,** as part of the DPIA (D3) | Approve |

**Gate G5 needs all of these, and none can be approved by the founder alone:**
- the data protection impact assessment
- the data processing agreement
- the residency arrangement (D3)
- the operational safeguards (§4.7)

Specialist advice is needed for the data protection impact assessment and the data processing agreement, and for IP before commercial use. The Treasurer confirms the HMRC rules before the first claim (`docs/mvp/README.md`).

## 7. What happens after approval

1. The founder approves D1, D2, D5, D7, D8 and D9, and D3 and D4 for synthetic-data development.
2. MWT confirms its part of D4 (Workspace administrator; Google Cloud project owner). MWT's trustees start appointing the key custodians (D6). Nothing in M1-1 to M1-7 waits for the custodians, but M1-8's drill does.
3. The owner completes M1-0.
4. PRs M1-1 to M1-8 are opened one at a time in the platform repository, each with its tests and checks.
5. At the end of Milestone 1, a staging demonstration for the Treasurer: sign in, see a role-appropriate page, view the audit log and the verifier's result, see isolation between the two synthetic charities, and review the custodian's drill record.
6. Milestone 2 is planned in the same way before it starts.
7. In parallel, and before any real data: the DPIA and data processing agreement are drafted with specialist advice, for the trustees (§4.7).

## 8. Sources

- Cloudflare Workers limits: <https://developers.cloudflare.com/workers/platform/limits/>
- Cloudflare Workers pricing: <https://developers.cloudflare.com/workers/platform/pricing/>
- Cloudflare D1 pricing: <https://developers.cloudflare.com/d1/platform/pricing/>
- Cloudflare D1 limits: <https://developers.cloudflare.com/d1/platform/limits/>
- Cloudflare D1 data location and jurisdictions: <https://developers.cloudflare.com/d1/configuration/data-location/>
- Cloudflare D1 Time Travel: <https://developers.cloudflare.com/d1/reference/time-travel/>
- Cloudflare D1 import and export: <https://developers.cloudflare.com/d1/best-practices/import-export-data/>
- Cloudflare D1 export API: <https://developers.cloudflare.com/api/resources/d1/subresources/database/methods/export/>
- Cloudflare D1 Worker API (batch transactions): <https://developers.cloudflare.com/d1/worker-api/d1-database/>
- Cloudflare R2 pricing: <https://developers.cloudflare.com/r2/pricing/>
- Cloudflare R2 data location: <https://developers.cloudflare.com/r2/reference/data-location/>
- Cloudflare Regional Services: <https://developers.cloudflare.com/data-localization/regional-services/>
- Cloudflare Zero Trust account limits: <https://developers.cloudflare.com/cloudflare-one/account-limits/>
- ICO, adequacy regulations: <https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/international-transfers/adequacy-regulations/is-the-restricted-transfer-covered-by-adequacy-regulations/>
- Google, OpenID Connect: <https://developers.google.com/identity/openid-connect/openid-connect>
- Google, verifying ID tokens on the server: <https://developers.google.com/identity/gsi/web/guides/verify-google-id-token>
- Cloudflare Workers secrets (to confirm that values can't be read back): <https://developers.cloudflare.com/workers/configuration/secrets/>
