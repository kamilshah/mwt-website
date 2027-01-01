# Cutover runbook (T-081, #137)
<!-- cspell:words DMARC -->

**Status: draft, not approved and not to be run.** It plans the move from the WordPress site to this one. Nothing here authorises a DNS, IONOS, Cloudflare, payment-provider or WordPress change.

> **Launch gate:** the new site does not yet match today's website. No step from §3 onwards starts until every item in `specs/11` §5.1 is ticked and the owner has given written approval.

**Never write in this repository:** DNS values, account names, keys, donor details or exported data. This file lists record **types** only. Keep the filled-in copy in the charity's private records.

## 1. Who does what

| Role | Responsible for |
|---|---|
| Owner | Approves the cutover and each go or no-go point; changes DNS, IONOS and Cloudflare, or names who does |
| Treasurer | Payment-provider settings; the WordPress donor-data export, its check and its deletion |
| CEO | Go-live approval; tells staff and volunteers |
| IT Director | Prepares, checks and records each step |

Named people, contact details and the date: `[owner to supply, privately]`. Avoid Ramadan, Dhul Hijjah and active appeals.

## 2. Inventory to capture first (reads only)

| What | Record | Who |
|---|---|---|
| DNS at IONOS | Every record's type, name and purpose, privately with its value: `A`/`AAAA`, `CNAME`, `MX`, `TXT` (SPF, DMARC, site verification), DKIM, `CAA`, `SRV`, `NS`, and whether DNSSEC is on | IT Director |
| Email at IONOS | Any forwarding, alias or mailbox still in use there. Mail itself is on Google Workspace | IT Director |
| PayPal | Notification (IPN) and webhook addresses, return and cancel addresses, saved buttons that point at WordPress, and any repeating payments still running `[Treasurer to confirm]` | Treasurer |
| Other giving links | Any provider, QR code, leaflet or standing instruction that uses an old web address `[Treasurer to confirm]` | Treasurer |
| WordPress data | Which plugins and tables hold donor, Gift Aid, form or user details, and how many records | IT Director, Treasurer |
| Current site | Response codes for the main pages and a sample of old addresses, to compare afterwards | IT Director |

## 3. Prepare (1 to 2 weeks before)

| Step | Action | Who | Check before moving on |
|---|---|---|---|
| P1 | Take a full WordPress backup (files and database) to an encrypted store outside the repository | IT Director | A test restore opens |
| P2 | Put the charity's production project in place, using the exact build already tested on the trial site (`specs/09` §2) | IT Director, CEO approval | Smoke checks pass on its Cloudflare address |
| P3 | Add the domain to Cloudflare and copy **every** record from the inventory. Copy `MX`, SPF, DKIM, DMARC and verification records exactly | Owner | A second person compares each record with the inventory. There is one SPF record only |
| P4 | If DNSSEC is on, turn it off at IONOS and wait for the old `DS` record to expire | Owner | No `DS` record is returned |
| P5 | Move the nameservers, with the web records still pointing at WordPress | Owner | The old site still works. Test emails arrive in both directions and pass SPF, DKIM and DMARC. **Wait at least 48 hours** |
| P6 | Lower the web records' cache time to 5 minutes, 48 hours before the switch | Owner | The new time is returned |
| P7 | Decide which payment route applies on the day: **A**, live online payments approved (#129), or **B**, not approved, so the new site takes bank transfers only. For A, prove the new notification handler with PayPal's sandbox on the trial site | Owner, Treasurer | The route is written down. For A, test notifications are received and recorded once |
| P8 | Practise pausing and restoring PayPal's notifications with the sandbox account, and write down the exact settings and how to resend a missed notification `[Treasurer to confirm in PayPal]` | Treasurer, IT Director | A paused notification can be found and recovered. **If notifications can't be paused, stop: this order must be changed first** |

**Go or no-go 1 (owner):** email is healthy, the backup restores, the payment route is decided and practised, and the gate is complete.

## 4. Switch over
**The rule for payments:** PayPal must never be sending to an address that can't answer. So new donations stop first, the old handler keeps running until every payment is accounted for, and WordPress becomes read-only last. PayPal's own transaction list is the record of truth throughout.

| Step | Action | Who | Check |
|---|---|---|---|
| S1 | Turn off WordPress's donation, contact and Gift Aid forms, with a notice giving the bank transfer details page. **Leave the rest of WordPress running, including its payment-notification handler.** Write down the time | IT Director | No new donation or form can be started. The handler still answers |
| S2 | Let payments already under way finish. List every PayPal transaction since the day before S1, and match each one to a WordPress record. List any that are pending or repeating | Treasurer | No checkout is still open. Every completed payment is recorded, and every pending or repeating one is on the list. **If not, wait: don't go on** |
| S3 | Pause PayPal's notifications to the old addresses, as practised in P8, and turn off saved buttons that return donors to WordPress. The old handler is still running | Treasurer | PayPal shows them paused. Anything that arrived during the change is matched as in S2 |
| S4 | Point the main domain and `www.` at the production project. Leave WordPress running, because some visitors reach it until the old web records expire | Owner | Both load over HTTPS with a valid certificate |
| S5 | **Route A:** set PayPal's notification and webhook addresses to the new site, with the webhook events `PAYMENT.CAPTURE.COMPLETED` and `CHECKOUT.ORDER.APPROVED` (T-133; each order carries its own return address), check the new handler answers, then end the pause. Turn on online donations only with the owner's separate approval (#129). **Route B:** leave notifications paused, and check that `onlinePayment` is `false` in the build being promoted (it is on for the sandbox trial, T-109) | Treasurer, Owner | A: every address is on the new site, and a PayPal test notification is accepted. B: no address points at WordPress |
| S6 | Recover what PayPal held during the pause: list every transaction since S1, including refunds and the pending or repeating ones from S2. Resend its notification (A) or record it by hand (B) | Treasurer | PayPal's list and the charity's records match, with nothing missing or recorded twice |
| S7 | Check the home, donate, contact and Gift Aid pages, sample old addresses, `robots.txt`, `sitemap.xml` and `/api/health` | IT Director | All pass, and pages are no longer `noindex` |
| S8 | Send a test contact message, and check email in both directions again | IT Director | Both arrive |

**Go or no-go 2 (owner):** keep the new site or roll back, within the same day. S6 must be complete either way.

| Step | Action, only after "keep" | Who | Check |
|---|---|---|---|
| S9 | Put WordPress into read-only mode | IT Director | A test form is refused. No PayPal setting points at it |
| S10 | Submit the sitemap in Google Search Console | IT Director | Accepted |
| S11 | Repeat the S6 comparison the next day, after a week, and until every pending or repeating payment on the list is settled or moved | Treasurer | The lists match each time |

## 5. Roll back

| If | Do | Who |
|---|---|---|
| The new site is faulty | 1. Turn off online donations on the new site and pause its notifications. 2. Point the web records back at WordPress (about 5 minutes once P6 is done), and end read-only mode if S9 was done. 3. Check the old handler answers. 4. Restore the previous PayPal addresses from the inventory and end the pause. 5. Compare as in S6. 6. Only then turn WordPress's forms back on | Owner, Treasurer, IT Director |
| Payment notifications fail, but the site works | Turn off online donations and pause notifications. Record payments from PayPal's own list, as in S6, until the handler is fixed and tested. Don't point PayPal at WordPress while the domain is on the new site | Treasurer, IT Director |
| Email fails after P5 | Correct the record from the inventory. If the cause isn't clear within the hour, move the nameservers back to IONOS. That can take up to 48 hours to reach everyone | Owner |

After any rollback, list donations and messages received on either site during the window, so none is lost.

## 6. WordPress data (Treasurer's decision of 2 December 2026)

| Step | Action | Who | Check |
|---|---|---|---|
| D1 | Export the donor and Gift Aid records to the charity's private Google Sheets. Never to this repository, email, a laptop or an AI tool | IT Director, with the Treasurer | The transfer is encrypted, and the Sheet is restricted |
| D2 | Compare record counts and a sample with the source | Treasurer | The Treasurer records that they match |
| D3 | Keep WordPress hidden and frozen for the safety window of 1 to 3 months | IT Director | Not reachable by the public |
| D4 | Delete the data from the old server only after D2, the safety window and the retention check in #120 | IT Director, Treasurer's written approval | Databases, files, backups on the host and accounts are gone |

There is no bulk migration of past PayPal or Gift Aid records into the platform (Q-6, Q-7). The rest of the WordPress removal is `specs/11` §5.3 step 5.

## 7. Record of the cutover
For each step, note the date, time, who did it and the result in the charity's private records. In this repository, record only that a step was done, with no values.

## 8. Inputs still needed
- The dates and named people (owner).
- The PayPal and other giving-link inventory, including repeating payments (Treasurer).
- Whether PayPal's notifications can be paused and resent on the charity's account, and payment route A or B (Treasurer, owner).
- The DNS and WordPress inventories (owner to grant access).
- Whether DNSSEC is on, and who can change it at IONOS (owner).
- Review of this runbook by the owner, the Treasurer and the CEO.
