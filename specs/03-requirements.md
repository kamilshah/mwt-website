# Requirements

| Field        | Value          |
| ------------ | -------------- |
| Status       | Draft          |
| Owner        | IT Director    |
| Reviewers    | CEO, Treasurer |
| Version      | 0.1            |
| Last updated | YYYY-MM-DD     |
| Depends on   | constitution   |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Roles

Donor/visitor, CEO (approver), Treasurer, IT Director, Volunteer, Beneficiary/enquirer.

## 2. Functional requirements (user stories)

Format: **ID – As a [role], I want [capability], so that [benefit].** Acceptance criteria use Given/When/Then.

### REQ-DON-001 – Donate to a chosen fund

- **Story:** As a donor, I want to choose a fund and pay via PayPal, so that my gift reaches the right cause.
- **Priority:** Must
- **Acceptance criteria:**
  - Given I am on `/donate`, when I select a fund and amount, then I am taken to PayPal with the fund recorded.
  - Given payment completes, then I land on `/donate/thank-you`.
- **Notes:**

### REQ-GA-001 – Submit Gift Aid declaration

- **Story / criteria:** _(to complete)_

### REQ-CEO-001 – Preview before publish

- **Story / criteria:** _(to complete)_

### REQ-TRE-001 – Export reconciliation CSV by fund and channel

- **Story / criteria:** _(to complete)_

### REQ-VOL-001 – Submit campaign draft via Markdown + Drive

- **Story / criteria:** _(to complete)_

## 3. Non-functional requirements

| ID      | Category        | Requirement             | Measure      |
| ------- | --------------- | ----------------------- | ------------ |
| NFR-001 | Accessibility   | WCAG 2.2 AA             | axe + manual |
| NFR-002 | Performance     |                         | Lighthouse   |
| NFR-003 | Security        | Headers, CSP            |              |
| NFR-004 | Privacy         | Consent-gated tags      |              |
| NFR-005 | SEO / Ad Grants | Indexable landing pages |              |

## 4. Out of scope

## 5. Traceability

| Requirement | Spec section | Test ID |
| ----------- | ------------ | ------- |

### REQ-HW-001 – Hello World status page

- **Story:** As a visitor, I want to load /hello-world on https://mercywelfaretrust.com, so that I can verify the v1 agent pipeline.
- **Priority:** Must
- **Acceptance criteria:**
  - Given the site is running for Mercy Welfare Trust on https://mercywelfaretrust.com
  - When a visitor opens /hello-world
  - Then the page renders Mercy Welfare Trust and info@mercywelfaretrust.com with no UK street address or postcode

### REQ-HW-001 – Hello World status page

- **Story:** As a visitor, I want to load /hello-world on https://mercywelfaretrust.com, so that I can verify the v1 agent pipeline.
- **Priority:** Must
- **Acceptance criteria:**
  - Given the site is running for Mercy Welfare Trust on https://mercywelfaretrust.com
  - When a visitor opens /hello-world
  - Then the page renders Mercy Welfare Trust and info@mercywelfaretrust.com with no UK street address or postcode

### REQ-HW-001 – Hello World status page

- **Story:** As a visitor, I want to load /hello-world on https://mercywelfaretrust.com, so that I can verify the v1 agent pipeline.
- **Priority:** Must
- **Acceptance criteria:**
  - Given the site is running for Mercy Welfare Trust on https://mercywelfaretrust.com
  - When a visitor opens /hello-world
  - Then the page renders Mercy Welfare Trust and info@mercywelfaretrust.com with no UK street address or postcode

### REQ-PREV-001 – Temporary checking preview on Google Sites

- **Story:** As a reviewer or maintainer, I want temporary checking previews hosted on Google Sites (`sites.google.com` via Google for Nonprofits) while keeping `https://mercywelfaretrust.com` as the canonical domain and `info@mercywelfaretrust.com` as the sole public contact, so that we can verify content and layout without exposing UK street addresses, UK postcodes, or PII.
- **Priority:** Should
- **Acceptance criteria:**
  - Given a temporary checking preview is published on Google Sites via Google for Nonprofits
  - When a reviewer checks the preview content
  - Then the preview reflects Mercy Welfare Trust and `info@mercywelfaretrust.com` without altering `https://mercywelfaretrust.com` canonical status unexpectedly
  - And the preview contains no UK street address, UK postcode, or personal data (PII)

### REQ-HOME-001 – Simple homepage for Mercy Welfare Trust

- **Story:** As a visitor, I want to load a clear, simple homepage at `/` on https://mercywelfaretrust.com, so that I can understand Mercy Welfare Trust's mission and find the official contact email (`info@mercywelfaretrust.com`).
- **Priority:** Must
- **Acceptance criteria:**
  - Given the site is running for Mercy Welfare Trust on https://mercywelfaretrust.com
  - When a visitor opens `/`
  - Then the page renders Mercy Welfare Trust's name and mission overview
  - And the page displays `https://mercywelfaretrust.com` and `info@mercywelfaretrust.com`
  - And the page contains no UK street address, UK postcode, or personal data (PII)

### REQ-HOME-001 – Simple homepage for Mercy Welfare Trust

- **Story:** As a visitor, I want to load a clear, simple homepage at `/` on https://mercywelfaretrust.com, so that I can understand Mercy Welfare Trust's mission and find the official contact email (`info@mercywelfaretrust.com`).
- **Priority:** Must
- **Acceptance criteria:**
  - Given the site is running for Mercy Welfare Trust on https://mercywelfaretrust.com
  - When a visitor opens `/`
  - Then the page renders Mercy Welfare Trust's name and mission overview
  - And the page displays `https://mercywelfaretrust.com` and `info@mercywelfaretrust.com`
  - And the page contains no UK street address, UK postcode, or personal data (PII)

### REQ-HOME-002 – Clear mission and contact links on homepage

- **Story:** As a visitor, I want clear links to https://mercywelfaretrust.com and mailto:info@mercywelfaretrust.com, plus a note that temporary checking previews use Google Sites (sites.google.com via Google for Nonprofits), so I can verify official details safely.
- **Priority:** Should
- **Acceptance criteria:**
  - Given the homepage renders at `/` on https://mercywelfaretrust.com
  - When a visitor views the page
  - Then links to https://mercywelfaretrust.com and mailto:info@mercywelfaretrust.com are present
  - And no UK street address, UK postcode, or PII is shown

### REQ-HOME-002 – Clear mission and contact links on homepage

- **Story:** As a visitor, I want clear links to https://mercywelfaretrust.com and mailto:info@mercywelfaretrust.com, plus a note that temporary checking previews use Google Sites (sites.google.com via Google for Nonprofits), so I can verify official details safely.
- **Priority:** Should
- **Acceptance criteria:**
  - Given the homepage renders at `/` on https://mercywelfaretrust.com
  - When a visitor views the page
  - Then links to https://mercywelfaretrust.com and mailto:info@mercywelfaretrust.com are present
  - And no UK street address, UK postcode, or PII is shown

### REQ-HOME-002 – Clear mission and contact links on homepage

- **Story:** As a visitor, I want clear links to https://mercywelfaretrust.com and mailto:info@mercywelfaretrust.com, plus a note that temporary checking previews use Google Sites (sites.google.com via Google for Nonprofits), so I can verify official details safely.
- **Priority:** Should
- **Acceptance criteria:**
  - Given the homepage renders at `/` on https://mercywelfaretrust.com
  - When a visitor views the page
  - Then links to https://mercywelfaretrust.com and mailto:info@mercywelfaretrust.com are present
  - And no UK street address, UK postcode, or PII is shown

### REQ-HOME-002 – Clear mission and contact links on homepage

- **Story:** As a visitor, I want clear links to https://mercywelfaretrust.com and mailto:info@mercywelfaretrust.com, plus a note that temporary checking previews use Google Sites (sites.google.com via Google for Nonprofits), so I can verify official details safely.
- **Priority:** Should
- **Acceptance criteria:**
  - Given the homepage renders at `/` on https://mercywelfaretrust.com
  - When a visitor views the page
  - Then links to https://mercywelfaretrust.com and mailto:info@mercywelfaretrust.com are present
  - And no UK street address, UK postcode, or PII is shown

### REQ-HOME-002 – Clear mission and contact links on homepage

- **Story:** As a visitor, I want clear links to https://mercywelfaretrust.com and mailto:info@mercywelfaretrust.com, plus a note that temporary checking previews use Google Sites (sites.google.com via Google for Nonprofits), so I can verify official details safely.
- **Priority:** Should
- **Acceptance criteria:**
  - Given the homepage renders at `/` on https://mercywelfaretrust.com
  - When a visitor views the page
  - Then links to https://mercywelfaretrust.com and mailto:info@mercywelfaretrust.com are present
  - And no UK street address, UK postcode, or PII is shown

  #### Add comments
