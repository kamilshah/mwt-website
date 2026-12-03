# Two-person engineering execution plan: Milestone 1

Part of the MVP specification (`docs/mvp/README.md`). It schedules the Milestone 1 PRs in `docs/mvp/MILESTONE-1.md` §3 for two contributors working in parallel. It applies the testing decision in `docs/mvp/TESTING.md` and the observability decision in `docs/mvp/OBSERVABILITY.md`.

**Status:** proposed, 3 December 2026. Effort figures are **indicative estimates, not delivery commitments**.

**Revised by the engineering baseline (proposed):** `docs/mvp/ENGINEERING-BASELINE.md` §11 adopts the platform/product split: **Contributor A owns the platform** (tenancy, database and data access, auth and permissions, security and audit, shared APIs and infrastructure, CI/CD, observability foundations) and **Contributor B owns the product** (onboarding, dashboard, Gift Aid workflows, donation and donor management, and later website management and AI features). If that baseline is approved, it replaces the lanes in §1 to §3 below as follows:
- A: PR1 skeleton (replaces M1-1), PR2 D1, Drizzle and tenancy (replaces M1-3), M1-2, M1-4, M1-5, M1-7, M1-8.
- B: PR3 UI shell and component harness, onboarding and dashboard screens against A's day-2 interfaces and fakes, M1-6 screens (A reviews authorisation), then the Gift Aid rules library once the Treasurer confirms the rules.
- Checkpoints: interfaces with fakes on day 2; PR2 merged on day 5; first cross-lane journey on day 8; weekly staging demo.
- About 22 person-days in total [estimate].

The tables below are the earlier allocation, kept until the founder decides.

## 1. Contributors

| | Contributor A | Contributor B |
|---|---|---|
| Who | The founder (platform operator) | A second engineer [TBD: name recorded privately, not in the repository] |
| Focus | Security core: tenancy, sign-in, encryption, key recovery | Platform and quality: repository, CI, test harness, deployment, audit and alerts, authorisation and pages |
| Access | GitHub admin; Cloudflare and Google Cloud administrator | GitHub write. Staging deploys only through the workflow. No Cloudflare dashboard access unless appointed deputy operator (`docs/mvp/MILESTONE-1.md` §4.3a, D6) |
| Data | Synthetic only | Synthetic only. Never real MWT data, in any milestone, unless the trustees approve it as part of gate G5 |

## 2. Milestone 1 lanes and order

Days are elapsed working days from the start, with both contributors working.

| Days | Contributor A | Contributor B | Joins |
|---|---|---|---|
| 1 to 3 | M1-0 with the owner (accounts, D1 `eu`, OAuth client). Start M1-7 (encryption library: pure code, opened as a PR after M1-1 merges) | **M1-1** skeleton, CI, telemetry module, Vitest and coverage harness (T1, T6) | M1-1 merged before anything else |
| 3 to 6 | **M1-3** database foundations, tenancy, factories, the two tenants, scenario manifest (T2, T3) | **M1-2** staging deploy and nightly workflow; then prepare M1-4 against M1-3's draft schema | A and B agree the data-access interface on day 3 |
| 6 to 9 | **M1-5** Google sign-in, sessions, Playwright and axe harness with the fake Google server, E1 (T4). Merges after M1-4 | **M1-4** audit log, `job_run`, alerts, health check | A and B agree the audit interface on day 6, so M1-5 can audit sign-ins |
| 9 to 10 | Merge **M1-7**; review M1-4 | Start M1-6 | |
| 10 to 13 | **M1-8** key management and the custodian drill rehearsal (needs MWT's custodians, D6) | **M1-6** roles, CSRF, operator access, E2 and E3 (T5) | Treasurer demonstration at the end |

**About 20 person-days** in total (`docs/mvp/MILESTONE-1.md` §3), done in **about 13 working days elapsed** with two people.

**What could extend it:**
- M1-8's drill waits for MWT to appoint key custodians.
- M1-0 waits for decisions D1 to D5 and MWT's Workspace administrator (D4).

## 3. Ownership

| Area | Author | Reviewer |
|---|---|---|
| `src/db/`, migrations, tenancy and isolation tests | A | B |
| `src/auth/` (sign-in, sessions) | A | B |
| `src/auth/permissions.ts`, `authorize.ts`, CSRF | B | A (required, `CODEOWNERS`) |
| `src/crypto/`, key runbooks | A | B, plus an MWT custodian for the drill |
| `src/audit/`, `src/ops/` (job runs, alerts) | B | A (required for `src/audit/`) |
| `src/telemetry/`, CI workflows, test harness, Playwright journeys | B | A (required for workflows) |
| Pages and templates (`src/ui/`) | B | A |
| Unit and integration tests | The author of the code, in the same PR | The reviewer |
| End-to-end journey for a feature | The contributor who didn't write the feature | The feature's author |

## 4. Working agreements

- **One task per branch and PR:**
  - small enough to review in under 30 minutes (aim for 400 lines changed or fewer, excluding fixtures)
  - title `M1-n short description`
  - linked to its section in `docs/mvp/MILESTONE-1.md`
- **Review:** every PR is approved by the other contributor. Security-critical paths also need the founder (`CODEOWNERS`). Reviews happen within 1 working day.
- **Definition of done:**
  - the acceptance criteria are met
  - all required checks pass (`docs/mvp/TESTING.md` §7)
  - tests carry requirement IDs and fail if the change is reverted
  - coverage thresholds hold
  - the privacy scan passes
  - the documentation is updated in the same PR
  - nothing unverified is left unstated
- **Avoiding conflicts:**
  - Migrations are named by date and time.
  - Interfaces between lanes (data access, audit) are agreed in a short design note in the PR description before either side builds on them.
  - Rebase on `main` daily.
- **Environments:** each contributor works on their own laptop with their own local D1. Staging is shared, and deploys are serialised by the workflow lock. Nobody runs `wrangler` against staging from a laptop; deploys go through the workflow only.
- **Communication:**
  - a short written update each working day (done, next, blocked)
  - a 30-minute weekly call
  - decisions recorded in the specification documents, not in chat
- **Stop and ask** (as `AGENTS.md` §7): new dependencies, new services, anything touching real data, and changes to the key or access model.

## 5. After Milestone 1

Milestone 2 is planned the same way before it starts, with the lanes rebalanced. The likely split is A on the rules library (MVP-06) and B on imports (MVP-08 and MVP-09). Each feature's end-to-end journey goes to the contributor who didn't build it.
