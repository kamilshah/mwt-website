# SEO, Redirects and Analytics

| Field | Value |
|---|---|
| Status | Draft |
| Owner | IT Director |
| Reviewers | CEO |
| Version | 0.2 |
| Last updated | 2026-12-01 |
| Depends on | 02-content-migration, 03-requirements |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Canonical and metadata rules
`metadataBase` = `https://mercywelfaretrust.com`; title template; per-route description; Open Graph.

## 2. Redirect map (308)
These are legacy WordPress issues: the new app never links to or canonicalises them. The site is a static export, so redirects are configured at the host: path redirects in `public/_redirects` (Cloudflare Pages); query-string cases need a host redirect rule (`[TBD]`).

| From | To | Notes |
|---|---|---|
| `/donate-2` | `/donate` | legacy duplicate |
| `/privacy-policy-2` | `/privacy-policy` | legacy duplicate |
| `/contact-us/privacy-policy` | `/privacy-policy` | legacy duplicate |
| `/?p=NNN` | per 02 map | legacy post IDs; query-string rule |
| `?kubio-preview=*` | same path without the parameter | legacy page-builder preview; query-string rule |
| `/product/1-part-cow`, `/product/goat-sheep`, `/product-category/qurbani` | `/donate` | Qurbani removed |
| `/product/ramadan-2026` | `/product/ramadan-2027` | seasonal rename |
| `/product/fidya-6-day`, `/product/kaffarah-6-day` | `/product/fidya`, `/product/kaffarah` | slug cleanup |

## 3. Sitemap and robots
Included routes, `lastModified` source, preview/internal exclusions.

## 4. Structured data
NGO/Organization (charity no., url, email, logo only; no address), BreadcrumbList.
- `url`: `https://mercywelfaretrust.com`; `email`: `info@mercywelfaretrust.com`; `logo`: `https://mercywelfaretrust.com/images/mwt-logo.png` (absolute URL of the locally served `public/images/mwt-logo.png`; never the old `wp-content` URL).

## 5. Google Ad Grants requirements
Landing pages, mission alignment, policy links, speed.

## 6. Analytics and consent
GA4 and Google Ads conversion mappings are **deferred**: no analytics or ads tags ship until this table is confirmed.

| Event | Trigger | Parameters allowed | Imported to Ads? |
|---|---|---|---|
| donation_complete | `/donate/thank-you` | fund code, value | `[TBD – deferred]` |
| gift_aid_submitted | form success | none | `[TBD – deferred]` |
| contact_submitted | form success | none | `[TBD – deferred]` |

- Consent banner behaviour: `[TBD – deferred]`
- Prohibited parameters: any PII, address, postcode.

## 7. Monitoring
Search Console, broken links, Core Web Vitals.
