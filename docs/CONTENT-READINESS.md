# Content readiness before launch (T-073)

`npm run content:readiness` lists every placeholder a visitor can see on the site, such as "[To be confirmed]", "[coming soon]" or `[TBD]`, by route. For each one it shows where the value lives and who must supply or approve it. It is **advisory**: it always finishes successfully and isn't part of `npm run check`, because an outstanding decision is not a broken build. Add `--json` for machine-readable output.

It prints markers, field names and section headings only, never page text or anyone's personal details.

## What it checks
- **Fund data** in `content/funds.json`, which the Treasurer owns: a missing Zakat eligibility, amount or summary, the dates of a seasonal fund, and any field whose text is itself a placeholder, such as `amountRule: "[TBD]"`. These show on the fund's page (`/product/<slug>/`) and, for the name, amount and summary, on `/donate/`.
- **Site settings and metadata** in `content/charity.json` (name, tagline, page titles and descriptions, footer), which appear on every page.
- **Videos** in `content/videos.json` without a transcript, or with a placeholder in their title or caption, on the pages that show them.
- JSON keys starting with `_` (such as `_source` and `_note`) are notes for editors, never shown, and never reported.
- **Page code and editor content** (`app/`, `components/`, `content/pages/`, `content/funds/`): `<Tbd>` placeholders and literal `[TBD]`, `[To be confirmed]` or `[coming soon]` markers. Comments in the code aren't shown to visitors, so they aren't reported.

## How to act on a finding
1. Find the role on the **who** line. Where no spec names one, it says `[TBD]`; ask the owner who decides.
2. That person supplies the value or the approved wording. Nobody else fills it in: the repository rules forbid inventing fund codes, Zakat eligibility, amounts, rates, dates, religious rulings or charity facts (`AGENTS.md` §3).
3. The change is made in a pull request in the file on the **source** line:
   - Fund data changes go through a PR the Treasurer reviews (constitution, "Fund files").
   - Privacy-policy changes need the CEO's approval (T-057).
   - Page content needs the CEO's approval (`AGENTS.md` §6).
4. Run the report again: the item disappears once the value is in place.

## The allow-list
`ALLOW_LIST` in `scripts/content-readiness.mjs` covers only the shared code that renders placeholders for missing data: the fund page, the fund card and the video transcript. Those placeholders are already reported from the data itself. Each entry names an exact file, marker and number of occurrences, with a reason. If someone adds another marker to one of those files, the count no longer matches, the marker is reported, and the tests fail until the entry is reviewed.

## Making items blocking later
The report doesn't block anything today. Once the owner approves a launch policy, a separate change can fail the build for chosen items, for example from launch-gate item 1 in `specs/11-plan-and-tasks.md` §5.1.
