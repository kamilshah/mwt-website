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
- **MWT conflict of interest:** if the people building this business are MWT trustees, staff or connected to them, then charging MWT a fee, or using MWT's repository, accounts, staff time or Google Workspace for Nonprofits licence for a commercial product, raises private benefit, intellectual property ownership and conflict-of-interest questions. Resolve who owns this code, and on what terms, before going further.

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

**MVP: "Gift Aid recovery"**, piloted with MWT and 3 to 5 other small charities:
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

**MWT in the meantime:** finish the current launch work (`specs/11-plan-and-tasks.md` §5.1). Don't refactor this repository into a multi-tenant platform before MWT goes live.

## 8. Decisions needed from the owner

1. Who owns the platform and its intellectual property, and how is the MWT conflict of interest managed (§6)?
2. Should the platform live in a new repository, with this one staying MWT's site (§5.1)?
3. Should we commission advice on the HMRC, fundraising-regulation, VAT and record-keeping questions before the pilot?
4. Which pilot charities, and what fee % and subscription will we test?
5. Should MWT's own 4-year Gift Aid retention be reviewed now against HMRC's record-keeping rules?
