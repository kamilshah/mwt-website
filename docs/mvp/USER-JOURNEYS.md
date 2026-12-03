# User journeys: Gift Aid recovery for MWT

Part of the MVP specification (`docs/mvp/README.md`). Requirements and acceptance criteria are in `docs/mvp/PRD.md`. The workflow IDs (W1 to W11) and rule IDs (R1 to R13) refer to that document.

**People** (roles, not real individuals):
- **Administrator:** a trustee nominated by MWT's board.
- **Treasurer:** the claim approver.
- **Second approver:** another trustee, needed for four-eyes approval.
- **Volunteer:** enters data and is not technically confident.
- **Viewer:** a trustee or the independent examiner.
- **Operator:** the founder, providing support. Has no access to donor data unless an administrator grants it.

## J1. Getting MWT started (W1)

1. **The operator creates MWT and invites the administrator.**
   - The administrator signs in with their MWT Google account; multi-factor authentication comes from Google.
   - They land on a **Getting started** checklist:
     - charity structure and accounting year end
     - funds that allow Gift Aid
     - users
     - first imports
2. **The administrator enters the settings.** Each setting explains why it matters. For example: "Your accounting year end decides your claim deadlines. HMRC allows 4 years after the end of the accounting period."
3. **The Treasurer marks each fund** as "Gift Aid allowed", "Not allowed" or "Not decided". Donations to "Not decided" funds are held back as exceptions, not claimed.
4. **The administrator invites users:** the Treasurer and the second approver (approver role), volunteers and viewers. Each invitation says what that role can and cannot do.
5. **The checklist turns green.** The home page now shows the six panels (`docs/mvp/PRD.md` §5), all at zero until data is imported.

**Done when:** settings are complete, at least two people can approve, and the audit log shows who set what.

## J2. Bringing in MWT's history (W2, W3)

1. **Declarations first.**
   - A volunteer downloads the Declarations tab from the existing Gift Aid Sheet as CSV and chooses **Import → Declarations → From the Gift Aid Sheet**.
   - The preview shows rows read, ready, missing information and possible duplicates.
   - The volunteer confirms. References (`GA-…`), dates, wording versions and statuses are kept.
2. **Paper declarations.**
   - A volunteer chooses **Add declaration → Paper form** and types the details.
   - The form checks name lengths and postcode format and asks: "Is this the donor's home address?"
   - The scan reference (a filing reference, not the scan itself, in the MVP) is recorded.
3. **Donations.**
   - The volunteer imports the Sheet's Donations tab, then the bank statements and PayPal exports covering the last 4 years: the furthest back HMRC's time limit could allow (R9).
   - Each source's columns are mapped once and remembered.
4. **Non-donations.**
   - The preview flags credits that look like transfers between MWT's own accounts, refunds, interest or HMRC Gift Aid payments.
   - The volunteer confirms which are not donations. HMRC payments go to the payments list (J8).
5. **Result.** "Imported 4,210 donations from 3 files. Skipped 37 duplicates. 12 rows couldn't be read: see the list."

**Done when:** all files are in, duplicates are skipped, and rejected rows are listed with reasons.

## J3. Letting the rules do the matching (W4)

1. **Matching runs automatically after each import.** The volunteer sees a summary:

| Result | Example |
|---|---|
| Matched by reference | 640 |
| Matched by email | 1,102 |
| Matched by surname and postcode | 388 |
| Suggested by payer name (needs approval) | 214 |
| Several possible donors | 31 |
| No declaration found | 1,835 |

2. **Eligibility is checked straight away.** For example: "2,101 can be claimed. 29 are blocked: 17 missing a house number, 12 before the declaration's coverage."
3. **The rules always give the same result** for the same data. The volunteer can open any donation and see, in plain English, which rule matched it and why it can or can't be claimed.

## J4. Finding Gift Aid to recover (W5)

1. **The home page shows:**
   - Ready to claim: £3,180.25
   - Blocked by missing information: £96.50
   - Needs a declaration (estimate): £4,920.00
2. **Deadline warning.** A red panel shows "Claim within 3 months: £410.75", for donations whose 4-year deadline is close. Clicking it opens the list, sorted by deadline.
3. **The estimate panel** explains: "These donors gave without a declaration. If they're UK taxpayers and give you a declaration that covers these gifts, you could claim this. It's an estimate."
   - In the MVP this is an exportable list (names and amounts only) for the Treasurer to follow up outside the platform.
   - Sending declaration requests from the platform is a later improvement.

## J5. Working through exceptions (W6)

1. **The volunteer opens Needs attention.** Items are grouped by type, oldest and highest value first, each with an explanation and a suggested next step:
   - **No match:** "This payment from 'MR J SMITH' doesn't match any declaration. If you know who this is, link the donor; otherwise leave it."
   - **Several matches:** "Two donors could have made this payment. Pick one and send it for approval."
   - **Possible company:** "The payer name looks like a business. Gift Aid can't be claimed on company donations."
   - **Missing information:** "House name or number missing for this donor. Add it from the declaration form."
2. **The volunteer proposes; it's sent for approval.** "Sent to an approver. You'll see it in Waiting for approval."
3. **The Treasurer reviews proposals in one list,** confirms or rejects each, and gives a reason for rejections.
4. **Everything is logged:** who proposed, who decided, when and why.

## J6. Preparing and approving a claim (W7)

1. **The volunteer (or Treasurer) chooses Start a claim.**
   - The default is "everything ready to claim", with the nearest deadlines first.
   - The screen shows the number of donations, total donated, Gift Aid expected (25p per £1) and the number of schedules (at most 1,000 lines each).
2. **The checks run:**
   - **Pass:** "All 812 lines are ready."
   - **Fail:** "3 lines need fixing", with a fix or remove option for each line.
3. **The preparer sends it for approval.**
4. **The second approver opens Waiting for approval.** They review the summary and a sample of lines, and approve. The person who prepared the claim can't approve it (R12).
5. **The approved claim is locked.** **Download schedule** produces the rows in HMRC's column order and formats. The hash of the download is logged.

## J7. Submitting to HMRC and recording it (W8)

1. **The Treasurer submits in Charities Online.**
   - They sign in to HMRC Charities Online, outside the platform.
   - They open HMRC's official schedule spreadsheet (`.ods`) and paste the rows. The platform shows step-by-step instructions with HMRC's links.
   - They upload it and submit.
2. **The Treasurer records the submission:** the date, the HMRC reference shown (if any) and, optionally, the file submitted.
3. **The claim moves to Submitted, awaiting HMRC,** with "payment expected by", 4 weeks later.
4. **After 6 weeks with no payment** it shows "Payment overdue: check Charities Online or call the charities helpline".

## J8. Recording the HMRC payment (W9)

1. **The payment arrives in MWT's bank.**
   - Either a volunteer imports the next bank statement and the platform recognises the HMRC Gift Aid credit,
   - or the Treasurer enters the payment by hand: date, amount and reference.
2. **The Treasurer confirms it** as an HMRC Gift Aid payment.

## J9. Reconciling (W10)

1. **The platform suggests a claim.** "This £812.40 payment matches claim C-2027-003 (expected £812.40)."
2. **The Treasurer confirms.**
   - The claim becomes Paid and reconciled.
   - Every line is marked Paid.
   - The home page's "Paid and reconciled" total goes up.
3. **If the amount differs,** for example "Received £802.40; expected £812.40; difference £10.00":
   - The claim is Part paid.
   - The Treasurer records what HMRC said and marks the affected lines "Rejected by HMRC" with a reason.
   - Those lines become exceptions to investigate. They are never re-claimed automatically.
4. **The independent examiner (viewer) can trace the money** from any HMRC payment to its claim, lines, donations and declarations.

## J10. Attributable Gift Aid and fees (W11)

1. **The administrator opens Reports → Attributable Gift Aid.**
   - For MWT it shows attributable Gift Aid received by month, a fee rate of 0% and a fee of £0.00.
   - This proves the calculation works before any other charity is charged.
2. **Baseline.** Donations MWT claimed before using the platform (from the Sheet's "Claimed in" column) are imported as "claimed elsewhere". They are never counted as attributable.

## J11. Ending a session safely

**Signing out.** Volunteers sign out with one button. Sessions expire after a period of inactivity [Proposed: 30 minutes].

**Downloads.** Downloaded schedules contain addresses, so the platform reminds the user: "This file contains donors' home addresses. Delete it after uploading to HMRC."
