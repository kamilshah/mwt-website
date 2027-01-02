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
Tone: compassionate, transparent, dignified. Tagline: "Serving the needy since 2011", used everywhere: header, footer, home and About (owner, 2026-12-02).

## 2. Design tokens
Define as CSS custom properties in `app/globals.css`; components use tokens, never raw colours.

| Token | Value | Usage |
|---|---|---|
| color-primary | `#14532d` (dark green) | Header, primary buttons, headings, links (9.1:1 on white) |
| color-accent | `#15803d` | Hover/active states, highlights, focus ring (5.0:1 on white) |
| color-text / background | `#1f2937` on `#ffffff`; muted text `#4b5563`; tint surface `#f0fdf4` | contrast ≥ 4.5:1 (14.7:1, 7.6:1; primary on tint 8.7:1) |
| color-primary-deep | `#0d3b20` | Header top bar, footer, text on gold (5.2:1 on gold) |
| color-background / surface | `#fffdf8` page, `#ffffff` cards and header | Warm off-white page with white surfaces |
| color-surface-warm / border | `#f7f2e7` alternate sections, quotes; `#e7e1d3` borders | |
| color-gold / gold-soft | `#c9a227` / `#f3e6b8` | Decorative accents (rules, card tops, Donate button with deep-green text); gold-soft text only on green (≥5.3:1). Never gold text on light backgrounds |
| color-on-primary-muted | `#d1e7d8` | Secondary text on green (≥5.3:1) |
| font-heading | system serif stack (`Iowan Old Style, Palatino Linotype, Palatino, Book Antiqua, Georgia, serif`) | Dignified headings; no web-font download |
| font-body | system UI sans stack | Readable body text; no third-party font host |
| spacing scale | 4px base: 4, 8, 12, 16, 24, 32, 48, 64, 96 | Margins, padding, gaps |
| radius / shadow | 6px inputs, 12px cards, pill buttons and tags; soft green-tinted card and raised shadows | |
| pattern | eight-point star lattice as an inline SVG data URI at 7% white | Texture on green bands (home hero, CTA band, footer) |

Theme decided 2026-12-01 (owner request: "a good looking theme"). All text pairs checked against WCAG AA (≥4.5:1).

## 3. Typography
Scale: 16px body, 1.25 ratio for headings; line-height 1.6 body, 1.25 headings. Arabic/RTL script handling and fonts: `[TBD]`.

## 4. Components
Header, footer (charity no. 1147907), fund card, donation catalogue, Gift Aid form, contact form, testimonial, CTA banner. For each: anatomy, states, a11y notes.
- Header (implemented): sticky; dark-green top bar (charity number, email; hidden below 640px); logo and name linking to `/`; main navigation in `components/layout/SiteNav.tsx` (client component): About us, **Projects ▾** (every project fund plus "All projects" → `/our-projects/`), **Giving guides ▾** (published guides), Gift Aid, Contact us, and a gold **Donate** button. Dropdowns follow the disclosure pattern (buttons with `aria-expanded`), one open at a time, closing on Escape, outside click and page change. Below 960px a **Menu** button opens a full-width panel. While the basket has something in it, a gold **Basket (N)** link (`components/donation/BasketLink.tsx`, T-095) hangs below the header at the right, outside the menu and out of the layout, so it is visible with the menu closed and moves nothing; an open menu covers it unless it has keyboard focus. Skip link to `#main`.
- Fund photo gallery (implemented 2026-12-02, revised in the design review the same day): "Your donations at work" on a fund page, from the fund's `gallery` in `content/funds.json`. Every photo uses the same 4:3 tile with rounded corners and a short caption, three across on desktop and two on phones, so sizes are consistent across the site. At most three photos per page (`GALLERY_MAX` in `lib/content/gallery.ts`) so text and images stay in balance; extra photos are kept with `published: false`. Uses: the ambulance in Azad Kashmir on General Donation (number plate, phone number and windscreen text blurred), beneficiaries in Layyah, Punjab on Orphans / Needy Children and Education (consent held by the CEO), and the Ramadan 2025 distribution on Ramadan 2027.
- Video testimonial (`components/media/VideoTestimonial.tsx`, 2026-12-02): a 9:16 frame (at most 280px wide) on phones and tablets, and a 16:9 frame (at most 960px) on desktop from 900px, where the portrait video is shown whole over a blurred copy of its poster; shown on the Ramadan 2027 page under "Your donations at work" (owner, 2027-01-01; before that in the home testimonials); served from this site with `preload="none"`, a caption with the length, and English captions (`<track>`, on by default) and a Transcript disclosure with timestamps, Urdu speech marked "In Urdu" (WCAG 2.2 AA 1.2.1/1.2.2); "to be confirmed" for a video without one.
- Recent work (home, 2026-12-02): three published gallery photos (`RECENT_WORK_PHOTOS` in `lib/content/recentWork.ts`: the Ramadan 2025 distribution, the inside of the ambulance and an Orphans fund family) in the same 4:3 tiles as fund galleries, each with its caption and a link to its fund; one column on phones. A chosen photo already shown on the home page (banner or featured project card) is replaced by another published photo of the same fund, or left out if there is none.
- No picture appears twice on a page (owner, 2026-12-02), and photos replace illustrations one for one: a page never gains pictures when a photo is added.
- Variety across the site (owner, 2026-12-02): each fund has its own card photo, and the home banner, About banner and Recent work photos are all different from each other and from every fund card photo. A gallery photo may also appear on its own fund page.
- Fund-page banners (owner, 2026-12-02): the banner is a different photo from the fund's card when the fund has another published landscape photo (portrait photos crop badly at 21:9 and stay in the gallery); the card photo then appears in the page's gallery with its caption, and the gallery never repeats the banner (`lib/content/fundPhotos.ts`). Today Housing Project, Zakat and Orphans / Needy Children have such a photo; the other funds keep their card photo as the banner until a landscape photo is added in the website editor.
- Photos instead of illustrations (owner, 2026-12-02): fund cards and fund-page banners use a real photo of that fund's own work where one exists (Education, Orphans / Needy Children, Ramadan 2027, Housing Project, General Donation and, since T-132, Zakat; Madinah and Interest Money keep their existing photos); the home banner and About banner show photos of the 2025 house openings. Funds and pages with no fitting photo keep their illustration (Sadaqah, Lillah, Fidyah, Kaffarah, Ahlul Bayt; Donate, Our Projects, guides and forms), so no photo suggests a fund paid for work it did not.
- Fund facts: amount, availability and Zakat eligibility in a compact two-column panel on the warm surface colour.
- Testimonials (implemented 2026-12-02): home page section "Hear from people we have supported", quotes in white cards with a gold left rule; captions without names. Since T-131 (owner, 2027-01-01) `content/testimonials.json` also holds photos, shown to the left of the words (above them on phones): one with the Gambia quote, and one of a widow in Turkey with a description and no quote. A quote never sits beside a photo of someone who didn't say it, so the COVID-19 quote has no photo. A portrait video, when there is one (`content/videos.json` with `onHome`), sits beside the quotes on wide screens and above them on phones.
- Footer (implemented): columns for brand and charity number, Projects, Give and About/policies.
- Photo beside a section (T-130, owner, 2027-01-01): a gallery photo with `section` set to a "## " heading in the fund's description sits under that heading, to the left of the text (above the text on phones), and leaves the gallery. It is never used as the page banner. Each section takes one photo. Used on Ramadan 2027 for "Thank you" and, since 2027-01-02, for the 2026 food parcels beside "What your donation provides".
- Seasonal appeal banner (T-130, owner, 2027-01-01): a soft gold strip at the top of the home page, above the hero, with the seasonal fund’s illustration (hidden on phones), name and summary, and a "Support the appeal" link to its page. It shows the fund marked `seasonal` in `content/funds.json`, and nothing when there is none. It uses no photo, because the home page never repeats one.
- Home (implemented): green hero with "Donate now" and "Our projects", mission, three featured projects, ways to give, contact band.
- Previously implemented: `components/layout/SiteHeader.tsx` and `SiteFooter.tsx` (logo, charity no., domain, email, policy links); `FundCard`, `FundCatalog`, `GiftAidEstimator`, `ContactForm`. Basket (T-051): `AddToBasket` on each fund page (amount, or days × daily rate with a live total; suggested amount buttons only once the Treasurer sets them) and `Checkout` at `/donate/basket/` (basket lines, details, Gift Aid; while online payment is on, the 2% box, then a step with the total and PayPal’s buttons, T-104). Unconfirmed content uses the `Tbd` marker (italic, muted, "[To be confirmed]").
- Header and footer brand: the charity logo (`/images/mwt-logo.png`) rendered with `next/image`, alt text `Mercy Welfare Trust logo`, explicit `width`/`height` to avoid layout shift; in the header it links to `/` and is loaded with `priority`.

## 5. Layout and responsive behaviour
Breakpoints, grid, mobile-first rules.

## 6. Imagery
Images are served as pre-resized WebP through `next/image` (custom loader); give each `<Image>` its display size so the browser downloads the right variant (`logoSize(height)` in `lib/site.ts` for the logo). Photo guidelines, consent, dignity of beneficiaries, alt text standards, logo usage. Images are local only (`next/image` with local files); Google Drive intake, naming, alt-text and consent conventions are in `06-content-model.md` §5.

**Illustrations (T-048, implemented).** Original flat scenes drawn as inline SVG in `components/illustrations/Illustration.tsx`, using only the colour tokens in §2 (a test fails on any hard-coded colour). No people's faces and no text inside the art. They are decorative (`aria-hidden`), because each sits beside a heading that names the topic. Themes echo the previous website's imagery (Ramadan lantern, mosque at sunset, coins, housing) without reusing its photos:
- **Page banners** (`components/illustrations/PageBanner.tsx`): the page's h1 with its scene, on the warm surface; on narrow screens the scene sits above the heading. Used on Our Projects, Donate, Gift Aid, Bank Transfer, Contact us and every editor-managed page without a hero photo. The home hero and the About hero show their scene beside the text (the home scene is hidden below 960px).
- **Funds:** a fund without a photo shows its scene on its card (warm background instead of the old initial letter) and on its page. A photo in `content/funds.json` always takes priority.
- Which page or fund uses which scene: `lib/illustrations.ts`. Policy pages have none.

## 7. Accessibility
Focus states, motion preferences, form errors, WCAG 2.2 AA checklist.

## 8. Assets
| Asset | File | Served at | Notes |
|---|---|---|---|
| Charity logo | `public/images/mwt-logo.png` | `/images/mwt-logo.png` | Stored locally; originally `https://mercywelfaretrust.com/wp-content/uploads/2025/05/MWT-1.png` (do not hotlink). Used by header/footer (`next/image`) and as JSON-LD `logo` (`https://mercywelfaretrust.com/images/mwt-logo.png`). Intrinsic size 1290 × 953 px (PNG, transparent background) |
| Browser tab icon | `app/icon.png` | `/icon.png` | The tree and hand from the middle of the charity logo, 96 × 96 px, transparent corners. The logo's lettering can't be read at tab size (T-121, #266). Next.js adds the link to every page |
| Phone home-screen icon | `app/apple-icon.png` | `/apple-icon.png` | The whole round logo on white, 180 × 180 px (T-121, #266) |
| Social (Open Graph) image | `[TBD]` | | |
