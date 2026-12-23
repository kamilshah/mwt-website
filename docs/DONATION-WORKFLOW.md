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

The production adapter, `AppsScriptLedger` in `lib/donation/appsScriptLedger.ts`, makes one signed call per operation to an Apps Script web app (`integrations/google-sheet/Donations.gs`) on a restricted workflow Sheet in the charity's existing Google Workspace (see "Where it runs" below). It uses the same HMAC scheme as the Gift Aid Sheet (`lib/contact/sheet.ts`). It is chosen because it needs no new database, queue or paid service, and keeps donor data in the charity's own Workspace, as decisions B1 to B5 require.

### Where it runs: access control and secret ownership (architecture choice for #160)
Decided 2026-12-07 under the owner's direction on #168: use the minimum safe approach in the **existing** Workspace. Nothing here is provisioned yet.

- **Ownership: nothing moves.** The donation Sheet (the private Gift Aid Sheet with its Donations tab) and `GiftAid.gs` are already owned by the MWT organisation account. The ledger uses the same organisation account and the same Workspace: no new account, no new Workspace and no ownership migration.
- **Choice: a separate, restricted script project with its own Sheet** ("Donation workflow"), created by the organisation account, rather than a `Workflow` tab inside the Gift Aid Sheet. Why this is the minimum safe option:
  - **Smaller blast radius.** The website can write to whatever its web app can reach. A separate project means a leaked `DONATION_LEDGER_SECRET` can at most change PII-free work items. It can't touch the declarations, the Donations tab or the HMRC claim tabs, and a leaked Gift Aid secret can't touch the ledger.
  - **Separate secrets and endpoints.** Each script has its own `WEBHOOK_SECRET` and web app URL, rotated independently. Request ids differ too (`GA-` for Gift Aid, `DR-` here), so a request sent to the wrong script is refused.
  - **Nothing changes in the Treasurer's records.** `GiftAid.gs` and the Sheet the Treasurer works in stay exactly as they are.
  - **No extra cost or service:** one more Sheet and script in the Workspace the charity already has.
- **Access-control assumptions** (checked when it is set up, not by code):
  - The organisation account owns the Sheet and the script. General access is **Restricted**: no link sharing, no domain-wide sharing, and it is kept outside any shared folder.
  - Editors are the organisation account and the Treasurer, as for the Gift Aid Sheet (`specs/05-gift-aid.md` §4). The Sheet holds no personal data, so it doesn't need wider restriction than that. It is the recovery view the owner and Treasurer read.
  - The web app is deployed **Execute as: Me** (the organisation account) and **Who has access: Anyone**, as for the Gift Aid script (`docs/GIFT-AID-SETUP.md`). This is safe because every request must carry a valid signature: an unsigned or wrongly signed request changes nothing.
  - The website has no other access to Google: no service account, no OAuth token and no Drive scope.
- **Secret-ownership assumptions:**
  - `WEBHOOK_SECRET` is made inside the script by `generateSecret`. It lives only in that script's Script properties and in Cloudflare as `DONATION_LEDGER_SECRET`, never in GitHub, chat, email or the Sheet.
  - Owner: the Treasurer, with the IT Director. Rotation: yearly, and at once if exposed (`specs/09-editorial-and-delivery.md` secrets inventory).
  - Only the script's editors can read Script properties and the execution log. That's why the editor list stays as short as above.
- **Before production use** (gates, not blockers to mocked development): the Treasurer reviews the final column mapping for the permanent Donations-tab record (#162). Setting up the Sheet, script and secrets for trial or production waits for the owner's go-ahead (#132, #135).

### The Apps Script ledger (`Donations.gs`)
- **A separate script project** on its own restricted workflow Sheet (above). It does not change `Code.gs` or `GiftAid.gs`.
- **Signed requests only.** The body is `{ v: 1, ts, id, record, sig }`, where `sig` is HMAC-SHA256 over `<ts>.<id>.<record JSON>`. The secret is the script property `WEBHOOK_SECRET`. The script refuses:
  - requests more than 5 minutes old or ahead;
  - request ids other than `DR-` plus 16 hex characters;
  - bodies over 100,000 characters;
  - unknown operations or extra fields.
- **Fixed answers.** It answers `{ ok: true, result }` or `{ ok: false, error }`, where `error` is one of `not-configured`, `stale`, `bad-request`, `bad-signature`, `busy`, `corrupt-row` or `error`. It never echoes request data or row contents: `ledger.create` and `ledger.update` answer without the item.
- **One writer at a time.** Every operation runs under `LockService.getScriptLock()`. The script waits at most 10 seconds for the lock; if it is still held, the answer is `busy` and nothing has run.
- **Strict work items.** The script refuses any work item with a field it doesn't know, at any level. This means no name, email, phone or address can reach the `Workflow` tab. References, states, numbers and sizes are checked:
  - an item's JSON is at most 40,000 characters;
  - an item holds at most 400 audit entries;
  - a lease lasts at most 1 hour;
  - `ledger.due` returns at most 50 items per call.
- **Stored rows are checked again on every read.** A row isn't trusted because it was valid when written: people can edit the Sheet, and the schema can tighten. Before `get`, `create` (on an existing reference), `update`, `claim` or `release` returns or changes a row, the script checks:
  - the stored item against the complete current schema: exact keys, states, the audit-event allowlist (including the retry processor and owner-recovery events from #169, and a fixed resolution code only on an owner's manual resolution), at most 400 audit entries and the size limit;
  - that the item's reference and version match the row's Work reference and Version cells;
  - that the Lease cell is blank or exactly `{"worker":…,"until":…}`.

  A row that fails gets the fixed answer `corrupt-row`. Nothing is written: every check runs before any write, so a corrupt row is never partly changed and never gets a lease. A repeated `create` counts as idempotent only when the stored row is valid. `due` skips such rows (see the table below).

### Decided technical defaults
These are engineering defaults, decided here with the reasons below (owner direction 2026-12-07 on #168: routine bounds are not owner approvals). Each one fails closed: a request outside a bound is refused with a fixed answer, and nothing is written. `tests/unit/donation-apps-script-ledger.test.mjs` pins every value. Change one only with its test and this table.

| Default | Value | Why |
|---|---|---|
| Request freshness | 5 minutes, either way | The same window as the Gift Aid script; it allows for clock drift, and replays inside it can't change the outcome (see Known limits) |
| Request body | at most 100,000 characters | One maximal item plus the envelope, with room to spare; anything larger is refused before parsing |
| Request id | `DR-` plus 16 hex characters (64 random bits) | Can't be mistaken for a work reference (`DW-`), and the Gift Aid script accepts only `GA-`, so a request sent to the wrong script is refused. It is covered by the signature, so it can't be swapped |
| Work item size | at most 40,000 characters of JSON | A Sheet cell holds at most 50,000 characters, so a stored item can never be cut short |
| Audit entries | at most 400 per item | 400 of the longest entry still fit in 40,000 characters (tested). A normal donation uses about ten. An item that reaches the cap can't be updated (fixed refusal), so it stays in the recovery view for manual resolution (#165), never silently truncated |
| Lease | at most 1 hour | A step takes seconds, and an Apps Script run stops after 6 minutes. The cap means a crashed or misbehaving worker can block an item for 1 hour at most |
| `ledger.due` | at most 50 items per call | Keeps one processor run far inside the 6-minute script limit. The adapter clamps larger asks, and the processor asks again |
| Lock wait | 10 seconds, then a fixed `busy` | `busy` means nothing ran (a certain failure), so it is safe to retry on the normal schedule |
| Adapter timeout | 25 seconds | Longer than the lock wait plus a Sheet read and write, so a busy script answers `busy` first. A timeout is treated as uncertain, so the workflow looks up before repeating |
| Corrupt or unreadable row (for example a hand-edited Item or Lease cell) | skipped by `due`; every other operation answers `corrupt-row` (certain: nothing was written) | The ledger never guesses, repairs or deletes a row it can't trust. The row stays in the Sheet as it was, for the owner and Treasurer to resolve manually (#165). Counting such rows in alerts is part of #165 |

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
  - `busy`, `bad-request`, a bad signature or a stale request is certain (nothing ran);
  - `corrupt-row` is certain too (category `invalid-response`): the stored row failed the script's checks before anything was written, so repeating it won't help.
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
- Creating the donations Sheet and deploying `Donations.gs`, with access to its `Payloads` tab restricted. Nothing is provisioned in this PR (owner, 2026-12-07). Trial set-up follows #132, and the script-deploy controls are #135.
- PayPal order creation and capture (#161).
- Wiring the recording steps into the processor (#165, PR #169): it calls `recordUnsuccessful(item)` for a failed or cancelled payment whose recording stage is due, `record(item)` for a capture, and `lookupRecord(item)` for an uncertain one. The temporary payload goes only after that record is confirmed or the owner has resolved it, and the script now refuses removal before then. The `details` source the steps need is part of the checkout wiring (#161, #164).
- Deploying the Gift Aid Sheet feed: the Treasurer reviews the field mapping, then the Treasurer and the owner approve the deployment (#135).
- Receipts (#163).
- Checkout wiring (#164).
- The retry processor, alerts and manual resolution (#165).

Real Workspace testing waits for the isolated trial resources (#132). Live payments need the owner's separate approval (#129).
