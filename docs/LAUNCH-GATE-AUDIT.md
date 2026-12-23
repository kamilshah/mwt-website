# Launch gate audit (2 December 2026)

What the WordPress site has, and where each thing stands on the new site. This covers launch gate items 1, 3 and 4 in `specs/11-plan-and-tasks.md` §5.1. The page, form and plugin list is kept as data in `tests/fixtures/old-site-features.json` and checked by `tests/unit/old-site-parity.test.mjs`, so it cannot silently go out of date. Old addresses are covered separately (`tests/fixtures/legacy-urls.json`).

## 1. Pages and sections (gate item 1)

| Old site | New site | Status |
|---|---|---|
| Home, mission, featured projects, testimonials | `/` | Present. Testimonials without names (CEO decision) |
| About us, Our projects, Donate (all fund listings), 13 fund pages | `/about-us/`, `/our-projects/`, `/donate/`, `/product/<fund>/` | Present |
| Bank transfer, Gift Aid page, Contact us, 100% Donation Policy, Privacy Policy, Sitemap | Same addresses | Present (privacy wording on Gift Aid storage awaits the CEO, T-044) |
| Guides: Zakat, Sadaqah, Fidyah, Lillah, Ahlul Bayt, Counselling | Same addresses | Present |
| Guide: Kaffarah | Hidden | **Pending:** a scholar checks it (CEO) |
| Qurbani products, shop basket, checkout and account pages, RSS feeds, WordPress API | Redirect to Donate, or gone | Retired, with the decisions recorded |

## 2. Forms and plugins (gate item 4)

| WordPress | New site | Status |
|---|---|---|
| Kubio theme and page builder | The new site itself | Replaced |
| Contact Form 7: contact form (asked for phone, postal address and a quiz answer) | `/contact-us/` form: no phone or postal address; spam check by Turnstile; enquiries go to the charity's mailbox only (#133) | Replaced; Turnstile to switch on (T-045) |
| Contact Form 7: Gift Aid form (emailed to the charity) | Online declaration form, saved to a private Gift Aid Sheet | Built, switched off until set up (T-046) |
| WooCommerce, product add-ons, checkout fees, WC Donation Platform, PayPal Payments | Online checkout | **Pending (T-014).** Bank transfer meanwhile. PayPal account still current |
| Jetpack (stats) | Privacy-friendly analytics | **Pending:** Cloudflare Web Analytics (T-025) after the privacy check (T-026); the PostHog plan is on hold (decision of 2026-12-05) |

No newsletter sign-up, booking form or other data-collecting plugin was found on the old pages.

## 3. Uploads: images, videos and PDFs (gate item 3)

The WordPress media library holds **110 files**: 106 images, 2 videos, 1 PDF and 1 WebP image.

| Group | Examples | Count (about) | Decision |
|---|---|---|---|
| Theme demo pictures (came with the Kubio template) | `about.jpg`, `project1–6.jpg`, `team1–3`, `testimonials1–3`, `demo-video.mp4` | 40 | Not migrated: not the charity's |
| Free stock photos | water pump, coins, Masjid an-Nabawi, mosque sunsets, lantern, counselling pictures, people in poverty | 25 | Water pump, coins and Masjid an-Nabawi already migrated. Stock photos of identifiable people are not used (constitution R6). Others replaced by the new site's illustrations |
| Logos, screenshots and graphics | `MWT.png`, `image-1…5.png`, page screenshots | 25 | Logo migrated. Screenshots of text are not needed |
| The charity's own photos | see below | 14 | See below |
| Qurbani material | Qurbani 2026 banner, cows, `qurbani_video.mp4` | 5 | Not migrated: Qurbani is retired. **Three Qurbani photos show another organisation's banner ("Ihsan Global Relief"), so they should not be used by Mercy Welfare Trust** |

**The charity's own photos**

| Photo | On the new site? | Needs |
|---|---|---|
| Family receiving support (orphans) | Yes, consent 12 June 2023 | — |
| New house, children on a bench (housing project) | Yes, consent 27 April 2025 | — |
| Ramadan/Zakat distribution 2025, envelope handover | Yes, consent 26 April 2025 | — |
| **Zakat distribution 2025: an elderly man with a walking frame receiving an envelope** | No | Owner: confirm it is covered by the April 2025 consent; it would suit the Zakat page |
| **Three elderly people standing together (Ahlul Bayt page screenshot)** | No | Owner: confirm consent (the Ahlul Bayt page consent is "via the CEO, April 2023") |
| **Two elderly men sitting (Sadaqah page)** | No | Owner: is this the charity's own photo, and is there consent? |
| Last year's Ramadan appeal and Ramadan distribution graphics | No | Not needed: they advertise last year's appeal (now Ramadan 2027) |

**Resolved by 5 December 2026 (§5):** the media library contained **one PDF that appeared to be a personal payslip** ("Your pay summary"). It is publicly reachable. The owner should delete it from WordPress (Media → Library) as soon as possible. It is not, and will not be, on the new site.

## 4. What is left for the launch gate

- Kaffarah guide (scholar), privacy wording (T-044), Turnstile (T-045), Gift Aid Sheet (T-046), online checkout (T-014, or a decision to launch with bank transfer only), analytics (T-022 to T-027).
- Three photo decisions above.
- Google Search Console export, to finish the old-address list (gate item 2).
- Treasurer's fund codes and the CEO's sign-off on the test site (gate item 6).

## 5. Re-audit (5 December 2026)

Read-only checks of the live WordPress site (public sitemap and public REST API). Nothing on the WordPress site was changed.

| Check | Result | Action |
|---|---|---|
| Sitemap against the old-address inventory (`npm run legacy:check`) | 37 sitemap addresses, all in the inventory | None |
| Published WordPress pages (REST API), compared with the inventory | 21 pages. One is missing from the sitemap and the inventory: `/blog`, an empty blog page (the site has no posts) | Added to the inventory; redirects (308) to the home page in `public/_redirects` |
| Posts | None published | None |
| Media library | 109 files: 65 JPEG, 32 PNG, 2 MP4, 1 WebP. **No PDF**, so the payslip PDF reported in §3 has been removed | Owner: if Google indexed it, ask Search Console to remove the old address |
| WordPress system addresses (`/feed/`, `/category/…`, `/author/…`, `?s=` search, `/wp-json/`) | Feeds and categories redirect within WordPress; the rest are WordPress internals | None: the new site has no feeds, search or API, so they return 404 after cutover. No redirect needed unless Search Console shows traffic |

**What has changed since 2 December:**
- Analytics is now Cloudflare Web Analytics (T-025), after the privacy check (T-026). The PostHog tasks are on hold (T-060).
- Online checkout (T-014) and the Gift Aid form switch-on (T-046) are paused by the Gift Aid freeze (T-060). Gate item 4 can't be ticked until the owner decides one of these:
  - launch with bank transfer only and the Gift Aid form switched off (the old site's Contact Form 7 Gift Aid form is deliberately dropped, and donors use the paper or emailed form meanwhile); or
  - wait for the freeze to end.

**Still open:**
- **Decisions for the owner:**
  - the Kaffarah guide (scholar);
  - privacy wording (T-044);
  - the three photo decisions in §3;
  - the launch decision above.
- **Setup:** Turnstile (T-045), the Google Search Console export (gate item 2), and the Treasurer's fund codes with the CEO's sign-off (gate item 6).
