# Content Model

| Field | Value |
|---|---|
| Status | Draft |
| Owner | IT Director |
| Reviewers | Volunteers lead, Treasurer |
| Version | 0.1 |
| Last updated | YYYY-MM-DD |
| Depends on | constitution, 04-donation-and-payments |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Content types
Page, Fund, Campaign, Testimonial, Case study, Policy.

## 2. Campaign Markdown frontmatter
```yaml
---
title: ""
slug: ""
fundCode: ""          # must exist in 04 fund catalogue
category: ""
startDate: YYYY-MM-DD
endDate: YYYY-MM-DD
summary: ""           # ≤160 chars
cta: { label: "", href: "" }
seo: { title: "", description: "" }
heroImage: { file: "", alt: "" }
status: draft         # draft | review | published | archived
---
```

## 3. Body structure
Required headings and order: Overview, Impact, How to give, Policy links.

## 4. Fund / product schema
Fields: name, slug, code, description, price options, stock, category, Zakat-eligible.

## 5. Google Drive media conventions
- Folder: `Campaigns/<slug>/`
- Filename pattern: `<slug>-<n>-<descriptor>.jpg`
- Alt-text note file:
- Consent record location:
- Size/format limits:

## 6. Volunteer AI drafting prompt
```
[Paste prompt: tone, constraints, no addresses, no religious rulings, output = template above]
```

## 7. Validation rules (run in CI)
## 8. Examples
