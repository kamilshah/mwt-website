# Requirements

> Inherits all rules in `specs/constitution.md`. Canonical domain: `https://mercywelfaretrust.com`; sole public email: `info@mercywelfaretrust.com`. Never include UK street addresses, UK postcodes, or PII.

## Active Requirements

### REQ-HOME-001 – Simple homepage for Mercy Welfare Trust

- **Story:** As a visitor, I want to load a clear, simple homepage at `/` on https://mercywelfaretrust.com, so that I can understand Mercy Welfare Trust's mission and find the official contact email (`info@mercywelfaretrust.com`).
- **Priority:** Must
- **Acceptance criteria:**
  - Given the site is running for Mercy Welfare Trust on https://mercywelfaretrust.com
  - When a visitor opens `/`
  - Then the page renders Mercy Welfare Trust's name and mission overview
  - And the page displays `info@mercywelfaretrust.com` as a `mailto:` link
  - And the page shows "UK Registered Charity 1147907"
  - And the page sets its canonical URL to `https://mercywelfaretrust.com/`
  - And the page contains no UK street address, UK postcode, or personal data (PII)
  - And the page shows no internal notes (preview hosting, build details)

### REQ-FUNDS-001 – Funds catalogue
- **Story:** As a donor, I want to browse, search, filter and sort the charity's funds so that I can choose where to give.
- **Acceptance criteria:**
  - `/donate/` lists exactly the 12 canonical funds from `04-donation-and-payments.md` §2 (no Qurbani), sorted A to Z by default, with a Z to A option.
  - Search narrows the list by name or summary; "Confirmed Zakat-eligible funds only" shows only funds marked Yes (Madinah Project, Zakat).
  - Each fund has a page at `/product/<slug>/`; Fidya shows "£7 per day (£210 for 30 days)" and a calculator; Zakat shows the 612.36g silver nisab with its "as of 30 November 2026" value and a note to check the current silver price.
  - Unconfirmed values (fund codes, Zakat eligibility, summaries, dates) show "[To be confirmed]"; online checkout is shown as coming soon (deferred).

### REQ-GA-001 – Gift Aid information and estimator
- **Acceptance criteria:**
  - `/gift-aid-form/` explains 25p per £1 (£20 becomes £25), the 4-year lookback, ongoing until cancelled, the taxpayer's responsibility, higher-rate relief, cancellation by email and 4-year retention from the last donation.
  - The estimator shows Gift Aid and total for an amount (for example £100 → £25 Gift Aid, £125 total) and rejects negative amounts.
  - The online declaration form is shown as coming soon (deferred; no Gift Aid data is collected or stored).

### REQ-CONTACT-001 – Contact without storing personal data
- **Acceptance criteria:**
  - `/contact-us/` delivers the message internally to info@mercywelfaretrust.com (fields and flow as in REQ-CORE-INFO-001); no email app is needed.
  - The form asks for no phone, address or postcode; nothing is stored, and nothing the visitor typed is logged. *(Updated 2026-12-01 by REQ-CORE-INFO-001.)*

### REQ-CORE-INFO-001 – Core charity story, grassroots delivery and safe contact
- **Story:** As a visitor exploring Mercy Welfare Trust (https://mercywelfaretrust.com), I want to read our story since 2011, see how grassroots partnerships and local volunteers deliver dignified support, understand our transparency commitment, and reach the team via info@mercywelfaretrust.com without exposing street addresses, postcodes or personal data.
- **Priority:** Must
- **Routes:** `/about-us/` and `/contact-us/` stay canonical (existing WordPress URLs); `/about` and `/contact` redirect 308 to them.
- **Acceptance criteria:**
  - The About page, in the dark green design with `/images/mwt-logo.png`, presents the story since 2011, UK Registered Charity No. 1147907, the mission across food distribution, healthcare, education and emergency relief, grassroots and volunteer delivery, transparency with a link to the 100% Donation Policy, and info@mercywelfaretrust.com.
  - The contact form asks for Title (optional), Name, Email address, Subject, Message and a simple check; it validates each field with accessible errors and warns against phone numbers and postcodes in the message.
  - A valid form posts to `POST /api/contact` (Cloudflare Pages Function), which accepts same-origin requests only, re-validates server-side (fixed error messages that never echo input), and sends an internal email to `CONTACT_TO_EMAIL` using the HTML template with every field escaped. Success shows a confirmation; failure offers info@mercywelfaretrust.com.
  - Nothing typed is stored, and nothing typed appears in server, browser or test logs (logs carry status codes only).
  - Zero UK street addresses, UK postcodes or personal data appear in rendered text, source or fixtures.

### REQ-POLICY-001 – Policy pages
- **Acceptance criteria:**
  - `/100-donation-policy/` and `/privacy-policy/` show the drafts in `02-content-migration.md` §5a, with unconfirmed parts marked "[… to be confirmed]".
  - The footer on every page links to the 100% Donation Policy, Gift Aid and Privacy Policy pages.

### REQ-SEO-001 – Search engine basics
- **Acceptance criteria:**
  - Every page has a unique title, a description, an absolute canonical on `https://mercywelfaretrust.com` (trailing slash) and Open Graph data.
  - `/sitemap.xml` lists all public pages and the 12 fund pages; `/robots.txt` allows crawling and points to the sitemap.
  - Every page includes NGO JSON-LD with the charity number, URL, email and `https://mercywelfaretrust.com/images/mwt-logo.png`, and no address or postcode; `<` is escaped as `\u003c`.
  - Legacy WordPress URLs redirect as listed in `08-seo-redirects-analytics.md` §2.

### REQ-CONTENT-001 – Non-technical page editing
- **Story:** As a staff member or volunteer, I want to add and update pages without writing code, so that the website stays current while every change is still checked and approved.
- **Acceptance criteria:**
  - The editor at `/admin/` (GitHub sign-in) creates and edits pages in `content/pages/`; each change becomes a pull request with CI checks and a preview link, and goes live only when approved and merged.
  - Pages must pass the content rules (`lib/content/validatePage.ts`): name not already used by the site, title 3–60 and summary 50–160 characters, at least 50 characters of text, no HTML or inline images, and a hero image (if any) under `/images/` with descriptive alt text and a consent reference when it shows people.
  - Published pages appear with metadata, canonical URL, breadcrumb JSON-LD and in the sitemap; drafts (`published: false`) do not.

### REQ-IMAGES-001 – Images
- **Acceptance criteria:**
  - Uploaded images are JPG, PNG or WebP, at most 5 MB, with lowercase-hyphen names (`npm run images:check`).
  - The build creates WebP variants for each configured width, honours orientation, removes all EXIF and GPS metadata and never enlarges an image; pages request the size they display (the header logo is about 3 KB instead of 168 KB).

### REQ-SEC-001 – Security headers, spam protection and preview privacy
- **Acceptance criteria:**
  - Every page is served with a Content Security Policy (site plus Cloudflare Turnstile only), `nosniff`, Referrer-Policy, Permissions-Policy, `X-Frame-Options: DENY` and HSTS; `/admin/` has its own policy.
  - `*.pages.dev` previews and pre-launch hosts send `X-Robots-Tag: noindex`.
  - When Turnstile keys are configured, the contact function rejects submissions without a valid token (verified without sending the visitor's IP).
