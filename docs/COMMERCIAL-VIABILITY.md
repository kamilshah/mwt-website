# Commercial viability: Gift Aid-led charity SaaS (3 December 2026)

Companion to `docs/PRODUCT-STRATEGY.md`. The financial model is `docs/commercial-model.xlsx`. It uses live formulas, and every assumption has its own cell.

How each number is labelled:
- **[Fact]** is published.
- **[Derived]** is our arithmetic on published data.
- **[Assumption]** is not published. Assumptions are numbered A1 to A21 in the register (§8).

Nothing below is the actual performance of any charity.

## 1. Answer in brief

- **The Gift Aid gap per small charity is small.**
  - A median charity with £10k–£100k income has an estimated unclaimed gap of about £550 a year (Medium case; range £280 to £950).
  - A median £100k–£500k charity has about £2,850 (range £1,300 to £5,300).
  - A 10% fee on what the platform recovers is worth roughly £30 to £140 a year from each of these charities.
- **Subscriptions, not the success fee, carry the revenue.**
  - Medium case, 100 charities, 10% fee, mix weighted to small charities: in year 3, subscriptions are 71% of revenue.
  - With recovery cut to a quarter, year 3 revenue falls only 22%.
- **The mix of charities decides viability, not the fee.**
  - **Small-charity mix (A20):** a typical client under £100k brings in less than the £355 a year it costs to support. The model loses money at every portfolio size up to 100 charities and a 10% fee, and break-even needs about 140 charities.
  - **Mix of £100k+ charities only:** break-even falls to about 30 charities. At 100 charities, year 3 makes £25k (10% fee) to £48k (20% fee) before product development costs.
- **Historical recovery is a one-off boost.**
  - It is 14% to 24% of 3-year revenue in the Medium case.
  - Year 3, after it has gone, is the honest test of sustainability, and the model reports it separately.
- **Recommendation:** treat the success fee as the hook, not the business. Price a subscription that covers support for every client. Target £100k–£1m charities with individual giving, or reach small charities only through a self-serve tier costing well under £100 a year to support. Validate assumptions A2, A4, A5 and A7 with 5 to 10 pilot audits before setting the fee.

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

## 5. Commercial results (Portfolio sheet)

Basis:
- **Cohort:** one group of charities joins at the start of year 1, with no later sales.
- **Fees:** charged only on Gift Aid that is received and attributable to the platform.
- **Subscriptions** (A21): £5 to £75 a month by band.
- **Costs:**
  - support at £35 an hour (A11 to A13)
  - infrastructure £2 and AI £4 per charity per month, Medium (A14, A15)
  - billing fees 1.5% of revenue (A16)
  - fixed platform costs of £4,800 a year (A17)
  - insurance, compliance, accounting and legal £10,000 a year (A18)
  - acquisition £250 per charity (A19)
- **Excluded:** product development salaries and VAT.

**Default mix**, weighted to small charities (A20: 10% under £10k, 35% £10k–£100k, 35% £100k–£500k, 15% £500k–£1m, 5% £1m+), Medium case:

| Charities | Fee | Year 1 revenue (one-off share) | Year 3 revenue | Year 3 gross margin | Year 3 operating result |
|---|---|---|---|---|---|
| 10 | 10% | £5,373 (26%) | £3,757 | 23% | −£13,951 |
| 25 | 10% | £13,434 (26%) | £9,391 | 23% | −£12,677 |
| 50 | 10% | £26,867 (26%) | £18,783 | 23% | −£10,555 |
| 100 | 5% / 10% / 15% / 20% | £43k / £54k / £64k / £74k | £32k / £38k / £43k / £48k | 10% / 23% / 32% / 40% | −£11.6k / −£6.3k / −£1.0k / +£4.4k |

- **Low case:** every combination loses money, and gross margins are negative.
- **High case:** 100 charities at a 10% fee make £31k in year 3.

**£100k+ mix** (40% £100k–£500k, 40% £500k–£1m, 20% £1m+; change Inputs B7:B11), Medium case:

| Charities | 5% | 10% | 15% | 20% |
|---|---|---|---|---|
| 25: year 3 operating result | −£7.8k | −£4.9k | −£2.0k | +£0.9k |
| 50: year 3 operating result | −£0.8k | +£5.0k | +£10.8k | +£16.6k |
| 100: year 3 operating result | +£13.3k | +£24.8k | +£36.4k | +£47.9k |
| 100: year 3 gross margin | 49% | 57% | 63% | 68% |

Revenue per charity:
- **Default mix, Medium, 10% fee:** £537 in year 1 and £464 in year 3.
- **Recurring contribution per client by band:** −£289 (under £10k), −£148 (£10k–£100k), £143 (£100k–£500k), £549 (£500k–£1m) and £1,062 (£1m+).

## 6. Sensitivity and sustainability

- **Low recovery** (Sensitivity sheet; 50 charities, 10% fee, default mix): at 25% of Medium recovery, year 3 revenue falls from £18.8k to £14.7k, and gross margin from 23% to 2%. Because subscriptions dominate, revenue is not very sensitive to recovery, but margin is.
- **Fee level matters less than mix:** going from a 10% to a 20% fee improves the year 3 result at 50 charities (default mix) by £5.3k. Changing the mix to £100k+ charities improves it by £15.6k.
- **After historical recovery:** one-off fees are 14% of 3-year revenue (default mix, Medium, 10%) and 17% with the £100k+ mix. Year 3 revenue is 30% to 35% below year 1 for the same clients, and churn (A10) erodes it further. A growing book needs new clients each year to replace both churned clients and the historical income that has gone.
- **Break-even** (recurring clients needed in year 3, Medium, 10% fee): about 141 with the default mix, and about 30 with the £100k+ mix. There's no break-even in the Low case, because the recurring contribution per client is negative.

## 7. What this means for the strategy

1. Keep "pay only on Gift Aid received" as the trust message. Make the subscription, or a minimum annual fee, cover the cost of serving each client. A success-fee-only offer to small charities loses money on every client.
2. Focus first on £100k–£1m charities with substantial individual giving and weak Gift Aid capture, the faith and community charities named in the strategy. Serve charities under £100k only through a low-touch self-serve tier.
3. Cut the support hours per client (A12, A13). It's the biggest cost lever: at £35 an hour, 8 hours a year is £280 per client.
4. Test before pricing: run pilot audits on 5 to 10 charities to measure A2 (individual share), A4 (capture), A5 (ongoing recovery) and A7 (historical recovery). These four assumptions drive most of the range.
5. These results are before product development salaries, initial legal advice (see the strategy, §6) and VAT. Fees and subscriptions are likely to be standard-rated for VAT, which most charities can't recover. That is an extra 20% on their cost, to be confirmed.

## 8. Assumptions register

Values are Low / Medium / High. Band-specific values are listed from the smallest band (under £10k) to the largest (£1m+).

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
| A14 | Infrastructure per charity per month | £3 / £2 / £1.50 | Not a supplier quote | Bills |
| A15 | AI per charity per month | £8 / £4 / £2 | Not a supplier quote | Measure usage |
| A16 | Billing and collection fees | 2% / 1.5% / 1% of revenue | Collection tools | Supplier pricing |
| A17 | Fixed platform infrastructure | £600 / £400 / £300 a month | Not a supplier quote | Bills |
| A18 | Insurance, compliance, accounting, legal | £15k / £10k / £7k a year | Excludes initial legal advice | Quotes |
| A19 | Acquisition cost per new charity | £400 / £250 / £150 | Sales and marketing | Track |
| A20 | Client mix by band | 10/35/35/15/5% (default) | Targets in the strategy | Sales pipeline |
| A21 | Subscription per month by band | £5 / £15 / £30 / £50 / £75 | Modest prices | Price testing |

## 9. Limits

- Per-charity figures use band medians and band-wide income shares. Real charities vary widely, and income is heavily skewed within each band.
- The income shares come from returns for 2024. The register counts and medians are from 3 December 2026.
- The register's Gift Aid flag is shown on the register as "recognised by HMRC for Gift Aid". Its exact definition should be confirmed in the Charity Commission's data definition.
- HMRC's figures cover the UK. The register covers England and Wales.
- The model has one cohort of clients and doesn't model new sales, price changes, or cash timing within a year.
- Fees are modelled on new Gift Aid only. Existing and independent claims are excluded, so nothing is counted or charged twice.

## Sources

- Charity Commission, register of charities, full register download (extract dated 3 December 2026): <https://register-of-charities.charitycommission.gov.uk/register/full-register-download>
- Charity Commission, Annual Return 2024 analysis report: <https://www.gov.uk/government/publications/annual-return-2024-analysis-report/annual-return-2024-analysis-report>
- HMRC, UK charity tax relief statistics (last updated 1 July 2026): <https://www.gov.uk/government/statistics/uk-charity-tax-relief-statistics>
- HMRC, Charities detailed guidance notes, Chapter 3 (Gift Aid) and Chapter 6 (claims and returns): <https://www.gov.uk/government/publications/charities-detailed-guidance-notes>
- GOV.UK, Claim Gift Aid: small donations scheme: <https://www.gov.uk/claim-gift-aid/small-donations-scheme>
- UK Fundraising, "Many charities still missing out on potential Gift Aid claims, research shows" (Charity Finance Group, 3 October 2024): <https://fundraising.co.uk/2024/10/03/many-charities-still-missing-out-on-potential-gift-aid-claims-research-shows/>
- CAF, UK Giving Report 2026: <https://www.cafonline.org/insights/research/uk-giving-report>
- National Council for Voluntary Organisations, UK Civil Society Almanac 2024, income sources (context only; not used in the model): <https://www.ncvo.org.uk/news-and-insights/news-index/uk-civil-society-almanac-2024/financials/where-do-voluntary-organisations-get-their-income-from/>
