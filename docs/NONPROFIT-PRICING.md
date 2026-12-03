# Nonprofit pricing and eligibility register (checked 3 December 2026)

Supports `docs/COMMERCIAL-VIABILITY.md` and matches the Pricing sheet in `docs/commercial-model.xlsx`, where the IDs are used in formulas.

**Scope: a selected-provider survey, not a list of every published nonprofit rate.** A provider was included if it met at least one of these criteria:
1. It supplies a service the MVP needs: hosting, CDN and security, database, storage, email, monitoring, analytics, developer tooling or an AI gateway.
2. It sells AI models a charity might use through the platform: Anthropic, with OpenAI for comparison.
3. It runs a widely used nonprofit programme a UK charity could apply to: Google, Microsoft, AWS, Cloudflare, GitHub, Sentry, Twilio, Claude and OpenAI.

Other providers with similar services or nonprofit offers exist and were not surveyed.

## How to read this

**Status**
- **Verified:** read on the provider's own page on the date shown.
- **Partly verified:** read from a secondary copy of the provider's own page, such as a search-engine copy, because direct access was blocked.
- **Unknown:** couldn't be verified. No rate is recorded, and none is assumed.

**Who an offer is for**
- The platform's legal form is not decided yet (`docs/PRODUCT-STRATEGY.md` §6a). A community interest company would not be a charity, so a charity's nonprofit offer is never assumed to apply to the platform. If the project became a registered charity, some offers might apply, but each would need an application.
- Where no nonprofit offer applies to the platform, the model uses the standard commercial price.

**Prices** are in US$ as published, excluding tax, and converted at assumption A26 (£0.80).

**Renewal** is the provider's stated renewal or expiry rule, or "not stated".

## 1. Services the platform pays for (used in the model at standard prices)

| ID | Category | Offer | Standard price | Nonprofit offer | Can our platform use it? | Status and source |
|---|---|---|---|---|---|---|
| P1 | Hosting and compute | Cloudflare Workers Paid | US$5 a month minimum per account; 10M requests and 30M CPU ms included, then US$0.30 per million requests and US$0.02 per million CPU ms; no egress charges | None found | Yes, at standard price | Verified: <https://developers.cloudflare.com/workers/platform/pricing/> |
| P2 | CDN, WAF, DDoS | Cloudflare Pro | US$20 a month per domain (Business US$200) | Project Galileo only (P25) | Yes, at standard price | Verified: <https://www.cloudflare.com/plans/> |
| P3 | Storage | Cloudflare R2 Standard | US$0.015 per GB-month; operations US$4.50 (Class A) and US$0.36 (Class B) per million; egress free | None found | Yes, at standard price | Verified: <https://developers.cloudflare.com/r2/pricing/> |
| P4 | AI gateway and security | Cloudflare AI Gateway | Core features free on all plans (analytics, caching, rate limiting, DLP scanning). Logs follow Workers Logs pricing for gateways created from 24 Sep 2026. Guardrails are billed as Workers AI inference | n/a | Yes | Verified: <https://developers.cloudflare.com/ai-gateway/reference/pricing/> |
| P5 | Analytics | Cloudflare Web Analytics | Free | n/a | Yes | Verified: <https://www.cloudflare.com/web-analytics/> |
| P6, P7 | Database | Neon Launch | US$0.106 per CU-hour; US$0.35 per GB-month; London region (aws-eu-west-2) listed | None found. Startup Program offers up to US$100k credits to early-stage startups, but this needs an application and is not assumed | Yes, at standard price | Verified: <https://neon.com/pricing>, <https://neon.com/docs/introduction/regions> |
| (alternative) | Database | Supabase Pro | US$25 a month including US$10 compute credit; Team US$599 a month | None found | Yes; not used in the model | Verified: <https://supabase.com/pricing> |
| P8 | Monitoring | Sentry Team | US$26 a month, billed annually (Business US$80) | Sentry for Good gives a sponsored account to registered 501(c)(3) non-profits, at Sentry's discretion | **No.** Sentry says "if you make profit then you do not qualify" | Verified: <https://sentry.io/pricing/>, <https://sentry.io/for/good/> |
| P9 to P11 | Email | Postmark Basic | US$15 a month for 10,000 emails, then US$1.80 per 1,000 (Pro US$16.50, Platform US$18.00) | None found. A US$75 credit for launched, bootstrapped products is not assumed | Yes, at standard price | Verified: <https://postmarkapp.com/pricing> |
| P12 | Developer tooling | GitHub Team | US$4 per user a month, billed per user. New yearly customers paying by card or PayPal pay US$3.67 for the first 12 months, after which the price may change with 30 days' notice. The model uses US$4 | Free Team plan and 25% off Enterprise Cloud for validated nonprofits. The Enterprise coupon expires after 3 months and is limited to one organisation | **No.** Our company is not a nonprofit | Partly verified, 3 Dec 2026. The price comes from a search-engine copy of <https://github.com/plans>, because github.com can't be reached from this environment. Per-user billing is confirmed at <https://docs.github.com/en/get-started/learning-about-github/githubs-plans>. The nonprofit offer is verified at <https://docs.github.com/en/nonprofit> |

## 2. AI inference (paid by each charity; outside platform margin)

| ID | Offer | Standard price (per million tokens) | Nonprofit offer | Who pays | Status and source |
|---|---|---|---|---|---|
| P13, P14 | Anthropic API, Haiku 5.5 | Input US$0.10, output US$0.50 (prompts up to 100k tokens); batch 50% off; US-only inference at 1.1x | None found for API usage | The charity: its own API key (preferred), or metered pass-through at cost | Verified: <https://claude.com/pricing> |
| P15, P16 | Anthropic API, Sonnet 5.5 | Input US$2, output US$10 | None found for API usage | The charity | Verified: <https://claude.com/pricing> |
| P17, P18 | Anthropic API, Opus 5.5 | Input US$4, output US$20 | None found for API usage | The charity | Verified: <https://claude.com/pricing> |
| P28, P29 | OpenAI API, gpt-6-luna (comparison) | Input US$0.10, output US$0.50 (short context; batch and flex processing cost less) | None listed on the API pricing page | The charity | Verified: <https://developers.openai.com/api/docs/pricing> |
| P30, P31 | OpenAI API, gpt-6.2-sol (comparison) | Input US$2, output US$10 | None listed | The charity | Verified: same page |
| P32, P33 | OpenAI API, gpt-6.2-astra (comparison) | Input US$8, output US$40 | None listed | The charity | Verified: same page |

## 3. Offers a charity can use for its own accounts (not usable by the platform)

| ID | Offer | Standard price | Nonprofit price or credit | Eligibility | Geography | Account ownership | Restrictions | Renewal | Status and source |
|---|---|---|---|---|---|---|---|---|---|
| P19 | Claude Team plan | US$20 per seat a month annually (US$25 monthly) | Claude for Nonprofits: US$8 per user a month; US$3 in low- or middle-income countries; Enterprise by quote | Verified nonprofit through Goodstack; 2 to 150 seats self-serve | Global | The charity's own Claude organisation | Minimum 2 seats; usage limits apply | Monthly or annual | Verified: <https://claude.com/solutions/nonprofits> |
| P20 | OpenAI ChatGPT Business or Enterprise (staff seats; API prices are P28 to P33) | Not captured | Up to 75% off (update of 6 Feb 2026; originally 20% off Business and 50% off Enterprise); through sales | Nonprofits, by application | Not stated | The charity's own workspace | Discount level set by sales | Not stated | Nonprofit offer verified: <https://openai.com/index/introducing-openai-for-nonprofits/> |
| P21 | Google Workspace for Nonprofits | Not captured | Free; Business Standard 75%+ off; Business Plus 72%+ off; Enterprise 70%+ off | England and Wales: registered with the Charity Commission (also OSCR, NICC, HMRC-exempt charities, churches). Verified by Goodstack. Not government, hospitals or schools | United Kingdom listed | The charity's own domain. Its website must clearly relate to the charity, showing the charity ID and an address and/or a mission statement | Domain review takes 3 to 5 working days | Not stated | Verified: <https://support.google.com/nonprofits/answer/3367223>, <https://support.google.com/nonprofits/answer/3215869> |
| P22 | Google Cloud for nonprofits | Standard Google Cloud rates (not captured) | **Unknown.** Google for Nonprofits lists its no-charge products as Workspace for Nonprofits, Ad Grants, the YouTube Nonprofit Program and Google Maps Platform credits. It lists no Google Cloud credit | Google for Nonprofits eligibility (P21) | United Kingdom listed | The charity's own account | Unknown | Unknown | Unknown, checked 3 Dec 2026: <https://www.google.com/nonprofits/>. The Google Cloud nonprofit page, <https://cloud.google.com/nonprofits>, didn't render |
| P23 | Microsoft Azure Sponsorship grant | Pay-as-you-go | US$2,000 of credit a year | Nonprofit with legal status equivalent to 501(c)(3), validated by a third party. Not government. One grant tenant per organisation. No sharing of licences with ineligible organisations | Global | The charity's tenant, activated by its primary contact | First-party Azure only (not reserved instances, marketplace or support). Must be activated within 90 days | Annual. Renewable from 30 days before expiry; otherwise it lapses to pay-as-you-go | Verified: <https://learn.microsoft.com/en-us/industry/nonprofit/microsoft-for-nonprofits/claim-activate-nonprofit-azure-grant>, renewal: <https://learn.microsoft.com/en-us/industry/nonprofit/microsoft-for-nonprofits/renew-azure-grant>, eligibility: <https://learn.microsoft.com/en-us/industry/nonprofit/microsoft-for-nonprofits/eligibility> |
| P24 | AWS Nonprofit Credit Program | On demand | Up to US$5,000 of promotional credit | US 501(c) types listed; other countries through TechSoup partner NGOs | Global through partners | The charity's own AWS account | On-demand services only (not reserved instances, Marketplace, support or domain registration) | One request per fiscal year (1 Jul to 30 Jun); credit valid at least 1 year | Verified: <https://aws.amazon.com/government-education/nonprofits/nonprofit-credit-program/> |
| P25 | Cloudflare Project Galileo | Business plan US$200 a month | Business-plan services free (DDoS, WAF, CDN, DNS; Workers on request) | At-risk public-interest organisations (arts, human rights, civil society, journalism, democracy), approved by partner organisations | Global | The participant's own account | At Cloudflare's discretion; not a general charity discount | Not stated | Verified: <https://www.cloudflare.com/galileo/>, <https://www.cloudflare.com/impact-portal/> |
| P26 | Twilio.org Impact Access Program | Standard Twilio rates | Discounts and free units, which never expire; discount levels not published | 501(c)(3) organisations, international equivalents, social enterprises "and more"; Goodstack | Global | The organisation's own account | By application (2 to 5 business days) | Not stated | Verified: <https://www.twilio.org/en-us/support-and-resources/impact-access-program>. Social enterprises are listed, so our company might qualify; this is not assumed, and SMS is not in the MVP |
| P27 | Charity Digital (UK distributor of donated software) | n/a | Unknown (the site refused the request) | Not captured | United Kingdom | Not captured | Not captured | Not captured | Unknown: <https://www.charitydigital.org.uk/> |

## 3a. Free plans for the founder-funded bootstrap (MWT the only charity)

These keep the founder's cash costs low while MWT is the only charity using the platform (Phases sheet, A43). They are free plans for anyone, not nonprofit offers. The Low case assumes the pilot outgrows them and pays the standard services in §1.

| ID | Offer | Price and limits | Status and source |
|---|---|---|---|
| P34 | Cloudflare Workers Free | US$0; 100,000 requests a day, 10 ms of CPU time per request | Verified: <https://developers.cloudflare.com/workers/platform/pricing/> |
| P35 | Neon Free | US$0; 100 CU-hours and 1 GB of storage per project; scales to zero; permanent, not a trial | Verified: <https://neon.com/pricing> |
| P36 | Sentry Developer | US$0; one user | Verified: <https://sentry.io/pricing/> |
| P37 | Postmark free allowance | US$0; 100 emails a month. That is below the pilot's assumed 300 a month (A28), so Postmark Basic (P9, US$15 a month) is used | Verified: <https://postmarkapp.com/pricing> |
| P38 | GitHub Free for personal accounts | US$0; unlimited private repositories with a limited feature set | Verified: <https://docs.github.com/en/get-started/learning-about-github/githubs-plans> |

## 4. What this means

- **Bootstrap:** free plans (§3a) bring the founder's yearly cash cost during the MWT pilot down to about £190 (Medium), mostly email.
- **Platform costs:** no verified nonprofit offer lowers them. Sentry and GitHub exclude profit-making organisations. Microsoft forbids sharing granted licences with ineligible organisations. Every other offer is tied to the charity's own account.
- **Charity savings:** the offers mainly cut the cost of a charity's own staff tools (Workspace, Claude or ChatGPT seats, cloud credits). Neither Anthropic nor OpenAI lists a nonprofit discount on API tokens, so the charity's AI inference is modelled at standard API rates. OpenAI's comparable models cost the same as Anthropic's, except gpt-6.2-astra, which is twice Opus 5.5.
- **Applications, not assumptions:** Neon's startup credits, Postmark's credit and Twilio's social-enterprise eligibility might apply to our company. Each needs an application, and none is in the model.
- **Still unknown:** Google Cloud's nonprofit credit, Charity Digital's catalogue and OpenAI's standard ChatGPT seat price. None is used in the model.
- **Before quoting a price:** check again. Prices and offers change, and none of this is a contract quote.
