# Apps Script deployment from CI (T-039)

**Status:** the workflow and script are built (2026-12-05). They **can't run** until the owner completes §2. Until then, the scripts are updated by hand as described in `docs/QUERIES-SHEET-SETUP.md` and `docs/GIFT-AID-SETUP.md`, and those existing web-app deployments keep working untouched.

## 1. How it works
- **Workflow:** `.github/workflows/deploy-apps-script.yml` (*Deploy Apps Script*), **manual only**. It never runs on push, schedule or pull request.
- **Approval:** it runs in the `apps-script` GitHub environment, which holds the Google credentials and the script IDs. **The owner adds required reviewers there, so every run waits for a person's approval.**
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
- **Tests:** `tests/scripts/apps-script-deploy.test.mjs`.

**One behaviour to know:**
- **Timed schedules switch at once:** pushing changes the code that the script's **timed schedules** run (the weekly report, nightly clean-up, alerts and Gift Aid matching).
- **The web app switches on redeploy:** it switches when the deployment is updated, in the same run.
- **New schedules:** if a change adds or changes schedules, for example the hourly `checkOpsAlerts` (T-035), open the Apps Script editor and run `setup` once after deploying.

## 2. One-time setup (owner actions; needs Google and GitHub admin access)
1. **Choose the account.** Use the Workspace account that owns, or is an editor of, both scripts: the account that deployed them, so the web apps keep running as it. Turn on the **Apps Script API** for that account at <https://script.google.com/home/usersettings>.
2. **Sign clasp in, on a trusted computer:** run `npx @google/clasp@3.4.1 login` and approve. This creates `~/.clasprc.json`. If the Workspace admin restricts third-party apps, they may need to allow clasp first `[verify in the Google Admin console]`.
3. **Create the GitHub environment:** Settings → Environments → **New environment** `apps-script`.
   - **Required reviewers:** the IT Director, and the Treasurer for the Gift Aid script `[owner decision]`.
   - **Deployment branches:** `main` only.
4. **Add the environment secret:** `CLASP_CREDENTIALS` holds the whole contents of `~/.clasprc.json`. Then **delete the local file**, or keep it only on that trusted computer. Never paste it anywhere else.
5. **Add the environment variables**, which are identifiers, not secrets:
   - `QUERIES_SCRIPT_ID` and `GIFTAID_SCRIPT_ID`: Apps Script editor → **Project Settings** → **Script ID**.
   - `QUERIES_DEPLOYMENT_ID` and `GIFTAID_DEPLOYMENT_ID`: **Deploy → Manage deployments** → the web app → **Deployment ID**.
6. **First run:** Actions → *Deploy Apps Script* → `script: queries`, `mode: check`. It should say the live code matches the repository, or by how much it differs. Do the same for `gift-aid`. **Only deploy once the check looks right.**

## 3. Deploy and roll back
- **Deploy:** run with `mode: deploy`. The job summary shows the new version number. Keep it in the PR or release notes. Then test as in §7 of the script's setup guide. Never point the trial site or a preview at the real Sheet to do so (`docs/CLOUDFLARE-CREDENTIALS.md` §4).
- **Roll back the web app:** run with `mode: rollback` and `version` set to the previous number (from the earlier job summary, or the editor's **Deploy → Manage deployments**). To roll back the code that timed schedules run, deploy the matching earlier commit (§6.2 of `specs/09`).
- **Without CI:** the editor still works: **Deploy → Manage deployments → Edit → Version**.

## 4. Credentials
`CLASP_CREDENTIALS` is a long-lived Google sign-in for an account that can edit the scripts and Sheets.
- **When to rotate:** when that person leaves, when the account's access changes, or at once if exposed.
- **Revoke:** the account → <https://myaccount.google.com/permissions> → remove clasp.
- **Replace:** sign in again (§2.2) and update the secret.

It's listed in the secrets register (`specs/09` §7).
