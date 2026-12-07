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
**Decision (owner, 2026-12-05; W7, T-060):** the website uses **Cloudflare Web Analytics**, which is cookieless and aggregate. It replaces the earlier PostHog plan (decided 2026-12-01). The constitution and task register record the change. PostHog is not to be built; T-022 to T-024 and T-027 are on hold.

### 6.1 Approach (build T-025, after the privacy check T-026)
- **Tool:** Cloudflare Web Analytics, turned on for the production Pages project, either in the project's settings or with Cloudflare's beacon script. If it adds a script, the security policy (`public/_headers`) has to allow Cloudflare's analytics hosts; T-025 changes that and its test together [verify the exact hosts when building T-025].
- **What it measures:** page views, visits, top pages, referrers, countries and device types, plus real-visitor Core Web Vitals. These are aggregate figures only: no cookies, no local storage, no per-visitor profile [verify against Cloudflare's current documentation in T-026].
- **What it doesn't measure:** custom events, so there's no click-through rate, funnel, form-completion rate or calculator use. They are **not** rebuilt with another tool without a new decision.
- **Production only:** analytics are on only for the production project (`mercywelfaretrust.com`), never for previews or the trial site.
- **Privacy (T-026, before switching on):**
  - confirm against UK PECR and GDPR that no consent banner is needed for cookieless aggregate analytics;
  - add Cloudflare as a processor in the privacy policy (CEO approval);
  - no personal data in page URLs: the contact and Gift Aid forms send what visitors type only in a POST body (`components/forms/ContactForm.tsx`, `components/forms/GiftAidForm.tsx`), and the checkout sends nothing. T-083 checks this automatically: `tests/unit/url-privacy.test.mjs` (every form posts or has no named fields, so even a submission before scripts load carries no values; client code never navigates to or builds a URL; every form submission is a POST) and `tests/e2e/url-privacy.spec.mjs` (the contact form and checkout, submitted with synthetic values on the built site, leave them in no page address or request URL).
- **GA4 and Google Ads:** deferred (§6.4).

### 6.2 What is not collected
Form contents, names, emails, phone numbers, addresses, donation amounts, Gift Aid details and payment details never reach analytics, and pages never put them in URLs. Server-side monitoring (§7.0) is separate: it records only fixed failure types.

### 6.3 KPIs (available from Cloudflare Web Analytics)
| KPI | Source |
|---|---|
| Visits, top pages, traffic sources | Web Analytics: visits, page views, referrers |
| Real-visitor speed | Web Analytics: Core Web Vitals (p75 LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1) |
| Broken links | Cloudflare's 404 counts in Web Analytics, and Search Console |
| Completed donations by fund (after T-052 to T-058) | The Donations tab in the charity's Google Sheet (Treasurer), not analytics |
| Contact queries | The weekly queries report (T-013), not analytics |

### 6.4 Google Ads / GA4 (deferred)
GA4 and Google Ads conversion mappings are **deferred**: no GA4 or ads tags ship until this table is confirmed.

| Event | Trigger | Parameters allowed | Imported to Ads? |
|---|---|---|---|
| donation_complete | `/donate/thank-you` | fund code, value | `[TBD – deferred]` |
| gift_aid_submitted | form success | none | `[TBD – deferred]` |
| contact_submitted | form success | none | `[TBD – deferred]` |

- Consent banner behaviour: `[TBD – deferred]`
- Prohibited parameters: any PII, address, postcode.

## 7. Monitoring
Search Console, broken links, Core Web Vitals.

### 7.0 Production monitoring and alerts (T-035; built 2026-12-05, not yet set up)
**Why it looks like this:** Cloudflare doesn't keep Pages Functions logs: they can only be watched live. Its Health Checks and their alerts need the Pro plan or above (<https://developers.cloudflare.com/pages/functions/debugging-and-logging/>, <https://developers.cloudflare.com/health-checks/>, read 2026-12-05). The site is on the Free plan, so monitoring combines a free external uptime check, failure events counted by the existing queries Apps Script, and Cloudflare's free deployment notifications. There is no new platform or database.

| What | How | Alert when | Who gets it |
|---|---|---|---|
| **Site up** | External uptime monitor fetches `https://mercywelfaretrust.com/` every 5 minutes | Not HTTP 200 twice in a row | Maintainers (owner decision) |
| **Functions up and forms set up** | The monitor fetches `/api/health` (`functions/api/health.ts`) and looks for `"contactForm":"ready"`, plus `"giftAidForm":"ready"` once the Gift Aid form is on | Not 200, or the keyword is missing: a setting was removed, or the functions aren't running | Maintainers |
| **Repeated submission failures** | On a server-side failure (email not sent, Sheet not saved, spam check unreachable or misconfigured), the contact and Gift Aid functions send a signed **failure event** to the queries Apps Script (`lib/contact/opsEvent.ts`). It goes to an "Ops events" tab. `checkOpsAlerts` runs every hour (`integrations/google-sheet/Code.gs`) | **3 or more failures of one form in an hour**, or **any** "verification-misconfigured" (a wrong key breaks every submission). At most one alert per form every 6 hours | `ALERT_RECIPIENTS` (Script property), else `REPORT_RECIPIENTS` |
| **Queries saved but not emailed** | The "Emailed" column and the weekly report (T-013) | Weekly count | `REPORT_RECIPIENTS` |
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

**Failed contact queries (T-035):** a query saved to the queries Sheet whose notification email failed is marked "Emailed: No", and the weekly report counts them (`integrations/google-sheet/Code.gs`, REQ-REPORT-001). Alerts for `/api/*` errors and an uptime monitor: `[TBD]` (needs a choice of service).

### 7.1 Per-PR quality report (tasks T-020, T-021, implemented)
Job `report` in workflow *Build on Pass* (`.github/workflows/build-on-pass.yml`; it reuses the build and compares page weight with `main`'s cached weights; config `lighthouserc.cjs`, scripts `scripts/page-weight.mjs` and `scripts/quality-report.mjs`) posts one bot comment per PR, updated on every push, comparing the build with the base branch. Accessibility checks are `tests/e2e/a11y.spec.mjs`:
- Lighthouse CI scores (performance, accessibility, SEO, best practices) for the home, donate, one fund, contact and about pages on mobile; fails below the budgets in the constitution §4 (mobile ≥ 90, LCP ≤ 2.5 s). Each page is run 3 times and both budgets are checked on the median of the 3 values (Lighthouse CI `aggregationMethod: 'median'`), so one slow run on a busy CI machine does not fail a PR; the comment shows those medians. (Before 2026-12-06 the check used `median-run`, the run nearest the median first paint and time to interactive, whose LCP alone could fail the home page: 2.89 s and 2.92 s on PRs that changed no page, against about 0.76 s on other runs.)
- Page weight and JavaScript size per page, with the change against `main`.
- Accessibility: axe-core checks inside the Playwright E2E tests; any serious or critical issue fails the PR.
- The PR template asks which KPI (§6.3) the change aims to move, so it can be checked after release (in Cloudflare Web Analytics once T-025 is done; PostHog is superseded, §6).
