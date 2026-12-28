# Apps Script deployment from CI (T-039)

**Status:** the workflow and script are built (2026-12-05). They **can't run** until the owner completes §2. Until then, the scripts are updated by hand as described in `docs/QUERIES-SHEET-SETUP.md` and `docs/GIFT-AID-SETUP.md`, and those existing web-app deployments keep working untouched.

## 1. How it works
- **Workflow:** `.github/workflows/deploy-apps-script.yml` (*Deploy Apps Script*), **manual only**. It never runs on push, schedule or pull request.
- **Approval (#135):** each script has its own gates, set up as GitHub environments with required reviewers. Runs start from `main` only.
  - **Queries script:** one approval, in the `apps-script` environment. It never waits for the Treasurer.
  - **Gift Aid script:** the Treasurer approves first (`gift-aid-treasurer`), then the owner, separately, whose approval is final (`gift-aid-deploy`). They must be **two different people**; one person never gives both. Both apply to every mode, including `check`, because the credential that can compare the script can also change it.
- **Gate check:** GitHub creates a missing environment by itself, with no reviewers. So before the Gift Aid credential is used, `scripts/check-deploy-gates.mjs` stops the run unless each environment has exactly the right person as its only required reviewer, is limited to `main` and can't be bypassed by administrators, and that person alone approved it, once, in that run. It also stops if the owner's gate opened before the Treasurer's had passed, if the run is a re-run, or if GitHub's answer is missing anything it needs. It compares numeric GitHub account IDs: the owner's comes from GitHub itself, and the Treasurer's from the variable in §2.5.
- **Inputs:** `script` (`queries` or `gift-aid`), `mode`, and `version` (rollback only).

| Mode | What it does |
|---|---|
| `check` | Pulls the live project and reports whether its code matches the repository. **Changes nothing.** Run this first, every time |
| `deploy` | Pulls the live project and replaces its one code file with the repository's (`integrations/google-sheet/Code.gs` or `GiftAid.gs`). **Keeps the live `appsscript.json` manifest**, which holds the web-app access settings. Then it pushes, creates a version and points the **existing** web-app deployment at it, so the web-app URL, and therefore the Cloudflare settings, don't change |
| `rollback` | Points the existing web-app deployment back at an earlier version number. Changes no code |

**Safety rules in `scripts/apps-script-deploy.mjs`:**
- **Refuses** if the live project has more than one code file. Someone edited it in the browser, so check first.
- **Refuses** if a script or deployment ID is missing or malformed.
- **Never prints** file contents or credentials, because Actions logs are public for this repository. clasp's own error output is withheld for the same reason.
- **Credentials:** written to a private temporary file (`umask 077`) and removed at the end, even after a failure.
- **Tests:** `tests/scripts/apps-script-deploy.test.mjs` and `tests/scripts/check-deploy-gates.test.mjs`.

**One behaviour to know:**
- **Timed schedules switch at once:** pushing changes the code that the script's **timed schedules** run (the weekly report, nightly clean-up, alerts and Gift Aid matching).
- **The web app switches on redeploy:** it switches when the deployment is updated, in the same run.
- **New schedules:** if a change adds or changes schedules, for example the hourly `checkOpsAlerts` (T-035), open the Apps Script editor and run `setup` once after deploying.

## 2. One-time setup (owner actions; needs Google and GitHub admin access)
1. **Choose the accounts.** For each script, use a Workspace account that owns it or is an editor of it, ideally the one that deployed it, so its web app keeps running as that account. The account for the queries script must not be able to open the Gift Aid script or Sheet (§4). Turn on the **Apps Script API** for each account at <https://script.google.com/home/usersettings>.
2. **Sign clasp in, on a trusted computer:** run `npx @google/clasp@3.4.1 login` and approve. This creates `~/.clasprc.json`. If the Workspace admin restricts third-party apps, they may need to allow clasp first `[verify in the Google Admin console]`.
3. **Create three GitHub environments:** Settings → Environments → **New environment**. For each: add the required reviewers, untick **Allow administrators to bypass configured protection rules**, and under deployment branches choose **Selected branches: `main`** only.

   | Environment | Required reviewer | Holds |
   |---|---|---|
   | `apps-script` | IT Director | the queries script's credential and IDs |
   | `gift-aid-treasurer` | **Treasurer** only | nothing |
   | `gift-aid-deploy` | **Owner** only | the Gift Aid script's credential and IDs |

   The Treasurer needs their own GitHub account with read access to this repository. If one account is set for both roles, or either gate lists anyone else or a team, the run stops. GitHub can only compare accounts, so the owner must make sure the two accounts belong to two different people.

   The owner may start the run and then approve it, so leave **Prevent self-review** off for `gift-aid-deploy`. Turn it on for `gift-aid-treasurer` only if the Treasurer never starts runs.

   **If a Gift Aid run fails, start a new one.** A re-run is refused, because it would carry over the first try's approvals.
4. **Add the environment secret** `CLASP_CREDENTIALS` to `apps-script` and to `gift-aid-deploy`. It holds the whole contents of `~/.clasprc.json`. Never add it at repository level, where any workflow could use it. **Use a different Google account for each** (§4). Then **delete the local file**, or keep it only on that trusted computer. Never paste it anywhere else.
5. **Add the environment variables**, which are identifiers, not secrets:
   - `apps-script`: `QUERIES_SCRIPT_ID` and `QUERIES_DEPLOYMENT_ID`.
   - `gift-aid-deploy`: `GIFTAID_SCRIPT_ID`, `GIFTAID_DEPLOYMENT_ID` and `GIFTAID_TREASURER_GITHUB_ID`.
   - Treasurer's ID: the number after `"id":` at `https://api.github.com/users/<their GitHub username>`. Confirm the username with the Treasurer in person or by phone. If the Treasurer changes, update this variable and the `gift-aid-treasurer` reviewer together; until both match, Gift Aid runs stop.
   - Script ID: Apps Script editor → **Project Settings**. Deployment ID: **Deploy → Manage deployments** → the web app.
6. **First run:** Actions → *Deploy Apps Script* → `script: queries`, `mode: check`. It should say the live code matches the repository, or by how much it differs. Do the same for `gift-aid`. **Only deploy once the check looks right.**

## 3. Deploy and roll back
- **Deploy:** run with `mode: deploy`. The job summary shows the new version number. Keep it in the PR or release notes. Then test as in §7 of the script's setup guide. Never point the trial site or a preview at the real Sheet to do so (`docs/CLOUDFLARE-CREDENTIALS.md` §4).
- **Roll back the web app:** run with `mode: rollback` and `version` set to the previous number (from the earlier job summary, or the editor's **Deploy → Manage deployments**). To roll back the code that timed schedules run, deploy the matching earlier commit (§6.2 of `specs/09`).
- **Without CI:** the editor still works: **Deploy → Manage deployments → Edit → Version**.

## 4. Credentials
`CLASP_CREDENTIALS` is a long-lived Google sign-in for an account that can edit the scripts.
- **What it can reach:** every Apps Script project that account can edit, not only the one being deployed. Code deployed with it runs with the script's own access to its Sheet, so the Gift Aid credential can indirectly reach donor records. Whether clasp's sign-in also gives direct access to the account's Drive files, and whether the Workspace restricts it: `[verify in the Google Admin console]` (owner).
- **Keep the two apart:** if one Google account can edit both scripts, the `apps-script` credential could change the Gift Aid script without the Treasurer. So the account used for `apps-script` must have no access to the Gift Aid script or Sheet.
- **Which account each belongs to:** recorded in the charity's internal register, never here.
- **When to rotate:** when that person leaves, when the account's access changes, or at once if exposed.
- **Revoke:** the account → <https://myaccount.google.com/permissions> → remove clasp.
- **Replace:** sign in again (§2.2) and update the secret.

It's listed in the secrets register (`specs/09` §7).
