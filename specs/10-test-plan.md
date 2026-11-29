# Test Plan

| Field | Value |
|---|---|
| Status | Draft |
| Owner | IT Director |
| Reviewers | Treasurer, CEO |
| Version | 0.1 |
| Last updated | YYYY-MM-DD |
| Depends on | 03-requirements and all feature specs |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Strategy
Unit, component, end-to-end, accessibility, performance, privacy scanning, manual UAT.

## 2. Acceptance tests (mapped to requirements)
| Test ID | Requirement | Steps | Expected result | Type | Status |
|---|---|---|---|---|---|
| T-DON-001 | REQ-DON-001 | | | E2E | |
| T-GA-001 | REQ-GA-001 | | | E2E | |
| T-CEO-001 | REQ-CEO-001 | | | Manual | |

## 3. Privacy guardrail tests
| ID | Input | Expected |
|---|---|---|
| T-PRIV-001 | UK postcode string in content | Build fails |
| T-PRIV-002 | Numbered street address | Build fails |
| T-PRIV-003 | Non-approved email address | Build fails |
| T-PRIV-004 | PII in analytics payload | Blocked |

## 4. Redirect tests
Each row of 08 redirect map returns 308 to the expected URL.

## 5. Accessibility and performance gates
## 6. UAT checklist (CEO, Treasurer)
## 7. Defect triage
