# Donation delivery recovery runbook (T-091, #165)

What to do when an online donation's recording or receipt keeps failing. It builds on the work items, states and retry schedule in `docs/DONATION-WORKFLOW.md`.

**Status:**
- **Built and tested:** the due-work processor (`lib/donation/processor.ts`), alert content and coalescing (`lib/donation/alerts.ts`), choosing the mailboxes and sending the alerts (`lib/donation/alertRouting.ts`, T-100), manual resolution, replay and the recovery view (`lib/donation/recovery.ts`), and the owner's menu in the ledger Sheet (`integrations/google-sheet/Donations.gs`, T-101). All tests use stand-ins for Google and email, a fake clock and synthetic references.
- **Built, not switched on:** the scheduler (T-096, see ["The scheduler"](#the-scheduler-t-096-188)). Until the owner sets it up, no waiting work is done and no email is sent.
- **Planned:** sending the alerts on a schedule and creating the alert tables, the mailbox settings and the menu's owner setting.

## The rules that never change
- **Never charge again.** A payment captured once stays captured. Nothing in recovery requests a capture. Capture reconciliation only asks PayPal what already happened. The one request that is sent again is creating an order whose first answer was lost (T-098), with the same request ID. An order takes no money until the donor approves it.
- **Never delete the charity's permanent Sheet record.** The six-year record of a donation and any Gift Aid declaration is kept whatever happens to the delivery work (#120). Manual resolution closes a delivery stage; it doesn't remove the record.
- **Never discard a work item.** A failing stage is retried until it succeeds or the owner resolves it. There is no automatic expiry.
- **No personal data in alerts, logs or reasons.** Alerts and the recovery view show opaque references (`DW-` plus 16 hex characters), the stage, a fixed failure category, the attempt count and timestamps only. Resolution reasons are fixed codes, never free text.

## How the processor works
Each run lists the work that is due, oldest first, up to a limit. For each item it:
1. takes the item's lease under this run's own random id, and skips the item if another run holds it;
2. re-reads the item and does only the one step that's due: ask again about an unknown order, reconcile an unknown capture, close an unfinished checkout, record the donation, or send the receipt;
3. records what happened (`stage-started`, then done, failed or uncertain);
4. releases the lease, even if the step threw an error.

Details:
- **Uncertain steps are looked up first.** A step that timed out, or one left in progress by a run that died (its lease expired), is checked first. The step runs again only if the lookup says it wasn't done. If the lookup can't tell, the step isn't repeated: the lookup is tried again on the retry schedule.
- **Only the failed stage is retried.** A recorded donation is never recorded again to fix a receipt.
- **Failed and cancelled payments are recorded too.** A payment that failed or was cancelled stays active: its `recording` stage writes the charity's failed/abandoned record through `recordUnsuccessful` (name, email and optional phone only, never the address; #120, #162). It follows the same retry schedule, lookup-before-repeat and recovery view. There is no receipt and never a capture retry. Its temporary payload is kept until that record is confirmed or the owner resolves it, and only then may it be removed. An item with no donor details (no payload) has nothing to record and is complete at once.
- **A thrown error counts as `unavailable`.** Its message is never stored or logged, because it may hold data.
- **Every run has its own lease id.** `processDue` makes a new random id (`W-` plus 32 hex characters) for each run and never takes one from its caller or the scheduler. The ledger lets a lease holder renew its own lease, so two overlapping runs sharing an id could both work on one item. With a unique id per run, a second run gets `held` and skips the item. The id is in the run summary, which is safe to log.
- **Answers are checked before anything is stored.** A recording or receipt reference must be the work reference, the receipt key (`DW-…-receipt`) or a 16-hex-character provider message id. A PayPal capture id must be 10 to 32 upper-case letters and digits with at least one letter; this format is an assumption to confirm in the sandbox run (#132). Free text, an email-like value, a phone or card number is never stored or logged. A "done" carrying a malformed reference counts as `uncertain` (looked up next time, never treated as success). A lookup or reconciliation answering that way counts as not known, so the step is neither repeated nor marked done. The workflow refuses the same values, so no other path can store them.
- **Lease length must be longer than the slowest step, including its timeout.** Otherwise another run could take the item over while the first is still working.
- **Capture reconciliation waits 5 minutes after the last change (owner decision, 22 Dec 2026).** That way a capture still completing is never marked failed. After that:
  - PayPal says captured, with a matching amount: the payment is recorded as captured and recording starts.
  - PayPal says not captured: the payment is marked failed and nobody was charged.
  - PayPal can't say yet: it's asked again later (see ["The scheduler"](#the-scheduler-t-096-188) for when).
  - The capture doesn't match the work item: it's never accepted. The scheduled run logs the work reference; check it in PayPal.

Retry schedule (owner, #121): 1 minute, 5 minutes, 15 minutes, 1 hour, then every 6 hours.

## The "Donation recovery" menu (T-101, #193)
It is at the top of the restricted ledger Sheet, for people who can edit that Sheet. Google asks for permission the first time you use it.

| Menu item | What it does | Who |
|---|---|---|
| **Find a donation** (T-125) | Looks up donations by donation reference, PayPal transaction or order ID, Gift Aid reference or donor email, newest first. It shows whether each was paid, recorded and receipted, its PayPal ID, and its rows in the `Donations` tab, but never the donor's details. It changes nothing. | Anyone who can open the menu |
| **Show what needs attention** | Lists each failing step, and each PayPal order that was never confirmed, oldest donation first, with the details under "Triage" below, the time of its last change and its PayPal reference. It changes nothing. | Anyone who can open the menu |
| **Retry a step now** | Makes one failed step due at the next run instead of at its next scheduled time. Use it once the cause is fixed. A PayPal order isn't listed here: asking again could create a second one. | The owner |
| **Settle a step by hand** | Closes one step because you dealt with it yourself. The system won't try that step again, and this can't be undone. For a PayPal order that was never confirmed, it closes the payment (see ["Closing an unresolved order"](#closing-an-unresolved-order)). | The owner |

To retry or settle: choose the menu item, type the number of the step, for settling type the number of the reason (a PayPal order needs none), then confirm. Close any box to stop; nothing changes until you confirm.

What each message means:

| Message | What to do |
|---|---|
| "Only the owner's account can do this" | Sign in with the account in the script property `RECOVERY_OWNER`. It is also shown when that property is empty or isn't one address, and when Google doesn't tell the script who you are. Google only does so reliably for accounts in the same Google Workspace as the script's owner, so use a charity account. |
| "Something else is working on this donation" | Wait a few minutes and try again. |
| "This step can't be changed now" | It moved on while the box was open, or the system hasn't tried it yet. Open the list again. |
| "Workflow rows that can't be read" | The row was changed by hand or damaged. The menu shows only its row number and never changes it. Don't edit it. Use Google's version history to see what changed, and ask the IT Director. |

- The list shows 15 steps at most and says how many more there are. The rest appear as those are settled.
- `RECOVERY_OWNER` stops mistakes. It can't stop someone who can edit the Sheet from changing its cells, the script or that setting. So only the owner and the Treasurer may have access to the Sheet. A Treasurer with view-only access can still read the Workflow tab.
- The menu follows the same rules as `lib/donation/recovery.ts`. The tests run the same cases through both.

## Triage: reading the recovery view
The recovery view (`recoveryView`) lists every stage that has failed at least once and isn't settled, and every payment whose PayPal order could not be confirmed (T-098). Each row has these fields:

| Field | Meaning |
|---|---|
| `workRef` | Opaque reference. Use it to find the donation in PayPal (from the order's request ID) and in the Sheet. |
| `stage` | `recording` (the charity's Sheet record) or `receipt` (the donor's email), or `order` (the PayPal order could not be confirmed). |
| `state` | `pending` (retry scheduled), `uncertain` (to be looked up), or `in-progress` (a run is working on it, or one died and its lease will expire). For `order`: `order-unresolved`. |
| `failure` | `timeout`, `unavailable`, `rejected`, `invalid-response` or `misconfigured`. |
| `attempts` | Failed attempts so far. For `order`: the checks that couldn't tell. |
| `nextAttemptAt` | When it will be tried again. Blank for `order`: it isn't tried again. |

What each failure usually means:
- **`timeout` or `unavailable`:** usually temporary (a Google or network problem). Let the retries run.
- **`rejected` or `invalid-response`:** the other system refused or returned something unexpected. Retrying alone may not fix it. Check the Apps Script execution log, which must not contain personal data.
- **`misconfigured`:** a setting or secret is missing or wrong. Fix the configuration, then replay.

## Replay
This is **Retry a step now** in the menu. `replayStage` makes a failed, unsettled stage due now instead of at its next scheduled time. Use it once the cause is fixed. It:
- is for the owner only;
- keeps the attempt count;
- is recorded in the audit every time, even if the stage was already due (its due time then stays the same);
- never touches the payment or a stage that's already done;
- isn't allowed while a run, or another owner action, holds the item: wait a minute and try again.

Retrying an `uncertain` receipt doesn't send it again (see ["The scheduler"](#the-scheduler-t-096-188)). Look in the charity's Sent folder. If the receipt isn't there, send it yourself. For a donation with Gift Aid, also look for the declaration's confirmation (reference `DW-…-declaration`), and send it if it is missing. Then settle the step with `receipt-sent-manually`.

## Manual resolution
This is **Settle a step by hand** in the menu, which describes each reason in words. `resolveManually` settles one unsettled stage by hand, for the owner only, with one of these reason codes:

| Code | Stage | When |
|---|---|---|
| `recorded-manually` | recording | You added the donation to the Sheet yourself. |
| `duplicate-of-existing-record` | recording | The Sheet already has this donation (for example the lookup couldn't match it). |
| `receipt-sent-manually` | receipt | You sent the receipt yourself from the charity's mailbox. |
| `receipt-not-required` | receipt | No receipt should be sent (for example the donor asked not to have one). |
| `other` | either | Anything else. Write the details in the charity's own restricted records, never in the work item. |

It isn't allowed for a stage that has never been attempted, for example the recording of a payment captured a moment ago: let the processor try it first. Otherwise a receipt could go out with nothing to show that the donation was recorded. It also isn't allowed while a run, or another owner action, holds the item: wait a minute and try again.

The audit records the time, `owner`, the event and the code. It never records free text. Resolving the recording lets the receipt start. The work item and the permanent Sheet record are kept.

## Closing an unresolved order
This is **Settle a step by hand** in the menu, for a step shown as "PayPal order". `closeUnresolvedOrder` ends a payment in `order-unresolved`, for the owner only (T-098, `docs/DONATION-WORKFLOW.md`). Nobody was charged: the donor never got an order to approve. The payment becomes `cancelled`, so its abandoned record is written next and the donor's details can then be removed. The audit records the time and `owner`. No alert is sent for an unresolved order; it stays in the recovery view until it is closed.

## Alerts
- **Who gets them (owner, 22 Dec 2026, #150; T-100, #192).** Each alert has one category, from the `ALERT_ROUTES` table in `lib/donation/alertRouting.ts`. Each category has its own setting: a comma-separated list of mailboxes. No address is written in the repository.

  | What is failing | Category | Setting | Goes to |
  |---|---|---|---|
  | A recording or receipt step | Donation / Gift Aid | `DONATION_ALERT_TO` | Accounts and Gift Aid mailboxes |
  | PayPal, the ledger, the details store or the mail sender | Integration | `DONATION_INTEGRATION_ALERT_TO` | The info@ mailbox |
  | Work items the ledger skips because it can't read them | Integration | `DONATION_INTEGRATION_ALERT_TO` | The info@ mailbox |

  Each list holds 1 to 20 different addresses. If a list is missing or longer, or an entry isn't a plain address, a fixed label is logged and the other category still sends.
- **Content:** only `workRef`, `stage`, `failure`, `attempts`, `lastChangeAt`, `nextAttemptAt` and `alertedAt`. There are no names, emails, addresses, amounts or PayPal references. An integration alert holds the part, a fixed failure category and a count.
- **DLQ entry and alerts are separate things.**
  - **DLQ entry:** a work item enters the recovery (DLQ) view as soon as a stage has failed once and isn't settled. It stays there until the stage succeeds or the owner resolves it.
  - **First alert:** sent once a stage has failed **3 times** and is still unsettled, that is, still failing after the 15-minute retry (owner decision, 22 Dec 2026, #169 and #150). It replaces the earlier "alert on DLQ entry" default. The threshold is configurable (`AlertPolicy.threshold` in `DEFAULT_ALERT_POLICY`).
  - **Repeats:** while a stage stays unresolved, at most one repeat alert per work item and stage **per day** (owner decision, 22 Dec 2026). It is configurable (`repeatEveryMs`).
  - No alert once the stage is done or resolved.
- **Integration alerts:** a part must fail in 3 runs in a row before the first alert, then at most one a day. Work items the ledger can't read are reported at once, because trying again won't mend them. The count comes from the ledger's `due` answer and is passed on by `processDue` (`unreadable`); the alert never says which rows.
- **History (`lib/donation/d1AlertHistory.ts`, tables in `integrations/cloudflare-d1/donation-alerts/`):** the last time each alert was sent to each mailbox, by opaque reference and step. The mailbox is kept as a one-way hash. An alert is claimed there before it is sent, so a restart or two runs at once can't repeat it.
- **If an alert email fails:** it is tried again on the next run, for that mailbox only. If its outcome is unknown, it counts as sent until the next daily alert. Either way the logs show `alert email failed` or `alert email uncertain`, and the work item stays in the recovery view.
- **If the history can't be reached:** every run logs `alert history unavailable`. Donation alerts wait until it is back, because a repeat can't be ruled out. One integration alert says that the history is failing. The first run that finds it failing sends it, at any time of day, and then at most one goes out every 24 hours to each mailbox.
  - **How the limit is kept:** before sending, the run asks the donations script (`alert.claim` in `Donations.gs`). Every copy of the website's server code asks that one place, and it doesn't use Cloudflare's database. It remembers 60 mailboxes, three full lists, so changing a list doesn't repeat the alert either, unless more than 60 different mailboxes are used within 24 hours.
  - **If that alert fails to send:** it is tried again on the next run. If its outcome is unknown, it counts as sent for 24 hours.
  - **When no alert goes out:** if the integration list is missing or malformed, nothing is sent and every run logs it. If the donations script can't be reached or isn't set up either, nothing is sent and every run logs `alert backup unavailable` or `alert backup not configured`. The next run that reaches it sends the alert. If the server stops between asking and sending, or can't tell the script that a send failed, the next alert comes 24 hours later. The logs still show the failure on every run.
- **On an alert:** find the row in the recovery view, check the failure category (see Triage), fix the cause, then replay or resolve manually. Don't reply to a donor from the alert. It has no donor details, by design.

## The scheduler (T-096, #188)
**Off by default.** Once the owner starts it, a one-minute trigger in `Donations.gs` does the waiting work: checks of orders that timed out and of unconfirmed captures, closing checkouts that nobody finished, recording, receipts and removing donor details that are no longer needed. The donor's details are in Cloudflare (OD-3), which the script can't read, so the script asks the website to do each piece.

1. **The trigger** (`processDonations`) looks at its own ledger. With nothing waiting it stops there.
2. **The call:** `POST /api/donate/run` (`functions/api/donate/run.ts`), signed with a secret used for nothing else. The website refuses a request that isn't signed or is more than 5 minutes old. The request names no donation, so repeating it can only do work that is already due.
3. **One piece of work** (`lib/donation/run.ts`). The website picks one waiting item at random, from lists of up to 50 that start at a random position each time. So items that keep failing can't hold up the others, even when there are more than 50 of them. A check, recording or receipt is done under the item's lease (5 minutes), so runs that overlap don't repeat it. Removing details takes no lease: the store's guard decides each time, and removing them twice has the same result as once.
4. **Again while there is or may be more:** the trigger calls again, at most 10 times and for at most 40 seconds a minute.

**Why one item a call:** Cloudflare's free plan allows [50 outgoing requests a call, and counts each redirect](https://developers.cloudflare.com/workers/platform/limits/). Every Apps Script answer comes through a redirect. The largest step uses about half of the 50 (tested to stay under 30). The free plan also allows 10 ms of processor time a call; that is measured in the trial (#201).

**The steps:**
- **Order check:** sends a timed-out create request again with the same id, at the times in ["An order whose creation timed out"](DONATION-WORKFLOW.md#an-order-whose-creation-timed-out-t-098-190). PayPal then returns the first order instead of making a second. While `onlinePayment` is off nothing is sent, and the order is left for the owner after the last check.
- **Capture check:** reads the order from PayPal 5 minutes after the last change. It never captures. If PayPal's answer doesn't match the donation, or PayPal can't say yet, nothing changes: it asks again each minute for the first hour and then only in the first five minutes of each hour (up to five times), and logs a fixed label with the work reference.
- **Closing an unfinished checkout:** 24 hours after it started, once PayPal confirms that nothing was captured ([the rules](DONATION-WORKFLOW.md#a-checkout-that-nobody-finished-t-099-191)). Until then it asks again only in the first five minutes of each hour (up to five times). Someone needs to look only if the log keeps showing `close-checkout: checkout-unknown` for the same reference.
- **Recording and receipt:** fund lines, contribution and Gift Aid choice come from the details saved at checkout, never from today's prices. An uncertain receipt is never sent again, because the website can't search the Sent folder; it waits for the owner.
- **Gift Aid declaration:** for a donor who ticked Gift Aid, recording saves the declaration first, and the receipt step sends its confirmation email first (T-110, [the rules](DONATION-WORKFLOW.md#the-gift-aid-declaration-made-at-checkout-t-110-225)). A recording that keeps failing as `rejected` can mean that the declaration's row was changed by hand: check it in the Gift Aid Sheet.
- **Removing details:** once payment, recording and receipt are settled, through the store's guard, which looks the permanent record up first. A refused removal is tried again for an hour and then only in the first five minutes of each hour.

It runs even while `onlinePayment` is off, so that earlier payments are finished (`specs/04` §3). It never captures a payment, and the order check above is the only create request it can send.

**Setting it up** (owner only; the trial site first, #132 and #201):
1. In the Apps Script editor, run `generateRunSecret`. Copy the secret shown into Cloudflare as `DONATION_RUN_SECRET`. It must differ from `DONATION_LEDGER_SECRET`, or the website refuses to run.
2. In the script's properties, set `RUN_URL` to the site's address followed by `/api/donate/run`.
3. In Cloudflare, set `DONATION_PROCESSING` to `on`. With any other setting missing, nothing runs.
4. In the editor, run `startProcessing`. Google asks for permission to call other websites and manage triggers.

**To stop it:** run `stopProcessing`, or set `DONATION_PROCESSING` to anything else. Waiting work stays in the ledger.

If an Apps Script quota is hit:
- runs stop until the quota resets;
- nothing is lost, because due work stays in the ledger and is picked up by the next run.

If quotas are hit repeatedly, the alternatives in `docs/DONATION-WORKFLOW.md` need the owner's approval.

## What NOT to do
- Don't re-run a capture, create a new PayPal order, or ask the donor to pay again to fix a recording or receipt.
- Don't delete or edit the charity's permanent Sheet record to "clear" a failure.
- Don't delete work items or alert history.
- Don't put donor details in a reason, an issue, a pull request or a log.
- Don't change the retry schedule or the alert mailboxes without the owner's approval.
