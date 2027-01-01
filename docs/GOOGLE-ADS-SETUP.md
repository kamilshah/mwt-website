# Google Ads campaigns: check and create, setup and use (T-117, T-119)

**Status:** the check is built, and it passed on a Google Ads **test** account and then on the **live** account on 31 December 2026 (results on #254). **Creating** a campaign (§8) worked on the test account the same day: the campaign was created, paused. The step that reads it back then failed on one query. With that query corrected, a check found that the campaign matches its file, and a second create run was refused because the campaign was there. The first live create run, the same evening, created a campaign that was read back as paused and matching its file (#260).

## 1. What it does
- **Campaign files** live in `integrations/google-ads/campaigns/`, one for each campaign. `npm run ads:check` checks them without any network, and `npm test` does the same for the files in the repository.
- **Workflow:** `.github/workflows/google-ads-check.yml` (*Google Ads Check*), **manual only** and only from `main`. It compares one file with the Google Ads account, lists what would be created or changed, and asks Google whether it would accept those changes.
- **A check changes nothing.** `scripts/lib/ads-client.mjs` is the only code that talks to Google Ads. For a check it refuses to send anything except a search or a request marked "validate only".
- **Creating is a separate choice** (`action: create`, §8). It can only make one new campaign, paused. It can't change, switch on or remove anything that exists.
- **Approval:** the run's page first shows the whole campaign file: budget, keywords, every ad's text and links, and which account it will be compared with. Read it there, under *preview summary*, before you press **Review deployments**. A file with a mistake stops the run before you are asked. Then each run waits for the owner. Before it signs in to Google, `scripts/check-deploy-gates.mjs` proves that the gate is real (§4). A re-run is refused: start a new run instead.

**How a file is compared (`scripts/ads-check.mjs`):**
- **New campaigns are always paused.** A file can't set a status. The owner switches a campaign on in Google Ads.
- **Status is never compared,** so a campaign that has been switched on is never reported as needing to be paused.
- **Matching is by exact campaign name.** Two campaigns with the name is an error. Ad groups are matched by name in the same way.
- **Nothing is removed.** Campaigns that are only in the account are ignored. Keywords, ads and other items that are only in the account are mentioned, without detail, and left alone. A changed ad counts as a new ad.
- **Shared budgets and bidding:** if the campaign in the account shares its budget, has no daily budget, or uses a shared bidding strategy, that part is not compared and is left alone. The run says so.
- **A target cost per conversion** in the account counts as a bidding difference, because a file can't set one.
- **Not compared:** anything a file has no field for, such as schedules, devices and pinned headlines.

**The log is public.** It shows only what is in the campaign file, fixed messages and Google's error codes. For a value in the account it says only that it is different. Look in Google Ads for the value itself.

**What a pass does not mean:**
- Google may still refuse or limit the ads when it reviews them.
- The linked pages are not opened. Check that each one works and suits the ad (`specs/01-site-architecture.md` §4).
- Google Ad Grants rules, such as the number of ad groups and sitelinks, are not checked. Before a campaign is switched on, check them by hand and record that on #252 (Owner, 31 December 2026). An automatic check is a later story of #252.

## 2. The campaign file
Name the file in small letters, numbers and dashes, such as `example.json`. Every field below is needed unless marked optional. This is an example of the format, not approved ad copy.

```json
{
  "name": "Example campaign",
  "budget": { "dailyAmount": 10, "currency": "USD" },
  "bidding": { "strategy": "maximize-clicks", "maxCpc": 2 },
  "searchPartners": false,
  "languages": ["English"],
  "locations": ["United Kingdom"],
  "euPoliticalAds": false,
  "negativeKeywords": [{ "text": "jobs", "match": "phrase" }],
  "sitelinks": [
    { "text": "Donate", "description1": "First line", "description2": "Second line", "url": "https://mercywelfaretrust.com/donate" }
  ],
  "callouts": ["UK Registered Charity"],
  "adGroups": [
    {
      "name": "Example group",
      "keywords": [{ "text": "example keyword", "match": "phrase" }],
      "ads": [
        {
          "headlines": ["Headline one", "Headline two", "Headline three"],
          "descriptions": ["Description one.", "Description two."],
          "path1": "donate",
          "url": "https://mercywelfaretrust.com/donate"
        }
      ]
    }
  ]
}
```

| Field | Rule |
|---|---|
| `budget` | A daily amount with at most two decimal places, and the account's currency. The run stops if the account uses another currency |
| `bidding` | `maximize-clicks`, with an optional `maxCpc` (the most to pay for a click), or `maximize-conversions` |
| `searchPartners` | `true` also shows ads on Google's search partners. Google Search is always used, and the Display Network never |
| `languages`, `locations` | At least one each. Only English and the United Kingdom are known so far. Others are added in `scripts/lib/ads-campaign.mjs` with Google's number for them |
| `euPoliticalAds` | Google's declaration on EU political advertising: does this campaign contain any? |
| `negativeKeywords`, `keywords` | `match` is `broad`, `phrase` or `exact`. At most 80 characters and 10 words |
| `sitelinks` | Text of up to 25 characters. Two descriptions of up to 35 each, or none. The list may be empty |
| `callouts` | Up to 25 characters each. The list may be empty |
| `ads` | 1 to 3 in each ad group. 3 to 15 headlines of up to 30 characters, and 2 to 4 descriptions of up to 90. `path1` and `path2` are optional, up to 15 characters |
| Every `url` | A page on exactly `https://mercywelfaretrust.com` |

## 3. Google Cloud (owner)
Do these in order. Use a Google account that the charity controls. **Never paste a key, token or password into chat, an issue or a pull request.** This setup creates no key at all.

1. **Create a project** at <https://console.cloud.google.com/projectcreate>, owned by the charity, for this tool only. Note its **project ID** and **project number** (on the project's dashboard).
2. **Open Cloud Shell** (the `>_` button at the top right of the console) and paste this, with your project ID on the first line. It switches on the five services needed, creates two service accounts (robot users) with no permissions in the project, and tells Google which GitHub job to trust.

   ```bash
   PROJECT_ID="your-project-id"
   gcloud config set project "$PROJECT_ID"
   NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
   POOL="projects/$NUMBER/locations/global/workloadIdentityPools/github"

   gcloud services enable googleads.googleapis.com iam.googleapis.com cloudresourcemanager.googleapis.com \
     iamcredentials.googleapis.com sts.googleapis.com
   gcloud iam service-accounts create ads-check-test --display-name="Google Ads check (test account)"
   gcloud iam service-accounts create ads-check-live --display-name="Google Ads check (live account)"

   gcloud iam workload-identity-pools create github --location=global --display-name="GitHub"
   gcloud iam workload-identity-pools providers create-oidc website --location=global \
     --workload-identity-pool=github --issuer-uri="https://token.actions.githubusercontent.com" \
     --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
     --attribute-condition="assertion.repository_id == '1476366514' && assertion.workflow_ref == 'kamilshah/mwt-website/.github/workflows/google-ads-check.yml@refs/heads/main' && assertion.event_name == 'workflow_dispatch' && assertion.environment == 'google-ads' && assertion.ref == 'refs/heads/main'"

   for NAME in ads-check-test ads-check-live; do
     gcloud iam service-accounts add-iam-policy-binding "$NAME@$PROJECT_ID.iam.gserviceaccount.com" \
       --role=roles/iam.workloadIdentityUser \
       --member="principalSet://iam.googleapis.com/$POOL/attribute.repository_id/1476366514"
   done

   echo "GOOGLE_ADS_WIF_PROVIDER: $POOL/providers/website"
   echo "GOOGLE_ADS_TEST_SERVICE_ACCOUNT: ads-check-test@$PROJECT_ID.iam.gserviceaccount.com"
   echo "GOOGLE_ADS_LIVE_SERVICE_ACCOUNT: ads-check-live@$PROJECT_ID.iam.gserviceaccount.com"
   ```

   Keep the last three lines for §4.

**The trust condition is the lock.** Google gives access only when all five of these match, so it refuses every other workflow before any access is granted:

| Claim in GitHub's signed statement | Must be |
|---|---|
| `repository_id` | `1476366514`, this repository's permanent number, so a copied repository doesn't match |
| `workflow_ref` | *Google Ads Check* itself (`google-ads-check.yml`), as it is on `main` |
| `event_name` | `workflow_dispatch`: a person pressed **Run workflow** |
| `environment` | `google-ads` |
| `ref` | `refs/heads/main` |

Never loosen it. `workflow_ref` includes the repository's name and the file's name, so if either is renamed, sign-in stops until the condition is updated. What remains is a change to `google-ads-check.yml`, or to the scripts it runs, that is **merged to `main`**: review those with care. The only role given here is **Workload Identity User**, on these two service accounts alone.

**API access level.** It belongs to one project, so first check whether another project of the charity's already has Explorer access, and use that one. If you move to another project later, change `GOOGLE_ADS_WIF_PROVIDER` and both service account secrets together. Switching the API on gives the project **Test** access, which is enough for §6 step 1. Before the live account can be read, apply for **Explorer** access: <https://console.cloud.google.com/google/ads-apis/overview> → **Upgrade access level** → **Apply for access**. Google says it approves most of these automatically ([access levels](https://developers.google.com/google-ads/api/docs/access-levels)).

## 4. GitHub (owner)
1. **Create the environment before the first run:** Settings → Environments → **New environment** → `google-ads`.
   - **Required reviewers:** only you (the repository owner). Leave **Prevent self-review** off, because you may start the run and then approve it.
   - Untick **Allow administrators to bypass configured protection rules**.
   - **Deployment branches:** *Selected branches*, with `main` only.

   If any of these is different, the run stops before it signs in to Google.
2. **Add these environment secrets** to `google-ads`, never at repository level. They are identifiers rather than passwords, but GitHub prints ordinary variables in the public log.

   Paste each value as **one line**. Text copied from Cloud Shell can pick up a line break where it wrapped, which would break the sign-in.

   | Secret | Value |
   |---|---|
   | `GOOGLE_ADS_WIF_PROVIDER` | from §3 |
   | `GOOGLE_ADS_TEST_SERVICE_ACCOUNT` | from §3 |
   | `GOOGLE_ADS_TEST_MANAGER_ID` | the test manager account's number (§5), 10 digits, no dashes |
   | `GOOGLE_ADS_TEST_CUSTOMER_ID` | the test advertising account's number (§5), 10 digits, no dashes |
   | `GOOGLE_ADS_LIVE_SERVICE_ACCOUNT` | from §3. Add it only at §6 step 2 |
   | `GOOGLE_ADS_LIVE_CUSTOMER_ID` | the live account's number, 10 digits, no dashes. Add it only at §6 step 2 |

## 5. Google Ads test account (owner)
A test account is free and never shows ads.
1. Sign in with a Google account that is **not** linked to a live manager account. Follow **Create a test manager account** in [Google's guide](https://developers.google.com/google-ads/api/docs/best-practices/test-accounts), and check for the red **Test account** label.
2. In it, choose **Accounts → Create new account**. Set its currency to the one in the campaign file (the currency can't be changed later).
3. In the test manager account, open **Admin → Access and security → +** and add the **test** service account's address with **Standard** access.

**Which access level.** Use **Standard** for a check, even though nothing is changed. With **Read only** the tool can sign in and read, but Google refuses the validation step with `ACTION_NOT_PERMITTED` (31 December 2026, on both accounts). Two live checks at about the time of the change to Standard were refused in the same way, and one about six hours later passed (#254). An earlier run seemed to show that Read only was enough, but it started about a minute after the change, when Google was probably still using the old level.
- **Test service account:** Standard. It must never be added to the live account.
- **Live service account:** Read only. Raise it to Standard for a run, then set it back (Owner, 31 December 2026).
- **A change of level is not immediate.** Wait before you approve a run. If a run says `ACTION_NOT_PERMITTED` soon after a change, wait longer and start a new one. If it keeps saying so, the access level may not be the cause: stop, and record it on #254.

**What the service accounts could do.** The code can only read, validate and create one new, paused campaign, but Standard access itself allows any change. If someone could misuse a service account with Standard access, they could change campaigns and budgets in the account it was added to. Never give either one **Admin** access.

## 6. First runs
1. **Test account:** Actions → *Google Ads Check* → **Run workflow**, `action: check`, `account: test`, and a file name such as `zakat-sadaqah.json`. Read the campaign on the run's page, then approve it. **Passed on 31 December 2026,** on the earlier Google Cloud project and again on the current one. Repeat this step after a change to the sign-in, the Google Cloud project or the API version.
2. **Live account, only after step 1 passes:** apply for Explorer access (§3), add the **live** service account to the live Google Ads account (**Admin → Access and security**), and add the two live secrets (§4). Raise it to **Standard**, run with `action: check` and `account: live`, then set it back to **Read only** (§5). **Passed on 31 December 2026.**

The run refuses to use a live account as the test one, or the other way round.

| Message | What to do |
|---|---|
| `google-ads: …` | The environment is not set up as in §4 |
| `Google sign-in: refused` | The trust condition or `GOOGLE_ADS_WIF_PROVIDER` is wrong (§3) |
| `Google service account: refused` | The service account's name is wrong, it lacks the binding in §3, or `GOOGLE_ADS_WIF_PROVIDER` and the service accounts come from different Google Cloud projects |
| `authorizationError.CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION` | The project still has Test access (§3) |
| `authorizationError.ACTION_NOT_PERMITTED` | The service account has Read only access, or its change to Standard has not taken effect yet (§5) |
| `authorizationError.USER_PERMISSION_DENIED` | The service account was not added to this Google Ads account, or the account number is wrong |

If keyless sign-in turns out not to work with Google Ads, stop and record it on #254. The agreed fallback, a key held only in the `google-ads` environment, needs a change to the code and its own review.

## 7. Stopping, failures and recovery
- **Stop all access at once:** remove the service account in Google Ads (**Admin → Access and security**), or run `gcloud iam service-accounts disable <address>` in Cloud Shell. Either works on its own.
- **A failed or unclear check changes nothing,** so it is always safe to start a new one.
- **A create run** is different: read its result first.

| The run says | What it means | What to do |
|---|---|---|
| `Nothing was changed`, `Nothing was created` or `Google refused to create` | Nothing was made | Fix the cause, then start a new run |
| `Created in …`, then `reading it back found a problem` | The campaign is in the account | Look at it in Google Ads. If the run says that it may not be paused, pause it first |
| `Google gave no clear answer` | It may have been created, even if the run didn't find it | Look for it in Google Ads now, and again later the same day, before you start another run |
| Nothing, because the job was cancelled or ran out of time during the last step | The same: it may have been created | The same |

- **An unwanted campaign:** remove it in Google Ads (select it, then **Edit → Remove**). The tool never removes anything, and creates nothing while a campaign with that name is there.
- **If something looks wrong in the account,** check Google Ads → **Change history**. This tool should appear there only for a campaign that a create run made.
- **Moving to a newer API version:** Google retires each version after a while ([sunset dates](https://developers.google.com/google-ads/api/docs/sunset-dates)). The version is set once, as `API_VERSION` in `scripts/lib/ads-client.mjs`. Change it in its own pull request and repeat §6 step 1.

## 8. Creating a campaign (owner)
1. **Before the live account:** the Owner's approval of the exact file for the live account is recorded on #260. Approval for a test run doesn't cover it. The test account doesn't need it. A separate check run is not needed, because every create run checks first (Owner, 1 January 2027). Run one when you want to see what Google says before you decide, or to compare a campaign that exists.
2. **Access:** raise the live service account to **Standard** and wait (§5).
3. Actions → *Google Ads Check* → **Run workflow**, `action: create`, the account and the file name.
4. Read *preview summary* on the run's page. It must say **CREATE**, with the account, the budget and the whole campaign you expect. Then approve it.
5. Read the result (§7). Set the live service account back to **Read only**.
6. The run's link, file, commit, account (test or live), result and approver are recorded on #260, without account details, because GitHub deletes run logs after a time.

**What a create run does.** It stops if the account already has a campaign with that name. Otherwise one approval covers both steps: it has Google validate the whole campaign and, only if Google accepts it, sends the same request once to create it. Then it reads the campaign back. Google creates all of it or none of it.

**What is paused.** The campaign. Its ad groups, keywords and ads are switched on inside it, so nothing runs until the owner switches on the campaign, and then all of it can run.

**Before switching it on:** check the Google Ad Grants rules by hand and record it on #252 (§1), and check that every linked page works.
