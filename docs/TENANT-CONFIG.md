# Charity configuration (T-070)
<!-- cspell:words subtags -->

**Status:** built on 5 December 2026. This is the first step in separating what makes this site *Mercy Welfare Trust's* (tenant data) from what any charity's site could reuse (application behaviour). MWT is still the only charity, and the website looks and behaves exactly as before: every page's text, links, metadata and structured data are unchanged (§7).

## 1. Audit: where the charity's details lived

| What | Where it was | Kind | After T-070 |
|---|---|---|---|
| Name, tagline, registration, website address and domain, contact email, logo and its alt text, default page title and description | Constants in `lib/site.ts`, plus literals in the header, footer, test-site banner, root layout, page metadata helper, fund-page descriptions and the checkout opt-in label | Tenant data | **`content/charity.json`**, checked by `lib/tenant/config.ts` and exposed by `lib/site.ts` under the same names. Shared components no longer contain them, and a test keeps it that way |
| Bank transfer details | `lib/site.ts` | Tenant data (donation-related) | `content/charity.json` (`bankTransfer`) |
| Which funds are "ways to give" rather than projects | `lib/site.ts` constant, and two hard-coded footer links | Tenant data (fund presentation) | `content/charity.json` (`funds.donationCategorySlugs`). The footer builds those links from it |
| Funds: names, slugs, codes, Zakat eligibility, amounts, availability | `content/funds.json` | Tenant data, owned by the Treasurer | **Unchanged:** already data |
| Fund summaries, photos, galleries | `content/funds/<slug>.md` | Tenant data, editor-owned | Unchanged: already data |
| Checkout settings: suggested amounts, minimum gift, fee, online payment switch | `content/checkout.json` | Tenant data, owned by the Treasurer | Unchanged: already data. Donation processing isn't touched |
| Analytics switch and measurement ID | `content/analytics.json` | Tenant data | New with T-126: already data. Off by default |
| Page copy: home, About, policies, Gift Aid page and others, plus their page descriptions | `app/**/page.tsx` | Tenant content | **Still in code.** It moves to the CMS (T-060 to T-067), not into configuration |
| Contact form emails and function error messages | `lib/contact/emailTemplate.ts`, `functions/api/*.ts` | Tenant data | **Contact emails: configuration (T-085, 6 December 2026).** They take the name, website, registration and colours from `content/charity.json` through `lib/notify/brand.ts`. Function error messages are still in code; a follow-up |
| Gift Aid declaration wording and emails | `lib/giftaid/` | Tenant data with legal weight | **Not touched:** Gift Aid is completed here for MWT first (Q-3). Per-charity wording comes with the platform's Gift Aid work |
| Brand colours and fonts | `:root` tokens in `app/globals.css` | Tenant branding | Still in CSS. The platform's validated per-charity theme is the intended replacement |
| Navigation, fund pages, catalogue, basket, forms, image pipeline, SEO helpers, accessibility behaviour | `components/`, `lib/` | Reusable application behaviour | Unchanged |
| Faith-specific features: Zakat eligibility, nisab, Fidyah and Kaffarah guides, the Zakat-only filter | `content/`, `components/donation/`, `app/` | Tenant features that a fund model would make optional | Still built in; see §5 |
| Security headers, privacy scanner rules, accessibility targets | `public/_headers`, `scripts/`, constitution | Shared platform defaults | Unchanged |

## 2. The configuration

`content/charity.json` holds one charity. `lib/tenant/config.ts` checks it (`checkCharityConfig`, `loadCharityConfig`) with the same validation helpers as the CMS (`lib/cms/check.ts`):

| Field | Rules |
|---|---|
| `name`, `tagline` (optional) | Plain text, no HTML, limited length |
| `locale` | A language code with an optional region: `en`, `en-GB`, `cy-GB`. The Open Graph locale is derived from it (`OG_LOCALE` in `lib/site.ts`, `en-GB` becomes `en_GB`); no component hard-codes it. This is a **subset of BCP 47**: script and variant subtags (`zh-Hant-TW`, `sr-Latn`) and numeric regions (`es-419`) are refused. It sets the Open Graph locale (`en_GB`) |
| `registrations` | 0 to 3 entries of `{ label, number }`, for example "UK Registered Charity". This website shows one, so `lib/site.ts` requires at least one |
| `website` | `url`: an https origin with no path. `displayDomain`: the url's host name, or the same without `www.`. `titleTemplate`: contains `%s` once. `defaultDescription`: 50 to 160 characters |
| `contact.email` | An email address |
| `logo` | A file under `/images/`, with width, height and alt text (5 to 150 characters) |
| `bankTransfer` (optional) | Account name, bank, a UK sort code and an 8-digit account number. This website has a bank transfer page, so `lib/site.ts` requires it |
| `emailTheme` (optional) | The colours of the charity's emails (T-085): `primary`, `accent`, `text`, `mutedText`, `surface`, `surfaceTint`, `onPrimary`, each a six-digit lower-case hex colour. Email clients don't support CSS variables, so the values repeat the design tokens in `app/globals.css`, and a test keeps them equal. This website sends email, so `lib/site.ts` requires it |
| `funds.donationCategorySlugs` | Fund slugs, no repeats. Each must name a fund in `content/funds.json`: see §3 |

- **Strict fields:** unknown fields are refused, so a typo or a stray tenant ID can't slip in.
- **A bad value stops the build:** `lib/site.ts` loads the file at build time and throws, listing every problem. A bad edit can't reach a page.
- **Toward the platform:** field names follow the charity platform's site settings where they overlap (name, tagline, locale, registrations, contact email, title template, default description). That gives the configuration a direct path onto the platform (T-060).

## 3. Funds

Funds were already data. T-070 keeps all of the following unchanged:
- fund URLs (`/product/<slug>/`) and legacy slugs;
- SEO text;
- images, galleries and copy.

It moves the one remaining fund decision in code into configuration: which funds appear as ways to give (Zakat, Sadaqah) rather than as projects. The fund-page description now takes the charity's name and registration from configuration too.

**A wrong slug fails the build; it never drops a link silently.** When the fund catalogue loads (`lib/content/catalog.ts`), `checkFundReferences` compares the configured slugs with `content/funds.json`. Any slug with no fund stops `npm run build` and the tests with an error naming the field and the value, for example:

```
Invalid charity configuration (content/charity.json):
  funds.donationCategorySlugs[1]: "sadaqahh" is not a fund in content/funds.json
```

The footer lists `DONATION_FUNDS`, the resolved funds in the configured order, so there's no missing-fund case for it to skip.

**Why this check isn't in `loadCharityConfig`:** `loadCharityConfig` runs in `lib/site.ts`, which the Pages Functions (contact and Gift Aid) and the Node tests also load.
- **Coupling:** checking funds there would tie the charity's identity to the fund catalogue.
- **Function bundles:** it would put fund data into function bundles that never use it.
- **Same protection:** the fund catalogue is loaded by every page build (the header and footer use it), so checking there stops a bad slug just as surely, at the layer that owns the fund data.

`tests/unit/charity-config.test.mjs` and `lib/content/donationFunds.test.ts` check the same thing in the test run.

## 4. Adding a second charity today

This repository still builds **one** website. A second charity could reuse it as a separate copy and deployment:
1. Replace `content/charity.json`, `content/funds.json`, `content/funds/`, `content/checkout.json` and `content/pages/`, and the logo and photos in `public/images/`.
2. Rewrite the page copy still in `app/**/page.tsx` (§1), the contact email templates, and the colour tokens in `app/globals.css`.
3. Remove or switch off the faith-specific pages it doesn't need.
4. Use its own Cloudflare project and secrets.

Step 2 still needs code changes, which is why this is a step towards multi-charity, not multi-charity itself.

## 5. What multi-charity needs before it is safe

Mostly from the platform's Website Module design (decisions W1 to W7):
- **Page copy:** all page copy in the CMS (T-060 to T-067), so no charity's words are in code.
- **Theme:** a per-charity theme validated for contrast, replacing the colour tokens in CSS.
- **Tenant from domain:** the tenant comes from a verified domain, never from request input, with tests that one charity can't read or publish another's content.
- **Separate stores:** per-charity content and published snapshots.
- **Separate secrets:** per-charity email sender, spam-check keys and AI key.
- **Templates:** contact emails and function messages built from configuration.
- **Gift Aid wording:** per-charity declaration wording when Gift Aid is extracted into the platform, with Treasurer review.
- **Optional features:** faith-specific features (Zakat eligibility, nisab, Fidyah and Kaffarah) as options of the fund model, not built-in behaviour.

## 6. Limitations and technical debt

- **Page text in code:** the home, About and policy pages, and most page descriptions, still contain MWT's text in code. That's deliberate: they are content, and belong in the CMS rather than configuration.
- **Gift Aid emails:** `lib/giftaid/emailTemplate.ts` still repeats the charity's name, registration and colours, and the declaration wording names the charity. Gift Aid is left unchanged (§1); the contact emails moved to configuration in T-085.
- **One registration shown:** the site displays only the first registration.
- **Locale only partly used:** the configured locale sets the Open Graph locale. The page's `<html lang>` and the dates and currency formats in emails and the basket still use `en-GB` directly. They move to configuration when a charity in another language needs them.
- **Node version:** the Node tests load `lib/site.ts` and other `.ts` files directly, which needs Node.js **22.18.0 or later**: type stripping is on by default from v22.18.0 (<https://nodejs.org/api/typescript.html>). JSON imports (`with { type: 'json' }`) are stable from v22.12.0 (<https://nodejs.org/api/esm.html>). `package.json` `engines` says `>=22.18.0`, and CI uses the latest 22.x. The site build and the Cloudflare functions bundle don't depend on it.
- **Treasurer-owned data in two files:** bank details now live in `content/charity.json` instead of `lib/site.ts`, so the Treasurer's review rule for bank details applies to that file. Fund codes and checkout figures are still in `content/funds.json` and `content/checkout.json`.

## 7. Evidence that behaviour is unchanged

The site was built from `main` and from this change, and every page was compared:
- **All 33 HTML pages:** identical visible text, every attribute (titles, meta and Open Graph tags, links, image alt text) and the JSON-LD structured data.
- **`sitemap.xml`, `robots.txt`, `_redirects` and `_headers`:** byte-identical.
- **The only internal difference:** React's serialised page data splits some text into more pieces (for example `"UK Registered Charity"," ","1147907"`). Browsers and search engines render it the same.

The Pages Functions still compile with wrangler 4.169.1, the version the deploy workflows use, from the same partial checkout the preview job uses (§9).

## 8. Rollback

Revert the pull request. `lib/site.ts` keeps its exported names, so nothing else depends on the new files. There is no data migration and no infrastructure change: reverting restores the previous constants exactly.

## 9. Pages Functions dependency boundary

The Pages Functions are bundled once, from a **full checkout**, with the lockfile-pinned Wrangler in `tools/deploy/`: in *Build on Pass* for a PR's preview, and in *Deploy Trial Site* for the trial site (that bundle is what production promotes). Deploys upload the bundle with `--no-bundle` and never compile anything (T-034, `docs/CLOUDFLARE-CREDENTIALS.md` §2). Until 2026-12-05 the preview job bundled from a partial checkout, which is why this section listed paths; that limit no longer applies.

**What the functions import, directly or indirectly** (checked on 5 December 2026):

| Path | Why it's needed |
|---|---|
| `functions/` | The functions themselves (contact, Gift Aid, editor sign-in) |
| `lib/contact/`, `lib/giftaid/` | Shared form code |
| `lib/site.ts` | Imported by `functions/api/contact.ts` and `functions/api/gift-aid.ts` |
| `content/charity.json` | Read by `lib/site.ts` |
| `lib/tenant/config.ts` | Checks the configuration for `lib/site.ts` |
| `lib/cms/check.ts` | The validation helpers `lib/tenant/config.ts` uses |

The functions use no npm packages. Adding one needs approval (AGENTS.md §7): anything the functions import is bundled into code that runs on Cloudflare with the project's secrets. Use relative `.ts` imports only (`specs/01`).

**How to check locally** that the functions still bundle:

```sh
npm ci --prefix tools/deploy --ignore-scripts
tools/deploy/node_modules/.bin/wrangler pages functions build functions --outdir /tmp/fn-out/_worker.js --output-routes-path /tmp/fn-out/_routes.json
```
