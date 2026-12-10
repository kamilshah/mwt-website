# Donation workflow: state model and ledger (T-086, #160)

How an online donation moves from checkout to a verified payment, a record in the charity's own Sheet and an emailed receipt, and how it recovers from failures without charging anyone twice. The payment, recording and receipt steps (#161 to #165) all build on this.

**Status:** the state model (`lib/donation/workflow.ts`), the storage contract and its in-memory reference (`lib/donation/ledger.ts`) are built and tested. The Apps Script ledger (`integrations/google-sheet/Donations.gs`) and its Cloudflare-side adapter (`lib/donation/appsScriptLedger.ts`) are built and pass the same contract tests in a sandbox; they are not deployed. Recording in the donations Sheet and the feed into the Gift Aid Sheet's `Donations` tab (`lib/donation/recording.ts`, #162, #173) are built and tested in the same sandboxes, with a **proposed** column layout and field mapping that the Treasurer reviews before production use. The other processing steps are planned (#161, #163 to #165). Nothing here takes a real payment, stores real donor data or sends email.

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
- **Not changed here:** the existing four-year Gift Aid review in `GiftAid.gs`. Online donation rows fed to the Gift Aid Sheet follow it exactly as offline rows do. Reconciling it with the six-year decision waits for #120.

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

**Recorder (`lib/donation/recording.ts`).** `donationRecorder(env, fetch, { details })` uses two signed web apps: the donations Sheet (the same web app and secret as the ledger) and the Gift Aid Sheet (`GIFTAID_SHEETS_WEBHOOK_URL` and `GIFTAID_SHEETS_WEBHOOK_SECRET`, as the Gift Aid form uses). It is `{ status: 'off' }` unless **both** are configured: online donations and Gift Aid launch together, so a donation is never recorded without its Gift Aid feed. Its methods:
- `record(item)` accepts only a work item whose payment the server verified as `captured`. A client's claim is never enough. Anything else is refused before any call. The fund lines plus the donor's fee contribution must add up to the amount charged. It writes the donations Sheet first, then feeds the Gift Aid Sheet; it is `done` only when both are written.
- `recordUnsuccessful(item)` records a payment that failed (status `Failed`) or a checkout that was cancelled (status `Abandoned`). It is never fed to the Gift Aid Sheet: no money was received.
- `lookupRecord(item)` says whether a capture, or a failed or abandoned payment, is recorded. The processor calls it before repeating a write that was `uncertain`. For a capture, both Sheets must be complete.
- `putPayload`, `getPayload` and `removePayload` manage the temporary payload.

**Processor steps (#165).** `record`, `recordUnsuccessful` and `lookupRecord` take the work item only and are bound, so they can be passed to the retry processor (#165, PR #169, planned on this branch) as its steps. Their answers use the processor's types:
- steps: `{ status: 'done', ref }` (the work reference, `DW-` plus 16 hex characters), `{ status: 'failed', failure }` with a fixed category (`rejected`, `misconfigured`, `unavailable` and so on), or `{ status: 'uncertain' }` (look up before retrying);
- lookups: `{ status: 'done', ref }`, `{ status: 'not-done' }` (nothing or only some lines recorded: repeating adds only the missing lines) or `{ status: 'failed', failure }` (could not tell, or a conflict).

The fund lines, payment date, the donor's fee contribution and the Gift Aid association come from the injected `details` source; a second argument can pass them directly. With no source the step fails as `misconfigured`, and when the source knows nothing it fails as `rejected`, writing nothing. Where checkout stores these details for the processor is part of the checkout wiring (#161, #164), not built here.

**Duplicate safety.**
- Every row has a record key: `<PayPal capture ID>#<line>`, or `<work reference>#failed#<line>` (or `#abandoned#`).
- Under the script lock, `donation.record` checks the lines already recorded and appends only the missing ones. A retry, a duplicate webhook or a retry after a timeout appends nothing. After a partial Sheet failure, only the missing lines are added.
- **A repeat must match every immutable field** of the lines already recorded (#173): work reference, line number and count, status, capture ID, order ID, fund name, code and slug, amount, currency, the line-1 contribution and total, and the Gift Aid flag and reference. The payment date and the donor's details are not compared.
- The script refuses with the fixed code `conflict` (mapped to `rejected`), and writes nothing, when:
  - a recorded line differs in any of those fields;
  - the number of lines differs;
  - a capture is already recorded under another work reference;
  - a different capture, or a different outcome, is recorded for the work reference;
  - a Gift Aid reference is already attached to another donation.
- **Lookups never over-report.** `donation.lookup` answers `none`, `partial`, `complete` or `conflict`. A duplicate record key, rows that disagree on the line count, a line number beyond the count, or any of the conflicts above is `conflict`, never `complete`. It is `complete` only when every line from 1 to the count is there exactly once.
- A repeat after the temporary payload has been removed is still recognised as done.

**Temporary payload (`Payloads` tab, restricted).**
- **Layout:** one row per payload reference (`DP-` plus 16 hex characters). The columns are Payload reference, Work reference, Stored, Status (`Held` or `Removed`), Removed, and Payload (JSON).
- **Contents:** the payload holds exactly title, first name, surname, email, phone (may be empty), house name or number, street, town, postcode (may be empty overseas), country, and the two contact preferences (email updates, no post).
- **One work item only:** a payload is tied to its work reference. The script stores a payload only for a work item already in the `Workflow` tab that names it (`no-work-item` otherwise), so no payload can be left without a workflow that settles and removes it.
- **Removal is guarded at the storage boundary (#173).** `payload.remove` blanks the JSON cell and marks the row `Removed` only when the script itself can see, in the same Sheet, that it is safe:
  - **captured:** every expected line of the `Completed` record is in the Donations tab, and the stored work item's receipt is settled (`done`, or resolved by the owner);
  - **failed or cancelled:** the `Failed` or `Abandoned` record is complete;
  - **owner resolution:** in place of the record, the stored work item's recording stage is `manual` and its audit has an owner `stage-resolved-manually` entry. This is the verifiable marker: manual resolution must be made through the workflow (`applyEvent` with actor `owner`, #165) and saved in the ledger before the payload can go;
  - **anything else** (the payment still running, a partial record, a `manual` stage without an owner entry): refused with `not-recorded` or `workflow-incomplete`, and the payload is kept.
- The caller must also pass the workflow's own `payloadRemovable` check first (`lib/donation/workflow.ts`); the script's check is the second, independent guard.
- Removal is idempotent: a removed payload answers `removed` again. It never deletes the row and never touches the Donations tab. A removed payload is never re-created.
- **No indefinite retention is introduced:** every held payload belongs to a stored work item, and every work item ends with its record written or an owner resolution, after which the payload can be removed. A checkout abandoned without any PayPal outcome needs the workflow's own expiry (#165).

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
- the field mapping of the Gift Aid Sheet feed below.

These are review gates before production use, not blockers to building and testing. Production deployment of either script also needs the Treasurer's review and then the owner's approval (#135).

## The Gift Aid Sheet feed (T-088, #173)
`specs/05-gift-aid.md` §5 already says online donations are added to the existing Gift Aid Sheet's `Donations` tab, which `matchDonations` matches and `exportGiftAidClaim` claims from. Online donations and Gift Aid launch together (owner, 2026-12-07), so this is built, not an open decision.

**Interface (additive, in `integrations/google-sheet/GiftAid.gs`).** Nothing that was there changes: declarations, `matchDonations`, `donationsSummary`, `flagForReview` (the four-year review), `exportGiftAidClaim` and `setup` behave as before, and their existing tests and golden cases pass unchanged.
- **Signed like a declaration:** the same body `{ v: 1, ts, id, record, sig }`, HMAC-SHA256 over `<ts>.<id>.<record JSON>` with the Sheet's `WEBHOOK_SECRET`, and the same 5-minute window. Feed requests use their own request id form, `GD-` plus 16 hex characters; declarations keep `GA-…`.
- **Operations:** `donation.append` (exact fields: work reference, capture ID, payment date, fund lines as fund name and amount, the donor's email, surname and postcode, and the Gift Aid flag and checkout reference) and `donation.lookup` (work reference and capture ID). Anything else, or any extra field, is `bad-request`.
- **Fixed answers, counts only:** `{ ok: true, result }` or `{ ok: false, error }` (`not-configured`, `stale`, `bad-request`, `bad-signature`, `busy`, `error`). A refused request writes nothing.
- **One writer at a time:** the script lock, waiting at most 10 seconds (`busy` otherwise).
- **Idempotent by capture ID and line:** a repeat appends nothing, a partial failure is completed by the repeat, and a repeat that differs in date, amount, fund, channel, Gift Aid flag, checkout reference or line count is a `conflict` that writes nothing. Lookups never report a duplicate key or extra line as complete.
- **Only completed, verified captures** are sent. Failed and abandoned payments are never sent.

**Field mapping (PROPOSED: the Treasurer reviews it before production use).** One row per fund line, in the tab's existing columns:

| Column | Online donation |
|---|---|
| Date | PayPal capture time |
| Amount (£) | This fund line's amount. Never the donor's fee contribution, and never a PayPal fee: both stay in the donations Sheet |
| Fund | Fund name from `content/funds.json` |
| Channel | `PayPal (website)` |
| Donor email, Surname, Postcode | From the temporary payload (the fields `matchDonations` uses). No other donor details are sent |
| Gift Aid | `Yes` or `No`, as the donor chose |
| Matched declaration | Left blank for `matchDonations`, so it matches the donation, records the `GA-` reference and moves "Last donation date" forward exactly as for an offline row |
| Notes | `Online donation, line N of M`; the Treasurer may add to it |
| Claimed in | Blank until `exportGiftAidClaim` claims it |
| Online record key | `<capture ID>#<line>`: the duplicate check (new column, after "Claimed in") |
| Online donation reference | Work reference (`DW-…`) |
| Online lines | Number of fund lines in the donation |
| Online checkout declaration | The `GA-` reference given at checkout, if any (one donation per reference) |

The four new columns are added after "Claimed in" on the first online row; existing columns never move. If one of those positions already holds something else, the script refuses (`layout`) and writes nothing.

**For the Treasurer to review (later gate):** the mapping above; whether every completed online donation should be sent (as now, so "Last donation date" also moves for donations without Gift Aid, which `matchDonations` will highlight as unmatched when the donor has no declaration) or only those with Gift Aid; and whether the fee contribution is ever claimable.


**Not changed here, and conflicting:** `specs/03` REQ-PAY-001 and `specs/05` §5 still describe a 4-year review for donor details in the Donations tab. The owner's six-year decision (#160, #162) replaces that, pending the #120 compliance reconciliation. This work implements no deletion or review at all.

## Not yet built
- Deploying the donations Sheet and `Donations.gs`, with access to its `Payloads` tab restricted (needs the isolated trial resources, #132, and the script-deploy controls, #135).
- PayPal order creation and capture (#161).
- Wiring the recording steps into the processor (#165, PR #169): it calls `recordUnsuccessful(item)` for a failed or cancelled payment whose recording stage is due, `record(item)` for a capture, and `lookupRecord(item)` for an uncertain one. The temporary payload goes only after that record is confirmed or the owner has resolved it, and the script now refuses removal before then. The `details` source the steps need is part of the checkout wiring (#161, #164).
- Deploying the Gift Aid Sheet feed: the Treasurer reviews the field mapping, then the Treasurer and the owner approve the deployment (#135).
- Receipts (#163).
- Checkout wiring (#164).
- The retry processor, alerts and manual resolution (#165).

Real Workspace testing waits for the isolated trial resources (#132). Live payments need the owner's separate approval (#129).
