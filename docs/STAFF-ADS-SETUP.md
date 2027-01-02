# Staff ads page: how it works and how to switch it on (T-129)

The code is built and **switched off**. It needs the page maker's sign-in and database first (`docs/PAGE-MAKER-SETUP.md` §2, steps 1, 3 and 4; the photo storage isn't needed for ads). Until the Google settings in §3 are also set, staff can write ads but nobody can upload them. Nothing here approves a Cloudflare resource, a key or any spending: each step needs the Owner's approval (`specs/constitution.md` §5).

## 1. What it does

1. At `/staff/ads/`, a staff member picks one of the charity's donation pages, writes rough notes and a daily budget, and has Claude draft the ads, or writes them by hand.
2. They check every line, tick each figure, date, quote and name, confirm that the ads say nothing the page doesn't and hold no religious guidance or no-fees claim, and send the ads for approval.
3. An approver reads exactly what will be uploaded. They send it back with a note, or press *Approve and upload to Google Ads*.
4. Google asks the approver to sign in. The website then has Google check the whole campaign, creates it **paused**, reads it back, and gives the access back to Google.
5. The Owner switches the campaign on in Google Ads. The website can't.

**Who can approve.** The Owner (`ADS_OWNER`) can approve any ads, including their own. Other named approvers (`ADS_APPROVERS`) can't approve ads that they wrote or changed. Everyone must also be in `STAFF_EDITORS`. If neither setting holds anyone, nobody can approve.

**What it refuses.** Text over Google's limits; a budget over USD 329 a day; fewer than two ad groups; one-word search phrases; wording that says or suggests all of a donation is passed on; personal details; scripture, rulings and words of obligation; unticked facts; and pages not on the list in `lib/staff/ads/standard.ts`. Fidyah, Kaffarah, Interest Money and the Madinah Project are not on it.

**The word checks can miss some wording.** They know common ways of claiming that there are no fees, or of stating a ruling, but not all of them. The same is true of the check on notes before AI sees them. So the page asks for notes without guidance, the writer confirms both points about the finished ads by hand, and the approver must read every line for them.

**What every campaign shares** (also in `standard.ts`): the United Kingdom, English, Google Search only, the most clicks for the budget, and the links, short lines and blocked words that the Owner approved for earlier campaigns or approves with this page.

## 2. How Google Ads is protected

- The website stores no Google Ads key or password. Its OAuth client can't reach the account by itself: an approver signs in for each upload.
- The sign-in works once, for the person who started it, for that version of the ads, within 10 minutes. The access Google gives is used in memory for that upload, then given back. If an upload is cut off, for example because the page was closed, that access ends by itself within the hour and the ads show as needing a check. It is never stored, logged or sent to the browser.
- `scripts/lib/ads-client.mjs` decides what may be sent, as for the GitHub tool: searches, a check that changes nothing, or one new paused campaign. It can't edit, switch on or remove anything.
- The request to create is sent once. If Google's answer isn't clear, the page says so and waits for an approver to look in Google Ads and say whether it is there and paused.
- The upload stops if the account isn't of the kind named in `ADS_ACCOUNT`, or a campaign with the same name exists.

## 3. Switching it on

Do the test copy first, with Google's test account, then the live one.

1. **Database:** run `lib/staff/schema.sql` on the staff database again. It adds the three ads tables and leaves the rest alone.
2. **Google Cloud**, in the charity's project that already has Google Ads API access (`docs/GOOGLE-ADS-SETUP.md`):
   - Set up the OAuth consent screen with the audience **Internal**, if every approver's Google account belongs to the charity's Google Workspace. Google then needs no review of the app. If an approver's account is outside it, stop and decide first: an *External* app needs either a list of test users or Google's review.
   - Create an OAuth client of the type *Web application*. Its only redirect address is `<the site's address>/staff/ads/`, with the slash at the end. Use a separate client for the test copy.
3. **Google Ads:** each approver's Google account needs **Standard** access to the account. Google also asks for a passkey or two-step sign-in, and a new passkey can take up to 7 days to count.
4. **Cloudflare Access:** the page maker's application already covers `staff` and `api/staff`. Leave its cookie's SameSite setting at *None* or *Lax*: with *Strict*, coming back from Google asks the approver to sign in to the website again.
5. **Settings in each Pages project:**

| Name | Kind | Value |
|---|---|---|
| `ADS_OWNER` | Secret | The Owner's sign-in email |
| `ADS_APPROVERS` | Secret, optional | Other approvers' sign-in emails, separated by commas |
| `ADS_GOOGLE_CLIENT_ID` | Variable | The OAuth client's ID |
| `ADS_GOOGLE_CLIENT_SECRET` | Secret | The OAuth client's secret |
| `ADS_ACCOUNT` | Variable | `test` or `live` |
| `ADS_CUSTOMER_ID` | Secret | The advertising account's number: 10 digits, no dashes |
| `ADS_LOGIN_CUSTOMER_ID` | Secret, optional | The manager account's number, if the account is reached through one |

AI uses the page maker's `PAGE_AI_KEY` and shares its limit of 200 requests a month.

**To stop uploads at once:** delete `ADS_GOOGLE_CLIENT_SECRET` in Cloudflare and redeploy, or delete the OAuth client in Google Cloud, which works immediately.

## 4. First run

On the test copy: write ads as one person, approve them as another, and sign in to Google. Check that the campaign is in the test account, paused, and matches. Then press *Approve* on a second set and cancel Google's screen: nothing should be uploaded. Record both on [#280](https://github.com/kamilshah/mwt-website/issues/280) before setting up the live copy.

## 5. Checked so far

Automated tests use made-up content and stand-ins for the database, Claude and Google (`lib/staff/ads/api.test.ts`, `components/staff/AdsMaker.test.tsx`). The screens were also used from start to finish in a browser, at computer and phone sizes, with the same stand-ins.

On the test site, 2 January 2027: signing in, a draft by Claude, the Owner's approval of their own ads, Google's sign-in and an upload to the test account all worked. The campaign arrived paused and matched. Still to do there: approval by a second person, and cancelling Google's screen. Nothing has run on the live site.
