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

**Implemented:** `app/layout.tsx` sets `metadataBase` and the title template `%s | Mercy Welfare Trust`. Every route uses `lib/seo/metadata.ts` `pageMetadata()`, which gives a unique title and description, an explicit absolute canonical with a trailing slash (matching `trailingSlash: true`, for example `https://mercywelfaretrust.com/donate/`), and Open Graph `url`, `title`, `description`, `locale` `en_GB` and the local logo image. Fund pages use `generateMetadata` with `generateStaticParams`.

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
| `/product-category/projects` (and `/page/*`) | `/our-projects/` (308) | the old "Projects" category (every fund except Zakat and Sadaqah) |
| `/product-category/donation`, other `/product-category/*` | `/donate/` (308) | Zakat/Sadaqah category and the removed Qurbani category |
| `/about`, `/contact` | `/about-us/`, `/contact-us/` (308) | short aliases; the WordPress URLs stay canonical |
| `/zakat`, `/sadaqah`, `/fidiyah`, `/kaffarah`, `/lillah` | none: served at the same URL as content pages (`content/pages/<slug>.md`) | old-site wording verbatim with the §4 corrections in `02`; published after scholarly review of the PR (2026-12-01) |
| `/ahlul-bayth-fund` | `/product/ahlul-bayth-fund/` (302, temporary) | guide page is a draft until the consent reference for the named beneficiaries is recorded; then remove the rule |

**Implemented** in `public/_redirects` (both with and without a trailing slash). `tests/unit/redirects.test.mjs` checks that every destination exists, that there are no redirect chains, and that every `legacySlugs` entry in `content/funds.json` is covered. Query-string URLs (`?p=NNN`, `?kubio-preview=`) render the clean page with a clean canonical; dedicated host rules are `[TBD]`.

## 3. Sitemap and robots
Included routes, `lastModified` source, preview/internal exclusions.

**Implemented:** `app/sitemap.ts` lists the routes in `lib/seo/routes.ts` (7 pages including `/about-us/`, the 12 fund pages and every published `content/pages` page) as absolute `https://mercywelfaretrust.com/.../` URLs; `lastModified` is omitted until a source is agreed `[TBD]`. `app/robots.ts` allows all crawlers and points to `https://mercywelfaretrust.com/sitemap.xml`. Cloudflare preview and pre-launch hosts (`*.pages.dev`) send `X-Robots-Tag: noindex` (`public/_headers`), as does `/admin/`.

## 4. Structured data
NGO/Organization (charity no., url, email, logo only; no address), BreadcrumbList.
- **Implemented:** `components/seo/JsonLd.tsx` renders server-side `<script type="application/ld+json">`, escaping `<` as `\u003c`. The root layout emits `NGO` (name, url, email, logo, and `identifier` = UK Registered Charity Number 1147907); fund pages add a `BreadcrumbList` (Home › Donate › fund).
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
