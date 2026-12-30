# Rate limiting (T-112, #134)

Limits how often the contact form, the Gift Aid form and "start a donation" can be used. The website counts requests in a small Cloudflare D1 database. Approved by the owner on 2026-12-28 (#150). **No database or key exists yet:** the owner creates them (below).

## The limits
In `lib/security/rateLimit.ts`. A change is a pull request.

| What | One visitor | Whole site |
|---|---|---|
| Contact form | 5 in 10 minutes | 60 an hour |
| Gift Aid form | 5 in 10 minutes | 60 an hour |
| Starting a donation (`POST /api/donate/order`) | 10 in 10 minutes | 300 an hour |

- Completing a payment, PayPal's notifications and the scheduled run are **never** limited, so a payment that has started can always finish.
- Only requests that pass the spam check (Turnstile) and have valid details are counted. A flood without valid tokens writes nothing.
- Windows are fixed: they start at 0, 10, 20 minutes past the hour and so on. A visitor can use one window's places at its end and the next window's at its start.
- "One visitor" is one IPv4 address, or one IPv6 network (the first four groups). People who share a connection share its places.
- Over the limit, the answer is 429 with `Retry-After`. The page asks the person to try again later, and a donor has not been charged.

## If it isn't set up, or the counter fails

| | Not set up | Set up, but failing or half set up |
|---|---|---|
| Contact form | Works, without "Email me a copy" | Works, without "Email me a copy" |
| Gift Aid form | Works | Works |
| Starting a sandbox donation | Works | Refused (503), nothing charged |
| Starting a **live** donation | Refused (503), nothing charged | Refused (503), nothing charged |

A failure is logged as `rate limit unavailable`. `/api/health` shows `"rateLimit":"ready"` when both settings are present. It doesn't test the database.

## Privacy
- A visitor's address is used in memory and is never stored or logged. The database holds a keyed hash (HMAC-SHA-256), a count and an end time.
- The hash is different in every window and for every form, so it can't be followed from one window to the next.
- Ended windows are deleted by the first accepted use of each form in an hour. **On a quiet site, the last rows stay until the next use.** Cloudflare can also restore a D1 database to an earlier point for some days (7 on the free plan).
- The privacy policy should mention this (#177).

## Set-up (owner)
Do this for the trial site first, then separately for production. **Never share a database or key between them, and never use the donor-details database.**

1. In Cloudflare, create a D1 database, for example `mwt-rate-limits-trial`.
2. Run `integrations/cloudflare-d1/rate-limits/0001_request_counts.sql` in its console.
3. In the Pages project, bind it as `RATE_LIMIT_DB`.
4. Add the secret `RATE_LIMIT_KEY`: at least 32 random characters, for example from a password manager. Don't send it by chat or email.
5. Redeploy, then check that `/api/health` shows `"rateLimit":"ready"`.
6. On the trial site only, send the contact form six times within ten minutes with made-up details. The sixth should fail.
7. Only then switch on "Email me a copy" (`docs/QUERIES-SHEET-SETUP.md`).

**Changing the key:** replace the secret and redeploy. Every count starts again, and nothing else is affected.

**Cost and allowance:** D1's free daily allowance is shared by every database in the account, including the donor-details one. Once it is used up, D1 answers with errors until the next day. Each counted request writes about two rows, and the site-wide limits cap how many are accepted. Check D1's usage in Cloudflare after the first week.
