# Editorial and Delivery Workflow

| Field | Value |
|---|---|
| Status | Draft |
| Owner | IT Director |
| Reviewers | CEO, Treasurer |
| Version | 0.1 |
| Last updated | 2026-12-01 |
| Depends on | constitution, 06-content-model |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Environments
| Environment | URL | Purpose |
|---|---|---|
| Local | `npm run dev` (http://localhost:3000) or `npm run preview:local` for the built site | Development |
| Preview (per PR/branch) | `https://<branch>.mwt-website-preview.pages.dev` (posted on each PR) | CEO/volunteer review |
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
- [x] Privacy scan (addresses/postcodes/email) — `npm run privacy:scan`, on source and built output
- [x] CSpell — `npm run spellcheck`
- [x] Type check, lint, build — `npm run typecheck`, `npm run lint`, `npm run build`
- [ ] Accessibility (axe)
- [ ] Lighthouse thresholds
- [ ] Link check
- [ ] Frontmatter validation

## 6. Rollback and incident response
## 7. Access and secrets management
## 8. DNS and hosting runbook (IONOS)
