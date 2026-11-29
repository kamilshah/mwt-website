# Editorial and Delivery Workflow

| Field | Value |
|---|---|
| Status | Draft |
| Owner | IT Director |
| Reviewers | CEO, Treasurer |
| Version | 0.1 |
| Last updated | YYYY-MM-DD |
| Depends on | constitution, 06-content-model |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Environments
| Environment | URL | Purpose |
|---|---|---|
| Local | | |
| Preview (per PR/branch) | | CEO/volunteer review |
| Production | `https://mercywelfaretrust.com` | |

## 2. Branching and release
Branch naming, PR template, merge rules, who may merge.

## 3. Content publishing flow
Draft → AI-assisted Markdown → PR → preview URL → Treasurer fund-code check → CEO approval → merge → deploy → revalidate.

## 4. Approval matrix
| Change type | Author | Reviewer | Approver |
|---|---|---|---|
| Seasonal campaign | Volunteer | Treasurer | CEO |
| Policy text | | | CEO + Trustees |
| Code/infra | | | IT Director |

## 5. CI checks
- [ ] Privacy scan (addresses/postcodes/domain/email)
- [ ] CSpell
- [ ] Type check, lint, build
- [ ] Accessibility (axe)
- [ ] Lighthouse thresholds
- [ ] Link check
- [ ] Frontmatter validation

## 6. Rollback and incident response
## 7. Access and secrets management
## 8. DNS and hosting runbook (IONOS)
