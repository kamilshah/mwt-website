# SEO, Redirects and Analytics

| Field | Value |
|---|---|
| Status | Draft |
| Owner | IT Director |
| Reviewers | CEO |
| Version | 0.1 |
| Last updated | YYYY-MM-DD |
| Depends on | 02-content-migration, 03-requirements |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Canonical and metadata rules
`metadataBase` = `https://mercywelfaretrust.com`; title template; per-route description; Open Graph.

## 2. Redirect map (308)
| From | To | Notes |
|---|---|---|
| `/donate-2` | `/donate` | |
| `/privacy-policy-2` | `/privacy-policy` | |
| `/contact-us/privacy-policy` | `/privacy-policy` | |
| `/?p=NNN` | per 02 map | |
| `?kubio-preview=*` | clean URL | |

## 3. Sitemap and robots
Included routes, `lastModified` source, preview/internal exclusions.

## 4. Structured data
NGO/Organization (charity no., url, email only; no address), BreadcrumbList.

## 5. Google Ad Grants requirements
Landing pages, mission alignment, policy links, speed.

## 6. Analytics and consent
| Event | Trigger | Parameters allowed | Imported to Ads? |
|---|---|---|---|
| donation_complete | `/donate/thank-you` | fund code, value | |
| gift_aid_submitted | form success | none | |
| contact_submitted | form success | none | |

- Consent banner behaviour:
- Prohibited parameters: any PII, address, postcode.

## 7. Monitoring
Search Console, broken links, Core Web Vitals.
