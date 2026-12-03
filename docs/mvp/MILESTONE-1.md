# Milestone 1 plan: Foundations (MVP-01 to MVP-05)

Status: **plan for the owner's approval**. No application code, repository, cloud account or database is created until the decisions in §6 are approved.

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
| Cron triggers | **5 per account** | 1,000 | The MVP needs 2 or 3 (audit check, deadlines, backup) |
| Environment variables and secrets | 64 per Worker, 5 KB each | 128 | Enough for keys and settings |
| D1 storage | 500 MB per database, 5 GB in total, 10 databases | 10 GB per database | MWT's data is far smaller [MWT volumes TBD] |
| D1 reads and writes | 5 million rows read and 100,000 rows written a day | 25 billion read and 50 million written a month included | Enough. A full import of a few thousand rows is well under the daily write limit |
| D1 transactions | A `batch()` of statements runs as one SQLite transaction: if any statement fails, none take effect. Interactive `BEGIN` and `COMMIT` aren't used | Same | The audit event and the change it records go in one batch (§4.4) |
| D1 Time Travel | Restore to any minute in the **last 7 days** | 30 days | Covers mistakes and failed migrations, but not long-term backups |
| D1 export | `wrangler d1 export` or the REST export API produce a SQL dump. **The database can't serve queries while an export runs**, and the export must be polled or it cancels | Same | Run backups at night. Fine for MWT's size |
| R2 | 10 GB-month storage, 1 million Class A and 10 million Class B operations a month, no egress charge | Pay as you go (P3) | Only needed for long-term backups. **Deferred to MVP-18**; not used in Milestone 1 |

**Conclusion:** the Free plan covers Milestone 1 and probably the whole MWT pilot. The first likely paid step is Workers Paid (US$5 a month, about £48 a year), if 10 ms of CPU is too tight for imports.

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
| Sentry or other error reporting | **Don't add** | Built-in Workers logs are enough, and avoid a processor that could receive personal data |
| Email provider | **Don't add** | Sign-in through Google needs no email. Invitations are shown to the administrator as a link to pass on |
| Lint toolchain (ESLint and plugins) | **Don't add yet** | `tsc --strict`, tests and the privacy scan catch what matters; avoids about 100 transitive packages. Revisit if code review needs it |
| Test framework (Vitest or Jest) | **Don't add** | Node's built-in `node:test` runs TypeScript directly (as this repository does), and `node:sqlite` tests the SQL. Node 22 marks `node:sqlite` experimental, so it is used in tests only, with Node pinned in CI |
| Full Gift Aid data model | **Build each table in the milestone that uses it** | Milestone 1 creates only the charity, user, membership, invitation, session, audit and access-grant tables |
| AI review and agent workflows, Lighthouse, Playwright | **Don't copy** from this repository | They cost API money and CI minutes, and none is needed for a back-office app at this stage |
| Production environment | **Not created** in Milestone 1 | Production waits for explicit approval and G5 (`docs/mvp/BACKLOG.md` §1) |

### 1.6 Cheapest viable alternatives compared

| Option | Cash cost a year | Meets the security and audit requirements? | Fit with the community and multi-charity direction | Verdict |
|---|---|---|---|---|
| **1. Proposed: Workers, D1 (EU) and Google sign-in, no custom domain** | **£0** (Free plans), or about £48 if Workers Paid is needed | Yes: database constraints, transactions, server-side roles, an append-only HMAC-chained audit log, field encryption | Yes: `charity_id` throughout; a separate D1 database per charity later | **Recommended** |
| 2. Extend the existing Google Sheet and Apps Script | £0 | **No.** Anyone with edit access can change any cell, including an "audit" tab. There are no constraints to stop double claiming, and four-eyes can't be enforced | No: it can't serve other charities | Cheapest, but fails PRD R10, R12 and A1 |
| 3. A desktop app with a local database on the Treasurer's computer | £0 | Partly. It is single-user, backups depend on one person, and losing the device is a risk | No | Rejected |
| 4. Workers with Neon Postgres (P35) | £0 | Yes; adds row-level security | Yes | Adds a second provider; its free plan's restore window is 6 hours, against D1's 7 days. Keep as the fallback |
| 5. Add the platform to the existing MWT website project (Pages Functions) | £0 | Yes | No: it mixes MWT's production site with the platform and its IP (`docs/PRODUCT-STRATEGY.md` §6b) | Rejected: it would change MWT's production project |
| 6. A small rented server with its own database | A monthly fee [not priced] plus operating-system patching | Possible | Possible | Rejected: more cost and more volunteer maintenance time |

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
| Dependencies | Decisions D1 to D5 |
| Acceptance criteria | Repository exists, with branch protection on `main`. Staging D1 shows jurisdiction `eu`. OAuth client restricted to the staging redirect URL. A Cloudflare API token limited to Workers scripts and D1 for that account, stored as a GitHub environment secret for staging only |
| Security | The platform account is separate from MWT's website account. Least-privilege token. Multi-factor sign-in on GitHub, Cloudflare and Google Cloud for everyone with access |
| Effort | 0.5 day (owner and founder) |
| Ongoing cost | £0 |

### M1-1. Repository skeleton and CI (MVP-01, part 1)

| | |
|---|---|
| Purpose | A Worker that answers a health page with security headers, plus CI. No database, no deploy |
| Files | Planned, in the platform repository: `package.json`, `package-lock.json`, `tsconfig.json`, `wrangler.toml` (no bindings yet), `src/index.ts`, `src/http/headers.ts`, `src/http/router.ts` (a few lines; no library), `scripts/privacy-scan.mjs`, `scripts/lib/privacy-patterns.mjs`, `tests/unit/headers.test.ts`, `tests/scripts/dependencies.test.mjs`, `.github/workflows/ci.yml`, `.github/dependabot.yml`, `AGENTS.md`, `README.md`, `SECURITY.md`, `docs/` (a copy of the MVP spec) |
| Dependencies | **Development only, exact versions:** `typescript`, `wrangler`, `@cloudflare/workers-types` (types). No runtime dependencies |
| Acceptance criteria | `npm run check` passes locally and in CI in under 3 minutes. Every response carries CSP (`default-src 'none'` plus what pages need), HSTS, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` and `Cache-Control: no-store`. Unknown routes return 404 |
| Tests | Headers on every route; 404 handling; privacy scan of `src/`, `tests/`, `docs/`; exact pins and SHA-pinned actions |
| Security | CI has read-only `contents` permission and no secrets. Actions pinned by SHA. Monthly Dependabot |
| Effort | 1.5 days |
| Ongoing cost | £0. CI is about 2 minutes per push [check the private repository's included Actions minutes]. Dependency updates about 1 hour a month |

### M1-2. Staging deployment (MVP-01, part 2)

| | |
|---|---|
| Purpose | Deploy the skeleton to staging on `workers.dev`, by manual dispatch only |
| Files | Planned, in the platform repository: `.github/workflows/deploy-staging.yml` (`workflow_dispatch`, `staging` environment), `wrangler.toml` (staging environment, D1 binding), `docs/runbooks/deploy.md` |
| Dependencies | M1-0, M1-1 |
| Acceptance criteria | A manual run deploys to the staging `workers.dev` address, and the health page returns 200 with the headers above. **No production environment exists in the configuration.** Deployment is never automatic |
| Tests | A post-deploy smoke check in the workflow (curl the health page, check the headers) |
| Security | The token is scoped to staging. The workflow can only target `staging`. Staging holds synthetic data only |
| Effort | 1 day |
| Ongoing cost | £0 |

### M1-3. Database foundations and synthetic data (MVP-02, foundation tables only)

| | |
|---|---|
| Purpose | Migrations, a data-access layer that requires a `charity_id`, and a synthetic data generator |
| Files | Planned, in the platform repository: `migrations/0001_foundation.sql` (tables: `charity`, `app_user`, `membership`, `invitation`, `session`, `audit_event`, `access_grant`), `src/db/client.ts` (a small interface over D1's `prepare`, `bind` and `batch`), `src/db/charity.ts`, `src/db/users.ts`, `tests/helpers/sqlite-d1.ts` (the same interface on `node:sqlite`, with atomic batches), `tests/helpers/synthetic.ts` (seeded generator: fictional names, `ZZ99` pseudo-postcodes assembled at runtime, `example.invalid` emails, all assembled at runtime so the privacy scanner never sees a literal postcode or email), `tests/unit/db.test.ts`, `scripts/seed-staging.mjs` |
| Dependencies | M1-1 |
| Acceptance criteria | Migrations apply cleanly to an empty database, and again with no change. Every data-access function takes `charityId` and adds it to the query. A read for charity A never returns charity B's rows. Roles are limited to `admin`, `approver`, `volunteer` and `viewer` by a `CHECK` constraint. Staging is seeded with "Example Charity" and synthetic users only |
| Tests | Migrations; constraints (unique membership, role check); a cross-charity isolation test; a test that fails if any SQL string is built by concatenating variables (all values are bound parameters); a check that the synthetic generator emits no literal postcode pattern into files |
| Security | Parameterised SQL only. No personal data in the seed. Times stored in UTC |
| Effort | 2 days |
| Ongoing cost | £0 |

### M1-4. Tamper-evident audit log (MVP-03)

| | |
|---|---|
| Purpose | Every change writes an audit event in the same D1 batch. Events form a per-charity chain that can't be quietly edited |
| Files | Planned, in the platform repository: `src/audit/event.ts`, `src/audit/chain.ts`, `src/audit/verify.ts`, `migrations/0002_audit_guards.sql` (triggers that abort `UPDATE` and `DELETE` on `audit_event`), `src/cron.ts` (daily check), `tests/unit/audit.test.ts` |
| Design | Per-charity sequence number, unique (`charity_id`, `seq`), so two writers can't fork the chain: the second fails and retries. Each event's `mac` is HMAC-SHA256 over the event's canonical JSON plus the previous `mac`, using `AUDIT_KEY` (a Worker secret). Someone with database access but not the key can't rewrite history undetected. Only field names are stored for personal fields, never values. The daily check verifies the events added since the last checkpoint, in chunks within the 10 ms limit |
| Dependencies | M1-3 |
| Acceptance criteria | A change and its audit event commit together, or neither does. Updating or deleting an event fails. Altering any stored event, or removing one from the middle, is reported by the verifier, with the first bad sequence number. Concurrent writes produce a single unbroken chain. A synthetic sentinel value placed in a personal field never appears in `audit_event` |
| Tests | All of the above, plus a check on staging D1 that triggers behave as in `node:sqlite` |
| Security | `AUDIT_KEY` is generated offline, stored as a secret, and included in key recovery (M1-8). The verifier's result is shown to administrators (later, on the home page) |
| Effort | 2.5 days |
| Ongoing cost | £0. Uses 1 of the 5 free cron triggers |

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
| Effort | 3 days |
| Ongoing cost | £0 (Google OAuth client is free) |

### M1-6. Roles, server-side authorisation, CSRF protection and operator separation (MVP-04, part 2)

| | |
|---|---|
| Purpose | One place decides what each role may do. Forms are protected against cross-site requests. The founder's operator access is separate and audited |
| Files | Planned, in the platform repository: `src/auth/permissions.ts` (the matrix from `docs/mvp/PRD.md` §3), `src/auth/authorize.ts`, `src/http/csrf.ts`, `src/routes/admin-users.ts` (list users, invite, change role, revoke), `src/routes/access-grants.ts`, `src/ui/layout.ts` and minimal pages, `tests/unit/authorize.test.ts`, `tests/unit/routes-permissions.test.ts` |
| Rules | Default deny: every route declares its action, and a test fails if one doesn't. Every POST needs a CSRF token tied to the session and a matching `Origin` header. The operator identity has no membership. An administrator can grant it time-limited access (up to 24 hours), which is audited and shown to the administrator. Administrators can't remove the last administrator. Role changes are audited |
| Dependencies | M1-5 |
| Acceptance criteria | AC-W1-2 and AC-W1-3 (`docs/mvp/PRD.md` W1). A volunteer's request to an approver action returns 403 from the server even if crafted by hand. A POST without a valid CSRF token or with a foreign `Origin` returns 403. Operator access without an active grant returns 403; with a grant it works until expiry, and every request is audited |
| Tests | The permission matrix, every role against every route; CSRF; grant expiry; last-administrator protection |
| Security | Authorisation on the server only. Pages render only data the role may see |
| Effort | 3 days |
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
| Purpose | Keys can be generated, stored, rotated and recovered without the founder, so losing a key never means losing MWT's data |
| Files | Planned, in the platform repository: `scripts/generate-keys.mjs` (runs locally with Node's crypto and prints each key once), `docs/runbooks/keys.md`, `docs/runbooks/recovery-drill.md` |
| Keys | `DATA_KEY_v1` (fields), `INDEX_KEY_v1` (blind indexes) and `AUDIT_KEY` (chain) are separate for staging and production. They are stored as Worker secrets |
| Recovery | Recovery copies are kept offline: a sealed printed copy held by MWT's administrator (MWT is the data controller), plus an entry in the founder's password manager [D6] |
| Rotation | Add a new key ID, re-encrypt in the background (later milestone), then retire the old key |
| Dependencies | M1-4, M1-7 |
| Acceptance criteria | On staging, a drill deletes and re-adds the secrets from the recovery copy, then decrypts a synthetic record and verifies the audit chain. Recorded in the runbook with the date |
| Security | Keys are generated offline, never committed, never in CI logs. Staging and production keys differ. Anyone handling recovery copies is named in the runbook |
| Effort | 1 day |
| Ongoing cost | £0. A drill takes about 1 hour a quarter |

### Summary

| PR | Backlog item | Effort (days) |
|---|---|---|
| M1-0 (owner set-up) | All | 0.5 |
| M1-1 Skeleton and CI | MVP-01 | 1.5 |
| M1-2 Staging deploy | MVP-01 | 1 |
| M1-3 Database foundations and synthetic data | MVP-02 | 2 |
| M1-4 Audit log | MVP-03 | 2.5 |
| M1-5 Google sign-in and sessions | MVP-04 | 3 |
| M1-6 Roles, CSRF and operator separation | MVP-04 | 3 |
| M1-7 Field encryption | MVP-05 | 1.5 |
| M1-8 Key management and recovery | MVP-05 | 1 |
| Contingency | | 2 |
| **Total** | | **18** (backlog estimate: 21) |

The saving comes from:
- leaving R2 to MVP-18
- adding no lint or test frameworks
- creating only the foundation tables now; donor, declaration and donation tables move to the Milestone 2 items that use them (about 1 day moves there)

**Order and parallel work.** M1-1, then M1-2 and M1-3 in either order, then M1-4, then M1-5, then M1-6. M1-7 can start any time after M1-1. M1-8 comes last.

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
- **Recovery copies** are held offline by MWT's administrator and the founder.
- **A recovery drill** is required before any real data (M1-8, MVP-18).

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
- **Synthetic data only.** No real MWT donor data until G5 (independent trustee approval, data processing agreement, data protection impact assessment) and MVP-18 (tested backups) are complete.
- **Every code PR** runs types, tests, the privacy scan and the dependency checks. No AI review or agent workflows; no Lighthouse or browser tests.
- **No production environment** in Milestone 1. Creating one needs the owner's explicit approval.
- **This repository stays as it is**, so MWT's website, forms and Gift Aid Sheet are unaffected.

## 5. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| The 10 ms CPU limit is too tight for some requests | Medium (imports in Milestone 2) | Low | Process in chunks. Workers Paid at about £48 a year if needed (D7) |
| Lost encryption or audit keys | Low | **High:** data unreadable, chain unverifiable | Offline recovery copies held by two parties; a quarterly drill |
| No UK-only hosting; requests may be processed outside the EU in transit | Certain (a fact of the platform) | Medium (compliance) | EU storage relies on UK adequacy for the EEA. Record it in the DPIA; MWT trustees decide (D3) |
| MWT's Workspace blocks the platform's OAuth client | Medium | Low | The Workspace administrator allows it, or use Cloudflare Access instead |
| `node:sqlite` behaves differently from D1 | Low | Medium | A staging check of migrations and triggers in M1-3 and M1-4; tests against real D1 before each milestone ends |
| A database export blocks queries | Certain during export | Low | Exports run at night (MVP-18) |
| Private repository CI minutes run out | Low | Low | One small job; docs-only changes skip tests; check the plan's included minutes |
| Founder's dual role (MWT trustee and platform operator) | Certain | Medium (governance) | Operator identity separated; MWT-granted access; independent trustee approvals (`docs/PRODUCT-STRATEGY.md` §6c) |
| Scope creep beyond Milestone 1 | Medium | Medium | Each PR is limited to the files listed; Milestone 2 starts only after the owner's review |

## 6. Decisions requiring the owner's approval

| # | Decision | Proposed default |
|---|---|---|
| D1 | Create a new **private** repository for the platform, and say who owns it (IP option, `docs/PRODUCT-STRATEGY.md` §6b) | Private repository under the founder's account during the bootstrap |
| D2 | A **Cloudflare account for the platform**, separate from MWT's website account | Yes, on Free plans |
| D3 | **Data residency:** D1 and later R2 in the `eu` jurisdiction, with request processing at Cloudflare's edge. This needs MWT trustees' agreement as data controller, recorded in the DPIA before real data | Approve for synthetic-data development now. MWT trustees decide before real data |
| D4 | **Sign-in:** Google OpenID Connect restricted to MWT's Workspace domain; who owns the Google Cloud project; MWT's Workspace administrator allows the app | Approve option A; Cloudflare Access as the fallback |
| D5 | **Development dependencies only:** `typescript`, `wrangler`, `@cloudflare/workers-types`. No runtime libraries | Approve |
| D6 | **Key recovery holders:** MWT's administrator (offline sealed copy) and the founder (password manager) | Approve; name the MWT holder |
| D7 | **Cost limit:** stay on Free plans; move to Workers Paid (about £48 a year) only if measured CPU limits are hit, with notice to the owner | Approve the limit |
| D8 | **Staging only:** no production environment, real data or custom domain in Milestone 1 | Approve |

## 7. What happens after approval

1. The owner completes M1-0.
2. PRs M1-1 to M1-8 are opened one at a time in the platform repository, each with its tests and checks.
3. At the end of Milestone 1, a staging demonstration for the Treasurer: sign in, see a role-appropriate page, view the audit log and the verifier's result.
4. Milestone 2 is planned in the same way before it starts.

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
