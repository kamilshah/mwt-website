# Commercial viability: Gift Aid-led charity SaaS (3 December 2026)

Companion to `docs/PRODUCT-STRATEGY.md`. Supporting files:
- **Financial model:** `docs/commercial-model.xlsx`. It uses live formulas, and every price and assumption has its own cell.
- **Nonprofit pricing register:** `docs/NONPROFIT-PRICING.md`, which matches the model's Pricing sheet.

How each number is labelled:
- **[Fact]** is published.
- **[Derived]** is our arithmetic on published data.
- **[Price]** is a provider's published standard price, checked on its own page on 3 December 2026 (register IDs P1 to P27).
- **[Assumption]** is not published. Assumptions are numbered A1 to A29 in the register (§9).

Nothing below is the actual performance of any charity.

## 1. Answer in brief

- **The Gift Aid gap per small charity is small.**
  - A median charity with £10k–£100k income has an estimated unclaimed gap of about £550 a year (Medium case; range £280 to £950).
  - A median £100k–£500k charity has about £2,850 (range £1,300 to £5,300).
  - A 10% fee on what the platform recovers is worth roughly £30 to £140 a year from each of these charities.
- **Infrastructure is cheap; people and insurance are not.**
  - At standard prices, production services cost about US$113 a month (Medium; detail in §5).
  - Per-charity infrastructure is about £2.40 a year.
  - Fixed costs are £13.3k a year, of which £10k is insurance, compliance and legal.
  - Support is £280 per charity a year, more than 100 times the infrastructure cost.
- **Nonprofit discounts don't lower the platform's costs.** Every nonprofit offer verified belongs to the charity's own account, and several exclude profit-making companies outright (Sentry, GitHub, Microsoft). The model prices the platform at standard commercial rates.
- **AI inference is the charity's cost, not ours.**
  - Charity-specific AI is outside platform revenue, costs and margin. The charity either pays its provider with its own key, or we recharge metered use at cost.
  - Only the shared gateway, metering and security work is a platform cost: £1.7k a year in staff time (Medium).
  - A charity using AI at the Medium volume pays about £86 a year on Sonnet 5.5, or about £4 on Haiku 5.5. Both are standard API prices; no nonprofit API discount was found.
- **The mix of charities still decides viability.** Medium case, 10% fee, year 3 (after historical recovery has gone):

  | Client mix | Break-even | 50 charities | 100 charities |
  |---|---|---|---|
  | Weighted to small charities (A20) | about 79 recurring clients | lose £6.3k | about break-even (+£0.6k) |
  | £100k+ charities only | about 24 recurring clients | make £9.3k | make £31.7k (£54.8k at a 20% fee) |

- **The Low case loses money at every size and fee, with either mix.**
- **Small charities may lose money by joining.** At the Medium case, the charity's net gain after the fee, subscription and its own AI is:
  - **Under £10k:** −£110 a year.
  - **£10k–£100k:** −£20 a year.
  - **£100k–£500k:** +£835 a year.
  
  That is a trust and ethics risk, not only a revenue one.
- **Recommendation:**
  - Target £100k–£1m charities first.
  - Keep subscriptions: without them, the £100k+ mix loses £13k in year 3 at 50 charities.
  - Make AI optional and billed to the charity, with budgets and hard limits.
  - Give small charities a free or very low-cost tier with no AI, or don't target them.
  - Validate A2, A4, A5 and A7 with 5 to 10 pilot audits before setting the fee.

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

All platform costs use standard commercial prices **[Price]**. A charity's nonprofit discount is never assumed to transfer to our company (§5.1). US$ prices are converted at £0.80 (A26).

| Category | What is included | Medium | Low / High |
|---|---|---|---|
| **1. Fixed platform** | Production services: Cloudflare Workers Paid US$5 (P1), Cloudflare Pro US$20 (P2), always-on database compute 0.5 CU (A17 × P6) US$38.69, Sentry Team US$26 (P8), Postmark Basic US$15 (P9), GitHub Team 2 seats US$8 (P12, price unverified). Analytics (P5) and AI Gateway core (P4) are free. | US$112.69 a month | US$155 / US$93 |
| | Non-production environments and contingency (A22) | +50%: £1,623 a year in total | £2,983 / £1,120 |
| | Shared AI platform operations: gateway, orchestration, metering, budgets, alerts, hard limits, security review (A24; plus A29 in pass-through mode) | 4 h a month: £1,680 a year | £3,360 / £840 |
| | Insurance, compliance, accounting and legal (A18) | £10,000 a year | £15,000 / £7,000 |
| | **Total fixed** | **£13,303 a year** | £21,343 / £8,960 |
| **2. Shared variable** | Emails above the 10,000 a month included (P10, P11); billing and collection at 1.5% of revenue (A16) | Email overage starts above about 33 charities | |
| **3. Per charity** | Database storage (A14 × P7) and object storage (A27 × P3) | £2.40 a year | £4.80 / £1.13 |
| | Support (A13 × A11) | £280 a year | £420 / £175 |
| | Onboarding, first year only (A12 × A11) | £350 | £560 / £210 |
| **4. Charity-paid AI (memo)** | Inference at A15/A25 volumes, priced on the model chosen in Inputs B17 (P13 to P18). Outside platform revenue, costs and gross margin. | £86 a year per charity (Sonnet 5.5) | £173 / £43 |
| **5. Optional services** | Backlog review and paper declaration digitisation (Inputs rows 21 to 22). Reported separately, never in the core result. | Not priced yet: zero | |

### 5.1 Nonprofit offers and the platform

The full register is in `docs/NONPROFIT-PRICING.md`. In summary:
- **Offers that exclude us explicitly:**
  - Sentry for Good: "if you make profit then you do not qualify".
  - GitHub for Nonprofits: registered nonprofits only.
  - Microsoft for Nonprofits: no sharing licences with ineligible organisations; one tenant per organisation.
- **Offers tied to the charity's own account:**
  - Google Workspace for Nonprofits
  - Azure grant (US$2,000 a year)
  - AWS credits (up to US$5,000)
  - Claude for Nonprofits (US$8 per user)
  - OpenAI for Nonprofits (up to 75% off)

  A charity can use these for its own staff tools. They can't fund our multi-tenant platform.
- **Offers not assumed:**
  - Neon's startup credits and Postmark's bootstrapped-product credit: both are possible for our company, but not certain.
  - Twilio's Impact Access Program, which lists social enterprises.

  Each needs an application, and the model doesn't count them.
- **No nonprofit discount was found on AI API usage** (Anthropic or OpenAI). Nonprofit discounts apply to seat plans (Claude Team, ChatGPT Business), not to tokens. So a charity's AI cost is modelled at standard API prices.

### 5.2 How charity AI is handled

- **Preferred (Inputs B16 = 1):** the charity enters its own API key, and its provider bills it directly. We never receive or pay this money. Our gateway enforces the charity's budget and limits.
- **Alternative (B16 = 2):** metered pass-through at cost. We recharge each charity's usage with per-charity budgets, usage reports, alerts and hard limits. The recharge is shown outside revenue, and any collection fee is passed on. The model adds 2 staff hours a month (A29) for invoicing and reconciliation.
- **Either way**, charity-specific inference is excluded from gross margin. The shared gateway (P4, free core features), orchestration, metering and security review are platform costs.

## 6. Commercial results (Portfolio and Summary sheets)

Basis:
- **Cohort:** one group of charities joins at the start of year 1, with no later sales.
- **Fees:** charged only on Gift Aid received by the charity and attributable to the platform.
- **Subscriptions** (A21): £5 to £75 a month by band.
- **Excluded:** product development salaries and VAT.
- **Year 1 gross margin is negative** in the Medium case, because onboarding costs £350 per charity.

**Default mix**, weighted to small charities (A20: 10% under £10k, 35% £10k–£100k, 35% £100k–£500k, 15% £500k–£1m, 5% £1m+), Medium case, year 3 operating result:

| Charities | 5% | 10% | 15% | 20% | Year 3 gross margin (10%) |
|---|---|---|---|---|---|
| 10 | −£12.4k | −£11.9k | −£11.4k | −£10.8k | 38% |
| 25 | −£11.1k | −£9.8k | −£8.4k | −£7.1k | 38% |
| 50 | −£8.9k | −£6.3k | −£3.6k | −£0.9k | 37% |
| 100 | −£4.8k | +£0.6k | +£5.9k | +£11.3k | 37% |

- **100 charities, 10% fee:** year 1 revenue is £53.7k, with an operating result of −£49.0k after onboarding and acquisition. Year 3 revenue is £37.6k, of which subscriptions are 71%. The 3-year operating result is −£40.4k.
- **Low case:** every combination loses money, and gross margin is negative.
- **High case:** 100 charities at 10% make £36.6k in year 3.

**£100k+ mix** (40% £100k–£500k, 40% £500k–£1m, 20% £1m+; change Inputs B7:B11), Medium case, year 3 operating result:

| Charities | 5% | 10% | 15% | 20% | Year 3 gross margin (10%) |
|---|---|---|---|---|---|
| 10 | −£9.9k | −£8.8k | −£7.6k | −£6.5k | 65% |
| 25 | −£4.9k | −£2.0k | +£0.9k | +£3.8k | 65% |
| 50 | +£3.5k | +£9.3k | +£15.1k | +£20.8k | 65% |
| 100 | +£20.1k | +£31.7k | +£43.3k | +£54.8k | 65% |

- **100 charities, 10% fee:** the 3-year operating result is +£79.2k.
- **Low case:** this mix still loses money at every size and fee (−£9.5k at 100 charities and 10%).

**Revenue per charity** (Medium, 10% fee):
- **Default mix:** £537 in year 1 and £464 in year 3.
- **£100k+ mix:** £1,013 in year 1 and £854 in year 3.

**AI paid by charities (memo):** £7.0k a year across 81 active charities in year 3 (Medium, Sonnet 5.5). None of it is platform revenue or cost.

## 7. Sensitivity and sustainability (Sensitivity sheet)

- **Recovery** (default mix, 50 charities, 10% fee): at 25% of Medium recovery, year 3 revenue falls from £18.8k to £14.7k and gross margin from 37% to 21%. Subscriptions keep revenue steady, but margin falls with recovery.
- **Success fee against subscription price**, year 3 operating result at 50 charities:

  | Subscription multiplier | Default mix, 10% fee | Default mix, 20% fee | £100k+ mix, 10% fee | £100k+ mix, 20% fee |
  |---|---|---|---|---|
  | No subscription | −£19.4k | −£14.1k | −£13.2k | −£1.6k |
  | Half price | −£12.9k | −£7.5k | −£2.0k | +£9.6k |
  | Inputs price | −£6.3k | −£0.9k | +£9.3k | +£20.8k |
  | 1.5 times | +£0.3k | +£5.6k | +£20.5k | +£32.1k |

  A success-fee-only offer loses money in every Medium combination at 50 charities. The subscription matters more than the fee rate.
- **After historical recovery:** one-off fees are 14% of 3-year revenue with the default mix, and 17% with the £100k+ mix (Medium, 10%). Year 3 revenue is about 30% below year 1 for the same clients, and churn (A10) erodes it further. A growing book needs new clients every year.
- **Break-even** (recurring clients needed in year 3, 10% fee): about 79 with the default mix and about 24 with the £100k+ mix in the Medium case. There's none in the Low case.
- **What a charity gains** (Medium, default subscriptions, AI at Sonnet 5.5 prices):

  | | Under £10k | £10k–£100k | £100k–£500k | £500k–£1m | £1m+ |
  |---|---|---|---|---|---|
  | Extra Gift Aid a year | £40 | £274 | £1,424 | £3,145 | £5,357 |
  | Fee and subscription | £64 | £207 | £502 | £914 | £1,436 |
  | Its own AI | £86 | £86 | £86 | £86 | £86 |
  | **Net gain** | **−£110** | **−£20** | **+£835** | **+£2,144** | **+£3,835** |

## 8. Viability risks and what they mean for the strategy

1. **Small charities can end up worse off.** Below £100k income, the fee, subscription and AI together can exceed the extra Gift Aid. Offer them a no-AI tier that costs little or nothing, cap the total fee at a share of the Gift Aid gained, or don't target them.
2. **The success fee alone doesn't pay.** Keep "pay only on Gift Aid received" as the trust message, but a subscription or minimum annual fee has to cover support.
3. **Support and insurance dominate costs**, not infrastructure. Cutting support hours (A12, A13) is the biggest lever: 8 hours a year at £35 is £280 per client.
4. **Recovery assumptions are unproven.** A2, A4, A5 and A7 drive most of the range. Pilot audits on 5 to 10 charities come before pricing.
5. **AI cost and data risk sit with the charity.** Bring-your-own-key keeps AI off our books, but it needs budgets and hard limits in the gateway, a clear AI processor policy, and no donor personal data sent to a model without a lawful basis (strategy §5.9).
6. **The pricing evidence goes out of date.** Provider prices and offers change. The register records the check date; check again before quoting a price.
7. **Costs not modelled:** product development salaries, initial legal advice (strategy §6) and VAT. Fees and subscriptions are likely standard-rated for VAT, which most charities can't recover: an extra 20% on their cost, to be confirmed.

## 9. Assumptions register

Values are Low / Medium / High. Band-specific values are listed from the smallest band (under £10k) to the largest (£1m+). A14, A15 and A17 were redefined on 3 December 2026: the old per-charity infrastructure, platform AI and fixed infrastructure allowances were replaced by itemised prices and usage.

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

## 10. Limits

- Per-charity figures use band medians and band-wide income shares. Real charities vary widely, and income is heavily skewed within each band.
- The income shares come from returns for 2024. The register counts and medians are from 3 December 2026.
- The register's Gift Aid flag is shown on the register as "recognised by HMRC for Gift Aid". Its exact definition should be confirmed in the Charity Commission's data definition.
- HMRC's figures cover the UK. The register covers England and Wales.
- The model has one cohort of clients and doesn't model new sales, price changes, or cash timing within a year.
- Fees are modelled on new Gift Aid only. Existing and independent claims are excluded, so nothing is counted or charged twice.
- Provider prices were read from public pricing pages, not quotes, and exclude tax. GitHub's standard price, OpenAI API prices, Google Cloud's nonprofit offer and Charity Digital couldn't be checked (§5.1).

## Sources

- Charity Commission, register of charities, full register download (extract dated 3 December 2026): <https://register-of-charities.charitycommission.gov.uk/register/full-register-download>
- Charity Commission, Annual Return 2024 analysis report: <https://www.gov.uk/government/publications/annual-return-2024-analysis-report/annual-return-2024-analysis-report>
- HMRC, UK charity tax relief statistics (last updated 1 July 2026): <https://www.gov.uk/government/statistics/uk-charity-tax-relief-statistics>
- HMRC, Charities detailed guidance notes, Chapter 3 (Gift Aid) and Chapter 6 (claims and returns): <https://www.gov.uk/government/publications/charities-detailed-guidance-notes>
- GOV.UK, Claim Gift Aid: small donations scheme: <https://www.gov.uk/claim-gift-aid/small-donations-scheme>
- UK Fundraising, "Many charities still missing out on potential Gift Aid claims, research shows" (Charity Finance Group, 3 October 2024): <https://fundraising.co.uk/2024/10/03/many-charities-still-missing-out-on-potential-gift-aid-claims-research-shows/>
- CAF, UK Giving Report 2026: <https://www.cafonline.org/insights/research/uk-giving-report>
- National Council for Voluntary Organisations, UK Civil Society Almanac 2024, income sources (context only; not used in the model): <https://www.ncvo.org.uk/news-and-insights/news-index/uk-civil-society-almanac-2024/financials/where-do-voluntary-organisations-get-their-income-from/>
- Provider pricing and nonprofit pages: listed with check dates in `docs/NONPROFIT-PRICING.md`.
