# Commercial viability: Gift Aid-led charity SaaS (3 December 2026)

Companion to `docs/PRODUCT-STRATEGY.md`. Supporting files:
- **Financial model:** `docs/commercial-model.xlsx`. It uses live formulas, and every price and assumption has its own cell. Its Checks sheet must read ALL PASS.
- **Nonprofit pricing register:** `docs/NONPROFIT-PRICING.md`, a selected-provider survey that matches the model's Pricing sheet.

How each number is labelled:
- **[Fact]** is published.
- **[Derived]** is our arithmetic on published data.
- **[Price]** is a provider's published standard price (register IDs P1 to P38).
- **[Assumption]** is not published. Assumptions are numbered A1 to A42 in the register (§11).
- **[Pricing input]** is a pricing choice for the owner to decide.

Nothing below is the actual performance of any charity.

## 1. Executive summary

**Funding model (owner's correction, 3 December 2026).** The project is founder-funded and bootstrapped:
- **The founder pays the initial development and infrastructure costs personally, and volunteers the engineering time.**
- **MWT pays nothing.** It is not funding development, paying the founder or providing a development allowance, and no MWT funding or development revenue is recorded.
- **MWT is the first and only pilot charity, and a beneficiary.** The aim is to prove the platform meets MWT's needs, then offer it to other charities for a reasonable fee.
- **The long-term aim is a sustainable community technology project.** Revenue pays for infrastructure, development, support and, in time, paid roles, and surplus is reinvested rather than distributed.

Details: §13 and the Phases sheet. Figures are Medium case (Low to High in brackets) unless stated.

**1. The bootstrap: what it costs, and who pays.** It lasts 12 months (9 to 15; A39), with MWT as the only charity.

| Bootstrap item | Medium | Treated as |
|---|---|---|
| Production services on free plans, plus Postmark Basic for email (P34 to P38, P9) | £144 | Personal cash |
| Domain and sundries (A44) | £50 | Personal cash |
| **Bootstrap cash expenditure** | **£194** (£123 to £1,990) | **Personal cash** |
| Launch set-up and specialist advice before charging other charities (A41) | £10,000 (£6k to £15k) | Personal cash, unless a grant is found |
| Voluntary founder hours: 1,518 engineering and 210 other | 1,728 hours (842 to 3,132) | Voluntary, not cash |
| **Economic value of the voluntary hours** (A30, A11) | **£76,350** (£32.7k to £153.9k) | Memo only, never cash |

The build is not free. Its full economic cost is about **£76.5k**: almost all of it is the founder's voluntary time, valued at the engineering rate assumption (A30). Bootstrap development is not counted again in later costs.

**2. What MWT receives.**
- **The platform:** declaration capture, matching with review, HMRC claim preparation, the claim and payment ledger, and reporting.
- **Support:** hosting, onboarding and support during the pilot, at no cost to MWT.
- **Documented usage rights**, in writing, that survive any change of owner (`docs/PRODUCT-STRATEGY.md` §6b).
- **Its own content, data and branding**, which stay MWT's.

Whether MWT pays anything after the pilot is for independent MWT trustees (Inputs B47, default £0).

**3. After launch: yearly shared costs, and the paying charities needed.** The fee model and charity-paid AI are unchanged. Charities needed (Medium, 10% fee):

| Staffing level | Yearly costs | Small-charity mix (A20) | £100k+ mix |
|---|---|---|---|
| 0. Volunteer-run: founder does engineering, admin and half of support | £12.6k | 41 | 18 |
| 1. Paid support and operations; engineering and admin volunteered | £13.6k | 80 | 25 |
| **2. No unpaid labour:** paid maintainer (0.4 FTE) and admin | **£48.6k** | **287** | **88** |
| 3. Growth team: level 2 plus 0.6 FTE engineering and a 0.5 FTE coordinator | £122.5k | 724 | 221 |

- **At a 20% fee**, level 2 needs 162 charities with the small-charity mix, or 58 with the £100k+ mix.
- **Founder's time at level 0** is about 870 to 1,230 voluntary hours a year from 10 to 100 charities, roughly 0.5 to 0.75 FTE.

**4. When the project can pay for its operations without the founder's unpaid labour.** That point is level 2: zero or better, sustained to year 5.
- **Medium, 10% fee, small-charity mix:** not within 5 years at up to 100 charities. It can run volunteer-led, cash-positive from year 2 or 3 at 50 to 100 charities, but only with about 0.6 to 0.75 FTE of unpaid founder time.
- **Medium, 10% fee, £100k+ mix, 100 charities reached in 2 years:** from year 3.
- **Medium, 20% fee, £100k+ mix, 100 charities in 2 years:** from year 2.
- **High case:** from year 1 at 100 charities. A growth team (level 3) is affordable only in the High case with a £100k+ mix: from year 2 at 100 charities at a 10% fee.
- **Until level 2 is reached,** someone other than MWT must cover the shortfall: the founder (cash or time), grants or social investment. The cash shortfall is about £25k to £29k over 5 years at 50 to 100 charities with the small-charity mix.

**5. Structure, IP and governance decisions.**
- `docs/PRODUCT-STRATEGY.md` §6a compares a CIC limited by guarantee, a CIC limited by shares, a charity (CIO or charitable company) and a charity-owned trading subsidiary. It doesn't assume a CIC is right.
- §6b compares three IP options:
  - the founder owns the IP during the bootstrap, then licenses it
  - the reusable platform IP is transferred to a CIC
  - MWT owns the IP and licenses it
- §6c covers the founder's position as an MWT trustee, conflicts of interest, independent trustee decisions, and keeping MWT's and the project's finances, accounts and data separate.

No legal conclusions are drawn. Each matter is flagged for specialist advice.

### 1.1 Go/no-go for paid operations

**Verdict: no-go for the current plan as a self-sustaining business at up to 100 charities.** A conditional go is possible for a pilot aimed at charities over £100k income, provided pilot audits confirm the recovery assumptions. Viability means a year 3 result of zero or better: recurring revenue only, after historical recovery has gone.

Three measures are used:
- **Before development labour:** platform costs and paid support, but no engineering.
- **Cash surplus:** as above, but unpaid founder work is removed. That is all engineering and administration, plus half of onboarding, support and AI operations (A34).
- **Fully costed:** every hour paid at market rates (A30 to A33).

A cash surplus that depends on unpaid founder time is not a sustainable profit.

**Year 3 result, Medium case, 10% fee:**

| Charities | Small-charity mix (A20): cash surplus | Small-charity mix: fully costed | £100k+ mix: cash surplus | £100k+ mix: fully costed |
|---|---|---|---|---|
| 10 | −£9.9k ✗ | −£46.9k ✗ | −£6.8k ✗ | −£43.8k ✗ |
| 25 | −£6.1k ✗ | −£44.8k ✗ | +£1.7k ✓ | −£37.0k ✗ |
| 50 | +£0.2k ✓ | −£41.3k ✗ | +£15.8k ✓ | −£25.8k ✗ |
| 100 | +£12.8k ✓ | −£34.5k ✗ | +£43.9k ✓ | −£3.3k ✗ |

The £100k+ columns come from the same workbook with Inputs B7:B11 set to 0/0/40/40/20%. The default (A20) columns are on the Summary sheet as delivered.

**The other cases:**
- **Low case:** loses money at every size, fee and mix, in both views.
- **Medium case, £100k+ mix, 20% fee:** fully costed becomes viable only at 100 charities: +£19.8k in year 3 and +£50.0k over 3 years. At 50 charities it is −£14.2k.
- **High case:** fully costed is viable at 100 charities with the small-charity mix (+£17.0k at 10%). With the £100k+ mix it is viable from 50 charities (+£23.9k at 10%).

**Why:**
- Each charity's Gift Aid gap is small.
- Support and insurance outweigh infrastructure: production services cost about US$113 a month.
- Fully costing adds £35k a year from year 2 in the Medium case (0.4 FTE of engineering plus administration), and £65k in year 1.

**Which charities are viable customers (Medium case):**
- **£100k income and over:** viable, both for the platform and for the charity.
- **Under £100k:** not viable under either pricing structure tested (§8). A free entry tier with a fee cap leaves these charities better off, but each still costs the platform £50 to £75 a year.

Year 3 is a steady commercial year in both views. The Portfolio and Summary sheets' year-1 fully-costed figure values build engineering (A31) as a cost. Under the bootstrap model that work is the founder's voluntary contribution (§13), so don't add the two.

**Decisions for the owner:** §10.

## 2. Published facts used

| | Under £10k | £10k–£100k | £100k–£500k | £500k–£1m | £1m+ | Source |
|---|---|---|---|---|---|---|
| Registered charities with income on record **[Fact, counted]** | 59,272 | 60,020 | 28,392 | 6,069 | 9,399 | Charity Commission register download, 3 Dec 2026 (172,101 registered; 8,948 without income) |
| Median income **[Derived]** | £2,000 | £27,924 | £193,034 | £687,276 | £2.74m | same |
| Recognised by HMRC for Gift Aid, register flag **[Derived]** | 23% | 43% | 57% | 63% | 68% | same (share of charities answering) |
| Donations and legacies as % of income **[Fact; three bands combined by us]** | 56.3% | 41.3% | 47.1% | 44.0% | 29.9% | Charity Commission, Annual Return 2024 analysis |
| Legacies as % of donations and legacies **[Derived]** | n/a | n/a | n/a | 7.5% | 13.0% | Register Part B (charities over £500k only) |

National figures and rules:
- **Gift Aid paid:** HMRC paid £1.88bn of Gift Aid to 67,650 UK organisations in the tax year to April 2026. **[Fact]** (HMRC charity tax relief statistics, July 2026)
- **Most claimants are small:** 45,060 of those organisations (67%) received £5,000 or less, and together they received about £60m (3% of the total). **[Derived from HMRC Table 2]**
- **Unclaimed estimate:** about £560m a year is the most-cited figure, from the Charity Finance Group and Charity Tax Group. It is a sector estimate, not an official statistic. **[Fact: published estimate]**
- **Claim time limit:** claims must be made within 4 years of the end of the tax year (charitable trusts) or the accounting period (other charities). **[Fact]** (HMRC guidance, Chapter 6.5.1)
- **Retrospective declarations:** a declaration can cover gifts made in the previous 4 years. **[Fact]** (HMRC Chapter 3)
- **Audit trail:** each claimed donation needs an auditable link to a valid declaration. A transcribed database entry alone doesn't prove the donor made the declaration. Invalid claims are repaid with interest and possibly penalties. **[Fact]** (HMRC 3.6.5, 3.7.2)
- **Gift Aid Small Donations Scheme:** at most £2,000 of top-up a year per charity, on cash or contactless gifts of £30 or less. **[Fact]**
- **Difficulty claiming:** 20% of 100 charity leaders surveyed found claiming Gift Aid difficult, and 90% had registered. **[Fact: small survey]** (Charity Finance Group, 2024)

## 3. From income to recoverable Gift Aid (per median charity, Medium case; Low to High range)

For each band, the model works down from income: income × donations-and-legacies share (fact) × (1 − legacy share) × individual share (A2) × Gift Aid-eligible share (A3) × 25p per £1 (fact). Donations and legacies as a whole are never treated as eligible. The heading also covers grants, corporate gifts and Gift Aid itself, which A2 removes.

| £ per year | Under £10k | £10k–£100k | £100k–£500k | £500k–£1m | £1m+ |
|---|---|---|---|---|---|
| Individual donations | 709 (546–873) | 6,643 (4,982–8,303) | 47,455 (34,512–60,397) | 139,771 (97,840–181,703) | 357,116 (249,981–464,250) |
| Potential eligible Gift Aid | 106 (68–153) | 996 (623–1,453) | 7,118 (4,314–10,569) | 20,966 (12,230–31,798) | 53,567 (31,248–81,244) |
| Already claimed (A4) | 27 | 448 | 4,271 | 14,676 | 42,854 |
| Unclaimed each year | 80 (44–130) | 548 (280–945) | 2,847 (1,294–5,285) | 6,290 (2,446–12,719) | 10,713 (3,125–20,311) |
| Recoverable each year, recurring (A5) | 40 (13–91) | 274 (84–661) | 1,424 (388–3,699) | 3,145 (734–8,903) | 5,357 (937–14,218) |
| Historical recoverable, one-off (A6, A7) | 60 (9–208) | 411 (56–1,511) | 2,135 (259–8,456) | 4,717 (489–20,351) | 8,035 (625–32,498) |

**Gift Aid administration maturity.** On the register, Gift Aid recognition rises from 23% of charities under £10k to 68% over £1m. HMRC's figures show that two-thirds of claimants receive £5,000 or less a year. Both suggest that small charities claim little or nothing. For the larger bands, capture rates (A4) are set so the all-charity totals match HMRC's figures (§4).

**Historical recovery is limited by evidence, not only by time.** HMRC allows about 4 years, but recovery needs either an unclaimed valid declaration, or a donor who is still reachable and makes a declaration covering past gifts, plus an audit trail for each gift. Anonymous cash can't be recovered. The model therefore recovers only 10% to 40% of the historical gap (A7), over 2 to 4 past years (A6).

## 4. Market size (England and Wales, top-down)

The model applies the same chain to the total income of every registered charity (Market sheet).

| Medium case | All charities | Charities under £1m |
|---|---|---|
| Eligible Gift Aid each year | £2.34bn | £0.45bn |
| Already claimed | £1.78bn (95% of HMRC's UK total) | £0.27bn |
| Unclaimed each year | £0.56bn (equal to the sector estimate, by calibration) | £184m |
| Recoverable each year by a platform | £281m | £92m |
| Historical recoverable stock (one-off) | £421m | £138m |

- **How Medium was calibrated:** it is the only scenario consistent with both HMRC's total and the sector estimate. It was calibrated to them, so it isn't independent proof.
- **Low and High:** for charities under £1m, they give £84m and £341m of annual unclaimed Gift Aid. Low understates claimed Gift Aid against HMRC (63%), and High overstates it (132%). Both bracket the uncertainty for an individual charity rather than describing the whole market.
- **Main conclusion:** the gap is spread thinly across about 150,000 small charities. Over 80% of the annual unclaimed value is in charities with income over £1m, which have more in-house finance capacity.

## 5. Costs (Costs sheet)

All platform costs use standard commercial prices **[Price]**. A charity's nonprofit discount is never applied to shared platform infrastructure (§5.1). US$ prices are converted at £0.80 (A26).

| Category | What is included | Medium | Low / High |
|---|---|---|---|
| **1. Fixed platform** | Production services: Cloudflare Workers Paid US$5 (P1), Cloudflare Pro US$20 (P2), always-on database compute 0.5 CU (A17 × P6) US$38.69, Sentry Team US$26 (P8), Postmark Basic US$15 (P9), GitHub Team 2 seats US$8 (P12, partly verified). Analytics (P5) and AI Gateway core (P4) are free. | US$112.69 a month | US$155 / US$93 |
| | Non-production environments and contingency (A22) | +50%: £1,623 a year in total | £2,983 / £1,120 |
| | Shared AI platform operations: gateway, orchestration, metering, budgets, alerts, hard limits, security review (A24; plus A29 in pass-through mode) | 4 h a month: £1,680 a year | £3,360 / £840 |
| | Insurance, compliance, accounting and legal (A18) | £10,000 a year | £15,000 / £7,000 |
| | **Total fixed** | **£13,303 a year** | £21,343 / £8,960 |
| **2. Shared variable** | Emails above the 10,000 a month included (P10, P11); billing and collection at 1.5% of revenue (A16) | Email overage starts above about 33 charities | |
| **3. Per charity** | Database storage (A14 × P7) and object storage (A27 × P3) | £2.40 a year | £4.80 / £1.13 |
| | Support (A13 × A11) | £280 a year | £420 / £175 |
| | Onboarding, first year only (A12 × A11) | £350 | £560 / £210 |
| **4. Charity-paid AI (memo)** | Inference priced on the model in Inputs B17 (0 = none), at A15/A25 volumes. Outside platform revenue, costs and gross margin (§6) | £86 a year per charity (Sonnet 5.5) | £173 / £43 |
| **5. Development and founder labour** | Engineering: A31 FTE in year 1 and A32 FTE after, at A30 per FTE. Security, compliance and administration: A33 hours at A11. Counted only in the fully-costed view (§7) | £60,000 in year 1, then £30,000 a year; administration £5,040 a year | Year 1 £85,000 / £39,000 |
| **6. Optional services** | Backlog review and paper declaration digitisation (Inputs rows 21 to 22). Reported separately, never in the core result | Not priced yet: zero | |

### 5.1 Nonprofit offers and the platform

The register (`docs/NONPROFIT-PRICING.md`) is a selected-provider survey. A provider was included if it supplies a service the MVP needs, sells AI models a charity might use, or runs a widely used nonprofit programme a UK charity could apply to. It isn't a complete list of nonprofit rates.

- **Offers that exclude us explicitly:**
  - Sentry for Good: "if you make profit then you do not qualify".
  - GitHub for Nonprofits: registered nonprofits only.
  - Microsoft for Nonprofits: no sharing licences with ineligible organisations; one tenant per organisation.
- **Offers tied to the charity's own account:**
  - Google Workspace for Nonprofits
  - Azure grant (US$2,000 a year)
  - AWS credits (up to US$5,000)
  - Claude for Nonprofits (US$8 per user)
  - OpenAI for Nonprofits (up to 75% off ChatGPT seats)

  These can't fund our multi-tenant platform.
- **Offers not assumed:**
  - Neon's startup credits and Postmark's bootstrapped-product credit.
  - Twilio's Impact Access Program, which lists social enterprises.

  Each needs an application.
- **Gaps from the last round:**
  - **OpenAI API:** prices are now verified (P28 to P33), and no nonprofit API discount is listed.
  - **GitHub Team:** US$4 per user is partly verified, from a search-engine copy of github.com/plans.
  - **Google Cloud:** the nonprofit credit is unknown. Google for Nonprofits lists no Google Cloud credit among its no-charge products, and no rate is assumed.

### 5.2 How charity AI is handled

- **Preferred (Inputs B16 = 1):** the charity enters its own API key, and its provider bills it directly. We never receive or pay this money. Our gateway enforces the charity's budget and limits.
- **Alternative (B16 = 2):** metered pass-through at cost, with per-charity budgets, usage reports, alerts and hard limits. The recharge is shown outside revenue, and any collection fee is passed on. The model adds 2 staff hours a month (A29) for invoicing and reconciliation.
- **Either way**, charity-specific inference is excluded from gross margin. The shared gateway (P4, free core features), orchestration, metering and security review are platform operating costs (A24).

## 6. AI cost scenarios (AI sheet)

These costs are the charity's, not the platform's. AI is optional in every pricing tier.

**Usage assumptions [Assumption]:**

| Usage level | Tokens a month | Typical tasks a month |
|---|---|---|
| Low | 1M input, 0.25M output | about 200 |
| Medium | 2M input, 0.5M output | about 400 |
| High | 4M input, 1M output | about 800 |

A typical task is a donor message draft or a match explanation, with about 5,000 input and 1,250 output tokens (A37, A38). These volumes are not measured; the pilot should measure them.

**Annual AI cost per charity, standard API prices, no batch discount:**

| Model | Low usage | Medium usage | High usage |
|---|---|---|---|
| No AI | £0 | £0 | £0 |
| Claude Haiku 5.5 (P13, P14) | £2 | £4 | £9 |
| Claude Sonnet 5.5 (P15, P16) | £43 | £86 | £173 |
| Claude Opus 5.5 (P17, P18) | £86 | £173 | £346 |
| Comparison: OpenAI gpt-6-luna / gpt-6.2-sol / gpt-6.2-astra | £2 / £43 / £173 | £4 / £86 / £346 | £9 / £173 / £691 |

**What the charity pays in total**, platform charges plus its own AI, is shown separately from platform revenue in the Tiers sheet:
- **Medium case, tiered pricing, Sonnet at medium usage:** a £10k–£100k charity pays about £27 to the platform and £86 for AI, against £274 of extra Gift Aid.
- **Under £10k:** the same AI spend turns a +£36 gain into a −£50 loss. Haiku-class models remove almost all of that cost.

## 7. Development and founder costs (Costs section 5; Portfolio and Summary)

| Measure | What is deducted | Medium case |
|---|---|---|
| Before development labour | Platform costs, paid support and onboarding, acquisition | as in §9 |
| Cash operating surplus | As above, but unpaid founder work is removed: all engineering and administration, plus A34 (50%) of onboarding, support and AI operations | adds back half the support labour |
| Fully-costed operating profit | Everything paid at market rates. Engineering A30 (£75,000 per FTE, assumed) × A31 (0.8 FTE in year 1) and A32 (0.4 FTE after). Security, compliance and administration A33 (12 hours a month at £35) | −£65.0k in year 1, then −£35.0k a year |

- **3-year fully-costed result, Medium, 10% fee:**
  - Small-charity mix: about −£175k at every size from 10 to 100 charities.
  - £100k+ mix: −£56k at 100 charities (+£50k at a 20% fee).
- **Bootstrap:** these 3-year totals include the MVP build in year 1 (A31). Under the founder-funded model, that build is the voluntary bootstrap (§13), so these totals overlap its economic value and must not be added to it.
- **Sources:** the engineering rate and FTE levels are assumptions, not published market data. Check them against recruiter quotes or ONS earnings data before relying on the fully-costed view.

## 8. Small-charity pricing (Tiers sheet)

**Tiered option [Pricing input]**, compared with current pricing:
- **Free entry tier** for charities under £100k (Inputs rows 32 to 36): self-serve, no AI, 2 support hours a year (A35) and 3 onboarding hours (A36).
- **Standard tier** for £100k+, at the current subscriptions.
- **Success fee:** 10%, charged only on Gift Aid received and attributable to the platform.
- **Optional AI**, paid by the charity.
- **Fee cap:** total charges in a year can't exceed 25% of the attributable Gift Aid received that year (proposed default; Inputs B29).

**Steady state per charity, Medium case, 10% fee:**

| | Under £10k | £10k–£100k | £100k–£500k | £500k–£1m | £1m+ |
|---|---|---|---|---|---|
| Platform contribution, current pricing | −£225 | −£83 | +£207 | +£613 | +£1,127 |
| Platform contribution, tiered pricing | −£74 | −£51 | +£63 | +£487 | +£1,032 |
| Charity net gain without AI, current | −£24 | +£67 | +£921 | +£2,230 | +£3,921 |
| Charity net gain without AI, tiered | +£36 | +£247 | +£1,068 | +£2,359 | +£4,018 |
| Verdict, tiered | Loss for platform | Loss for platform | Viable | Viable | Viable |

- **High case:** £10k–£100k charities become viable (+£27 a charity with tiered pricing); under £10k never does.
- **Low case:** tiered pricing loses money in every band, and current pricing leaves several bands worse off.
- **The cap costs revenue.** At 25% it binds for £100k–£500k charities (£356 against £502 a year). At 100 charities, the Medium year 3 result before development labour is:
  - current pricing: +£0.6k
  - tiered with a 25% cap: −£3.3k
  - tiered with a 35% cap: +£2.6k
  - tiered with no cap: +£2.7k
- **Conclusion:** charities under £100k are not viable customers under either structure. Even free and self-serve, their fee (at most £27 a year in the Medium case) doesn't cover £78 of support and infrastructure. Serving them needs a different approach, for example near-zero-touch automation or reaching them through an intermediary that serves many small charities. Neither is modelled here.

## 9. Commercial results before development labour (Portfolio and Summary sheets)

Basis:
- **Cohort:** one group of charities joins at the start of year 1, with no later sales.
- **Fees:** charged only on Gift Aid received by the charity and attributable to the platform.
- **Subscriptions** (A21): £5 to £75 a month by band.
- **Excluded:** VAT.
- **Year 1 gross margin is negative** in the Medium case, because onboarding costs £350 per charity.

**Small-charity mix** (A20), Medium case, year 3 result before development labour:

| Charities | 5% | 10% | 15% | 20% | Year 3 gross margin (10%) |
|---|---|---|---|---|---|
| 10 | −£12.4k | −£11.9k | −£11.4k | −£10.8k | 38% |
| 25 | −£11.1k | −£9.8k | −£8.4k | −£7.1k | 38% |
| 50 | −£8.9k | −£6.3k | −£3.6k | −£0.9k | 37% |
| 100 | −£4.8k | +£0.6k | +£5.9k | +£11.3k | 37% |

**£100k+ mix** (40% £100k–£500k, 40% £500k–£1m, 20% £1m+; change Inputs B7:B11), Medium case, year 3 result before development labour:

| Charities | 5% | 10% | 15% | 20% | Year 3 gross margin (10%) |
|---|---|---|---|---|---|
| 10 | −£9.9k | −£8.8k | −£7.6k | −£6.5k | 65% |
| 25 | −£4.9k | −£2.0k | +£0.9k | +£3.8k | 65% |
| 50 | +£3.5k | +£9.3k | +£15.1k | +£20.8k | 65% |
| 100 | +£20.1k | +£31.7k | +£43.3k | +£54.8k | 65% |

**Revenue per charity** (Medium, 10%):
- **Small-charity mix:** £537 in year 1 and £464 in year 3.
- **£100k+ mix:** £1,013 in year 1 and £854 in year 3.

**Revenue mix:** with the small-charity mix, subscriptions are 71% of year 3 revenue, and one-off historical fees are 14% of 3-year revenue (17% with the £100k+ mix).

**Break-even** (recurring clients in year 3, 10% fee, before development labour): about 79 with the small-charity mix and about 24 with the £100k+ mix in the Medium case. There's none in the Low case.

## 10. Sensitivity, risks and decisions

**Sensitivity**, year 3 result before development labour, Medium case, 50 charities, 10% fee, small-charity mix unless stated (Sensitivity sheet, sections A to F):

| Driver | Low setting | Base | High setting |
|---|---|---|---|
| Support hours (×0.5 / ×1.5) | −£0.6k | −£6.3k | −£11.9k |
| Subscription price (×0.5 / ×1.5) | −£12.9k | −£6.3k | +£0.3k |
| Success fee (5% / 20%) | −£8.9k | −£6.3k | −£0.9k |
| Churn (×0.5 / ×1.5) | −£5.5k | −£6.3k | −£7.0k |
| Onboarding hours (×0.5 / ×1.5), 3-year result | −£31.1k | −£39.9k | −£48.6k |
| Recovery (25% of Medium; no high setting) | −£10.3k | −£6.3k | n/a |

**Client mix**, year 3 result at 100 charities, Medium, 10% fee (Tiers sheet):

| Mix | Before development labour | Fully costed |
|---|---|---|
| Small-charity mix (A20) | +£0.6k | −£34.5k |
| £10k+ (no micro charities) | +£10.6k | −£24.4k |
| £100k+ only | +£31.7k | −£3.3k |
| Under £100k only | −£23.3k | −£58.3k |

**Success fee against subscription price** at 50 charities: Sensitivity section C, unchanged from the previous round. With no subscription, every combination loses money.

**Main risks:**
1. **Recovery assumptions are unproven.** A2, A4, A5 and A7 drive most of the range, and only the Medium case reconciles to HMRC's totals.
2. **Founder dependence.** Positive cash results at 25 to 100 charities rely on unpaid founder engineering and part of the support. Fully costed, no Medium case at a 10% fee is viable.
3. **Small charities.** They are a loss for the platform under every structure tested. Without a cap, the smallest are also worse off themselves.
4. **Support load.** Support hours are the strongest single cost driver.
5. **The pricing evidence goes out of date.** Prices are from public pages (3 Dec 2026), not quotes.
6. **Not modelled:** VAT on fees (likely standard-rated, and most charities can't recover it), initial legal advice and growth beyond one cohort.

**Decisions needed from the owner:**
1. **Go/no-go:** run a pilot with 5 to 10 charities over £100k income to test A2, A4, A5 and A7 before building beyond the MVP?
2. **Target segment:** exclude charities under £100k, or serve them only through a near-zero-touch or intermediary route?
3. **Pricing:** the success fee (10% or 20%), whether to keep subscriptions, the entry-tier price, and the fee cap. 25% is the proposed default, but it costs revenue; 35% keeps most of it.
4. **Labour assumptions:** confirm the engineering rate (A30), FTE levels (A31, A32) and founder share (A34) used in the fully-costed and cash views.
5. **AI:** confirm bring-your-own-key as the default, with pass-through at cost as the alternative.
6. **Legal structure and IP:** choose from `docs/PRODUCT-STRATEGY.md` §6a and §6b, after specialist advice.
7. **MWT after the pilot:** whether MWT pays anything (Inputs B47) is for independent MWT trustees (§6c).
8. **Staffing path:** which level to aim for first, and the growth-team sizes (Inputs B48 and B49).

## 11. Assumptions register

Values are Low / Medium / High. Band-specific values are listed from the smallest band (under £10k) to the largest (£1m+). A1 to A29 are unchanged from the previous round. A30 to A38 were added in the previous round. A39 to A44 cover the founder-funded bootstrap: A39 to A41 were reworded, and A42 to A44 are new. A14, A15 and A17 were redefined on 3 December 2026: the old per-charity infrastructure, platform AI and fixed infrastructure allowances were replaced by itemised prices and usage.

| ID | Assumption | Low / Medium / High | Basis | How to validate |
|---|---|---|---|---|
| A1 | Legacies as % of donations and legacies (bands under £500k) | 3% / 4% / 5% by band, same in all cases | Not published below £500k; set under the published 7.5% for £500k–£1m | Sample published accounts |
| A2 | Individual donations as % of donations excluding legacies | Low 50/45/40/35/35%; Medium 65/60/55/50/50%; High 80/75/70/65/65% | The heading also holds Gift Aid, general grants, corporate and membership income; 51% of charities over £100k report corporate donations | Accounts notes; pilot bank data |
| A3 | Gift Aid-eligible share of individual donations | 50% / 60% / 70% | UK taxpayer, no benefit, traceable donor. Cross-check: HMRC Gift Aid plus the unclaimed estimate imply at most about 70% of the £14bn of public giving | Pilot donor data |
| A4 | Eligible Gift Aid already claimed (capture), by band | Low 35/55/70/80/90%; Medium 25/45/60/70/80%; High 15/35/50/60/75% | Calibrated to HMRC's total and the sector estimate; rises with HMRC recognition | Pilot audits |
| A5 | Annual gap recovered by the platform | 30% / 50% / 70% | No benchmark found | Pilot after 12 months |
| A6 | Past years still claimable at onboarding | 2 / 3 / 4 | Legal maximum about 4 | Pilot |
| A7 | Historical gap actually recoverable | 10% / 25% / 40% | Needs a declaration and an audit trail for each gift | Pilot |
| A8 | Share of first-year ongoing recovery received in year 1 | 35% / 50% / 60% | Onboarding and claim lag; fees only once Gift Aid is received | Pilot |
| A9 | Share of historical recovery received in year 1 | 60% / 70% / 80% | Backlog preparation time | Pilot |
| A10 | Annual churn | 20% / 10% / 5% | No benchmark found | Track |
| A11 | Staff cost per hour | £35 | Salary plus on-costs | Payroll |
| A12 | Onboarding hours per charity | 16 / 10 / 6 | Import, matching, declarations, first claim | Time tracking |
| A13 | Support hours per charity per year | 12 / 8 / 5 | Claims help and queries | Time tracking |
| A14 | Database storage per charity | 1 / 0.5 / 0.25 GB | Priced at P7 | Measure in pilot |
| A15 | Charity AI input tokens per charity per month (charity-paid) | 4 / 2 / 1 million | Message drafting and match suggestions | Measure in pilot |
| A16 | Billing and collection fees | 2% / 1.5% / 1% of revenue | Not quoted | Supplier pricing |
| A17 | Always-on production database compute | 1 / 0.5 / 0.25 CU, 730 hours a month | Priced at P6 | Supplier bills |
| A18 | Insurance, compliance, accounting, legal | £15k / £10k / £7k a year | Excludes initial legal advice; not quoted | Quotes |
| A19 | Acquisition cost per new charity | £400 / £250 / £150 | Sales and marketing | Track |
| A20 | Client mix by band | 10/35/35/15/5% (default) | Targets in the strategy | Sales pipeline |
| A21 | Subscription per month by band | £5 / £15 / £30 / £50 / £75 | Modest prices | Price testing |
| A22 | Non-production environments and contingency | 100% / 50% / 25% of production services | Staging, test, backups, price changes | Supplier bills |
| A23 | Developer tooling seats | 3 / 2 / 2 | Standard GitHub Team price (P12, unverified) | Headcount |
| A24 | Shared AI platform operations | 8 / 4 / 2 staff hours a month | Gateway core features are free (P4), so the cost is staff time | Time tracking |
| A25 | Charity AI output tokens per charity per month (charity-paid) | 1 / 0.5 / 0.25 million | As A15 | Measure in pilot |
| A26 | Exchange rate | £0.80 per US$1 | Round assumption, not a quoted rate | Bank of England rate |
| A27 | Object storage per charity | 10 / 5 / 2 GB | Priced at P3 | Measure in pilot |
| A28 | Transactional emails per charity per month | 500 / 300 / 150 | 10,000 included (P10), then P11 | Measure in pilot |
| A29 | Extra staff time for pass-through AI billing (mode 2 only) | 4 / 2 / 1 hours a month | Invoicing and reconciliation | Time tracking |
| A30 | Engineering cost per FTE, salary plus on-costs | £85k / £75k / £65k a year | Assumed UK market rate; not sourced | Recruiter quotes or ONS earnings data |
| A31 | Engineering time in year 1 (build the MVP) | 1.0 / 0.8 / 0.6 FTE | MVP scope in the strategy | Delivery plan |
| A32 | Engineering time in years 2 and 3 | 0.6 / 0.4 / 0.25 FTE | Maintenance, security fixes, HMRC and provider changes | Time tracking |
| A33 | Security, compliance and operational administration | 20 / 12 / 8 hours a month at A11 | Data protection, Cyber Essentials, supplier reviews, HMRC enquiries, bookkeeping | Time tracking |
| A34 | Share of onboarding, support and AI operations done by unpaid founders (cash view only) | 25% / 50% / 75% | The cash view also treats all engineering and administration as unpaid | Founder time plan |
| A35 | Entry tier: support hours per charity per year | 4 / 2 / 1 | Self-serve help and email only | Pilot |
| A36 | Entry tier: onboarding hours per charity | 6 / 3 / 2 | Guided self-serve import | Pilot |
| A37 | Typical AI task: input tokens | 5,000 | For reading A15 as tasks; illustration only | Measure in pilot |
| A38 | Typical AI task: output tokens | 1,250 | As A37 | Measure in pilot |
| A39 | Bootstrap length: founder-funded build and MWT-only pilot | 15 / 12 / 9 months | Voluntary engineering at A31 FTE for this period | Delivery plan |
| A40 | Development overrun on the planned build | 30% / 15% / 0% | Allowance for scope growth and rework; adds voluntary hours; not sourced | Founder time log |
| A41 | Launch set-up and specialist advice before charging other charities: legal structure, IP, charity law, contracts | £15k / £10k / £6k one-off | Paid personally unless a grant is found; never by MWT. Includes CIC registration (£115 online) if a CIC is chosen; not quoted | Adviser quotes |
| A42 | Working hours per FTE year | 1,650 | About 37.5 hours a week for 44 weeks; converts voluntary hours into FTE and value | Founder time log |
| A43 | Bootstrap fits within free plans for hosting, database, monitoring and code (P34 to P36, P38) | No / yes / yes | Free plans are verified; whether MWT alone fits within them is assumed. Low pays the standard services | Pilot usage |
| A44 | Bootstrap domain and sundries | £100 / £50 / £20 a year | Not quoted | Receipts |

**Pricing inputs (owner decisions, Inputs sheet), not assumptions about the market:**
- Success fee: 5%, 10%, 15% and 20% tested; 10% in the pricing comparison (B27).
- Subscriptions (A21).
- AI billing mode (B16) and the model used to estimate AI cost (B17: 0 = none, 1 to 3 = Haiku, Sonnet, Opus).
- Entry-tier price: £0 (B28).
- Fee cap: 25% (B29).
- Tier by band (B32 to B36): entry tier for charities under £100k.
- Mix presets for sensitivity (rows 40 to 43).
- Optional services: unpriced, so zero.
- MWT payment after the pilot (B47): £0 a year, [TBD] for independent MWT trustees. MWT pays nothing for development.
- Growth team (B48, B49): 0.6 FTE extra engineering and a 0.5 FTE coordinator. These are illustrative sizes, not a plan.

## 12. Limits

- Per-charity figures use band medians and band-wide income shares. Real charities vary widely, and income is heavily skewed within each band.
- The income shares come from returns for 2024. The register counts and medians are from 3 December 2026.
- The register's Gift Aid flag is shown on the register as "recognised by HMRC for Gift Aid". Its exact definition should be confirmed in the Charity Commission's data definition.
- HMRC's figures cover the UK. The register covers England and Wales.
- The Portfolio sheet has one cohort of clients. The Phases timeline adds gradual growth over 1 to 3 years and replaces churned clients, but it doesn't model price changes, cash timing within a year, or interest on funding.
- The bootstrap figures don't model corporation tax or VAT, whose treatment depends on the legal structure chosen. The legal structure and IP ownership are not assumed (`docs/PRODUCT-STRATEGY.md` §6a and §6b).
- Voluntary hours are valued at A30 and A11 to show the economic cost of the build. That value is not a debt, a salary owed or a valuation of the IP.
- Fees are modelled on new Gift Aid only. Existing and independent claims are excluded, so nothing is counted or charged twice.
- Provider prices were read from public pricing pages, not quotes, and exclude tax.
- GitHub's standard price is partly verified. Google Cloud's nonprofit credit and Charity Digital are unknown and not used (§5.1).
- The register is a selected-provider survey, not a complete list of nonprofit rates.
- The engineering rate and FTE levels (A30 to A32) are assumptions. The fully-costed view is only as good as they are.
- The tiered option, fee cap and entry-tier hours are untested pricing ideas, not evidence that charities would take them up.

## 13. Founder-funded bootstrap, then paying charities (Phases sheet)

**Bootstrap.** MWT is the first pilot charity and a beneficiary. There is no revenue, MWT funding or development allowance. Cash costs are kept low by running the platform on free plans while MWT is the only charity.

| Line | Low | Medium | High |
|---|---|---|---|
| Bootstrap length (A39) | 15 months | 12 months | 9 months |
| Production services (A43; Low pays standard services) | £1,865 | £144 | £108 |
| Domain and sundries (A44) | £125 | £50 | £15 |
| **Bootstrap cash expenditure, personally funded** | **£1,990** | **£194** | **£123** |
| Launch set-up and advice (A41), personally funded unless a grant is found | £15,000 | £10,000 | £6,000 |
| Voluntary engineering hours, including overrun (A31, A40, A42) | 2,681 | 1,518 | 742 |
| Other voluntary hours: administration, AI operations, MWT onboarding and support | 451 | 210 | 100 |
| **Economic value of voluntary founder contribution** (memo, not cash) | **£153,910** | **£76,350** | **£32,741** |
| Full economic cost of the bootstrap (cash plus value) | £155,900 | £76,544 | £32,864 |
| MWT funding or development revenue | £0 | £0 | £0 |

**After launch.** Other charities pay the unchanged success fee on attributable Gift Aid received, plus subscriptions, and each pays its own AI inference. Revenue funds shared infrastructure, maintenance, support and further development (A32). MWT stays a user. It pays nothing unless independent MWT trustees decide otherwise (B47), and serving it costs about £282 a year.

**Staffing levels.** Steady state at 100 charities, Medium, 10% fee:

| Level | Yearly costs | Small-charity mix | £100k+ mix |
|---|---|---|---|
| 0. Volunteer-run | £12.6k | +£18.3k | +£56.7k |
| 1. Paid support and operations | £13.6k | +£3.3k | +£41.8k |
| 2. No unpaid labour | £48.6k | −£31.7k | +£6.7k |
| 3. Growth team | £122.5k | −£105.6k | −£67.2k |

**Timeline.** Medium, target reached in 2 years:

| Charities | Pricing and mix | Year 3 cash (level 0) | Year 3 fully costed (level 2) | Year 5 fully costed | Level 2 sustained from | Peak shortfall, fully costed |
|---|---|---|---|---|---|---|
| 10 | 10%, small-charity mix | −£9.7k | −£47.2k | −£47.4k | not within 5 years | £252k |
| 25 | 10%, small-charity mix | −£5.2k | −£45.0k | −£45.6k | not within 5 years | £250k |
| 50 | 10%, small-charity mix | +£2.1k | −£41.4k | −£42.6k | not within 5 years | £246k |
| 100 | 10%, small-charity mix | +£16.6k | −£34.4k | −£36.8k | not within 5 years | £240k |
| 50 | 10%, £100k+ mix | +£22.4k | −£21.1k | −£23.7k | not within 5 years | £154k |
| 100 | 10%, £100k+ mix | +£57.3k | +£6.3k | +£1.1k | year 3 | £65k |
| 50 | 20%, £100k+ mix | +£40.0k | −£3.5k | −£8.7k | not within 5 years | £75k |
| 100 | 20%, £100k+ mix | +£92.4k | +£41.4k | +£31.0k | year 2 | £31k |

Notes on the timeline:
- "Sustained from" is the first year from which the result stays at zero or above through year 5.
- The peak shortfall starts with the launch set-up and advice. Someone other than MWT would have to fund it: the founder, a grant or social investment.
- The fully-costed shortfall is mostly unpaid engineering and administration. In cash terms the shortfall is far smaller: about £25k to £29k at 50 to 100 charities with the small-charity mix.
- Year 5 is lower than year 3 because historical recovery from the first charities has run out.

**Growth speed (Medium, 10% fee, small-charity mix):**
- Reaching the target in 1, 2 or 3 years changes the peak shortfall by only about £1k to £12k.
- None of these speeds reaches level 2 within 5 years.

**Low and High cases:**
- **Low:** never reaches level 2. At level 0 it needs 781 charities.
- **High:** reaches level 2 at 100 charities from year 1 with the small-charity mix, and can afford a growth team from year 2 with the £100k+ mix.

**What this means:**
- Free plans make the bootstrap cheap in cash: about £200 plus about £10k of launch advice. The real cost is about 1,700 hours of the founder's time.
- After launch, the project can run volunteer-led on a few dozen paying charities.
- Paying for its own operations needs about 90 charities over £100k income at 10% (about 60 at 20%), or nearly 300 with the small-charity mix.
- Paid roles beyond a part-time maintainer need over 200 £100k+ charities in the Medium case.

## Sources

- Charity Commission, register of charities, full register download (extract dated 3 December 2026): <https://register-of-charities.charitycommission.gov.uk/register/full-register-download>
- Charity Commission, Annual Return 2024 analysis report: <https://www.gov.uk/government/publications/annual-return-2024-analysis-report/annual-return-2024-analysis-report>
- HMRC, UK charity tax relief statistics (last updated 1 July 2026): <https://www.gov.uk/government/statistics/uk-charity-tax-relief-statistics>
- HMRC, Charities detailed guidance notes, Chapter 3 (Gift Aid) and Chapter 6 (claims and returns): <https://www.gov.uk/government/publications/charities-detailed-guidance-notes>
- GOV.UK, Claim Gift Aid: small donations scheme: <https://www.gov.uk/claim-gift-aid/small-donations-scheme>
- UK Fundraising, "Many charities still missing out on potential Gift Aid claims, research shows" (Charity Finance Group, 3 October 2024): <https://fundraising.co.uk/2024/10/03/many-charities-still-missing-out-on-potential-gift-aid-claims-research-shows/>
- CAF, UK Giving Report 2026: <https://www.cafonline.org/insights/research/uk-giving-report>
- National Council for Voluntary Organisations, UK Civil Society Almanac 2024, income sources (context only; not used in the model): <https://www.ncvo.org.uk/news-and-insights/news-index/uk-civil-society-almanac-2024/financials/where-do-voluntary-organisations-get-their-income-from/>
- Provider pricing and nonprofit pages: listed with check dates in `docs/NONPROFIT-PRICING.md`. New this round: OpenAI API pricing <https://developers.openai.com/api/docs/pricing>; Google for Nonprofits <https://www.google.com/nonprofits/>; GitHub plans <https://github.com/plans> (search-engine copy).
- Charity Commission, CC29 "Identifying and managing conflicts of interest in a charity": <https://www.gov.uk/government/publications/identifying-and-managing-conflicts-of-interest-in-a-charity-cc29>
- Charity Commission, CC11 "Charities paying a trustee or a connected person: understand the rules": <https://www.gov.uk/government/publications/charities-paying-a-trustee-or-a-connected-person-understand-the-rules-cc11>
- Charity Commission, CC35 "Trustees, trading and tax: how charities may lawfully trade": <https://www.gov.uk/government/publications/trustees-trading-and-tax-how-charities-may-lawfully-trade-cc35>
