# Site Architecture Specification: mercywelfaretrust.com (Next.js)

> Architectural specification derived from `specs/00-existing-site-content.md` for **Mercy Welfare Trust** (UK Registered Charity No. 1147907).
> **Non-Negotiable Privacy, Domain & Contact Rules:**
>
> - **Zero UK Street Addresses or Postcodes:** Never publish or hardcode any UK street address or UK postcode in Next.js pages, components, metadata, structured data, headless CMS/Markdown files, Google Drive assets, or repository specs/tests.
> - **Canonical Domain:** Use `mercywelfaretrust.com` (`https://mercywelfaretrust.com`) as the canonical domain for public web links, metadata, canonicals, sitemaps, structured data, and redirects.
> - **Public Contact Email Only:** Use `info@mercywelfaretrust.com` as the sole public contact email address across the application.

## 1. Platform Baseline & Rendering Strategy

- **Framework & Runtime:** Next.js App Router on the Next.js 16 LTS release line with React and Node.js LTS, enforcing strict privacy and domain guardrails in CI alongside CSpell and workflow checks.
- **Rendering Model:**
  - **Static / Cached Content Pages:** Informational, policy, giving-guide, fund, and archive pages (`/`, `/about-us`, `/our-projects`, `/zakat`, `/sadaqah`, `/fidiyah`, `/ahlul-bayth-fund`, `/kaffarah`, `/lillah`, `/100-donation-policy`, `/privacy-policy`, `/donate`, `/bank-transfer`, `/gift-aid-form`, `/counselling-and-psychotherapy`, and `/product/*` / `/product-category/*` equivalents) render as static or cached server components with on-demand revalidation when campaign content or CMS records publish.
  - **Dynamic / Interactive Boundaries:** Donation basket/selection state, contact form validation/submission, and Gift Aid declaration flows isolate client interactivity inside focused Client Components (`'use client'`) or server-validated endpoints/actions so static routes remain fast, accessible, and cacheable.
- **Contact submission (implemented):** the site stays a static export on Cloudflare Pages. The contact form posts to a Cloudflare Pages Function, `functions/api/contact.ts` (`POST /api/contact`), which validates server-side and sends an internal email to `CONTACT_TO_EMAIL` through the Gmail API of the charity's Google Workspace (HTTPS, send-only OAuth token; decided 2026-12-01). Settings: `CONTACT_TO_EMAIL`, `CONTACT_FROM_EMAIL`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` (see `.env.example` and `docs/GMAIL-SETUP.md`). (Next.js route handlers and Server Actions cannot run in a static export; the Gmail API is used instead of SMTP because it needs no SMTP client on Cloudflare's runtime and its token cannot read the mailbox.)
- **Image & Asset Policy:** Configure `next.image` with explicit `qualities` and `localPatterns` (if query strings are used) and avoid unverified remote image hosts by keeping assets local or explicitly allow-listed after privacy and optimization checks.
- **Charity Logo:** The logo is stored locally at `public/images/mwt-logo.png` and served at `/images/mwt-logo.png` (originally from `https://mercywelfaretrust.com/wp-content/uploads/2025/05/MWT-1.png`; never hotlink the WordPress copy). `SiteHeader` and `SiteFooter` render it with `next/image` (`src="/images/mwt-logo.png"`, alt text `Mercy Welfare Trust logo`, explicit `width`/`height`); Organization/NGO JSON-LD uses the absolute URL `https://mercywelfaretrust.com/images/mwt-logo.png`.

## 2. Role Workflows & Editorial Operations

### CEO (Non-Technical Approver & Seasonal Lead)

- **Seasonal & Operational Updates:** Supports high-visibility seasonal updates (such as Ramadan and Qurbani campaigns) and operational announcements without requiring command-line or code changes by the CEO.
- **Preview-Before-Publish Gate:** Every proposed change or campaign draft generates a shareable preview URL so the CEO can review layout, copy, fund details, and mobile/desktop presentation before production release.
- **Approval Sign-Off:** Production publication occurs only after preview review and approval by the CEO (or designated approver), keeping live charity messaging and seasonal schedules controlled.

### Treasurer (Multi-Channel Donation Reconciliation & Reporting)

- **Canonical Fund Mapping:** Every fund and campaign uses a standardized canonical fund slug/code aligned with `specs/00-existing-site-content.md` and the donation catalogue (`Ahlul Bayth Fund`, `Education Fund`, `Fidya`, `General Donation`, `Interest Money`, `Kaffarah`, `Lillah`, `Madinah Project`, `Orphans / Needy Children Fund`, `Qurbani – 1 Part Cow`, `Qurbani – Goat / Sheep`, `Ramadan 2026`, `Sadaqah`, `Zakat`) so website orders, bank transfer references, JustGiving, and MuslimGiving campaigns map consistently.
- **Multi-Channel Reporting:** Supports exporting structured reconciliation data (such as CSV reports for Microsoft 365 Excel / Google Sheets workflows) broken down by canonical fund, giving channel (website checkout, bank transfer, JustGiving, MuslimGiving), and reporting period.
- **PII & Gift Aid Separation:** Donor financial reconciliation and HMRC Gift Aid records stay in restricted, access-controlled accounting/reporting flows—never exposed in public pages, static builds, CI/PR logs, or analytics events.

### IT Director (GitHub, AI-First SDD & Infrastructure)

- **Spec-Driven AI Generation:** Maintain `specs/` as the authoritative contract so AI coding agents generate Next.js App Router pages, metadata, JSON-LD, and tests that satisfy CI privacy, CSpell, and build verification.
- **DNS & Hosting:** Manage `mercywelfaretrust.com` DNS records in IONOS while hosting the Next.js App Router application on a platform supporting automatic preview deployments per branch/pull request and fast production delivery.
- **Google for Nonprofits & Microsoft 365:** Keep public contact routing on `info@mercywelfaretrust.com` via Google for Nonprofits, use Google Drive for shared campaign media intake, and leverage Microsoft 365 for Nonprofits / Google Workspace for internal staff and volunteer collaboration.

### Volunteers (AI Markdown Drafts + Google Drive Media Pipeline)

- **AI-Assisted Campaign Markdown:** Volunteers use a standardized Markdown (`.md`) campaign template (frontmatter for title, slug, fund category, dates, summary, call-to-action, and SEO metadata plus structured body sections) with an AI drafting prompt to create consistent campaign files.
- **Google Drive Media Workflow:** Volunteers upload campaign photos to a structured Google Drive folder hierarchy (such as `Campaigns/<slug>/`) with descriptive filenames/alt-text notes. Sync/build tooling pulls approved images, validates privacy rules, and optimizes assets for `next/image`.
- **Collaborative Preview & Review:** Campaign `.md` drafts and Google Drive media trigger a preview deployment where volunteers, the Treasurer (to confirm fund codes), and the CEO can inspect the rendered page before merging to production.

## 3. Information Architecture, SEO & Route Map

### Primary Navigation & Core Routes

- `/` — Homepage ("Helping Humanity" tagline, charity overview since 2011, giving channels summary, featured campaigns/funds including Ahlul Bayt / Ahlul Bayth Fund, Counselling and Psychotherapy, and 100% Zakat & Sadaqah guarantee, community testimonials (anonymised; consent `[TBD]`), contact inquiry section, and footer with `© 2026 Mercy Welfare Trust UK Registered Charity: 1147907`, `mercywelfaretrust.com`, and `info@mercywelfaretrust.com`).
- `/about-us` — Mission, grassroots partnerships, humanitarian & development focus areas, and UK Registered Charity No. 1147907 identity.
- `/our-projects` — Overview of active campaigns, funds, and regional initiatives.
- `/contact-us` — Public inquiry route using `info@mercywelfaretrust.com` and `mercywelfaretrust.com` with an accessible contact form (avoiding static UK street addresses/postcodes).

### Giving Channels & Gift Aid Routes

- `/donate` — Primary giving hub and donation catalogue/directory supporting filtering/sorting across funds (`Ahlul Bayth Fund`, `Education Fund`, `Fidya`, `General Donation`, `Interest Money`, `Kaffarah`, `Lillah`, `Madinah Project`, `Orphans / Needy Children Fund`, `Qurbani – 1 Part Cow`, `Qurbani – Goat / Sheep`, `Ramadan 2026`, `Sadaqah`, `Zakat`), PayPal and bank transfer links, and clear disclosure of how donations support charitable work.
- `/bank-transfer` — Santander UK Plc bank transfer / standing order instructions (`Mercy Welfare Trust`, sort code `09-01-28`, account `94984715`, project payment reference guidance, receipt request via `info@mercywelfaretrust.com`, and Gift Aid overview).
- `/gift-aid-form` — UK taxpayer Gift Aid declaration flow explaining the 25p per £1 reclaim, 4-year lookback and ongoing consent rules, taxpayer/address fields required for HMRC compliance (collected securely for HMRC verification and never hardcoded or publicly displayed on static pages), cancellation/change obligations, and higher/additional-rate tax relief guidance.

### Giving Categories, Funds & Programme Routes

- `/zakat` — _Fardh_ obligation, 2.5% rate, lunar-year and _nisab_ guidance (gold/silver standards and historical March 2022 silver benchmark note), spiritual/social themes, and Qur'anic/Hadith references.
- `/sadaqah` — Voluntary charity guidance, Qur'anic verses, and historical companion accounts.
- `/fidiyah` — Ramadan compensatory charity eligibility, two-meals-per-day rule, and normalized rate verification note (reconciling `/fidiyah` text vs. `/donate-2` and product naming during content normalization).
- `/ahlul-bayth-fund` — Dedicated fund for Syed families (who cannot receive Zakat or regular Sadaqah), standing order reference `"Ahlul Bayth Fund"`, regional support context (including Pakistan, India, and Algeria), and featured cases from Azad Kashmir.
- `/kaffarah` — Atonement rules for breaking a Ramadan fast without a valid excuse, Hanafi sequence notes, and fund/product reference.
- `/lillah` — Voluntary _Li-llah_ giving across mosques, education, orphanages/schools, healthcare/water, poverty relief, and _Sadaqah Jariyah_.
- `/counselling-and-psychotherapy` — Mental and emotional well-being support overview (stress, anxiety, depression, grief, trauma).
- `/product/[slug]` & `/product-category/[category]` — Canonical App Router equivalents for crawled product and category pages (including `madinah-project`, `ramadan-2026`, `education-fund`, `general-donation`, `interest-money`, `orphans-needy-children-fund`, `1-part-cow`, `goat-sheep`, `sadaqah`, `zakat`, `ahlul-bayth-fund`, `fidya-6-day`, `kaffarah-6-day`, and `lillah`).

### Policy, Canonical & Redirect Routes

- `/100-donation-policy` — 100% beneficiary allocation guarantee, general fund / Gift Aid admin funding, and excess-fund reallocation policy.
- `/privacy-policy` — Canonical privacy policy covering data collection, PayPal and HMRC disclosures, storage/processor notes, 4-year Gift Aid retention, user rights, `mercywelfaretrust.com`, and `info@mercywelfaretrust.com` contact point.
- **Canonical Redirects (`308`):** Permanently redirect legacy and duplicate paths (`/privacy-policy-2`, `/contact-us/privacy-policy` -> `/privacy-policy`, `/donate-2` -> `/donate`) onto `https://mercywelfaretrust.com/...` and handle legacy WordPress query parameters (`?p=...`, `?kubio-preview=...`) with explicit `https://mercywelfaretrust.com` canonical URLs or redirects so indexation and ad landing pages never split authority.

### Technical SEO Architecture

- **Metadata & Canonicals:** Set `metadataBase` to `new URL("https://mercywelfaretrust.com")` and define a title template in `app/layout.tsx`, and export route-specific metadata via `generateMetadata` on content and dynamic routes with unique titles, meta descriptions, Open Graph URLs, and explicit `alternates.canonical` URLs under `https://mercywelfaretrust.com`.
- **Sitemap & Robots:** Implement `app/sitemap.ts` (generating canonical `https://mercywelfaretrust.com/...` URLs and `lastModified` dates from static routes and campaign/CMS records) and `app/robots.ts` (allowing public pages, pointing to `https://mercywelfaretrust.com/sitemap.xml`, and setting `noindex` / disallow rules on internal or preview paths).
- **Structured Data (JSON-LD):** Render server-side JSON-LD `<script type="application/ld+json">` nodes (escaping `<` as `\u003c`) for `NGO` / `Organization` (Mercy Welfare Trust, UK Registered Charity No. 1147907, `url: "https://mercywelfaretrust.com"`, `email: "info@mercywelfaretrust.com"`, `logo: "https://mercywelfaretrust.com/images/mwt-logo.png"`—with no UK street address or postcode) and `BreadcrumbList` on subpages using `https://mercywelfaretrust.com` URLs, matching visible page content.

## 4. Google Ad Grants Landing Page & Conversion Tracking Requirements

- **Landing Page Quality & Mission Alignment:**
  - Every Google Ad Grants ad destination must resolve under `https://mercywelfaretrust.com` to a fast, mobile-friendly, indexable page (`200` status, no `noindex`, no login wall, no broken links) directly matching the ad's message and keyword intent.
  - Provide substantial, original mission and programme copy on dedicated pages (`/zakat`, `/sadaqah`, `/fidiyah`, `/lillah`, `/ahlul-bayth-fund`, `/counselling-and-psychotherapy`, `/our-projects`, `/donate`) rather than thin placeholder or duplicate pages.
  - Clearly state how funds support charitable activities and include a clear link to `/100-donation-policy` and `/privacy-policy`.
- **Conversion Tracking & Analytics:**
  - Support consent-aware Google Analytics 4 (GA4) and Google Ads conversion tracking via server/client configuration so meaningful actions can be measured and imported into Google Ads:
    - Completed donation / checkout confirmation (e.g., `https://mercywelfaretrust.com/donate/thank-you` or verified donation confirmation event).
    - Completed Gift Aid declaration submission.
    - Submitted contact or support inquiry (`info@mercywelfaretrust.com` inquiry flow).
  - Gate analytics/ad tags behind user consent controls consistent with `/privacy-policy` and avoid sending PII (names, emails, Gift Aid addresses) or UK street addresses/postcodes in analytics event parameters.

### Implemented additions (2026-12-01)
- **Editor-managed pages:** `app/[slug]/page.tsx` renders each published `content/pages/<slug>.md`, edited by staff in the Decap CMS editor at `/admin/` (GitHub sign-in through the Pages Functions `functions/api/auth.ts` and `functions/api/callback.ts`). Every edit is a pull request. See `06-content-model.md` §4a and `docs/EDITING.md`.
- **Images:** build-time WebP variants (`scripts/build-images.mjs`, widths in `lib/images/sizes.json`) served through a custom `next/image` loader (`lib/images/loader.ts`), because the static export cannot optimise images at request time.
- **Security headers:** `public/_headers` (see §6).
- **Production:** the workflow `deploy-production.yml` deploys `main` to the production Pages project once `PRODUCTION_DEPLOY_ENABLED=true`; switching mercywelfaretrust.com DNS (IONOS) to it is a manual step `[TBD]`.

## 5. Directory & Module Structure

```text
app/
├── layout.tsx                        # Root layout, fonts, metadataBase (mercywelfaretrust.com), JSON-LD, header & footer
├── globals.css                       # Design tokens & base styles
├── sitemap.ts                        # Dynamic XML sitemap on mercywelfaretrust.com
├── robots.ts                         # Robots rules & mercywelfaretrust.com sitemap declaration
├── page.tsx                          # Homepage
├── about-us/page.tsx
├── our-projects/page.tsx
├── contact-us/page.tsx
├── privacy-policy/page.tsx
├── 100-donation-policy/page.tsx
├── bank-transfer/page.tsx
├── gift-aid-form/page.tsx
├── donate/
│   ├── page.tsx
│   └── thank-you/page.tsx
├── zakat/page.tsx
├── sadaqah/page.tsx
├── fidiyah/page.tsx
├── ahlul-bayth-fund/page.tsx
├── kaffarah/page.tsx
├── lillah/page.tsx
├── counselling-and-psychotherapy/page.tsx
├── product/[slug]/page.tsx
└── product-category/[category]/page.tsx
components/
├── layout/
│   ├── SiteHeader.tsx                # Logo (next/image, /images/mwt-logo.png) linking to /, primary navigation
│   └── SiteFooter.tsx                # Logo, charity registration, mercywelfaretrust.com, info@mercywelfaretrust.com, policy links
├── seo/
│   └── JsonLd.tsx                    # Safe server JSON-LD emitter for Organization/NGO & breadcrumbs
├── donation/
│   ├── FundCard.tsx
│   ├── DonationCatalog.tsx           # Client sorting, pagination & basket controls
│   └── GiftAidForm.tsx               # Client form state & validation
└── forms/
    └── ContactForm.tsx               # Client contact inquiry form (info@mercywelfaretrust.com flow)
content/
└── campaigns/                        # Volunteer-drafted campaign Markdown files
lib/
├── cms/
│   └── client.ts                     # Content/CMS loader, draft preview & cache tags
├── media/
│   └── drive-sync.ts                 # Google Drive campaign media ingestion & optimization helper
├── finance/
│   └── reconciliation.ts             # Canonical fund mapping & multi-channel export helpers
├── content/
│   └── catalog.ts                    # Normalized content & fund/product definitions from specs/00
├── seo/
│   └── metadata.ts                   # Shared metadata & mercywelfaretrust.com canonical URL builders
└── privacy/
    └── guardrails.ts                 # Shared UK postcode, street-address & domain/email detection helpers
public/
└── images/
    └── mwt-logo.png                  # Charity logo, served at /images/mwt-logo.png (header/footer, JSON-LD logo)

## 6. Privacy, Security & Compliance Guardrails
- **Address & Postcode Prohibition:** Enforce automated checks across `app/`, `components/`, `content/`, `lib/`, `specs/`, `tests/`, and Google Drive/CMS media ingestion to block UK postcodes and numbered street/gardens/road address strings so no UK office or residential address is ever published in the codebase or rendered pages.
- **Single Public Contact Email:** Standardize public contact links and copy on `mailto:info@mercywelfaretrust.com` and `info@mercywelfaretrust.com`.
- **Form, Reconciliation, Analytics & Payment Boundaries:**
  - Never log raw donor, reconciliation, or inquiry personal data (names, emails, phone numbers, Gift Aid addresses) to build logs, client bundles, analytics parameters, or PR/CI reports.
  - Keep PayPal checkout, external fundraising reconciliation (JustGiving, MuslimGiving, bank transfers), and HMRC Gift Aid handling isolated to appropriate flows with clear consent and privacy notices matching `/privacy-policy` and `/gift-aid-form`.
- **HTTP Security Headers (implemented in `public/_headers`):** Configure baseline security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and a Content Security Policy compatible with `info@mercywelfaretrust.com`, consent-gated analytics/ads, and approved donation endpoints) in `next.config.*`.
```
