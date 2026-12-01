# Content Model

| Field | Value |
|---|---|
| Status | Draft |
| Owner | IT Director |
| Reviewers | Volunteers lead, Treasurer |
| Version | 0.2 |
| Last updated | 2026-12-01 |
| Depends on | constitution, 04-donation-and-payments |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Content types
Page, Fund, Campaign, Testimonial, Case study, Policy.

## 2. Campaign Markdown frontmatter
```yaml
---
title: ""
slug: ""
fundCode: ""          # must exist in 04 fund catalogue (12 funds; codes set by the Treasurer)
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
Fields: name, slug, code, description, price options, stock, category, Zakat-eligible. Values come only from the canonical catalogue in `04-donation-and-payments.md` §2 (12 funds; no Qurbani; seasonal fund Ramadan 2027).

Implemented in `content/funds.json` as: `name`, `slug`, `legacySlugs?`, `code` (`null` = `[TBD – Treasurer]`), `zakatEligible` (`true` / `false` / `null` = `[TBD]`), `amountRule`, `dailyRateGbp?` (Fidya: 7), `availability` (`ongoing` | `seasonal`), `summary` (`null` = copy `[TBD]`), and for Zakat `nisab` (`silverGrams` 612.36, `goldGrams` 87.48, `approxGbp` 651.55, `silverGbpPerGram`, `asOf` 2026-11-30, refresh `note`). Price options, stock and category are `[TBD]`.

## 5. Google Drive media conventions
- Folder: `Campaigns/<slug>/` (slug matches the campaign or fund slug)
- Filename pattern: `<slug>-<n>-<descriptor>.jpg` (lowercase, hyphens, no personal names)
- Alt-text note file: `Campaigns/<slug>/alt-text.csv` with columns `filename, alt_text, consent_ref`; alt text describes the scene without naming individuals
- Consent record location: kept by the charity outside the repository (`[TBD]` restricted folder); only the `consent_ref` is shared. No image is used without a consent record, or without anonymisation where consent is not possible
- Safe handling: images are copied into the repository (`public/campaigns/<slug>/`) only after review; location/EXIF metadata is stripped; no remote image hosts; every image needs alt text; no addresses, postcodes or identifying documents visible in images
- Size/format limits: `[TBD]`
- Brand assets are not campaign media: the charity logo lives at `public/images/mwt-logo.png` (served at `/images/mwt-logo.png`, originally `https://mercywelfaretrust.com/wp-content/uploads/2025/05/MWT-1.png`) and is referenced, never re-uploaded, by campaigns and content (`07-design-system.md` §8)

## 6. Volunteer AI drafting prompt
```
[Paste prompt: tone, constraints, no addresses, no religious rulings, output = template above]
```

## 7. Validation rules (run in CI)
- `npm run privacy:scan` scans `app/`, `components/`, `content/`, `lib/`, `public/`, `specs/`, `tests/` and the built `out/` for UK postcodes, numbered street addresses and any email other than `info@mercywelfaretrust.com`.
- Test fixtures never contain a literal postcode or street address: detection samples are assembled at runtime in `tests/helpers/privacy-samples.mjs`.
- Personal data (beneficiary or testimonial names, villages, ages) is not stored in specs or content; case studies need documented consent or anonymisation (constitution R6).
## 8. Examples
