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
| PayPal | Notification (IPN) and webhook addresses, return and cancel addresses, and saved buttons that point at WordPress `[Treasurer to confirm]` | Treasurer |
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

**Go or no-go 1 (owner):** email is healthy, the backup restores, and the gate is complete.

## 4. Switch over

| Step | Action | Who | Check |
|---|---|---|---|
| S1 | Put WordPress into read-only or maintenance mode, so no donation or form arrives during the change | IT Director | A test form is refused |
| S2 | Point the main domain and `www.` at the production project | Owner | Both load over HTTPS with a valid certificate |
| S3 | Update the payment-provider notification, webhook and return addresses from the inventory | Treasurer | Each address is on the new site. Live payments still need the owner's separate approval (#129) |
| S4 | Check the home, donate, contact and Gift Aid pages, sample old addresses, `robots.txt`, `sitemap.xml` and `/api/health` | IT Director | All pass, and pages are no longer `noindex` |
| S5 | Send a test contact message, and check email in both directions again | IT Director | Both arrive |
| S6 | Submit the sitemap in Google Search Console | IT Director | Accepted |

**Go or no-go 2 (owner):** keep the new site or roll back, within the same day.

## 5. Roll back

| If | Do | Who |
|---|---|---|
| The new site is faulty | Point the web records back at WordPress, then end read-only mode. It takes about 5 minutes once P6 is done | Owner |
| Payment notifications fail | Restore the previous provider addresses from the inventory, and compare PayPal's own records with the Sheet | Treasurer |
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
- The PayPal and other giving-link inventory (Treasurer).
- The DNS and WordPress inventories (owner to grant access).
- Whether DNSSEC is on, and who can change it at IONOS (owner).
- Review of this runbook by the owner, the Treasurer and the CEO.
