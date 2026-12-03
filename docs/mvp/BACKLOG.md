# Scope, roadmap and implementation backlog: Gift Aid recovery MVP

Part of the MVP specification (`docs/mvp/README.md`).
- **Workflows (W1 to W11)** and acceptance criteria (`AC-…`) are in `docs/mvp/PRD.md`.
- **Modules** are in `docs/mvp/ARCHITECTURE.md`.

**Estimates** are founder working days (7.5 hours) for a single developer. They are planning guesses, not quotes.

**Scores** are H (high), M (medium) or L (low):
- **Value:** the effect on MWT's Gift Aid recovery or on compliance.
- **Complexity:** how hard it is to build.
- **Risk:** what could go wrong: compliance, data loss or a wrong claim.
- **Ongoing cost:** cash plus maintenance time after launch.

## 1. Before any code: decision gates

These come from `docs/mvp/PRD.md` §9 and `docs/mvp/ARCHITECTURE.md` §9. Building starts when G1 to G4 are done.

**Real donor data is prohibited until G5 is complete.** Until then, all development and testing uses synthetic data only (`docs/mvp/MILESTONE-1.md` §4.7).

| Gate | Decision | Owner |
|---|---|---|
| G1 | MWT's structure and accounting year end (needed for R9) | Treasurer |
| G2 | Hosting, sign-in, repository and "no runtime libraries" (`docs/mvp/ARCHITECTURE.md` §9) | Owner |
| G3 | Synthetic or anonymised sample exports (bank, PayPal, Sheet tabs) and MWT's data volumes | Treasurer |
| G4 | Fund flags for Gift Aid (R8), with scholarly input where needed | Treasurer |
| G5 | Independent MWT trustees approve, in writing: the pilot and licence; the data protection impact assessment; the data processing arrangements; the data residency arrangement; and the security controls and operational safeguards, including a passed independent key-recovery and restore test. The roles are assigned (`docs/PRODUCT-STRATEGY.md` §6c; `docs/mvp/MILESTONE-1.md` §4.7) | Independent MWT trustees |
| G6 | Retention aligned with HMRC's 6-year rule; needed before any deletion feature | Treasurer |
| G7 | Four eyes: a second approver, or a countersignature rule | Owner and Treasurer |

## 2. Essential MWT MVP (about 85 days)

| ID | Item | Covers | Value | Complexity | Risk | Ongoing cost | Days |
|---|---|---|---|---|---|---|---|
| MVP-01 | New repository, CI (lint, types, tests, privacy scan), staging and production deploys | All | M | L | L | L | 4 |
| MVP-02 | Data model, migrations, one shared tenant-aware database (`charity_id` on every tenant-owned record), a data-access layer scoped by charity, and automated cross-tenant isolation tests | §3 | H | M | M | L | 4 |
| MVP-03 | Audit log: written in the same transaction, hash-chained, with a daily chain check | §7 | H | M | M | L | 4 |
| MVP-04 | Google sign-in, sessions, CSRF protection, roles and server-side permission checks; operator access separated | W1, §3 | H | M | H | L | 5 |
| MVP-05 | Personal-field encryption, blind indexes for matching, key custody and recovery that don't depend on the founder (independent custodians, offline recovery, access controls, periodic drills) | N4 | H | M | H | L | 4 |
| MVP-06 | `rules` library (R1 to R13), ported from `lib/giftaid/validate.ts`, `lib/calculators.ts` and `GiftAid.gs`, with exhaustive tests on synthetic data | §6 | H | M | H | L | 7 |
| MVP-07 | Charity settings, fund flags, getting-started checklist | W1 (AC-W1-1 to 3) | M | L | L | L | 3 |
| MVP-08 | Import framework: CSV parsing, column mapping, preview, all-or-nothing batches, duplicate detection, undo | W2 (AC-W2-1 to 4) | H | M | M | L | 6 |
| MVP-09 | Source mappings: Sheet Donations tab, Sheet Declarations tab, Santander and PayPal exports, generic template | W2, W3 | H | L | M | M (bank formats change) | 4 |
| MVP-10 | Donors and declarations: create, edit, cancel, invalid, merge, address history; missing-information flags | W3 (AC-W3-1 to 4) | H | M | M | L | 5 |
| MVP-11 | Matching engine (R-REF, R-EMAIL, R-NAME-PC, R-PAYER), with re-checks after changes | W4 (AC-W4-1 to 4) | H | M | M | L | 5 |
| MVP-12 | Exceptions queue: propose and approve, reason codes, deferral, optimistic locking | W6 (AC-W6-1 to 3) | H | M | M | L | 5 |
| MVP-13 | Home page panels: ready to claim, blocked, needs a declaration (estimate), deadlines | W5 (AC-W5-1 to 3), §5 | H | M | L | L | 5 |
| MVP-14 | Claims: draft, validate, split at 1,000 lines, four-eyes approval, schedule rows in HMRC's format, download hash | W7 (AC-W7-1 to 4) | H | M | H | L | 6 |
| MVP-15 | Recording submissions, expected payment date, overdue flag | W8 (AC-W8-1 to 2) | H | L | L | L | 2 |
| MVP-16 | HMRC payments and reconciliation: suggestion, part or over payment, line rejections become exceptions | W9, W10 (AC-W9-1, AC-W10-1 to 3) | H | M | M | L | 5 |
| MVP-17 | Attributable Gift Aid and fee report (0% for MWT); baseline from the Sheet's "Claimed in" column | W11 (AC-W11-1 to 3) | L for MWT; H for the future | L | L | L | 2 |
| MVP-18 | Nightly encrypted exports to R2, health check, restore runbook and first restore test, run by an independent MWT key custodian | N3, §7 | H | L | H | L | 3 |
| MVP-19 | Accessibility (WCAG 2.2 AA) and usability sessions with two MWT volunteers; help text | §5, N6 | H | L | M | L | 3 |
| MVP-20 | Parallel run: one claim cycle prepared in both the Sheet and the platform and compared line by line; the Sheet is retired only after the Treasurer signs off | Go-live | H | L | H | L | 3 |
| | **Total** | | | | | | **85** |

**Milestone 1 is refined** into 8 small PRs in `docs/mvp/MILESTONE-1.md`: about 20 person-days (about 13 working days elapsed with two contributors, `docs/mvp/EXECUTION-PLAN.md`), an indicative effort estimate, not a delivery commitment. All day figures in this backlog are indicative in the same way.

**Testing** is decided in `docs/mvp/TESTING.md`: each feature carries its unit and integration tests and its end-to-end journey (E1 to E15) in the milestone that builds it.

**Prototype cleanup** is in `docs/mvp/PROTOTYPE-AUDIT.md` §6 (C1 to C7, prototype repository).

**Observability** is decided in `docs/mvp/OBSERVABILITY.md`: its Milestone 1 parts are inside M1-1 to M1-4, and the rest is added in the milestone that needs it (Analytics Engine metrics and the front-end error reporter in Milestone 2, Gift Aid process alerts in Milestones 3 and 4, backup alerts in MVP-18, AI usage and budgets with the first AI feature).

**Milestones.** Each ends with a demonstration to the Treasurer:

| Milestone | Items | Days | What MWT can do afterwards |
|---|---|---|---|
| 1. Foundations | MVP-01 to MVP-05 | 21 (refined to about 20) | Sign in safely (no Gift Aid features yet) |
| 2. Data in | MVP-06 to MVP-10 | 25 | Load MWT's history and see every record checked by the rules |
| 3. **First value** | MVP-11 to MVP-13 | 15 | **See how much Gift Aid is recoverable, what's blocked and what's near its deadline.** This is the first measurable result, before any claim |
| 4. Claims and money | MVP-14 to MVP-17 | 15 | Prepare, approve, submit, record payment and reconcile |
| 5. Go-live | MVP-18 to MVP-20 | 9 | Use the platform for real, with backups tested and the Sheet retired |

**Ordering rationale:**
- Rules and audit come before features. They carry the compliance risk, and everything else depends on them.
- Milestone 3 is placed early so MWT sees measurable value (the recoverable Gift Aid figure) before the claims work is finished.
- The parallel run (MVP-20) is the main control against a wrong claim.

## 3. Later MWT improvements (after the parallel run)

| ID | Item | Value | Complexity | Risk | Ongoing cost | Notes |
|---|---|---|---|---|---|---|
| M1 | Ask donors for missing declarations: a printable letter or email from a template, sent only after a person approves, tracked to a response | H | M | M | L | Turns the "needs a declaration" estimate into recoverable Gift Aid. Needs the privacy policy updated (CEO) |
| M2 | Website declaration form posts to the platform (signed requests, as today) instead of the Sheet | M | L | M | L | Reuses `lib/giftaid/sheet.ts` signing. Ends double entry |
| M3 | PayPal checkout donations flow into the platform automatically | M | M | M | L | Depends on the website's checkout (T-051 to T-058) |
| M4 | Generate HMRC's `.ods` schedule file directly | M | M | M | L | Needs a library (owner approval) and tests against HMRC's template |
| M5 | Retention workflow aligned with HMRC (after G6): review, approval, deletion with an audit record | H (compliance) | M | H | L | Nothing is deleted before this |
| M6 | Aggregated donations (£20 or less each, at most £1,000 per line) and sponsored events | L for MWT [TBD] | M | M | L | Only if MWT collects such gifts |
| M7 | Gift Aid Small Donations Scheme (cash of £30 or less, claimed within 2 years of the tax year) | [TBD] | M | M | L | Only if MWT takes cash collections |
| M8 | Weekly summary email to approvers: counts and amounts only, no donor data | M | L | L | L | Needs an email provider (P37 free allowance may be enough) |
| M9 | Trustee report pack: Gift Aid claimed, received and outstanding, by year | M | L | L | L | |
| M10 | Detailed recording of HMRC adjustments and recoveries | M | M | M | L | The MVP records differences; this adds letters, appeals and outcomes |

## 4. Multi-charity commercial capabilities (only after MWT proves it works)

| ID | Item | Value | Complexity | Risk | Ongoing cost |
|---|---|---|---|---|---|
| C1 | Tenant isolation review before the second charity: keep the shared tenant-aware database or take an option in `docs/mvp/MILESTONE-1.md` §1.8; extend the isolation tests | H | M | H | L |
| C2 | Charity onboarding by the operator: settings, funds, wording versions, users | H | M | M | M |
| C3 | Baseline capture tool, so prior and independent claims are never billed | H | M | H | L |
| C4 | Fee ledger, monthly invoices and credit notes, plus the fee cap and tiers (`docs/COMMERCIAL-VIABILITY.md` §8) | H | M | H | M |
| C5 | Contracts and data processing agreements, plus a data protection impact assessment per charity (legal advice, A41) | H | L | H | M |
| C6 | Support tooling: time-limited operator access granted by each charity, support log | M | M | M | M |
| C7 | Security baseline for selling: Cyber Essentials, a penetration test, incident process | H | M | H | M |
| C8 | Self-service sign-up and per-charity branding | M | M | M | L |
| C9 | Direct submission to HMRC Charities Online as software or an agent (needs HMRC recognition) | M | H | H | M |
| C10 | Open Banking feeds instead of CSV imports | M | H | M | M |

## 5. Future AI features (never deciding eligibility or submitting)

All AI is optional:
- Each charity pays for its own inference, with bring-your-own-key as the default (`docs/COMMERCIAL-VIABILITY.md` §5.2).
- No donor personal data goes to a model without a lawful basis and a data processing agreement.
- Every suggestion is stored as `actor_type = ai`, and the person who accepted it is recorded.

| ID | Item | Value | Complexity | Risk | Ongoing cost |
|---|---|---|---|---|---|
| A1 | Suggest a column mapping for an unfamiliar CSV (sends headers and a few masked sample values only) | M | L | L | L (charity-paid) |
| A2 | Read a scanned paper declaration into a draft for a volunteer to check field by field | H | M | M | L (charity-paid) |
| A3 | Suggest likely matches for near misses (typos, nicknames) as "Suggested", which always needs an approver | M | M | M | L |
| A4 | Draft the wording of declaration-request letters (works with M1); a person edits and approves | M | L | L | L |
| A5 | Flag unusual claims before approval (amount spikes, many new donors) as warnings only | M | M | L | L |

## 6. Priorities at a glance

1. **Do first:** the decision gates, then MVP Milestones 1 to 3. This shows recoverable Gift Aid at minimal cost and risk.
2. **Do next:** Milestones 4 and 5. This is where the first claims are made and HMRC money is received and reconciled.
3. **Then:** M1 (asking donors for declarations), M5 (retention) and M2 (website form). These give MWT the most extra value.
4. **Only after MWT's results are proven:** C1 to C5, the minimum needed to serve a second charity safely, and the legal structure and IP decisions (`docs/PRODUCT-STRATEGY.md` §6a and §6b).
5. **AI last, and optional:** A2 and A3 have the most value.
