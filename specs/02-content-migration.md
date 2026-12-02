# Content Migration

| Field | Value |
|---|---|
| Status | Draft |
| Owner | IT Director |
| Reviewers | CEO, scholarly reviewer |
| Version | 0.2 |
| Last updated | 2026-12-01 |
| Depends on | constitution, 00-existing-site-content, crawled-site |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Scope and method
How crawled content becomes final copy. Source files: `00-existing-site-content.md`, `crawled-site.md` (74 pages).

## 2. URL disposition map
Legacy WordPress issues to keep out of the new app: the new site never links to, generates or canonicalises any of these URLs; old inbound links are redirected (mechanism in `08-seo-redirects-analytics.md` §2).

| Old URL | Action (keep / redirect 308 / drop) | New route | Content status | Reviewer |
|---|---|---|---|---|
| `/donate-2` | redirect 308 (legacy duplicate) | `/donate` | | |
| `/privacy-policy-2` | redirect 308 (legacy duplicate) | `/privacy-policy` | | |
| `/contact-us/privacy-policy` | redirect 308 (legacy duplicate) | `/privacy-policy` | | |
| `/?p=NNN` (≈30 URLs) | triage each: redirect 308 to its new route, or drop (410/404) | per URL | | |
| `*?kubio-preview=*` | redirect 308 to the same path without the parameter (legacy page-builder preview) | clean URL | | |
| `/product/1-part-cow`, `/product/goat-sheep`, `/product-category/qurbani` | drop (Qurbani removed); redirect 308 to `/donate` | `/donate` | | |
| `/product/ramadan-2026` | redirect 308 | `/product/ramadan-2027` | | |
| `/bank-transfer` | keep | `/bank-transfer` (app page) | old wording; bank details published (constitution decision 2026-12-01) | Treasurer |
| `/our-projects` | keep | `/our-projects` (app page) | lists every fund except Zakat and Sadaqah (old "Projects" category) | CEO |
| `/zakat`, `/sadaqah`, `/fidiyah`, `/kaffarah`, `/lillah` | keep | same URL (content pages) | old wording verbatim, formatting only, with the §4 nisab and Fidyah corrections | scholarly reviewer (PR approval) |
| `/ahlul-bayth-fund` | keep (draft) | same URL once published | old wording verbatim; names four beneficiaries, so publishing needs their consent reference (R6) | CEO |
| `/product-category/projects`, `/product-category/donation` | redirect 308 | `/our-projects`, `/donate` | | |

## 3. Page content template (repeat per page)
### Page: `[route]`
- **Purpose / audience:**
- **Title (≤60 chars):**
- **Meta description (≤155 chars):**
- **H1:**
- **Final body copy:** (paste or link to `content/…`)
- **Sources/citations needing verification:**
- **Images (path, alt text, consent):**
- **CTAs and links:**
- **Open questions:**

## 4. Facts requiring normalisation
| Item | Conflict | Decision | Date |
|---|---|---|---|
| Fidyah rate | £6/day vs £7/day | **£7 per day (£210 for 30 days).** Replace the £6/£180 text on `/fidiyah`. | 2026-12-01 |
| Nisab figure | dated March 2022 (≈£379.66) | **Silver nisab 612.36g of silver ≈ £651.55 as of 30 Nov 2026 (≈£1.064/g).** Show the weight as the rule and the £ value with its "as of" date; refresh the £ value monthly from the current silver price (T-050, see `09-editorial-and-delivery.md` §3). Do not publish the March 2022 figure. Gold standard (87.48g) unchanged. | 2026-12-01 |
| Ramadan 2026 / Qurbani | seasonal, out of stock | **Remove both Qurbani items. Rename Ramadan 2026 to Ramadan 2027** (slug `ramadan-2027`); parcel contents carry over unless the CEO changes them. | 2026-12-01 |

## 5. Content to remove or rewrite
- Qurbani products and the Qurbani category (removed from the catalogue).
- `/fidiyah` £6/£180 rate text (replace with £7/£210).
- Zakat page March 2022 nisab £ figure (replace per §4).
- Legacy hosting/processor wording in the old privacy policy (replace with the draft below once processors are confirmed).

## 5b. Core pages (REQ-CORE-INFO-001)

### Page: `/about-us` (alias `/about` redirects 308)
- **H1:** About us; tagline "Serving the needy since 2011"
- **Sources:** `00-existing-site-content.md` §1 (registration since 2011, mission, grassroots partnerships and local volunteers, 100% Donation Policy) and the PO copy direction for REQ-CORE-INFO-001.
- **Sections:** Our story (UK Registered Charity No. 1147907, active since 2011; food distribution, healthcare, education and emergency relief; short-term aid with sustainable development) · How we deliver (local organisations, community leaders and volunteers; mobile medical clinics, meals, classrooms, vocational training, clean water, shelter, disaster response and families displaced by conflict) · Transparency (100% of donations to the chosen cause; admin costs met by the general fund and Gift Aid; links to `/100-donation-policy/` and `/gift-aid-form/`) · Get in touch (contact email, contact form, website).
- **Not included:** countries, beneficiary stories, or testimonials with names (the two old-site quotes are shown anonymously on the home page: CEO, 2026-12-02), any figures not in the specs.

### Page: `/contact-us` (alias `/contact` redirects 308)
- Contact form fields: Title (optional), Name, Email address, Subject, Message and a simple check ("What is twenty five plus three?", from the old site). No phone, address, city, postcode or country fields.
- Validation runs in the browser with accessible errors (error summary plus messages on each field), and again on the server (`functions/api/contact.ts`, shared rules in `lib/contact/validate.ts`). A valid form is posted to `/api/contact`, which sends an internal email to info@mercywelfaretrust.com (via `CONTACT_TO_EMAIL`) using the HTML template in `lib/contact/emailTemplate.ts` (every field HTML-escaped, plain-text alternative, visitor as reply-to). Nothing is stored, and logs contain status codes only. If sending fails, the page offers the public email address.

## 5a. Policy page drafts (CEO + Trustees approval required before publishing)

Implemented as `app/100-donation-policy/page.tsx` and `app/privacy-policy/page.tsx` from the drafts below. Unconfirmed parts render visibly as "[… to be confirmed]" (`components/Tbd.tsx`) and must be resolved before production.

### Page: `/100-donation-policy`
- **H1:** 100% Donation Policy
- **Draft body:** Mercy Welfare Trust (UK Registered Charity No. 1147907) delivers 100% of your donation to the cause you choose, with no deductions. Our low administration costs are met from our general fund and from Gift Aid reclaimed from HMRC. If a campaign raises more than it needs, we reserve the right to use the excess where it is most needed. Questions: info@mercywelfaretrust.com.
- **Links:** `/donate`, `/gift-aid-form`, `/privacy-policy`.

### Page: `/privacy-policy`
- **H1:** Privacy Policy
- **Draft body:**
  - **Who we are:** Mercy Welfare Trust, UK Registered Charity No. 1147907, https://mercywelfaretrust.com. Contact for data requests, complaints and queries: info@mercywelfaretrust.com.
  - **What we collect:** the contact form sends title, name, email address, subject and message to our inbox through our email provider (`[TBD]`) so we can reply; the website does not store or log them. We use the details people send us (for example name, email address and, for Gift Aid only, home address) to reply, process donations and claim Gift Aid. Technical data such as IP address, pages visited and cookies: `[TBD]`.
  - **Who we share it with:** our payment provider, to process your payment (`[TBD: provider, deferred]`); HMRC, the minimum needed to claim Gift Aid. We do not sell your data.
  - **Analytics:** only with your consent; no personal details are sent to analytics (`[TBD: analytics setup, deferred]`).
  - **Where it is stored:** `[TBD: hosting, form and Gift Aid storage processors]`.
  - **How long:** Gift Aid records are kept for 4 years from your last donation; other enquiries `[TBD]`.
  - **Your rights:** to access, correct or delete your data, or complain, email info@mercywelfaretrust.com.
- **Open questions:** processors and storage locations; retention for non-Gift Aid data; cookie list.

Gift Aid wording lives in `05-gift-aid.md`.
## 6. Sign-off checklist
- [ ] Copy proofread (CSpell passes)
- [ ] Religious content reviewed
- [ ] No addresses/postcodes
- [ ] Links verified
