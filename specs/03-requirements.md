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
  - `/contact-us/` lets a visitor choose a subject and write a message, then opens their email app addressed to info@mercywelfaretrust.com.
  - The form asks for no name, phone, address or postcode, and the site sends, stores or logs nothing.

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
