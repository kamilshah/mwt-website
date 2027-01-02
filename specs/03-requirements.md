# Requirements

> Inherits all rules in `specs/constitution.md`. Canonical domain: `https://mercywelfaretrust.com`; sole public email: `info@mercywelfaretrust.com`. Never include UK street addresses, UK postcodes, or PII.

## Active Requirements

### REQ-HOME-001 – Simple homepage for Mercy Welfare Trust

- **Story:** As a visitor, I want to load a clear, simple homepage at `/` on https://mercywelfaretrust.com, so that I can understand Mercy Welfare Trust's mission and find the official contact email (`info@mercywelfaretrust.com`).
- **Priority:** Must
- **Acceptance criteria:**
  - Given the site is running for Mercy Welfare Trust on https://mercywelfaretrust.com
  - When a visitor opens `/`
  - Then the page renders Mercy Welfare Trust's name and mission overview
  - And the page displays `info@mercywelfaretrust.com` as a `mailto:` link
  - And the page shows "UK Registered Charity 1147907"
  - And the page sets its canonical URL to `https://mercywelfaretrust.com/`
  - And the page contains no UK street address, UK postcode, or personal data (PII)
  - And the page shows no internal notes (preview hosting, build details)

### REQ-FUNDS-001 – Funds catalogue
- **Story:** As a donor, I want to browse, search, filter and sort the charity's funds so that I can choose where to give.
- **Acceptance criteria:**
  - `/donate/` lists exactly the 13 canonical funds from `04-donation-and-payments.md` §2 (authoritative catalogue: `content/funds.json`; no Qurbani), sorted A to Z by default, with a Z to A option.
  - Search narrows the list by name or summary; "Confirmed Zakat-eligible funds only" shows only funds marked Yes (Madinah Project, Zakat).
  - Each fund has a page at `/product/<slug>/`; Fidyah shows "£7 per day (£210 for 30 days)" and Kaffarah £7 per day, and their basket forms work out the total from the number of days (T-051, T-080); Zakat shows the 612.36g silver nisab with its dated £ value (refreshed monthly, T-050) and a note to check the current silver price.
  - Unconfirmed values (Zakat eligibility, summaries, dates) show "[To be confirmed]"; each fund page can add the fund to the basket (`/donate/basket/`, T-051), with bank transfer and standing order offered as other ways to give (no "coming soon" note, owner 2026-12-02).

### REQ-GA-001 – Gift Aid information and estimator
- **Acceptance criteria:**
  - `/gift-aid-form/` explains 25p per £1 (£20 becomes £25), the 4-year lookback, ongoing until cancelled, the taxpayer's responsibility, higher-rate relief, cancellation by email and 4-year retention from the last donation.
  - The estimator shows Gift Aid and total for an amount (for example £100 → £25 Gift Aid, £125 total) and rejects negative amounts.
  - The online declaration form is shown as coming soon unless it is switched on (REQ-GA-FORM-001).

### REQ-GA-FORM-001 – Online Gift Aid declaration (T-042, prototype)
- **Story:** As a UK taxpayer, I want to make a Gift Aid declaration online, so that Mercy Welfare Trust can claim Gift Aid on my donations.
- **Acceptance criteria:**
  - The form collects the fields in `05-gift-aid.md` §3 and shows the §2 wording as the label of a required tick box.
  - The declaration is saved to the private Gift Aid Sheet before anything is emailed; if it can't be saved, the donor is told and nothing is sent.
  - The donor gets a confirmation email from the info@ mailbox with the wording, their details, the date and a `GA-` reference; the Gift Aid mailbox gets the same details.
  - Turnstile is required; nothing the donor types is logged or sent to analytics.
  - On a test address (`*.pages.dev` or a local server), only the approved test addresses in `RECEIPT_TEST_RECIPIENTS` are accepted (T-113; owner, #132: controlled recipients only). Any other is refused with a message, and nothing is saved or emailed. The live domain has no such limit.
  - Shown only when `GIFTAID_FORM_ENABLED` is `true` and Turnstile is set up.

### REQ-CONTACT-001 – Contact without storing personal data
- **Acceptance criteria:**
  - `/contact-us/` delivers the message internally to info@mercywelfaretrust.com (fields and flow as in REQ-CORE-INFO-001); no email app is needed.
  - The form asks for no phone, address or postcode; nothing is stored, and nothing the visitor typed is logged. *(Updated 2026-12-01 by REQ-CORE-INFO-001.)*

### REQ-CORE-INFO-001 – Core charity story, grassroots delivery and safe contact
- **Story:** As a visitor exploring Mercy Welfare Trust (https://mercywelfaretrust.com), I want to read our story since 2011, see how grassroots partnerships and local volunteers deliver dignified support, understand our transparency commitment, and reach the team via info@mercywelfaretrust.com without exposing street addresses, postcodes or personal data.
- **Priority:** Must
- **Routes:** `/about-us/` and `/contact-us/` stay canonical (existing WordPress URLs); `/about` and `/contact` redirect 308 to them.
- **Acceptance criteria:**
  - The About page, in the dark green design with `/images/mwt-logo.png`, presents the story since 2011, UK Registered Charity No. 1147907, the mission across food distribution, healthcare, education and emergency relief, grassroots and volunteer delivery, transparency with a link to the 100% Donation Policy, and info@mercywelfaretrust.com.
  - The contact form asks for Title (optional), Name, Email address, Subject, Message and a simple check; it validates each field with accessible errors and warns against phone numbers and postcodes in the message.
  - A valid form posts to `POST /api/contact` (Cloudflare Pages Function), which accepts same-origin requests only, re-validates server-side (fixed error messages that never echo input), and sends an internal email to `CONTACT_TO_EMAIL` using the HTML template with every field escaped. Success shows a confirmation; failure offers info@mercywelfaretrust.com.
  - Nothing typed is stored, and nothing typed appears in server, browser or test logs (logs carry status codes only).
  - Zero UK street addresses, UK postcodes or personal data appear in rendered text, source or fixtures.

### REQ-POLICY-001 – Policy pages
- **Acceptance criteria:**
  - `/100-donation-policy/` and `/privacy-policy/` show the drafts in `02-content-migration.md` §5a, with unconfirmed parts marked "[… to be confirmed]".
  - The footer on every page links to the 100% Donation Policy, Gift Aid and Privacy Policy pages.

### REQ-SEO-001 – Search engine basics
- **Acceptance criteria:**
  - Every page has a unique title, a description, an absolute canonical on `https://mercywelfaretrust.com` (trailing slash) and Open Graph data.
  - `/sitemap.xml` lists all public pages and the 13 fund pages (one per fund in `content/funds.json`); `/robots.txt` allows crawling and points to the sitemap.
  - Every page includes NGO JSON-LD with the charity number, URL, email and `https://mercywelfaretrust.com/images/mwt-logo.png`, and no address or postcode; `<` is escaped as `\u003c`.
  - Legacy WordPress URLs redirect as listed in `08-seo-redirects-analytics.md` §2.

### REQ-CONTENT-001 – Non-technical page editing
- **Story:** As a staff member or volunteer, I want to add and update pages without writing code, so that the website stays current while every change is still checked and approved.
- **Acceptance criteria:**
  - The editor at `/admin/` (GitHub sign-in) creates and edits pages in `content/pages/`; each change becomes a pull request with CI checks and a preview link, and goes live only when approved and merged.
  - Pages must pass the content rules (`lib/content/validatePage.ts`): name not already used by the site, title 3–60 and summary 50–160 characters, at least 50 characters of text, no HTML or inline images, and a hero image (if any) under `/images/` with descriptive alt text and a consent reference when it shows people.
  - Published pages appear with metadata, canonical URL, breadcrumb JSON-LD and in the sitemap; drafts (`published: false`) do not.

### REQ-IMAGES-001 – Images
- **Acceptance criteria:**
  - Uploaded images are JPG, PNG or WebP, at most 5 MB, with lowercase-hyphen names (`npm run images:check`).
  - The build creates WebP variants for each configured width, honours orientation, removes all EXIF and GPS metadata and never enlarges an image; pages request the size they display (the header logo is about 3 KB instead of 168 KB).

### REQ-SEC-001 – Security headers, spam protection and preview privacy
- **Acceptance criteria:**
  - Every page is served with a Content Security Policy (site, Cloudflare Turnstile and Google Analytics only; PayPal on the basket page, `09` §7), `nosniff`, Referrer-Policy, Permissions-Policy, `X-Frame-Options: DENY` and HSTS; `/admin/` has its own policy.
  - `*.pages.dev` previews and pre-launch hosts send `X-Robots-Tag: noindex`.
  - **Spam protection is mandatory (T-045):** the contact and Gift Aid functions process nothing until Cloudflare has accepted the form's Turnstile token for that form's action, checked server-side without the visitor's IP.
    - Missing, invalid, expired, reused or other-form tokens get 403 and a fixed "please redo the check" message.
    - Cloudflare failures or a missing or wrong key get 503 ("temporarily unavailable").
    - The widget explains when it can't load and offers a retry.
    - Setup: `docs/TURNSTILE-SETUP.md`.
  - **Monitoring (T-035):** server-side failures send a failure event with no personal data. `/api/health` shows readiness only (`specs/08` §7.0).

### REQ-ANALYTICS-001 – Analytics only with consent (owner, 2026-12-06, #138; #182; T-126; built, switched off)
- **Story:** As a visitor, I want to choose whether analytics run before any non-essential tracking starts, so that the charity can measure the site and donation journey without tracking me without consent.
- **Acceptance criteria:**
  - Given a first visit, when a page loads, then no analytics script loads, no analytics cookie is set and no request is made until the visitor accepts. Ignoring the banner is not accepting.
  - Given the visitor rejects, then the same holds, and they aren't asked again for six months.
  - Given the visitor accepts, then page views and the donation steps in `08` §6.1 are measured, with no name, email, address, phone number, Gift Aid detail, fund, amount, donation reference or PayPal ID in any parameter or address.
  - Given the visitor opens "Cookie settings" in the footer and rejects, then sending stops and Google's cookies are removed.
  - Given a preview or trial address, or the switch in `content/analytics.json` off, then no banner shows and nothing loads.
- **Before switching on:** `08` §6.1 (privacy check T-026, privacy policy #177, privacy approval of the finished controls).

## Proposed Requirements (draft – need Treasurer and CEO approval before build)
These stories record the direction agreed on 2026-12-01. They involve personal data, so each needs approval, and the privacy policy must be updated before any of them goes live. When approved, REQ-DATA-001 replaces the "nothing is stored" criterion in REQ-CONTACT-001 and REQ-CORE-INFO-001.

### REQ-CMS-001 – Editing and publishing pages without a build (owner decision 2026-12-05; T-061 to T-067)
- **Story:** As a staff member, I want to create, review and publish pages without a code change or CI run, with optional AI help, so that the website can be updated quickly while every page is still checked and approved by a person.
- **Decisions (owner, 2026-12-05):**
  - **Built here first:** the CMS is built in this repository, following the charity platform's Website Module design (its W-1 schemas and its published-snapshot rule), so it can be moved onto the platform with MWT's content as data (T-060).
  - **Decap and existing pages stay:** Decap CMS and the existing pages are unchanged until the new CMS is proven.
- **Acceptance criteria:**
  - **Built (T-061):** a page is validated as data by `lib/cms/`: a template, typed blocks, alt text and consent references, safe links, and the protected-content flag. Publishing builds one versioned snapshot of the whole site, which is refused if any page is invalid, two pages share an address, a page takes an address the site already serves, or a site link leads nowhere.
  - **Built (T-062):** `components/cms/CmsPage.tsx` renders a page's main content: the title as the only h1, then its blocks, using the site's existing classes and only words from the page. It doesn't use next/link, next/image, hooks or client code, so a Pages Function or the platform can render it on the server. Images it can't resolve, or whose address is unsafe, are left out.
  - **Built (T-066 and T-067, rules only):** the approval rules (`lib/cms/workflow.ts`) and the claims check (`lib/cms/claims.ts`).
  - **Paused (T-063 to T-067), owner decision Q-8 (2026-12-05):** the separate CMS infrastructure isn't built for MWT; the items below move to the platform's Website Module. Meanwhile pages are edited through pull requests: AI drafts, an authorised person previews and approves, and AI can't publish (`specs/11`, Q-8 note below the task list).
  - **Page maker (T-128, built but switched off until set up, `docs/PAGE-MAKER-SETUP.md`; [#279](https://github.com/kamilshah/mwt-website/issues/279); decided 2027-01-01):** lifts the pause for a smaller version for MWT. A website editor turns pasted text or a Word document, with photos, into a page: Claude drafts it, the editor checks it and publishes without GitHub. At most 200 AI requests a month. The editor who asked for the AI text may publish an ordinary page; protected content and AI limits are unchanged. The editor must answer, for each photo, whether it shows people, and whether the page is about a real person. Word checks keep the religious guidance they recognise from AI and from being published; they can miss some wording, so the editor also confirms there is none. Published pages can be indexed on the live site only (REQ-SEC-001).
  - **Planned for the platform (was T-063 to T-067):**
    - CMS pages are served from the published snapshot by a Pages Function, with no build. Existing static pages are untouched.
    - Drafts, revisions and approvals are kept; publishing needs an authorised person, and a second person when a revision contains AI-written text.
    - AI can only make drafts, never touches protected content (such as religious guidance), and its figures, quotes and named people are flagged unless they match approved facts.
    - **Resources:** the R2 bucket, D1 database, Cloudflare Access and the AI key need the owner's setup.

### REQ-DATA-001 – Contact enquiries are kept in the mailbox only (owner, 2026-12-06, #133)
- **Story:** As a visitor, I want my enquiry to go only to the charity's mailbox, so that my details aren't copied anywhere else.
- **Acceptance criteria:**
  - Each valid submission to `POST /api/contact` is emailed to the charity's mailbox, which is the only record of it. It is never written to a Google Sheet, a database, a log or any other store, whatever settings are present.
  - If the email can't be sent, the visitor is told, and nothing they typed is kept.
  - Failure events (T-035, `08` §7.0) are separate: they carry the form, the failure and a status code only, and switching them on stores no enquiry.
  - The receiving Apps Script (`integrations/google-sheet/Code.gs`) refuses a signed request that holds anything but a failure event.
- **Replaces** the queries log built on 2026-12-01 (T-011), which was off by default and has been removed.

### REQ-CONTACT-002 – Copy of the message to the sender (implemented 2026-12-01, switched off until set up)
- **Story:** As a visitor, I want a copy of the message I sent, so that I have a record of what I asked.
- **Acceptance criteria (draft):**
  - The form uses the email address the visitor already enters; a copy is sent only if they tick "Email me a copy".
  - The copy repeats only what they typed (escaped), states that it came from the Mercy Welfare Trust website, and gives info@mercywelfaretrust.com for replies.
  - Abuse protection: copies are sent only after the spam check (Turnstile) passes, and rate limiting is in place.

### REQ-REPORT-001 – Weekly report to the accounts team (Gift Aid counts, in the Gift Aid Sheet’s script)
- **Story:** As the accounts team, I want a weekly email summarising what came in through the website, so that we can process Gift Aid and contact donors without checking the spreadsheet every day.
- **Acceptance criteria (draft):**
  - Sent once a week (Monday 08:00 UK time by default, changeable in the script) only when there is something new; no email in an empty week.
  - Contains counts and totals only (new Gift Aid declarations and, once checkout exists, donations by fund) and a link to the spreadsheet. No names, emails or addresses in the email.
  - Runs inside Google (script attached to the spreadsheet), so the data never passes through GitHub or CI.
  - Recipients: the `REPORT_RECIPIENTS` script property inside the spreadsheet, never in the repository.
  - Contact enquiries are never counted or reported here. The weekly enquiry report (T-013) is withdrawn and its code removed, with no activation step (#133).

### REQ-ADS-001 – Check Google Ads campaign files (owner, 2026-12-30, #254; T-117; built, and passed on a test account and then on the live account on 2026-12-31)
- **Story:** As the Owner, I want to compare a campaign file in this repository with our Google Ads account and have Google validate it, so that I can see exactly what would change before anything is published.
- **Acceptance criteria:**
  - **The file.** Given a campaign file, when `npm run check` runs, then it is checked without network access: every field, Google's length limits, and every link, whose host must be exactly the canonical domain over HTTPS. A file can't set a status.
  - **The comparison.** Given a run, then it lists what would be created and which settings would change, including budget and bidding. A new campaign is always paused. Campaigns match by exact name, a duplicate is an error, and the status of an existing campaign is never compared. Items that are only in the account are left alone, and nothing is ever proposed for removal.
  - **Nothing changes.** Given a `check` run, then only searches and validate-only requests are sent to Google Ads. A `create` run is the only exception (REQ-ADS-002).
  - **Public log.** The output holds only the file's own values, fixed messages, counts of the file's items and Google's error codes. It never shows a value, name or number from the account, or Google's own text.
  - **Failures.** Given a missing setting, a refusal, a timeout or a partial answer, then the run fails and says so.
  - **Approval.** The workflow is manual and runs from `main` only. Before the Owner is asked to approve, a first job with no secrets or sign-in shows the whole campaign file and the chosen account on the run's page (owner, 2026-12-31). Before it signs in, it proves that the `google-ads` environment has the Owner as its only reviewer, is limited to `main`, can't be bypassed, and was approved by the Owner in that run.
  - **Sign-in.** Keyless. Google trusts only this workflow file on `main`, started by hand, in this repository (by numeric ID) and that environment. It refuses any other workflow, even one on `main` that names the environment. The test and live accounts have separate service accounts and settings, and a run stops if the account is the other kind.
  - **Privacy.** No donor data, performance, billing or user details are read.
- **Order of proof:** a recorded run on a Google Ads test account comes before the live account is connected (`docs/GOOGLE-ADS-SETUP.md` §6).
- **Not covered:** creating campaigns (REQ-ADS-002), editing them, Ad Grants rules, reporting, and conversion tracking (`08` §6.4).

### REQ-ADS-002 – Create a checked Google Ads campaign, always paused (owner, 2026-12-31, #260; T-119; built; proven on a test account on 2026-12-31: created paused, matches its file, and a second create run refused; then created the first campaign on the live account, paused)
- **Story:** As the Owner, I want to create a checked campaign in our Google Ads account from its file, always paused, so that I don't have to build it by hand and nothing can run until I switch it on.
- **Acceptance criteria:**
  - **Choosing.** The workflow of REQ-ADS-001 has a choice of `check` or `create`, `check` by default. A missing or unknown choice stops the run. Every approval, sign-in, public log and privacy rule of REQ-ADS-001 applies to both.
  - **Approval.** Given a create run, then the page shown before approval says that approving checks this campaign with Google and then, only if the check passes, creates it, in which account, paused, and its daily budget.
  - **Create only.** Given a campaign with that name in the account, or a validation error, then nothing is sent. Otherwise the validated request is sent once.
  - **Always paused.** The code refuses any request that does more than create one paused campaign with its own unshared budget, targeting, ad groups, keywords, ads, sitelinks and callouts. Each item may hold only the fields that the tool itself sends, with values of the right kind. So it must be a Search campaign, off the content network, with one way of bidding and at least one location and language; a location or language can't be excluded instead of targeted, and an ad group keyword can't be negative. It can't update, switch on or remove anything.
  - **Created.** Given a complete success answer, then the run reads the account again, and succeeds only if exactly one campaign has the name, it is paused, and it matches the file with every part compared.
  - **Refused.** Given a refusal with Google Ads error codes, then the run fails, shows the codes, and says that nothing was created.
  - **Unknown.** Given any other answer, or none, then the request is never repeated. The run fails, says whether the campaign was found, and sends the Owner to Google Ads.
  - After sending, no message says that nothing was changed.
- **Before the live account:** a create run on the test account, and the Owner's recorded approval of the exact file. A separate live check run is not needed, because every create run has Google validate the whole campaign first (owner, 2027-01-01). Each create run is recorded on #260.
- **Not covered:** editing, switching on, pausing or removing campaigns, and Ad Grants rules.

### REQ-ADS-003 – Write, approve and upload Google ads on a staff page (owner, 2027-01-01, #280; T-129; built but switched off until set up, `docs/STAFF-ADS-SETUP.md`)
- **Story:** As a staff member, I want to draft ads on a private page and have an approver upload them, so that we can prepare ads without GitHub and nothing reaches Google Ads unapproved.
- **Acceptance criteria:**
  - **Staff only.** Given no valid Cloudflare Access sign-in, or an email not on the editor list, then every request is refused. With the settings missing, the page is off.
  - **Drafting.** Given notes, one of the listed donation pages and a daily budget, then Claude drafts two ad groups, or the person starts blank. Notes are refused, and never sent to AI, if the checks find personal details or wording they recognise as religious guidance. Word checks can miss some, so the page also tells the person to leave guidance out, AI is told never to write it, and the writer and approver check the result. AI never sets the budget. It shares the page maker's monthly limit.
  - **Ready to send.** Ads can be sent only if they meet the rules of REQ-ADS-001, have at least two ad groups and no one-word phrases, cost at most USD 329 a day, hold no wording that the word checks recognise as scripture, a ruling or a claim that all of a donation is passed on, and have every figure, date, quote and name ticked. Word checks can miss some, so the writer also confirms that there is none, and that the ads say nothing the page doesn't, and the approver reads every line. The server checks all of it again when they are sent, approved and uploaded.
  - **Who approves.** Only the Owner and the people the Owner names. A named approver can't approve ads they wrote or changed. Ads can't change while they wait.
  - **Google sign-in.** Given an approval, then the approver signs in to Google. The sign-in is good once, for that person and that version, for 10 minutes. The access is used for one upload, then given back; it is never stored, logged or sent to the browser.
  - **Upload.** The campaign is created as in REQ-ADS-002: only after Google has validated it, only if the name is free, once, always paused, then read back. If Google's answer is unclear, nothing is sent again until an approver says whether the campaign is there and paused. What the upload found stays on the screen, and the screen never says "paused" unless the read-back or that person confirmed it.
  - **Record.** Each step, including every saved change, is kept with its time and a pseudonymous ID of who did it, never an email address.
- **Not covered:** editing, switching on or removing campaigns; how the ads are doing (a later story).

### REQ-GA-STORE-001 – Gift Aid declaration storage strategy
- **Decided 2026-12-01** (T-010): fields, storage, encryption, access, audit, retention and deletion, and cancellations are in `05-gift-aid.md` §3–§7. Still `[TBD]`: HMRC claim export (§6) and mailbox clean-up (§5).

### REQ-PAY-001 – Online donations: basket, PayPal checkout, records and receipts (designed owner, 2026-12-02; T-051 to T-058; built, and switched on for the sandbox trial only, T-109, apart from the `/donate/thank-you` page, T-055, and refunds, #178)
- **Story:** As a donor, I want to add one or more funds to a basket and pay once with PayPal or a card, adding Gift Aid if I am a UK taxpayer, so that I can give to several causes in one go and get a receipt.
- **Decisions (owner, 2026-12-02):** PayPal only; one-off online gifts only (monthly giving by standing order, `/bank-transfer/`); a basket of several funds; the Gift Aid declaration is made in checkout, before payment; the charity sends its own HTML receipt email from its own connected account (owner, 2026-12-06, #126); every completed donation is recorded in the private Sheet's Donations tab.
- **Acceptance criteria (draft):**
  - **Basket.** Given a donor is on a fund page or `/donate/`, when they choose an amount and add the fund, then it appears in the basket with the fund name and amount, and the basket keeps its lines (fund slug and amount only, no personal data) when they move between pages. Lines can be changed or removed. Fidyah and Kaffarah amounts come from their £7-per-day calculator; the Zakat amount is typed in.
  - **Amounts.** "Any amount" funds show suggested amount buttons plus an "Other" box. The button figures are `[TBD – Treasurer]`; until they are approved only the "Other" box is shown. The minimum gift is £7 (owner for the Treasurer, 2026-12-28), checked for each fund's amount except Fidyah and Kaffarah, which are priced by the day.
  - **Monthly.** Checkout offers no subscription. A "Give monthly" link goes to the standing order details on `/bank-transfer/`.
  - **Contribution to processing costs (owner, 2026-12-06, #131).** A box to add **2%** of the donation is ticked by default, and one tap unticks it. The percentage is a setting. The contribution and the new total are always shown with the button that leads to PayPal, as a separate line from the gift.
    - It is worked out on the server, recorded separately from the donation, and never called PayPal's fee. PayPal's actual charge is recorded separately.
    - **Built (T-087, T-104):** the box is on the form, and the next step shows the contribution and total the server worked out, above "Continue to PayPal". Hidden while online payment is off.
    - **Gate before live payments:** the governance and legal review of the wording and the pre-ticked box is recorded. UK consumer rules ban pre-ticked boxes for extra payments on purchases, and the Fundraising Regulator's Code expects clear donor choice.
  - **Donor details.** An optional title (Mr, Mrs, Miss, Ms, Dr) comes first (owner, 2026-12-02). Name, email and home address are required from every donor (owner, 2026-12-02 and 2026-12-06): for the receipt, the record and post. A phone number may be given but is **optional** and marked so (owner, 2026-12-06, #126; built, T-104). The address has a country (United Kingdom by default, or "Another country" with the country typed in); UK postcodes are checked, overseas postal codes are optional. An unticked box "Send me updates about Mercy Welfare Trust's work by email" records email marketing consent; without it the email is used only for the receipt and questions about that donation. The charity may send updates and appeals by post unless the donor ticks "Please don't send me updates or appeals by post" (unticked; the form says so above the fields).
  - **Gift Aid.** A "Boost my donation by 25% with Gift Aid" box opens the declaration wording from `05-gift-aid.md` §2–§3; it uses the home address above, which must be in the UK. Gift Aid applies to the donor's own gift, not the contribution to processing costs. After a verified payment the declaration is saved once in the Gift Aid Sheet and the donor gets the usual confirmation email; a repeat donor with the same details keeps their earlier declaration (owner, 2026-12-28, DD-4; built, T-110, `05` §3).
  - **Payment.** When the donor continues to payment, then the server (not the browser) works out each line's amount from `content/funds.json`, creates the PayPal order and, after approval, captures it and checks the result with PayPal before anything is recorded.
  - **No pop-up (owner, 2027-01-01; T-134, built).** When the donor presses "Continue to PayPal", then the same tab goes to PayPal's own page, where they sign in and pay, and PayPal sends them back to `/donate/basket/`, which shows the outcome with nothing more to press. Given they approve the payment and never come back, then PayPal's message to the server completes it once. Given they come back without paying, then the same order is offered again. Given their browser won't save the order, then they are told and aren't sent to PayPal, because a payment made there couldn't be found again. Whether PayPal's page offers a card to donors without an account depends on the charity's PayPal account: `[TBD]`, to be checked in the sandbox trial (#201).
  - **Records.** After a verified capture, one row per fund line is written to the Donations tab: date, channel "PayPal (website)", fund code, fund name, amount, the daily rate and number of days for a daily-rate fund (T-111, #180), fee covered, Gift Aid yes/no, Gift Aid reference, PayPal capture ID, donor name, donor email, home address and country, email marketing consent, postal opt-out. The same capture is never written twice.
  - **Receipt.** The charity's receipt is an HTML email with no PDF, sent from the charity's own connected account through the `NotificationSender` interface (#126; built, T-085 and T-089). It lists each fund and amount, the total, the date, the PayPal reference and, if made, the Gift Aid reference. PayPal also sends its own receipt. Payment and receipt are separate outcomes: a receipt that fails never reverses, downgrades or repeats a payment (#121).
  - **Confirmation and errors.** On success `/donate/thank-you` lists the funds and amounts (no personal data in the URL). If the donor cancels in PayPal the basket is kept and they return to checkout; if payment or recording fails they see a plain message and info@mercywelfaretrust.com, and nothing is recorded as paid.
  - **Privacy.** Names, emails, Gift Aid details and PayPal IDs never appear in logs, analytics, URLs, the client bundle or CI output. One exception: PayPal's own page has its order ID in its address, and PayPal adds its IDs to the address it sends the donor back to; the page removes them at once (T-134). Donor names, emails and home addresses in the Donations tab are kept for six years, then reviewed for deletion (owner, 2026-12-06, #120; `05-gift-aid.md` §5). The Treasurer and trustees must validate this before real donor data is processed; until then the public wording still says 4 years.
  - **Data by outcome (#120).** A successful donation keeps name, email, home address and phone if given. A failed or abandoned one keeps name, email and phone if given, and never an address. Following up a donation is separate from marketing consent, and isn't switched on until its lawful basis is checked.
  - **Temporary details (OD-3, #150, 2026-12-23).** Until payment, recording and receipt are settled, the donor's details are held encrypted in Cloudflare D1, with as few fields as possible, a fixed expiry and proven deletion. D1 is never a permanent donor record. The store (T-102, #194) and saving at checkout before PayPal is called (T-097, #189) are built and connected (T-106), and not configured: the owner creates the databases and keys before the trial.
  - **What the donor sees (T-104, #196; `docs/DONATION-WORKFLOW.md` "The checkout page").** Built; off while `onlinePayment` is false.
    - Given valid details, when the donor continues, then they see the total the server worked out, before they go to PayPal. The browser never sends a price or total.
    - Given a payment is captured, then the page says so, even if recording or the receipt is still to come, and only then clears the basket. It says a receipt will be sent, never that it was.
    - Given the donor cancels, or PayPal declines, then the page says nothing was charged and keeps the basket. After cancelling, the same order can still be paid; after a decline the details are typed again, because they are never kept in the browser (T-134).
    - Given the outcome isn't clear, then the page says "We're checking your payment. Please don't pay again", and never that it failed. After a refresh or in a second tab it finds the outcome from an opaque reference alone.
    - A double press, a refresh, the back button or a second tab never leads to a second order or charge for the same donation. Before payment, the page goes on with the order already made.
  - **Security.** The site loads no PayPal script (T-134). Only `/donate/basket/` has a security policy that would allow one (`09` §7).
  - **Delivery and recovery (owner, 2026-12-06 and 2026-12-22, #121; built in stages, `docs/DONATION-WORKFLOW.md`).**
    - Payment, recording and receipt are three separate outcomes. Given a payment is captured, when recording or the receipt fails, then the donation stays successful, the failure is visible, and only the failed step is retried.
    - Failed steps are retried after 1 minute, 5 minutes, 15 minutes and 1 hour, then every 6 hours, until they succeed or the owner resolves them by hand with a recorded reason. Nothing is discarded automatically.
    - Given an outcome is unknown, then the system looks it up before trying again. An unknown capture waits 5 minutes, then PayPal is asked; it is never charged twice. An email whose result is unknown is never resent automatically.
    - Given PayPal confirms nothing was captured, then the payment is marked failed and a failed or abandoned record is written before the temporary details are removed. A checkout with no outcome is closed after 24 hours in the same way, marked cancelled (T-099, #191). While PayPal can't confirm it, nothing is closed. A donor who comes back to a closed checkout is never charged and can start again.
    - The first alert goes out after 3 failed attempts at a step, then at most one a day while it stays unresolved. Donation and Gift Aid problems go to the accounts and Gift Aid mailboxes, and integration failures to the info@ mailbox. Addresses are settings, never in the repository. Alerts hold no donor details.
    - The owner resolves failures from a menu in the restricted ledger Sheet, which only the owner and the Treasurer may open. The Treasurer can look; only the owner's account can retry or settle a step (T-101, #193; built, not in use until the trial).
    - Given a donor or the charity needs to trace a donation, then the same donation reference is on the paid page, the checking page, the receipt, the donor's and the charity's PayPal records, and the donations Sheet, where a menu finds a donation by it (T-125; `docs/DONATION-WORKFLOW.md` "Tracing a donation").
    - The Treasurer's minimum record: donation reference, PayPal transaction ID, donor details, fund and amount, the donor's fee contribution, the net amount received, payment status and date, and Gift Aid status. PayPal's actual charge is recorded separately from the donor's contribution.
- **Built (T-051):** the basket (`components/donation/AddToBasket.tsx`, `components/donation/useBasket.ts`, `lib/donation/basket.ts`) and the checkout form at `/donate/basket/` (`components/donation/Checkout.tsx`), which checks the details and, while `onlinePayment` is off, explains how to give by bank transfer; nothing is sent or charged. The Treasurer's settings live in `content/checkout.json`; the suggested amounts are `null` because they are not supplied yet. The page is `noindex` and not in the sitemap; the old shop addresses `/basket` and `/checkout` still redirect to `/donate/` (`08` §2). Kaffarah takes a number of days at £7 per day, as Fidyah does (owner, 2026-12-29, #130; T-080). Its box starts empty; Fidyah starts at 30 days (`suggestedDays` in `content/funds.json`). Housing Project and Ramadan 2027 take a typed amount for now (amount rules `[TBD – Treasurer]`).
- **Basket feedback (T-092; #184; accepted owner, 2026-12-22; T-093 to T-095 built):** changes what the donor sees, and which amount is read when the browser refuses to save; no change to payment, fund codes, amount rules or donor data.
  - **Confirmation (T-093, #185).**
    - Given a fund that isn't in the basket, when the donor adds an amount, then a confirmation naming the fund and amount appears next to the button and is announced to screen readers.
    - Given the fund is in the basket at a different amount, when they press "Update basket", then the confirmation gives both amounts (e.g. "General Donation updated from £20.00 to £30.00").
    - Given it is in the basket at the same amount, when they press "Update basket", then the confirmation says nothing changed (e.g. "No change: General Donation is already £20.00 in your basket"), and every repeated press is announced even when the wording is the same.
    - Given any supported screen size, when they press the button, then the confirmation is visible without scrolling and focus is not lost. It keeps the "View basket and check out" link.
  - **The amount shown is the amount in the basket (T-093, #185).**
    - Given the browser holds a saved basket but refuses to save a change, when the donor updates an amount, then the fund page and the basket page both use the new amount until the page is closed or reloaded, and the message warns that the change is not saved.
    - Given the fund is changed or removed in another tab, then the fund page shows the basket's current state and never an amount that is no longer there. This includes a tab holding a change the browser refused to save: the basket another tab then saves replaces it, and its confirmation goes.
  - **Errors (T-093, #185).** Given an invalid amount or number of days, when the donor presses the button, then nothing is added, the error is announced, focus moves to the field, and no confirmation from an earlier press remains on screen.
  - **A new amount replaces the old one (T-094, #186).** Given the fund is already in the basket (typed amount or days calculator), when the donor views its page, then before they press anything it shows the current amount and says a new amount will replace it ("You have £20.00 for General Donation in your basket. A new amount will replace it."), and the amount or days field carries the same note for screen readers. The note is not shown when the fund isn't in the basket, and never repeats or contradicts the confirmation after a press. Amounts are never added together (owner, 2026-12-22).
  - **Basket link in the header (T-095, #187).**
    - Given the basket has one or more lines, when the donor is on any page, then the header shows a "Basket (N)" link to `/donate/basket/`, where N is the number of funds. It is visible with the menu closed where the navigation is collapsed (below 960px), and still shown while the donor follows links within the site if the browser refuses storage.
    - Given the basket is empty, then the link is not shown (owner, 2026-12-22).
    - Given a line is added, updated or removed, then the count updates immediately, including in another tab when the basket is saved.
    - The accessible name includes the count and focus is visible. The link appearing or disappearing doesn't move the rest of the header, there is no sideways scrolling at 320px, and the Lighthouse budgets still pass (constitution §4).
- **Open:** refunds and disputes (how a PayPal refund updates the Donations tab and any Gift Aid claim) `[TBD – Treasurer]`.
