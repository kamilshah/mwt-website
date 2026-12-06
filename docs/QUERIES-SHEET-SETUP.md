# Contact queries Sheet, weekly report and "Email me a copy"

Tasks T-011, T-012 and T-013 (`specs/03`: REQ-DATA-001, REQ-CONTACT-002, REQ-REPORT-001). All three are **switched off** until the settings below are added. Do the steps in order.

## How it works
- Each contact-form message is still emailed to info@mercywelfaretrust.com. It is also added as a row in a Google Sheet in the charity's Google Workspace.
- The Sheet has a small script attached (`integrations/google-sheet/Code.gs`). The website sends it one signed message per query, and the script adds the row.
- The website has **no access** to Google Drive itself. A request without the secret signature is refused.
- Every Monday at 08:00 the script emails the accounts team **counts only**, such as "3 new queries", plus a link to the Sheet. No names or messages are emailed. In a week with no new queries, nothing is sent.
- Every night the script deletes queries older than **12 months**.
- Visitors can tick "Email me a copy". They then get a copy of their own message, sent through the same Gmail setup as the contact form.

## Before you switch anything on
1. **Privacy policy:** update `/privacy-policy/` so it says queries are kept in a Google Sheet for 12 months. Today it says nothing is stored. This needs CEO approval; draft wording is in the pull request that added this feature.
2. **Contact email:** the contact form must already be sending through Gmail (`docs/GMAIL-SETUP.md`).
3. **Spam check:** the contact form refuses every submission without Turnstile (T-045), so `docs/TURNSTILE-SETUP.md` must be done first.
4. **Owners named:** who answers queries, who has access to the Sheet, and who gets alerts. See "Responsibilities" below.

## 1. Create the Sheet
1. In Google Drive, open the **shared drive** that only the team who handles queries can access. Create one if needed.
2. Create a new Google Sheet called "Website queries".

## 2. Add the script
1. In the Sheet: **Extensions → Apps Script**.
2. Delete the sample code, paste the whole of `integrations/google-sheet/Code.gs`, and click **Save**.
3. Open **Project Settings** (the gear icon):
   - Set the **Time zone** to **(GMT+00:00) London**.
   - Under **Script properties**, add `REPORT_RECIPIENTS` = the email address or addresses for the weekly report, separated by commas. These are not stored on the website.
4. Back in the editor, choose the function **`generateSecret`** and click **Run**. Approve access when asked. Open **Execution log** and copy the long value it shows. That's the shared secret: keep it private.
5. Choose the function **`setup`** and click **Run**. This creates the "Queries" tab and the Monday report and nightly clean-up schedules.

## 3. Publish the script as a web app
1. **Deploy → New deployment** → gear → **Web app**.
2. Description: "Website queries". **Execute as: Me**. **Who has access: Anyone**. It must be "Anyone" so the website can reach it; the secret signature stops anyone else adding rows.
3. Click **Deploy** and copy the **Web app URL**, which ends in `/exec`.

## 4. Cloudflare settings
Cloudflare → Workers & Pages → the project → **Settings → Variables and Secrets** (Production):

| Name | Type | Value |
|---|---|---|
| `SHEETS_WEBHOOK_URL` | Text | the web app URL from step 3 |
| `SHEETS_WEBHOOK_SECRET` | **Secret** | the value from step 2.4 |
| `CONTACT_COPY_ENABLED` | Text | `true` to allow "Email me a copy" (only works when Turnstile is set up) |

## 5. GitHub variables (they change what the form shows)
Repository → **Settings → Secrets and variables → Actions → Variables**:

| Name | Value | Effect |
|---|---|---|
| `QUERIES_STORED` | `true` | The form's notice says queries are kept for 12 months, instead of "not stored" |
| `CONTACT_COPY_ENABLED` | `true` | Shows the "Email me a copy" box. It only appears when `TURNSTILE_SITE_KEY` is also set |

These take effect from the next deployment.

## 6. Rate limiting (recommended for "Email me a copy")
Cloudflare → the domain → **Security → WAF → Rate limiting rules**. Add a rule for `/api/contact`, for example 5 requests per 10 minutes per visitor. This stops the copy feature being used to send emails to strangers.

## 7. Test
Send a message through the contact form, with "Email me a copy" ticked. Check that:
- it arrives at info@
- a new row appears in the Sheet, with status "New" and a reference like `Q-1a2b3c4d`
- the copy arrives at the address you used.

## Failure alerts (T-035)
The same script also receives the website's **failure events** (no personal data) into an "Ops events" tab. It emails `ALERT_RECIPIENTS` when the contact or Gift Aid form fails repeatedly (`specs/08` §7.0). To turn it on:
1. Add the Script property `ALERT_RECIPIENTS`: the maintainers' addresses, comma-separated. Without it, alerts go to `REPORT_RECIPIENTS`.
2. Run `setup` again after updating the script. This adds the hourly `checkOpsAlerts` schedule.

The runbook for each alert is in `specs/09` §6.

## Responsibilities (owner decisions needed before switching on)
| Duty | Who | Notes |
|---|---|---|
| Answer queries and mark them "Done" | `[TBD: named staff member; default the info@ mailbox owner]` | Proposed target: a reply within 5 working days `[owner to confirm]` |
| Who can open the Sheet | `[TBD: named staff]` | Only people who answer queries. Review the shared drive's members **every quarter**, and remove leavers the same day |
| Weekly report and failure alerts | `[TBD]`: sets `REPORT_RECIPIENTS` and `ALERT_RECIPIENTS` | Counts only |
| A visitor asks to see or delete their query | Whoever answers queries, with the IT Director | Find their rows by email address, send a copy or delete the rows, and note the date in your request log (not in the Sheet). Reply within one month (UK GDPR) |
| Retention | Automatic | Queries are deleted after 12 months and failure events after 90 days, every night. Check the clean-up schedule is still listed under Triggers whenever the script is updated |
| Exports and backups | IT Director | Quarterly encrypted export, never to GitHub (`specs/09` §6.3) |

**Switching on is the CEO's decision.** It needs the privacy-policy update in "Before you switch anything on" approved, the people above named, and the test in §7 passed on the trial site against **test copies** of the script and Sheet and a test mailbox, never the real ones (`docs/CLOUDFLARE-CREDENTIALS.md` §4; set-up decided in #132).

## Day to day
- Change **Status** to "Done" once a query is handled. The weekly email counts queries still marked "New".
- The **Emailed** column (last) says whether the website's email to info@ went out. "No" means it failed: the query is only in the Sheet, so reply from there. The weekly email counts these. After updating the script, run `setup` once more; in an existing Sheet, type "Emailed" as the heading of the column after Notes.
- Use the **Notes** column for follow-up. Don't add phone numbers or addresses.
- To stop saving queries, delete `SHEETS_WEBHOOK_URL` in Cloudflare, or archive the web app deployment.
- To change the secret, delete `WEBHOOK_SECRET` in Script properties, run `generateSecret` again, and update Cloudflare.
- To change the report day or time, edit `REPORT_WEEKDAY` and `REPORT_HOUR` at the top of the script, then run `setup` again.
