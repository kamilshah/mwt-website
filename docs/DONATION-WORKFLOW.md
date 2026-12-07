# Donation workflow: state model and ledger (T-086, #160)

How an online donation moves from checkout to a verified payment, a record in the charity's own Sheet and an emailed receipt, and how it recovers from failures without charging anyone twice. The payment, recording and receipt steps (#161 to #165) all build on this.

**Status:** the state model (`lib/donation/workflow.ts`), the storage contract and its in-memory reference (`lib/donation/ledger.ts`) are built and tested. The server side of PayPal order creation, capture and webhook handling (#161, T-087) is built and tested against a mocked PayPal, but stays switched off (see "PayPal order, capture and webhook" below). The Apps Script ledger adapter and the later processing steps are planned (#162 to #165). Nothing here takes a real payment, stores real donor data or sends email.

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

The planned production adapter is a signed call to an Apps Script web app on a charity-owned Sheet, using the same HMAC scheme as the Gift Aid Sheet (`lib/contact/sheet.ts`). It is chosen because it needs no new database, queue or paid service, and keeps donor data in the charity's own Workspace, as decisions B1 to B5 require.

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

## PayPal order, capture and webhook (T-087, #161)
Built and tested with a mocked PayPal only. **Switched off:** the functions answer 503 until the ledger adapter exists, and order creation also refuses while `onlinePayment` is false, `minimumGiftGbp` is null or a fund in the basket has no code. No sandbox or live credentials are in the repository.

### Pricing (`lib/donation/pricing.ts`)
- **Input:** the browser sends `{ lines: [{ slug, amountPence }], contribution, turnstileToken }`, plus an optional `currency` that must be `GBP`. It sends no prices, totals, names or donor details; any other field is refused (400).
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
- its `custom_id` is the work reference.

Anything else is not paid:
- a `PENDING` capture is still awaited;
- a declined or failed capture is failed;
- a mismatch is left for a person to look at.

The actual PayPal charge (`paypal_fee`) is read separately from the donor's contribution, so recording (#162) can reconcile it. The 1.4% + £0.20 domestic pricing must be checked against the charity's account before live use and is never charged to donors.

### Endpoints (`functions/api/donate/`)
| Endpoint | What it does |
|---|---|
| `POST /api/donate/order` (`functions/api/donate/order.ts`) | Same origin, at most 10,000 UTF-8 bytes, JSON only. It refuses with 503 before using the Turnstile token if the ledger, PayPal or Turnstile isn't configured. It prices the basket, then checks Turnstile server-side (action `donate`). It **stores the work item before calling PayPal**, creates the order and records `order-created`. It returns `{ ok, workRef, orderId, totals }` with itemised server totals. A rejected order is marked `failed`; a timeout leaves the item `pending` with no order id, so nothing can be charged against it. |
| `POST /api/donate/capture` (`functions/api/donate/capture.ts`) | Body `{ workRef, orderId }` only. **Idempotent:** an item that is already captured returns the same success with no PayPal call. One worker at a time holds the ledger lease; a concurrent request gets 202 "pending". `capture-pending` and `capture-unknown` items are reconciled with GET order **before** any capture; they are captured again only if PayPal shows the order approved and never captured, with the same `PayPal-Request-Id`. Otherwise it records `capture-requested`, captures, verifies and records `capture-verified` or `payment-failed`. A timeout records `capture-unknown` and returns 202 "pending". Responses: 200 captured, 202 pending, 402 declined, 409 not approved or closed, 404 unknown, 502 not verified, 503 unavailable. |
| `POST /api/donate/webhook` (`functions/api/donate/webhook.ts`) | Verifies the signature with PayPal first. An unverified event gets 400 and is not processed. If PayPal can't be asked, or the item is busy, the answer is 503 so PayPal sends the event again. `PAYMENT.CAPTURE.COMPLETED` reconciles the item named by `custom_id` with GET order and the same checks; it never captures, and a replay is a no-op. Other event types get 200 and are ignored. |

- **Logs:** fixed labels and status codes only. They never include baskets, tokens, PayPal bodies or donor details.
- **Rate limiting:** apply a Cloudflare rate-limiting rule to `/api/donate/*` as for the forms. The approved approach is decided in #134; the rule is planned.
- **Not built here:** the browser PayPal script, the security policy and checkout wiring (#164); the ledger adapter; recording (#162); receipts (#163); the retry processor and alerts (#165). A capture reported COMPLETED for an item already `failed` or `cancelled` is logged as `closed` for the manual-resolution workflow (#165).

## Not yet built
- The Apps Script ledger adapter and its contract run against a sandboxed script.
- The PayPal browser script and checkout wiring (#164); the PayPal server functions are built but off until the ledger adapter exists (#161).
- Recording (#162).
- Receipts (#163).
- Checkout wiring (#164).
- The retry processor, alerts and manual resolution (#165).

Real Workspace testing waits for the isolated trial resources (#132). Live payments need the owner's separate approval (#129).
