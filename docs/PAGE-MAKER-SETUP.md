# Page maker: how it works and how to switch it on (T-128)

The code is built and **switched off**. Until the steps in §2 are done, `/staff/pages/` says the page maker isn't set up, `/api/staff/*` answers 503 and `/pages/*` answers "not found". Nothing here approves a Cloudflare resource, a key or any spending: each step needs the Owner's approval (`specs/constitution.md` §5).

## 1. What it does

- A website editor signs in at `/staff/`, the staff home (T-136), and opens *Website pages*. That tool is listed as not set up until `STAFF_PHOTOS` is bound. There they paste notes or upload a Word document, add up to four photos, and either have Claude draft a page or write it by hand.
- The editor changes words where they appear, ticks each figure, date, quote and name, says whether each photo shows people and whether the page is about a real person, adds consent references, and publishes. No pull request, build or release is needed.
- Published pages are at `/pages/<address>/`, so they can never replace an existing page. They are **not** added to the menu or `sitemap.xml`.
- Search engines may list them on the live address only: every other address sends `noindex`.
- The server refuses to publish unticked facts, an unanswered question about people, people or a real person's story without a consent reference, personal details, religious guidance, fund names, bank details, Gift Aid, policy wording or a claim that all of a donation is passed on. The word checks are cautious, so a passing mention is refused too.
- **Word checks can miss some wording.** They stop the religious guidance and protected content they recognise, before anything is sent to AI and again before publishing. They can't recognise every phrase, so the editor must keep guidance out of their notes, and confirms before publishing that the page has none.
- "Take off the website" removes a page and its photos from public view. Drafts, old versions and photos stay in storage; there is no delete screen yet.

Code: `lib/staff/` (rules, sign-in, storage, AI), `functions/api/staff/`, `functions/pages/`, `components/staff/`, `app/staff/`, `app/page-shell/`.

## 2. Switching it on

Use separate test and live copies, as in `docs/CMS-SETUP.md` §2.

1. **D1:** create a database for each environment and run `lib/staff/schema.sql` on it. Bind it as `STAFF_DB`.
2. **R2:** create a bucket for each environment. Bind it as `STAFF_PHOTOS`.
3. **Cloudflare Access:** create a self-hosted application covering the paths `staff` and `api/staff` on the site's address, and allow only the editors. The server also checks the token and its own list, so a missed path stays closed. *Sign out* on every staff page opens Access's own sign-out address, which needs no setting.
4. **Settings in each Pages project:**

| Name | Kind | Value |
|---|---|---|
| `ACCESS_TEAM_DOMAIN` | Variable | The team address, ending `.cloudflareaccess.com` |
| `ACCESS_AUD` | Variable | The Access application's audience tag |
| `STAFF_EDITORS` | Secret | Editors' sign-in emails, separated by commas |
| `PAGE_AI_KEY` | Secret | A Claude API key used only by the page maker and the staff ads page (T-129). Leave unset to keep AI off |
| `PAGE_AI_MODEL` | Variable, optional | Defaults to `claude-opus-5-6` |
| `PAGE_AI_MONTHLY_LIMIT` | Variable, optional | Lowers this environment’s share of the monthly AI requests |
| `PAGE_AI_PHOTOS` | Variable, optional | `on` lets AI see photos. Leave unset until §3 is done |

5. **The 200 a month limit** is shared with the staff ads page (T-129), and is fixed in the code as 180 for the live address and 20 for any other. This holds only if the preview and test projects share one database, so bind the same test database to both.
6. **In the Claude Console:** give the key a monthly spending limit and leave automatic top-up off.
7. **On the live site only:** *Staff sign in* in the footer shows on test addresses only (`components/layout/StaffSignIn.tsx`). Show it on the live address once its staff pages work.

## 3. Before real content

- The Owner checks Claude's commercial terms and data retention. Editors' notes are sent to Claude. Photos are not, unless `PAGE_AI_PHOTOS` is `on`: a picture can show names or other details that no check removes.
- The privacy policy and DPIA cover that, and the stored photos.
- The request names the server-side fallback option: if Claude's safety check declines a request, the API may retry it on another Claude model.

## 4. Checked so far

Automated tests use made-up content, a stand-in database and bucket, and a stand-in for Claude. Nothing has run against Cloudflare or the Claude API.
