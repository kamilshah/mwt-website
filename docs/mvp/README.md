# Gift Aid recovery platform: MVP specification (proposal, 3 December 2026)

Status: **proposal for the owner and the Treasurer**. This is a product specification, not an instruction to start coding. No application code changes until the owner approves it and the decisions in `docs/mvp/PRD.md` §9 are recorded.

It defines the smallest Gift Aid recovery platform that Mercy Welfare Trust (MWT) can use as the first and only charity. MWT pays nothing for it during the founder-funded bootstrap (`docs/PRODUCT-STRATEGY.md` §4).

| Document | What it covers |
|---|---|
| `docs/mvp/PRD.md` | Product requirements: the goal and how success is measured, roles and permissions, functional requirements and acceptance criteria for each workflow, the volunteer experience, non-functional requirements and open decisions |
| `docs/mvp/USER-JOURNEYS.md` | Step-by-step journeys for MWT's volunteers, from onboarding to reconciling HMRC payments |
| `docs/mvp/ARCHITECTURE.md` | The data model, technical architecture, what to reuse from this repository, security, backups and recovery, and deployment and operating costs |
| `docs/mvp/MILESTONE-1.md` | Milestone 1 plan: architecture validated against current provider documentation, cost comparison, PR sequence for MVP-01 to MVP-05, security requirements, risks and decisions |
| `docs/mvp/OBSERVABILITY.md` | Technology decision for telemetry and observability: logs, metrics, traces, alerts, tenant dashboards, AI cost attribution, costs at 1, 10 and 100 charities, and what is built when |
| `docs/mvp/TESTING.md` | Technology decision for automated testing: tools, test pyramid and coverage targets, critical and tenant-isolation scenarios, end-to-end journeys, CI design and costs |
| `docs/mvp/EXECUTION-PLAN.md` | Two-person engineering execution plan for Milestone 1: lanes, order, ownership and working agreements |
| `docs/mvp/ENGINEERING-BASELINE.md` | Consolidated engineering baseline (proposed): stack review, ADR-001 to ADR-016, target deployment, CI/CD, two-person ownership, costs at 1, 10 and 100 charities, security and residency, the first three PRs, Claude for Nonprofits website editing, and what to agree before PR1 |
| `docs/mvp/PROTOTYPE-AUDIT.md` | Read-only audit of this prototype's Cloudflare usage, CI/CD and scripts, with a cleanup backlog and retirement plan |
| `docs/mvp/BACKLOG.md` | The scope split (MWT MVP, later MWT improvements, multi-charity, AI) and a prioritised implementation backlog |

**Ground rules carried over from this repository:**
- Gift Aid eligibility and calculations are deterministic rules with an audit trail.
- AI may suggest, but never approves eligibility or submits a claim.
- No donor personal data in logs, analytics or test fixtures (`specs/constitution.md`).

**HMRC sources** (read on gov.uk, 3 December 2026):
- "Claiming Gift Aid as a charity or CASC": <https://www.gov.uk/claim-gift-aid>
- "How to claim": <https://www.gov.uk/claim-gift-aid/how-to-claim>
- Schedule spreadsheet guidance: <https://www.gov.uk/guidance/schedule-spreadsheet-to-claim-back-tax-on-gift-aid-donations>
- Charities detailed guidance notes, chapter 3 (Gift Aid): <https://www.gov.uk/government/publications/charities-detailed-guidance-notes/chapter-3-gift-aid>
- Charities detailed guidance notes, chapter 6 (claims and returns): <https://www.gov.uk/government/publications/charities-detailed-guidance-notes/chapter-6-claims-and-returns>
- What donations charities can claim Gift Aid on: <https://www.gov.uk/guidance/gift-aid-what-donations-charities-and-cascs-can-claim-on>

Nothing here is legal or tax advice. The Treasurer confirms each HMRC rule before the first claim made with the platform.
