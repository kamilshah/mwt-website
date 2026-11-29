# Site Architecture Specification: mercywelfaretrust.com (Next.js)

> Architectural specification derived from `specs/00-existing-site-content.md` for **Mercy Welfare Trust** (UK Registered Charity No. 1147907).
> **Non-Negotiable Privacy & Contact Rules:**
>
> - **Zero UK Street Addresses or Postcodes:** Never publish or hardcode any UK street address or UK postcode in Next.js pages, components, metadata, structured data, or repository specs/tests.
> - **Public Contact Email Only:** Use `info@mercywelfaretrust.com` as the sole public contact email address across the application.

## 1. Platform Baseline & Rendering Strategy

- **Framework & Runtime:** Next.js App Router on the Next.js 16 LTS release line with React and Node.js LTS, enforcing strict privacy guardrails in CI alongside CSpell and workflow checks.
- **Rendering Model:**
  - **Static / Cached Content Pages:** Informational, policy, giving-guide, and archive pages (`/`, `/about-us`, `/our-projects`, `/zakat`, `/sadaqah`, `/fidiyah`, `/ahlul-bayth-fund`, `/kaffarah`, `/lillah`, `/100-donation-policy`, `/privacy-policy-2`, `/contact-us/privacy-policy`, `/donate`, `/donate-2`, `/bank-transfer`, `/gift-aid-form`, `/counselling-and-psychotherapy`, and `/product/*` / `/product-category/*` equivalents) render as static or cached server components where possible.
  - **Dynamic / Interactive Boundaries:** Donation basket/selection state, contact form validation/submission, and Gift Aid declaration flows isolate client interactivity inside focused Client Components (`'use client'`) or server-validated endpoints/actions so static routes remain fast and cacheable.
- **Image & Asset Policy:** Configure `next/image` with explicit `qualities` and `localPatterns` (if query strings are used) and avoid unverified remote image hosts by keeping assets local or explicitly allow-listed.

## 2. Information Architecture & Route Map

### Primary Navigation & Core Routes

- `/` — Homepage ("Helping Humanity" tagline, charity overview since 2011, giving channels summary, featured campaigns/funds including Ahlul Bayt / Ahlul Bayth Fund, Counselling and Psychotherapy, and 100% Zakat & Sadaqah guarantee, community testimonials from Abdoulie and Aminah, contact inquiry section, and footer with `© 2026 Mercy Welfare Trust UK Registered Charity: 1147907` and `info@mercywelfaretrust.com`).
- `/about-us` — Mission, grassroots partnerships, humanitarian & development focus areas, and UK Registered Charity No. 1147907 identity.
- `/our-projects` — Overview of active campaigns, funds, and regional initiatives.
- `/contact-us` — Public inquiry route using `info@mercywelfaretrust.com` and an accessible contact form (avoiding static UK street addresses/postcodes).

### Giving Channels & Gift Aid Routes

- `/donate` — Overview of online giving via PayPal and bank transfer / standing order options.
- `/donate-2` — Paginated donation catalogue/directory supporting filtering/sorting and linking to individual fund/product routes (`Ahlul Bayth Fund`, `Education Fund`, `Fidya`, `General Donation`, `Interest Money`, `Kaffarah`, `Lillah`, `Madinah Project`, `Orphans / Needy Children Fund`, `Qurbani – 1 Part Cow`, `Qurbani – Goat / Sheep`, `Ramadan 2026`, `Sadaqah`, `Zakat`).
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
- `/product/[slug]` & `/product-category/[category]` — Canonical App Router equivalents for crawled product and category pages (including `madinah-project`, `ramadan-2026`, `education-fund`, `general-donation`, `interest-money`, `orphans-needy-children-fund`, `1-part-cow`, `goat-sheep`, `sadaqah`, `zakat`, `ahlul-bayth-fund`, `fidya-6-day`, `kaffarah-6-day`, and `lillah`), plus redirect/canonical rules for legacy query-string (`?p=...`, `?kubio-preview=...`) URLs.

### Policy & Legal Routes

- `/100-donation-policy` — 100% beneficiary allocation guarantee, general fund / Gift Aid admin funding, and excess-fund reallocation policy.
- `/privacy-policy-2` (and `/contact-us/privacy-policy`) — Data collection, PayPal and HMRC disclosures, storage/processor notes, 4-year Gift Aid retention, user rights, and `info@mercywelfaretrust.com` contact point.

## 3. Directory & Module Structure

```text
app/
├── layout.tsx                        # Root layout, fonts, metadata, header & footer
├── globals.css                       # Design tokens & base styles
├── page.tsx                          # Homepage
├── about-us/page.tsx
├── our-projects/page.tsx
├── contact-us/
│   ├── page.tsx
│   └── privacy-policy/page.tsx
├── privacy-policy-2/page.tsx
├── 100-donation-policy/page.tsx
├── bank-transfer/page.tsx
├── gift-aid-form/page.tsx
├── donate/page.tsx
├── donate-2/page.tsx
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
│   ├── SiteHeader.tsx                # Primary navigation links
│   └── SiteFooter.tsx                # Charity registration, info@mercywelfaretrust.com, policy links
├── donation/
│   ├── FundCard.tsx
│   ├── DonationCatalog.tsx           # Client sorting, pagination & basket controls
│   └── GiftAidForm.tsx               # Client form state & validation
└── forms/
    └── ContactForm.tsx               # Client contact inquiry form (info@mercywelfaretrust.com flow)
lib/
├── content/
│   └── catalog.ts                    # Normalized content & fund/product definitions from specs/00
└── privacy/
    └── guardrails.ts                 # Shared UK postcode & street-address detection helpers

## 4. Privacy, Security & Compliance Guardrails
- **Address & Postcode Prohibition:** Enforce automated checks across `app/`, `components/`, `lib/`, `specs/`, and `tests/` to block UK postcodes and numbered street/gardens/road address strings so no UK office or residential address is ever published in the codebase.
- **Single Public Contact Email:** Standardize public contact links and copy on `mailto:info@mercywelfaretrust.com` and `info@mercywelfaretrust.com`.
- **Form & Payment Boundaries:**
  - Never log raw donor or inquiry personal data (names, emails, phone numbers, Gift Aid addresses) to build logs, client bundles, or PR/CI reports.
  - Keep PayPal checkout and HMRC Gift Aid handling isolated to dedicated donation/Gift Aid flows with clear consent and privacy notices matching `/privacy-policy-2` and `/gift-aid-form`.
- **HTTP Security Headers:** Configure baseline security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and a Content Security Policy compatible with `info@mercywelfaretrust.com` and approved donation endpoints) in `next.config.*`.
```
