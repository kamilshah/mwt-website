# Donation workflow: state model and ledger (T-086, #160)

How an online donation moves from checkout to a verified payment, a record in the charity's own Sheet and an emailed receipt, and how it recovers from failures without charging anyone twice. The payment, recording and receipt steps (#161 to #165) all build on this.

**Status:** the state model (`lib/donation/workflow.ts`), the storage contract and its in-memory reference (`lib/donation/ledger.ts`) are built and tested, and so is the receipt step (`lib/donation/receipt.ts`, #163, see Receipts). The Apps Script ledger adapter and the other processing steps are planned (#161, #162, #164, #165). Nothing here takes a real payment, stores real donor data or sends a real email.

## One work item per checkout
A work item has an opaque reference (`DW-` plus 16 hex characters) and three independent stages:

| Stage | States | Rule |
|---|---|---|
| Payment | `pending` → `order-created` → `capture-pending` → `captured`; or `capture-unknown`, `failed`, `cancelled` | `captured` means PayPal's capture was verified **server-side** (status, amount, currency, order). The browser's word is never enough. Once captured, a payment stays captured: nothing later can undo it or charge again. |
| Recording | `not-started` → `pending` → `in-progress` → `done`; or `uncertain`, `manual` | Starts once the payment is captured, and writes the charity's permanent record in its Sheet (#162). If the payment fails or is cancelled and there are donor details, it starts too and writes the failed/abandoned record instead (name, email and optional phone only, never the address; #120, #162). |
| Receipt | `not-started` → `pending` → `in-progress` → `done`; or `uncertain`, `manual` | Starts only after the recording is settled. HTML email from the charity's own account (#163). |

- **Idempotent:** applying an event that is already reflected returns the item unchanged (same version). A repeated request, a refreshed browser or a replayed webhook does nothing.
- **Uncertain outcomes are reconciled, never repeated blindly:** a capture that timed out becomes `capture-unknown`, and the next step is to ask PayPal what happened (`dueStage` returns `reconcile-capture`). A Sheet write or email that timed out becomes `uncertain`, and the next step is a lookup before any second attempt.
- **PayPal idempotency keys** come from the work reference (`DW-…-create`, `DW-…-capture`), so a repeated call to PayPal is the same call.
- **Retries:** a failed stage is retried after 1 minute, 5 minutes, 15 minutes and 1 hour, then every 6 hours, until it succeeds or the owner resolves it manually (#121, owner 2026-12-06). Only the failed stage is retried. A failed stage is never discarded: while a stage has failed and isn't settled, the item is in the recovery view (`inRecovery`). Alerts start after 3 failed attempts at a step and repeat at most once a day (owner, 2026-12-22). The processor, alerts, replay and manual resolution are in `docs/DONATION-RECOVERY.md` (#165). The full contract is in `specs/03` REQ-PAY-001, "Delivery and recovery".
- **Abandoned steps:** a stage left `in-progress` is listed as due. While its worker holds the lease it is skipped; once the lease has expired (the worker died), the processor looks it up before repeating anything (#165).
- **Audit:** every change adds an entry (time, event, `system` or `owner`, and for a manual resolution its fixed reason code).

## What is stored where
- **Work items (operational metadata):** references, amounts, states, attempt counts and times. **No** donor name, email, phone, address or declaration, ever.
- **Temporary donor payload:** the details needed to record the donation and send the receipt. It is to be held **encrypted in Cloudflare D1** (owner, OD-3 on #150, 2026-12-23; this replaces the earlier plan to use the charity's Google Workspace), referenced from the work item by `payloadRef`. It holds as few fields as possible, has a fixed expiry, and is removed only once nothing still needs it (`payloadRemovable`): for a captured payment, once recording and receipt are both settled; for a failed or cancelled payment, once its failed/abandoned record is confirmed or the owner has resolved it (audited). Until then the item stays active and isn't complete. It is never a permanent donor record, and is never written to logs, alerts, audit entries, analytics, URLs or CI. Not built yet: #189 and #194 cover the store, its deletion, and what remains in D1's backups, which must be evidenced before any real donor data is used.
- **The charity's permanent record:** the donation and any Gift Aid declaration in the charity's Sheet. It is kept for six years, subject to the compliance review in #120. The workflow never deletes it. Removing the temporary payload doesn't touch it.
- **Not changed here:** the existing four-year Gift Aid review in `GiftAid.gs`. Reconciling it with the six-year decision waits for #120.

## Storage: the charity's Google Workspace through Apps Script
Cloudflare code depends only on the `WorkLedger` interface:
- `create` is idempotent;
- `update` is compare-and-set on the version;
- `claim` gives one worker an expiring lease;
- `due` lists the work that's due.

`MemoryLedger` is the reference implementation for tests. `tests/helpers/ledger-contract.mjs` is the contract every adapter must pass.

The planned production adapter is a signed call to an Apps Script web app on a charity-owned Sheet, using the same HMAC scheme as the Gift Aid Sheet (`lib/contact/sheet.ts`). It is chosen for the ledger because it needs no queue or paid service. The ledger holds no donor data. The charity's permanent record stays in its own Workspace, as decisions B1 to B5 require.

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
- **Conclusion:** feasible for the expected volume. If trial testing shows otherwise, moving the **ledger** to Cloudflare D1 or Queues needs the owner's approval first (#160). OD-3 approved D1 for temporary donor details only.

## Receipts (#163, T-089)
The receipt is an HTML email with a plain-text alternative, sent from the charity's own connected mailbox through the notification sender (`lib/notify/sender.ts`, #142). **No PDF:** nothing is generated, attached or linked as a PDF, and the email has no images, scripts or remote resources (owner decision, #126 and #163).

- **Content:** one line per fund (the fund's name from `content/funds.json` and its amount), the donor's contribution to processing costs as its own line when they added one, the total, the date the payment was captured, the PayPal capture reference, the Gift Aid reference when there is one, and the work reference. The charity's name, website, registration, contact address and colours come from `content/charity.json`. Every donor-controlled and fund-derived value is escaped; the wording is fixed.
- **The step:** `sendReceipt({ item, payload, sender, env })` reads the work item and the donor payload (passed in, never logged or stored) and returns an outcome; the caller records it with `receiptEvent` as a receipt-stage event (`stage-done` with the message id, `stage-failed` with a fixed category, or `stage-uncertain`). It never changes the work item and never touches the payment: a failed or uncertain receipt leaves the payment captured and the recording done.
- **Idempotency:** the receipt's reference is the work reference plus `-receipt` (`receiptKey`), sent as the `X-Notification-Ref` header, so every attempt for one donation carries the same reference and the charity can find it in its Sent folder. A receipt already `done` is never sent again.
- **Uncertain sends are not repeated automatically:** if a send timed out after the request reached Gmail, the receipt becomes `uncertain`, and the step does not send it again (the send-only Gmail access can't look in the Sent folder). The owner checks the Sent folder for the reference and resolves it manually (#165). This avoids a duplicate receipt; the owner may decide instead to allow a re-send after the retry delay.
- **Safety checks before sending:** the payment must be captured; the recording must be settled (`done` or `manual`); the fund lines and contribution must add up to the verified amount; every fund must exist. Otherwise nothing is sent (`rejected`, or an error for a caller mistake).
- **No receipt before the permanent record:** `sendReceipt` checks the recording itself, not only through the workflow (`dueStage`, `stage-started`). While the recording is `not-started`, `pending` (including a retry after failures), `in-progress` or `uncertain`, or the recording stage is missing or malformed, it returns `not-ready`: the sender is not called and `receiptEvent` gives no event, so the refusal is not counted as a failed receipt attempt (no retry backoff, no recovery entry) and the work item and payment are unchanged. A receipt is sent once the recording is `done` or the owner has resolved it (`manual`).
- **Trial restriction (server-side):**
  - `RECEIPT_MODE`: receipts go to any donor only when it is exactly `live`. Unset or any other value means restricted. Setting it to `live` needs the owner's approval.
  - `RECEIPT_TEST_RECIPIENTS`: in restricted mode, the only addresses that may receive a receipt (comma-separated, controlled internal test mailboxes approved in #150). Any other recipient gets a `rejected` outcome without sending. Restricted receipts have `[TEST]` at the start of the subject.
- **Not built yet:** calling the step from the retry processor, reading the payload from the temporary encrypted store (OD-3, #194), and the operator view and manual resolution (#165). Isolated trial testing needs the test mailbox and OAuth client (#132).

## Not yet built
- The Apps Script ledger adapter and its contract run against a sandboxed script.
- PayPal order creation and capture (#161).
- Recording (#162).
- Running the receipt step from the retry processor with the payload from the temporary encrypted store (#163, #165, #194).
- Checkout wiring (#164).
- The scheduler that runs the retry processor every minute, and alert delivery by email (#165; the processor, alerts and manual resolution themselves are built).

Real Workspace testing waits for the isolated trial resources (#132). Live payments need the owner's separate approval (#129).
