# Donation workflow: state model and ledger (T-086, #160)

How an online donation moves from checkout to a verified payment, a record in the charity's own Sheet and an emailed receipt, and how it recovers from failures without charging anyone twice. The payment, recording and receipt steps (#161 to #165) all build on this.

**Status:** the state model (`lib/donation/workflow.ts`), the storage contract and its in-memory reference (`lib/donation/ledger.ts`) are built and tested, and so is the receipt step (`lib/donation/receipt.ts`, #163, see Receipts). The Apps Script ledger (`integrations/google-sheet/Donations.gs`) and its Cloudflare-side adapter (`lib/donation/appsScriptLedger.ts`) are built and pass the same contract tests in a sandbox; they are not deployed. The server side of PayPal order creation, capture and webhook handling (#161, T-087) is built and tested against a mocked PayPal, but stays switched off (see "PayPal order, capture and webhook" below). The other steps are planned (#162, #164, #165). Nothing here takes a real payment, stores real donor data or sends a real email.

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

The production adapter, `AppsScriptLedger` in `lib/donation/appsScriptLedger.ts`, makes one signed call per operation to an Apps Script web app (`integrations/google-sheet/Donations.gs`) on a restricted workflow Sheet in the charity's existing Google Workspace (see "Where it runs" below). It uses the same HMAC scheme as the Gift Aid Sheet (`lib/contact/sheet.ts`). It is chosen for the ledger because it needs no queue or paid service. The ledger holds no donor data. The charity's permanent record stays in its own Workspace, as decisions B1 to B5 require.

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
| Corrupt or unreadable row (for example a hand-edited Item or Lease cell) | skipped by `due`; every other operation answers `corrupt-row` (certain: nothing was written) | The ledger never guesses, repairs or deletes a row it can't trust. The row stays in the Sheet as it was, for the owner to resolve manually (#165; only the owner can settle a step, #193). Counting such rows in alerts is part of #165 |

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

## PayPal order, capture and webhook (T-087, #161)
Built and tested with a mocked PayPal only. **Switched off:** the functions answer 503 until they are connected to the ledger adapter (#164), and order creation also refuses while `onlinePayment` is false, `minimumGiftGbp` is null or a fund in the basket has no code. No sandbox or live credentials are in the repository.

### Pricing (`lib/donation/pricing.ts`)
- **Input:** the browser sends `{ lines: [{ slug, amountPence }], contribution, submissionId, turnstileToken }`, plus an optional `currency` that must be `GBP`. It sends no prices, totals, names or donor details; any other field is refused (400).
- **Checks:** unknown or repeated funds, amounts that are not whole pence from 1p to the basket limit, more lines than the basket allows, and other currencies are refused (422).
- **Minimum and days:** each line must be at least the minimum gift. A fund with a daily rate (Fidyah) must be a whole number of days from 1 to 366, as in the basket.
- **Prices:** fund names and codes come from `content/funds.json`, and the minimum gift and contribution from `content/checkout.json`. Amounts are integer pence throughout.
- **Donor contribution:** `donorContributionPercent` (2%, owner decision 2026-12-06, #131 and #161; Treasurer to review) of the donation. It is itemised as its own line and removed when the donor unticks it.
  - It is a gift to the charity. It is never described as, or calculated as, PayPal's fee.
  - **Rounding:** to the nearest penny, halves up, in whole hundredths of a percent, so there's no floating-point error. For example, 2% of £10.25 is 20.5p, which becomes 21p.
- **Fails closed:** when a setting is missing, the result is `not-ready` with the setting names only (for example `onlinePayment`, `minimumGiftGbp`, `fundCode:<slug>`), and no order is created. The existing `processingFee` setting is left for the browser checkout (#164).

### PayPal client and the live switch (`lib/paypal/client.ts`)
- **Environment:**
  - The sandbox (`https://api-m.sandbox.paypal.com`) is the default.
  - The live API (`https://api-m.paypal.com`) is used only when `PAYPAL_MODE` is `live` **and** `PAYPAL_LIVE_APPROVED` is `true`. The second setting is the owner's switch (#129); no developer, agent or CI job sets it.
  - Any other combination is a configuration error, and no PayPal call is made at all. For example, `live` without approval, or approval without `live`.
- **Cloudflare settings (names only; values live in Cloudflare, never in the repository):** `PAYPAL_MODE`, `PAYPAL_LIVE_APPROVED`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID` and `TURNSTILE_SECRET_KEY`.
- **Calls:**
  - OAuth client credentials.
  - Create order: intent CAPTURE, GBP, one purchase unit with an item per fund (the fund code as SKU) plus the contribution line, `custom_id` set to the work reference, and `PayPal-Request-Id` set to `DW-…-create`.
  - Get order.
  - Capture: `PayPal-Request-Id` set to `DW-…-capture`, with `Prefer: return=representation`.
  - Webhook signature verification: the event is sent back to PayPal byte for byte.
- **Failures:** each one is one of `timeout`, `unavailable`, `rejected`, `invalid-response` or `misconfigured`. PayPal's error bodies, tokens and credentials are never logged or returned.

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
| `POST /api/donate/order` (`functions/api/donate/order.ts`) | Same origin, at most 10,000 UTF-8 bytes, JSON only. It refuses with 503 before using the Turnstile token if the ledger, PayPal or Turnstile isn't configured. It prices the basket, then checks Turnstile server-side (action `donate`). It **stores the work item before calling PayPal**, creates the order and records `order-created`. It returns `{ ok, workRef, orderId, totals }` with itemised server totals. **Idempotent:** see "The same submission twice". A rejected order is marked `failed`; a timeout leaves the item `pending` with no order id, so nothing can be charged against it. |
| `POST /api/donate/capture` (`functions/api/donate/capture.ts`) | Body `{ workRef, orderId }` only. **While `onlinePayment` is off it never calls PayPal,** also for an order made before the switch: it reports a payment already captured, from the ledger alone, and otherwise answers 503. **Idempotent:** an item that is already captured returns the same success with no PayPal call. One worker at a time holds the ledger lease; a concurrent request gets 202 "pending". `capture-pending` and `capture-unknown` items are reconciled with GET order **before** any capture; they are captured again only if PayPal shows the order approved and never captured, with the same `PayPal-Request-Id`. Otherwise it records `capture-requested`, captures, verifies and records `capture-verified` or `payment-failed`. A timeout records `capture-unknown` and returns 202 "pending". Responses: 200 captured, 202 pending, 402 declined, 409 not approved or closed, 404 unknown, 502 not verified, 503 unavailable. |
| `POST /api/donate/webhook` (`functions/api/donate/webhook.ts`) | Verifies the signature with PayPal first. An unverified event gets 400 and is not processed. If PayPal can't be asked, or the item is busy, the answer is 503 so PayPal sends the event again. `PAYMENT.CAPTURE.COMPLETED` reconciles the item named by `custom_id` with GET order and the same checks; it never captures, and a replay is a no-op. It checks earlier payments even while `onlinePayment` is off (owner, 2026-12-28, #161; `specs/04` §3). Other event types get 200 and are ignored. |
| `GET /api/donate/config` (`functions/api/donate/config.ts`) | Gives the basket page PayPal's public client ID, so it can load the buttons (T-105, #197). 503 unless `onlinePayment` is true and PayPal's settings are valid. Never returns the secret, the webhook ID or the mode. |

**The same submission twice (`lib/donation/submission.ts`).** The page makes a random `submissionId` (`crypto.randomUUID()`) for each attempt to donate and sends the same one on a retry. The work reference is a one-way hash of that id and the basket as the server priced it. So a double click, or a retry after a lost answer, finds the same work item, and PayPal answers with the same order because `PayPal-Request-Id` comes from the work reference.
- A changed basket is a different donation with its own order. It never gets the earlier basket's order.
- If the payment has already gone further, the answer is 409 `already-started` with the work reference, and nothing new is created.
- The id is random, holds nothing about the donor, and isn't stored or logged.

- **Logs:** fixed labels and status codes only. They never include baskets, tokens, PayPal bodies or donor details.
- **Rate limiting:** apply a Cloudflare rate-limiting rule to `/api/donate/*` as for the forms. The approved approach is decided in #134; the rule is planned.
- **PayPal's script in the browser** (`lib/donation/paypalScript.ts`, `components/donation/usePayPalScript.ts`; T-105): loaded on the basket page only, and only while online payment is on (`specs/09` §7). If it can't be loaded within 15 seconds, the donor is told and offered bank transfer.
- **Not built here:** the payment buttons (#196), checkout wiring and the connection to the ledger adapter (#164); recording (#162). The receipt step (#163) and the retry processor (#165) are built but not connected. A capture reported COMPLETED for an item already `failed` or `cancelled` is logged as `closed` for the manual-resolution workflow (#165).

## Not yet built
- Creating the workflow Sheet and deploying `Donations.gs`. Nothing is provisioned in this PR (owner, 2026-12-07). Trial set-up follows #132, and the script-deploy controls are #135.
- The payment buttons (#196) and checkout wiring (#164). The PayPal server functions (#161) are built but off until they are connected to the ledger adapter (#164).
- Recording (#162).
- Running the receipt step from the retry processor with the payload from the temporary encrypted store (#163, #165, #194).
- Checkout wiring (#164).
- The scheduler that runs the retry processor every minute, and alert delivery by email (#165; the processor, alerts and manual resolution themselves are built).

Real Workspace testing waits for the isolated trial resources (#132). Live payments need the owner's separate approval (#129).
