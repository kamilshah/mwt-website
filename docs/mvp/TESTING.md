# Technology decision: automated testing and quality engineering

Part of the MVP specification (`docs/mvp/README.md`). This is decision 7 in the technology decision record (`docs/mvp/ARCHITECTURE.md` §9). How two contributors share the work is in `docs/mvp/EXECUTION-PLAN.md`.

**Status:** proposed for the owner's approval, 3 December 2026. Nothing is built yet. Everything here applies to the **new platform repository**. The MWT prototype keeps its own tests (Vitest, React Testing Library, Playwright, axe) until it is retired. Tool facts were read on the providers' pages on 3 December 2026 (§11).

## 1. Decision

| Tool | Decision | Why |
|---|---|---|
| **Vitest** | **Adopt.** Use two test projects: `unit` (Node) and `integration` (Cloudflare's Workers runtime) | One runner for all non-browser tests, with watch mode for local work |
| **Cloudflare's Vitest integration** (`@cloudflare/vitest-plugin`, formerly `@cloudflare/vitest-pool-workers`) | **Adopt** for integration tests | Tests run inside the real Workers runtime with a local D1. Migrations are applied with `applyD1Migrations()`. This replaces the planned `node:sqlite` stand-in and removes the risk that SQLite in Node behaves differently from D1 |
| **Coverage** | **Istanbul (`@vitest/coverage-istanbul`), not V8** | Cloudflare documents that V8 coverage isn't supported inside the Workers runtime; instrumented Istanbul coverage is. One provider for both projects keeps one consistent report |
| **React Testing Library** | **Not adopted** for the platform (proposed to change: ADR-011 in `docs/mvp/ENGINEERING-BASELINE.md` adopts RTL, and V8 coverage for Node and jsdom tests, if Next.js is approved) | The platform renders HTML on the server with no React (decision D5: no runtime libraries). HTML output is checked in integration tests, and behaviour in Playwright. Revisit only if a front-end framework is approved |
| **Playwright** | **Adopt** for end-to-end tests, Chromium only | Runs against `wrangler dev` with a local D1 and a fake Google sign-in. No deployment and no real Google, HMRC, payment or email call is needed. A mobile viewport is used only for the journeys volunteers do on phones |
| **axe-core** (`@axe-core/playwright`) | **Adopt.** Every page an end-to-end test visits is scanned | WCAG 2.2 AA (PRD N6). Serious and critical violations fail the test |
| **GitHub Actions** | **Adopt**, cost-conscious design in §7 | The platform repository is private, so minutes count against the plan's allowance |
| **Mutation testing** (for example Stryker) | **Deferred.** It is a new dependency; consider it for the rules library once it exists, run weekly, with approval | Tests whether tests catch real defects, rather than just reading the code |

**This replaces two Milestone 1 positions:** "no test framework" and "don't copy Playwright" (`docs/mvp/MILESTONE-1.md` §1.5). The revised development dependency list (decision D5) is:
- `typescript`, `wrangler` and `@cloudflare/workers-types`
- `vitest`, `@cloudflare/vitest-plugin` and `@vitest/coverage-istanbul`
- `@playwright/test` and `@axe-core/playwright`

All are pinned exactly, with no runtime dependencies. Adding dependencies needs the founder's approval (`AGENTS.md` §7).

## 2. Testing architecture

```
                         ┌───────────────────────────────┐
  Playwright + axe ────► │ wrangler dev (local Worker)   │──► local D1 (seeded: tenants A and B)
  (e2e, Chromium)        │  + fake Google OIDC server    │──► fake HMRC / payment / email adapters
                         └───────────────────────────────┘     (record calls, never send)

  Vitest "integration" ─► Workers runtime (Cloudflare plugin) ─► local D1, fresh per test file
  (routes, DB, auth, jobs)                                       fetch blocked except fakes

  Vitest "unit" ────────► Node: pure modules only (rules, permissions, money, metering)
```

**Rules for the architecture:**
- **Pure logic has no input or output,** so it can be unit tested exhaustively. That covers the Gift Aid rules, permissions, money in pence, AI metering and the telemetry allow-list (`docs/mvp/ARCHITECTURE.md` principle 3).
- **Integration tests use a real local D1, never a mock database.** Migrations run from the same `migrations/` folder as production.
- **No outbound network in tests.** An outbound guard in the test environment throws on any host that isn't a declared fake, so a misconfigured test can never reach HMRC, PayPal, an email provider, Google or an AI provider.
- **Separate adapters for external services:** HMRC, payments, email, AI and storage. Each has a fake that records calls and can be told to fail, time out or return a bad response.

## 3. Test pyramid and coverage targets

| Layer | Share of tests | Runs | Typical time |
|---|---|---|---|
| Unit (Node) | About 70% | Every push, locally in watch mode | Under 20 seconds |
| Integration (Workers runtime, local D1) | About 25% | Every PR | 1 to 2 minutes |
| End-to-end (Playwright + axe) | About 5%: one test per critical journey plus its key negative cases | Smoke set on PRs that change code; full set nightly and before each staging deploy | Smoke about 3 minutes; full about 10 minutes at the pilot |

**Coverage targets** (Istanbul, lines and branches, measured in CI):

| Scope | Lines | Branches | Enforced |
|---|---|---|---|
| Overall (`src/`) | 80% | 70% | CI fails below |
| Critical logic: `src/rules/` (Gift Aid eligibility, calculation, deadlines, claim lines), `src/auth/permissions.ts`, `src/db/` scoping, `src/crypto/`, `src/billing/` metering and fees | **95%** | **90%** | CI fails below, **per directory** |
| Critical security scenarios (§4.2) | **100% of the agreed list** | | A scenario manifest test fails if any listed scenario has no test |
| Critical business journeys (§5) | **100% of journeys available in the current milestone** | | A journey manifest test fails if any is missing |

**How the targets avoid meaningless tests:**
- **Thresholds are set per directory where risk is high.** The rest of the code isn't pushed to 100%, and templates and type-only files are excluded explicitly. Any new exclusion needs review.
- **Ratchet:** the CI threshold is the higher of the target and the current figure minus 1 point, so coverage can't drift down. Raising it is automatic; lowering it needs the founder's approval in the PR.
- **Requirement IDs in test names**, for example `R7: rejects a declaration dated after the donation`. A traceability test lists the PRD's rule and acceptance IDs (R1 to R13, AC-W1-1 onwards) that have no test.
- **Branch coverage on the rules,** so every eligibility outcome is exercised, not just executed lines.
- **Review check:** each PR's tests must fail if the change is reverted. The author confirms this in the PR template; the reviewer spot-checks it.
- **Mutation testing later** (§1) for the rules library, as the strongest signal that tests catch defects.

## 4. Critical test scenarios

### 4.1 Unit standards

| Area | What must be tested |
|---|---|
| **Gift Aid calculation** | 25p per £1 in whole pence; rounding at every boundary (1p, 3p, 99p, £1,000.01); totals across lines equal the sum of lines; no floating point anywhere (a property test over random amounts) |
| **Eligibility (R1 to R13)** | Each rule: allowed, blocked, and every boundary date. Includes declaration scope (single, past 4 years and future), cancellation and supersession, donor benefit limits, aggregated donations (£20 each, £1,000 a line) and the 4-year claim deadline by structure (R9) |
| **Donation matching** | Each rule (reference, email blind index, name plus postcode, payer): exact matches, no match, several candidates (never auto-picks), normalisation of case, spaces and postcode format; re-check after a donor merge |
| **Declaration validation** | HMRC field lengths; required fields per channel (online, paper, oral, email); oral declarations need the confirmation record; postcode normalisation, with synthetic `ZZ99` pseudo-postcodes only |
| **Claim lifecycle and reconciliation** | The state machine (draft → validated → approved → submitted → paid or part-paid): every allowed and refused transition; four-eyes (the approver can't be the preparer); splitting at 1,000 lines; payment allocation sums; part, over and under payment; line rejection becomes an exception |
| **Tenant identification and authorisation** | The charity is resolved from the membership only; a request with a different charity ID is ignored; no membership means no access |
| **Role-based access** | The full permission matrix (`docs/mvp/PRD.md` §3): every role against every action, default deny; the last administrator can't be removed; operator access only with an unexpired grant |
| **AI metering and cost** | Tokens times a versioned price table equals cost in pence; price changes apply from their effective date only; the budget check refuses a call that would exceed 100%; the 50% and 80% warnings fire once per period |
| **Validation and errors** | Every error maps to a code from the fixed list; no error message includes an input value (sentinel test); CSV formula injection is neutralised |

### 4.2 Multi-tenant security scenarios (the agreed critical list)

Every scenario runs with two tenants, A and B, with users in each role. A scenario passes only if B's data is neither returned nor changed and B's existence isn't revealed (404, not 403, for another tenant's record).

| ID | Scenario | Layer |
|---|---|---|
| S1 | List, read, update and delete endpoints with B's record IDs while signed in to A | Integration and end-to-end |
| S2 | Direct object access: guessable and real B IDs in URLs, form fields, JSON bodies and query strings | Integration |
| S3 | Database scoping: every data-access function with A's context never touches B's rows (`docs/mvp/MILESTONE-1.md` §1.8 schema, static and foreign key tests) | Integration |
| S4 | Role escalation: a volunteer calls approver and admin actions; a user edits their own role; a user invites themselves as admin; an approver approves their own claim | Integration and end-to-end |
| S5 | Sessions: idle and absolute expiry; sign-out invalidates; a session from A can't be replayed after A's membership is revoked; a cookie from staging is refused in production configuration | Integration |
| S6 | CSRF and origin: POST without a token or from a foreign `Origin` | Integration |
| S7 | File access (from MVP-18 and schedule attachments): signed links are tenant-bound and expire; B's object key with A's session is refused | Integration |
| S8 | Background job tenant context: a job queued by A only reads and writes A's rows; a job without tenant context refuses to run tenant work; the alert job's tenant views stay separate | Integration |
| S9 | Operator access: no grant means 403; with a grant, only that tenant and only until expiry; every request audited | Integration and end-to-end |
| S10 | Telemetry and operations pages: A's administrator never sees B's jobs, alerts, metrics or AI usage (`docs/mvp/OBSERVABILITY.md` §5) | Integration and end-to-end |
| S11 | Caching (only if caching is introduced): cache keys include the tenant; a response cached for A is never served to B | Integration |
| S12 | Exports (MVP-18): a tenant's export contains only its rows | Integration |
| S13 | Audit chain: A's verifier never reads B's events; tampering with one tenant's chain doesn't affect the other's result | Integration |

**When a scenario fails,** the build fails. If it is ever found in production, it is a P1 incident (`docs/mvp/OBSERVABILITY.md` §6).

### 4.3 Integration coverage

| Area | Approach |
|---|---|
| D1 operations and migrations | Fresh local D1 per test file with all migrations applied. A test applies migrations twice (no change the second time). A test checks the schema against the tenancy rules |
| Authentication and sessions | A fake Google OpenID Connect server with a local RSA key. It covers every refusal case in M1-5 (state, nonce, audience, expiry, `hd`, unverified email, no invitation), plus cookie flags and rotation |
| Routes | Requests through the Worker's `fetch` handler. Status codes, headers (CSP and others), CSRF, the permission matrix, and the HTML containing only permitted data |
| Tenant-scoped data access | S1 to S3 above |
| Background jobs | The scheduled handler is called directly with fixed times. Covers `job_run` rows, retries, the dead-man check and the alert rules |
| File storage (from MVP-18) | A local R2 binding in the Workers runtime; S7 |
| External integrations | Fakes for HMRC (C9 only), payments, email and AI. Each tested for success, an error response, a timeout and a malformed response, checking that no partial record is left behind (atomic batches) |

### 4.4 Fixtures and data

- **Deterministic seeded factories** in `test/factories/`, all synthetic:
  - `makeCharity()`, `makeUser({ role })`, `makeDonor()`, `makeDeclaration()`, `makeDonation()`, `makeClaim()`
  - names from a fixed fictional list
  - `ZZ99` pseudo-postcodes and `example.invalid` emails, assembled at runtime so the privacy scanner never sees a literal postcode or email
  - a fixed random seed per test
- **Two standard tenants:** "Example Charity A" (trust, 31 March year end) and "Example Charity B" (charitable company, 31 December year end), so deadline rules differ between them. A third is created only by tests that need it.
- **Golden files** for HMRC schedule rows. These are checked against HMRC's published format, built from synthetic data, and reviewed by the Treasurer before the first real claim.
- **Never** real donor data, real MWT exports, or anonymised real data, until the trustees' gate (`docs/mvp/MILESTONE-1.md` §4.7). Even then, real data never goes into tests or fixtures.

## 5. Playwright end-to-end journeys

Each journey has positive and negative cases, runs as tenant A and checks that tenant B is invisible. It is available from the milestone shown. **No real HMRC submission, payment or donor communication ever happens:** those adapters are fakes in the end-to-end environment, and the outbound guard blocks everything else.

| ID | Journey | Positive | Negative (must fail safely) | From |
|---|---|---|---|---|
| E1 | **Authentication** | Invited user signs in with the fake Google account; sees the home page for their role; signs out | No invitation; wrong domain (`hd`); expired invitation; idle timeout returns to sign-in; back button after sign-out shows nothing | M1 |
| E2 | **Charity administrator: users and roles** | Invite a volunteer; change a role; revoke access | Volunteer opens the users page (403); admin removes the last admin (refused); admin of A opens a B user's URL (404) | M1 |
| E3 | **Platform administrator: operator access** | Admin grants 2-hour operator access; operator views the charity; grant expires | Operator without a grant (403); operator tries B with A's grant (404); every operator page view appears in A's audit log | M1 |
| E4 | **Charity onboarding** (operator-led for MWT) | Settings (structure, year end), fund flags, declaration wording version; checklist completes | Year end changed while a claim is in progress (refused with explanation); a fund flagged ineligible stays excluded | M2 |
| E5 | **Imports: donations and declarations** | Upload a synthetic bank CSV and Sheet export; map columns; preview; import; undo | Duplicate file (refused); formula cells neutralised; a malformed row rejects the whole batch with row numbers; B can't see A's batch | M2 |
| E6 | **Donor management** | Create, edit and merge donors; record an address change; cancel a declaration | Merge across tenants impossible; a volunteer can't merge (approver only); a search for B's donor finds nothing | M2 |
| E7 | **Gift Aid declarations** | Record online, paper and oral declarations; missing information is flagged | Oral without the confirmation record (blocked); declaration dated after donation (warning and excluded) | M2 |
| E8 | **Donation matching and exceptions** | Automatic matches shown; volunteer proposes a match; approver approves | A volunteer can't approve; an ambiguous match is never auto-picked; a deferred exception returns on its date | M3 |
| E9 | **Home page: recoverable Gift Aid** | Panels show ready, blocked, needs-declaration and deadline totals matching the seeded data exactly | B's figures never included; a viewer sees totals but no donor names | M3 |
| E10 | **Claim preparation** | Draft, validate, split at 1,000 lines, approve (four eyes), download schedule rows; hash recorded | Preparer can't approve their own claim; a claim with a blocked line can't be approved; the download contains only A's lines | M4 |
| E11 | **Submission and HMRC payment reconciliation** | Mark submitted (manual, no HMRC call); record a synthetic HMRC payment; reconcile; part payment creates exceptions | Overdue payment flagged after 4 weeks (fixed clock); over-allocation refused | M4 |
| E12 | **Donations** (only if the platform takes donations: website decision pending) | Donation via the fake payment adapter appears with its declaration | Payment failure leaves no donation record; amount tampering refused (amounts recalculated on the server) | After the website decision |
| E13 | **Website content management** (only if the website moves onto the platform; decision pending) | Edit a page, preview, publish with approval | Volunteer can't publish; A can't edit B's site | After the website decision |
| E14 | **Operations page** | Charity admin sees their job history, alerts and AI usage | B's data never shown; a non-admin gets 403 | With the second charity |
| E15 | **AI budget** (first AI feature) | Suggestion shown with its cost; usage recorded | At 100% of budget the feature is blocked with a message; no donor data in the fake AI request | With the first AI feature |

**Accessibility:** every page visited in E1 to E15 is scanned with axe (WCAG 2.2 AA tags). The scan runs in the same browser session, so it adds seconds, not a separate suite.

## 6. Test environments

| Environment | Used for | Data | Shared? |
|---|---|---|---|
| **Local, per contributor** | Unit and integration (Vitest), end-to-end against `wrangler dev` | Local D1 in `.wrangler/` (gitignored), seeded by `npm run db:seed:local` | No: each laptop has its own; nothing conflicts |
| **CI** | Same as local, from a clean checkout | Fresh local D1 per run | No: each run is isolated |
| **Preview URL per change** [check: Workers preview URLs with `wrangler versions upload`] | Showing a change to the other contributor or the Treasurer without touching staging | Staging D1 (synthetic) | Read-mostly; created on demand, not on every PR |
| **Staging** | Smoke tests after each deploy; the full end-to-end suite nightly; demonstrations | Synthetic tenants A and B only | Yes: one per platform; deploys are serialised by a workflow lock |
| **Production** | Not created in Milestone 1 (D8) | Real data only after the trustees' gate | n/a |

## 7. CI/CD workflow design (platform repository)

**On every pull request** (required checks; a PR can't merge if any fails):

| Job | Contents | Runs when | Time |
|---|---|---|---|
| `changes` | Decides which paths changed | Always | Seconds |
| `check` | `tsc --noEmit`; Vitest unit and integration with coverage thresholds; manifest tests (§3); privacy scan; dependency pin and SHA-pin tests | Code, test, migration or config changed | About 3 minutes |
| `e2e-smoke` (in parallel with `check`) | Playwright: E1, E2, plus the journeys touched by changed folders; axe on each page | `src/`, `migrations/` or `test/e2e/` changed | About 3 to 4 minutes |
| `gate` | Succeeds only if every required job passed or was correctly skipped | Always | Seconds |

- Docs-only PRs run only `changes` and `gate` (seconds).
- A new push cancels the PR's older run.

**Scheduled and on main:**
- **Nightly at 02:00 UK, only if `main` changed since the last nightly:**
  - the full end-to-end suite with a mobile viewport for E7 and E9
  - the full integration suite against staging's D1 schema
  - `npm audit` (warn only)
  - opens a GitHub issue on failure
- **Deploy to staging:** manual dispatch, as in M1-2, or automatically after a green merge to `main` once the owner agrees. Then a smoke run against staging.
- **Production:** doesn't exist yet. When it does, it needs a green nightly, a manual approval in the GitHub environment and the founder's sign-off.

**Playwright browsers:**
- Chromium only.
- The browser cache is keyed on the exact `@playwright/test` version and restored with `actions/cache`. `playwright install-deps chromium` still runs for system libraries.
- Retries: 1 in CI, 0 locally. A test that only passes on retry is reported as flaky and fixed within a week.
- Traces only on failure.

**Keeping minutes low:**
- One `npm ci` per job, with the npm cache.
- No Lighthouse, AI review, AI spell check or preview deploy on each PR.
- Path filters, plus nightly runs only when `main` changed.
- Timeouts on every job (10 minutes; 20 nightly).

**How failures block:**
- Branch protection on `main` requires `gate` and one approving review from the other contributor.
- Staging deploy requires a green `main`.
- Production deploy (later) requires a green nightly and a manual approval.

## 8. Estimated running costs

**Assumptions:**
- Two contributors, about 8 PR pushes a day between them, 20 working days a month.
- Each PR run is about 7 billed minutes (3 for `check` plus 4 for smoke, in parallel), with about 20% docs-only runs at under 1 minute.
- The nightly run is about 12 minutes on about 20 nights.
- GitHub's Free plan includes US$12 a month of Actions compute for private repositories, roughly 2,000 Linux minutes at US$0.006 a minute. GitHub now expresses the allowance in dollars.

| Item | Minutes a month | Cost |
|---|---|---|
| PR runs (about 160) | About 950 | Within the allowance |
| Nightly (about 20) | About 240 | Within the allowance |
| Staging deploys and smoke (about 20) | About 60 | Within the allowance |
| **Total** | **About 1,250 of about 2,000** | **£0**; if exceeded, about £0.005 a minute (US$0.006) |
| Cloudflare | Local and CI runs use local D1 and `wrangler dev`, with no Cloudflare usage. Staging smoke uses a few hundred Worker requests a day | £0 (Free plan) |

**At 100 charities:** test costs don't grow with the number of charities, because tests use synthetic tenants. They grow with code size. Expect the nightly run to reach about 20 to 25 minutes. If minutes ever exceed the allowance, shard the nightly suite and keep PR checks unchanged.

## 9. Two-contributor conventions

**Folders and names:**
- `test/unit/` mirrors `src/`, with files named `<module>.test.ts`.
- `test/integration/`, files named `<area>.int.test.ts`.
- `test/e2e/`, files named `<journey-id>-<name>.spec.ts`, for example `e1-authentication.spec.ts`.
- Shared helpers go in `test/factories/`, `test/fakes/` and `test/support/`.
- Test names start with the requirement or scenario ID (`R7:`, `AC-W2-3:`, `S4:`, `E10:`).

**Ownership:**
- The person who writes a feature writes its unit and integration tests in the same PR.
- The other contributor reviews and owns the matching end-to-end journey.
- Each contributor's specific areas are listed in `docs/mvp/EXECUTION-PLAN.md` §3.

**Mocking:**
- Never mock D1, the rules library or the permission matrix.
- Fake only external boundaries (Google, HMRC, payments, email, AI) through adapters.
- Freeze time with a clock passed in, never by patching globals.
- No snapshot tests of whole pages (they break on harmless changes). Golden files are used only for HMRC output.

**Pull request requirements:**
- All required checks green.
- New behaviour has tests carrying requirement IDs.
- The tests fail if the change is reverted (author confirms).
- Coverage thresholds hold.
- No `.only`, no unexplained `.skip`, no real data.
- One approving review from the other contributor. Changes to `src/auth/`, `src/crypto/`, `src/db/`, migrations or CI also need the founder's review (`CODEOWNERS`).

**Working independently:**
- Each contributor runs everything locally with their own local D1, with no shared test database.
- Migrations are numbered by date and time (for example `202612031530_add_donors.sql`), so two branches never take the same number. CI fails if two migrations collide or the order is broken.
- Staging deploys are serialised by a workflow lock.

## 10. Prioritised implementation backlog

| # | Item | Milestone 1 PR | Effort |
|---|---|---|---|
| T1 | Vitest with `unit` and `integration` projects, the Cloudflare plugin, Istanbul coverage, thresholds and ratchet; the outbound guard | M1-1 | 0.5 day |
| T2 | Factories, the two standard tenants, the seed script, and the date-based migration naming check | M1-3 | Within M1-3 |
| T3 | Scenario manifest (S1 to S13) and the traceability test for requirement IDs | M1-3 | Within M1-3 |
| T4 | Playwright and axe harness against `wrangler dev`; the fake Google OpenID Connect server; E1 | M1-5 | 0.5 day |
| T5 | E2 and E3; S4, S5, S6 and S9 | M1-6 | 0.5 day |
| T6 | CI: `changes`, `check`, `e2e-smoke` and `gate`; the nightly workflow; branch protection; `CODEOWNERS`; the PR template | M1-1 (CI), M1-2 (nightly and smoke after deploy) | Within M1-1 and M1-2 |
| T7 | Journeys E4 to E11 and the remaining scenarios | Milestones 2 to 4, with each feature | Within each feature's estimate |
| T8 | Mutation testing on the rules library (with approval) | Milestone 2 or later | 0.5 day |

The 1.5 days added to Milestone 1 are recorded in `docs/mvp/MILESTONE-1.md` §3.

## 11. Sources

- Cloudflare, Vitest integration: <https://developers.cloudflare.com/workers/testing/vitest-integration/>
- Cloudflare, Vitest integration known issues (coverage): <https://developers.cloudflare.com/workers/testing/vitest-integration/known-issues/>
- Cloudflare, Vitest test APIs (`applyD1Migrations`): <https://developers.cloudflare.com/workers/testing/vitest-integration/test-apis/>
- Cloudflare, Vitest plugin rename: <https://developers.cloudflare.com/changelog/post/2026-08-19-vitest-plugin/>
- GitHub Actions billing: <https://docs.github.com/en/billing/concepts/product-billing/github-actions>
- GitHub, product usage included with each plan: <https://docs.github.com/en/billing/reference/product-usage-included>
