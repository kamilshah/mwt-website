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

**Implemented:** `app/sitemap.ts` lists the routes in `lib/seo/routes.ts` (7 pages including `/about-us/`, the 12 fund pages and every published `content/pages` page) as absolute `https://mercywelfaretrust.com/.../` URLs; `lastModified` is omitted until a source is agreed `[TBD]`. `app/robots.ts` allows all crawlers and points to `https://mercywelfaretrust.com/sitemap.xml`. Cloudflare preview and pre-launch hosts (`*.pages.dev`) send `X-Robots-Tag: noindex` (`public/_headers`), as does `/admin/`. The basket page `/donate/basket/` has `noindex` and is not in the sitemap (T-051).

## 4. Structured data
NGO/Organization (charity no., url, email, logo only; no address), BreadcrumbList.
- **Implemented:** `components/seo/JsonLd.tsx` renders server-side `<script type="application/ld+json">`, escaping `<` as `\u003c`. The root layout emits `NGO` (name, url, email, logo, and `identifier` = UK Registered Charity Number 1147907); fund pages add a `BreadcrumbList` (Home › Donate › fund).
- `url`: `https://mercywelfaretrust.com`; `email`: `info@mercywelfaretrust.com`; `logo`: `https://mercywelfaretrust.com/images/mwt-logo.png` (absolute URL of the locally served `public/images/mwt-logo.png`; never the old `wp-content` URL).

## 5. Google Ad Grants requirements
Landing pages, mission alignment, policy links, speed.

## 6. Analytics and consent

### 6.1 Approach (decided 2026-12-01; build tasks T-022–T-026)
- **Central tool:** PostHog, EU region. The browser sends events only to our own function `POST /api/event` (same origin); the function checks them and forwards them to PostHog. No PostHog script, cookies, local storage or device identifiers in visitors' browsers.
- **Backup:** Cloudflare Web Analytics (cookieless) for traffic and real-visitor Core Web Vitals.
- **Production only:** events are sent only on `mercywelfaretrust.com`; previews, test and local builds send nothing.
- **Privacy:** no PII in any event. The function accepts only the events and parameters in §6.2, drops everything else, rejects values matching the privacy patterns (emails, postcodes, phone numbers, street addresses), never forwards or stores the visitor's IP address, and logs status codes only. Country comes from Cloudflare at country level only.
- **Visits without cookies:** events within one page load share a random id held in memory. Linking page loads into a visit (for funnels across pages) uses `[TBD – privacy check]`; default: a daily-rotating server-side hash that is never stored with the IP. Confirm against UK PECR/GDPR guidance and update the privacy policy before go-live (T-026).
- **Release:** every event carries the site version (for example `0.1.0+44.743a894`), so KPIs can be compared before and after each release.
- **GA4 and Google Ads:** deferred until Google Ads is planned; they would need a consent banner (§6.4) and reuse the event names below.

### 6.2 Event catalogue (allowed parameters only)
| Event | Trigger | Parameters allowed |
|---|---|---|
| `page_view` | Page load | path, referrer domain (not full URL), device class, release |
| `cta_impression` | A tracked call-to-action is at least half visible for 1 second (once per page load) | cta_id, path |
| `cta_click` | A tracked call-to-action is clicked | cta_id, path |
| `fund_view` | A fund page is viewed | fund slug |
| `donate_outbound_click` | Click out to a giving channel | fund slug, channel (`paypal`, `justgiving`, `muslimgiving`, `bank-details`) |
| `contact_started` / `contact_submitted` / `contact_failed` | First field focused / success / failure | none |
| `calculator_used` | Zakat, Fidya, Kaffarah or Gift Aid estimator gives a result | calculator name only (never amounts) |
| `web_vital` | LCP, INP, CLS measured | metric, rounded value, path |
| `not_found` | 404 page shown | path |
| `donation_complete` | `/donate/thank-you` (after checkout exists, T-014) | fund slug, value |
| `gift_aid_submitted` | Gift Aid form success (after T-010) | none |

CTA ids are fixed in code (for example `home-hero-donate`, `fund-card-zakat`, `header-donate`); adding one needs a PR.

### 6.3 KPIs and dashboards (PostHog)
| KPI | Definition |
|---|---|
| Visits, top pages, traffic sources | `page_view` |
| CTA click-through rate (CTR) | `cta_click` ÷ `cta_impression`, per CTA and page |
| Donate intent | `donate_outbound_click` by fund and channel; funnel fund page → donate page → outbound click |
| Contact completion rate | `contact_submitted` ÷ `contact_started` |
| Calculator use | `calculator_used` by calculator |
| Real-visitor speed | `web_vital` (p75 LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1) |
| Broken links | `not_found` by path |
| Completed donations and value by fund (later) | `donation_complete` (T-014) |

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

**Failed contact queries (T-035):** a query saved to the queries Sheet whose notification email failed is marked "Emailed: No", and the weekly report counts them (`integrations/google-sheet/Code.gs`, REQ-REPORT-001). Alerts for `/api/*` errors and an uptime monitor: `[TBD]` (needs a choice of service).

### 7.1 Per-PR quality report (tasks T-020, T-021, implemented)
Job `report` in workflow *Build on Pass* (`.github/workflows/build-on-pass.yml`; it reuses the build and compares page weight with `main`'s cached weights; config `lighthouserc.cjs`, scripts `scripts/page-weight.mjs` and `scripts/quality-report.mjs`) posts one bot comment per PR, updated on every push, comparing the build with the base branch. Accessibility checks are `tests/e2e/a11y.spec.mjs`:
- Lighthouse CI scores (performance, accessibility, SEO, best practices) for the home, donate, one fund, contact and about pages on mobile; fails below the budgets in the constitution §4 (mobile ≥ 90, LCP ≤ 2.5 s).
- Page weight and JavaScript size per page, with the change against `main`.
- Accessibility: axe-core checks inside the Playwright E2E tests; any serious or critical issue fails the PR.
- The PR template asks which KPI (§6.3) the change aims to move, so it can be checked in PostHog after release.
