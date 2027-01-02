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

## 2. Campaign Markdown frontmatter (planned, not built)
Campaign files do not exist yet; seasonal appeals are currently funds in `content/funds.json`. Draft schema:
```yaml
---
title: ""
slug: ""
fundCode: ""          # must exist in 04 fund catalogue (13 funds, F01 to F13)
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
Fields: name, slug, code, description, price options, stock, category, Zakat-eligible. Values come only from the canonical catalogue in `04-donation-and-payments.md` §2 (13 funds; no Qurbani; seasonal fund Ramadan 2027).

One file per fund (T-037, owner decision 2026-12-02: editors change text and photos only). **Treasurer-owned data** stays in `content/funds.json`: `name`, `slug`, `legacySlugs?`, `code` (`F01` to `F13`, then the next number for each new fund; `04` §2), `zakatEligible` (`true` / `false` / `null` = `[TBD]`), `amountRule`, `dailyRateGbp?` (Fidyah and Kaffarah: 7), `suggestedDays?` (the days filled in at first; Fidyah: 30), `availability` (`ongoing` | `seasonal`) and, for Zakat, `nisab` (below); it changes only through a pull request the Treasurer reviews. **Editor-owned content** is in `content/funds/<slug>.md` (one file for every fund, edited in the website editor's Funds section): front matter `summary` (`null` = copy `[TBD]`), `image?` (`{ src, alt, source, focus?, showsPeople?, consentRef? }`, photo in `public/images/projects/`, used on the fund's card and page banner; a photo of people needs `showsPeople` and its `consentRef`; the banner photo is not repeated in the gallery), `gallery?` (`[{ src, alt, caption, source, focus?, published?, section?, showsPeople?, consentRef? }]`: photos of work the fund has paid for, shown on the fund page as "Your donations at work"; every photo is shown in the same 4:3 tile, with `focus` (CSS object-position such as `50% 20%`) keeping faces in view; at most three photos per fund are shown, and extras are kept with `published: false` for later use once a person confirms where they go; `section` names a heading in the description, and the photo then sits beside that section instead (T-130); photos of people need `showsPeople: true` and a `consentRef`, which stays in the data and is never shown on the site; other photos say in `source` how identifying details such as number plates, phone numbers and names were handled), and, in `content/funds.json`, Zakat's `nisab` (`silverGrams` 612.36, `goldGrams` 87.48, `approxGbp` 651.55, `silverGbpPerGram`, `asOf` (first set 2026-11-30; the £ value, `silverGbpPerGram` and `asOf` are refreshed monthly by `scripts/update-nisab.mjs`), refresh `note`). Price options, stock and category are `[TBD]`. Banner photos for the home and About pages live in `content/site-photos.json` (`homeHero`, `about`; each must be an approved gallery photo with the same `consentRef`, read by `lib/content/sitePhotos.ts`). Videos live in `content/videos.json` (`id`, `src` in `public/videos/`, `poster`, `title`, `caption`, `fund` (fund page that shows it; `null` = none), `onHome` (home testimonials), `durationSeconds`, `captions` (WebVTT in `public/videos/`, same words as the transcript), `transcript` (timed lines `{ start, end, lang: en | ur | note, text }`; Urdu speech in the charity's translation; `null` = to be confirmed), `transcriptSource`, `source`, `showsPeople`, `consentRef`), read by `lib/content/videos.ts`; files are re-encoded MP4 under 10 MB with metadata removed (stereo AAC 48 kHz; the Ramadan 2025 video has a soft background pad, generated for the charity rather than taken from a music library, mixed low and ducked under speech). The longer description is the same file's body Markdown, with a `source` front-matter line recording where the wording came from (read by `lib/content/fundCopy.ts`). `lib/content/catalog.ts` merges the two at build time (server only); browser code imports the `Fund` type and `fundPath` from `lib/content/fund.ts`. Checks: the Markdown files hold only `summary`, `image`, `gallery` and `source`, `content/funds.json` holds only the Treasurer fields, the editor's Funds section has no code, eligibility, amount or rate fields, and any "£N per day" in editable text must match the Treasurer's rate (`tests/unit/fund-files.test.mjs`). Photos uploaded in the editor go to `public/images/uploads/`. The "projects" category is every fund except those in `DONATION_CATEGORY_SLUGS` (`lib/site.ts`).

## 4a. Editor-managed pages (implemented)
`content/pages/<slug>.md`, edited in the CMS at `/admin/` (`public/admin/config.yml`). Front matter:

```yaml
---
title: ""          # 3–60 characters
description: ""    # 50–160 characters (search and sharing summary)
published: true    # false = draft, not built
hero:              # optional
  image: /images/uploads/<lowercase-hyphen-name>.jpg
  alt: ""          # describes the image, 5–150 characters
  shows_people: false
  consent_ref: ""  # required when shows_people is true
names_real_people: false  # true if the text names or describes identifiable people (beneficiaries)
consent_ref: ""           # page-level: required to publish when names_real_people is true (constitution R6)
---
Markdown body (no HTML, no inline images), at least 50 characters.
```

Rules live in `lib/content/validatePage.ts` and run in the build, in `npm run content:check` and in tests. The file name is the URL and must not clash with an existing route. Fund data stays developer-managed in `content/funds.json` for now (`[TBD]`: a Treasurer-only CMS collection).

## 4b. Charity configuration (T-070, implemented)
The charity's identity, contact details, logo, website metadata, bank details and which funds are "ways to give" are data in `content/charity.json`, checked when the site builds (`lib/tenant/config.ts`) and read by components through `lib/site.ts`. Shared components never hard-code them. Changes to the bank details need the Treasurer's review, as before. See `docs/TENANT-CONFIG.md`.

## 5. Google Drive media conventions
- Folder: `Campaigns/<slug>/` (slug matches the campaign or fund slug)
- Filename pattern: `<slug>-<n>-<descriptor>.jpg` (lowercase, hyphens, no personal names)
- Alt-text note file: `Campaigns/<slug>/alt-text.csv` with columns `filename, alt_text, consent_ref`; alt text describes the scene without naming individuals
- Consent record location: kept by the charity outside the repository (`[TBD]` restricted folder); only the `consent_ref` is shared. No image is used without a consent record, or without anonymisation where consent is not possible
- Safe handling: images are copied into the repository (`public/campaigns/<slug>/`) only after review; location/EXIF metadata is stripped; no remote image hosts; every image needs alt text; no addresses, postcodes or identifying documents visible in images
- Size/format limits (implemented, `npm run images:check`): JPG, PNG or WebP, at most 5 MB and 40 megapixels, no animation, lowercase-hyphen file names. CMS uploads go to `public/images/uploads/`.
- Processing (implemented, `npm run images`, runs before every build): WebP variants for each width in `lib/images/sizes.json`, orientation applied, EXIF and GPS metadata removed, never enlarged; output in `public/img/` (not committed).
- Drive sync into a pull request: `[TBD]` (phase 2).
- Fund photos (implemented 2026-12-01): optional `image: { src, alt, source }` per fund in `content/funds.json`, files in `public/images/projects/` with descriptive lowercase-hyphen names, metadata removed, at most 1600px wide. Shown on fund cards, fund pages and home featured projects; funds without a photo show a patterned green header. First set taken from the old site's media library, limited to photos with no identifiable people and a clear licence (Pixabay). The old site's own photos of beneficiaries, and stock photos of identifiable people, are not used until a consent reference exists (constitution R6).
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

## 9. CMS content model (REQ-CMS-001)
Pages created in the CMS are **data, not files in this repository**: editing and publishing them runs no build and no CI. CI still checks the code that validates and renders them. The model is the charity platform's Website Module (W-1), ported unchanged so the CMS can move to the platform later (T-060). It names no charity: MWT's pages are data like any other charity's (a test keeps charity names out of `lib/cms/`).

- **Site settings** (`lib/cms/settings.ts`):
  - name, optional tagline, language tag and charity registrations;
  - public contact email and logo;
  - navigation: up to 8 items, each a link or a group of up to 12 links;
  - footer groups and legal lines;
  - interface labels;
  - a title template containing `%s`, and a default description.
- **Pages** (`lib/cms/page.ts`):
  - **Templates:** `home`, `information`, `project`, `appeal`, `campaign`, `contact` or `policy`.
  - **Slug:** up to 3 lower-case segments. `api`, `admin`, `_next`, `assets` and `media` are reserved.
  - **Text limits:** title 3–60 and description 50–160 characters.
  - **Blocks:** 1–40, of the types `hero`, `richText`, `cardList`, `gallery`, `callToAction` and `faq`. Rich text is structured headings, paragraphs, lists, bold and links: never HTML or Markdown.
  - **Images:** alt text of 5–150 characters, or empty only when the image is marked decorative.
  - **Consent:** a consent reference is required when an image shows people or the page names real people (§4a, constitution R6). The reference is a record ID, never a name.
  - **Schedule:** required for campaigns (start and end) and appeals (start).
  - **Optional:** a review date.
- **Protected content** (`protected: { reason, reviewer }`): for pages AI must never draft or change, such as religious guidance (AGENTS.md rule 5). Publishing them needs the named reviewer role. The approval rules are built (`lib/cms/workflow.ts`); the page maker (T-128, `lib/staff/`, switched off until set up) applies them to its ordinary pages, and offers no way to publish protected content.
- **Rendering** (`components/cms/CmsPage.tsx`):
  - **Headings:** the page title is the only h1. Block headings are h2. Card titles are h3, or h2 when the list has no heading.
  - **FAQs:** native `<details>`, with no JavaScript.
  - **Images:** plain `<img>` with width and height (next/image needs the Next.js runtime). The first block's image loads eagerly; the rest load lazily.
  - **Media:** found through a resolver; unknown items, and unsafe addresses, are left out.
  - **Never shown:** protected-content metadata, consent references and review dates stay in the data and are never printed on the page.
  - **Coverage (T-074):** every template and block type is rendered end to end (check, snapshot, lookup, render) in `components/cms/CmsPage.templates.test.tsx`; a new template or block type fails it until covered.
- **Published snapshot** (`lib/cms/snapshot.ts`): one immutable, versioned JSON document (format 1, at most 1 MB) with the settings and every published page. `buildSnapshot` refuses the whole snapshot when:
  - any page is invalid;
  - two pages share an address;
  - a page takes an address the static site already serves;
  - an internal link reaches no page.

  Storing snapshots in R2 and serving them from a Pages Function is planned (T-063).
- **Fields are strict:** unknown fields are refused, so a draft can't carry extra data (for example a tenant or charity ID).

