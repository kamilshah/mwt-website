# Product strategy: Gift Aid-led SaaS for UK charities (proposal, 3 December 2026)

Status: **proposal for the owner**. It changes nothing in the Mercy Welfare Trust (MWT) website specs until decisions are recorded in `specs/constitution.md` §5.

Labels used below: **[Built]** is on `main` today. **[In PR]** is open but not merged. **[Proposed]** is new. **[Assumption]** needs evidence before anyone relies on it.

## 1. Where the repository stands

This repository is a single-charity website, not a platform. What exists that a Gift Aid product could reuse:

| Capability | State | Where |
|---|---|---|
| Online Gift Aid declaration, with HMRC field lengths, versioned wording, HMAC-signed storage and confirmation emails | [Built], switched off (needs Turnstile and the Sheet) | `functions/api/gift-aid.ts`, `lib/giftaid/`, `integrations/google-sheet/GiftAid.gs` |
| Donation-to-declaration matching by exact rules (same email, or same surname and postcode); unmatched donations counted weekly; no AI | [Built] | `matchDonations` in `GiftAid.gs` (`specs/05-gift-aid.md` §5) |
| HMRC Charities Online schedule export (at most 1,000 rows), each donation marked "Claimed in" so it isn't claimed twice | [Built]; the Treasurer copies the rows into HMRC's spreadsheet by hand | `exportGiftAidClaim` (`specs/05-gift-aid.md` §6) |
| 4-year retention review: flags rows only, never deletes | [Built] | `flagForReview` |
| Basket and checkout with Gift Aid declared before payment | [In PR] [kamilshah/mwt-website#83](https://github.com/kamilshah/mwt-website/pull/83); PayPal is not built (T-052 to T-058) | `specs/03-requirements.md` REQ-PAY-001 |
| Website editing without code (Decap CMS, GitHub sign-in) | [Built] | `public/admin/`, `functions/api/auth.ts` |
| AI | Development tooling only (PR review, agents). No AI feature reaches charities or donors | `scripts/ai-review.mjs` |

Gaps that matter for the new model:
- **One charity only.** The name, domain, email, charity number and bank details are constants in `lib/site.ts`, and the rules are MWT's (`specs/constitution.md` §2).
- **The system of record is a Google Sheet.** It has no claim lifecycle (submitted, accepted, paid, rejected, adjusted), no record of HMRC payments, no multi-user roles and no immutable audit ledger. Sheet version history is the only audit trail.
- **No HMRC submission, bank reconciliation, billing, tenant onboarding or staff accounts.**

## 2. Vision and USP (reassessed)

The brief lists seven capabilities. Most are crowded markets: website builders, donation platforms, donor CRMs and AI writing tools. The only part that is distinctive is the **commercial alignment**: the charity pays nothing unless Gift Aid actually arrives.

**Proposed USP:** *"We find, capture and claim the Gift Aid you are missing. You pay a share only of what HMRC actually pays you."*

- Lead with Gift Aid recovery. Treat the website, donations and AI communications as ways to capture more declarations, not as separate products.
- The trust story matters as much as the software. Every billed pound must trace to a specific HMRC payment, the claim lines behind it, and the declaration and donation evidence for each line. The repository already has this mindset: exact matching, no AI in eligibility, and nothing claimed twice.
- AI is an assistant, never the decision-maker on a claim. Good uses: suggesting donation matches for a person to confirm, drafting donor messages that ask for missing declarations, and website copy. The existing design keeps AI out of matching (`specs/05-gift-aid.md` §5); keep that rule for anything that changes a claim.

## 3. Target segments

| Segment | Why it fits | Notes |
|---|---|---|
| **Small charities with no Gift Aid process**, mostly volunteer-run, much giving by bank transfer, cash or standing order | Largest unclaimed share; no finance staff; the "pay only on success" offer removes the risk for them | [Assumption] that this segment has the biggest unclaimed Gift Aid; validate with HMRC's published Gift Aid statistics and the Charity Commission register income bands |
| **Faith-based charities** (mosques, Muslim charities, churches outside the central Church of England giving schemes) | High individual giving and seasonal peaks (Ramadan); MWT is a ready design partner with Zakat and Fidyah funds | [Assumption]. Donations to a religious charity can reveal religious belief, which is special category data under UK GDPR |
| **Medium charities** claiming Gift Aid inconsistently | Backlog recovery and reconciliation; higher value per customer | Usually already have a CRM; integrate rather than replace |
| Out of scope for now | Large charities with finance teams; charities without UK individual taxpayer giving | |

## 4. Commercial opportunity

Revenue per charity in a billing cycle = configured % × **attributable Gift Aid received**, plus the subscription.

**Viability research:**
- `docs/COMMERCIAL-VIABILITY.md`: the report, published facts and assumptions register.
- `docs/commercial-model.xlsx`: the financial model.
- `docs/NONPROFIT-PRICING.md`: nonprofit pricing and eligibility register.

**Funding model (owner's correction, 3 December 2026):**
- **Founder-funded:** the founder pays the bootstrap's development and infrastructure costs personally and volunteers the engineering.
- **MWT pays nothing:** it doesn't fund development, pay the founder or provide an allowance.
- **MWT is the first and only pilot charity.** Once the platform works for MWT, it is offered to other charities for a reasonable fee.
- **The aim is a sustainable community technology project:** revenue funds infrastructure, development, support and, in time, paid roles, and surplus is reinvested.

Medium estimate:
- **Bootstrap cash:** about £200, using free plans.
- **Launch advice:** about £10k.
- **Founder time:** about 1,700 voluntary hours, worth about £76k.
- **After launch:**
  - Volunteer-run, the project needs about 41 paying charities.
  - To pay for its operations without unpaid labour (£48.6k a year), it needs about 88 charities over £100k income at a 10% fee, or 287 with the small-charity mix.
- Details: `docs/COMMERCIAL-VIABILITY.md` §1 and §13.

In short:
- **No-go as a self-sustaining business at up to 100 charities** under Medium assumptions once founder and engineering time is costed at market rates.
- **Conditional go** for a pilot aimed at charities over £100k income, provided pilot audits confirm the recovery assumptions.
- **Charities under £100k aren't viable customers** under any pricing tested. A free entry tier with a fee cap protects them, but still loses money for the platform.
- **Cost basis:** the platform pays standard prices, and AI inference is paid by each charity.

Illustration only, not a forecast. Take £40,000 of eligible but unclaimed donations: Gift Aid at 25p per £1 is £10,000, and a 10% fee would be £1,000 plus VAT, if VAT applies (§6). Revenue is uneven: one-off backlog recoveries come first, then ongoing claims.

What to check before building:
- The real unclaimed amount at 5 to 10 pilot charities, measured from their bank exports.
- The fee percentage charities and trustees will accept. Compare it with competitors: donation platforms that claim Gift Aid for charities, CRM Gift Aid modules, and Gift Aid recovery agencies. [Assumption] that a success fee can win against flat-price tools.
- The cost to serve each charity: onboarding, data clean-up and support per claim. This could outweigh the fee for very small charities, so consider a minimum fee or a minimum annual fee.

## 5. Product and architecture changes [Proposed]

1. **A separate product repository.** This repository's rules, privacy scanner and specs are written for one charity, and say so (R1 to R3). Keep the MWT site here as the first customer and reference site. Build the platform elsewhere, and extract the Gift Aid core (`lib/giftaid/`, matching and export logic) as a shared package.
2. **Multi-tenant data store** replacing Google Sheets for the platform: a relational database with per-charity isolation, field-level encryption for home addresses, and backups. Sheets can stay as an export.
3. **Gift Aid ledger** with explicit states and evidence:
   - Declaration (version, channel, date, cancellation).
   - Donation (source, ID, amount, date).
   - Claim line, claim batch, HMRC acknowledgement, HMRC payment, adjustment or clawback.
4. **Ingestion:** CSV import first (bank statements, PayPal, JustGiving and similar), then Open Banking and payment-provider connections.
5. **Claim submission:**
   - Phase 1: the charity's authorised official submits in Charities Online using the export, which exists today.
   - Phase 2: the platform submits through HMRC's online channel as an authorised agent (§6).
6. **Attribution and billing engine:**
   - Baseline: the charity's pre-existing claims and independently claimed Gift Aid are excluded.
   - Each claim line has a unique key and is billable once.
   - Fees are earned only on HMRC payments matched to claim lines.
   - Credit notes are issued when HMRC recovers money.
   - Invoices go to the charity separately, not deducted from the Gift Aid.
7. **Identity and roles:** trustee, treasurer and authorised official, with multi-factor sign-in, an audit log of every claim action, and four-eyes approval before a claim is submitted.
8. **Per-charity configuration:** domain, branding, funds, declaration wording, the fee % and the subscription. These replace the constants in `lib/site.ts`.
9. **Security and compliance baseline:** a data protection impact assessment, data processing agreements with each charity, Cyber Essentials, UK/EU hosting, and an AI processor policy (no donor personal data to an AI model without a lawful basis and a contract).

## 6. Legal, governance and operational questions

None of these are answered here. Each needs professional advice before the first invoice.

**HMRC**
- Can a commercial platform claim for, or alongside, a charity? Check agent and nominee authorisation, and whether platform staff count as charity "managers" under HMRC's fit and proper persons test.
- Who carries liability when HMRC recovers Gift Aid claimed in error? The charity is liable to HMRC, so the contract must refund the fee on any recovery.
- Backdating limits: recovering historical Gift Aid depends on claim time limits, which differ for charitable companies and trusts. Confirm the window before selling "historical recovery".
- **Record keeping:** the current MWT rule keeps declarations 4 years from the last donation (`specs/05-gift-aid.md` §5). Check this against HMRC's record-keeping requirements, which may require longer. This affects MWT now, not only the SaaS.
- VAT on the success fee and the subscription. Charities often can't reclaim VAT, so it may add up to 20% to their cost.

**Charity Commission and trustee governance**
- Trustees must show the fee is in the charity's best interests and good value. Provide a comparison and a cap option.
- Disclosure in the charity's accounts.
- **MWT conflict of interest:** the founder is an MWT trustee, and MWT is the first charity to adopt the platform. MWT adopting the platform, paying for it, or the project using MWT's repository, accounts, staff time or nonprofit licences raises conflict-of-interest, private benefit and IP questions. These are set out in §6c.

## 6a. Legal structure for a community technology project

**Not legal or tax advice.** The aim is a community-benefit organisation that can:
- charge charities for services
- employ people and pay reasonable salaries
- reinvest surplus in its mission rather than distribute it

A CIC is not assumed to be the answer. Facts below are from gov.uk (read 3 December 2026): the CIC Regulator's guidance, Companies House fees, "Set up a charity" and CC35. Anything else is marked as a question for advisers.

| | **CIC limited by guarantee** | **CIC limited by shares** | **Charity (CIO or charitable company)** | **Charity-owned trading subsidiary** |
|---|---|---|---|---|
| **What it is** | A company with no shareholders, run for community benefit | A company with shareholders, run for community benefit | A charity with exclusively charitable purposes. A CIO registers with the Charity Commission only; a charitable company also registers at Companies House | A company owned by a charity that trades and passes its profits to that charity |
| **Governance** | Directors and members. Must pass the community interest test and stay within it. Files an annual CIC report (form CIC34) with its accounts | As a CIC limited by guarantee, plus shareholders' rights | Trustees owe charity-law duties; regulated by the Charity Commission. Must register if income is £5,000 or more, or if it is a CIO | Directors, with the parent charity as owner. The parent's trustees must protect its assets (CC35) |
| **Asset ownership** | Compulsory asset lock, which can't be removed: assets are used for the community. On closure they go to another asset-locked body | Asset lock as for guarantee | Assets held for charitable purposes only | The subsidiary owns its assets; the charity owns the subsidiary |
| **Employing people** | Can employ staff. Directors may be paid remuneration that is "never more than is reasonable", and the Regulator can act if it is too high | As for guarantee | Can employ staff. Paying trustees is restricted and needs authority (CC11) | Can employ staff |
| **Surplus distribution** | No dividends; surplus is reinvested | Dividends allowed, capped at 35% of profits in total (Schedule 3 articles). Dividends to a CIC or a charity are not capped | No distribution; all surplus goes to charitable purposes | Profits can be Gift Aided to the parent charity (CC35) |
| **Tax** (confirm with an accountant) | Not a charity, so charity tax reliefs should not be assumed | As for guarantee | Charity tax reliefs may apply, depending on the activity. Whether selling software to other charities counts as primary purpose trading is a question for advisers | An ordinary company for tax purposes; profits Gift Aided to the parent may reduce its tax (CC35; confirm with an accountant) |
| **Setting up and running** | Registration £115 online; confirmation statement £50 a year; CIC34 report each year | As for guarantee | Charity Commission registration, annual return and accounts | Company costs, plus the parent's oversight, and a possible loan or investment from the charity |
| **Fit with the aims** | Funders tend to favour guarantee CICs (CIC Regulator). Can't later convert to shares | Allows investors, at the cost of capped dividends. Can't later convert to guarantee | Strongest public trust and possible tax and nonprofit benefits. Charitable purposes and regulation limit flexibility; whether the activity is charitable is a question for advisers | Only fits if a charity owns the project. If MWT were the owner, MWT would take on the commercial risk and the founder's conflict (§6c) |

**Open questions for specialist advice:**
- Whether the activity could be charitable.
- VAT and corporation tax for each form.
- Whether an asset lock is acceptable for founder-owned IP.
- Which form grant funders and charity customers prefer.
- Whether a CIC could later become a charity, which the CIC Regulator mentions as possible.

## 6b. Intellectual property

**Not legal advice.** First establish who owns what today. Ownership depends on who wrote the code and on what terms (personal time, employment or a contract). The repository is currently hosted under a personal account and contains MWT's site.

**Separate the two kinds of IP from the start:**
- **MWT-specific:** MWT's content, fund names, declaration wording, data, logos, branding, domain and site. This stays MWT's under every option.
- **Reusable platform:** the multi-charity Gift Aid engine, ledger, matching, claim preparation, billing and administration. It is generic, holds no MWT data or branding, and lives in a separate repository (§5.1).

| | **1. Founder owns the IP during the bootstrap, then licenses it** | **2. Reusable platform IP is transferred to a CIC (or another community body)** | **3. MWT owns the IP and licenses it** |
|---|---|---|---|
| **Implications** | Simple while there is one founder and no revenue. MWT needs a written licence that survives a sale or the founder leaving. Charities and funders may want assurance that the IP won't later be sold for private gain | Puts the IP under an asset lock, matching the community aim. Needs a written assignment and a decision on whether it is a gift or a sale at value. The founder gives up personal ownership | MWT would own software it didn't pay for. It would need to run or license it, and carry commercial risk outside its purposes. That raises trustee duties and trading questions (CC35) |
| **MWT's usage rights** | A perpetual, royalty-free licence to use the platform for MWT's own purposes, with a right to its data and an exit plan | The same licence, granted by the CIC and binding on anyone it later transfers the IP to | MWT owns the IP outright |
| **When specialist advice is needed** | Before MWT relies on the platform in production, and before charging any other charity | Before setting up the CIC, and before any assignment or valuation | Before MWT's trustees consider it at all |

**Timing:**
- Agree MWT's licence in writing before the pilot goes live.
- Decide ownership before the first other charity pays.
- Record either decision in MWT's minutes, made by trustees without a conflict (§6c).

## 6c. Governance: the founder is an MWT trustee

**Not legal advice; nothing here is a conclusion.** Charity Commission guidance:
- CC29: identifying and managing conflicts of interest
- CC11: charities paying a trustee or a connected person
- CC35: trustees, trading and tax

**The founder's position.** The founder is an MWT trustee and the person building, funding and (at first) owning the project. Any MWT decision about the project involves a conflict of interest for the founder, even though MWT pays nothing for development and benefits from it.

**Conflicts that could arise:**
- MWT adopting the platform, and depending on a trustee's project for its Gift Aid process.
- MWT paying for the platform later (Inputs B47), or for support. A payment to a trustee, or to a body they are connected to, needs a power or authority (CC11).
- MWT's data, name or results being used to promote the project, for example as a reference site.
- The founder spending MWT time, or using MWT's accounts, nonprofit licences or repository, for the project.
- The value MWT's pilot adds to IP the founder owns. This is a possible private benefit question, to be assessed by advisers.

**Independent MWT decision-making:**
- The founder declares the conflict, and it is recorded in the minutes.
- The founder takes no part in discussion or decisions about the arrangement (CC29).
- Enough non-conflicted trustees must be present to make a decision. If there aren't enough, MWT may need new independent trustees or advice (CC29).
- Decisions should rest on a written comparison with alternatives (an existing product, or staying with the current Google Sheet process), and on independent advice where trustees want it.

**Decisions for independent MWT trustees:**
1. Whether MWT adopts the platform for the pilot, and the written licence and data-processing terms.
2. Whether MWT pays anything after the pilot, and how much.
3. Whether MWT's name, data or results may be used in promoting the project.
4. Any use of MWT assets, staff time, accounts or licences by the project.
5. Any role MWT takes in the project's ownership or governance (§6a, §6b option 3).

**Keeping MWT and the project separate:**
- **Finances:** separate bank accounts. The project's costs are paid personally or by the project, never by MWT, and no MWT money is used.
- **Accounts:** the project's own accounts, separate from MWT's. Any later payment by MWT is disclosed as a related-party transaction.
- **Data:** MWT's donor data stays under MWT's control, under a data processing agreement. It is never used for the project's own purposes, and it is held separately from other charities' data.
- **Systems:** the platform has its own repository, accounts and nonprofit status. MWT's Google Workspace for Nonprofits licence and other nonprofit offers are not used for the project.

**Specialist charity-law advice is needed:**
- before the pilot relies on the platform
- before MWT pays anything
- before the project charges other charities
- before any IP transfer

**Fundraising regulation and ethics**
- Could a fee tied to donations the platform helps solicit (its pages, appeals and AI messages) make it a professional fundraiser or commercial participator, requiring statutory agreements and solicitation statements?
- Sector codes have discouraged commission-based fundraising pay. Check how a percentage of Gift Aid would be seen by the Fundraising Regulator, donors and the press.

**Contract**
- Definitions of "attributable", "baseline", "received" and "billing cycle".
- Exclusion of pending, rejected and estimated amounts.
- Charges continuing after cancellation for declarations captured during the term.
- Audit rights, dispute process, termination and data return.
- Duplicate-charge protection, mirrored in the ledger.

**Data protection**
- The platform is a processor for donor data.
- Special category data (religious belief) for faith charities.
- Using AI providers, and international transfers of data.
- Retention aligned with HMRC rules.

**Payments**
- Do not hold donor money. Payouts go directly from the provider to the charity, which avoids payment services regulation. Validate this design.

**Operations**
- Onboarding and data clean-up effort per charity.
- Support during claim deadlines.
- Professional indemnity insurance.
- HMRC enquiry support.

## 7. Recommended MVP and what to defer

**MVP: "Gift Aid recovery"**, piloted by MWT alone during the founder-funded bootstrap, at no cost to MWT. Then 3 to 5 other charities follow as the first paying customers:
1. Tenant onboarding, staff accounts and roles.
2. Declaration capture: a hosted and embeddable form, and import of paper declarations. Reuse T-042.
3. Donation CSV import, exact-rule matching with a review queue, and a one-off "unclaimed Gift Aid" report. The report is labelled an estimate and is never billed.
4. Claim preparation: the HMRC schedule export (reuse T-047) with four-eyes approval; the charity submits.
5. Recording HMRC payments: the charity uploads the remittance or bank line, and the platform matches it to the batch.
6. Fee ledger and monthly invoices: success fee plus subscription, with baseline exclusion, once-only billing per line and credit notes.

**Defer:**
- The website builder. Keep the MWT site as a showcase.
- Online donations and checkout for other charities.
- AI fundraising and communications.
- A full donor CRM.
- Direct HMRC submission as an agent.
- Open Banking.
- The Gift Aid Small Donations Scheme.

Deferring these keeps the MVP's legal surface to processing donor data and invoicing.

**MVP specification:** the MWT-only MVP is specified in `docs/mvp/README.md`: requirements, user journeys, data model and architecture, backlog and costs. It narrows the list above for MWT as the only charity. Tenant onboarding and invoicing move to the multi-charity backlog, and the fee calculation is kept as a report at 0%.

**MWT in the meantime:** finish the current launch work (`specs/11-plan-and-tasks.md` §5.1). Don't refactor this repository into a multi-tenant platform before MWT goes live.

## 8. Decisions needed from the owner

1. **Legal structure** for the community project (§6a), after specialist advice.
2. **IP ownership** and MWT's written licence (§6b). The licence must be in place before the pilot goes live; ownership must be decided before the first other charity pays.
3. Should the platform live in a new repository, with this one staying MWT's site (§5.1)?
4. Should we commission advice on the HMRC, fundraising-regulation, VAT and record-keeping questions before the pilot?
5. Which pilot charities, and what fee % and subscription will we test?
6. Should MWT's own 4-year Gift Aid retention be reviewed now against HMRC's record-keeping rules?
7. **For independent MWT trustees, not the founder (§6c):**
   - adopting the platform
   - MWT's licence and data terms
   - any payment after the pilot
   - use of MWT's name and assets
