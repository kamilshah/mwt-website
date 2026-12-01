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
