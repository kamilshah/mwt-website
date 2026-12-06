# Donation workflow: state model and ledger (T-086, #160)

How an online donation moves from checkout to a verified payment, a record in the charity's own Sheet and an emailed receipt, and how it recovers from failures without charging anyone twice. The payment, recording and receipt steps (#161 to #165) all build on this.

**Status:** the state model (`lib/donation/workflow.ts`), the storage contract and its in-memory reference (`lib/donation/ledger.ts`) are built and tested. The Apps Script ledger (`integrations/google-sheet/Donations.gs`) and its Cloudflare-side adapter (`lib/donation/appsScriptLedger.ts`) are built and pass the same contract tests in a sandbox; they are not deployed. Recording in the donations Sheet (`lib/donation/recording.ts`, #162) is built and tested in the same sandbox, with a **proposed** column layout that the Treasurer must review before production use. The other processing steps are planned (#161, #163 to #165). Nothing here takes a real payment, stores real donor data or sends email.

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

## Recording the donation (T-088, #162)
The recording step writes the charity's permanent record. It also manages the temporary donor payload. Both live in the same donations Sheet and script as the ledger.

**Recorder (`lib/donation/recording.ts`).** `donationRecorder(env, fetch)` uses the same web app and secret as the ledger, and is `{ status: 'off' }` when either is missing. Its methods:
- `record(item, details)` accepts only a work item whose payment the server verified as `captured`. A client's claim is never enough. Anything else is refused before any call. The fund lines plus the donor's fee contribution must add up to the amount charged.
- `lookupRecord(item)` says whether the capture is recorded, partly recorded or not recorded. The workflow calls it before repeating a write that was `uncertain`.
- `recordUnsuccessful(item, details)` records a payment that failed (status `Failed`) or a checkout that was cancelled (status `Abandoned`).
- `putPayload`, `getPayload` and `removePayload` manage the temporary payload.

Outcomes use the workflow's types:
- `done`, with the donation reference (the work reference);
- `failed`, with a fixed category (`rejected`, `misconfigured`, `unavailable` and so on);
- `uncertain` (look up before retrying).

**Duplicate safety.**
- Every row has a record key: `<PayPal capture ID>#<line>`, or `<work reference>#failed#<line>` (or `#abandoned#`).
- Under the script lock, `donation.record` checks the lines already recorded and appends only the missing ones. A retry, a duplicate webhook or a retry after a timeout appends nothing. After a partial Sheet failure, only the missing lines are added.
- The script refuses (`conflict`, mapped to `rejected`):
  - the same line with different details;
  - a capture already recorded under another work reference;
  - a different capture, or a different outcome, for a recorded work reference;
  - a Gift Aid reference already attached to another donation.
- A repeat after the temporary payload has been removed is still recognised as done.

**Temporary payload (`Payloads` tab, restricted).**
- **Layout:** one row per payload reference (`DP-` plus 16 hex characters). The columns are Payload reference, Work reference, Stored, Status (`Held` or `Removed`), Removed, and Payload (JSON).
- **Contents:** the payload holds exactly title, first name, surname, email, phone (may be empty), house name or number, street, town, postcode (may be empty overseas), country, and the two contact preferences (email updates, no post).
- **One work item only:** a payload is tied to its work reference.
- **Removal:** `payload.remove` blanks the JSON cell and marks the row `Removed`. It never deletes the row and never touches the Donations tab. A removed payload is never re-created.

**Donations tab.** This is the permanent record, kept six years, subject to the compliance review in #120. The script appends rows and never deletes or blanks them; the test Sheet fails if a row is ever deleted.

**PROPOSED: must be reviewed with the Treasurer before production use.** One row per fund line:

| Column | Completed | Failed / Abandoned |
|---|---|---|
| Recorded | When the row was written | Same |
| Donation reference | Work reference (`DW-…`), shown on the receipt | Same |
| Line, Lines | Line number and number of lines in the donation | Same |
| Record key | `<capture ID>#<line>` (duplicate check) | `<work reference>#failed#<line>` or `#abandoned#` |
| Payment status | `Completed` | `Failed` or `Abandoned` |
| Payment date | PayPal capture time | Time the outcome was known |
| PayPal transaction ID | PayPal capture ID | Blank |
| PayPal order ID | PayPal order ID | PayPal order ID, if any |
| Title, First name, Surname, Email, Phone | From the payload | From the payload (for donation-related follow-up only) |
| House name or number, Street, Town or city, Postcode, Country | From the payload | **Blank: the address is never kept** (owner, 2026-12-06) |
| Email updates, No post | `Yes` or `No` | Blank |
| Fund, Fund code, Fund slug | From `content/funds.json`; code blank while `[TBD]` | Same |
| Amount (£) | This fund line's amount | Same |
| Currency | `GBP` | Same |
| Donor fee contribution (£) | The donor's optional fee contribution (the "2%"), on line 1 only | Same |
| Donation total (£) | Total charged, on line 1 only | Same |
| PayPal fee (£) | Blank: the Treasurer records PayPal's actual fee from PayPal's report | Blank |
| Net amount received (£) | `[pending reconciliation]`: never calculated or invented here | Blank |
| Gift Aid | `Yes` or `No` | `Yes` or `No` (what the donor chose) |
| Gift Aid declaration | `GA-…` reference, if any | Same |
| Channel | `PayPal (website)` | Same |
| Notes | For the Treasurer | Same |

**For the Treasurer to decide:**
- whether these columns, statuses and names meet the minimum reconciliation fields;
- whether donation-level amounts on line 1 only is the right way to keep column totals correct;
- how PayPal's actual fee and the net amount will be filled in, by hand or from a PayPal report;
- whether a failed or abandoned row should keep the donor's contact preferences (now blank);
- whether the Gift Aid association here is enough, or whether online donations should also feed the Gift Aid Sheet's own Donations tab.

**Gift Aid.** Only the association is recorded here: the flag and the `GA-` reference. A reference can belong to one donation only. `GiftAid.gs` is not changed. Feeding online donations into its matching and claim preparation would be an additive change, and needs the Treasurer's review under #127 (follow-up).

**Not changed here, and conflicting:** `specs/03` REQ-PAY-001 and `specs/05` §5 still describe a 4-year review for donor details in the Donations tab. The owner's six-year decision (#160, #162) replaces that, pending the #120 compliance reconciliation. This work implements no deletion or review at all.

## Not yet built
- Deploying the donations Sheet and `Donations.gs`, with access to its `Payloads` tab restricted (needs the isolated trial resources, #132, and the script-deploy controls, #135).
- PayPal order creation and capture (#161).
- Wiring the recording step into a processor (#165). This includes recording failed or abandoned payments before their temporary payload is removed. Today `payloadRemovable` allows removal as soon as a payment fails, so the processor must record the outcome first.
- Receipts (#163).
- Checkout wiring (#164).
- The retry processor, alerts and manual resolution (#165).

Real Workspace testing waits for the isolated trial resources (#132). Live payments need the owner's separate approval (#129).
