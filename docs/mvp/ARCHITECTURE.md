# Data model and technical architecture: Gift Aid recovery MVP

Part of the MVP specification (`docs/mvp/README.md`). Requirements are in `docs/mvp/PRD.md`. Provider facts were read on the providers' own pages on 3 December 2026 (sources in §10).

**Validated on 3 December 2026** (`docs/mvp/MILESTONE-1.md` §1). Changes from this document:
- **D1 has no UK jurisdiction.** It offers `eu`, which UK adequacy covers for the EEA. Request processing can't be limited to a region on our plans.
- **R2 is deferred** to MVP-18.
- **No custom domain or error-reporting service** until the pilot needs them.
- **Google sign-in is recommended.** The Cloudflare Access user limit is unverified.
- **Refined after approval in principle (3 December 2026):** one tenant-aware database with cross-tenant isolation tests and no commitment to a database per charity (`docs/mvp/MILESTONE-1.md` §1.8); key custody that doesn't depend on the founder (§4.3a there); measured triggers for any paid plan (§1.7 there).

## 1. Principles

1. **A modular monolith.** One deployable app with clear internal modules. No microservices, queues or separate front-end build unless one is needed.
2. **The fewest providers.** The MWT website already runs on Cloudflare, so the MVP stays on Cloudflare: Workers, D1 and R2. It adds no new paid services.
3. **The Gift Aid rules are a pure library.** They take records in and give results out, with no I/O. They are tested exhaustively with synthetic data and are reusable by any future front end or tenant.
4. **Multi-charity ready, not multi-charity built.** One shared, tenant-aware database: every tenant-owned record has `charity_id`, every query is scoped by it in one data-access layer, and automated cross-tenant isolation tests prove it. A database per charity is not the default. The MVP has no tenant sign-up, billing, per-tenant branding or cross-tenant admin.
5. **Boring and portable.** Standard SQL. Money in whole pence. UTC timestamps. Plain CSV export of everything.

## 2. Modules

| Module | Responsibility | Depends on |
|---|---|---|
| `rules` | R1 to R13 (`docs/mvp/PRD.md` §6), Gift Aid calculation, deadlines, HMRC field formats. Pure functions | nothing |
| `imports` | CSV parsing, column mapping, validation, duplicate detection, batches | rules (formats) |
| `matching` | Match rules R-REF, R-EMAIL, R-NAME-PC and R-PAYER, plus the exceptions queue | rules |
| `claims` | Claim drafting, validation, approval (four eyes), schedule output, submission | rules, matching |
| `payments` | HMRC payments and reconciliation | claims |
| `reports` | Dashboard figures, deadlines, attributable Gift Aid and fees | all of the above, read only |
| `identity` | Sign-in, users, roles, permission checks | nothing |
| `audit` | Append-only, hash-chained audit events, written in the same transaction as each change | nothing |
| `ui` | Server-rendered HTML pages and forms. They work without JavaScript, with small enhancements | everything else |

## 3. Data model (minimum)

Conventions:
- Every table has `id` (text, random), `created_at` and `updated_at`. Every tenant-owned table also has `charity_id NOT NULL`, and references between tenant tables include it. Only the platform tables (`charity`, the user, and the session) don't (`docs/mvp/MILESTONE-1.md` §1.8).
- Money is an integer of pence.
- Dates are ISO `YYYY-MM-DD`; timestamps are UTC.
- **Personal fields** (marked 🔒) are encrypted at the application level with AES-GCM. The key is a Worker secret.
- Fields used for matching have a **blind index**: an HMAC of the normalised value, keyed separately. This allows exact-match lookups without storing plain text.

| Entity | Key fields | Constraints and notes |
|---|---|---|
| **charity** | `name`, `charity_number`, `structure` (trust, cio, company), `accounting_year_end` (MM-DD), `fee_rate_bp` (0 for MWT), `settings` (JSON) | Structure and year end drive R9 |
| **user** | `email` (sign-in identity), `display_name`, `status` | No personal data beyond what sign-in needs |
| **membership** | `user_id`, `charity_id`, `role` (admin, approver, volunteer, viewer) | Unique (`user_id`, `charity_id`). The operator role is separate (§6) |
| **fund** | `slug`, `name`, `gift_aid_allowed` (yes, no, undecided) | Seeded from `content/funds.json`. The flag is a Treasurer decision |
| **donor** | `title`, 🔒`first_name`, 🔒`last_name`, 🔒`house_name_number`, 🔒`address_lines`, 🔒`postcode`, `postcode_area` (the outward code only, for lists), `country`, 🔒`email`, `email_index`, `surname_postcode_index`, `merged_into_id` | HMRC field lengths are checked in `rules`. Merging is never automatic |
| **donor_address_history** | `donor_id`, 🔒 previous address fields, `valid_to` | Keeps the audit trail without putting personal data in `audit_event` |
| **declaration** | `donor_id`, `reference` (`GA-…`), `wording_version`, `channel` (online, paper, oral, email), `declared_on`, `scope` (single, past4_and_future), `single_donation_id`, `status` (active, cancelled, invalid, superseded), `cancelled_on`, `invalid_reason`, `tax_explanation_given`, `confirmation_sent_on` (oral), `evidence_ref` | Unique (`charity_id`, `reference`). The coverage dates are derived in `rules` and not stored |
| **import_batch** | `kind` (donations, declarations), `source` (bank, paypal, sheet, generic), `file_sha256`, `rows_read`, `rows_imported`, `rows_duplicate`, `rows_rejected`, `imported_by`, `undone_at` | Unique (`charity_id`, `file_sha256`) unless undone |
| **payment** | `import_batch_id`, `source`, `source_reference`, `received_on`, `amount_pence`, 🔒`payer_name_raw`, `payer_name_index`, `payer_reference_raw`, `kind` (donation, not_donation, hmrc_gift_aid) | Unique (`charity_id`, `source`, `source_reference`, `received_on`, `amount_pence`). This is money received, as it appears in the bank or PayPal |
| **donation** | `payment_id`, `fund_id`, `amount_pence`, `received_on`, `donor_id`, `declaration_id`, `match_status` (unmatched, matched, suggested, several, rejected), `match_rule`, `matched_by`, `benefit_flag`, `from_individual` (yes, no, unknown), `eligibility` (claimable, blocked, not_eligible, claimed, claimed_elsewhere), `failed_rule`, `not_eligible_reason` | One payment can split into several donations (one per fund). The sum of donations equals the payment |
| **claim** | `reference` (`C-YYYY-NNN`), `status` (draft, awaiting_approval, approved, submitted, part_paid, paid, closed), `prepared_by`, `approved_by`, `approved_at`, `submitted_on`, `submitted_by`, `hmrc_reference`, `expected_gift_aid_pence`, `schedule_sha256` | Check: `approved_by` ≠ `prepared_by` (R12) |
| **claim_line** | `claim_id`, `line_no`, `schedule_no` (1 per 1,000 lines), `kind` (individual; aggregated and sponsored reserved), snapshot of the HMRC fields (🔒 name and address as submitted), `donation_date`, `amount_pence`, `gift_aid_pence`, `status` (included, paid, rejected_by_hmrc) | The snapshot freezes what was claimed, even if the donor record changes later |
| **claim_line_donation** | `claim_line_id`, `donation_id` | **Unique `donation_id` among lines of claims not withdrawn.** This is the database guarantee that nothing is claimed twice (R10) |
| **hmrc_payment** | `received_on`, `amount_pence`, `bank_reference`, `payment_id` (if imported), `recorded_by`, `status` (unreconciled, reconciled) | |
| **reconciliation** | `hmrc_payment_id`, `claim_id`, `allocated_pence`, `difference_pence`, `outcome` (reconciled, part_paid, over_paid, adjustment), `note`, `confirmed_by` | The sum of `allocated_pence` per payment equals the payment amount |
| **fee_entry** | `claim_line_id`, `period` (YYYY-MM), `attributable_pence`, `fee_pence`, `kind` (charge, reversal) | Unique (`claim_line_id`, `kind`). This is the W11 report; MWT's fee is 0 |
| **exception** | `type`, `entity_type`, `entity_id`, `status` (open, proposed, resolved, deferred), `proposed_by`, `resolved_by`, `reason_code`, `note`, `defer_until` | Notes warn when a postcode or email pattern is typed |
| **audit_event** | `at`, `actor_user_id`, `actor_type` (user, system, ai, operator), `action`, `entity_type`, `entity_id`, `changed_fields` (names only), `reason`, `prev_hash`, `hash` | Append only. No personal values (`docs/mvp/PRD.md` §7) |

**Multi-charity path:**
- **Now:** one tenant-aware D1 database, with `charity_id` on every tenant-owned row and every query, and cross-tenant isolation tests in every milestone.
- **Later:** no commitment to a database per charity at any size. The options (stay with one database, shards, a separate database only for a charity that needs it, a database per charity, or Postgres with row-level security) and the signals that reopen the decision are in `docs/mvp/MILESTONE-1.md` §1.8. Decide when the second charity joins (`docs/mvp/BACKLOG.md` C1).

## 4. Technical architecture

```
Volunteer's browser ── HTTPS ──► Cloudflare Worker (the app: ui, modules, rules)
                                     │                    │
                                     ▼                    ▼
                         D1 database (EU jurisdiction)   R2 bucket (encrypted nightly exports)
                                     ▲
                    Cron trigger: nightly export, daily audit-chain check, deadline recalculation
Sign-in: Google (MWT Workspace accounts) through OpenID Connect, or Cloudflare Access (§9 decision 2)
```

- **Runtime:** a Cloudflare Worker written in TypeScript (strict). HTML is rendered on the server from template functions; forms post normally, so pages are accessible without client JavaScript.
- **No front-end framework or router library** in the MVP [Proposed]. Every library added needs the owner's approval (`AGENTS.md` §7).
- **Database:** Cloudflare D1 (SQLite).
  - The Free plan allows 500 MB per database, 5 GB in total, 5 million rows read and 100,000 rows written a day.
  - Time Travel restores to any minute in the last 7 days on Workers Free, or 30 days on Workers Paid.
  - A database can be restricted to a jurisdiction at creation, so it stores data only in that region. This can't be changed later, so set it on day one. Checked on 3 December 2026: the options are `eu`, `fedramp` and `us`, with no UK option, so the plan uses `eu`. MWT's trustees approve this residency before any real data (`docs/mvp/MILESTONE-1.md` §1.2, §4.7).
- **Files:**
  - **Uploads:** imported CSVs are processed in memory and **not kept**; only their hash and the counts are kept.
  - **Schedule files:** if an attachment is chosen (W8), it is stored encrypted in R2.
  - **Backups:** nightly encrypted exports go to R2. The R2 free tier is 10 GB-month of storage.
- **Workers Free limits:** 100,000 requests a day and 10 ms of CPU time per request. Large imports are processed in chunks of a few hundred rows per request. If that proves too tight, Workers Paid (P1, US$5 a month) gives 30 million CPU-milliseconds a month. Free plans come first: Workers Paid is justified only by the measured thresholds T1 to T6 in `docs/mvp/MILESTONE-1.md` §1.7, with the founder's written approval.
- **Where it lives:**
  - **A new repository for the platform,** as the strategy proposes (`docs/PRODUCT-STRATEGY.md` §5.1), owned according to the IP decision (§6b).
  - **This repository stays MWT's website.** MWT-specific content (declaration wording, funds) is imported as data, not copied in as code.

## 5. What to reuse from this repository

| Item | Where | Decision | Why |
|---|---|---|---|
| HMRC field validation: name rules, field lengths, postcode normalisation | `lib/giftaid/validate.ts` | **Reuse** (port to `rules`) | Already matches HMRC's schedule lengths and has tests |
| Declaration wording and version | `lib/giftaid/declaration.ts` | **Reuse as data** | MWT-specific wording; imported as `wording_version` |
| Matching rules (email; surname and postcode) | `matchDonations` in `integrations/google-sheet/GiftAid.gs` | **Refactor** into `matching` | Keep the deterministic rules. Fix two gaps: cancelled declarations should still cover gifts made before cancellation, and coverage dates aren't checked at matching time |
| Claim export: columns, formats, exclusions, 1,000 rows, "Claimed in" | `exportGiftAidClaim` in `GiftAid.gs`; `specs/05-gift-aid.md` §6 | **Refactor** into `claims` | Same rules, plus the database constraint, four eyes and claim states |
| Gift Aid calculation (25p per £1, to the penny) | `lib/calculators.ts` | **Reuse** | One tested function |
| Signed requests from the website (HMAC with a timestamp) | `lib/contact/sheet.ts`, `lib/giftaid/sheet.ts`, `functions/api/gift-aid.ts` | **Reuse later** | When the website form posts to the platform instead of the Sheet (improvement M2) |
| OAuth sign-in flow pattern | `functions/api/auth.ts`, `functions/api/callback.ts` | **Reuse the pattern** | Same shape for Google sign-in, if it is chosen over Cloudflare Access |
| Privacy rules: no personal data in logs, postcode and email patterns | `scripts/lib/privacy-patterns.mjs`, `specs/constitution.md` | **Reuse** | Same scanner in the new repository's CI, and the same patterns for warnings on note fields |
| CI guardrails, spec-driven docs and agent rules | `.github/`, `scripts/`, `AGENTS.md` | **Reuse, adapted** | Proven workflow. Rewritten for a multi-charity product |
| 4-year review | `flagForReview` in `GiftAid.gs` | **Replace later** | Conflicts with HMRC's 6-year record rule (`docs/mvp/PRD.md` §8 N7). Nothing is deleted in the MVP |
| Google Sheet as the system of record | `integrations/google-sheet/` | **Replace** | No claim lifecycle, roles or reconciliation. The Sheet becomes an import source, then is retired after parallel running |
| Sheet version history as the audit trail | | **Replace** | With `audit_event` |
| Confirmation emails through Gmail | `lib/giftaid/emailTemplate.ts` | **Keep on the website** | Donor-facing; unchanged in the MVP |
| Next.js site, Decap CMS, PayPal checkout plan | `app/`, `public/admin/`, `specs/04` | **Not used** | Website concerns. PayPal donations feed the platform later (M3) |
| Repository AI agents | `scripts/ai-review.mjs` and others | **Development only** | Not product features |

## 6. Security

- **Sign-in:** MWT's Google Workspace accounts, with multi-factor authentication enforced by Google. There are no passwords in the platform.
  - **Sessions:** a `__Host-` cookie, HTTP-only, Secure and SameSite=Lax (Strict would drop the cookie on the redirect back from Google), with idle and absolute timeouts (`docs/mvp/MILESTONE-1.md` M1-5).
  - **Forms:** CSRF tokens and an `Origin` check on every form.
- **Authorisation:** every request is checked in one place against the membership role (`docs/mvp/PRD.md` §3).
- **Operator access:** the founder's operator access uses a separate identity. Donor data stays locked unless an administrator grants time-limited access, and every grant and access is audited (`docs/PRODUCT-STRATEGY.md` §6c).
- **Encryption:**
  - TLS in transit.
  - The provider encrypts data at rest.
  - The application encrypts personal fields (🔒 in §3).
  - Keys are Worker secrets, with a separate key for blind indexes.
  - Recovery doesn't depend on the founder: two sealed copies are held by MWT key custodians, with an offline decryption tool and independent drills (`docs/mvp/MILESTONE-1.md` §4.3a). MWT can always decrypt its own export.
- **Input:**
  - CSV import is size-limited and rejects formula-like cells in exports (cells starting with `=`, `+`, `-` or `@` are prefixed), as the Apps Script does today.
  - All SQL is parameterised.
- **Logging and telemetry:** only allow-listed fields (environment, service, request and correlation IDs, opaque charity ID, route template, codes and timings). No personal data, declaration content, bodies, query strings or credentials; errors are logged as codes. Tested with sentinel values (`docs/mvp/OBSERVABILITY.md` §3). The privacy scanner runs in CI.
- **Headers:** a strict Content-Security-Policy, no third-party scripts, `X-Frame-Options: DENY`.
- **Dependencies:** as few as possible, pinned exactly and updated monthly (same policy as this repository).

## 7. Backups, monitoring and recovery

| Need | MVP approach | Cost |
|---|---|---|
| Point-in-time restore | D1 Time Travel: 7 days on Workers Free | £0 |
| Longer-term backups | Nightly cron exports every table (personal fields stay encrypted) to R2, keeping 35 daily and 12 monthly copies [Proposed] | Within the R2 free tier |
| MWT's own copy | The administrator can download a full CSV export at any time, and is reminded monthly | £0 |
| Restore test | Quarterly: restore last night's export into a scratch database and run the checks (row counts, audit chain, claim totals). Every 6 months, and before any real data, the test is run by an independent MWT key custodian using the sealed keys, without the founder's help (`docs/mvp/MILESTONE-1.md` §4.3a) | Volunteer time |
| Monitoring | Workers Logs and Traces (diagnostics, 7 days), Analytics Engine (per-charity metrics) and authoritative `job_run` and `alert` records in D1. An in-platform alert job raises GitHub issues for platform staff and in-app banners for charities (`docs/mvp/OBSERVABILITY.md`). Overdue backups or a broken audit chain show on the administrator's home page | £0 |
| Error reporting | Built-in Workers Logs, plus a small front-end error reporter to the platform's own endpoint (Milestone 2). Sentry (P36) is deferred: only on a measured need, with approval as a new sub-processor (`docs/mvp/OBSERVABILITY.md` §9) | £0 |
| Incidents | A runbook covers restore from Time Travel, restore from an R2 export, and rotating keys and secrets. Recovery time target: 2 working days | |

## 8. Deployment and operating costs

**Cash costs (US$ prices converted at £0.80, assumption A26):**

| Item | MWT MVP | Basis |
|---|---|---|
| Cloudflare Workers | £0 (Free), or £48 a year if Workers Paid is needed for imports | P34; P1 |
| Cloudflare D1 | £0 within the Free plan | D1 pricing page (§10) |
| Cloudflare R2 (backups) | £0 within the 10 GB-month free tier | R2 pricing page (§10) |
| Sign-in | £0 with Google sign-in through MWT's existing Workspace. Cloudflare Access free plan [verify user limit] | |
| Email | £0: none needed in the MVP | |
| Domain or subdomain for the platform | £0 in Milestone 1 (free `workers.dev` address). About £50 a year (A44, assumed) if the pilot needs one, only with approval | |
| **Total cash** | **£0 in Milestone 1.** At most about £50 to £100 a year in the pilot, and only if a domain or Workers Paid is approved | |

**No additional paid service** (monitoring, email, AI, R2 beyond the free tier, or any add-on) is introduced without the founder's written approval, and, for anything that would process MWT's data, MWT's trustees' approval too (`docs/mvp/MILESTONE-1.md` §1.7).

This is lower than the commercial model's bootstrap figure (£194; `docs/COMMERCIAL-VIABILITY.md` §13). That figure assumed Neon and Postmark Basic. This proposal uses D1 and no email.

**Founder's voluntary time, estimated, at the model's rates:**
- **Building the MVP:** about 85 working days (`docs/mvp/BACKLOG.md`), about 640 hours, worth about £29k at A30. That is less than the model's 1,518 bootstrap engineering hours, because the MVP leaves out multi-charity onboarding, billing and the AI work the model's MVP included. The model is unchanged; this note reconciles the two.
- **Running it for MWT:** about 4 hours a month for updates, backup checks and quarterly restore tests, plus about 8 hours a year of MWT support (A13). That is about 56 hours a year, worth about £2.5k.

**MWT volunteers' time:** onboarding about 10 hours (A12). After that, the time per claim is what the MVP should reduce, and it is measured (`docs/mvp/PRD.md` §1).

**When other charities join**, costs move to the commercial model's Costs sheet: about £1,623 a year of fixed infrastructure, plus per-charity costs, insurance and paid labour (`docs/COMMERCIAL-VIABILITY.md` §13). Moving from D1 Free to Workers Paid (US$5 a month) is the first cost step.

## 9. Architecture decisions for the owner

The Milestone 1 decision register, which says who approves each decision (founder, MWT trustees, or specialist advice), is in `docs/mvp/MILESTONE-1.md` §6.

| # | Decision | Proposed default | Alternative |
|---|---|---|---|
| 1 | Database | **Cloudflare D1** with an EU jurisdiction: same provider as the website, free, Time Travel; one tenant-aware database, with other options kept open (`docs/mvp/MILESTONE-1.md` §1.8) | Neon Postgres (P35): row-level security and standard Postgres, but another provider and a 6-hour restore window on the free plan |
| 2 | Sign-in | **Google OpenID Connect** limited to MWT's Workspace domain: no new provider; reuses the existing OAuth pattern | Cloudflare Access: less code, but its free-plan user limit is unverified |
| 3 | Repository | **A new private repository for the platform**, owned per the IP decision (`docs/PRODUCT-STRATEGY.md` §6b) | Build inside this repository: faster to start, but it mixes MWT's site with the reusable platform |
| 4 | Libraries | **None at runtime** in the MVP. Development tools only: TypeScript, Wrangler and the test runner | A small router or templating library, approved case by case |
| 5 | Schedule output | **Rows to paste into HMRC's `.ods` template** (today's process) | Generate the `.ods` file directly; needs a library and testing against HMRC's template |
| 6 | Telemetry and observability | **Cloudflare native, three layers:** authoritative records in D1 (never sampled), per-charity metrics in Analytics Engine, diagnostics in Workers Logs and Traces; alerts from an in-platform job via GitHub issues and in-app banners; no personal data in telemetry. Full record: `docs/mvp/OBSERVABILITY.md` | OpenTelemetry export to Grafana Cloud or Sentry: longer retention and richer tools, but a new sub-processor; deferred to a measured need |
| 7 | Testing | **Vitest** (unit in Node; integration in the Workers runtime with a local D1 through Cloudflare's Vitest plugin), **Istanbul** coverage (V8 isn't supported in the Workers runtime), **Playwright** with **axe** against `wrangler dev`, two synthetic tenants, a cost-conscious CI with path filters and a nightly full run. No React Testing Library (no React in the platform). Full record: `docs/mvp/TESTING.md`; two-person plan: `docs/mvp/EXECUTION-PLAN.md` | `node:test` with `node:sqlite` (fewer tools, but SQLite in Node isn't D1); Jest (no Workers-runtime integration) |

**Engineering baseline (proposed, 3 December 2026):** `docs/mvp/ENGINEERING-BASELINE.md` reviews the stack and proposes ADR-001 to ADR-016. If approved, it supersedes row 4 (Next.js, React, the OpenNext adapter and Drizzle at runtime) and amends row 7 (React Testing Library; V8 coverage for Node and jsdom tests).

## 10. Sources

- Cloudflare Workers pricing: <https://developers.cloudflare.com/workers/platform/pricing/>
- Cloudflare D1 pricing: <https://developers.cloudflare.com/d1/platform/pricing/>
- Cloudflare D1 limits: <https://developers.cloudflare.com/d1/platform/limits/>
- Cloudflare D1 Time Travel: <https://developers.cloudflare.com/d1/reference/time-travel/>
- Cloudflare D1 data location: <https://developers.cloudflare.com/d1/configuration/data-location/>
- Cloudflare R2 pricing: <https://developers.cloudflare.com/r2/pricing/>
- Neon pricing: <https://neon.com/pricing>
- Pricing register IDs (P1, P34 to P36): `docs/NONPROFIT-PRICING.md`
- Observability sources: `docs/mvp/OBSERVABILITY.md` §12
