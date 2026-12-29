# Website failure alerts and "Email me a copy"

Tasks T-035 (failure alerts) and T-012 ("Email me a copy", `specs/03` REQ-CONTACT-002). Both are **switched off** until the settings below are added.

**Contact enquiries are not stored.** Each one is emailed to the charity's mailbox, which is its only record (owner, 2026-12-06, #133). An earlier version could also save enquiries to a Google Sheet and send a weekly count (T-011, T-013). Both are withdrawn and their code is removed, so there is nothing to switch on.

## How failure alerts work
- When the contact or Gift Aid form fails on the server side, the website sends a small signed **failure event** to a script attached to a Google Sheet (`integrations/google-sheet/Code.gs`). It holds only which form, what failed and a status code. It never holds a name, email address or message.
- The script adds it to an "Ops events" tab, and emails `ALERT_RECIPIENTS` when failures repeat (`specs/08` §7.0).
- The script refuses anything that isn't a failure event, even when it is correctly signed.
- The website has **no access** to Google Drive itself. A request without the secret signature is refused.
- Every night the script deletes events older than 90 days.

## Before you switch alerts on
1. The owner approves who receives the alerts.
2. Test against **test copies** of the script and Sheet and a test mailbox, never the real ones (`docs/CLOUDFLARE-CREDENTIALS.md` §4; set-up decided in #132).

**If the earlier version was ever set up:** its Sheet has a "Queries" tab holding visitors' details, and updating the script removes the clean-up that deleted old rows. Before updating it, review what the tab holds and how long the charity must keep it, and record the result on #133. **Don't delete the tab or any row without the owner's explicit approval.**

## 1. Create the Sheet
1. In Google Drive, open a **shared drive** that only the website's maintainers can access.
2. Create a new Google Sheet called "Website failure events".

## 2. Add the script
1. In the Sheet: **Extensions → Apps Script**.
2. Delete the sample code, paste the whole of `integrations/google-sheet/Code.gs`, and click **Save**.
3. Open **Project Settings** (the gear icon):
   - Set the **Time zone** to **(GMT+00:00) London**.
   - Under **Script properties**, add `ALERT_RECIPIENTS` = the approved email address or addresses, separated by commas. These are not stored on the website. Without it, no alert is sent.
4. Back in the editor, choose the function **`generateSecret`** and click **Run**. Approve access when asked. It saves a new shared secret as the script property `WEBHOOK_SECRET` and never shows it in the log. Then open **Project Settings → Script properties** and copy the value of `WEBHOOK_SECRET` straight into Cloudflare (step 4). Don't paste it into a message, a document or a file.
5. Choose the function **`setup`** and click **Run**. This creates the "Ops events" tab, the hourly alert check and the nightly clean-up. Run it again whenever the script is updated.

## 3. Publish the script as a web app
1. **Deploy → New deployment** → gear → **Web app**.
2. Description: "Website failure events". **Execute as: Me**. **Who has access: Anyone**. It must be "Anyone" so the website can reach it; the secret signature stops anyone else adding rows.
3. Click **Deploy** and copy the **Web app URL**, which ends in `/exec`.

## 4. Cloudflare settings
Cloudflare → Workers & Pages → the project → **Settings → Variables and Secrets** (Production):

| Name | Type | Value |
|---|---|---|
| `SHEETS_WEBHOOK_URL` | Text | the web app URL from step 3 |
| `SHEETS_WEBHOOK_SECRET` | **Secret** | the value of `WEBHOOK_SECRET` (step 2.4) |

`/api/health` then reports `"failureAlerts":"ready"`. The runbook for each alert is in `specs/09` §6.

## "Email me a copy" (T-012)
Visitors can tick "Email me a copy" to get a copy of their own message, sent through the same Gmail setup as the contact form. It needs Gmail (`docs/GMAIL-SETUP.md`), Turnstile (`docs/TURNSTILE-SETUP.md`) and rate limiting (`docs/RATE-LIMITING.md`): without a working rate limit no copy is sent, even when the box is ticked. To switch it on, set `CONTACT_COPY_ENABLED` to `true` in both places:
- **Cloudflare**, as a Text variable: the function may send copies.
- **GitHub** → Settings → Secrets and variables → Actions → Variables: the form shows the box from the next deployment, when `TURNSTILE_SITE_KEY` is also set.

## Day to day
- To stop sending events, delete `SHEETS_WEBHOOK_URL` in Cloudflare, or archive the web app deployment.
- To change the secret, delete `WEBHOOK_SECRET` in Script properties, run `generateSecret` again, and copy the new value from Script properties into Cloudflare.
- An earlier version of `generateSecret` wrote the secret to the execution log. If it was ever run, change the secret as above.
- Review who can open the shared drive **every quarter**, and remove leavers the same day.
