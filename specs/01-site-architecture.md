# Site Architecture Specification: mercywelfaretrust.com (Next.js)

> Architectural specification derived from `specs/00-existing-site-content.md` for **Mercy Welfare Trust** (UK Registered Charity No. 1147907).
> **Non-Negotiable Privacy, Domain & Contact Rules:**
>
> - **Zero UK Street Addresses or Postcodes:** Never publish or hardcode any UK street address or UK postcode in Next.js pages, components, metadata, structured data, headless CMS/Markdown files, Google Drive assets, or repository specs/tests.
> - **Canonical Domain:** Use `mercywelfaretrust.com` (`https://mercywelfaretrust.com`) as the canonical domain for public web links, metadata, canonicals, sitemaps, structured data, and redirects.
> - **Public Contact Email Only:** Use `info@mercywelfaretrust.com` as the sole public contact email address across the application.

## 1. Platform Baseline & Rendering Strategy

- **Framework & Runtime:** Next.js App Router (16 LTS line), React 19, TypeScript strict, Node.js 22.18 or later (`package.json` `engines`; CI uses the latest 22.x). Why 22.18: `npm test` runs Node tests that import `.ts` files directly, and type stripping is enabled by default from v22.18.0 (<https://nodejs.org/api/typescript.html>, history, read 2026-12-05). JSON imports with `with { type: 'json' }` are stable from v22.12.0 (<https://nodejs.org/api/esm.html>), so 22.18 covers both. CI enforces lint, types, tests, CSpell, the privacy scan, image and content checks, and spec lint (`scripts/spec-lint.mjs`).
- **Rendering model (as built):** a **static export** (`output: 'export'`, `trailingSlash: true`); every page is pre-rendered HTML at build time and served by Cloudflare Pages. There is no request-time rendering or on-demand revalidation: content changes publish by merging a pull request, which rebuilds the site.
- **Client components** are limited to the fund catalogue (search, filter, sort), the calculators, the contact form (with Turnstile), the basket and checkout, and, in the header, the navigation (`components/layout/SiteNav.tsx`) and the "Basket (N)" link (`components/donation/BasketLink.tsx`, T-095; shown on every page while the basket has something in it).
- **Server-side code** runs as **Cloudflare Pages Functions** in `functions/` (Next.js route handlers and Server Actions cannot run in a static export):
  - `functions/api/contact.ts` (`POST /api/contact`): validates, sends the internal email through the Gmail API of the charity's Google Workspace (send-only OAuth token; `docs/GMAIL-SETUP.md`), and optionally sends the visitor a copy; the enquiry is stored nowhere else (#133) (`docs/QUERIES-SHEET-SETUP.md`). All optional parts are off until their settings exist.
  - `functions/api/gift-aid.ts` (`POST /api/gift-aid`, T-042): Turnstile required, validates, saves the declaration to the private Gift Aid Sheet, then emails the donor and the Gift Aid mailbox through the same Gmail API setup (`docs/GIFT-AID-SETUP.md`). Unavailable until every setting exists.
  - `functions/api/auth.ts` and `functions/api/callback.ts`: GitHub sign-in for the website editor at `/admin/` (Decap CMS).
  - Shared code used by functions lives in `lib/contact/`, `lib/giftaid/` and `lib/site.ts` and must use relative `.ts` imports (no `@/` alias) so Node can test it directly. `lib/site.ts` reads the charity's identity from `content/charity.json`, checked by `lib/tenant/config.ts` (T-070, `docs/TENANT-CONFIG.md`).
- **Google Workspace:** an Apps Script on a failure-events Sheet (`integrations/google-sheet/Code.gs`) counts form failures and sends alerts; it stores no enquiries (#133). A second Apps Script on the private Gift Aid Sheet (`integrations/google-sheet/GiftAid.gs`) stores declarations and flags records over 4 years for the Treasurer to review. A third, a separate project on its own restricted workflow Sheet in the same Workspace and organisation account (`integrations/google-sheet/Donations.gs`, T-086, not deployed), holds the donation workflow's PII-free work items (`docs/DONATION-WORKFLOW.md`).
- **Images:** local files only. `scripts/build-images.mjs` makes WebP variants (widths in `lib/images/sizes.json`) before each build; `lib/images/loader.ts` is the custom `next/image` loader. Fund photos live in `public/images/projects/`; editor uploads in `public/images/uploads/`.
- **Charity Logo:** stored at `public/images/mwt-logo.png`, served at `/images/mwt-logo.png` (originally `https://mercywelfaretrust.com/wp-content/uploads/2025/05/MWT-1.png`; never hotlink). Header and footer render it with `next/image` (alt `Mercy Welfare Trust logo`); Organization/NGO JSON-LD uses `https://mercywelfaretrust.com/images/mwt-logo.png`.
- **Hosting:** PR previews on the Cloudflare Pages project `mwt-website-preview` (deleted when the PR closes); production on the `mwt-website` project via `deploy-production.yml`, off until `PRODUCTION_DEPLOY_ENABLED=true`. DNS switch at IONOS: `[TBD]` (launch gate, `11` §5).

## 2. Role Workflows & Editorial Operations

### CEO (Non-Technical Approver & Seasonal Lead)

- **Seasonal & Operational Updates:** Supports high-visibility seasonal updates (such as the Ramadan appeal) and operational announcements without requiring command-line or code changes by the CEO.
- **Preview-Before-Publish Gate:** Every proposed change or campaign draft generates a shareable preview URL so the CEO can review layout, copy, fund details, and mobile/desktop presentation before production release.
- **Approval Sign-Off:** Production publication occurs only after preview review and approval by the CEO (or designated approver), keeping live charity messaging and seasonal schedules controlled.

### Treasurer (Multi-Channel Donation Reconciliation & Reporting)

- **Canonical Fund Mapping:** Every fund and campaign uses a standardized canonical fund slug/code aligned with `specs/00-existing-site-content.md` and the donation catalogue (the 13 funds in `content/funds.json`, listed in `04-donation-and-payments.md` §2) so website orders, bank transfer references, JustGiving, and MuslimGiving campaigns map consistently.
- **Multi-Channel Reporting (planned, `[TBD]`):** Supports exporting structured reconciliation data (such as CSV reports for Microsoft 365 Excel / Google Sheets workflows) broken down by canonical fund, giving channel (website checkout, bank transfer, JustGiving, MuslimGiving), and reporting period.
- **PII & Gift Aid Separation:** Donor financial reconciliation and HMRC Gift Aid records stay in restricted, access-controlled accounting/reporting flows—never exposed in public pages, static builds, CI/PR logs, or analytics events.

### IT Director (GitHub, AI-First SDD & Infrastructure)

- **Spec-Driven AI Generation:** Maintain `specs/` as the authoritative contract so AI coding agents generate Next.js App Router pages, metadata, JSON-LD, and tests that satisfy CI privacy, CSpell, and build verification.
- **DNS & Hosting:** Manage `mercywelfaretrust.com` DNS records in IONOS while hosting the Next.js App Router application on a platform supporting automatic preview deployments per branch/pull request and fast production delivery.
- **Google for Nonprofits & Microsoft 365:** Keep public contact routing on `info@mercywelfaretrust.com` via Google for Nonprofits, use Google Drive for shared campaign media intake, and leverage Microsoft 365 for Nonprofits / Google Workspace for internal staff and volunteer collaboration.

### Volunteers (AI Markdown Drafts + Google Drive Media Pipeline)

- **AI-Assisted Campaign Markdown (planned, not built):** Volunteers use a standardized Markdown (`.md`) campaign template (frontmatter for title, slug, fund category, dates, summary, call-to-action, and SEO metadata plus structured body sections) with an AI drafting prompt to create consistent campaign files.
- **Google Drive Media Workflow (planned, not built):** Volunteers upload campaign photos to a structured Google Drive folder hierarchy (such as `Campaigns/<slug>/`) with descriptive filenames/alt-text notes. Sync/build tooling pulls approved images, validates privacy rules, and optimizes assets for `next/image`.
- **Collaborative Preview & Review:** Campaign `.md` drafts and Google Drive media trigger a preview deployment where volunteers, the Treasurer (to confirm fund codes), and the CEO can inspect the rendered page before merging to production.

## 3. Information Architecture, SEO & Route Map

### Routes as built
| Route | Source | Notes |
|---|---|---|
| `/` | `app/page.tsx` | Hero, mission, featured projects, ways to give, contact band |
| `/about-us/` | `app/about-us/page.tsx` | Story since 2011, delivery, values, 100% commitment |
| `/our-projects/` | `app/our-projects/page.tsx` | Every fund except Zakat and Sadaqah (the old "Projects" category) |
| `/our-projects/past/` | `app/our-projects/past/page.tsx` | Completed work from `content/past-projects.json` (T-135, `02` §5d); linked from `/our-projects/`, no donation links |
| `/donate/` | `app/donate/page.tsx` | Fund catalogue (`components/donation/FundCatalog.tsx`), giving guides, bank transfer link, link to the basket (online payment is built and switched on for the sandbox trial only, T-109, REQ-PAY-001) |
| `/donate/basket/` | `app/donate/basket/page.tsx` | Basket and checkout form (`components/donation/Checkout.tsx`, T-051); `noindex`, not in the sitemap |
| `/product/<slug>/` | `app/product/[slug]/page.tsx` | One page per fund: Treasurer data from `content/funds.json`, summary, photos and description from `content/funds/<slug>.md` (T-037) |
| `/bank-transfer/` | `app/bank-transfer/page.tsx` | Santander account details (`lib/site.ts` `BANK_DETAILS`), Gift Aid section |
| `/gift-aid-form/` | `app/gift-aid-form/page.tsx` | Rules and estimator; online declaration form (`components/forms/GiftAidForm.tsx`, posting to `/api/gift-aid`) when `GIFTAID_FORM_ENABLED` is on, otherwise "coming soon" (T-042) |
| `/contact-us/` | `app/contact-us/page.tsx` | Contact form posting to `/api/contact` |
| `/100-donation-policy/`, `/privacy-policy/` | `app/100-donation-policy/page.tsx`, `app/privacy-policy/page.tsx` | Policy drafts from `02` §5a |
| `/<slug>/` | `app/[slug]/page.tsx` | Editor-managed pages in `content/pages/`: the giving guides (`/zakat/`, `/sadaqah/`, `/fidiyah/`, `/kaffarah/`, `/lillah/`, `/ahlul-bayth-fund/`) and `/counselling-and-psychotherapy/` |
| `/admin/` | `public/admin/` | Website editor (Decap CMS), `noindex` |
| `/sitemap.xml`, `/robots.txt` | `app/sitemap.ts`, `app/robots.ts` | |

Planned routes, not built: `/donate/thank-you/` (after checkout, `T-055`).

### Redirects
Legacy WordPress URLs are redirected by `public/_redirects` (Cloudflare), listed in `08` §2: duplicates (`/donate-2`, `/privacy-policy-2`), retired product slugs and category archives, short aliases (`/about`, `/contact`).

### Technical SEO Architecture

- **Metadata & Canonicals:** Set `metadataBase` to `new URL("https://mercywelfaretrust.com")` and define a title template in `app/layout.tsx`, and export route-specific metadata via `generateMetadata` on content and dynamic routes with unique titles, meta descriptions, Open Graph URLs, and explicit `alternates.canonical` URLs under `https://mercywelfaretrust.com`.
- **Sitemap & Robots:** Implement `app/sitemap.ts` (canonical `https://mercywelfaretrust.com/...` URLs for the app pages, every fund page and every published content page, from `lib/seo/routes.ts`) and `app/robots.ts` (allowing public pages, pointing to `https://mercywelfaretrust.com/sitemap.xml`, and setting `noindex` / disallow rules on internal or preview paths).
- **Structured Data (JSON-LD):** Render server-side JSON-LD `<script type="application/ld+json">` nodes (escaping `<` as `\u003c`) for `NGO` / `Organization` (Mercy Welfare Trust, UK Registered Charity No. 1147907, `url: "https://mercywelfaretrust.com"`, `email: "info@mercywelfaretrust.com"`, `logo: "https://mercywelfaretrust.com/images/mwt-logo.png"`—with no UK street address or postcode) and `BreadcrumbList` on subpages using `https://mercywelfaretrust.com` URLs, matching visible page content.

## 4. Google Ad Grants Landing Page & Conversion Tracking Requirements

- **Landing Page Quality & Mission Alignment:**
  - Every Google Ad Grants ad destination must resolve under `https://mercywelfaretrust.com` to a fast, mobile-friendly, indexable page (`200` status, no `noindex`, no login wall, no broken links) directly matching the ad's message and keyword intent.
  - Provide substantial, original mission and programme copy on dedicated pages (`/zakat`, `/sadaqah`, `/fidiyah`, `/lillah`, `/ahlul-bayth-fund`, `/counselling-and-psychotherapy`, `/our-projects`, `/donate`) rather than thin placeholder or duplicate pages.
  - Clearly state how funds support charitable activities and include a clear link to `/100-donation-policy` and `/privacy-policy`.
- **Conversion Tracking & Analytics (planned: GA4 with consent, `08` §6 and #182; the Google Ads **tag** and conversion tracking are deferred. The campaign tool, T-117 and T-119, is separate and adds nothing to the website: `03` REQ-ADS-001 and REQ-ADS-002):**
  - Support consent-aware Google Analytics 4 (GA4) and Google Ads conversion tracking via server/client configuration so meaningful actions can be measured and imported into Google Ads:
    - Completed donation / checkout confirmation (e.g., `https://mercywelfaretrust.com/donate/thank-you` or verified donation confirmation event).
    - Completed Gift Aid declaration submission.
    - Submitted contact or support inquiry (`info@mercywelfaretrust.com` inquiry flow).
  - Gate analytics/ad tags behind user consent controls consistent with `/privacy-policy` and avoid sending PII (names, emails, Gift Aid addresses) or UK street addresses/postcodes in analytics event parameters.

## 5. Directory & Module Structure (as built)

```text
app/
├── layout.tsx                        # Root layout: metadata, Organization JSON-LD, header, footer
├── globals.css                       # Design tokens (07 §2) and all styles
├── page.tsx                          # Home
├── [slug]/page.tsx                   # Editor-managed pages (content/pages)
├── product/[slug]/page.tsx           # Fund pages
├── about-us/page.tsx
├── our-projects/page.tsx
├── our-projects/past/page.tsx
├── donate/page.tsx
├── bank-transfer/page.tsx
├── gift-aid-form/page.tsx
├── contact-us/page.tsx
├── 100-donation-policy/page.tsx
├── privacy-policy/page.tsx
├── not-found.tsx
├── sitemap.ts
└── robots.ts
components/
├── layout/                           # SiteHeader, SiteNav (client), SiteFooter
├── donation/                         # FundCard, FundCatalog (client)
├── calculators/                      # GiftAidEstimator (client)
├── forms/                            # ContactForm, GiftAidForm, TurnstileWidget (client)
├── seo/JsonLd.tsx
├── illustrations/                    # Illustration (inline SVG scenes), PageBanner (T-048)
└── Tbd.tsx                           # "[To be confirmed]" marker
content/
├── funds.json                        # The 13 funds (04 §2): single source of truth
├── funds/                            # Optional long descriptions per fund (source recorded)
└── pages/                            # Editor-managed pages (06 §4a)
functions/
└── api/                              # Cloudflare Pages Functions: contact.ts, gift-aid.ts, auth.ts, callback.ts
integrations/
└── google-sheet/
    ├── Code.gs                       # Apps Script for failure events and alerts (T-035)
    ├── Donations.gs                  # Apps Script for the donation workflow Sheet: ledger (T-086; not deployed)
    └── GiftAid.gs                    # Apps Script for the Gift Aid Sheet (T-042)
lib/
├── content/                          # catalog.ts, pages.ts, fundCopy.ts, guides.ts, validatePage.ts
├── contact/                          # validate.ts, emailTemplate.ts, gmail.ts, sheet.ts, turnstile.ts (shared with functions)
├── giftaid/                          # declaration.ts, validate.ts, emailTemplate.ts, sheet.ts (shared with functions)
├── images/                           # loader.ts, sizes.json, dimensions.ts
├── seo/                              # metadata.ts, routes.ts
├── calculators.ts
├── illustrations.ts                  # Which illustration each page and fund uses (T-048)
└── site.ts                           # Domain, email, charity number, logo, bank details
public/
├── _headers                          # Security headers and CSP
├── _redirects                        # Legacy WordPress redirects
├── admin/                            # Website editor (Decap CMS)
└── images/                           # Logo, project photos, editor uploads
scripts/                              # Build, checks, CI helpers and AI agent tooling
tests/                                # unit/ (node:test), e2e/ (Playwright), guardrail tests
```

Planned modules, not built: campaign Markdown (`06` §2), Google Drive media sync, reconciliation exports (`04` §6).

## 6. Privacy, Security & Compliance Guardrails
- **Address & Postcode Prohibition:** the privacy scan (`scripts/privacy-scan.mjs`, rules in `scripts/lib/privacy-patterns.mjs`) checks source, content, specs, tests, integrations and the built site; `scripts/privacy-scan-diff.mjs` checks PR diffs.
- **Single Public Contact Email:** public contact links and copy use `info@mercywelfaretrust.com` only.
- **Form, Reconciliation, Analytics & Payment Boundaries:**
  - Never log raw donor, reconciliation, or inquiry personal data (names, emails, phone numbers, Gift Aid addresses) to build logs, client bundles, analytics parameters, or PR/CI reports. Functions log status codes only.
  - PayPal checkout is built and switched on for the sandbox trial only, T-109 (REQ-PAY-001). External fundraising reconciliation and HMRC Gift Aid handling are deferred. All of them stay isolated with consent and privacy notices matching `/privacy-policy` and `/gift-aid-form`.
- **HTTP Security Headers:** `public/_headers`: CSP (site and Cloudflare Turnstile only; separate policies for `/admin/` and, to allow PayPal, `/donate/basket/`: `09` §7), `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options: DENY`, HSTS, and `noindex` on `*.pages.dev` hosts.
