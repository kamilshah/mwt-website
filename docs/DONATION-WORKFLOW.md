# Donation workflow: state model and ledger (T-086, #160)

How an online donation moves from checkout to a verified payment, a record in the charity's own Sheet and an emailed receipt, and how it recovers from failures without charging anyone twice. The payment, recording and receipt steps (#161 to #165) all build on this.

**Status:** the state model (`lib/donation/workflow.ts`), the storage contract and its in-memory reference (`lib/donation/ledger.ts`) are built and tested, and so is the receipt step (`lib/donation/receipt.ts`, #163, see Receipts). The Apps Script ledger (`integrations/google-sheet/Donations.gs`) and its Cloudflare-side adapter (`lib/donation/appsScriptLedger.ts`) are built and pass the same contract tests in a sandbox; they are not deployed. The server side of PayPal order creation, capture and webhook handling (#161, T-087) is built and tested against a mocked PayPal, but stays switched off (see "PayPal order, capture and webhook" below). Recording in the donations Sheet and the feed into the Gift Aid Sheet's `Donations` tab (`lib/donation/recording.ts`, #162, #173) are built and tested in the same sandboxes, with a **proposed** column layout and field mapping that the Treasurer reviews before production use. The checkout page, the payment functions, the store and the scheduled run are connected in the code (T-104, T-096, T-106), and whole donations are tested in a browser with everything outside the site stood in for. `onlinePayment` is true for the sandbox trial only (T-109, #201), but none of it is configured: no setting below exists yet, so every site offers bank transfer. Nothing here takes a real payment, stores real donor data or sends a real email.

## One work item per checkout
A work item has an opaque reference (`DW-` plus 16 hex characters) and three independent stages:

| Stage | States | Rule |
|---|---|---|
| Payment | `pending` → `order-created` → `capture-pending` → `captured`; or `order-unknown`, `order-unresolved`, `capture-unknown`, `failed`, `cancelled` | `captured` means PayPal's capture was verified **server-side** (status, amount, currency, order). The browser's word is never enough. Once captured, a payment stays captured: nothing later can undo it or charge again. |
| Recording | `not-started` → `pending` → `in-progress` → `done`; or `uncertain`, `manual` | Starts once the payment is captured, and writes the charity's permanent record in its Sheet (#162). If the payment fails or is cancelled and there are donor details, it starts too and writes the failed/abandoned record instead (name, email and optional phone only, never the address; #120, #162). |
| Receipt | `not-started` → `pending` → `in-progress` → `done`; or `uncertain`, `manual` | Starts only after the recording is settled. HTML email from the charity's own account (#163). |

- **Idempotent:** applying an event that is already reflected returns the item unchanged (same version). A repeated request, a refreshed browser or a replayed webhook does nothing.
- **Uncertain outcomes are reconciled, never repeated blindly:** a capture that timed out becomes `capture-unknown`, and the next step is to ask PayPal what happened (`dueStage` returns `reconcile-capture`). An order whose creation timed out becomes `order-unknown` (see ["An order whose creation timed out"](#an-order-whose-creation-timed-out-t-098-190)). A Sheet write or email that timed out becomes `uncertain`, and the next step is a lookup before any second attempt.
- **PayPal idempotency keys** come from the work reference (`DW-…-create`, `DW-…-capture`), so a repeated call to PayPal is the same call.
- **Retries:** a failed stage is retried after 1 minute, 5 minutes, 15 minutes and 1 hour, then every 6 hours, until it succeeds or the owner resolves it manually (#121, owner 2026-12-06). Only the failed stage is retried. A failed stage is never discarded: while a stage has failed and isn't settled, the item is in the recovery view (`inRecovery`). Alerts start after 3 failed attempts at a step and repeat at most once a day (owner, 2026-12-22). The processor, alerts, replay and manual resolution are in `docs/DONATION-RECOVERY.md` (#165). The full contract is in `specs/03` REQ-PAY-001, "Delivery and recovery".
- **Abandoned steps:** a stage left `in-progress` is listed as due. While its worker holds the lease it is skipped; once the lease has expired (the worker died), the processor looks it up before repeating anything (#165).
- **Audit:** every change adds an entry (time, event, `system` or `owner`, and for a manual resolution its fixed reason code). A repeated event that changes nothing adds none, except the owner's request to retry a stage, which is recorded every time.

## Tracing a donation (T-125)
One reference follows a donation everywhere: `DW-` plus 16 characters, called the **donation reference**.

| Where | How it appears |
|---|---|
| The donor's screen | On the "paid" page and while a payment is being checked, with a request to quote it |
| The receipt email | "Donation reference", first in the details |
| PayPal | The invoice ID, which the donor sees too, and the custom ID |
| The donations Sheet | "Donation reference" in the `Donations` tab, and "Work reference" in `Workflow` |
| The Gift Aid Sheet | "Online donation reference" |

To look one up, use **Donation recovery → Find a donation** in the donations Sheet (`docs/DONATION-RECOVERY.md`). Donations made before T-125 have no invoice ID in PayPal; their custom ID holds the reference.

**A donor's own PayPal transaction ID isn't the charity's.** PayPal gives each side its own. Ask the donor for the invoice ID or the reference on the receipt.

## What is stored where
- **Work items (operational metadata):** references, amounts, states, attempt counts and times. **No** donor name, email, phone, address or declaration, ever.
- **Temporary donor payload:** the details needed to record the donation and send the receipt. It is held **encrypted in Cloudflare D1** (owner, OD-3 on #150, 2026-12-23; this replaces the earlier plan to use the charity's Google Workspace), referenced from the work item by `payloadRef`. It holds as few fields as possible, has a fixed expiry, and is removed only once nothing still needs it (`payloadRemovable`): for a captured payment, once recording and receipt are both settled; for a failed or cancelled payment, once its failed/abandoned record is confirmed or the owner has resolved it (audited). Until then the item stays active and isn't complete. It is never a permanent donor record, and is never written to logs, alerts, audit entries, analytics, URLs or CI. The store and its guarded deletion are built and tested against a local database (T-102, #194, see "The encrypted temporary store"). Checkout saves to it before PayPal is asked for anything (T-097, #189). What remains in D1's recovery history must be evidenced on the trial site (#201) before any real donor data is used.
- **The charity's permanent record:** the donation and any Gift Aid declaration in the charity's Sheet. It is kept for six years, subject to the compliance review in #120. The workflow never deletes it. Removing the temporary payload doesn't touch it.
- **Not changed here:** the existing four-year Gift Aid review in `GiftAid.gs`. Online donation rows fed to the Gift Aid Sheet follow it exactly as offline rows do. Reconciling it with the six-year decision waits for #120.

## Storage: the charity's Google Workspace through Apps Script
Cloudflare code depends only on the `WorkLedger` interface:
- `create` is idempotent;
- `update` is compare-and-set on the version;
- `claim` gives one worker an expiring lease, timed only by the ledger's own clock (T-103);
- `due` lists the work that's due;
- `settled` lists finished work whose temporary donor details are still to be removed (T-096).

`MemoryLedger` is the reference implementation for tests. `tests/helpers/ledger-contract.mjs` is the contract every adapter must pass.

The production adapter, `AppsScriptLedger` in `lib/donation/appsScriptLedger.ts`, makes one signed call per operation to an Apps Script web app (`integrations/google-sheet/Donations.gs`) on a restricted workflow Sheet in the charity's existing Google Workspace (see "Where it runs" below). It uses the same HMAC scheme as the Gift Aid Sheet (`lib/contact/sheet.ts`). It is chosen for the ledger because it needs no queue or paid service. The ledger holds no donor data. The charity's permanent record stays in its own Workspace, as decisions B1 to B5 require.

### Where it runs: access control and secret ownership (architecture choice for #160)
Decided 2026-12-07 under the owner's direction on #168: use the minimum safe approach in the **existing** Workspace. Nothing here is provisioned yet.

- **Ownership: nothing moves.** The donation Sheet (the private Gift Aid Sheet with its Donations tab) and `GiftAid.gs` are already owned by the MWT organisation account. The ledger uses the same organisation account and the same Workspace: no new account, no new Workspace and no ownership migration.
- **Choice: a separate, restricted script project with its own Sheet** ("Donation workflow"), created by the organisation account, rather than a `Workflow` tab inside the Gift Aid Sheet. Why this is the minimum safe option:
  - **Smaller blast radius.** The website can write to whatever its web app can reach. A separate project means a leaked `DONATION_LEDGER_SECRET` can at most change PII-free work items. It can't touch the declarations, the Donations tab or the HMRC claim tabs, and a leaked Gift Aid secret can't touch the ledger.
  - **Separate secrets and endpoints.** Each script has its own `WEBHOOK_SECRET` and web app URL, rotated independently. Request ids differ too (`GA-` for Gift Aid, `DR-` here), so a request sent to the wrong script is refused.
  - **Nothing changes in the Treasurer's records.** The ledger changes nothing in `GiftAid.gs` or the Sheet the Treasurer works in. The [Gift Aid Sheet feed](#the-gift-aid-sheet-feed-t-088-173) is a separate, additive change.
  - **No extra cost or service:** one more Sheet and script in the Workspace the charity already has.
- **Access-control assumptions** (checked when it is set up, not by code):
  - The organisation account owns the Sheet and the script. General access is **Restricted**: no link sharing, no domain-wide sharing, and it is kept outside any shared folder.
  - Editors are the organisation account and the Treasurer, as for the Gift Aid Sheet (`specs/05-gift-aid.md` §4). The Sheet holds no personal data, so it doesn't need wider restriction than that. It is the recovery view the owner and Treasurer read.
  - The web app is deployed **Execute as: Me** (the organisation account) and **Who has access: Anyone**, as for the Gift Aid script (`docs/GIFT-AID-SETUP.md`). This is safe because every request must carry a valid signature: an unsigned or wrongly signed request changes nothing.
  - The website has no other access to Google: no service account, no OAuth token and no Drive scope.
- **Secret-ownership assumptions:**
  - `WEBHOOK_SECRET` is made inside the script by `generateSecret`. It lives only in that script's Script properties and in Cloudflare as `DONATION_LEDGER_SECRET`, never in GitHub, chat, email, the execution log or the Sheet (see "Creating and changing the ledger secret" below).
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
  - `ledger.due` and `ledger.settled` return at most 50 items per call, oldest first. `start` begins the list that many items on and wraps round, so items past the first 50 can be reached (T-096).
- **Stored rows are checked again on every read.** A row isn't trusted because it was valid when written: people can edit the Sheet, and the schema can tighten. Before `get`, `create` (on an existing reference), `update`, `claim` or `release` returns or changes a row, the script checks:
  - the stored item against the complete current schema: exact keys, states, the audit-event allowlist (including the retry processor and owner-recovery events from #169, and a fixed resolution code only on an owner's manual resolution), at most 400 audit entries and the size limit;
  - that the item's reference and version match the row's Work reference and Version cells;
  - that the Lease cell is blank or exactly `{"worker":…,"until":…}`.

  A row that fails gets the fixed answer `corrupt-row`. Nothing is written: every check runs before any write, so a corrupt row is never partly changed and never gets a lease. A repeated `create` counts as idempotent only when the stored row is valid. `due` skips such rows (see the table below).

- **One clock for leases (T-103, #195).** The script decides whether a lease has ended, and when a new one ends, by its own time, read under the script lock. A `ledger.claim` request carries no time, and one that does is refused. So a website clock that is fast can't take over a step another worker holds, and a slow one can't keep a dead worker's lease alive.
- **`ledger.due` uses the caller's time, and that is safe.** The retry times it compares were written by the website's clock, so both sides use the same clock. It only lists work. A wrong clock may list an item early or late, but the lease still decides who may act on it.

### Creating and changing the ledger secret
Only the script's editors can do this. Setting it up for trial or production still waits for the owner's go-ahead (#132, #135).

1. Open the "Donation workflow" Sheet, then its script (**Extensions → Apps Script**). Keep the Sheet open in its own tab.
2. In the editor choose **`generateSecret`** and click **Run**. Then go to the Sheet's tab, where the dialogs appear.
3. If a secret already exists, it asks whether to replace it. Only **Yes** replaces it. **No**, or closing the dialog, changes nothing and shows nothing. After a replacement, the script refuses the website's requests until Cloudflare has the new secret.
4. Copy the secret from the dialog straight into Cloudflare as `DONATION_LEDGER_SECRET`. Don't paste it anywhere else. The dialog shows it once, and it is never written to the execution log.
5. **If you closed the dialog too soon,** copy the value from **Project Settings → Script properties** (`WEBHOOK_SECRET`), or run `generateSecret` again and choose **Yes**.

**If the secret may have been exposed** (for example pasted into a chat, an email or a screenshot), run `generateSecret` again, choose **Yes**, and update Cloudflare at once. The old secret stops working as soon as it is replaced. Then tell the owner, and check the `Workflow` and `Donations` tabs for anything you don't recognise. An earlier version of this function wrote the secret to the execution log. It was never deployed; if it was ever run, replace the secret in the same way.

### Checking the deployed trial script (T-114, #201)
`npm test` runs the ledger contract against `Donations.gs` in a sandbox. `npm run trial:ledger` runs the same contract against the **deployed trial script**, so that Google's own web app, locking and Sheet are checked too. It is run by hand, never in CI, and only with the trial copies.

1. Do it after the trial donations script is deployed and its secret is made, and **before `startProcessing`** (`docs/DONATION-RECOVERY.md`). If the scheduler is already on, run `stopProcessing` first: it would act on the made-up items.
2. On your computer, in a copy of this repository, run `npm ci`. Then create a file named `.dev.vars` (git ignores it) with `TRIAL_LEDGER_URL=` and `TRIAL_LEDGER_SECRET=`: the trial script's web app address and the same secret as `DONATION_LEDGER_SECRET` in the trial project. These have names of their own so that the website's settings are never used by mistake. Never put the production script's values here.
3. Run `npm run trial:ledger`. Each call goes to Google, and one test waits about 45 seconds for a lease to end, so it takes several minutes. It ends with exit code 0 (every test passed), 1 (a test failed) or 2 (it refused to start, and says why).
4. Paste the result into #201. It shows test names and made-up items only, never the address or the secret. Delete `.dev.vars` afterwards if you don't need it.

- **What it writes:** about 40 made-up rows in the trial Sheet's `Workflow` tab, with no donor details. Each is marked finished after its test, so nothing acts on them later. They can stay, or be deleted by hand.
- **It refuses to start** if the Sheet already lists work due, from a trial donation or from an earlier run that was stopped part-way. In the second case, delete the rows below the headings of the trial Sheet's `Workflow` tab and run it again.
- **Two differences from the sandbox run:** Google's clock can't be moved, so one test with a real lease replaces the two that move the clock. The test with 112 items is shown as skipped, because it needs too many calls.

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
| Corrupt or unreadable row (for example a hand-edited Item or Lease cell) | skipped and counted by `due` (`unreadable`, for an alert: T-100); every other operation answers `corrupt-row` (certain: nothing was written) | The ledger never guesses, repairs or deletes a row it can't trust. The row stays in the Sheet as it was, for the owner to resolve manually (#165; only the owner can settle a step, #193). Counting such rows in alerts is part of #165 |
| Backup alert claims (T-100) | one per mailbox, at most 60 (a list holds at most 20 mailboxes); a period of 1 minute to 31 days | Used only while the alert history in Cloudflare can't be reached (`docs/DONATION-RECOVERY.md`, "Alerts"). Kept in the script property `ALERT_CLAIMS`: a one-way hash of the mailbox, a random id and a time. No tab, address or donor data |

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
- **Conclusion:** feasible for the expected volume. If trial testing shows otherwise, moving the **ledger** to Cloudflare D1 or Queues needs the owner's approval first (#160). OD-3 approved D1 for temporary donor details only.

## Receipts (#163, T-089)
The receipt is an HTML email with a plain-text alternative, sent from the charity's own connected mailbox through the notification sender (`lib/notify/sender.ts`, #142). **No PDF:** nothing is generated, attached or linked as a PDF, and the email has no images, scripts or remote resources (owner decision, #126 and #163).

- **Content:** one line per fund (the fund's name from `content/funds.json` and its amount; a daily-rate line also shows the stored days and rate, such as "30 days at £7.00 a day"), the donor's contribution to processing costs as its own line when they added one, the total, the date the payment was captured, the PayPal capture reference, the Gift Aid reference when there is one, and the work reference. The charity's name, website, registration, contact address and colours come from `content/charity.json`. Every donor-controlled and fund-derived value is escaped; the wording is fixed.
- **The step:** `sendReceipt({ item, payload, sender, env })` reads the work item and the donor payload (passed in, never logged or stored) and returns an outcome; the caller records it with `receiptEvent` as a receipt-stage event (`stage-done` with the message id, `stage-failed` with a fixed category, or `stage-uncertain`). It never changes the work item and never touches the payment: a failed or uncertain receipt leaves the payment captured and the recording done.
- **Idempotency:** the receipt's reference is the work reference plus `-receipt` (`receiptKey`), sent as the `X-Notification-Ref` header, so every attempt for one donation carries the same reference and the charity can find it in its Sent folder. A receipt already `done` is never sent again.
- **Uncertain sends are not repeated automatically:** if a send timed out after the request reached Gmail, the receipt becomes `uncertain`, and the step does not send it again (the send-only Gmail access can't look in the Sent folder). The owner checks the Sent folder for the reference and resolves it manually (#165). This avoids a duplicate receipt; the owner may decide instead to allow a re-send after the retry delay.
- **Safety checks before sending:** the payment must be captured; the recording must be settled (`done` or `manual`); the fund lines and contribution must add up to the verified amount; every fund must exist. Otherwise nothing is sent (`rejected`, or an error for a caller mistake).
- **No receipt before the permanent record:** `sendReceipt` checks the recording itself, not only through the workflow (`dueStage`, `stage-started`). While the recording is `not-started`, `pending` (including a retry after failures), `in-progress` or `uncertain`, or the recording stage is missing or malformed, it returns `not-ready`: the sender is not called and `receiptEvent` gives no event, so the refusal is not counted as a failed receipt attempt (no retry backoff, no recovery entry) and the work item and payment are unchanged. A receipt is sent once the recording is `done` or the owner has resolved it (`manual`).
- **Trial restriction (server-side):**
  - `RECEIPT_MODE`: receipts go to any donor only when it is exactly `live`. Unset or any other value means restricted. Setting it to `live` needs the owner's approval.
  - `RECEIPT_TEST_RECIPIENTS`: in restricted mode, the only addresses that may receive a receipt (comma-separated, controlled internal test mailboxes approved in #150). Any other recipient gets a `rejected` outcome without sending. Restricted receipts have `[TEST]` at the start of the subject.
- **Who calls it:** the scheduled run, with the details from the temporary encrypted store (T-096, #188, `docs/DONATION-RECOVERY.md`). For a donation with Gift Aid it first sends the [declaration's confirmation](#the-gift-aid-declaration-made-at-checkout-t-110-225), if that is still owed. It sends from `CONTACT_FROM_EMAIL` with the Gmail settings the forms use. The owner settles an uncertain receipt from the "Donation recovery" menu (T-101, #193). Isolated trial testing needs the test mailbox and OAuth client (#132).

## PayPal order, capture and webhook (T-087, #161)
Built and tested with a mocked PayPal only. **Not configured:** the functions answer 503 until the donations Sheet's address and secret and PayPal are configured. Making an order and taking a payment also need the encrypted store to be configured (see Connections below). Order creation also refuses while `onlinePayment` is false, `minimumGiftGbp` is null or a fund in the basket has no code. No sandbox or live credentials are in the repository.

### Pricing (`lib/donation/pricing.ts`)
- **Input:** the browser sends `{ lines: [{ slug, amountPence }], contribution, turnstileToken }`, plus an optional `currency` that must be `GBP`, and the donor's part described in ["Saving the donor's details at checkout"](#saving-the-donors-details-at-checkout-t-097-189). It sends no prices, totals or fund names; any other field is refused (400).
- **Checks:** unknown or repeated funds, amounts that are not whole pence from 1p to the basket limit, more lines than the basket allows, and other currencies are refused (422).
- **Minimum and days:** each line must be at least the minimum gift, except a fund with a daily rate (Fidyah and Kaffarah), which must be a whole number of days from 1 to 366, as in the basket. The line keeps the rate and the number of days it was priced at (`dailyRatePence`, `days`; T-111, #180), and both are `null` for every other fund.
- **Prices:** fund names and codes come from `content/funds.json`, and the minimum gift and contribution from `content/checkout.json`. Amounts are integer pence throughout.
- **Donor contribution:** `donorContributionPercent` (2%, owner decision 2026-12-06, #131 and #161; Treasurer to review) of the donation. It is itemised as its own line and removed when the donor unticks it.
  - It is a gift to the charity. It is never described as, or calculated as, PayPal's fee.
  - **Rounding:** to the nearest penny, halves up, in whole hundredths of a percent, so there's no floating-point error. For example, 2% of £10.25 is 20.5p, which becomes 21p.
- **Fails closed:** when a setting is missing, the result is `not-ready` with the setting names only (for example `onlinePayment`, `minimumGiftGbp`, `fundCode:<slug>`), and no order is created.

### PayPal client and the live switch (`lib/paypal/client.ts`)
- **Environment:**
  - The sandbox (`https://api-m.sandbox.paypal.com`) is the default.
  - The live API (`https://api-m.paypal.com`) is used only when `PAYPAL_MODE` is `live` **and** `PAYPAL_LIVE_APPROVED` is `true`. The second setting is the owner's switch (#129); no developer, agent or CI job sets it.
  - Any other combination is a configuration error, and no PayPal call is made at all. For example, `live` without approval, or approval without `live`.
- **Cloudflare settings (names only; values live in Cloudflare, never in the repository):** `PAYPAL_MODE`, `PAYPAL_LIVE_APPROVED`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID` and `TURNSTILE_SECRET_KEY`.
- **Calls:**
  - OAuth client credentials.
  - Create order: intent CAPTURE, GBP, one purchase unit with an item per fund (the fund code as SKU) plus the contribution line, `custom_id` and `invoice_id` set to the work reference (PayPal shows the invoice ID to the donor, T-125), and `PayPal-Request-Id` set to `DW-…-create`. It says that a donation has no delivery address (`NO_SHIPPING`, T-122, #267); otherwise PayPal uses the one on the payer's account.
  - Get order.
  - Capture: `PayPal-Request-Id` set to `DW-…-capture`, with `Prefer: return=representation`.
  - Webhook signature verification: the event is sent back to PayPal byte for byte.
- **Failures:** each one is one of `timeout`, `unavailable`, `rejected`, `invalid-response` or `misconfigured`. PayPal's tokens and credentials are never logged or returned. From an error body only PayPal's own codes are taken (the issue and the debug ID), and only the trial site's telemetry keeps them (T-120, `docs/TELEMETRY.md`).

### Verification (`lib/paypal/verify.ts`)
A payment is **paid** only when all of these hold:
- the order id is the stored one;
- the order is `COMPLETED`, with one purchase unit and one capture;
- the capture is `COMPLETED`;
- its amount equals the server-calculated total in GBP, compared in pence;
- its `custom_id` is the work reference;
- its capture ID has the form the workflow stores (10 to 32 capital letters and digits, with at least one letter). A completed capture with any other ID is left for a person to check, never recorded as paid.

Anything else is not paid:
- a `PENDING` capture is still awaited;
- a declined or failed capture is failed;
- a mismatch is left for a person to look at.

The actual PayPal charge (`paypal_fee`) is read separately from the donor's contribution, so recording (#162) can reconcile it. The 1.4% + £0.20 domestic pricing must be checked against the charity's account before live use and is never charged to donors.

### Endpoints (`functions/api/donate/`)
| Endpoint | What it does |
|---|---|
| `POST /api/donate/order` (`functions/api/donate/order.ts`) | Same origin, at most 10,000 UTF-8 bytes, JSON only. It refuses with 503 before using the Turnstile token if the ledger, the details store, PayPal or Turnstile isn't configured. It prices the basket, checks the donor's details, then checks Turnstile server-side (action `donate`). It **stores the work item and the donor's details before calling PayPal** (T-097, #189), creates the order and records `order-created`. It returns `{ ok, workRef, orderId, approveUrl, totals }` with itemised server totals and the address of PayPal's page for the order (T-134). **Idempotent:** see ["Saving the donor's details at checkout"](#saving-the-donors-details-at-checkout-t-097-189). A rejected order is marked `failed`. If PayPal gives no answer or an unreadable one, the item becomes `order-unknown` and the answer is 202 `order-unknown`: nothing has been charged, and the donor is asked to check again and not to start a new donation (T-098). |
| `POST /api/donate/capture` (`functions/api/donate/capture.ts`) | Body `{ workRef }`, and optionally `orderId`, which must then match the stored order. With `lookFirst: true` PayPal is asked before anything is recorded, and an order the donor hasn't approved stays as it was. Only an order that matches the work item and is approved is then captured: one already paid is recorded without another capture, and a mismatch, an unreadable answer or a pending payment takes nothing (T-134). After a refresh the page has only the reference (T-104). **While `onlinePayment` is off it never calls PayPal,** also for an order made before the switch: it reports a payment already captured, from the ledger alone, and otherwise answers 503. **Idempotent:** an item that is already captured returns the same success with no PayPal call. One worker at a time holds the ledger lease; a concurrent request gets 202 "pending". `capture-pending` and `capture-unknown` items are reconciled with GET order **before** any capture; they are captured again only if PayPal shows the order approved and never captured, with the same `PayPal-Request-Id`. Otherwise it records `capture-requested`, captures, verifies and records `capture-verified` or `payment-failed`. A timeout records `capture-unknown` and returns 202 "pending". Responses: 200 captured, 202 pending, 402 declined, 409 not approved or closed, 404 unknown, 502 not verified, 503 unavailable. |
| `POST /api/donate/webhook` (`functions/api/donate/webhook.ts`) | Verifies the signature with PayPal first. An unverified event gets 400 and is not processed. If PayPal can't be asked, or the item is busy, the answer is 503 so PayPal sends the event again. `PAYMENT.CAPTURE.COMPLETED` reconciles the item named by `custom_id` with GET order and the same checks; it never captures, and a replay is a no-op. **`CHECKOUT.ORDER.APPROVED` captures the payment** of a donor who approved it on PayPal's page and may never come back (T-134): the same steps, lease, checks and `PayPal-Request-Id` as the capture endpoint, so it is taken once whichever comes first. It captures nothing while `onlinePayment` is off or the details store isn't configured. It checks earlier payments even while `onlinePayment` is off (owner, 2026-12-28, #161; `specs/04` §3). Other event types get 200 and are ignored. |
| `GET /api/donate/config` (`functions/api/donate/config.ts`) | Tells the basket page whether PayPal payment is available (T-105, #197; T-134). It also returns PayPal's public client ID, which the page no longer uses. 503 unless `onlinePayment` is true and PayPal's settings are valid. Never returns the secret, the webhook ID or the mode. |

- **Logs:** fixed labels and status codes only. They never include baskets, tokens, PayPal bodies or donor details. Cloudflare doesn't store them; on the trial site they are normally kept for under 30 days, with donation references (T-120, `docs/TELEMETRY.md`).
- **Rate limiting:** apply a Cloudflare rate-limiting rule to `/api/donate/*` as for the forms. The approved approach is decided in #134; the rule is planned.
- **PayPal's own page, in the same tab (T-134).** The site loads no PayPal script and opens no pop-up. The order tells PayPal to take payment at once (`user_action: PAY_NOW`) and where to send the donor back to: `/donate/basket/?paypal=approved` or `cancelled`, with the work reference (`lib/donation/paypalReturn.ts`), on the same site that made the order.
  - PayPal adds its own order and payer ids. The page ignores them and removes everything from the address at once. An address never proves a payment: the server asks PayPal.
  - The work reference is there so that the outcome is found even if the donor comes back in another browser.
  - If the site can't take PayPal payments, or doesn't answer within 15 seconds (`components/donation/usePayPalReady.ts`), the donor is told and offered bank transfer.
  - **PayPal app setting needed:** the webhook must send both `PAYMENT.CAPTURE.COMPLETED` and `CHECKOUT.ORDER.APPROVED`. Without the second, a donor who approves and never comes back is not charged, and the checkout closes after 24 hours.
- **Connections (T-106):** `connectedLedger` and `connectedStore` in `lib/donation/http.ts` make the connections from the Cloudflare settings. A missing or malformed setting means no connection.
  - **Order** needs PayPal, the verification check, the ledger and the store. Without any one it answers 503 and contacts nothing.
  - **Capture** needs PayPal, the ledger and the store. Without the ledger it answers 503 and contacts nothing. Without the store it never contacts PayPal, so no money is taken: it reports a payment already captured, from the ledger alone, and otherwise answers 503. With both but without PayPal it answers 503 and contacts nothing. It checks only that the store's database and key are set and well formed. It doesn't open the store or check that this donation's details are there and can be read: the scheduled run does that when it records the donation.
  - **Webhook** needs PayPal and the ledger, and answers 503 without them. For a payment already taken it doesn't need the store, because that must be noted even while the store isn't configured. To capture an approved order it does (T-134). It never reads the donor's details.
- **Late captures:** a capture reported COMPLETED for an item already `failed` or `cancelled` is logged as `closed` for the manual-resolution workflow (#165).

## The encrypted temporary store (T-102, #194)
Donor details wait here between checkout and the permanent record. The contract is `lib/donation/temporaryStore.ts` and the Cloudflare D1 adapter is `lib/donation/d1Store.ts`. Neither contains anything specific to this charity, so both can move to another project or be replaced by another store. No database or key exists yet: the owner creates them before the trial.

**One table, nothing readable in it** (`integrations/cloudflare-d1/donation-store/0001_temporary_details.sql`). Each row has the two opaque references, a status (`held` or `removed`), the key version, a nonce, the encrypted contents and three dates.

**Encryption.**
- The website encrypts the details before they reach the database, with AES-256-GCM and a new random nonce for every record.
- The work reference, the details' own reference and the key version are bound to the record. Contents that are altered, or moved to another donation's row, can't be read.
- **Keys:** `DONATION_STORE_KEY` is a Cloudflare secret in the form `<version>:<32 random bytes in base64>`. It is never in the database, the repository, chat or email.
- **Changing the key:** move the current value to `DONATION_STORE_KEY_PREVIOUS`, then set a new `DONATION_STORE_KEY` with the next version number. Old records stay readable and new ones use the new key. Remove the previous key once no record that used it is still held.
- **Losing the key** makes every held record unreadable. A paid donation that isn't recorded yet would then need its details from PayPal or the donor.

**Off unless complete.** The store is off when the database or key is missing, a key is malformed, or both keys have the same version. Checkout must then refuse before anything is charged (#189). Trial and production each have their own database and key.

**Operations.**
- `save` stores once and never overwrites. If the database doesn't answer, the result is `uncertain`, never `saved`.
- `read` needs both references. A record it can't decrypt is `unreadable`.
- `remove` asks a settlement gate first; the store can't be created without one. It then empties the contents and keeps the row marked `removed`, so the same reference can never be used to store details again.
- `overdue` lists references and dates only.

**When removal is allowed** (`donationSettlementGate`). It reads the work item afresh, and all of these must hold:
- the work item names these details, and its workflow is complete;
- the permanent record is looked up in the charity's Sheet and every line is there, or the owner settled the recording by hand and the audit shows it;
- anything else, including a lookup that can't tell, keeps the details.

**The 30-day date (owner, 28 December 2026, [#150](https://github.com/kamilshah/mwt-website/issues/150#issuecomment-8156512142)).** Details are normally removed as soon as the donation is recorded and receipted. A paid donation that can't be recorded keeps its details, with daily alerts, and the owner must settle it within 30 days. The date never deletes anything. `reviewOverdueDetails` goes through records past their date, removes any that are settled and reports the rest by reference. Abandoned checkouts are closed at 24 hours (#191).

**What remains after removal.**
- Cloudflare D1 can restore a database to any point in its recovery history: [7 days on the free plan and 30 days on the paid plan](https://developers.cloudflare.com/d1/reference/time-travel/). The owner accepted 7 days on the free plan. During that time the encrypted contents could be restored, and read by someone who also has the key.
- An export of the database holds whatever was in it when it was made, still encrypted. Don't make exports of this database.
- So say "removed from the store, and from Cloudflare's recovery history after 7 days", never "fully deleted". Evidence from the trial site is recorded under #201 and in #120, and the privacy policy uses the same wording (#177).

## The checkout page (T-104, #196)
`/donate/basket/` has these steps while `onlinePayment` is on. While it is off, the form checks the details, sends nothing and offers bank transfer. Going to PayPal's real page and back hasn't been tried yet: that is part of the trial (#201).

| Step | What the donor sees | What happens |
|---|---|---|
| Form (`components/donation/Checkout.tsx`) | Basket, details, Gift Aid, the 2% box and the verification check | "Continue to payment" checks the fields, then calls `/api/donate/order`. Only one request runs at a time |
| Check and pay (`components/donation/PaymentSteps.tsx`) | The server's fund lines, contribution and total, with "Continue to PayPal" | This tab goes to PayPal's page for the order the server already made, and PayPal sends the donor back (T-134). Cancelling changes nothing, and the same order can still be paid |
| Checking | "We're checking your payment. Please don't pay again." | The page calls `/api/donate/capture` with the work reference, then again after 2, 4, 8, 15, 30 and 60 seconds. After that the donor can ask |
| Paid | Thank you, with the funds and amounts | The basket is cleared. The receipt "will" be sent; the page doesn't know when it has been |

**Rules** (`components/donation/useDonation.ts`, `lib/donation/checkoutClient.ts`):
- **Only a clear answer ends "checking".** Captured, declined, never approved or closed, and not found are clear. Anything else, including a lost connection, still counts as checking.
- **One submission id for one set of answers.** The same answers sent again get the same order. A changed answer, or an order that can't be used again, gets a new id.
- **A refresh, the back button or a second tab never makes another order for the same donation.** With the same basket, the page goes back to "Check and pay" with the order already made, and says it is the donation started earlier. If the order's answer never arrived, sending the form again uses the same submission id, so the server gives back the same order. A new order is made only when the donor changes the basket or their details, or the order can't be used any more.
- **Back without word from PayPal** (the back button, or a tab closed on PayPal's page): the donor may have paid. The page asks the server with `lookFirst` before it offers the order again, and never says "nothing has been charged" until PayPal has confirmed it.
- **A browser that doesn't keep data:** finding that payment depends on the order this browser remembers. So the page saves it and reads it back before it makes an order, and again before it goes to PayPal. If the browser refuses, the donor stays on the page, is told why, and is offered bank transfer. Nothing has been charged.
- **The form is empty after a declined payment or a cancelled one.** The donor left the page, and their details are never kept in the browser. After cancelling, the order can still be paid without them.
- **What the browser keeps before payment:** `{ submissionId, at, lines, order, left }` under `donation-open-order-v1`: the random submission id, the time, the basket's fund slugs and amounts, and the server's order (work reference, PayPal order id and page, fund names and totals), and whether the donor has left for PayPal with it. It is saved before the request is sent, and removed once there is a clear answer. It lasts 6 hours, the time PayPal gives a donor to open an order ([specification](https://github.com/paypal/paypal-rest-api-specifications/blob/main/openapi/checkout_orders_v2.json)).
- **What the browser keeps after approval:** `{ workRef, at }` under `donation-approved-v1`, for 24 hours or until there is a clear answer. While it is there, every tab shows "checking" instead of the form. No donor details are ever kept.
- **Focus** moves to the heading of each step, to a message about the payment, and to the list of problems.

## Saving the donor's details at checkout (T-097, #189)
`functions/api/donate/order.ts` saves the donor's details in the encrypted store before it asks PayPal for anything. The rules are in `lib/donation/checkoutDetails.ts`, which has nothing specific to this charity. Without a configured store and ledger the endpoint answers 503 (T-106).

**What the browser sends, besides the basket:**
- `submissionId`: a random UUID the page makes for one attempt to donate. The page keeps it for a retry and makes a new one when the donor changes anything.
- `donor`: `title`, `firstName`, `surname`, `email`, `phone`, `houseNameOrNumber`, `street`, `town`, `postcode` and `country`, all text. Title and phone may be blank.
- `giftAid`, `declaration`, `emailUpdates` and `noPost`: true or false.

A missing, extra or wrongly typed field is refused (400). The values are then checked with the form's own rules (`lib/donation/donor.ts`), plus an optional phone number of at most 30 characters. A problem is answered with 422 and a fixed message for each field; what the donor typed is never repeated.

**What is stored:** `{ v, donor, order }`. `donor` is the checked details and the two contact preferences. `order` is the donation as the server priced it: fund lines, the donor's contribution, whether Gift Aid was claimed, the version of the wording the donor agreed to, and the declaration's own `GA-` reference (T-110). Each line holds the daily rate and days it was priced at, so recording, a retry and the receipt never work them out from today's rate (T-111, #180). They are checked again when read back: rate × days must equal the amount.

**Order of work.** The work item is stored first, holding only the opaque reference to the details. Then the details are saved. If the save fails, PayPal is not called and the donor is asked to try again. If its outcome is unknown, the details are read back and must match before PayPal is called.

**The same submission twice (`lib/donation/submission.ts`).** Both references come from a one-way hash of `submissionId` and the basket as the server priced it, so a repeat finds the same work item and details:
- the same details and basket: the same PayPal order is returned, with one stored record;
- different details: 409 `changed`; the page starts again with a new `submissionId`;
- a changed basket: a different donation with its own record and order. It never gets the earlier basket's order;
- the checkout was closed: 409 `expired`, and they can start again;
- the payment has already gone further: 409 `already-started` with the work reference, and never a second order.

**Reading them back.** `storedDetailsSource(store)` is the recorder's details source. The payment date is the time the payment's outcome was verified, from the work item's own audit. If the store can't answer, it throws, so the step is tried again later.

## An order whose creation timed out (T-098, #190)
PayPal may have made the order even though its answer was lost. Making another would leave two. No money is at risk: the donor never received an order to approve, and an item with no order id can't be captured.

- **`order-unknown`:** creating the order timed out, PayPal was unavailable, or its answer couldn't be read.
- **Asking again:** the processor sends the same request with the same `PayPal-Request-Id`, so PayPal answers with the first order, or makes it if it never did. `lib/donation/orderRecovery.ts` rebuilds the request from the order saved at checkout, never from today's prices, and sends nothing if the total differs from the work item's.
- **When:** 1, 6, 21 and 81 minutes after checkout started (the owner's retry delays, one after another), and a last time after 5 hours. If the scheduler was down, a missed check runs once at the next run.
- **When it must stop:** PayPal's [specification for creating an order](https://github.com/paypal/paypal-rest-api-specifications/blob/main/openapi/checkout_orders_v2.json) says "The server stores keys for 6 hours". Its [general page](https://developer.paypal.com/api/make-api-requests/) says up to 45 days. The shorter one is used, with a margin: after 5 hours 30 minutes neither the processor nor the website sends the request (`ORDER_SEND_LIMIT_MS`).
- **Answers:** an order found becomes `order-created`; a refusal becomes `failed`. Anything else waits for the next check, and after the last one the item becomes `order-unresolved`.
- **`order-unresolved`:** listed in the recovery view until the owner closes it (`docs/DONATION-RECOVERY.md`). It can't become an order or a payment, so a late answer changes nothing.
- **While `onlinePayment` is off,** nothing is sent. The item waits, and becomes `order-unresolved` at its last check.
- **The donor's next try:** sending the same form again returns the order once it is known. After the limit, or once the item is unresolved, the answer is 409 `expired`: nothing was charged, and they can start again.

The scheduled run (T-096, #188) makes the checks. The owner closes one from the "Donation recovery" menu (T-101, #193).

## A checkout that nobody finished (T-099, #191)
A checkout still `pending` or `order-created` is closed 24 hours after it started (owner, 22 December 2026; `CHECKOUT_EXPIRY_MS` in `lib/donation/workflow.ts`, with the same number in `Donations.gs`). The scheduled run (T-096) does it, under the item's lease. While it can't be closed, it is tried again in the first five minutes of each later hour, counted from when it started. The scheduled run comes once a minute, so that can be up to five read-only questions to PayPal an hour.

| What is found | What happens |
|---|---|
| PayPal shows a verified payment | It carries on as a paid donation. It is never marked abandoned. |
| PayPal shows the order, and nothing was captured | The payment becomes `cancelled`. The abandoned record is written, with no address. Only then are the donor's details removed. |
| PayPal no longer has the order | The same, but only while the item is `order-created`. Every capture request is recorded before it is sent, so an order in that state was never captured. An item that did ask for a capture stays `capture-unknown`. |
| PayPal can't be reached, or its answer doesn't match the donation | Nothing changes. |
| No order was ever made | It is closed without asking PayPal: there is no order id to ask about, and none reached the donor. If their details were never saved either, there is no record to write. |

- **Why 24 hours is safe:** PayPal's [specification](https://github.com/paypal/paypal-rest-api-specifications/blob/main/openapi/checkout_orders_v2.json) gives a donor 6 hours to reach PayPal and 6 more to approve and pay, unless PayPal has set a longer time for the account. How PayPal answers for an old order is checked in the trial (#201).
- **An order whose creation timed out** follows the section above first. Once found, it is closed like any other. If it is never found, only the owner closes it.
- **If the donor comes back:** the capture endpoint answers 409 `closed`, and the order endpoint 409 `expired`. Nothing is charged, and they can start again. No email is sent.
- **A repeat that comes too late to create an order** (5 hours 30 minutes) is refused before any details are saved.

## Recording the donation (T-088, #162)
The recording step writes the charity's permanent record. It uses the same donations Sheet and script as the ledger. The donor's details arrive in the signed request; the script keeps no temporary copy (owner, OD-3 on #150, 2026-12-23).

**Recorder (`lib/donation/recording.ts`).** `donationRecorder(env, fetch, { details })` uses two signed web apps: the donations Sheet (the same web app and secret as the ledger) and the Gift Aid Sheet (`GIFTAID_SHEETS_WEBHOOK_URL` and `GIFTAID_SHEETS_WEBHOOK_SECRET`, as the Gift Aid form uses). It is `{ status: 'off' }` unless **both** are configured: online donations and Gift Aid launch together, so a donation is never recorded without its Gift Aid feed. Its methods:
- `record(item)` accepts only a work item whose payment the server verified as `captured`. A client's claim is never enough. Anything else is refused before any call. The fund lines plus the donor's fee contribution must add up to the amount charged. It writes the donations Sheet first, then feeds the Gift Aid Sheet; it is `done` only when both are written.
- `recordUnsuccessful(item)` records a payment that failed (status `Failed`) or a checkout that was cancelled (status `Abandoned`). It is never fed to the Gift Aid Sheet: no money was received.
- `lookupRecord(item)` says whether a capture, or a failed or abandoned payment, is recorded. The processor calls it before repeating a write that was `uncertain`. For a capture, both Sheets must be complete.

**Processor steps (#165).** `record`, `recordUnsuccessful` and `lookupRecord` take the work item only and are bound, so they can be passed to the retry processor (#165) as its steps. Their answers use the processor's types:
- steps: `{ status: 'done', ref }` (the work reference, `DW-` plus 16 hex characters), `{ status: 'failed', failure }` with a fixed category (`rejected`, `misconfigured`, `unavailable` and so on), or `{ status: 'uncertain' }` (look up before retrying);
- lookups: `{ status: 'done', ref }`, `{ status: 'not-done' }` (nothing or only some lines recorded: repeating adds only the missing lines) or `{ status: 'failed', failure }` (could not tell, or a conflict).

The donor's details, fund lines, payment date, the donor's fee contribution and the Gift Aid association come from the injected `details` source; a second argument can pass them directly. In production the source reads the encrypted temporary store (OD-3, #194), so the store can change without changing this step (`lib/donation/d1Store.ts`). With no source the step fails as `misconfigured`, and when the source knows nothing it fails as `rejected`, writing nothing. Checkout fills the store (T-097, #189).

**Duplicate safety.**
- Every row has a record key: `<PayPal capture ID>#<line>`, or `<work reference>#failed#<line>` (or `#abandoned#`).
- Under the script lock, `donation.record` checks the lines already recorded and appends only the missing ones. A retry, a duplicate webhook or a retry after a timeout appends nothing. After a partial Sheet failure, only the missing lines are added.
- **A repeat must match every immutable field** of the lines already recorded (#173): work reference, line number and count, status, capture ID, order ID, fund name, code and slug, amount, daily rate and days, currency, the line-1 contribution and total, and the Gift Aid flag and reference. The payment date and the donor's details are not compared: the Treasurer may correct them by hand in the Sheet, and a correction must not make a later repeat of the same donation fail. Nothing is lost by this, because a repeat never changes a row already there. The Gift Aid Sheet feed is stricter: it does compare the donor's email, surname and postcode, because matching depends on them (see below).
- The script refuses with the fixed code `conflict` (mapped to `rejected`), and writes nothing, when:
  - a recorded line differs in any of those fields;
  - the number of lines differs;
  - a capture is already recorded under another work reference;
  - a different capture, or a different outcome, is recorded for the work reference;
  - a Gift Aid reference is already attached to another donor's donation. The same donor (the same email, or the same surname and postcode) may use one declaration for several donations (DD-4, T-110).
- **Lookups never over-report.** `donation.lookup` answers `none`, `partial`, `complete` or `conflict`. A duplicate record key, rows that disagree on the line count, a line number beyond the count, or any of the conflicts above is `conflict`, never `complete`. It is `complete` only when every line from 1 to the count is there exactly once.
- Once the temporary details have been deleted, `lookupRecord` still reports the donation as recorded: it needs no donor details.

**The donor's details in the request.**
- **Completed:** exactly title, first name, surname, email, phone (may be empty), house name or number, street, town, postcode (may be empty overseas), country, and the two contact preferences (email updates, no post).
- **Failed or abandoned:** exactly title, first name, surname, email and phone. The recorder never sends the address or preferences, and the script refuses a request that has them.
- Any other field, a missing field, an oversized value or a control character is `bad-request`, and nothing is written.
- **Where they go:** only into the rows of the Donations tab. They are never in the `Workflow` tab, an answer, an error or a log.
- **Deleting the temporary copy** is the encrypted store's job (#194). That store refuses deletion until the record is written (or the owner has resolved it, audited) and, for a capture, the receipt is settled (`payloadRemovable`).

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
| Title, First name, Surname, Email, Phone | From the request | From the request (for donation-related follow-up only) |
| House name or number, Street, Town or city, Postcode, Country | From the request | **Blank: the address is never sent or kept** (owner, 2026-12-06) |
| Email updates, No post | `Yes` or `No` | Blank |
| Fund, Fund code, Fund slug | From `content/funds.json` | Same |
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
| Daily rate (£), Days | For a fund with a daily rate: the rate and number of days at checkout, whose product is the amount (T-111, #180). Blank for other funds | Same |
| Provenance, Verification | `Website checkout`; `Verified with PayPal` (T-108, #200). Added so that a gift recorded by hand could later use the same columns, with its own channel, who entered it and whether it was checked | `Website checkout`; `Not paid` |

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
- **Idempotent by capture ID and line:** a repeat appends nothing, a partial failure is completed by the repeat, and a repeat that differs in date, amount, fund, channel, donor email, surname, postcode, Gift Aid flag, checkout reference or line count is a `conflict` that writes nothing. Lookups never report a duplicate key or extra line as complete.
- **Only completed, verified captures** are sent. Failed and abandoned payments are never sent.

**Field mapping (PROPOSED: the Treasurer reviews it before production use).** One row per fund line, in the tab's existing columns:

| Column | Online donation |
|---|---|
| Date | PayPal capture time |
| Amount (£) | This fund line's amount. Never the donor's fee contribution, and never a PayPal fee: both stay in the donations Sheet |
| Fund | Fund name from `content/funds.json` |
| Channel | `PayPal (website)` |
| Donor email, Surname, Postcode | From the donor's details (the fields `matchDonations` uses). No other donor details are sent |
| Gift Aid | `Yes` or `No`, as the donor chose |
| Matched declaration | Left blank for `matchDonations`, so it matches the donation, records the `GA-` reference and moves "Last donation date" forward exactly as for an offline row |
| Notes | `Online donation, line N of M`; the Treasurer may add to it |
| Claimed in | Blank until `exportGiftAidClaim` claims it |
| Online record key | `<capture ID>#<line>`: the duplicate check (new column, after "Claimed in") |
| Online donation reference | Work reference (`DW-…`) |
| Online lines | Number of fund lines in the donation |
| Online checkout declaration | The `GA-` reference of the declaration, if any. Several donations by the same donor may share one (DD-4, T-110) |

The four new columns are added after "Claimed in" on the first online row; existing columns never move. If one of those positions already holds something else, the script refuses (`layout`) and writes nothing.

**For the Treasurer to review (later gate):** the mapping above; the declarations below; whether every completed online donation should be sent (as now, so "Last donation date" also moves for donations without Gift Aid, which `matchDonations` will highlight as unmatched when the donor has no declaration) or only those with Gift Aid; and whether the fee contribution is ever claimable.

## The Gift Aid declaration made at checkout (T-110, #225)
Built and tested with stand-ins; not deployed. When a donor ticks Gift Aid and pays, their declaration is saved in the Gift Aid Sheet's `Declarations` tab before the donation is recorded, so both donation rows carry its reference. A payment that failed, was cancelled or was abandoned saves none.

- **Reference and date:** the `GA-` reference is worked out from the work reference and kept with the stored details, so a retry uses the same one. "Received" is when the donor started that checkout, which is when they made the declaration.
- **What is written:** the form's own fields and wording version, status `Active`. Three columns are added after "Notes": "Online donation reference", "Online PayPal reference" and "Online confirmation email" (when it went out). If one of them already holds something else, the script refuses (`layout`) and writes nothing.
- **Saved once:** `declaration.save` checks the reference under the script lock. A repeat adds nothing. The same reference with any other detail is a `conflict`: nothing is written, and the recording waits for the owner. That includes a correction made by hand before a lost answer was retried.
- **A repeat donor (owner, DD-4, 28 December 2026):** an active declaration with the same name, address and email is reused, and nothing is added. Letter case, extra spaces and the title don't count. A cancelled one is never reused. If any of those details differs, the new declaration is saved, and `matchDonations` highlights the donor's donations as "Several matches" for the Treasurer.
- **A row added by hand** whose reference isn't in the website's form is reused too, but the donation rows then hold no reference. `matchDonations` still fills it in.
- **If it can't be saved,** the recording is retried on the usual schedule. The payment is never affected.
- **Confirmation email:** the Gift Aid form's own email, sent by the receipt step just before the receipt (`confirmThenReceipt` in `lib/donation/receipt.ts`), under the same trial restriction. It goes out at most once. If it is refused, neither email has gone and both are tried again. If it may have gone out, it isn't sent again and the receipt still goes.
- **No confirmation is sent** for a reused declaration (the donor already had one), for one cancelled in the meantime, or if the declaration's wording changed after the checkout (logged with a fixed label), because the email would quote words the donor never saw. If the owner settles the receipt by hand, the confirmation isn't sent either: a blank "Online confirmation email" shows it.
- **Not sent for a checkout declaration:** the copy that the form sends to the Gift Aid mailbox. The Sheet holds the record.

The form's own path, matching, the review, cancellation and the claim export are unchanged.

**Not changed here:** `specs/03` REQ-PAY-001 and `specs/05` §5 describe the 4-year review that is in force today for donor details in the Donations tab. The owner's six-year decision (#160, #162) replaces that, pending the #120 compliance reconciliation. This work implements no deletion or review at all.

## Moving the donation code to another project (T-108, #200)
The donation code can be taken out of this website, for example into charity-platform, without a rewrite. This is a **proposal**: charity-platform's own design (its #44 and #45) isn't agreed, and nothing has been moved. `tests/unit/donation-portable.test.mjs` runs a whole donation for a made-up charity with another payment provider, another place for its records and no Gift Aid.

**What moves:** `lib/donation/`, `lib/paypal/` and `lib/notify/`, with five shared files: `lib/contact/environment.ts`, `lib/contact/gmail.ts`, `lib/contact/sheet.ts`, `lib/giftaid/sheet.ts` and `lib/giftaid/validate.ts`. The test fails if this code starts to need anything else, or names this charity. `lib/notify/brand.ts` holds this site's own values and is written again for each project.

**What each project supplies:**

| Part | Interface | Here |
|---|---|---|
| Payment provider | `PaymentProvider` (`lib/donation/paymentProvider.ts`) | PayPal (`lib/paypal/client.ts`) |
| Permanent records | `DonationRecordDestination` (`lib/donation/recording.ts`) | The charity's Google Sheets |
| Gift Aid at checkout (optional) | `DeclarationDestination` (`lib/donation/recording.ts`) | The Gift Aid Sheet |
| State of each donation | `WorkLedger` (`lib/donation/ledger.ts`) | The donations Sheet's `Workflow` tab |
| Temporary donor details | `TemporaryStore` (`lib/donation/temporaryStore.ts`) | Encrypted Cloudflare D1 |
| Email | `NotificationSender` (`lib/notify/sender.ts`) | The charity's Gmail |
| Funds and checkout settings | Parameters of `priceOrder` | `content/funds.json`, `content/checkout.json` (`lib/content/checkoutSettings.ts`) |
| Charity details on the receipt | `ReceiptCharity` (`lib/donation/receipt.ts`) | `DONATION_RECEIPT` in `lib/notify/brand.ts` |

- **The site's own wiring stays behind:** `functions/api/donate/` joins these parts together for this website, and `components/donation/` is its page. A new project writes its own, with these as the example. PayPal's notification endpoint belongs to its provider, so it isn't part of the interface.
- **Without Gift Aid:** `donationRecorder` takes `withGiftAid: false`. Nothing then goes to a Gift Aid Sheet, and a donation that claims Gift Aid is refused, never recorded without it. Here Gift Aid stays required: a missing setting never switches it off.
- **Still to decide in the new project:** the charity (tenant) on every record, since one website here serves one charity; its own secrets, which are never copied; and the names of the basket's browser storage (`lib/donation/basket.ts`), which still start with `mwt`.

## Not yet built
- Creating the donations Sheet and deploying `Donations.gs`. Nothing is provisioned in this PR (owner, 2026-12-07). Trial set-up follows #132, and the script-deploy controls are #135.
- Deploying the Gift Aid Sheet feed: the Treasurer reviews the field mapping, then the Treasurer and the owner approve the deployment (#135).
- Setting up the scheduler (T-096, #188; built, `docs/DONATION-RECOVERY.md`). It stays off until the owner starts it.
- Sending the alerts on a schedule. The alerts and their delivery by email (T-100) are built, but the scheduler doesn't send them.

Real Workspace testing waits for the isolated trial resources (#132). Live payments need the owner's separate approval (#129).
