# Donation workflow: state model and ledger (T-086, #160)

How an online donation moves from checkout to a verified payment, a record in the charity's own Sheet and an emailed receipt, and how it recovers from failures without charging anyone twice. The payment, recording and receipt steps (#161 to #165) all build on this.

**Status:** the state model (`lib/donation/workflow.ts`), the storage contract and its in-memory reference (`lib/donation/ledger.ts`) are built and tested. The Apps Script ledger (`integrations/google-sheet/Donations.gs`) and its Cloudflare-side adapter (`lib/donation/appsScriptLedger.ts`) are built and pass the same contract tests in a sandbox; they are not deployed. The processing steps are planned (#161 to #165). Nothing here takes a real payment, stores real donor data or sends email.

## One work item per checkout
A work item has an opaque reference (`DW-` plus 16 hex characters) and three independent stages:

| Stage | States | Rule |
|---|---|---|
| Payment | `pending` → `order-created` → `capture-pending` → `captured`; or `capture-unknown`, `failed`, `cancelled` | `captured` means PayPal's capture was verified **server-side** (status, amount, currency, order). The browser's word is never enough. Once captured, a payment stays captured: nothing later can undo it or charge again. |
| Recording | `not-started` → `pending` → `in-progress` → `done`; or `uncertain`, `manual` | Starts only after the payment is captured. Writes the charity's permanent record in its Sheet (#162). |
| Receipt | `not-started` → `pending` → `in-progress` → `done`; or `uncertain`, `manual` | Starts only after the recording is settled. HTML email from the charity's own account (#163). |

- **Idempotent:** applying an event that is already reflected returns the item unchanged (same version). A repeated request, a refreshed browser or a replayed webhook does nothing.
- **Uncertain outcomes are reconciled, never repeated blindly:** a capture that timed out becomes `capture-unknown`, and the next step is to ask PayPal what happened (`dueStage` returns `reconcile-capture`). A Sheet write or email that timed out becomes `uncertain`, and the next step is a lookup before any second attempt.
- **PayPal idempotency keys** come from the work reference (`DW-…-create`, `DW-…-capture`), so a repeated call to PayPal is the same call.
- **Retries:** a failed stage is retried after 1 minute, 5 minutes, 15 minutes and 1 hour, then every 6 hours, until it succeeds or the owner resolves it manually (#121, owner 2026-12-06). Only the failed stage is retried. A failed stage is never discarded: while a stage has failed and isn't settled, the item is in the recovery view (`inRecovery`). Alerts and the manual-resolution workflow are #165.
- **Audit:** every change adds an entry (time, event, `system` or `owner`).

## What is stored where
- **Work items (operational metadata):** references, amounts, states, attempt counts and times. **No** donor name, email, phone, address or declaration, ever.
- **Temporary donor payload:** the details needed to record the donation and send the receipt. It is held only in the charity's own Google Workspace, referenced from the work item by `payloadRef`, and removed once payment, recording and receipt are all settled (`payloadRemovable`). It is not kept in Cloudflare storage, logs, alerts, analytics, URLs or CI.
- **The charity's permanent record:** the donation and any Gift Aid declaration in the charity's Sheet. It is kept for six years, subject to the compliance review in #120. The workflow never deletes it. Removing the temporary payload doesn't touch it.
- **Not changed here:** the existing four-year Gift Aid review in `GiftAid.gs`. Reconciling it with the six-year decision waits for #120.

## Storage: the charity's Google Workspace through Apps Script
Cloudflare code depends only on the `WorkLedger` interface:
- `create` is idempotent;
- `update` is compare-and-set on the version;
- `claim` gives one worker an expiring lease;
- `due` lists the work that's due.

`MemoryLedger` is the reference implementation for tests. `tests/helpers/ledger-contract.mjs` is the contract every adapter must pass.

The production adapter, `AppsScriptLedger` in `lib/donation/appsScriptLedger.ts`, makes one signed call per operation to an Apps Script web app on a charity-owned donations Sheet (`integrations/google-sheet/Donations.gs`). It uses the same HMAC scheme as the Gift Aid Sheet (`lib/contact/sheet.ts`). It is chosen because it needs no new database, queue or paid service, and keeps donor data in the charity's own Workspace, as decisions B1 to B5 require.

### The Apps Script ledger (`Donations.gs`)
- **A new, separate script project** on a new, private donations Sheet. It does not change `Code.gs` or `GiftAid.gs`.
- **Signed requests only.** The body is `{ v: 1, ts, id, record, sig }`, where `sig` is HMAC-SHA256 over `<ts>.<id>.<record JSON>`. The secret is the script property `WEBHOOK_SECRET`. The script refuses:
  - requests more than 5 minutes old or ahead;
  - request ids other than `DR-` plus 16 hex characters;
  - bodies over 100,000 characters;
  - unknown operations or extra fields.
- **Fixed answers.** It answers `{ ok: true, result }` or `{ ok: false, error }`, where `error` is one of `not-configured`, `stale`, `bad-request`, `bad-signature`, `busy` or `error`. It never echoes request data: `ledger.create` and `ledger.update` answer without the item.
- **One writer at a time.** Every operation runs under `LockService.getScriptLock()`. The script waits at most 10 seconds for the lock; if it is still held, the answer is `busy` and nothing has run.
- **Strict work items.** The script refuses any work item with a field it doesn't know, at any level. This means no name, email, phone or address can reach the `Workflow` tab. References, states, numbers and sizes are checked:
  - an item's JSON is at most 40,000 characters;
  - an item holds at most 400 audit entries;
  - a lease lasts at most 1 hour;
  - `ledger.due` returns at most 50 items per call.

**`Workflow` tab layout.** One row per work reference, updated in place. Rows are never deleted.

| Column | Holds |
|---|---|
| Work reference | `DW-` plus 16 hex characters |
| Version | Compare-and-set version |
| Created, Updated | Times, for people reading the Sheet |
| Payment, Recording, Receipt | Current states, for people reading the Sheet |
| Lease | `{"worker":…,"until":…}`, or blank when no worker holds it |
| Item (JSON) | The whole work item, which is the authoritative copy |

**Adapter (`lib/donation/appsScriptLedger.ts`).**
- **Cloudflare variables:** `DONATION_LEDGER_URL` (must start `https://script.google.com/`) and the secret `DONATION_LEDGER_SECRET`. Neither is set anywhere yet.
- **Not configured:** `appsScriptLedger` returns `{ status: 'off' }`, so callers fail closed.
- **Failures:** every failure throws a `DonationScriptError` with a fixed category, and with `uncertain` set when the call may have taken effect:
  - a timeout, network error, HTTP error, unreadable answer or script `error` is uncertain;
  - `busy`, `bad-request`, a bad signature or a stale request is certain (nothing ran).
- **Retrying is safe.** `create` is idempotent, and `recordEvent` re-reads before it repeats an update.
- **No logging.** Errors never carry a request or response body.

**Known limits.** A signed request could be replayed within its 5-minute window by someone who intercepted it over HTTPS. Every ledger operation is idempotent or compare-and-set, so a replay can't change the outcome. It could, at most, renew a worker's lease until that lease expires. Rows are found by scanning the tab, which is fine for the expected volumes.

**Feasibility check against Google's published limits,** read 2026-12-06 (no "last updated" date was shown):
- **Locking:** `LockService.getScriptLock()`: "A code section guarded by a script lock cannot be executed simultaneously regardless of the identity of the user", and "The lock is automatically released when the script terminates". Every ledger operation runs under the script lock, which gives compare-and-set and leases a single writer. ([Lock service](https://developers.google.com/apps-script/reference/lock/lock-service), [Lock](https://developers.google.com/apps-script/reference/lock/lock).)
- **Retry processor:** time-driven triggers can run "as frequently as every minute", so the 1-minute first retry is possible. "The time might be slightly randomized", so a retry may run up to about a minute late, never early. ([Installable triggers](https://developers.google.com/apps-script/guides/triggers/installable).)
- **Quotas** for a Google Workspace account ([Quotas](https://developers.google.com/apps-script/guides/services/quotas)):
  - script runtime is 6 minutes per execution;
  - trigger runtime totals 6 hours a day;
  - there can be 20 triggers per user per script;
  - URL Fetch is limited to 100,000 calls a day;
  - there can be 30 simultaneous executions per user;
  - email is limited to 1,500 recipients a day.
- **Fit for this charity's volumes:** a one-minute processor that does nothing when no work is due uses a few seconds per run, well within 6 hours a day. Google also states that "All quotas are subject to elimination, reduction, or change at any time, without notice", so the processor must stay light, and the runbook (#165) must say what to do if a quota is hit.
- **Conclusion:** feasible for the expected volume. If trial testing shows otherwise, the alternatives (Cloudflare D1 or Queues) need the owner's approval before use (#160).

## Not yet built
- Deploying the donations Sheet and `Donations.gs` (needs the isolated trial resources, #132, and the script-deploy controls, #135).
- PayPal order creation and capture (#161).
- Recording (#162).
- Receipts (#163).
- Checkout wiring (#164).
- The retry processor, alerts and manual resolution (#165).

Real Workspace testing waits for the isolated trial resources (#132). Live payments need the owner's separate approval (#129).
