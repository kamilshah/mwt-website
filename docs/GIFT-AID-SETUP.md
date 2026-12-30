# Online Gift Aid declaration form

Task T-042 (`specs/05-gift-aid.md`). Switching it on is tracked as T-043 to T-046 in `specs/11-plan-and-tasks.md`; follow-ups are T-047. The form on `/gift-aid-form/` is **switched off** until every setting below is added. While it's off, the page says "coming soon". Do the steps in order.

## How it works
- The donor fills in their name, home address, postcode and email address, and ticks the declaration. The wording comes from `specs/05-gift-aid.md` §2.
- A Cloudflare Turnstile spam check is **required**, because the form sends an email to the address the donor types.
- The website sends the declaration, signed with a shared secret, to a small script attached to a **private Gift Aid Sheet** (`integrations/google-sheet/GiftAid.gs`). The script adds a row with a reference such as `GA-1a2b3c4d`. The website has **no other access** to Google Drive, and requests without the signature are refused.
- Only once the row is saved, two emails are sent from the info@mercywelfaretrust.com mailbox through the Gmail API, the same setup as the contact form:
  - **to the donor:** a confirmation with the declaration wording, their details, the date and the reference. Replies go to info@mercywelfaretrust.com.
  - **to the Gift Aid mailbox:** the same details, for the Treasurer's records. Replies go to the donor.
- Both emails contain the donor's home address (decided 2026-12-01).
- If the Sheet can't save the declaration, nothing is emailed and the donor is asked to try again later.
- On the 1st of every month the script highlights rows more than **4 years** past the donor's last donation and sets their status to "Review: over 4 years". It emails the Treasurer a **count only**. It never deletes anything: the Treasurer checks each row and deletes it.
- Nothing the donor types is logged or sent to analytics.

## Before you switch it on
1. **Declaration wording:** the Treasurer checks the wording in `specs/05-gift-aid.md` §2 against HMRC's current model declaration. If it changes, update the spec and `lib/giftaid/declaration.ts` together, and bump `DECLARATION_VERSION`.
2. **Privacy policy:** `/privacy-policy/` must say where Gift Aid declarations are stored (Google Workspace) and that a confirmation is emailed. The "Where it is stored" section is still marked "to be confirmed". This needs CEO approval; draft wording is in the pull request that added this feature.
3. **Contact email and Turnstile:** the contact form must already send through Gmail (`docs/GMAIL-SETUP.md`), and Turnstile must be set up (`TURNSTILE_SITE_KEY` in GitHub and `TURNSTILE_SECRET_KEY` in Cloudflare).

## 1. Create the Gift Aid Sheet
1. Signed in as the info@ account, create a new Google Sheet called "Gift Aid declarations". Keep it **outside** any folder shared with other people.
2. **Share** it with the Treasurer only, as Editor. General access: **Restricted**.
3. Don't share it with anyone else. Google's version history (File → Version history) records every change.

## 2. Add the script
1. In the Sheet: **Extensions → Apps Script**.
2. Delete the sample code, paste the whole of `integrations/google-sheet/GiftAid.gs`, and click **Save**.
3. **Project Settings** (gear icon):
   - Set the **Time zone** to **(GMT+00:00) London**.
   - Under **Script properties**, add `REVIEW_RECIPIENTS` = the Treasurer's email address, for the monthly review count and the weekly count of unmatched donations.
4. In the editor, choose **`generateSecret`** and click **Run**. Approve access when asked. Copy the long value from the **Execution log**. That's the shared secret: keep it private.
5. Choose **`setup`** and click **Run**. This creates the "Declarations" and "Donations" tabs and the schedules: daily donation matching, a weekly unmatched-donations count and the monthly review. Run `setup` again after pasting a newer version of the script.

## 3. Publish the script as a web app
1. **Deploy → New deployment** → gear → **Web app**.
2. Description: "Website Gift Aid". **Execute as: Me**. **Who has access: Anyone**. It must be "Anyone" so the website can reach it; the signature stops anyone else adding rows.
3. Click **Deploy** and copy the **Web app URL**, which ends in `/exec`.

## 4. Cloudflare settings
Cloudflare → Workers & Pages → the `mwt-website` project → **Settings → Variables and Secrets** → **Production** only. Never add these to the Preview environment, or to `mwt-website-preview` or `mwt-website-test`: those run code written in pull requests, and must not reach the real Gift Aid Sheet or mailboxes (`docs/CLOUDFLARE-CREDENTIALS.md` §4).

| Name | Type | Value |
|---|---|---|
| `GIFTAID_SHEETS_WEBHOOK_URL` | Text | the web app URL from step 3 |
| `GIFTAID_SHEETS_WEBHOOK_SECRET` | **Secret** | the value from step 2.4 |
| `GIFTAID_NOTIFY_EMAIL` | Text | the Gift Aid mailbox that receives a copy of each declaration. It's kept here only, never in the code or on the website. |

The form also uses the contact form's existing settings: `CONTACT_FROM_EMAIL` (the info@ mailbox), `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` and `TURNSTILE_SECRET_KEY`. If any of them is missing, the form says it's temporarily unavailable.

## 5. GitHub variable (shows the form)
Repository → **Settings → Secrets and variables → Actions → Variables**:

| Name | Value | Effect |
|---|---|---|
| `GIFTAID_FORM_ENABLED` | `true` | Shows the form on `/gift-aid-form/` instead of "coming soon". Only works when `TURNSTILE_SITE_KEY` is also set. |

It takes effect from the next build, for both previews and production. Previews show the form but answer that it's temporarily unavailable, because they have none of the settings in §4.

## 6. Rate limiting (recommended)
Cloudflare → the domain → **Security → WAF → Rate limiting rules**. Add a rule for `/api/gift-aid`, for example 5 requests per 10 minutes per visitor.

## 7. Test
Test on the trial site (`mwt-website-test`) only, with **test copies** of the script and Sheet and a **test mailbox** set in that project, never the real ones (`docs/CLOUDFLARE-CREDENTIALS.md` §4; how the test copies are set up is decided in #132). Never test on a PR preview, and never with your own or anyone's real details: use made-up details and the test mailbox's address. Add that address to `RECEIPT_TEST_RECIPIENTS` in the trial project: on a `*.pages.dev` address the form refuses any other (T-113). Check that:
- a new row appears in the test Sheet, with status "Active" and a `GA-` reference
- the confirmation arrives at the test mailbox
- the notice arrives where the test copy sends it.

Then delete the test row. Until the test copies exist, leave the trial site's settings unset: the form then says it's temporarily unavailable.

## Day to day
- **Last donation date is automatic (T-049).** Add each offline donation as a row in the **Donations** tab: date, amount, fund, channel, and the donor's email, or their surname and postcode. Every morning the script matches each new row to one declaration (the same email, or the same surname and postcode), writes the declaration's reference in "Matched declaration", and moves that declaration's "Last donation date" forward. Online donations will be added automatically once online checkout is switched on (T-014). The 4-year review counts from this date, or from the declaration date if there has been no donation.
- **Unmatched donations:** a donation with no match, or more than one, is highlighted red and marked "No match" or "Several matches". It's tried again every day, so adding the missing declaration fixes it. The Treasurer gets a count each Monday when any are left (no names in the email).
- **Declarations made at checkout (T-110; built, not in use yet):** a donor who ticks Gift Aid and pays online gets a row in **Declarations** like the form's, with the donation's references in three extra columns after **Notes**. Leave those columns as they are. A repeat donor whose name, address and email are the same keeps their earlier declaration. If one of them changed, there are two declarations, and the donations show "Several matches": set the old one to "Cancelled" if the new one replaces it, and the next morning's match clears it.
- **Cancellations and changes:** donors email info@mercywelfaretrust.com. Set **Status** to "Cancelled" (keep the row for HMRC until the 4 years have passed) or correct their details, and note the date in **Notes**.
- **Monthly review:** check highlighted rows. Delete a row once it's no longer needed for an HMRC claim.
- **HMRC claims (T-047):** in the Sheet, choose **Gift Aid → Prepare HMRC claim** (the menu appears when the Sheet opens; the first time, Google asks you to approve the script).
  - It gathers every donation in the **Donations** tab marked Gift Aid "Yes" that is matched to a declaration and not yet claimed, and puts them in a new tab, **HMRC claim <date>**. The columns are laid out like HMRC's Charities Online Gift Aid schedule spreadsheet: Item, Title, First name, Last name, House name or number, Postcode, Aggregated donations, Sponsored event, Donation date (DD/MM/YY), Amount. There are up to 1,000 rows per claim; any extra donations go in the next one.
  - Each donation included is marked **Claimed in "HMRC claim <date>"**, so it is never claimed twice.
  - It leaves out, and counts, donations that need fixing first: a missing date, amount, name, house name or number, or postcode; a date in the future; or a donation more than 4 years before the declaration.
  - Copy the rows into HMRC's Gift Aid schedule spreadsheet and upload it through Charities Online. **Before the first claim, check the columns against HMRC's current template.**
  - If a claim is abandoned, delete its tab and clear its name from the "Claimed in" column.
  - Nothing is emailed or sent anywhere by the script.
- **To switch the form off:** set `GIFTAID_FORM_ENABLED` to anything other than `true` and redeploy, or delete `GIFTAID_SHEETS_WEBHOOK_URL` in Cloudflare.
- **To change the secret:** delete `WEBHOOK_SECRET` in Script properties, run `generateSecret` again, and update Cloudflare.
