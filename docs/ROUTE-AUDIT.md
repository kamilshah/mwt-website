# Route parity audit (T-075)

`npm run routes:audit` compares the routes the specs approve with the pages the build really generated. It shows missing or unexpected pages, canonical and sitemap mistakes, and inventory entries that no longer match the site, so they are found before launch. Run `npm run build` first: the audit reads the built site in `out/`. You can pass another folder as an argument, and add `--json` for machine-readable output.

It is **report-only**. It always finishes successfully, it isn't part of `npm run check`, and it never changes content, routes or redirects. It prints paths and classifications only, never page text, form values or anyone's personal details.

## What it compares
- **The approved inventory:**
  - the "Routes as built" table in `specs/01-site-architecture.md` §3. A note saying `noindex` marks a page kept out of search on purpose.
  - the URL disposition map in `specs/02-content-migration.md` §2, where each old address is marked keep, keep (draft), redirect, drop, or triage.
- **The fund catalogue:** `content/funds.json`, the authoritative list of funds. Every fund there must have a built `/product/<slug>/` page listed in the sitemap. The audit counts the funds from the file; it never infers or adds one.
- **Editor pages:** `content/pages/*.md`. A published page is expected; one marked `published: false` is a draft and must not be built.
- **Redirects:** `public/_redirects`.
- **The build:** every `index.html` under `out/` (except framework files in `_next/`), with its canonical link and robots setting, and `out/sitemap.xml`.

## What the report means
**Findings**, which need a look:

| Finding | Meaning |
|---|---|
| Missing | The inventory or catalogue expects the page, but the build didn't generate it. |
| Unexpected | The build generated a page that no inventory, catalogue entry or editor page accounts for. |
| Duplicate canonical URLs | Two pages claim the same canonical address. |
| Canonical points to another page | A page's canonical isn't its own address on the canonical domain. |
| Indexable page with no canonical | A page that search engines may index has no canonical link. |
| Should be kept out of search, but is indexable | `specs/01` §3 notes the page as `noindex`, but the build generated it without a `noindex` robots tag, so search engines may index it. |
| Kept out of search, but `specs/01` doesn't say so | The page has a `noindex` robots tag that `specs/01` §3 doesn't note, so it may have dropped out of search by mistake. |
| Indexable page absent from the sitemap | A page that search engines may index isn't listed in `sitemap.xml`. |
| Sitemap entry with no page | `sitemap.xml` lists an address that wasn't built. |
| noindex page listed in the sitemap | A page kept out of search is listed in the sitemap anyway. |
| Funds | Catalogue fund pages built, any that are missing or absent from the sitemap, and any `/product/` page that isn't in the catalogue. |
| Redirect source that is also a built page | A rule in `public/_redirects` sends visitors away from a page the build generated. |
| Inventory and site disagree | The inventory says redirect but there's no rule for it, says draft but the page is published, or a page marked `published: false` was built anyway. |

**Accounted for on purpose**, which are not findings: redirects, retired (dropped) addresses, drafts (and where they redirect meanwhile), pages kept out of search, old addresses still to triage (patterns such as `/?p=NNN` in `specs/02` §2), and framework pages (`/404/`, `/_not-found/`).

## How to act on a finding
1. Decide which side is wrong: the specs or the site. The audit doesn't decide; it only shows the difference.
2. If the spec is out of date, correct it in a pull request. Copy, fund and consent wording belongs to the people `AGENTS.md` names: the Treasurer for funds, the CEO for content, and a consent reference for pages that name real people.
3. If the site is wrong, fix the page, the sitemap or the redirect in a pull request with tests (`tests/unit/redirects.test.mjs`, `tests/unit/legacy-urls.test.mjs` and `tests/unit/old-site-parity.test.mjs` already guard redirects and the old site).
4. Build and run the audit again: the finding disappears once both sides agree.

## Relying on the spec tables
The audit finds the tables by their headings ("Routes as built" and "URL disposition map"). If either heading is renamed, the audit stops with "heading not found", and `tests/unit/route-audit.test.mjs` fails, so the inventory can't be silently lost.

## Making it blocking later
The audit doesn't block anything today. Running it in CI, or failing the build for chosen findings, needs a separate change approved by the owner (`AGENTS.md` §6: CI changes only when the task says so).
