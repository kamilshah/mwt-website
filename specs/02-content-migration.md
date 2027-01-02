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
| `/blog` | redirect 308 (empty WordPress blog page with no posts; not in the sitemap, found 2026-12-05) | `/` | | Owner |
| `/?p=NNN` (≈30 URLs) | triage each: redirect 308 to its new route, or drop (410/404) | per URL | | |
| `*?kubio-preview=*` | redirect 308 to the same path without the parameter (legacy page-builder preview) | clean URL | | |
| `/product/1-part-cow`, `/product/goat-sheep`, `/product-category/qurbani` | drop (Qurbani removed); redirect 308 to `/donate` | `/donate` | | |
| `/product/ramadan-2026` | redirect 308 | `/product/ramadan-2027` | | |
| `/bank-transfer` | keep | `/bank-transfer` (app page) | old wording; bank details published (constitution decision 2026-12-01) | Treasurer |
| `/our-projects` | keep | `/our-projects` (app page) | lists every fund except Zakat and Sadaqah (old "Projects" category) | CEO |
| `/zakat`, `/sadaqah`, `/fidiyah`, `/kaffarah`, `/lillah` | keep | same URL (content pages) | old wording verbatim, formatting only, with the §4 nisab and Fidyah corrections | scholarly reviewer (PR approval) |
| `/ahlul-bayth-fund` | keep | same URL (content page) | old wording verbatim; names four beneficiaries, so it is published with their consent reference (R6); consent recorded and publication authorised (owner, 2026-12-06) | CEO |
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

## 5c. Approved copy revisions (owner, 2026-12-02)
Approved row by row in the "Website copy suggestions for approval" review; owner edits are used as written (one grammar fix: "ambulance" → "ambulances"). Religious text, the Gift Aid declaration, the privacy policy, the Madinah description and the testimonial quotes were not changed.

| Where | Now reads |
|---|---|
| Tagline (header, footer, home, About, home title) | Serving the needy since 2011 |
| Home banner | Providing food, healthcare, education and emergency relief for families in need, since 2011. |
| Home mission, 2nd paragraph | Working with local partners and volunteers, we fund ambulances in remote areas, provide meals, clean water and shelter. We also respond to disasters and conflict. |
| Madinah Project summary | Food for the poor and needy in Madinah. Give once or regularly. |
| Home ways to give: Gift Aid | UK taxpayer? Gift Aid adds 25p to every £1 you give, at no cost to you. |
| Home contact band | Questions for Mercy Welfare Trust? Email us at info@mercywelfaretrust.com. 100% of your donation goes to the cause you choose. |
| About: heading | How we deliver to those in need |
| About: teams paragraph | Our teams on the ground listen to each community, so our help meets real needs and builds local skills. |
| About: values | Our work is guided by humanity, dignity and respect. We want a world where everyone’s basic needs are met and every person can thrive. |
| About: where we work | Pakistan (including Layyah in Punjab, and Azad Kashmir), Madinah in Saudi Arabia, The Gambia, India and Algeria. |
| Our Projects intro | Choose a project to support. 100% of your donation goes to the project you choose. |
| Fidyah / Kaffarah / Zakat summaries | Give your Fidyah through us. Our Fidyah guide explains who it is for. · Give your Kaffarah through us. · Give your Zakat through us. Our Zakat guide helps you work out what you owe. |
| Bank transfer intro and Gift Aid example | From a UK bank account, you can give by one-off transfer or monthly standing order: · For example, with Gift Aid a £20 donation is worth £25 to us. |
| 100% Donation Policy, last line | Questions? Email info@mercywelfaretrust.com. |
| Education, Orphans, General Donation, Ramadan 2027 descriptions | One sentence each, as approved (classroom and "feed a child for a week" claims removed; plainer wording; "MWT" replaced). |
| Ramadan 2027 appeal (T-130) | The 2026 campaign wording supplied by the owner (2026-12-31), moved to 2027, in `content/funds/ramadan-2027.md`. Left out until confirmed: the price of a parcel, the family size, the appeal dates, the Hadith (scholar), and the claims about inflation, lives saved and the number of people helped. |
| Housing Project | Summary: Building homes for families in need in Layyah, Punjab, Pakistan. In 2025 we completed and opened new homes there. Description in `content/funds/housing-project.md`. |
| Photo captions | Orphans: A family we support in Layyah, Punjab · Another family we support in Layyah · A young person we support in Layyah. Zakat (T-132): At our 2025 Zakat distribution in Layyah, Punjab · Handing out Zakat in Layyah, 2025 · Receiving Zakat in Layyah, 2025. Housing Project (T-132): A new home completed in 2025 in Layyah, Punjab · At the opening of a new home in Layyah, 2025. Ramadan 2027: Handing out support at our Ramadan 2025 distribution in Layyah · A young boy at our Ramadan 2025 distribution. |

## 5d. Past projects (T-135, owner request 2027-01-02)
- **Route:** `/our-projects/past/`, from `content/past-projects.json`; linked from `/our-projects/`.
- **Sources:** the charity's filed annual reports (years to June 2022, 2023 and 2024) and its previous website, which carried the charity's previous name. Each entry records its source.
- **Rules:** only work the records show was done, never what an appeal hoped to do; nothing the charity still runs; no previous name, logo or old bank details; no names of people helped (R6); no donation links, because these projects are not funds. Photos show no previous branding, and nobody without a recorded consent. On 2 January 2027 the previous website's photos were reviewed: two are used (worshippers in Basori, and the earthquake response in Türkiye, taken by the charity's partners), with the ambulance photo already on the General Donation page. Three more come from the charity's own photo folder, shared by the owner the same day: a finished home in Layyah and a stone-built well, both from 2023, and Qurbani meat packed in Pakistan in 2026, chosen by the owner, all with no people shown. That folder's dated banners also support Qurbani in 2025 and 2026, after the last filed report used here. The owner confirmed the same day that the well is the one from the Azad Kashmir water project. Projects without a usable photo show an illustration. The CEO approved using photos that do not show the previous logo (owner, 2027-01-02). Old banners are cropped out, not replaced with the current logo, so every photo stays a true record.
- **Qurbani** appears here as historic work only. It was removed from the catalogue (§5) and stays removed.
- **Left out because the work is still running (owner request, 2 January 2027):** Ramadan food parcels (the Ramadan 2027 fund) and counselling (the Counselling and Psychotherapy page). Each of those two pages has a short section instead, "What we have done so far", with facts from the annual reports for the years to June 2022, 2023 and 2024 (and, for Ramadan food parcels in 2025 and 2026, the charity's own dated photos), and the counselling page has the counsellor's photo at the top (owner request, the same day).
- **Homes after the 2022 floods** stay here although the Housing Project fund is open, because those homes are built and done (owner, 2 January 2027). The Housing Project page no longer calls its 2025 homes the first, because the annual reports record completed homes from 2023.
- **Left out until the charity confirms the outcome:** the Layyah ambulance appeal (2023), the Madinah iftar (Ramadan 2025), the Ben Nevis treks (2023, 2024) and the Quran classes (2013 to 2014).
- **Sign-off:** CEO, before production.

## 5a. Policy page drafts (CEO + Trustees approval required before publishing)

Implemented as `app/100-donation-policy/page.tsx` and `app/privacy-policy/page.tsx` from the drafts below. Unconfirmed parts render visibly as "[… to be confirmed]" (`components/Tbd.tsx`) and must be resolved before production.

### Page: `/100-donation-policy`
- **H1:** 100% Donation Policy
- **Draft body:** Mercy Welfare Trust (UK Registered Charity No. 1147907) delivers 100% of your donation to the cause you choose, with no deductions. Our low administration costs are met from our general fund and from Gift Aid reclaimed from HMRC. If a campaign raises more than it needs, we reserve the right to use the excess where it is most needed. Questions? Email info@mercywelfaretrust.com.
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
