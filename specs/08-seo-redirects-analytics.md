# SEO, Redirects and Analytics

| Field | Value |
|---|---|
| Status | Draft |
| Owner | IT Director |
| Reviewers | CEO |
| Version | 0.2 |
| Last updated | 2026-12-01 |
| Depends on | 02-content-migration, 03-requirements |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Canonical and metadata rules
`metadataBase` = `https://mercywelfaretrust.com`; title template; per-route description; Open Graph.

**Implemented:** `app/layout.tsx` sets `metadataBase` and the title template `%s | Mercy Welfare Trust`. Every route uses `lib/seo/metadata.ts` `pageMetadata()`, which gives a unique title and description, an explicit absolute canonical with a trailing slash (matching `trailingSlash: true`, for example `https://mercywelfaretrust.com/donate/`), and Open Graph `url`, `title`, `description`, `locale` `en_GB` and the local logo image. Fund pages use `generateMetadata` with `generateStaticParams`; their description is the longest wording that fits in 160 characters (`fitDescription`). Every page's description is 50–160 characters and unique, so search results show it in full (tested).

## 2. Redirect map (308)
These are legacy WordPress issues: the new app never links to or canonicalises them. The site is a static export, so redirects are configured at the host: path redirects in `public/_redirects` (Cloudflare Pages); query-string cases need a host redirect rule (`[TBD]`).

| From | To | Notes |
|---|---|---|
| `/donate-2` | `/donate` | legacy duplicate |
| `/privacy-policy-2` | `/privacy-policy` | legacy duplicate |
| `/contact-us/privacy-policy` | `/privacy-policy` | legacy duplicate |
| `/?p=NNN` | per 02 map | legacy post IDs; query-string rule |
| `?kubio-preview=*` | same path without the parameter | legacy page-builder preview; query-string rule |
| `/product/1-part-cow`, `/product/goat-sheep`, `/product-category/qurbani` | `/donate` | Qurbani removed |
| `/product/ramadan-2026` | `/product/ramadan-2027` | seasonal rename |
| `/product/fidya-6-day`, `/product/kaffarah-6-day` | `/product/fidya`, `/product/kaffarah` | slug cleanup |
| `/product-category/projects` (and `/page/*`) | `/our-projects/` (308) | the old "Projects" category (every fund except Zakat and Sadaqah) |
| `/product-category/donation`, other `/product-category/*` | `/donate/` (308) | Zakat/Sadaqah category and the removed Qurbani category |
| `/basket`, `/checkout`, `/my-account` | `/donate/` (308) | WooCommerce shop pages; no basket, checkout or account on the new site |
| `/about`, `/contact` | `/about-us/`, `/contact-us/` (308) | short aliases; the WordPress URLs stay canonical |
| `/zakat`, `/sadaqah`, `/fidiyah`, `/lillah` | none: served at the same URL as content pages (`content/pages/<slug>.md`) | old-site wording verbatim with the §4 corrections in `02`; published after scholarly review of the PR (2026-12-01) |
| `/kaffarah` | `/product/kaffarah/` (302, temporary) | guide hidden until a scholar confirms its text (CEO, 2026-12-02); remove the rule when it is published again |
| `/ahlul-bayth-fund` | none: served as a content page | published 2026-12-02 with its consent reference (CEO) |

**Implemented** in `public/_redirects` (both with and without a trailing slash). `tests/unit/redirects.test.mjs` checks that every destination exists, that there are no redirect chains, and that every `legacySlugs` entry in `content/funds.json` is covered. Query-string URLs (`?p=NNN`, `?kubio-preview=`) render the clean page with a clean canonical; dedicated host rules are `[TBD]`.

**Old-address inventory (launch gate, 2026-12-01).** `tests/fixtures/legacy-urls.json` lists every address in the WordPress sitemap (pages, fund pages, shop categories) plus `/contact-us/privacy-policy`, each with the page it must end on. `tests/unit/legacy-urls.test.mjs` checks each against `public/_redirects` and the built routes; `tests/e2e/legacy-urls.spec.mjs` requests each from the built site and expects a real page. `npm run legacy:check` (`scripts/legacy-url-inventory.mjs`, needs network) compares the live sitemap with the inventory and lists anything new; run it again just before cutover. Folder addresses without a trailing slash redirect to the slash form, on Cloudflare Pages and in the local preview server. Still `[TBD]`: addresses from Google Search Console that are not in the sitemap (needs owner access).

## 3. Sitemap and robots
Included routes, `lastModified` source, preview/internal exclusions.

**Implemented:** `app/sitemap.ts` lists the routes in `lib/seo/routes.ts` (the fixed pages in `STATIC_ROUTES`, including `/about-us/`, the 13 fund pages (one per fund in `content/funds.json`) and every published `content/pages` page) as absolute `https://mercywelfaretrust.com/.../` URLs; `lastModified` is omitted until a source is agreed `[TBD]`. `app/robots.ts` allows all crawlers and points to `https://mercywelfaretrust.com/sitemap.xml`. Cloudflare preview and pre-launch hosts (`*.pages.dev`) send `X-Robots-Tag: noindex` (`public/_headers`), as does `/admin/`. The basket page `/donate/basket/` has `noindex` and is not in the sitemap (T-051).

## 4. Structured data
NGO/Organization (charity no., url, email, logo only; no address), BreadcrumbList.
- **Implemented:** `components/seo/JsonLd.tsx` renders server-side `<script type="application/ld+json">`, escaping `<` as `\u003c`. The root layout emits `NGO` (name, url, email, logo, and `identifier` = UK Registered Charity Number 1147907); fund pages add a `BreadcrumbList` (Home › Donate › fund).
- `url`: `https://mercywelfaretrust.com`; `email`: `info@mercywelfaretrust.com`; `logo`: `https://mercywelfaretrust.com/images/mwt-logo.png` (absolute URL of the locally served `public/images/mwt-logo.png`; never the old `wp-content` URL).

## 5. Google Ad Grants requirements
Landing pages, mission alignment, policy links, speed.

## 6. Analytics and consent
**Decision (owner, 2026-12-06, #138; confirmed 2026-12-09):** the website uses **Google Analytics 4 Standard** (free), and only after the visitor agrees. This replaces the 2026-12-05 choice of Cloudflare Web Analytics (W7) and the earlier PostHog plan. The constitution and task register record the change. T-022 to T-025 and T-027 are superseded. **Nothing is switched on yet.**

### 6.1 Approach (built, T-126, #182; switched off until the privacy check T-026 and the approvals below)
- **Consent first:** no analytics script loads, no cookie is set and no request is made until the visitor accepts. Declining or ignoring the choice means none. A visitor can change their mind at any time with "Cookie settings" in the footer: sending stops, Google's cookies are removed and the page starts again without Google's tag.
- **The choice:** "Accept analytics" and "Reject analytics" look the same. It is kept in the visitor's own browser (`mwt-analytics-choice`) for six months and then asked again. Google's cookies end within the same six months. If the browser won't save it, the visitor is asked again on the next page.
- **What it measures, once accepted:** page views, and three steps of the donation journey with no parameters: `basket_add`, `checkout_review` (the server's total is shown) and `donation_paid`.
- **What an address may contain:** the page's path, and `utm_source`, `utm_medium` and `utm_campaign` when they are short and plain. Everything else in the query is removed, including Google Ads' own click ID, so Analytics can't tie a visit to one ad click. From another site, only that site's name is sent.
- **No cost while off:** the banner and Google's code are loaded separately (`components/layout/CookieChoice.tsx`), so pages don't carry them while analytics is off.
- **Advertising is off:** Google signals, ad storage and ad personalisation are all refused in the code (`lib/analytics/google.ts`).
- **Production only:** on `mercywelfaretrust.com`, never on previews, the trial site or the editors' screens at `/staff/` (T-128). Decided from the address at run time, because the trial site's build is the one promoted (`09` §2).
- **The switch:** `content/analytics.json`. Nothing loads, and no banner shows, unless `enabled` is `true` and `measurementId` is valid. The ID is public. Changed only through a pull request the owner approves.
- **Settings in Google Analytics (owner, before switching on):** in the web stream's enhanced measurement, turn off page changes based on browser history (the site sends its own page views), form interactions, site search and outbound clicks; keep Google signals off; set data retention to the shortest period.
- **Before switching on (T-026, #182):**
  - check the design against UK PECR and GDPR;
  - name Google as a processor in the privacy policy, with matching wording on cookies and consent (#177, approval needed);
  - the owner approves the third-party script and the change to the security policy (given for the build, 2026-12-30, #182). `public/_headers` allows `https://www.googletagmanager.com` and `https://*.google-analytics.com`, and none of Google's advertising addresses; the CMS editor's policy allows neither;
  - build and test the consent controls (done, T-126), then get privacy approval of what was built;
  - after switching on, check on the live site that Google receives page views and the browser reports nothing blocked. The tests use a stand-in for Google.
- **No personal data in page URLs:** the contact and Gift Aid forms send what visitors type only in a POST body (`components/forms/ContactForm.tsx`, `components/forms/GiftAidForm.tsx`), and the checkout sends nothing. T-083 checks this automatically: `tests/unit/url-privacy.test.mjs` (every form posts or has no named fields; client code never navigates to or builds a URL; every submission is a POST) and `tests/e2e/url-privacy.spec.mjs` (synthetic values submitted on the built site appear in no page address or request URL).
- **Google Ads tag and conversion tracking:** deferred (§6.4). Checking campaign files against the Google Ads account and creating paused campaigns from them (T-117 and T-119, `03` REQ-ADS-001 and REQ-ADS-002) is separate: it runs in GitHub, not on the website, and handles no visitor data.

### 6.2 What is not collected
Form contents, names, emails, phone numbers, addresses, donation amounts, Gift Aid details and payment details never reach analytics, and pages never put them in URLs. Server-side monitoring (§7.0) is separate: it records only fixed failure types.

### 6.3 KPIs (from GA4, for visitors who accept)
| KPI | Source |
|---|---|
| Visits, top pages, traffic sources | GA4: users, page views, traffic sources |
| Real-visitor speed | Search Console's Core Web Vitals report, and Lighthouse on each PR (p75 LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1) |
| Broken links | Search Console |
| Completed donations by fund (after T-052 to T-058) | The Donations tab in the charity's Google Sheet (Treasurer), not analytics |
| Contact enquiries | The charity's mailbox, which is their only record (#133), not analytics |

### 6.4 Google Ads and conversion events (deferred)
The Google Ads tag is **deferred**: none ships until this table is confirmed. GA4 itself follows §6.1.

| Event | Trigger | Parameters allowed | Imported to Ads? |
|---|---|---|---|
| donation_complete | `/donate/thank-you` | fund code, value | `[TBD – deferred]` |
| gift_aid_submitted | form success | none | `[TBD – deferred]` |
| contact_submitted | form success | none | `[TBD – deferred]` |

- Consent behaviour: §6.1.
- Prohibited parameters: any PII, address, postcode.

## 7. Monitoring
Search Console, broken links, Core Web Vitals.

### 7.0 Production monitoring and alerts (T-035; built 2026-12-05, not yet set up)
**Why it looks like this:** Cloudflare doesn't keep Pages Functions logs: they can only be watched live. Its Health Checks and their alerts need the Pro plan or above (<https://developers.cloudflare.com/pages/functions/debugging-and-logging/>, <https://developers.cloudflare.com/health-checks/>, read 2026-12-05). The site is on the Free plan, so monitoring combines a free external uptime check, failure events counted by a small Apps Script, and Cloudflare's free deployment notifications. There is no new platform or database.

| What | How | Alert when | Who gets it |
|---|---|---|---|
| **Site up** | External uptime monitor fetches `https://mercywelfaretrust.com/` every 5 minutes | Not HTTP 200 twice in a row | Maintainers (owner decision) |
| **Functions up and forms set up** | The monitor fetches `/api/health` (`functions/api/health.ts`) and looks for `"contactForm":"ready"`, plus `"giftAidForm":"ready"` once the Gift Aid form is on | Not 200, or the keyword is missing: a setting was removed, or the functions aren't running | Maintainers |
| **Repeated submission failures** | On a server-side failure (email not sent, Sheet not saved, spam check unreachable or misconfigured), the contact and Gift Aid functions send a signed **failure event** to that Apps Script (`lib/contact/opsEvent.ts`), which stores no enquiries (#133). It goes to an "Ops events" tab. `checkOpsAlerts` runs every hour (`integrations/google-sheet/Code.gs`) | **3 or more failures of one form in an hour**, or **any** "verification-misconfigured" (a wrong key breaks every submission). At most one alert per form every 6 hours | `ALERT_RECIPIENTS` (Script property); no alert is sent without it |
| **Deployments** | Cloudflare Notifications → Pages → "Deployment failed" (all plans) | A deployment fails | Maintainers |
| **Spam pressure** | Turnstile analytics in the Cloudflare dashboard (solve and fail rates) | Checked weekly by hand. Rejected visitors deliberately send **no** event, so they can't flood the Sheet | IT Director |

**Privacy:**
- **What an event holds:** only the form (`contact` or `gift-aid`), the failure (one of four fixed values) and a status code. A status that isn't a short code becomes "other".
- **Where it's checked:** the Apps Script refuses events with any other field, and the alert email has counts only. Both are tested (`tests/unit/ops-events.test.mjs`).
- **What's never in it:** no name, email, message, token, IP address or payment detail.
- **Health endpoint:** `/api/health` returns no setting values (`tests/unit/health.test.mjs`).
- **Retention:** events are deleted after 90 days.

**Abuse limits:**
- Events are sent only for server-side failures.
- Each kind of failure is sent at most once a minute per function instance.

So visitors, or attackers, can't make the functions write to the Sheet or use up the Apps Script's quotas.

**Uptime provider (owner decision):**
- **Requirement:** a provider with a free plan that can check an HTTPS URL for a keyword and email the maintainers, for example UptimeRobot or Better Stack.
- **Check before choosing:** current free-plan limits and terms [verify before choosing].
- **What it processes:** it only fetches the two public URLs, and stores the maintainers' email addresses for alerts. No visitor data.
- **Cost:** £0 on a free plan.
- **Setup:** `specs/11` §5.4.

**Before go-live:** the monitor targets the trial site (`mwt-website-test.pages.dev`). Point it at the apex domain only after cutover.

**What happens on an alert:** see the runbook in `specs/09` §6.

**Failed contact queries (T-035, #133):** an enquiry whose email fails is not saved. The visitor is told it wasn't sent, and a failure event with no personal data is counted towards the alert above. The code for this is built (T-035), but **no monitoring is running yet**. The owner still has to choose the uptime monitor, set who gets alerts (`ALERT_RECIPIENTS`), deploy the failure-events script and run its setup, and turn on Cloudflare's deployment notifications (`specs/11` §5.4).

### 7.0a Trial site telemetry (T-120)
Failure events (§7.0) only count problems with the two forms. For the trial, the site also keeps a short record of what happened, so that a fault a trialist reports can be looked up afterwards. Setup, privacy and queries: `docs/TELEMETRY.md`.
- **Trial only:** it works on `*.pages.dev` with the `TELEMETRY_DB` database connected. On the live domain it is always off, and pages send nothing.
- **What it keeps:** the endpoints' fixed log labels and status codes, PayPal's error codes from a fixed list and its debug IDs, faults in the page as codes from fixed lists, the kind of browser and device in fixed words (T-123, for example `Safari 19, iOS, phone`, never the full User-Agent), and donation references. The references are pseudonymous: they can be linked to a donor through the donations Sheet. The Owner approved keeping them for the trial (`specs/constitution.md` §5, 31 December 2026). Never anything typed, an amount, an IP address or an error's text. Normally removed before 30 days: *Expire Trial Telemetry* (`.github/workflows/expire-trial-telemetry.yml`, no secrets) removes old records twice a day, even when the site is quiet. Records can stay longer if that schedule stops or fails, and Cloudflare's backup can restore deleted ones for a time (`docs/TELEMETRY.md`, Privacy).
- **Alerts:** an email with the same codes, but never a donation reference, to `TELEMETRY_ALERT_TO`, at most one an hour for the same fault.
- **Abuse limits:** hourly and daily limits, counted separately for browsers and the server. Browser reports go to this database and never to the failure-events Sheet.
- **Not analytics:** it counts no visits and sets no cookie (§6).

### 7.1 Per-PR quality report (tasks T-020, T-021, implemented)
Job `report` in workflow *Build on Pass* (`.github/workflows/build-on-pass.yml`; it reuses the build and compares page weight with `main`'s cached weights; config `lighthouserc.cjs`, scripts `scripts/page-weight.mjs` and `scripts/quality-report.mjs`) posts one bot comment per PR, updated on every push, comparing the build with the base branch. Accessibility checks are `tests/e2e/a11y.spec.mjs`:
- Lighthouse CI scores (performance, accessibility, SEO, best practices) for the home, donate, one fund, contact and about pages on mobile; fails below the budgets in the constitution §4 (mobile ≥ 90, LCP ≤ 2.5 s). Each page is run 3 times and both budgets are checked on the median of the 3 values (Lighthouse CI `aggregationMethod: 'median'`), so one slow run on a busy CI machine does not fail a PR; the comment shows those medians. (Before 2026-12-06 the check used `median-run`, the run nearest the median first paint and time to interactive, whose LCP alone could fail the home page: 2.89 s and 2.92 s on PRs that changed no page, against about 0.76 s on other runs.)
- Page weight and JavaScript size per page, with the change against `main`.
- Accessibility: axe-core checks inside the Playwright E2E tests; any serious or critical issue fails the PR.
- The PR template asks which KPI (§6.3) the change aims to move, so it can be checked after release (in GA4 once #182 is done, §6).
