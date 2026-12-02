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
| Contact Form 7: contact form (asked for phone, postal address and a quiz answer) | `/contact-us/` form: no phone or postal address; spam check by Turnstile; queries kept in a private Sheet | Replaced; Turnstile to switch on (T-045) |
| Contact Form 7: Gift Aid form (emailed to the charity) | Online declaration form, saved to a private Gift Aid Sheet | Built, switched off until set up (T-046) |
| WooCommerce, product add-ons, checkout fees, WC Donation Platform, PayPal Payments | Online checkout | **Pending (T-014).** Bank transfer meanwhile. PayPal account still current |
| Jetpack (stats) | Privacy-friendly analytics | **Pending (T-022 to T-027)**, after the privacy policy update |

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

**Urgent, on the live site now:** the media library also contains **one PDF that appears to be a personal payslip** ("Your pay summary"). It is publicly reachable. The owner should delete it from WordPress (Media → Library) as soon as possible. It is not, and will not be, on the new site.

## 4. What is left for the launch gate

- Kaffarah guide (scholar), privacy wording (T-044), Turnstile (T-045), Gift Aid Sheet (T-046), online checkout (T-014, or a decision to launch with bank transfer only), analytics (T-022 to T-027).
- Three photo decisions above.
- Google Search Console export, to finish the old-address list (gate item 2).
- Treasurer's fund codes and the CEO's sign-off on the test site (gate item 6).
