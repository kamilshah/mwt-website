# Commercial viability: Gift Aid-led charity SaaS (3 December 2026)

Companion to `docs/PRODUCT-STRATEGY.md`. Supporting files:
- **Financial model:** `docs/commercial-model.xlsx`. It uses live formulas, and every price and assumption has its own cell. Its Checks sheet must read ALL PASS.
- **Nonprofit pricing register:** `docs/NONPROFIT-PRICING.md`, a selected-provider survey that matches the model's Pricing sheet.

How each number is labelled:
- **[Fact]** is published.
- **[Derived]** is our arithmetic on published data.
- **[Price]** is a provider's published standard price (register IDs P1 to P33).
- **[Assumption]** is not published. Assumptions are numbered A1 to A42 in the register (§11).
- **[Pricing input]** is a pricing choice for the owner to decide.

Nothing below is the actual performance of any charity.

## 1. Executive summary

**Funding model (owner's clarification, 3 December 2026).** MWT funds the initial build from an approved development budget and is the only charity using the platform during development and the pilot (**Phase 1**). The reusable platform is then offered to other charities for a fee (**Phase 2**). MWT's funding is a one-off development contribution: it is never counted as SaaS revenue, and the Phase 1 build cost is not counted again in Phase 2. Details: §13 and the Phases sheet. Figures are Medium case (Low to High in brackets), allocation 1 (MWT's budget funds the whole initial build), unless stated.

**1. How much MWT needs to invest initially.** About **£78k** (£34k to £158k) for a 12-month build and pilot (9 to 15 months; A39):

| Phase 1 item | Medium |
|---|---|
| Planned engineering: 0.8 FTE × £75k × 12 months (A30, A31) | £60,000 |
| Development overrun, 15% (A40) | £9,000 |
| **Actual development expenditure** | **£69,000** |
| Security, compliance and administration (A33) | £5,040 |
| Pilot hosting and tools | £1,623 |
| Shared AI operations (A24) | £1,680 |
| MWT onboarding and support | £630 |
| **MWT-scope Phase 1 cost** | **£77,973** |

- The approved budget is **[TBD]**; the model defaults it to the £78k estimate (Inputs B47).
- If the budget is lower, the commercial business must fund the gap before launch. At £40k it funds £48k; at £60k, £28k.
- Charity-law, IP, valuation and contract advice (about £10k, A41) is a commercial cost, so it is never funded by MWT here.
- Under allocation 2, MWT funds only its own share. The 25% reusable share (A42) is then funded commercially, and MWT's cost falls to about £61k.
- These figures are assumptions (A30, A31, A39, A40). Replace them with a delivery quote before trustees approve a budget.

**2. What MWT receives.**
- **The software:** Gift Aid declaration capture, matching with review, HMRC claim preparation, the claim and payment ledger, and reporting (the strategy MVP, `docs/PRODUCT-STRATEGY.md` §7).
- **Hosting, onboarding and support** throughout the pilot.
- **Usage rights:** ownership or a perpetual licence, depending on the IP option chosen (`docs/PRODUCT-STRATEGY.md` §6a). Whether MWT pays anything in Phase 2 is an owner decision (Inputs B49, default £0).
- **Any return on the reusable platform** (royalty, revenue share or equity) only if non-conflicted trustees negotiate one. None is assumed.

**3. What the commercial business must earn to be self-sustaining.**
- **Phase 2 costs:** £48.6k a year fully costed, covering fixed platform costs (£13.3k), ongoing engineering of 0.4 FTE (£30k), administration (£5.0k) and serving MWT (£0.3k). With unpaid founder work, the cash cost is £12.6k a year.
- **Recurring clients needed (Medium):**

| Pricing and mix | Fully costed | Cash view |
|---|---|---|
| 10% fee, small-charity mix (A20) | 287 | 41 |
| 20% fee, small-charity mix | 162 | 29 |
| 10% fee, £100k+ mix | 88 | 18 |
| 20% fee, £100k+ mix | 58 | 13 |

- In the Low case, the small-charity mix never breaks even fully costed: each client loses £78 a year.

**4. When the platform could stop relying on MWT.** MWT's funding ends with Phase 1 by design. After that, the question is when commercial revenue covers costs, and who funds the losses until then.
- **Medium, 10% fee, small-charity mix:** never self-funding within 5 years at up to 100 charities. Cash-positive from commercial year 2 or 3 at 50 to 100 charities. The commercial business needs about **£240k to £250k** of outside funding over 5 years fully costed, or about £25k to £29k with unpaid founder work.
- **Medium, 10% fee, £100k+ mix, 100 charities reached in 2 years:** self-funding from year 3 (fully costed). Peak funding need £65k, or £10k in the cash view.
- **Medium, 20% fee, £100k+ mix, 100 charities in 2 years:** self-funding from year 2. Peak need £31k.
- **50 charities or fewer:** not self-funding within 5 years in any Medium variant tested.
- **High case:** self-funding from year 1 at 100 charities.

**5. IP and governance decisions needing approval.** These are listed in `docs/PRODUCT-STRATEGY.md` §6a, which sets out three IP options without choosing one or reaching a legal conclusion. The decisions for non-conflicted MWT trustees are:
- the development budget, and any payment to a trustee, a connected person or their company
- IP ownership, licence terms and an independent valuation
- the split between MWT and reusable scope (A42)
- any MWT fee or return in Phase 2
- the use of MWT assets, accounts and nonprofit licences

All need specialist charity-law advice before implementation.

### 1.1 Go/no-go for the commercial business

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

Year 3 is a steady commercial year in both views. The Portfolio and Summary sheets' year-1 fully-costed figure includes build engineering (A31). Under the two-phase model that cost sits in Phase 1, funded by MWT, so do not add it to the Phases figures.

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
- **Two phases:** these 3-year totals include the MVP build in year 1 (A31). Under the MWT-funded model, the build is Phase 1 (§13), so these totals and the Phase 1 cost overlap and must not be added together.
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
6. **MWT development budget:** the approved amount (Inputs B47; [TBD]), and allocation 1 or 2 (B48).
7. **MWT in Phase 2:** does MWT pay anything after the pilot (B49)? Which IP option applies (`docs/PRODUCT-STRATEGY.md` §6a)? Both are for non-conflicted trustees, after charity-law advice.

## 11. Assumptions register

Values are Low / Medium / High. Band-specific values are listed from the smallest band (under £10k) to the largest (£1m+). A1 to A29 are unchanged from the previous round. A30 to A38 were added in the previous round, and A39 to A42 are new for the two-phase model. A14, A15 and A17 were redefined on 3 December 2026: the old per-charity infrastructure, platform AI and fixed infrastructure allowances were replaced by itemised prices and usage.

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
| A39 | Phase 1 length: MWT-funded build and MWT-only pilot | 15 / 12 / 9 months | Engineering at A31 FTE for this period | Delivery plan |
| A40 | Development overrun on the planned build | 30% / 15% / 0% | Allowance for scope growth and rework; not sourced | Track against plan |
| A41 | Commercialisation advice before launch: charity law, IP, independent valuation, contracts | £15k / £10k / £6k one-off | Commercial-only, never funded by MWT here; not quoted | Adviser quotes |
| A42 | Reusable/commercial share of the initial build (allocation 2 only) | 40% / 25% / 10% of actual development | Multi-tenant onboarding, billing and partner features MWT does not need | Scoping exercise approved by non-conflicted trustees |

**Pricing inputs (owner decisions, Inputs sheet), not assumptions about the market:**
- Success fee: 5%, 10%, 15% and 20% tested; 10% in the pricing comparison (B27).
- Subscriptions (A21).
- AI billing mode (B16) and the model used to estimate AI cost (B17: 0 = none, 1 to 3 = Haiku, Sonnet, Opus).
- Entry-tier price: £0 (B28).
- Fee cap: 25% (B29).
- Tier by band (B32 to B36): entry tier for charities under £100k.
- Mix presets for sensitivity (rows 40 to 43).
- Optional services: unpriced, so zero.
- MWT development budget (B47): **[TBD]**. It defaults to the Medium MWT-scope Phase 1 cost. Test values: £40k, £60k, £80k and £100k (row 51, illustrative, not proposals).
- Funding allocation (B48): 1 = MWT's budget funds the whole initial build (the owner's stated model); 2 = MWT funds only its share.
- MWT payment in Phase 2 (B49): £0 a year, [TBD].

## 12. Limits

- Per-charity figures use band medians and band-wide income shares. Real charities vary widely, and income is heavily skewed within each band.
- The income shares come from returns for 2024. The register counts and medians are from 3 December 2026.
- The register's Gift Aid flag is shown on the register as "recognised by HMRC for Gift Aid". Its exact definition should be confirmed in the Charity Commission's data definition.
- HMRC's figures cover the UK. The register covers England and Wales.
- The Portfolio sheet has one cohort of clients. The Phases timeline adds gradual growth over 1 to 3 years and replaces churned clients, but it doesn't model price changes, cash timing within a year, or interest on funding.
- The two-phase figures don't model tax, VAT on any payment between MWT and the platform, or the cost of setting up a company. IP ownership is not assumed (`docs/PRODUCT-STRATEGY.md` §6a).
- Fees are modelled on new Gift Aid only. Existing and independent claims are excluded, so nothing is counted or charged twice.
- Provider prices were read from public pricing pages, not quotes, and exclude tax.
- GitHub's standard price is partly verified. Google Cloud's nonprofit credit and Charity Digital are unknown and not used (§5.1).
- The register is a selected-provider survey, not a complete list of nonprofit rates.
- The engineering rate and FTE levels (A30 to A32) are assumptions. The fully-costed view is only as good as they are.
- The tiered option, fee cap and entry-tier hours are untested pricing ideas, not evidence that charities would take them up.

## 13. Two phases: MWT-funded development, then commercialisation (Phases sheet)

**Phase 1: MWT-funded development and pilot.** MWT is the initial and only customer. Phase 1 has no commercial revenue, and MWT's funding is not revenue.

**Development cost accounting**, Low / Medium / High:

| Line | Low | Medium | High |
|---|---|---|---|
| Phase 1 length (A39) | 15 months | 12 months | 9 months |
| Planned engineering | £106,250 | £60,000 | £29,250 |
| Overrun (A40) | £31,875 | £9,000 | £0 |
| **Actual development expenditure** | **£138,125** | **£69,000** | **£29,250** |
| Pilot running costs (administration, hosting, AI operations, MWT support) | £19,514 | £8,973 | £4,331 |
| **MWT-scope Phase 1 cost** | **£157,639** | **£77,973** | **£33,581** |
| Commercialisation advice (A41), commercial-only | £15,000 | £10,000 | £6,000 |
| **Total initial development budget needed** | **£172,639** | **£87,973** | **£39,581** |
| MWT approved budget (B47; [TBD], default = Medium MWT scope) | £77,973 | £77,973 | £77,973 |
| **Funded by MWT** | **£77,973** | **£77,973** | **£33,581** |
| **Additional development expenditure funded commercially** | **£94,666** | **£10,000** | **£6,000** |
| Ongoing engineering and maintenance (Phase 2, a year) | £51,000 | £30,000 | £16,250 |
| Cash costs to cover in Phase 2 (a year) | £20,823 | £12,605 | £8,375 |
| Fully-costed costs to cover in Phase 2 (a year) | £81,168 | £48,625 | £28,746 |

- **Funding check.** MWT-funded plus commercially funded always equals the total initial cost (Checks sheet).
- **Insurance.** Insurance and compliance (A18) start at commercial launch, so they are not charged to MWT.

**Budget sensitivity (Medium):**

| MWT budget (illustrative) | Allocation 1: MWT funds | Allocation 1: funded commercially | Allocation 2: MWT funds | Allocation 2: funded commercially |
|---|---|---|---|---|
| £40,000 | £40,000 | £47,973 | £40,000 | £47,973 |
| £60,000 | £60,000 | £27,973 | £60,000 | £27,973 |
| £80,000 | £77,973 (£2,027 unused) | £10,000 | £60,723 (£19,277 unused) | £27,250 |
| £100,000 | £77,973 (£22,027 unused) | £10,000 | £60,723 (£39,277 unused) | £27,250 |

**Phase 2: commercialisation.**
- Other charities pay the existing success fee on attributable Gift Aid received, plus subscriptions. The fee model and the AI cost allocation are unchanged.
- Costs are onboarding, support, infrastructure, email, billing, acquisition, fixed platform costs (hosting, AI operations, insurance and compliance), ongoing engineering (A32) and administration (A33). Serving MWT, which stays a user, is also a cost.
- No Phase 1 development is repeated in Phase 2. Development beyond maintenance is inside A32, so new features are not free.
- **Timeline.** New charities join evenly over 1, 2 or 3 years until the target is reached; after that, churned clients are replaced. Revenue uses the existing receipt lags (A8, A9).

**Phase 2 results, Medium case, target reached in 2 years** (Phases timeline):

| Charities | Pricing and mix | Year 3 cash | Year 3 fully costed | Year 5 fully costed | Self-funding from (fully costed) | Peak funding need, fully costed |
|---|---|---|---|---|---|---|
| 10 | 10%, small-charity mix | −£9.7k | −£47.2k | −£47.4k | not within 5 years | £252k |
| 25 | 10%, small-charity mix | −£5.2k | −£45.0k | −£45.6k | not within 5 years | £250k |
| 50 | 10%, small-charity mix | +£2.1k | −£41.4k | −£42.6k | not within 5 years | £246k |
| 100 | 10%, small-charity mix | +£16.6k | −£34.4k | −£36.8k | not within 5 years | £240k |
| 50 | 10%, £100k+ mix | +£22.4k | −£21.1k | −£23.7k | not within 5 years | £154k |
| 100 | 10%, £100k+ mix | +£57.3k | +£6.3k | +£1.1k | year 3 | £65k |
| 50 | 20%, £100k+ mix | +£40.0k | −£3.5k | −£8.7k | not within 5 years | £75k |
| 100 | 20%, £100k+ mix | +£92.4k | +£41.4k | +£31.0k | year 2 | £31k |

Notes on the table:
- "Self-funding from" is the first year from which the fully-costed result stays at zero or above through year 5.
- Peak funding need is the largest cumulative shortfall, starting with the initial expenditure funded commercially (£10k).
- Year 5 is lower than year 3 because historical recovery from the first clients has run out.

**Growth sensitivity (Medium, 10% fee, small-charity mix):**
- Reaching the target in 1, 2 or 3 years changes the peak funding need by only about £1k to £12k.
- None of these growth speeds becomes self-funding within 5 years.
- At 100 charities, the first sustained cash-positive year moves from year 2 (fast or base growth) to year 3 (slow).

**Low and High cases:**
- **Low:** never self-funding, in either view.
- **High, 10% fee, small-charity mix:** self-funding from year 1 at 100 charities.

**What this means:**
- MWT's funding removes the build cost, but not the yearly engineering and administration (£35k), so it does not make the commercial business viable on its own.
- Self-funding needs about 100 charities over £100k income, or a higher fee.
- Until then, someone other than MWT must fund the losses: investors, founders' unpaid time, or grants. MWT funding beyond Phase 1 would be a new trustee decision.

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
