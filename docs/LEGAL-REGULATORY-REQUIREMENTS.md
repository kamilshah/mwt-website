# MWT Website — Legal, Regulatory and Governance Requirements

**Status:** Draft for MWT trustee/Treasurer review; not legal advice  
**Version:** 1.0 — 7 December 2026  
**Charity:** Mercy Welfare Trust — registered charity in England and Wales (1147907)  
**Related system:** Charity-platform  
**Companion baseline:** docs/legal/LEGAL-REGULATORY-BASELINE.md in the separate private Charity-platform repository

> This document does not certify compliance or authorise live payments, Gift Aid claims or real-data use. MWT trustees remain responsible for charity decisions. Obtain specialist advice where marked LEGAL REVIEW REQUIRED.

## 1. Purpose

This document turns the legal and operational requirements for MWT's website into actionable acceptance criteria. It supports the existing delivery plan; it is not a reason to restart unrelated architecture planning.

It covers donations, PayPal, Gift Aid, funds, donor communications, privacy, Google Workspace, records, website content and the planned Charity-platform pilot.

## 2. Non-negotiable principles

1. MWT is the named charitable recipient of donations through its website.
2. MWT controls charitable funds, restrictions, Gift Aid claims and permanent charity records.
3. The website must not imply Gift Aid is guaranteed merely because a donor makes a declaration.
4. Payment confirmation requires server-verified provider evidence, never a browser redirect.
5. Donation, Gift Aid and marketing permissions are distinct.
6. Donor data is minimised and must not appear in logs, analytics, URLs or public pages.
7. MWT's 100% donation promise must have a precise, approved meaning and match the actual accounting/payment arrangements.
8. Charity-platform must not become the recipient or custodian of MWT donations.
9. PayPal remains in sandbox until the owner gives separate, explicit live-mode approval after successful trial testing.
10. Online donations and the Gift Aid declaration journey are intended to launch together. Older deferred/paused documentation must not override this current direction.
11. This document does not authorise changes to live systems, public content, payment mode or production data.

## 3. Donations and payments

### 3.1 Recipient and checkout disclosures

Before payment, show MWT's correct legal name and charity registration details; selected fund and restriction/purpose; amount and currency; any optional donor-paid fee; whether payment is made directly to MWT; refund/contact route; and Gift Aid as a separate optional declaration where available.

Do not describe a gift as unrestricted if the donor or appeal terms restrict it. Do not promise a use trustees cannot lawfully deliver.

### 3.2 Payment verification

- Server creates the order using MWT's own PayPal account.
- Server verifies capture status, amount, currency and provider transaction/order reference.
- Browser return/redirect is not proof of payment.
- Webhooks are authenticated and idempotent.
- Duplicate events cannot create duplicate donation records or receipts.
- Unknown/timeout capture states are reconciled with PayPal before retry.
- PayPal settles to MWT's nominated account.
- Platform operator/SaaS account must not receive or control MWT donations.
- Live credentials/mode require separate owner approval.

### 3.3 Refunds, disputes and accounting

Before live payment, Treasurer approves full/partial refund authority and escalation; PayPal disputes/chargebacks have an owner and response process; refund entries link to the original donation and fund; any Gift Aid already claimed is reviewed/corrected where required; receipt correction/cancellation is supported; gross amount, provider fee, net settlement, refund and charity ledger reconcile; audit history is not overwritten.

### 3.4 100% donation policy

Treasurer and trustees must approve a written definition and worked example covering payment-processing fees; optional donor-paid fees; any platform/SaaS fees; Gift Aid (separate from the original donation); bank charges and other deductions.

Do not publish or retain an absolute claim unless accounting supports it. If MWT absorbs payment fees from unrestricted funds, document the authority and accounting treatment.

## 4. Gift Aid

### 4.1 Declaration wording and evidence

The current wording in specs/05-gift-aid.md and lib/giftaid/declaration.ts must remain synchronised and versioned.

For every declaration preserve evidence of:
- exact wording/version shown;
- charity name and registration identity;
- donor's full name and required home address details;
- affirmative declaration action;
- server-side date/time;
- declaration reference;
- evidence that the required Gift Aid explanation was presented;
- declaration scope and associated donation(s);
- channel/source;
- cancellation, amendment and donor-notification history.

Treasurer must recheck live wording against current HMRC model wording and MWT's circumstances before activation. Historic approval does not remove the need to review material changes.

### 4.2 Retention — the four-year rule must not be used

The current specs/05-gift-aid.md rule “4 years from the donor's last donation” must be treated as superseded for implementation pending an approved retention schedule.

HMRC guidance and the Gift Aid Declaration Regulations contain specific rules for different record categories and circumstances. For example, the Regulations require an auditable declaration record to be preserved for six years from the end of the tax year in which the declaration is given. HMRC guidance also describes other periods and enduring declaration treatment. HMRC enquiries can extend the hold.

Required actions:
- Treasurer obtains HMRC/tax specialist confirmation for MWT's legal structure and records;
- create a record-by-record schedule for declarations, donation ledger, claims, HMRC correspondence, refunds, emails and backups;
- retain enduring declarations while active and for the applicable period after the final donation;
- retain cancelled declaration evidence and cancellation date;
- hold records relevant to HMRC enquiries, disputes or legal claims;
- document calculation, review, deletion and evidence of deletion;
- do not auto-delete based solely on “last donation + four years”.

The monthly “flag for review” process may remain as a review mechanism only if its threshold is updated and it never deletes records automatically.

### 4.3 Matching and claims

- Matching must be deterministic; ambiguous matches go to Treasurer review.
- Do not use AI to approve eligibility or resolve uncertain identity.
- Keep declaration, donation and claim statuses separate.
- Export only donations supported by a valid declaration and approved eligibility checks.
- Prevent duplicate claims.
- Preserve claim export/snapshot and who prepared, approved and submitted it.
- Record HMRC payments, rejections, adjustments and repayments.
- Verify claim deadlines for MWT's legal structure and accounting period.
- A prepared schedule must not be described as an HMRC-approved claim.

### 4.4 Gift Aid Sheet and email

The charity-owned Google Workspace Sheet may remain the permanent record if the Treasurer confirms it meets MWT's record-keeping and retrieval requirements.

Controls:
- restricted access, individual authorised users and periodic review;
- MFA for accounts with access;
- no public sharing;
- donor address details excluded from public pages, analytics, logs and ordinary notifications;
- email content minimised to what is necessary;
- mailbox copies and attachments included in retention schedule;
- Apps Script access and HMAC secrets protected;
- formula-injection protection and input validation;
- Sheet export/backup and restoration tested;
- changes and deletion auditable.

Google Sheets version history alone must not be assumed to satisfy every statutory evidence or audit requirement without validation.

## 5. Fund designation and religious eligibility

Each MWT fund needs a Treasurer/trustee-approved record of fund identifier/name; charitable purpose; restricted, unrestricted or designated status; Gift Aid eligibility and rationale; permitted expenditure; donor-facing terms; alternative destination/refund process if the purpose cannot be fulfilled; campaign dates; religious eligibility rules where relevant.

The platform must not make religious/fiqh decisions. Zakat, Fidyah, Kaffarah, Lillah and other religiously designated funds require MWT's authorised scholarly/board approval where appropriate.

A restricted gift must not be redirected automatically. If an appeal cannot proceed, refer it to trustees and obtain legal advice where the donor restriction cannot be met.

## 6. Donor communications and privacy

- Donation completion is not consent to marketing.
- Gift Aid declaration is not consent to marketing.
- Marketing consent is separate, optional, unbundled and recorded with timestamp and wording/version.
- Record channel-specific preferences and withdrawals.
- Do not send marketing without the required permission or other lawful basis.
- Privacy information identifies MWT as controller for its own donor processing and explains purposes, lawful bases, recipients, retention, rights and contact route.
- Review cookies/analytics before activation; apply consent where legally required.
- Donor names, emails, postcodes and donation details must not be sent to analytics.
- Do not use donor records for unrelated profiling or cross-charity marketing.

Donation data associated with religiously designated giving may reveal or permit inference of religious beliefs. MWT must assess whether Article 9 special-category data is processed, identify an applicable condition where required and complete DPIA screening. Do not assume every donation record is automatically special-category data; assess information and use.

## 7. Security, integrations and records

- Validate requests server-side.
- Keep secrets out of source control and client bundles.
- Use least-privilege access to Google Drive, Gmail and Apps Script.
- Keep donor PII out of logs, alerts, URLs, telemetry, analytics and CI.
- Turnstile is anti-abuse protection, not a substitute for security or lawful processing.
- Verify sender identity and authenticate provider webhooks.
- Keep operational references opaque and non-identifying.
- Define backup retention and restore testing.
- Document data-breach escalation and who decides whether to notify ICO or affected donors.
- Review provider locations, subprocessors and international transfer arrangements.
- Provide privacy information at point of collection for contact, Gift Aid and donation journeys.

## 8. Charity-platform pilot

Before Charity-platform processes MWT real donor data:
- MWT trustees approve the pilot and record founder/trustee conflict;
- MWT and platform operator sign service agreement and Article 28 DPA;
- MWT identifies controller responsibilities and contact;
- DPIA screening is completed and full DPIA where required;
- Google Drive/Workspace connection is authorised and verified;
- temporary data store, backups, retry queue, DLQ and manual resolution are documented;
- platform subprocessor/international transfer register is reviewed;
- export, deletion, incident support and service exit are tested;
- platform operator access to donor content is denied by default; exceptional access is time-limited, approved and logged.

The platform is not authorised to use MWT donor data for product analytics, AI training, cross-charity benchmarking or marketing.

## 9. Trustee governance and conflict

The founder's roles as MWT trustee and platform founder create a conflict whenever MWT considers a platform arrangement, even if the initial service is free or discounted.

Before a paid or otherwise beneficial arrangement:
- declare and record the interest;
- obtain unconflicted trustee review;
- exclude the conflicted trustee from discussion/decision and quorum as required;
- verify governing-document/statutory authority for any benefit;
- compare alternatives and record value for money and best interests;
- minute the decision and agreement terms;
- review the arrangement periodically.

**LEGAL REVIEW REQUIRED:** MWT governing document, exact platform legal entity, IP ownership, founder's unpaid development, future payments and whether a statutory/governing-document power is available.

No platform invoice should be approved by a conflicted trustee. A software contract does not cure a governance conflict.

## 10. MWT legal delivery gates

### MWT-G1 — Public donation launch
- Treasurer approves donor wording and Gift Aid declaration/evidence.
- Correct retention schedule is approved and four-year deletion rule disabled.
- Donation and Gift Aid journeys are tested together.
- PayPal sandbox tests pass, including duplicate webhook, timeout, refund and reconciliation scenarios.
- Privacy notice and point-of-collection notices approved.
- Fund restriction and Gift Aid flags approved.
- 100% donation wording reconciled with payment-fee accounting.
- Google Workspace access/security verified.
- Owner separately approves any switch to PayPal live mode.

### MWT-G2 — Platform pilot with real data
- Trustee conflict and pilot approval recorded.
- Service agreement and DPA signed.
- DPIA screening and full DPIA where required.
- Permanent record destination verified.
- Temporary payload lifecycle, backup retention and deletion verified.
- DLQ alerting and manual resolution tested.
- Gift Aid evidence export and retention tested.
- User access and audit trail verified.
- Incident and restore procedures exercised.

### MWT-G3 — Multi-charity commercial service
Requires the platform's separate legal classification, contracts, fee/VAT and FCA/payment assessments, and security evidence. MWT approval does not approve the platform on behalf of other charities.

## 11. MWT-specific requirements register

Priority: **P0** before the related live activity/gate; **P1** before commercial launch or feature activation; **P2** before scale.

| ID | Requirement | Priority | Owner | Acceptance evidence |
|---|---|---:|---|---|
| MWT-LEG-001 | Approve recipient and fund disclosures | P0 | Treasurer/trustees | Approved content/journey |
| MWT-LEG-002 | Define 100% donation policy precisely | P0 | Treasurer/trustees | Written policy/fee example |
| MWT-LEG-003 | Keep PayPal sandbox until explicit approval | P0 | Owner | Config and approval record |
| MWT-LEG-004 | Verify payments server-side/idempotently | P0 | Engineering | Provider integration tests |
| MWT-LEG-005 | Approve refund/dispute/reconciliation policy | P0 | Treasurer | Procedure and tests |
| MWT-LEG-006 | Replace four-year Gift Aid retention | P0 | Treasurer | Approved retention matrix |
| MWT-LEG-007 | Preserve declaration wording/version/evidence | P0 | Treasurer/engineering | Export and automated tests |
| MWT-LEG-008 | Retain required declaration address securely | P0 | Treasurer | Access/security test |
| MWT-LEG-009 | Separate donation, Gift Aid and marketing choices | P0 | Product | Journey/consent tests |
| MWT-LEG-010 | Approve fund restriction/Gift Aid matrix | P0 | Treasurer/trustees | Signed fund register |
| MWT-LEG-011 | Prevent automatic restricted-fund redirection | P0 | Engineering | Negative test |
| MWT-LEG-012 | Verify claim deadlines for MWT structure | P0 | Treasurer/adviser | Written confirmation |
| MWT-LEG-013 | Review Sheet/Apps Script access and audit | P0 | Workspace admin/Treasurer | Access review/test |
| MWT-LEG-014 | Approve privacy notice and lawful bases | P0 | Trustees/privacy adviser | Notice/processing record |
| MWT-LEG-015 | Complete DPIA screening and DPIA where required | P0 | MWT controller | Signed assessment |
| MWT-LEG-016 | Review analytics/cookies and consent | P0 before analytics | Product/privacy adviser | Scan/consent test |
| MWT-LEG-017 | Document breach escalation and ICO decision owner | P0 | Trustees/IT | Incident runbook |
| MWT-LEG-018 | Approve platform pilot/manage conflict | P0 before real data | Unconflicted trustees | Minutes/register |
| MWT-LEG-019 | Sign service agreement and DPA | P0 before processor activity | MWT/platform | Signed agreements |
| MWT-LEG-020 | Validate temporary data, backup and DLQ lifecycle | P0 before real data | Engineering/privacy | Lifecycle map/tests |
| MWT-LEG-021 | Verify photo/beneficiary/content permissions | P1 | CEO/content owner | Consent/licence register |
| MWT-LEG-022 | Accessibility-test donation and Gift Aid journeys | P1 | Product | WCAG-oriented test report |
| MWT-LEG-023 | Publish complaints/refund route | P1 | CEO/Treasurer | Published policy |
| MWT-LEG-024 | Test export, restore and charity continuity | P1 | IT/Treasurer | Restore/export evidence |

## 12. Existing MWT documents to reconcile

| Document | Required action |
|---|---|
| specs/05-gift-aid.md §5 | Mark four-year deletion rule superseded; do not implement pending approved retention matrix |
| specs/05-gift-aid.md §2 | Keep wording versioned; recheck before live activation |
| specs/05-gift-aid.md §4 | Review donor/internal email copies, full address exposure and mailbox retention |
| docs/DONATION-WORKFLOW.md | Align temporary payload lifecycle with backup retention, legal holds and manual resolution |
| docs/LAUNCH-GATE-AUDIT.md | Update stale status where donation/Gift Aid are now intended to launch together; retain sandbox/live approval gate |
| specs/04-donation-and-payments.md | Add refunds, disputes, settlement, fee transparency and 100% policy criteria |
| content/funds.json | Treat flags as configuration, not legal approval; link each fund to approved fund register |
| Privacy/cookie documentation | Review special-category inference, analytics, subprocessors, retention and international access |

Implement focused amendments and tests. Do not rewrite unrelated specifications as part of this task.

## 13. Primary legal and regulator sources

Recheck sources before implementation; law and guidance may change.

**Charity governance/fundraising**
- Charity Commission CC29, conflicts: https://www.gov.uk/government/publications/identifying-and-managing-conflicts-of-interest-in-a-charity-cc29
- Charity Commission CC11, paying trustees/connected persons: https://www.gov.uk/government/publications/charities-paying-a-trustee-or-a-connected-person-understand-the-rules-cc11
- Charity Commission CC20, fundraising duties: https://www.gov.uk/government/publications/charity-fundraising-a-guide-to-trustee-duties-cc20
- Fundraising Regulator Code (effective 1 November 2025): https://www.fundraisingregulator.org.uk/code
- Charities Act 1992: https://www.legislation.gov.uk/ukpga/1992/41/part/II

**Gift Aid**
- HMRC Gift Aid declarations: https://www.gov.uk/claim-gift-aid/gift-aid-declarations
- HMRC detailed Gift Aid guidance: https://www.gov.uk/government/publications/charities-detailed-guidance-notes/chapter-3-gift-aid
- Gift Aid Declaration Regulations 2016: https://www.legislation.gov.uk/uksi/2016/1195/contents

**Data protection/payments/accessibility**
- ICO special-category data: https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/lawful-basis/a-guide-to-lawful-basis/special-category-data/
- ICO DPIAs: https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/accountability-and-governance/data-protection-impact-assessments-dpias/
- ICO international transfers: https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/international-transfers/
- FCA payment services: https://www.fca.org.uk/firms/consider-if-you-provide-payment-services
- GOV.UK accessibility: https://www.gov.uk/guidance/accessibility-requirements-for-public-sector-websites-and-apps

## 14. Review and change control

MWT trustees approve charity policy, fund restrictions, fundraising representations and the MWT/platform relationship. Treasurer owns Gift Aid, financial controls, claim evidence and retention approval. Website owner controls engineering implementation and release sequencing subject to trustee/owner approvals.

Review when payment flow, fund catalogue, declaration wording, data destination, analytics, platform relationship or legal guidance changes. Track each requirement as **Open**, **In progress**, **Implemented — evidence pending**, **Verified**, **Accepted risk**, or **Not applicable — reason recorded**. Do not mark Verified without evidence and relevant approval.

**End of MWT baseline.**
