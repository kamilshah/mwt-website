# MVP product requirements: Gift Aid recovery for MWT

Part of the MVP specification (`docs/mvp/README.md`). Labels used below:
- **[HMRC]** is a rule from HMRC's published guidance (sources in `docs/mvp/README.md`).
- **[MWT]** is an existing MWT rule, from `specs/05-gift-aid.md` or `specs/04-donation-and-payments.md`.
- **[Proposed]** is a design choice made here.
- **[TBD]** needs a decision (§9).

## 1. Goal and how success is measured

**Goal.** Help MWT's volunteers claim all the Gift Aid MWT is entitled to:
- correctly, with an audit trail HMRC would accept
- at the lowest reasonable cost
- without needing technical confidence

**What the MVP replaces.** Today MWT uses a Google Sheet: a Declarations tab, a Donations tab, daily matching by exact rules, and an HMRC claim export (`specs/05-gift-aid.md` §4 to §6). The Sheet has none of the following:
- a claim lifecycle
- a record of HMRC payments
- reconciliation
- user roles
- an audit trail beyond version history

**How success is measured.** Baselines come from MWT's existing records [TBD: the Treasurer supplies the last two years of claims].

| Measure | Definition | Target for the first 12 months |
|---|---|---|
| Gift Aid received | Money HMRC paid against claims prepared in the platform, reconciled to the claim | Above the baseline [TBD target] |
| Gift Aid recoverable, identified | Eligible but unclaimed Gift Aid still within HMRC's time limit (§4 W5) | Reported monthly; falls as claims are made |
| Gift Aid lost to the time limit | Eligible Gift Aid that passed its claim deadline unclaimed | £0 |
| Claims rejected or adjusted by HMRC | Lines HMRC didn't pay, or recovered later | Under 1% of the value claimed [Proposed] |
| Unresolved exceptions | Donations that need a person and are older than 30 days | Falls each month |
| Volunteer time per claim | From starting a claim to submitting it | Measured; no target yet |

## 2. Scope of the MVP

**In scope.** MWT as the only charity, with these workflows:
1. W1: onboarding a charity administrator
2. W2: importing historical donations
3. W3: importing and managing declarations
4. W4: matching declarations to donations
5. W5: identifying unclaimed Gift Aid
6. W6: reviewing exceptions and unmatched records
7. W7: generating HMRC claim schedules
8. W8: recording submitted claims
9. W9: recording HMRC payments
10. W10: reconciling payments against claims
11. W11: calculating attributable Gift Aid and recovery fees (a report only; MWT's fee rate is 0%)

**Out of scope for the MVP** (`docs/mvp/BACKLOG.md`):
- donor-facing pages (the website form stays as it is)
- online payments
- automatic HMRC submission
- Open Banking
- the Gift Aid Small Donations Scheme
- billing and invoices
- self-service sign-up for other charities
- any AI feature

## 3. Users, roles and permissions

All users sign in with a personal account, never a shared login. Roles belong to a user within a charity. In the MVP the only charity is MWT.

| Role | Who at MWT | Can do | Cannot do |
|---|---|---|---|
| **Charity administrator** | A trustee nominated by the board [TBD] | Manage users and roles; charity settings (accounting year end, structure, funds that allow Gift Aid); everything a viewer can do | Approve their own claim (see §6 rule R12) |
| **Claim approver** | The Treasurer | Confirm matches; decide exceptions; approve a claim; record submission and HMRC payments; reconcile | Change a submitted claim (only an adjustment) |
| **Volunteer** | Data-entry volunteers | Import files; enter and correct declarations and donors; propose matches; resolve missing information; prepare a draft claim | Approve a match exception, approve a claim, record a submission, or confirm a reconciliation |
| **Viewer** | Trustees, independent examiner | Read reports and the audit log; see donor names, but addresses only on request (logged) | Change anything |
| **Platform operator** | The founder, providing support | Operate the service: deployments, backups, restores | See donor data unless an administrator grants time-limited access; every such access is logged and visible to the administrator |

**Permission rules:**
- **P1.** Every action is checked on the server against the user's role. Hiding a button is not a permission check.
- **P2.** Viewing a donor's home address is a logged action. Lists show the name, town and the first part of the postcode only [Proposed].
- **P3.** The founder is an MWT trustee, so the platform operator role and any MWT role must be different user records. Access as operator is separate and logged (`docs/PRODUCT-STRATEGY.md` §6c).
- **P4.** At least two people hold the claim approver or administrator roles, so a claim can be prepared and approved by different people (R12). If MWT has only one, the administrator records that exception and a viewer must countersign [TBD].

## 4. Functional requirements by workflow

Each workflow lists its roles, inputs, outputs, validation, error handling, audit and acceptance criteria. Acceptance criteria use Given/When/Then, like `specs/03-requirements.md`. Their IDs (`AC-W1-1` and so on) are referenced by the backlog.

### W1. Onboarding a charity administrator

- **Roles:** the platform operator creates the charity and the first administrator. The administrator invites the others.
- **Inputs:**
  - charity name and number
  - charity structure: trust, CIO or charitable company [TBD Treasurer]
  - accounting year end
  - HMRC Charities reference [TBD: whether to store it]
  - fund list from `content/funds.json`, with a "Gift Aid allowed" flag per fund, set by the Treasurer
  - declaration wording versions from `lib/giftaid/declaration.ts`
- **Outputs:**
  - a charity record with settings
  - user invitations
  - a checklist showing what is still needed before the first claim
- **Validation:**
  - The charity number is digits only.
  - The structure must be set, because the claim deadline depends on it (R9).
  - The accounting year end is a valid day and month.
  - Each fund's Gift Aid flag must be set explicitly. The flag is a Treasurer decision, never a default; Zakat, Interest Money and similar funds are not decided here.
- **Errors:**
  - An invitation to an email that already belongs to another charity is refused.
  - Settings can't be saved while a claim is being prepared if the change would alter its deadlines.
- **Audit:** charity created, settings changed (field names, old and new values: these settings are not personal data), user invited, role granted or removed.
- **Acceptance criteria:**
  - **AC-W1-1:** Given a new charity, when the administrator opens the platform, then a checklist shows the missing settings, and claims can't be prepared until the structure, accounting year end and fund flags are set.
  - **AC-W1-2:** Given an invited volunteer, when they sign in, then they see only volunteer actions, and a request to approve a claim is refused by the server.
  - **AC-W1-3:** Given any role change, when it is saved, then the audit log records who made it, when, and the old and new role.

### W2. Importing historical donations

- **Roles:** volunteers and approvers import. Only an approver can undo a batch.
- **Inputs:** CSV files from:
  - the bank (Santander export format [TBD: a sample from the Treasurer])
  - PayPal
  - the existing Google Sheet's Donations tab
  - a generic template for anything else (cash or cheque lists, platforms such as JustGiving)
- **Mapping:** each source has a saved column mapping: date, amount, payer name, payer reference, fund and source reference.
- **Outputs:**
  - an import batch with counts: rows read, imported, duplicates skipped, rejected
  - a rejected-rows report, giving the row number and reason but not the row's contents
  - **payments** (money received), each split into one or more **donations** (one per fund)
- **Validation:**
  - The date is a real date, not in the future, and not before 1 January 2000.
  - The amount is positive, with at most 2 decimal places. It is stored in pence as a whole number, never as a decimal.
  - The currency is GBP; other currencies are rejected in the MVP.
  - The fund matches a known fund, or is set to "Unknown fund" for review.
  - **Duplicates:** the same source, source reference, date and amount is already imported, or the whole file has been imported before (same file hash).
  - **Credits that aren't donations** (refunds, interest, transfers between MWT's own accounts, HMRC Gift Aid payments) can be marked so on import, or later. HMRC payments are recognised by a configurable reference pattern and sent to W9 instead of being treated as donations.
- **Errors:**
  - A file with the wrong columns stops at a preview, before anything is saved.
  - A partly valid file imports the valid rows only after the user confirms; rejected rows are listed.
  - Nothing is half-saved: a batch commits all its rows or none.
- **Audit:** the batch (who, when, source, file hash, counts), any undo, and each manual edit to a donation (field names, with old and new values for non-personal fields).
- **Acceptance criteria:**
  - **AC-W2-1:** Given a bank CSV, when it is imported, then the preview shows the counts before saving, and confirming saves every valid row in one batch.
  - **AC-W2-2:** Given the same file imported twice, when the second import runs, then no donation is duplicated and the user is told why.
  - **AC-W2-3:** Given a batch with no donations yet in a claim, when an approver undoes it, then its payments and donations are removed and the undo is logged. Given any donation in a claim, the undo is refused.
  - **AC-W2-4:** Given an HMRC Gift Aid credit in a bank file, when it is imported, then it is not treated as a donation and appears in W9 to be recorded.

### W3. Importing and managing Gift Aid declarations

- **Roles:** volunteers enter and import. Approvers cancel, mark invalid or merge donors.
- **Inputs:**
  - the existing Sheet's Declarations tab (CSV)
  - paper declarations typed in
  - oral or email declarations, recorded with the date and the evidence reference
  - in later releases, the website form directly (`docs/mvp/BACKLOG.md`)
- **Outputs:**
  - a **donor** with their name and home address
  - a **declaration** with its wording version, channel, date, scope and status
  - a list of declarations that are missing information
- **Validation** [HMRC] chapter 3.6 and 3.9; [MWT] `lib/giftaid/validate.ts`:
  - Full name. Title at most 4 characters; first name and surname at most 35 each. A company name or joint names are not allowed: flag for review, because a declaration that names a company or two people is invalid.
  - Home address. For UK donors, at least a house name or number and a full postcode, normalised to upper case with one space. Non-UK donors need a full address and country; Isle of Man and Channel Islands postcodes are not entered. A work or "care of" address is not acceptable: the volunteer confirms it is a home address.
  - The charity name and the gifts covered: single donation, or past 4 years and future, per MWT's wording.
  - The tax explanation was given: true for the website and paper forms that carry MWT's wording; recorded for oral declarations.
  - For **oral declarations**, the date the written confirmation was sent [Proposed: required before the declaration can be used, following HMRC chapter 3.7].
  - **Status values:** active, cancelled (with date), invalid (with reason) and superseded (replaced by a newer declaration).
- **Rules:**
  - Cancellation applies from its date. Donations made before it stay covered, a change from today's Sheet, which ignores cancelled declarations entirely.
  - A returned confirmation letter ("not known at this address") is treated as a cancellation [HMRC] chapter 3.7.
- **Errors:**
  - Likely duplicate donors (same surname and postcode, or same email) are shown for a person to merge. They are never merged automatically.
  - A declaration with missing details is saved, flagged "Missing information" and kept out of claims.
- **Audit:** declaration created, edited (field names only, no values), cancelled, marked invalid, merged; address viewed (P2).
- **Acceptance criteria:**
  - **AC-W3-1:** Given a declaration with no house name or number, when it is saved, then it is flagged "Missing information" and none of its donations can enter a claim.
  - **AC-W3-2:** Given a declaration cancelled on 1 March, when donations from February and April are checked, then February's can be claimed and April's can't.
  - **AC-W3-3:** Given two donor records with the same surname and postcode, when a volunteer opens either one, then a "possible duplicate" notice appears, and only an approver can merge them.
  - **AC-W3-4:** Given the Sheet's Declarations tab, when it is imported, then each row's reference (`GA-…`), date, wording version and status are kept.

### W4. Matching declarations to eligible donations

- **Roles:** the rules run automatically. Volunteers can propose a match; approvers confirm or reject proposals and exceptions.
- **Matching rules, in order** (deterministic; the rule used is stored with the match):
  1. **R-REF:** the payment reference contains the declaration reference (`GA-xxxxxxxx`) or a donor reference issued by MWT.
  2. **R-EMAIL:** the same email address. This is today's rule in `GiftAid.gs`.
  3. **R-NAME-PC:** the same surname and normalised postcode. This is also today's rule.
  4. **R-PAYER:** the bank payer name equals, after normalisation, the name of exactly one donor with an active declaration, or a payer name a person has already linked to that donor [Proposed]. Normalisation means upper case, no punctuation, and initials allowed for the first name.
- **Outcomes:**
  - **Matched (automatic):** exactly one candidate from rules 1 to 3.
  - **Suggested:** one candidate from rule 4, or a volunteer's proposal. It needs an approver to confirm.
  - **Several matches** or **no match:** goes to the exceptions queue (W6).
- **Eligibility checks after matching** (§6 rules R1 to R11): a matched donation is "Claimable" only when every rule passes. Otherwise it shows the first rule that failed.
- **Outputs:** each donation's match status, rule, declaration and eligibility status, with its reason.
- **Errors:** a declaration edited after matching causes its matched donations to be checked again. Donations already in a submitted claim are never re-checked silently; a difference is raised as an exception.
- **Audit:** every automatic run (counts per rule), every confirmation or rejection (who, rule, donation and declaration IDs).
- **Acceptance criteria:**
  - **AC-W4-1:** Given a donation with the same email as one active declaration, when matching runs, then it is matched by R-EMAIL with no human step, and its eligibility is checked.
  - **AC-W4-2:** Given a payer name that matches one donor, when matching runs, then it is "Suggested", not matched, until an approver confirms it.
  - **AC-W4-3:** Given two candidate declarations, when matching runs, then the donation goes to the exceptions queue as "Several matches", and nothing is chosen automatically.
  - **AC-W4-4:** Given the same data, when matching runs twice, then the results are identical. Matching is deterministic and has no randomness or AI.

### W5. Identifying unclaimed Gift Aid

- **Roles:** everyone can see the figures. Viewers can't drill down to addresses.
- **Outputs** (each with a count and value; Gift Aid is calculated by R13):

| Figure | What it is |
|---|---|
| **Ready to claim** | Claimable donations not yet in a claim |
| **Blocked by missing information** | Matched, but a rule fails for a fixable reason, such as a missing house number or the written confirmation not yet sent |
| **Needs a declaration (estimate)** | Donations from individuals with no declaration, inside the time limit. MWT could ask these donors for a declaration. Shown as an estimate, never billed or claimed |
| **Deadlines** | Claimable or blocked value whose claim deadline (R9) falls within 3, 6 and 12 months, and anything already past its deadline |

- **Validation:** figures are recalculated from stored data on every view, or cached with the time they were calculated. They never come from an earlier copy that could be stale.
- **Audit:** exporting a figure's underlying list is logged.
- **Acceptance criteria:**
  - **AC-W5-1:** Given 10 claimable donations totalling £400, when the dashboard loads, then "Ready to claim" shows £100.00 of Gift Aid from 10 donations.
  - **AC-W5-2:** Given a claimable donation whose deadline is in 2 months, when the dashboard loads, then it appears under "Claim within 3 months".
  - **AC-W5-3:** Given donations with no declaration, when the dashboard loads, then they are shown separately as an estimate, and they can't be added to a claim.

### W6. Reviewing exceptions and unmatched records

- **Roles:** volunteers investigate and propose. Approvers decide.
- **Exception types:** no match; several matches; suggested match; possible duplicate donor; missing information; possible company or joint donor; unknown fund; fund doesn't allow Gift Aid; possible benefit or payment for goods (flagged by the importer, or by a volunteer); declaration changed after a claim; HMRC difference (from W10).
- **Actions:**
  - link to a donor or declaration
  - mark "Not eligible" with a reason from a fixed list plus a note
  - mark "Not Gift Aid" (for example, a company donation)
  - request information: a task for a named volunteer
  - defer until a date
- **Validation:** marking a donation "Not eligible" or confirming a match needs an approver. A note is required for "Other".
- **Errors:** two users acting on the same exception: the second is told it has already been resolved (optimistic locking).
- **Audit:** every decision, with its reason code and note. Notes must not contain addresses: the field warns when it sees a postcode pattern.
- **Acceptance criteria:**
  - **AC-W6-1:** Given 25 exceptions, when a volunteer opens the queue, then they are grouped by type, with the oldest and highest value first, each with a plain-English explanation and the next step.
  - **AC-W6-2:** Given a volunteer, when they try to mark a donation "Not eligible", then the server refuses and offers "propose to approver" instead.
  - **AC-W6-3:** Given any decision, when it is saved, then the audit log shows who decided, when, the reason and the records affected.

### W7. Generating HMRC claim schedules

- **Roles:**
  - A volunteer or approver prepares a draft.
  - A **different** approver approves it (R12).
  - Only an approved claim can be downloaded for submission.
- **Inputs:** a claim period (defaults to everything claimable), filters by deadline, and the option to group regular donations from one donor in the same accounting period into one line [HMRC].
- **Outputs:**
  - a claim with lines
  - a validation report
  - a schedule file with HMRC's columns in HMRC's order: Item, Title, First name, Last name, House name or number, Postcode, Aggregated donations, Sponsored event, Donation date (DD/MM/YY), Amount (2 decimal places, no £ sign) [HMRC]
- **The MVP output is rows to paste into HMRC's official schedule spreadsheet** (an `.ods` file), as today's `exportGiftAidClaim` does. Filling HMRC's template automatically is a later improvement.
- **Validation:**
  - At most **1,000 lines per schedule** [HMRC]. Larger claims split into several schedules.
  - Every line passes R1 to R11 at the moment of approval, not just at drafting.
  - No donation appears in more than one active claim. This is enforced by a database constraint, not just the user interface.
  - Field lengths and formats as above. No leading or trailing spaces [HMRC].
  - Aggregated lines are outside the MVP. HMRC's rule is donations of £20 or less each, at most £1,000 per line, a description of up to 35 characters and the same accounting period. The data model allows them; the screen doesn't offer them.
  - Sponsored event lines are outside the MVP, for the same reason.
- **Errors:**
  - A line that fails at approval blocks approval, and the reason is shown.
  - An approver can remove the line (it goes back to "Ready to claim") or fix the data and re-validate.
- **Audit:** draft created, line added or removed, validation run (counts), approved (approver), schedule downloaded (who, when, file hash).
- **Acceptance criteria:**
  - **AC-W7-1:** Given 1,200 claimable donations, when a claim is prepared, then two schedules are produced (1,000 and 200 lines), each validated.
  - **AC-W7-2:** Given a draft prepared by user A, when A tries to approve it, then the server refuses. When user B (an approver) approves it, then it is locked.
  - **AC-W7-3:** Given a donation already in a draft or submitted claim, when another claim is prepared, then that donation can't be added.
  - **AC-W7-4:** Given an approved claim, when its schedule is downloaded, then every row matches HMRC's column order and formats, and the file's hash is logged.

### W8. Recording submitted claims

- **Roles:** an approver.
- **Inputs:**
  - the submission date
  - the HMRC reference or acknowledgement shown by Charities Online, if any [TBD: confirm what Charities Online provides]
  - optionally, an attached copy of the submitted file (stored encrypted), or only its hash
- **Outputs:** the claim status becomes "Submitted", and an expected payment date is set: 4 weeks for online claims [HMRC], editable.
- **Validation:** only approved claims can be marked submitted. The submission date is not before the approval date and not in the future.
- **Errors:** submitting twice is refused. Undoing a submission needs an approver's reason, and is allowed only before any payment is recorded.
- **Audit:** submission recorded, attachment added, any undo with its reason.
- **Acceptance criteria:**
  - **AC-W8-1:** Given an approved claim, when an approver records its submission, then the claim and its lines can't be edited, and the dashboard shows it under "Submitted, awaiting payment" with the expected date.
  - **AC-W8-2:** Given a submitted claim with no payment 6 weeks after submission, when the dashboard loads, then it is flagged "Payment overdue: check Charities Online".

### W9. Recording HMRC payments

- **Roles:** an approver records or confirms the payment. A volunteer may import the bank file it arrives in (W2).
- **Inputs:** the date received, the amount, and the bank reference, entered by hand or recognised in a bank import. HMRC may also send a remittance or letter, which can be attached.
- **Outputs:** an HMRC payment record, unreconciled until W10.
- **Validation:** the amount is positive and the date is not in the future. A payment with the same date, amount and reference is flagged as a likely duplicate.
- **Audit:** payment recorded or imported, edited, deleted (deletion only while unreconciled, with a reason).
- **Acceptance criteria:**
  - **AC-W9-1:** Given a bank import containing an HMRC Gift Aid credit, when it is imported, then an HMRC payment is created as "Unreconciled", and the approver is asked to confirm it.

### W10. Reconciling payments against claims

- **Roles:** the platform suggests. An approver confirms.
- **Rules:**
  - The suggestion is the submitted claim (or claims) whose expected Gift Aid equals the payment amount.
  - Expected Gift Aid is the sum of each line's Gift Aid under R13.
  - If no exact match exists, the oldest submitted claim is suggested and the difference is shown.
- **Outcomes:**

| Outcome | What it means |
|---|---|
| **Reconciled** | Paid in full |
| **Part paid** | Less than expected: the difference is recorded, and the claim stays open for an explanation |
| **Over paid** | More than expected: recorded for investigation |
| **HMRC adjustment** | HMRC rejected or recovered specific lines. The approver marks those lines "Rejected by HMRC" with a reason, and they become exceptions (W6). They are never re-claimed automatically |

- **Validation:** the amounts allocated from a payment add up to the payment. One claim can be paid in several payments, and one payment can cover several claims.
- **Audit:** reconciliation created or changed, with every allocation and difference.
- **Acceptance criteria:**
  - **AC-W10-1:** Given a submitted claim expecting £250.00 and an HMRC payment of £250.00, when the approver confirms the suggestion, then the claim is "Paid and reconciled", and every line is marked "Paid".
  - **AC-W10-2:** Given a payment £10.00 short, when it is reconciled, then the claim is "Part paid", a £10.00 difference is recorded, and an "HMRC difference" exception is created.
  - **AC-W10-3:** Given any reconciled claim, when a viewer opens it, then they can trace each line to its donation, declaration and HMRC payment (the audit trail HMRC expects, chapter 3.27).

### W11. Calculating attributable Gift Aid and recovery fees

This is for future commercial customers. MWT is charged nothing, so its fee rate is 0% and no invoice is produced. The calculation runs on MWT's data so it is proven before any charity is charged.

- **Roles:** administrators and viewers can see the report.
- **Definitions** [Proposed; the contract definitions in `docs/PRODUCT-STRATEGY.md` §6 still need legal review]:
  - **Baseline:** donations already claimed before the charity started using the platform, or claimed outside it, are recorded as "claimed elsewhere" and are never attributable.
  - **Attributable Gift Aid received:** for each claim line paid by HMRC and reconciled (W10), the Gift Aid actually received for that line. It counts only if the donation wasn't in the baseline and the charity hadn't already claimed it. Lines rejected or later recovered by HMRC count as zero, or as negative if they had already counted.
  - **Fee:** the charity's fee rate × attributable Gift Aid received, by billing period. Optionally capped (`docs/COMMERCIAL-VIABILITY.md` §8). Each claim line is counted once, keyed on the line's ID.
- **Outputs:** a report by period of attributable Gift Aid received and the fee (£0 for MWT), with a line-level download.
- **Acceptance criteria:**
  - **AC-W11-1:** Given lines paid in two different periods, when the report runs, then each line counts once, in the period its payment was reconciled.
  - **AC-W11-2:** Given a line later recovered by HMRC, when the report runs, then a negative entry reverses it in the period of the recovery.
  - **AC-W11-3:** Given MWT's fee rate of 0%, when the report runs, then the fee is £0.00 and nothing is invoiced.

## 5. Volunteer experience

Designed for volunteers who are not technically confident. MWT's accessibility target applies: WCAG 2.2 AA (`specs/constitution.md`).

**Home page.** Six panels, each with one number, one sentence and one button:

| Panel | Example wording | Button |
|---|---|---|
| **Needs attention** | "14 donations need a decision. The oldest is 9 days old." | Review |
| **Gift Aid you can claim now** | "£1,240.50 from 312 donations is ready to claim." | Start a claim |
| **Missing information** | "£96.50 is waiting for details, such as a house number for 12 donors." | Fix details |
| **Waiting for approval** | "1 claim (£1,240.50) is waiting for an approver. Prepared by Sam on 2 Dec." | Review claim (approvers only) |
| **Submitted, awaiting HMRC** | "1 claim submitted on 3 Dec. Payment expected by 31 Dec." | View |
| **Paid and reconciled** | "£3,420.00 received this year, all matched to claims." | View history |

**Design rules:**
- **Plain English.** "Declaration" is always explained on first use; reasons are written as sentences. For example: "Can't claim yet: the donor's house name or number is missing." It never shows a code like "R6 failed".
- **One clear next step** on every screen. Destructive or approving actions need confirmation, and show what will happen and who will see it.
- **Approval is explicit.** Anything that needs an approver is labelled "Needs approval". Volunteers see that the item has been sent to an approver, never a disabled button with no explanation.
- **Money is always shown as £0.00.** Gift Aid amounts are labelled "Gift Aid (25p per £1)" so the arithmetic is visible.
- **Status colours always have a text label**: green for done, amber for needs attention, red for blocked or past deadline. Colour alone never carries meaning.
- **Guided imports.** Choose the source, check the preview, then confirm. A plain list of what was skipped and why follows.
- **Undo** where it's safe: an import batch with nothing claimed, a deferral, an unconfirmed suggestion.
- **Personal data is shown only where needed.** Lists use names and the first part of the postcode.
- **A help link on every page** explains the step in under 100 words, with the relevant HMRC rule in plain English.
- **Weekly email summary** (optional, counts and amounts only, no donor data): MVP stretch, reusing the existing weekly count email pattern.

## 6. Gift Aid rules (deterministic)

Every rule has an ID. The platform stores the result of each rule for each donation, so the reason it is or isn't claimable can always be shown and audited. Rules are code with tests, not configuration a user can change. Where a rule needs a charity-specific value (structure, accounting year end, funds), that value is a setting changed only by an administrator and logged.

| ID | Rule | Source |
|---|---|---|
| R1 | The donation is money from an individual: not a company, not joint names, not a charity or trust. Payer names that look like companies are flagged for a person to decide, never auto-rejected | [HMRC] ch. 3.6.2 |
| R2 | It is matched to exactly one declaration that is active, or was active on the donation date | [HMRC] ch. 3.6 |
| R3 | The declaration covers the donation date. A single-donation declaration covers that donation only. A "past 4 years and future" declaration covers donations from 4 years before the declaration date onwards, until cancelled | [MWT] wording; [HMRC] ch. 3.9 |
| R4 | The declaration wasn't cancelled before the donation date, and isn't marked invalid | [HMRC] ch. 3.8 |
| R5 | For an oral declaration, the written confirmation was sent [Proposed] | [HMRC] ch. 3.7 |
| R6 | The donor has a full name and a home address: house name or number plus postcode for the UK, or a full address and country otherwise | [HMRC] ch. 3.9; schedule guidance |
| R7 | The amount is positive. No benefit beyond HMRC's limits, and not a payment for goods, services, membership or admission. Marked on the donation; the default is "no benefit known", and a person can change it | [HMRC] what you can claim on |
| R8 | The fund allows Gift Aid (a Treasurer setting) | [MWT] decision [TBD per fund] |
| R9 | **Within the claim time limit:** 4 years from the end of the accounting period the donation was received in (CIO or charitable company), or of the tax year ending 5 April (trust) | [HMRC] ch. 6.5 |
| R10 | Not already claimed: not in another active claim, and not marked "claimed elsewhere" | [MWT] `exportGiftAidClaim`; [Proposed] database constraint |
| R11 | Not dated in the future | [MWT] `exportGiftAidClaim` |
| R12 | **Four eyes:** a claim is approved by an approver who didn't prepare it | [Proposed], strategy §5.7 |
| R13 | **Gift Aid amount:** 25p per £1, calculated per claim line as amount × 25 ÷ 100 in whole pence, rounded half up. HMRC's payment is authoritative; any difference is shown in W10 | [HMRC] overview; [MWT] `lib/calculators.ts` rounds to the penny |

**AI boundary:**
- No rule uses AI.
- In later releases, AI may suggest a column mapping, read a scanned paper declaration into a draft for a person to check, or suggest a possible match. It may never set a match, a rule result, an eligibility status, a claim approval or a submission.
- Every AI suggestion is stored with `actor_type = ai`, and the person who accepted it is recorded.

## 7. Audit requirements (all workflows)

- **A1. Append-only log.** An `audit_event` is written in the same database transaction as every change, so a change can't be saved without its audit record. Events are never updated or deleted by the application.
- **A2. Tamper evidence.** Each event stores a hash of the previous event in that charity's log. A daily check verifies the chain and alerts on any break [Proposed].
- **A3. What is recorded:**
  - who: the user, or "system" or "ai" with the accepting user
  - when: UTC timestamp
  - what: the action, the entity type and ID
  - which fields changed
  - why: a reason code and note, where needed
- **A4. Personal data stays out of the log.** Values of personal fields (names, addresses, emails) are never written to the audit log, only the field names. The record itself holds the current value. Earlier values of a donor's address are kept in a `donor_address_history` table with the same retention as the donor.
- **A5. Viewers can read and export the log** for the independent examiner, with filters by date, user and claim.
- **A6. Retention.** Audit events are kept at least as long as the Gift Aid records they relate to (§8 N7).

## 8. Non-functional requirements

| ID | Requirement |
|---|---|
| N1 | **Cost:** free plans first; £0 in Milestone 1. A paid plan or service only with the founder's written approval, on the measured thresholds in `docs/mvp/MILESTONE-1.md` §1.7 (`docs/mvp/ARCHITECTURE.md` §8) |
| N2 | **Availability:** office-hours use and no on-call. A planned outage is fine with notice; data loss is not |
| N3 | **Recovery:** recovery point under 24 hours (nightly encrypted backup) plus the provider's point-in-time restore where the plan offers it. Recovery time under 2 working days. A restore test every quarter, and an independent key-recovery and restore test every 6 months that doesn't depend on the founder (`docs/mvp/MILESTONE-1.md` §4.3a) |
| N4 | **Security:** single sign-on with multi-factor authentication through MWT's Google Workspace accounts; least privilege; donor address and email fields encrypted at the application level; TLS everywhere; EU data residency (D1 has no UK option), approved by MWT's trustees before real data (`docs/mvp/MILESTONE-1.md` §1.2) |
| N5 | **Privacy:** no donor personal data in logs, analytics, error reports or AI calls; a data protection impact assessment before go-live; a data processing agreement between MWT and the platform owner (`docs/PRODUCT-STRATEGY.md` §6c). **No real donor data** until MWT's trustees approve the DPIA, data processing arrangements, residency and security controls (`docs/mvp/MILESTONE-1.md` §4.7) |
| N6 | **Accessibility:** WCAG 2.2 AA, keyboard-only use, visible focus, labelled controls |
| N7 | **Retention:** HMRC requires tax records to be kept 6 years after the end of the accounting period (charitable company) or, for a trust, the later of 6 years after the tax year and 12 months after the claim. Enduring declarations are kept while donations continue (HMRC ch. 3.30). MWT's current rule is 4 years from the last donation (`specs/05-gift-aid.md` §5). **The MVP deletes nothing** until the Treasurer resolves this conflict [TBD] |
| N8 | **Performance:** pages load in under 2 seconds for MWT's volumes [TBD volumes]. An import of 10,000 rows completes in under 1 minute |
| N9 | **Testability:** every rule R1 to R13 and every acceptance criterion has an automated test, using synthetic data only (no real donors) |
| N10 | **Portability:** standard SQL and plain CSV exports of every table, so MWT can leave with its data at any time |

## 9. Decisions needed before building

1. **Treasurer: MWT's charity structure** (trust, CIO or charitable company) and **accounting year end**. These set the claim deadline (R9).
2. **Treasurer: retention.** Align `specs/05-gift-aid.md` §5 (4 years) with HMRC's 6-year rule before any deletion feature is built.
3. **Treasurer: which funds allow Gift Aid** (R8). Zakat, Interest Money and others need the Treasurer's decision, and scholarly input where religious rules apply. The platform doesn't decide this.
4. **Treasurer: sample exports** (bank, PayPal and the Sheet tabs, with personal data removed or synthetic), MWT's volumes, and the last two years' claim totals for the baseline.
5. **Independent MWT trustees: adopting the platform for the pilot,** the written licence, the data processing agreement and data protection impact assessment, and who holds the administrator and approver roles (`docs/PRODUCT-STRATEGY.md` §6c).
6. **Owner: the hosting choices** in `docs/mvp/ARCHITECTURE.md` §9: database, sign-in and repository. Each adds a dependency, so per `AGENTS.md` §7 they need the owner's approval.
7. **Owner and Treasurer: four eyes with a small team.** Is there a second approver? If not, the countersignature rule in P4.
