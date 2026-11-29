# Content Migration

| Field | Value |
|---|---|
| Status | Draft |
| Owner | IT Director |
| Reviewers | CEO, scholarly reviewer |
| Version | 0.1 |
| Last updated | YYYY-MM-DD |
| Depends on | constitution, 00-existing-site-content, crawled-site |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Scope and method
How crawled content becomes final copy. Source files: `00-existing-site-content.md`, `crawled-site.md` (74 pages).

## 2. URL disposition map
| Old URL | Action (keep / redirect 308 / drop) | New route | Content status | Reviewer |
|---|---|---|---|---|
| `/donate-2` | redirect | `/donate` | | |
| `/privacy-policy-2` | redirect | `/privacy-policy` | | |
| `/contact-us/privacy-policy` | redirect | `/privacy-policy` | | |
| `/?p=NNN` (≈30 URLs) | triage each | | | |
| `*?kubio-preview=*` | redirect to clean URL | | | |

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
| Fidya rate | £6/day vs £7/day | | |
| Nisab figure | dated March 2022 | | |
| Ramadan 2026 / Qurbani | seasonal, out of stock | | |

## 5. Content to remove or rewrite
## 6. Sign-off checklist
- [ ] Copy proofread (CSpell passes)
- [ ] Religious content reviewed
- [ ] No addresses/postcodes
- [ ] Links verified
