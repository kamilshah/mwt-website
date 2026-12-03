# Technology decision: telemetry and observability

Part of the MVP specification (`docs/mvp/README.md`). This is a decision in the technology decision record (`docs/mvp/ARCHITECTURE.md` §9, decision 6).

**Status:** proposed for the owner's approval, 3 December 2026. Nothing here is built yet. Provider facts were read on the providers' pages on 3 December 2026 (§12). Anything not confirmed is marked **[unverified]**.

## 1. Decision in one paragraph

Use three layers, kept separate.
- **Authoritative records in D1:** the audit log, job runs, claim and payment states, the AI usage ledger and the fee ledger. They are written in the same transaction as the change they record. They are **never sampled** and are backed up.
- **Operational metrics in Workers Analytics Engine,** indexed by charity, for dashboards and trends. They are approximate.
- **Diagnostic telemetry in Workers Logs and Workers Traces,** sampled when needed and kept for 7 days, for platform staff to debug with.

**Alerts** are evaluated by a scheduled job inside the platform. They are delivered with no new paid service:
- in-app banners for charity administrators
- a GitHub issue, which GitHub emails, for platform staff

**Not added now:**
- No Sentry, Grafana Cloud or OpenTelemetry export. Each is a documented upgrade path, adopted only on a measured need and with approval (§9).
- No personal data, Gift Aid declaration content, credentials or free text from users ever goes into telemetry.

## 2. Principles

1. **Telemetry is not a record.**
   - Gift Aid declarations, donations, claims, payments, fees and AI charges are records. They live in D1 and are covered by HMRC retention and backups.
   - Logs, traces and metrics can be sampled, dropped or expire without any loss of business data.
   - A dashboard figure that matters financially is always calculated from D1, not from telemetry.
2. **Business events are written first, telemetry second.**
   - A business event (a claim approved, a payment recorded, an import finished, an AI call charged) is written to D1 in the same batch as the state change.
   - Telemetry about it is emitted afterwards. Sampling or a full log allowance can never lose the event itself.
3. **Allow-list, not block-list.**
   - Telemetry goes through one small module that accepts only declared fields with declared types.
   - Anything else is dropped. Free-text error messages are replaced by error codes.
4. **Tenant context everywhere, from the session only.**
   - The charity comes from the signed-in user's membership, as in `docs/mvp/MILESTONE-1.md` §1.8, never from the request.
5. **No new processors without approval.**
   - Cloudflare is already the platform's processor.
   - Any other telemetry service is a new sub-processor. It needs the founder's approval, and MWT trustees' approval if it could receive MWT's data (`docs/mvp/MILESTONE-1.md` §1.7, §6).

## 3. The telemetry envelope

Every log line, trace attribute set and metric data point carries:

| Field | Example | Rule |
|---|---|---|
| `env` | `staging`, `production` | From configuration |
| `service` | `app`, `cron`, `import` | Fixed per entry point |
| `release` | Git commit short SHA | Set at build |
| `request_id` | Random 128-bit ID | Generated at the edge for each request; returned in an `X-Request-Id` response header so a user can quote it to support |
| `correlation_id` | The `request_id` of the request that started a job, or the job run ID | Propagated to imports, scheduled jobs and outbound calls |
| `cf_ray` | Cloudflare's ray ID | Links to Cloudflare's own request data |
| `tenant` | The charity's random `id`, or `platform` | **Opaque ID only.** No charity name, user name or email |
| `actor_type` | `user`, `system`, `operator`, `ai` | The role is allowed; the user's identity is not (that is in the audit log) |
| `route` | `POST /claims/:id/approve` | The route **template**, never the real URL or query string |
| `event` | `claim.approved`, `import.failed` | From a fixed list in code |
| `outcome`, `error_code`, `duration_ms` | `error`, `D1_CONSTRAINT`, `48` | Codes from a fixed list; no exception messages |

**Never in telemetry:**
- names, emails, addresses, postcodes, phone numbers, bank or PayPal references
- declaration content
- individual donation amounts
- request or response bodies
- cookies, tokens, keys or the OAuth `code`
- CSV contents, SQL text with values, AI prompts or responses

Aggregates (counts and totals per charity per day) are allowed in metrics. Per-donor figures are not.

**Enforced by tests:**
- A synthetic sentinel value in every personal field is pushed through each route and job. The test fails if it appears in any captured log, trace attribute or Analytics Engine write.
- Unknown fields in the telemetry module are rejected.
- The privacy scanner already runs on the code.

## 4. Evaluation by area

| # | Area | Recommendation | Why | When |
|---|---|---|---|---|
| 1 | **Structured logging** | Workers Logs, with JSON lines from the telemetry module. Invocation logs on | Built in, queryable by field, no new processor. Ingestion counts towards the account's observability allowance (§7) | Milestone 1 |
| 2 | **Application performance (APM)** | Workers metrics (requests, errors, CPU time) plus `duration_ms` per route in Analytics Engine | The CPU-time percentiles also feed the Workers Paid trigger T1 (`docs/mvp/MILESTONE-1.md` §1.7) | Milestone 1 (built-in), route timings in Milestone 2 |
| 3 | **Distributed tracing** | Workers Traces with automatic instrumentation of handlers, `fetch` and bindings. 100% on staging. In production, sample only if volume requires | Free of code changes. Cloudflare describes automatic tracing as **early beta**, so the platform doesn't depend on it; `request_id` in logs is the fallback | Staging in Milestone 1; production at pilot |
| 4 | **Infrastructure and runtime metrics** | Cloudflare's Workers and D1 dashboards. A daily job records D1 size, rows read and written, and requests against the free limits | Feeds the cost triggers T1 to T6 | Milestone 1 (dashboards); daily usage record at pilot |
| 5 | **Front-end error monitoring** | No SDK. A tiny script reports `window.onerror` and Content-Security-Policy violations to the platform's own endpoint: error type, file, line, route template and release, **no message text** | Pages are server-rendered with little JavaScript. An SDK adds a processor and size | Milestone 2, when forms gain JavaScript |
| 6 | **Database monitoring** | D1 metrics in the dashboard. Each query wrapper records `rows_read` and duration from D1's result metadata. Slow queries (over 100 ms) go to logs | Catches missing indexes before they hit the read limit (T3) | Milestone 1 (wrapper), alerts at pilot |
| 7 | **Background jobs** | A `job_run` table in D1: job, tenant, start, finish, status, attempts, items processed, error code. Each scheduled job writes a heartbeat | Authoritative, so a failed or missing run is never sampled away | Milestone 1 (audit-chain check is the first job) |
| 8 | **Gift Aid business process** | Calculated from D1 records, not telemetry, by the alert job (§6) and the home page panels (PRD W5) | Financial and compliance figures need exact numbers | Milestones 3 and 4 |
| 9 | **AI usage and cost per charity** | An `ai_usage` ledger in D1, written before an AI result is returned. It holds charity, feature, model, input and output tokens, and cost in pence from a versioned price table. Budgets are checked **before** each call. No prompt or response is stored in telemetry | AI is charity-paid (`docs/COMMERCIAL-VIABILITY.md` §5.2), so usage is a financial record, not telemetry. Cloudflare AI Gateway is optional, and only with body logging off | With the first AI feature (BACKLOG A-items) |
| 10 | **Dashboards** | **Platform staff:** Cloudflare's dashboards plus an in-app operator page with aggregates across charities. **Charity administrators:** an in-app "Operations" page showing only their charity (§5) | No Grafana needed. Charities never get access to Cloudflare or any telemetry tool | Operator page at pilot; charity page with the second charity |
| 11 | **Alerting and incidents** | The in-platform alert job; GitHub issues for platform staff; in-app banners for charities. Runbook with severities (§6) | £0 and no new processor. Email to charities waits for an email provider (BACKLOG M8) | Milestone 1 (dead-man check), rules grow per milestone |

**Analytics Engine** stores up to 20 numbers, 20 text values and one index per data point. Data is kept for three months, and up to 250 data points can be written per request. The index is the charity ID, so every query is per charity. Cloudflare says it doesn't currently bill for Analytics Engine, and has published prices for when it does. Its figures are treated as approximate and never used for money.

## 5. Dashboards and tenant isolation

**Platform staff (operator)**
- Cross-charity views of errors, latency, job health, alert history, usage against free limits, and AI spend by charity.
- These views hold no donor data. They show charity IDs and charity names from the `charity` table.
- Donor data still needs a time-limited grant from the charity (`docs/mvp/MILESTONE-1.md` M1-6).

**Charity administrators**
- An "Operations" page showing their charity's import and job history, failed jobs, claim pipeline delays, and AI usage against budget.
- Served by the platform with the same permission matrix, as a new action that only `admin` holds.
- The charity ID comes from the session.
- Analytics Engine queries are built on the server with the charity index fixed from the session, never from a request parameter.

**Tests (part of the isolation suite):**
- A charity A administrator never sees B's jobs, alerts, usage or metrics.
- A user who isn't an administrator gets 403.
- Changing any ID in the request has no effect on whose data is shown.

## 6. Essential signals, alert thresholds and escalation

**Severities:**
- **P1, act now:** data integrity or security. Platform staff are told at once.
- **P2, next working day:** service degraded.
- **P3, informational:** shown to the charity administrator or in a weekly review.

| Signal | Source | Threshold | Severity | Who |
|---|---|---|---|---|
| Audit chain verification fails | `job_run`, audit verifier | Any failure | P1 | Operator and deputy at once. Tell the charity's administrator the same day |
| Cross-tenant isolation test fails in CI or production | CI, alert job | Any | P1, treated as a security incident | Operator; the charity's trustees if data was exposed |
| Suspected personal data in telemetry | Privacy test, manual report | Any | P1 | Operator. Purge the affected logs where possible. The controller's data protection lead assesses ICO reporting (72 hours from awareness) |
| Nightly backup missing or failed (MVP-18) | `job_run` | Last success older than 36 hours | P1 | Operator |
| A scheduled job didn't run (dead-man check) | `job_run` heartbeat | No run within 2 × its interval | P2 (P1 for backups and the audit check) | Operator |
| Job failures | `job_run` | Same job fails 2 runs in a row, or more than 3 failures in 24 hours | P2 | Operator; the charity administrator sees it on Operations |
| Delayed processing | `job_run`, import batches | An import or job running more than 15 minutes, or queued work older than 1 hour | P2 | Operator |
| Error rate | Workers metrics, Analytics Engine | 5xx above 2% of requests over 15 minutes (minimum 50 requests) | P2 | Operator |
| Latency | Analytics Engine | Median page time above 1 second, or 95th percentile above 3 seconds, for 1 hour | P3 | Operator weekly review |
| Free-plan limits | Daily usage record | Any T1 to T6 threshold (`docs/mvp/MILESTONE-1.md` §1.7); observability ingestion above 60% of the daily free allowance | P3 | Operator, who decides on sampling or the founder's approval for a paid plan |
| Claim approved but not marked submitted | D1 claims | Over 14 days [proposed] | P3 | Charity administrator |
| Submitted claim, no HMRC payment | D1 claims and payments | Over 4 weeks after an online claim (HMRC's stated time) | P3; P2 at 8 weeks | Charity administrator; operator at 8 weeks |
| HMRC payment doesn't match the claim | Reconciliation (MVP-16) | Any difference | P3 | Charity approver |
| HMRC integration failure (only once direct submission exists, BACKLOG C9) | Submission log | Any rejected submission; gateway errors on 3 attempts; no response within the expected polling window | P2 | Operator and the charity administrator |
| Claim deadline approaching | D1 (R9) | Claimable value with a deadline within 3 months | P3 | Charity administrator (home page panel, PRD W5) |
| AI budget | `ai_usage` ledger | 50% and 80% of the charity's monthly budget: warning. 100%: AI features for that charity are **blocked** until an administrator raises the budget | P3 (warnings), P2 (blocked) | Charity administrator; operator sees all |
| AI provider errors | Analytics Engine | More than 10% of AI calls failing in 1 hour | P2 | Operator |

**Escalation:**
- **P1:** a GitHub issue labelled `P1` (GitHub emails the assignees), plus a banner for operators.
  - If not acknowledged in 4 hours, the deputy operator takes over.
  - Personal data incidents follow MWT's breach runbook (`docs/mvp/MILESTONE-1.md` §4.7).
- **P2:** a GitHub issue, reviewed the next working day.
- **P3:** in-app only, plus the weekly review.
- **No on-call rota** (PRD N2: office hours). This is stated in each charity's agreement.

**How the alert job works:**
- A single scheduled handler runs every 15 minutes, sharing one of the 5 free cron triggers.
- It reads `job_run`, claims and usage, writes `alert` rows to D1, and de-duplicates open alerts.
- For P1 and P2 it calls GitHub's API with a token scoped to issues on the platform repository only. Issue text holds alert codes and charity IDs, never personal data.
- **A missing alert job must also be noticed.** A scheduled GitHub Actions workflow calls an authenticated `/health` endpoint every hour. It opens an issue if the endpoint fails or reports the alert job as stale.
- The `/health` endpoint returns only status codes and timestamps.

## 7. Sampling, retention and cost controls

**Sampling:**
- Logs and traces start at 100%, because volumes are small (§8).
- If observability ingestion passes 60% of the free daily allowance, sample successful read-only requests first (for example 10%).
- Errors, writes, sign-ins and job runs stay at 100%.
- Cloudflare's sampling is head-based (decided at the start of a request). Where an error must always be counted, it is also written to Analytics Engine or `job_run`, which aren't sampled.

**Size limits:**
- At most 5 log events per request and 2 KB each.
- No bodies.
- Invocation logs stay on.

**Free-plan behaviour:**
- On the Free plan, Cloudflare stops ingesting logs and traces once the daily allowance (0.5 GB) is used, until 00:00 UTC.
- That loses diagnostics only, never records (principle 1).

| Data | Where | Retention | Notes |
|---|---|---|---|
| Logs and traces | Workers Logs and Traces | 7 days (Cloudflare default) | Platform staff only |
| Operational metrics | Analytics Engine | 3 months (Cloudflare fixed) | Aggregates only |
| Job runs and alerts | D1 | 13 months, then summarised per month | Operational records |
| Audit events | D1 | With HMRC record retention (`docs/mvp/PRD.md` N7) | Authoritative |
| AI usage and fee ledgers | D1 | As financial records: at least 6 years [Treasurer confirms] | Authoritative |
| GitHub alert issues | GitHub | Indefinite, so they must hold no personal data | Codes and IDs only |

## 8. Estimated costs

**Assumptions [proposed; measure in the pilot]:**
- Back office only: 5 active users and about 300 requests a day per charity.
- About 2 KB of logs and 2.5 KB of traces per request at 100% sampling. That is about 1.4 MB a day per charity.
- Scenario B adds public donation and declaration pages on the platform, at about 5,000 requests a day per charity, with successful page views sampled at 10%.
- Prices are converted at £0.80 per US$ (assumption A26).

| | 1 charity (MWT) | 10 charities | 100 charities |
|---|---|---|---|
| Telemetry ingested a day | About 1.4 MB | About 14 MB | About 140 MB (A); about 370 MB (B) |
| Cloudflare plan | Free | Free | Workers Paid is needed anyway for B, or for CPU limits; counted in platform costs, not here |
| Observability allowance | Within the Free 0.5 GB a day | Within Free | (A) within Free; (B) within Paid's 50 GB a month included (about 11 GB) |
| Analytics Engine | £0 (not currently billed) | £0 | £0 now; if billing starts, (B) about 15 million writes a month, about US$1.25 a month over the included 10 million, about £12 a year |
| Sentry, Grafana Cloud | Not used | Not used | Optional: Sentry Team about US$26 a month (about £250 a year) only if front-end errors outgrow the built-in reporter |
| **Cash for observability** | **£0** | **£0** | **£0 to £12 a year**, or about £260 with optional Sentry |
| Founder or operator time | About 1 hour a month reviewing alerts | About 2 hours a month | About 1 day a month; part of the support estimate (A13) |

Observability adds almost no cash cost at any size. The real cost is people's time responding to alerts, which is why thresholds favour few, actionable alerts.

## 9. Alternatives considered

| Option | Verdict |
|---|---|
| **Cloudflare native: Workers Logs, Traces, Analytics Engine, dashboards** | **Recommended.** No new processor, £0 at MWT's scale, tenant context in fields we control |
| **OpenTelemetry export** to an external backend over HTTP and JSON (Cloudflare lists Grafana Cloud, Sentry, Honeycomb, Datadog, New Relic and others) | **Deferred.** Adopt only if 7-day retention or Cloudflare's query tools aren't enough. Configuration only, no code change, because the envelope fields are already set. Export costs aren't stated on Cloudflare's page **[unverified]** |
| **Sentry** (Developer plan free: 1 user, about 5,000 errors a month; Team about US$26 a month) **[pricing read from secondary sources; confirm]** | **Deferred.** Useful when front-end JavaScript grows. Needs its EU data region [confirm], scrubbing set to our allow-list, a processing agreement and MWT trustees' approval as a sub-processor |
| **Grafana Cloud** (Free: 50 GB of logs and 50 GB of traces a month, 10,000 metric series, 14-day retention, 10 dashboards) | **Deferred.** Only for longer retention or cross-source dashboards. Same approval conditions as Sentry. In-app dashboards cover the tenant views, which Grafana couldn't safely share with charities anyway |
| **Exporting logs to R2** for long-term storage | **Not needed.** Records that need long retention already live in D1 |
| **Self-hosted stack** (Prometheus, Loki and similar on a server) | **Rejected:** a server to patch and run, for no gain at this size |

## 10. Security and data residency

**Where telemetry is stored:**
- Cloudflare says Workers Logs and Traces are stored in its core data centres worldwide, unless the account has a Customer Metadata Boundary configured. That boundary is part of Cloudflare's data localisation offering, which isn't on our plans [check availability before relying on it].
- Analytics Engine's storage location isn't stated **[unverified]**.
- **This is why telemetry must hold no personal data.** The `eu` jurisdiction protects records in D1, not telemetry. The DPIA records that telemetry contains only opaque charity IDs, codes and aggregates (`docs/mvp/MILESTONE-1.md` §1.2, D3).

**Who can see it:**
- Cloudflare dashboard access is limited to the operator and the deputy operator (`docs/mvp/MILESTONE-1.md` §4.3a). CI tokens have no access to observability.
- Charities see operational information only through the platform's own authorised pages.

**Secrets:**
- The GitHub token used for alert issues is a Worker secret, limited to issues on one repository.
- The `/health` endpoint needs a separate token held as a GitHub Actions secret.

**Deleting data:**
- Telemetry holds no personal data, so a donor's erasure request (where allowed alongside HMRC's retention rules) never needs a log search.
- If a leak is found, affected logs expire within 7 days, and the cause is fixed and tested.

**Separation from records:** telemetry is never used as evidence for HMRC, for fees or for a charity's accounts. Those come from D1 and its backups.

## 11. Milestone 1 versus later

**Milestone 1** (folded into existing PRs; about 1 day of the indicative Milestone 1 estimate; see `docs/mvp/MILESTONE-1.md` §3):
- **M1-1:**
  - the telemetry module with the envelope and allow-list
  - `request_id` and the `X-Request-Id` header
  - Workers Logs on, with structured JSON
  - the sentinel-value privacy test for logs
- **M1-2:** Workers Logs and Traces turned on for staging at 100%.
- **M1-3:** the query wrapper records duration and rows read.
- **M1-4:**
  - the `job_run` table, written by the daily audit-chain check
  - the in-platform alert job with the first rules (audit chain, job failure, missing run)
  - GitHub issue alerts
  - the hourly external `/health` check
  - the incident runbook with severities

**Deferred, each with its trigger:**
- **Milestone 2:** Analytics Engine with per-charity route metrics, the front-end error reporter, the import job alerts, and the daily usage record against T1 to T6.
- **Milestones 3 and 4:** Gift Aid process alerts (claims not submitted, overdue HMRC payments, reconciliation differences, deadlines).
- **MVP-18:** the backup alerts.
- **Pilot:** the operator Operations page; production tracing settings.
- **Second charity (BACKLOG C1, C6):** the charity Operations page and its isolation tests.
- **First AI feature:** the `ai_usage` ledger, price table, budgets and AI alerts.
- **Direct HMRC submission (C9):** HMRC integration monitoring.
- **Only on a measured need, with approval:** OpenTelemetry export, Sentry or Grafana Cloud.

## 12. Sources

- Cloudflare Observability pricing (from 1 December 2026): <https://developers.cloudflare.com/observability/pricing/>
- Cloudflare Workers Logs: <https://developers.cloudflare.com/workers/observability/logs/workers-logs/>
- Cloudflare Workers Traces: <https://developers.cloudflare.com/workers/observability/traces/>
- Cloudflare OpenTelemetry export: <https://developers.cloudflare.com/workers/observability/exporting-opentelemetry-data/>
- Cloudflare Workers Analytics Engine limits: <https://developers.cloudflare.com/analytics/analytics-engine/limits/>
- Cloudflare Workers Analytics Engine pricing: <https://developers.cloudflare.com/analytics/analytics-engine/pricing/>
- Cloudflare AI Gateway pricing: <https://developers.cloudflare.com/ai-gateway/reference/pricing/>
- Sentry pricing: <https://sentry.io/pricing/>
- Grafana Cloud free tier: <https://grafana.com/products/cloud/free-tier/>
- HMRC, how to claim (payment timing): <https://www.gov.uk/claim-gift-aid/how-to-claim>
