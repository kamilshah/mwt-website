# Telemetry on the trial site

<!-- cspell:ignore unixepoch -->

Tasks T-120 and T-123. What the trial site records when something happens or goes wrong, how to switch it on, and how to read it.

**It works only on a test address** (`*.pages.dev`). On the live domain it is always off, whatever the settings: keeping events about real donors needs the owner's decision and a privacy check first.

## Why it exists
Cloudflare doesn't store the logs of Pages Functions. They can only be watched live (<https://developers.cloudflare.com/pages/functions/debugging-and-logging/>, read 2026-12-31). So when a trialist reports a fault an hour later, nothing is left to look at. A fault inside the visitor's browser never reached the server at all.

## What is recorded
| Source | Events |
|---|---|
| **Server** | The labels and status codes that the contact, Gift Aid and donation endpoints log, and any crash. The scheduled donation run is included while it is on |
| **Calls to PayPal that fail** | The step (`token`, `create order`, `get order`, `capture` or `verify webhook`), the status, PayPal's own error code (for example `INSTRUMENT_DECLINED`) and its **debug ID**, which PayPal support asks for |
| **PayPal in the browser** | The script didn't load (and why), a PayPal button was pressed, PayPal reported an error (its code and debug ID), the payment was approved or cancelled |
| **The page** | Script errors (the kind and the page), content blocked by the security policy, a payment that got no answer |
| **The kind of browser and device** | One label for each event that comes from a visitor, such as `Safari 19, iOS, phone`: the browser and its main version number, the system, and phone, tablet or computer (T-123) |

**A fault shown inside PayPal's own window can't always be seen.** That window belongs to PayPal, and the site hears only what PayPal passes on. If PayPal shows its own error page and the donor closes it, the record is `paypal-opened` then `paypal-cancelled`, with the donation's reference and times. Look the reference up in the ledger to find the PayPal order, and check that order in PayPal's own dashboard.

**Not recorded:** errors before the page has finished starting up, page views and visitor numbers. This isn't analytics (`specs/08` §6).

## Privacy
- **Never recorded:** names, emails, addresses, amounts, messages, IP addresses, the browser's full description of itself (its User-Agent), or the text of any error, because it could repeat something a visitor typed.
- **Browser reports use fixed lists.** Each event has its own list of codes and fields (`lib/telemetry/events.ts`), and an address that isn't one of the site's pages is kept as `/other`. The two exceptions are hexadecimal references, checked only for their form: PayPal's debug ID and the donation's reference. Someone set on it could hide digits in one of those.
- **PayPal's error codes come from a fixed list too** (`lib/donation/paypalScript.ts`), on the server as well as in the browser. Any other is kept as `paypal-other`: use the debug ID to ask PayPal what it was.
- **The kind of browser and device** is worked out on the server from the User-Agent header, which browsers send with every request (`lib/telemetry/device.ts`). Only fixed words and the main version number are kept; the header itself is dropped. No model, screen size, language or identifier is kept, and the page asks the device for nothing.
  - **Why it is needed:** some faults happen on only some browsers, above all in payment windows opened inside another app (`in-app browser`).
  - **It is kept beside the donation's reference,** so it can also be linked to a donor through the donations Sheet. It is never in an alert email.
  - **It is a guess.** An iPad usually says that it is a Mac, and any browser can claim to be another.
- **The donation's reference** (`DW-…`) is recorded, so these records are **pseudonymous, not anonymous**: someone who can also open the donations Sheet can link one to a donor.
  - **Why it is needed:** it joins one donation's steps in the browser, on the server and at PayPal, and finds the PayPal order. Times alone can't tell apart two donations made together.
  - **Who can see it:** people with access to the charity's Cloudflare account. It is never in an alert email.
  - **How long:** normally under 30 days, with the limits below.
  - **Decision:** the Owner approved keeping it, for the trial site only (`specs/constitution.md` §5; [31 December 2026](https://github.com/kamilshah/mwt-website/issues/150#issuecomment-8264966609)).
- **On the visitor's device:** nothing is stored, no cookie is set, and nobody but this site is contacted.
- **Its own database,** separate from the one holding encrypted donor details.
- **Normally removed before 30 days, but that isn't guaranteed.** While the clean-up keeps running, records are removed once they are 29 days old, by *Expire Trial Telemetry* in GitHub Actions, which runs twice a day whether or not anything happens on the site, and also whenever an event is saved.
  - **If a run fails,** it shows as failed in GitHub Actions. It fails when the site has no database connected or can't reach it, because records could then be left behind. So it also fails until the set-up below is finished. Fix the connection, then run it again by hand. Until a run succeeds, records can stay longer.
  - **GitHub turns scheduled workflows off** in a public repository after 60 days with no activity in it. If that happens while the database exists, turn it on again: until then, records can stay longer than 30 days. The Owner accepted this for the trial (`specs/constitution.md` §5).
  - **Cloudflare's own backup** of a D1 database (Time Travel) can restore deleted records for a further 7 days on the free plan and 30 on a paid one, which the Owner accepted (`specs/constitution.md` §5). Only people with access to the Cloudflare account can do that.
  - **When the trial ends, delete the database,** then turn *Expire Trial Telemetry* off in GitHub Actions, or it will keep failing.

## Limits
- At most 1,000 server events and 300 browser events an hour, counted separately. A page sends at most 20.
- One alert an hour for the same fault, and at most 10 a day each for the server and for browsers.
- Anyone can send a made-up browser report: the check that it comes from this site stops other websites, not a program. It can only hold listed words and the two references, and it can't use up the server's limits.

## Switching it on (owner, about 10 minutes)
In the Cloudflare dashboard, for the trial project `mwt-website-test` only:
1. **Create the database.** Storage & databases → D1 → Create. Name it `mwt-trial-telemetry`. Don't use the donor details database.
2. **Create the tables.** Open the database's Console and run everything in `integrations/cloudflare-d1/telemetry/0001_site_events.sql`, then every other file beside it, in order. With the token below, *Deploy Trial Site* does this step for you.
3. **Connect it.** Workers & Pages → `mwt-website-test` → Settings → Bindings → Add → D1 database. Variable name: `TELEMETRY_DB`.
4. **Choose who gets alerts.** In the same settings, add the variable `TELEMETRY_ALERT_TO` with one address, or up to five separated by commas. Emails are sent from the contact form's mailbox.
5. **Redeploy** so that the settings apply: run *Deploy Trial Site*.

**Check it:**
1. `https://mwt-website-test.pages.dev/api/health` shows `"telemetry":"ready"` and `"telemetryAlerts":"ready"`. This only shows that the settings are there.
2. On the trial site, start a sandbox donation, press the PayPal button and close PayPal's window. The first query below then shows `paypal-opened` and `paypal-cancelled`. If it shows nothing, check step 2 above.
3. In GitHub, Actions → *Expire Trial Telemetry* → Run workflow. It passes, and says that telemetry is `on`.

**Switching it off:** delete the database, remove the `TELEMETRY_DB` binding, redeploy, and turn *Expire Trial Telemetry* off in GitHub Actions. If you only remove the binding, the records stay and the clean-up fails until you reconnect it.

## Changing the database
A change is a new file in `integrations/cloudflare-d1/telemetry/`, numbered after the last one. *Deploy Trial Site* runs the files that the database hasn't had, before the new version goes live (`scripts/migrate-telemetry-db.mjs`, T-124). It notes each one in the table `d1_migrations`, so none runs twice. Files run by hand before this existed are recognised.
- **A file can only add** a table, an index or a column. The version already running keeps using the database until the new one is live, and going back to an older version still works.
- **If a file fails,** the deployment stops and the trial site stays as it was.
- **Don't run a new file by hand** once the token is set. The deployment would then try to add the same thing again, and stop.

**Switching it on (owner, once, about 5 minutes):**
1. In Cloudflare, My Profile → API Tokens → Create Token → Custom token. Permission: Account → D1 → Edit. Account: only the one that holds the trial site. Set an expiry date.
2. In GitHub, Settings → Environments → `trial` → Add environment secret. Name: `CLOUDFLARE_TRIAL_D1_TOKEN`. Never paste the token anywhere else.
3. Run *Deploy Trial Site*. Its step "Update the telemetry database" lists what it did.

Without the token, that step shows a warning and the deployment goes on. New files must then be run by hand in the database's Console **before** merging the change that needs them.

## Reading it
In the database's Console. Times are UTC.

The latest events:
```sql
SELECT datetime(at / 1000, 'unixepoch') AS time, source, area, event, status, code, debug_id, work_ref, page, device
FROM site_events ORDER BY at DESC, id DESC LIMIT 50;
```
Only what went wrong, counted, for the past week:
```sql
SELECT area, event, status, code, COUNT(*) AS times, datetime(MAX(at) / 1000, 'unixepoch') AS latest
FROM site_events WHERE problem = 1 AND at > (unixepoch() - 604800) * 1000
GROUP BY area, event, status, code ORDER BY times DESC;
```
Which browsers and devices the faults happened on, for the past week:
```sql
SELECT device, area, event, code, COUNT(*) AS times
FROM site_events WHERE problem = 1 AND device IS NOT NULL AND at > (unixepoch() - 604800) * 1000
GROUP BY device, area, event, code ORDER BY times DESC;
```
One donation from start to finish:
```sql
SELECT datetime(at / 1000, 'unixepoch') AS time, source, area, event, status, code, debug_id
FROM site_events WHERE work_ref = 'DW-…' ORDER BY at, id;
```

**From an alert to a donation:** the email has no donation reference. Use its time in the first query to find the row, then its `work_ref` in the last one.

## In the code
`lib/telemetry/events.ts` (what a browser may report), `lib/telemetry/browser.ts` (sending it), `functions/api/telemetry.ts` (receiving it, and removing old records), `lib/telemetry/store.ts` (storing, limits and alerts), `lib/telemetry/device.ts` (the kind of browser and device). Endpoints pass their log labels to `observed`, which saves them after the answer is ready, so a donor never waits for it and a telemetry fault can't break a donation.
