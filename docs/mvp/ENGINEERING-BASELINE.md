# Engineering baseline: multi-tenant charity platform

Part of the MVP specification (`docs/mvp/README.md`). This is the single consolidated engineering baseline. It reviews the proposed stack, records the architecture decisions, and sets the plan for the first implementation PRs. It doesn't change the product strategy (`docs/PRODUCT-STRATEGY.md`) or the MVP scope (`docs/mvp/PRD.md`, `docs/mvp/BACKLOG.md`).

**Status:** proposed for the founder's approval, 3 December 2026. Nothing here is built, provisioned or deployed.

**How to read the labels:**
- **Existing:** in this repository today. Checked in the code on 3 December 2026.
- **Proposed:** recommended here for the platform. Needs approval before it is built.
- **Future:** after the MVP, or when a measured trigger is reached.
- **[verify]:** a fact this review couldn't confirm. It is checked in the PR that depends on it.
- **[dashboard]:** a fact that needs Cloudflare or GitHub dashboard access. This review had none.

Provider facts were read on the providers' own pages on 3 December 2026 (§15). Prices are in US dollars as published. Pound figures use about £0.80 to the dollar, an assumption. **No nonprofit discount is assumed** for any provider.

## Contents

1. Summary and recommendation
2. What exists today
3. Recommended technology stack
4. Architecture decision records
5. Cloudflare inventory
6. Prototype cleanup
7. Target deployment architecture
8. Observability
9. Testing strategy
10. CI/CD
11. Two-person ownership model
12. Costs at 1, 10 and 100 charities
13. Security, privacy and residency
14. Prioritised backlog and the first three PRs
15. Claude for Nonprofits: charities editing their websites with their own seats
16. What to agree before the first implementation PR
17. Sources

## 1. Summary and recommendation

**Recommendation:** adopt the proposed stack, with four adjustments.

1. **Next.js on Workers needs Workers Paid from the first deploy.** The Free plan's 3 MB compressed Worker limit and 10 ms CPU limit are too tight for a server-rendered Next.js app. Workers Paid costs $5 a month (about £48 a year). PR1 measures the real bundle size before anything is paid for. This replaces the Free-plan-first approach for the Worker itself only; every other service stays on its free allowance (ADR-003).
2. **The runtime libraries change.** The agreed decision D5 was "no runtime libraries". Next.js needs `next`, `react`, `react-dom` and the OpenNext adapter `@opennextjs/cloudflare`; Drizzle adds `drizzle-orm`. That is five runtime packages, all needing the founder's approval (ADR-002, ADR-005).
3. **Coverage uses two providers.** V8 coverage works for Node and jsdom tests, but Cloudflare documents that it doesn't work inside the Workers runtime. Unit and component tests use V8 and carry the coverage gate. Workers-runtime integration tests use Istanbul and report coverage without gating on it; they are required for every tenancy scenario whatever the coverage (ADR-011).
4. **Branch protection on a private repository needs a paid GitHub plan.** GitHub documents protected branches for private repositories on Pro, Team and Enterprise only. Either the platform repository is public, or the founder pays for GitHub Team (about $4 per user per month) [verify current price]. Without it, required reviews and `CODEOWNERS` can't be enforced (ADR-013).

**The ownership split works,** with one change: in Milestone 1 most of the work is platform foundations. So Contributor B starts on the back-office UI shell, the design system and the component and journey test harness against agreed contracts, rather than waiting for features that depend on Contributor A's work (§11).

**Claude for Nonprofits can be used for website editing at no extra cost to a charity that already has Claude seats.** It works through a platform connector (a remote MCP server) that a charity's Claude administrator adds. It is **future** work: it depends on website management, which isn't in the MVP (§15).

## 2. What exists today

Checked in this repository on 3 December 2026.

| Area | Existing (this repository: the MWT website prototype) | Proposed (the platform) |
|---|---|---|
| Purpose | MWT's public website, rebuilt in Next.js. Not yet live: mercywelfaretrust.com still serves the WordPress site | Multi-tenant Gift Aid platform; MWT is the first tenant |
| Framework | Next.js 16.4.6, React 19.3.1, TypeScript 5.9.3, **static export** to `out/` | Next.js on Workers through OpenNext, server-rendered |
| Server code | Cloudflare Pages Functions in `functions/` (contact form, Gift Aid form, Decap CMS sign-in) | Route handlers and server actions in the same Worker |
| Data | No database. The Gift Aid form writes to a Google Sheet (`integrations/google-sheet/`) | D1 (`eu`), one tenant-aware database |
| Bindings | No Wrangler configuration and no D1, R2, KV or Queue bindings | D1 first; R2 when files are stored (MVP-18) |
| Hosting | Cloudflare Pages: `mwt-website-preview` (per-PR previews), `mwt-website-test` and `mwt-website` [dashboard] | A separate Cloudflare account for the platform (D2) |
| Tests | Vitest 5.1.2 with React Testing Library and jsdom, `node:test`, Playwright 1.65.1 with axe, Lighthouse CI | As §9 |
| CI | 11 workflows in `.github/workflows/` after T-059 (PR #84) removed two duplicates, including paused AI agent workflows | §10 |
| Repository | Public | New repository (D1 in `docs/mvp/MILESTONE-1.md` §6); visibility to agree (ADR-013) |

**PR #87** (this branch) is documentation only. It adds the MVP specification, the Milestone 1 plan, the observability and testing decisions, the execution plan and the prototype audit. It changes no code, workflow or infrastructure.

## 3. Recommended technology stack

Each row gives suitability, limits and risks, compatibility, operational complexity and cost at 1, 10 and 100 charities. Alternatives appear only where one is compelling.

| Technology | Verdict | Suitability | Limits and risks | Ops complexity | Cost at 1 / 10 / 100 |
|---|---|---|---|---|---|
| **Next.js, React, TypeScript** | **Adopt** | Server components and server actions suit a forms-heavy back office. Reuses the prototype's components and skills. Public charity websites (future) fit naturally | Bundle size against Worker limits. The Next.js `middleware` (renamed `proxy` in 16) must never be the only authorisation check: a 2025 vulnerability (CVE-2025-29927) let requests skip middleware. Some features depend on the adapter (image optimisation, incremental cache) [verify per feature] | Medium: framework upgrades twice a year, adapter lag | £0 (open source) |
| **Cloudflare Workers via OpenNext** (`@opennextjs/cloudflare`) | **Adopt, on Workers Paid** | Officially documented by Cloudflare and OpenNext. Workers Paid includes 10M requests and 30M CPU-ms a month | 3 MB compressed on Free, 10 MB on Paid (one Cloudflare blog says 15 MiB: [verify]). Free CPU is 10 ms per request, too low for server rendering. Adding a Cron handler needs a custom Worker entry around the adapter's [verify in PR1] | Medium: one adapter between Next.js and the runtime | $5/month at all three sizes; usage at 100 charities is expected to stay within the included amounts [estimate] |
| **Cloudflare D1** | **Adopt** (agreed, D3) | SQLite with an `eu` jurisdiction, Time Travel restores and no server to run | 10 GB per database (Paid), 500 MB (Free). One database handles one query at a time, so heavy imports must be batched. No interactive transactions: atomic writes use batches. Per-query limits (bound parameters, statement size, queries per invocation) [verify on the limits page in PR2] | Low | £0: 5 GB included on Paid, then $0.75/GB-month |
| **Drizzle ORM** | **Adopt for queries; SQL migrations applied by Wrangler** | Typed queries, D1 driver (`drizzle-orm/d1`), `db.batch()` since 0.29, no code generation at runtime | One more runtime dependency. Its migration runner and `wrangler d1 migrations apply` keep separate records [verify], so only one may apply migrations: drizzle-kit **generates** SQL; Wrangler **applies** it (ADR-005). A D1 migration bug was listed in a Drizzle beta [verify fixed] | Low | £0 |
| **Cloudflare R2** | **Adopt later** (MVP-18) | S3-compatible, `eu` jurisdiction, no egress fees | Exports and HMRC files are sensitive: private buckets only, signed short-lived access | Low | £0 within 10 GB free storage [verify] |
| **Google OAuth / OIDC** | **Adopt** (agreed, D4) | Free, matches MWT's Workspace, no user database of passwords | Charities on Microsoft 365 can't sign in. **Future:** generic OIDC per tenant (Microsoft Entra ID), behind the same interface. Own implementation, no auth library: state, nonce, PKCE, `hd` check, ID token signature verified with WebCrypto | Low to medium | £0 |
| **GitHub** | **Adopt** | Code, reviews, issues (alerts), Dependabot | Branch protection and `CODEOWNERS` enforcement on a private repository need Pro, Team or Enterprise (ADR-013) | Low | Public: £0. Private with enforcement: about $4 per user per month [verify] |
| **GitHub Actions** | **Adopt** | Path-filtered CI, manual deploys, scheduled health checks | Private repositories on the Free plan get a monthly allowance [verify: about 2,000 Linux minutes]. Environment protection rules on private repositories depend on the plan [verify] | Low | £0 at the planned 1,250 minutes a month (`docs/mvp/TESTING.md` §8) |
| **Vitest** | **Adopt** | One runner for Node, jsdom and Workers-runtime tests (`@cloudflare/vitest-plugin`) | The Cloudflare plugin follows Vitest's major versions with a lag [verify at PR1] | Low | £0 |
| **React Testing Library** | **Adopt** (new for the platform, existing in the prototype) | Accessible, behaviour-focused component tests. Now relevant because the platform uses React | Doesn't cover server components' data fetching: test that in integration tests | Low | £0 |
| **Playwright** | **Adopt** (existing in the prototype) | Journeys E1 to E15 against the built Worker running locally, with a fake Google OIDC server | Flaky if journeys share data: one synthetic tenant per test worker | Medium | £0 (CI minutes above) |
| **V8 coverage** | **Adopt for Node and jsdom tests only** | Fast, no instrumentation | Not supported inside the Workers runtime; Istanbul there (ADR-011) | Low | £0 |
| **axe-core** | **Adopt** (existing in the prototype) | WCAG 2.2 AA checks in Playwright and in component tests | Finds about a third to a half of issues [estimate]; manual checks remain | Low | £0 |
| **Cloudflare observability and OpenTelemetry** | **Adopt Cloudflare-native now; OpenTelemetry export later** (agreed, D9) | Workers Logs and Traces, Analytics Engine, records in D1 (`docs/mvp/OBSERVABILITY.md`) | Logs are stored globally unless a metadata boundary is set (not on Free or Paid [verify]), so telemetry carries no personal data. Export to another tool adds a sub-processor | Low | £0: Paid includes 50 GB of log ingestion a month |
| **Provider-independent AI gateway with charity-owned credentials** | **Adopt the design; build later** | A platform module with one adapter per provider; keys owned by each charity, encrypted in D1; budgets and metering per charity | Prompt injection, cost overruns, personal data reaching a provider. Cloudflare AI Gateway's key storage uses Secrets Store, limited to 100 secrets per account, so it can't hold one key per charity at 100 charities | Medium | £0 to the platform: the charity pays its provider |

**Alternative considered and kept in reserve:** React Router in framework mode (formerly Remix) on Workers. It produces smaller bundles and is Cloudflare-first. It is only worth switching to if PR1 shows Next.js can't fit the 10 MB Paid limit or its CPU use per request is too high. It keeps React, RTL and Playwright, so little else would change.

## 4. Architecture decision records

Format: context, decision, consequences. "Accepted" means already approved in principle by the founder; "Proposed" needs approval. Earlier decisions are in `docs/mvp/MILESTONE-1.md` §6 (D1 to D9) and `docs/mvp/ARCHITECTURE.md` §9.

| ADR | Decision | Status | Context and consequences |
|---|---|---|---|
| ADR-001 | **Modular monolith**: one Next.js application, one Worker, one D1 database. Modules in folders with public entry points. No microservices | Proposed | Two people can't run many services. Boundaries are enforced by lint rules (§7.2), so a module could be split out later if a measured need arises |
| ADR-002 | **Next.js with React and TypeScript (strict)** for the back office and, later, charity websites. **Supersedes D5** ("no runtime libraries") | Proposed | Reuses the prototype's skills and components. Adds runtime dependencies that need security updates. Pages render on the server; client components only where interaction needs them |
| ADR-003 | **Workers via OpenNext on Workers Paid**, from the first staging deploy. **Amends D7**: Paid is justified by the bundle and CPU limits rather than by triggers T1 to T6. Every other service stays on its free allowance; nothing else is added without approval | Proposed | $5 a month. PR1 records the measured compressed size and CPU time as the evidence. If the bundle fits Free and CPU stays under 10 ms, staging stays on Free |
| ADR-004 | **One tenant-aware D1 database** in the `eu` jurisdiction; `charity_id NOT NULL` on every tenant-owned table; composite foreign keys; isolation tests (`docs/mvp/MILESTONE-1.md` §1.8) | Accepted | Split by charity only on the signals in §1.8 (size near 10 GB, contention, a charity's contract) |
| ADR-005 | **Drizzle ORM for queries; SQL migrations generated by drizzle-kit and applied only by `wrangler d1 migrations apply`** | Proposed | One migration record. Migrations are reviewed as SQL, numbered by time, never edited after merging, and backward compatible (expand, then contract) |
| ADR-006 | **Tenant context from the session only** (back office) or **from the hostname** (public websites, future). Every repository function takes a `TenantContext`; no query runs without it. Another tenant's record returns 404 | Accepted (session); Proposed (hostname) | Authorisation sits in the data layer and in each server action, never only in middleware or the proxy (CVE-2025-29927) |
| ADR-007 | **Own OIDC sign-in** with Google now and generic OIDC per tenant later; `__Host-session` cookie, SameSite=Lax, CSRF token plus Origin check; operator access separate from charity roles | Accepted (Google); Future (other providers) | No auth library. The fake OIDC server in tests also stands in for other providers later |
| ADR-008 | **Field encryption** with AES-GCM and blind indexes; keys `DATA_KEY_v1`, `INDEX_KEY_v1`, `AUDIT_KEY`; custody and recovery as `docs/mvp/MILESTONE-1.md` §4.3a | Accepted | Unchanged by the stack |
| ADR-009 | **Charity AI credentials**: envelope encryption. Each credential is encrypted with its own data key; data keys are wrapped by a key-encryption key held as a Worker secret (`AI_CRED_KEK_v1`). Stored in D1 with `charity_id`; decrypted only inside the AI gateway module, never logged, never returned to the browser | Proposed (design); Future (build) | Scales past Secrets Store's 100-secret limit. Rotation re-wraps data keys without the charity re-entering keys. Charities can revoke at any time |
| ADR-010 | **Background jobs**: a daily Cron Trigger plus a `job` table in D1 (idempotent, leased, retried with back-off, recorded in `job_run`). Queues when volume needs it; Workflows for multi-step processes such as HMRC submission (future, C9) | Proposed | No new service in the MVP. Gift Aid schedule preparation runs in batches that fit the CPU limit and resume where they stopped |
| ADR-011 | **Testing**: Vitest (Node, jsdom, Workers runtime), RTL, Playwright and axe. **V8 coverage** gates unit and component tests; **Istanbul** reports Workers-runtime integration coverage without gating. **Amends** `docs/mvp/TESTING.md` §1 (Istanbul only, no RTL) | Proposed | Keeps the 80%/70% overall and 95%/90% critical thresholds on the V8 run, where the domain logic sits |
| ADR-012 | **Observability**: Cloudflare-native, three layers, no personal data (`docs/mvp/OBSERVABILITY.md`) | Accepted | OpenTelemetry export only on a measured need |
| ADR-013 | **Repository and GitHub plan**: a private repository with GitHub Team (or Pro) so branch protection and `CODEOWNERS` are enforced; or a public repository on the Free plan | Proposed: founder to choose | Public is free and enforces protection, but publishes the code before the IP decision (`docs/PRODUCT-STRATEGY.md` §6b). Private without a paid plan leaves reviews unenforced, which this baseline doesn't accept |
| ADR-014 | **Custom domains per charity** through Cloudflare for SaaS (100 hostnames included, then $0.10 each) | Future | Only when charity websites move onto the platform |
| ADR-015 | **Vendor lock-in is accepted where it saves operations, and contained behind interfaces**: `platform/storage`, `platform/jobs`, `platform/db` | Proposed | Exit route in §13.6 |
| ADR-016 | **No real donor data before gate G5** (trustees approve the DPIA, data processing agreement, residency and safeguards) | Accepted | Unchanged |

## 5. Cloudflare inventory

This review had **no access to the Cloudflare or GitHub dashboards**. The inventory is taken from the repository's workflows and scripts, and from the read-only audit in `docs/mvp/PROTOTYPE-AUDIT.md` §1. Nothing was listed, changed or deleted in Cloudflare.

| Resource | Evidence in the repository | State |
|---|---|---|
| Pages project `mwt-website-preview` | `.github/workflows/build-on-pass.yml`, `.github/workflows/cleanup-cloudflare-preview.yml` | In use for per-PR previews |
| Pages project `mwt-website-test` | `.github/workflows/deploy-test.yml` | Referenced; no deploy has succeeded (audit finding F1) [dashboard] |
| Pages project `mwt-website` | `.github/workflows/deploy-production.yml` | Production deploy switched off [dashboard] |
| Pages Functions | `functions/` | Deployed with the previews |
| Workers, D1, R2, KV, Queues | None in the repository | None expected [dashboard to confirm] |
| DNS for mercywelfaretrust.com | Not in the repository | IONOS and WordPress; out of scope (`AGENTS.md` §7) |
| Platform account | Not created | Proposed (D2, M1-0) |

## 6. Prototype cleanup

The cleanup backlog is `docs/mvp/PROTOTYPE-AUDIT.md` §6 (C1 to C7) and the proposed small PR is §8 there. It is **not opened**; it waits for the founder's go-ahead. In short:
- Fix the test-site banner test so the trial deploy can pass (C2).
- Tidy the package scripts (C4).

T-059 (PR #84) already skips previews and Lighthouse on docs-only PRs (C1) and removes the duplicate workflows (C3).

The prototype is transitional: no new features go into it. It is retired once MWT runs on the platform (`docs/mvp/PROTOTYPE-AUDIT.md` §7). Its components, design tokens and tests are the starting point for the platform's UI shell (PR3).

## 7. Target deployment architecture

All proposed.

### 7.1 Shape

- **One Worker** serving the Next.js application, built by OpenNext. It has a custom entry that adds a `scheduled` handler for Cron [verify in PR1].
- **Bindings:** D1 `DB` (`eu`). R2 later. Secrets: OIDC client secret, `DATA_KEY_v1`, `INDEX_KEY_v1`, `AUDIT_KEY`, `SESSION_KEY`; later `AI_CRED_KEK_v1`.
- **Environments:** local (Wrangler with local D1), staging (`workers.dev`, synthetic data only) and production (after G5).
- **Rendering:** back-office pages are dynamic; no incremental cache, so no extra binding. Public charity websites (future) can use static generation with OpenNext's R2 cache.
- **Tenant resolution:** from the session in the back office; from the hostname on public websites (future, ADR-014).

### 7.2 Code layout (planned, in the platform repository)

| Folder | Owner | Contents |
|---|---|---|
| `src/app/` | Shared, thin | Next.js routes, layouts, server actions: parse input, call one module, render |
| `src/platform/` | A | `tenancy`, `db` (Drizzle schema, repositories), `auth`, `authz`, `audit`, `crypto`, `telemetry`, `jobs`, `storage`, `ai-gateway` |
| `src/modules/` | B | `onboarding`, `dashboard`, `giftaid` (rules library, schedules), `donations`, `donors`, `website` (future), `ai-features` (future) |
| `src/ui/` | B | Design tokens, components, layouts |
| `migrations/` | A (B proposes) | SQL generated by drizzle-kit |

**Boundary rules, enforced by ESLint `no-restricted-imports`:**
- `src/modules/*` import platform code only through each platform module's `index.ts`.
- Only `src/platform/db` imports `drizzle-orm` or touches the D1 binding.
- Modules don't import each other's internals.
- `src/app/` holds no business logic.

### 7.3 Data flow for a request

1. The Worker receives the request and assigns a `request_id`.
2. The route reads the session and builds a `TenantContext` (charity, user, role).
3. The server action or page calls a module function with that context.
4. The module checks the permission (`platform/authz`) and calls repository functions, which always filter by `charity_id`.
5. Writes that matter are audited in the same D1 batch.
6. The telemetry envelope is logged with no personal data.

### 7.4 Background jobs and scheduled Gift Aid processing

- A daily Cron Trigger claims due jobs from the `job` table using a lease, so two runs can't take the same job.
- Each job works in batches small enough for the CPU limit (Paid: 30 s by default [verify]) and records its progress, so the next run resumes.
- Jobs are idempotent: keyed by charity, type and period.
- Gift Aid jobs prepare schedules and checks only. **Submission to HMRC stays manual** in the MVP (`docs/mvp/PRD.md`). Automated submission is future (C9), probably on Workflows.
- Failures create a `job_run` record, an in-app banner and a GitHub issue for the operator (`docs/mvp/OBSERVABILITY.md`).

### 7.5 D1 limits and migrations

- **Size:** alert at 60% of 10 GB; the §1.8 options apply at 80%.
- **Throughput:** imports and schedule generation run in batches, off the request path.
- **Atomicity:** `db.batch()` for multi-statement writes; no interactive transactions.
- **Migrations:**
  - They run in the deploy workflow before the new code.
  - A Time Travel bookmark is recorded first.
  - They must work with both the old and the new code.
  - A failed migration stops the deploy.
- **Restores:** Time Travel (30 days on Paid [verify]) plus an encrypted monthly export (`docs/mvp/MILESTONE-1.md` §1.4).

## 8. Observability

Accepted as decision 6. The full record is `docs/mvp/OBSERVABILITY.md`. What changes with Next.js:
- The telemetry module wraps route handlers and server actions, so every log line keeps the envelope (`env`, `service`, `release`, `request_id`, `tenant`).
- React error boundaries report a code and the `request_id`, never form contents.
- OpenNext's own logs go through the same allow-list filter [verify the adapter's logging hooks in PR1].

**Phases:**
- **Milestone 1:** the envelope, Workers Logs and Traces on staging, and `job_run` with alerts.
- **Milestone 2:** Analytics Engine metrics per charity and Gift Aid job dashboards.
- **Future:** OpenTelemetry export, if a measured need appears.

## 9. Testing strategy

Decision 7 (`docs/mvp/TESTING.md`), amended by ADR-011 for React:

| Layer | Tool | Runs in | Coverage | Owner |
|---|---|---|---|---|
| Unit: rules, validation, crypto, pure module logic | Vitest | Node | V8, gated: 80% lines and 70% branches overall; 95% and 90% for `platform/tenancy`, `platform/authz`, `platform/crypto`, `platform/audit`, `modules/giftaid` | The author |
| Component | Vitest with RTL, jsdom and axe | jsdom | V8, gated with the unit run | B for `src/ui/` and product screens |
| Integration: repositories, migrations, tenancy, audit, jobs | Vitest with `@cloudflare/vitest-plugin` and local D1 | Workers runtime | Istanbul, reported only | A for platform; B for product repositories |
| Tenant isolation S1 to S13 | Integration suite | Workers runtime | Every scenario must pass; not measured by coverage | A owns the suite; every new table adds its case |
| End-to-end E1 to E15 | Playwright with axe and the fake OIDC server | Built Worker running locally | Not measured | The contributor who didn't build the feature |
| Security | Header checks, CSRF, session fixation, privacy scan, dependency review | CI | Not measured | A |

Tests carry requirement IDs. A test must fail if its change is reverted.

## 10. CI/CD

Proposed, in the platform repository.

**Workflows (planned):**
- **`ci.yml`** runs on every PR with path filters. Jobs:
  - `check`: lint, type check, unit and component tests with the V8 gate
  - `integration`: Workers runtime, Istanbul report
  - `build`: OpenNext build and a size check that fails above 90% of the plan's limit
  - `privacy`: the privacy scan
  - `e2e-smoke`: three journeys
  - `gate`: a single required check
- **`nightly.yml`:** the full journey suite and a dependency audit.
- **`deploy-staging.yml`:** manual at first; automatic on merge to `main` once PR3 is stable. Applies migrations, deploys, runs the smoke checks.
- **`deploy-production.yml`:** manual, `production` environment, only after G5.

**Rules:**
- Actions pinned by SHA and dependencies pinned to exact versions.
- CI has no secrets. Deploy jobs use a token scoped to one account and one environment.
- Nobody deploys from a laptop.

**Rollback:**
- Code: `wrangler rollback` to the previous Worker version.
- Data: Time Travel restore to the bookmark taken before the migration.
- The runbook lives in the platform repository.

## 11. Two-person ownership model

The proposed split is adopted, with the adjustments below.

| | Contributor A: platform | Contributor B: product |
|---|---|---|
| Owns | Multi-tenancy, database and data access, auth and permissions, security and audit, shared APIs and infrastructure, CI/CD, observability foundations | Onboarding, dashboard, Gift Aid workflows, donation and donor management, website management (future), AI features (future) |
| Code | `src/platform/`, migrations, `.github/`, Wrangler configuration | `src/modules/`, `src/ui/`, product routes in `src/app/` |
| Milestone 1 start | PR1 skeleton, then PR2 tenancy and D1 | PR3 UI shell, design system and component harness; screen flows for onboarding and the dashboard against stub contracts |
| Access | GitHub admin; Cloudflare and Google Cloud admin | GitHub write; staging only through the workflow |
| Data | Synthetic only | Synthetic only |

**Adjustments to the proposal:**
1. **B isn't blocked in Milestone 1.** B builds against interfaces A publishes on day 2: `TenantContext`, `Session`, `can(role, action)`, repository function signatures and audit events. A provides in-memory fakes of each.
2. **The Gift Aid rules library** (MVP-06) is pure TypeScript with no infrastructure, so B can start it as soon as the Treasurer confirms the rules (`docs/mvp/README.md`).
3. **Security-critical review goes both ways.** A reviews any B change touching authorisation, data access or audit; B reviews every A PR. That keeps two people able to work on every part, so the platform doesn't depend on one person.

**Boundaries and contracts:**
- **API contracts:** TypeScript interfaces in each platform module's `index.ts`, with a short design note in the PR that introduces them. A change to a published interface needs the other contributor's approval.
- **Schema ownership:** A owns `src/platform/db/schema/` and `migrations/`. B may write schema files for product tables; A is the required reviewer. One migration per PR, numbered by time.
- **Shared components:** `src/ui/` belongs to B; A uses it for platform screens (operator, sign-in).

**Branching and PRs:**
- Trunk-based: short-lived branches named `a/P-n-slug` or `b/P-n-slug`, squash-merged into `main`.
- PR titles `P-n short description`, linked to the backlog item. Aim for 400 changed lines or fewer.
- `CODEOWNERS` makes the owning contributor a required reviewer (needs ADR-013). Reviews within one working day.

**Parallel work and integration checkpoints:**
- **Day 2:** interfaces published with fakes.
- **Day 5:** PR2 merged; B swaps fakes for real repositories behind a flag.
- **Day 8:** sign-in and audit merged; first end-to-end journey across both lanes.
- **Weekly:** a demo on staging.
- **End of milestone:** the Treasurer's demonstration.

**Testing responsibilities:**
- The author writes unit, component and integration tests in the same PR.
- The other contributor writes the end-to-end journey.
- A owns the isolation suite; B adds a case for every product table.

The execution plan is updated to match (`docs/mvp/EXECUTION-PLAN.md`).

## 12. Costs at 1, 10 and 100 charities

Yearly, in pounds. No nonprofit discounts assumed. Usage figures are estimates; prices are from §17.

| Category | 1 charity (MWT) | 10 charities | 100 charities | Notes |
|---|---|---|---|---|
| **Shared infrastructure** (Workers Paid, requests, CPU, custom hostnames) | £48 | £48 | £48 to £100 | $5/month includes 10M requests and 30M CPU-ms. 100 custom hostnames included, then $0.10 each (future) |
| **Observability** | £0 | £0 | £0 (optional error tool about £250) | Paid includes 50 GB of logs a month; Analytics Engine not billed today (`docs/mvp/OBSERVABILITY.md` §9) |
| **Database and storage** (D1, R2) | £0 | £0 | £0 to £30 | D1: 5 GB included, then $0.75/GB-month. R2: free tier [verify] |
| **CI/CD** (GitHub, Actions) | £0 public; about £77 private with Team for two people | Same | Same, plus minutes if over the allowance [verify] | ADR-013 |
| **Shared operational services** (platform domain, Google OIDC, email) | About £15 domain [estimate] | Same | Same, plus transactional email if added [future] | Google OIDC is free |
| **Charity AI inference** | £0 to the platform | £0 | £0 | Each charity pays its own provider or uses its own Claude seats (§15) |
| **Support and maintenance** (founder time, not cash) | About 2 hours a month | About 8 hours a month | About 40 hours a month | Estimates; dependency updates, drills, support |
| **Total cash** | **About £63 public, £140 private** | **Same** | **About £63 to £400** | |

The previous plan was £0 in Milestone 1 (`docs/mvp/MILESTONE-1.md` §1.7). The difference is Workers Paid (ADR-003), and GitHub Team if the repository stays private (ADR-013).

## 13. Security, privacy and residency

### 13.1 Authentication, authorisation and tenant isolation
- As agreed: `docs/mvp/MILESTONE-1.md` §4.1 and §4.2, ADR-006 and ADR-007.
- Authorisation is checked in each server action and in the repository layer, never only in the Next.js proxy.
- Server actions also check the Origin header and the CSRF token.

### 13.2 UK residency and GDPR
- D1 and R2 use the `eu` jurisdiction; there is no UK option.
- The UK recognises the EEA as adequate for transfers, but the DPIA must record this and Cloudflare's processing terms (D3, specialist advice).
- Requests are processed at Cloudflare's nearest location, which may be outside the EU, and logs are stored globally. That is acceptable only because telemetry holds no personal data.

### 13.3 Secure storage of charity API credentials
- ADR-009: envelope encryption in D1.
- The key-encryption key is a Worker secret, held by two custodians like the other keys.
- Credentials are write-only in the UI: the last four characters are shown, never the whole key.
- Every use is metered per charity, with budget limits.

### 13.4 Backups and disaster recovery
- Time Travel for 30 days [verify], plus monthly encrypted exports to the custodians' offline copies.
- Independent recovery drills every 6 months (`docs/mvp/MILESTONE-1.md` §4.3a, §4.5).
- Target: restore within 1 working day and lose at most 24 hours of data [proposed].

### 13.5 Supply chain
- Exact pins, Dependabot and SHA-pinned actions.
- Five new runtime packages (ADR-002, ADR-005) are reviewed at every update. Next.js security releases are applied within 7 days [proposed].

### 13.6 Vendor lock-in and exit route
- Portable: Next.js, React, TypeScript, Drizzle queries, OIDC, the R2 S3 API, and SQLite files from `wrangler d1 export`.
- Cloudflare-specific: bindings, Cron, Queues and the adapter, each behind a platform interface.
- **Exit:** run the same app on Node with SQLite or libSQL, or move to Postgres by rewriting the Drizzle schema. Estimated 2 to 4 weeks for two people [estimate].

## 14. Prioritised backlog and the first three PRs

### 14.1 Backlog

| Priority | Item | Owner | Status |
|---|---|---|---|
| P0 | Agreements in §16 | Founder | Proposed |
| P0 | M1-0: accounts, D1 `eu`, OAuth client (`docs/mvp/MILESTONE-1.md` §3) | Founder and MWT | Proposed |
| P1 | PR1 skeleton (replaces M1-1) | A | Proposed |
| P1 | PR2 tenancy and D1 (replaces M1-3) | A | Proposed |
| P1 | PR3 UI shell and component harness | B | Proposed |
| P1 | M1-2 staging deploy, M1-4 audit and jobs, M1-5 sign-in, M1-6 roles and CSRF, M1-7 encryption, M1-8 key recovery | A (M1-2, M1-4, M1-5, M1-7, M1-8); B with A reviewing (M1-6 screens) | Proposed |
| P2 | Onboarding and dashboard screens on real data | B | Proposed |
| P2 | Gift Aid rules library (MVP-06), after the Treasurer confirms the rules | B | Proposed |
| P3 | Prototype cleanup PR (C2 and C4; C1 and C3 done in T-059) | Either | Waiting for go-ahead |
| Future | AI gateway module, charity credentials (ADR-009) | A | Future |
| Future | Website management and the Claude connector (§15) | B, with A on OAuth | Future |
| Future | Generic OIDC (Microsoft), custom domains, Queues, Workflows | A | Future |

Milestone 1 effort rises from about 20 to about **22 person-days** [estimate]: the OpenNext and Drizzle set-up add about 1 day, and the UI shell and component harness add about 1. It remains an indicative estimate, not a delivery commitment.

### 14.2 PR1: application skeleton on Workers (Contributor A)

| | |
|---|---|
| Scope | Next.js app built with OpenNext; health page; security headers; telemetry module; module folders with the import lint rules; Vitest projects (Node, jsdom, Workers runtime); Playwright smoke test against the built Worker; `ci.yml` with the size check. No database, no deploy |
| Dependencies | ADR-001 to ADR-003, ADR-011 and ADR-013 approved; repository created (M1-0) |
| Acceptance criteria | `npm run check` passes locally and in CI in under 5 minutes. The compressed Worker size and the health page's CPU time are recorded in the PR (the ADR-003 evidence). Every response has the headers in `docs/mvp/MILESTONE-1.md` M1-1. Unknown routes return 404. Importing platform internals from a module fails lint. A Cron handler runs in local tests through the custom entry |
| Tests | Headers on every route; 404; telemetry envelope and allow-list; sentinel values never logged; boundary lint fixture; exact pins and SHA-pinned actions |
| Security | CI has read-only permissions and no secrets. No client component reads environment variables. CSP set for Next.js output [verify nonce support with the adapter] |
| Cost | £0 (no deploy). CI about 3 minutes per push |

### 14.3 PR2: D1, Drizzle and tenant isolation (Contributor A)

| | |
|---|---|
| Scope | D1 binding (local and staging), Drizzle schema for `charity`, `user`, `membership`, `audit_event` (table only) and `job`; first migrations; `TenantContext`; repository pattern; factories for two synthetic tenants; isolation scenarios S1 to S4 |
| Dependencies | PR1; ADR-004 to ADR-006; M1-0 staging D1 created in `eu` |
| Acceptance criteria | `wrangler d1 migrations apply` builds the schema from empty locally. Every tenant-owned table has `charity_id NOT NULL` and composite foreign keys. No repository function accepts a query without a `TenantContext`. Reading another tenant's record returns not-found. A Drizzle import outside `src/platform/db` fails lint |
| Tests | Workers-runtime integration with local D1; S1 to S4; migration from empty; a test that every table either has `charity_id` or is on the global allow-list |
| Security | No personal data in seeds; IDs are random; the deploy token can't run `d1 execute` |
| Cost | £0; staging D1 well within free storage |

### 14.4 PR3: back-office UI shell and component harness (Contributor B)

| | |
|---|---|
| Scope | Layout, navigation, design tokens and accessible components (button, form field, table, alert, banner) adapted from the prototype's `components/` and `specs/07-design-system.md`; signed-out and signed-in shells using the fake `Session` from PR1's interfaces; RTL and axe component tests; first Playwright journey shell |
| Dependencies | PR1 merged; A's day-2 interfaces |
| Acceptance criteria | Every component has an RTL test with an axe check and no violations. Keyboard navigation and visible focus work. No hard-coded colours (tokens only). Pages are server components unless they need interaction. No personal data in fixtures |
| Tests | Component tests (V8, gated); Playwright layout journey with axe at mobile and desktop widths |
| Security | No client-side secrets; forms post to server actions only; no third-party scripts or fonts from external hosts without approval |
| Cost | £0 |

## 15. Claude for Nonprofits: charities editing their websites with their own seats

**Status: future.** It needs website management on the platform, which is outside the MVP. Recorded here so the design leaves room for it.

### 15.1 What a charity needs
- Claude seats it already pays for, possibly at the nonprofit price. Anthropic offers up to 75% off Team and Enterprise for eligible nonprofits, verified through Goodstack, and about 90% in low- and middle-income countries. **Eligibility and price for UK charities are unverified**, and published prices differ between sources.
- Custom connectors (remote MCP servers):
  - **Team and Enterprise:** an Owner adds the connector under Organization settings > Connectors; each user then connects to it.
  - **Pro and Max:** users add it themselves.

### 15.2 How it would work
- The platform exposes a **remote MCP server** at a route in the same Worker. It is a module (`src/modules/website/mcp`, planned), not a new service.
- A charity's Claude administrator adds it. Each staff member connects with OAuth through the platform's own sign-in, so Claude acts as that person, within their charity and role.
- **Tools offered (planned):**
  - list pages
  - read a page
  - propose an edit as a draft
  - list drafts
  - request review

  There is **no publish tool**. A person approves and publishes in the platform, as the website workflow requires.
- **Content only:** the tools see public website content. No donor, donation or Gift Aid data is reachable through the connector.
- **Audit:** every draft is recorded with actor `ai` and the person's user ID.

### 15.3 Cost
- **Charity:** nothing extra beyond its existing seats; usage counts against the seat's own limits.
- **Platform:** no AI inference cost. The connector's requests are ordinary Worker requests, within the included amount.
- **Charities without seats:** they get the same draft-and-approve workflow by pasting text, or through the AI gateway with their own key (ADR-009).

### 15.4 Risks and open points
- **Prompt injection:** page content and tool results are untrusted. Drafts never publish themselves, so the impact is limited to a bad draft.
- **OAuth server:** the platform must act as an OAuth authorisation server for Claude: registration, consent, scopes and token revocation. That is security-critical work for A, about 4 to 6 days [estimate]. It may need a library such as Cloudflare's Workers OAuth provider (a new dependency needing approval).
- **Data processing:** the charity sends its own page content to Anthropic under its own agreement with Anthropic. The platform's DPIA records that the connector exposes no personal data.
- **Product strategy:** this is consistent with the charity-paid AI model already agreed (`docs/PRODUCT-STRATEGY.md`). It doesn't change the business model.

## 16. What to agree before the first implementation PR

The founder decides items 1 to 7. Items 8 and 9 need MWT.

1. **ADR-002 and ADR-005:** Next.js, React, the OpenNext adapter and Drizzle as runtime dependencies (supersedes D5).
2. **ADR-003:** Workers Paid from the first staging deploy, about £48 a year, confirmed by PR1's measurements (amends D7).
3. **ADR-013:** repository visibility and GitHub plan: public on Free, or private with Team so reviews are enforced.
4. **The A/B split (§11):** who is Contributor B (named privately), the `CODEOWNERS` rules, and the day-2 interface checkpoint.
5. **ADR-011:** the coverage policy: V8 gated on unit and component tests; Istanbul reported for Workers-runtime tests; isolation scenarios always required.
6. **ADR-001 and the boundary rules** in §7.2, enforced by lint from PR1.
7. **Scope confirmation:** website management, the AI gateway and the Claude connector stay future; the MVP stays the Gift Aid scope in `docs/mvp/BACKLOG.md`.
8. **M1-0 with MWT:** the platform Cloudflare account (D2), staging D1 in `eu` (D3, synthetic data only), and the Google OAuth client allowed by MWT's Workspace administrator (D4).
9. **Restated, not reopened:** no real donor data before gate G5 (ADR-016), and key custodians appointed before M1-8 (D6).

Once 1 to 7 are recorded in `docs/mvp/MILESTONE-1.md` §6, PR1 can start. Items 8 and 9 are needed before PR2 reaches staging and before M1-8.

## 17. Sources

Read on 3 December 2026.

**Cloudflare**
- Workers limits: <https://developers.cloudflare.com/workers/platform/limits/>
- Workers pricing: <https://developers.cloudflare.com/workers/platform/pricing/>
- Deploying Next.js with the OpenNext adapter (blog): <https://blog.cloudflare.com/deploying-nextjs-apps-to-cloudflare-workers-with-the-opennext-adapter/>
- D1 pricing: <https://developers.cloudflare.com/d1/platform/pricing/>
- D1 limits: <https://developers.cloudflare.com/d1/platform/limits/>
- Queues on the Free plan: <https://developers.cloudflare.com/changelog/post/2026-02-04-queues-free-plan/>
- Queues limits: <https://developers.cloudflare.com/queues/platform/limits/>
- Workflows changelog: <https://developers.cloudflare.com/changelog/product/workflows/>
- Cloudflare for SaaS plans: <https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/>
- Observability pricing: <https://developers.cloudflare.com/observability/pricing/>
- Secrets Store limits (changelog): <https://developers.cloudflare.com/changelog/post/2025-05-19-paygo-updates/>
- AI Gateway BYOK: <https://developers.cloudflare.com/ai-gateway/configuration/bring-your-own-keys/>
- AI Gateway pricing: <https://developers.cloudflare.com/ai-gateway/reference/pricing/>
- AI Gateway spend limits: <https://developers.cloudflare.com/ai-gateway/features/spend-limits/>

**OpenNext and Drizzle**
- OpenNext for Cloudflare: <https://opennext.js.org/cloudflare>
- Drizzle with D1: <https://orm.drizzle.team/docs/sqlite/connect-cloudflare-d1>
- Drizzle D1 getting started: <https://orm.drizzle.team/docs/get-started/d1-new>
- Drizzle 0.29 release (D1 batch): <https://orm.drizzle.team/docs/latest-releases/drizzle-orm-v0290>

**Anthropic**
- Claude for Nonprofits: <https://claude.com/nonprofits>
- Announcement: <https://www.anthropic.com/news/claude-for-nonprofits>
- Expanding Claude for Nonprofits: <https://claude.com/blog/expanding-claude-for-nonprofits>
- Getting started (support): <https://support.claude.com/en/articles/12893767-getting-started-with-claude-for-nonprofits>
- Custom connectors using remote MCP: <https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp>

**Testing, GitHub and security** (earlier reads are listed in `docs/mvp/TESTING.md` §11 and `docs/mvp/OBSERVABILITY.md` §12)
- GitHub protected branches (plan availability): <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches>
- GitHub Actions billing: <https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions>
- Next.js middleware advisory (CVE-2025-29927): <https://github.com/vercel/next.js/security/advisories/GHSA-f82v-jwr5-mffw>
