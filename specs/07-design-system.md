# Design System

| Field | Value |
|---|---|
| Status | Draft |
| Owner | CEO / Designer |
| Reviewers | IT Director |
| Version | 0.2 |
| Last updated | 2026-12-01 |
| Depends on | constitution |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Brand principles
Tone: compassionate, transparent, dignified. Taglines: "Helping Humanity" (home), "Serving the poor" (inner pages).

## 2. Design tokens
Define as CSS custom properties in `app/globals.css`; components use tokens, never raw colours.

| Token | Value | Usage |
|---|---|---|
| color-primary | `#14532d` (dark green) | Header, primary buttons, headings, links (9.1:1 on white) |
| color-accent | `#15803d` | Hover/active states, highlights, focus ring (5.0:1 on white) |
| color-text / background | `#1f2937` on `#ffffff`; muted text `#4b5563`; tint surface `#f0fdf4` | contrast ≥ 4.5:1 (14.7:1, 7.6:1; primary on tint 8.7:1) |
| font-heading / font-body | system UI font stack (`system-ui, sans-serif`) for both; no web-font download | Clean, fast, no third-party font host |
| spacing scale | 4px base: 4, 8, 12, 16, 24, 32, 48, 64 | Margins, padding, gaps |
| radius / shadow | radius 4px (inputs), 8px (cards, buttons); one subtle card shadow | Keep flat and clean |

## 3. Typography
Scale: 16px body, 1.25 ratio for headings; line-height 1.6 body, 1.25 headings. Arabic/RTL script handling and fonts: `[TBD]`.

## 4. Components
Header, footer (charity no. 1147907), fund card, donation catalogue, Gift Aid form, contact form, testimonial, CTA banner. For each: anatomy, states, a11y notes.
- Implemented: `components/layout/SiteHeader.tsx` (logo linking to `/`, nav: Donate, Gift Aid, Contact us; skip link to `#main`) and `SiteFooter.tsx` (logo, charity no., domain, email, policy links); `FundCard`, `FundCatalog`, `GiftAidEstimator`, `FidyaCalculator`, `ContactForm`. Unconfirmed content uses the `Tbd` marker (italic, muted, "[To be confirmed]").
- Header and footer brand: the charity logo (`/images/mwt-logo.png`) rendered with `next/image`, alt text `Mercy Welfare Trust logo`, explicit `width`/`height` to avoid layout shift; in the header it links to `/` and is loaded with `priority`.

## 5. Layout and responsive behaviour
Breakpoints, grid, mobile-first rules.

## 6. Imagery
Images are served as pre-resized WebP through `next/image` (custom loader); give each `<Image>` its display size so the browser downloads the right variant (`logoSize(height)` in `lib/site.ts` for the logo). Photo guidelines, consent, dignity of beneficiaries, alt text standards, logo usage. Images are local only (`next/image` with local files); Google Drive intake, naming, alt-text and consent conventions are in `06-content-model.md` §5.

## 7. Accessibility
Focus states, motion preferences, form errors, WCAG 2.2 AA checklist.

## 8. Assets
| Asset | File | Served at | Notes |
|---|---|---|---|
| Charity logo | `public/images/mwt-logo.png` | `/images/mwt-logo.png` | Stored locally; originally `https://mercywelfaretrust.com/wp-content/uploads/2025/05/MWT-1.png` (do not hotlink). Used by header/footer (`next/image`) and as JSON-LD `logo` (`https://mercywelfaretrust.com/images/mwt-logo.png`). Intrinsic size 1290 × 953 px (PNG, transparent background) |
| Favicon | `[TBD]` | | |
| Social (Open Graph) image | `[TBD]` | | |
