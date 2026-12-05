# The charity platform has its own repository

The multi-tenant Gift Aid platform (the SaaS product with Mercy Welfare Trust as its first charity) was planned here in PRs #85, #86 and #87. Its documents moved, with their history, to the **charity-platform** repository on 4 December 2026 (its PR #1):

| Was here | Now in charity-platform |
|---|---|
| docs/PRODUCT-STRATEGY.md | `charity-platform:docs/strategy/PRODUCT-STRATEGY.md` |
| docs/COMMERCIAL-VIABILITY.md, docs/NONPROFIT-PRICING.md, docs/commercial-model.xlsx | `charity-platform:docs/strategy/` |
| docs/mvp/ PRD, user journeys, backlog | `charity-platform:docs/product/` |
| docs/mvp/ architecture, engineering baseline, observability, testing | `charity-platform:docs/architecture/` and `charity-platform:docs/adr/` |
| docs/mvp/ Milestone 1 plan and execution plan | `charity-platform:docs/delivery/` |

**What stays here:** this website, its content, forms, Gift Aid form and Google Sheet scripts, deployments and CI, all unchanged. The audit of this prototype and its cleanup backlog stay too: `docs/PROTOTYPE-AUDIT.md`.

The old versions remain readable in this repository's history (for example `git log -- docs/mvp`).

**Rules carry on as before:** nothing in this repository depends on the platform, and the platform doesn't deploy to this site's Cloudflare projects. Until MWT moves onto the platform, this site's Gift Aid process is the live one.

## Update, 5 December 2026: this website will move onto the platform

The founder decided that MWT's website will become the first charity website built on the platform's reusable **Website Module** (decisions W1 to W7, recorded in `charity-platform:docs/architecture/WEBSITE-MODULE.md` §9; W8 deferred). Task T-060 in `specs/11-plan-and-tasks.md` tracks it here.

- **Nothing changes here yet.** This repository stays the live, deployable website until a cutover the owner and the CEO approve. The DNS rules in the launch gate (`specs/11-plan-and-tasks.md` §5) still apply.
- **Gift Aid is frozen:** the Gift Aid form, donations, basket, Google Sheets and Apps Script stay here, unchanged. Where they are served after cutover is decision W8, taken before cutover.
- **Content becomes tenant data.** MWT's pages, funds' text, photos (with their consent references), redirects, branding and tagline are imported into the platform as MWT's own content, never copied into platform code.
- **Decap CMS is replaced** by the platform's editor (drafts, review and publishing) and is retired only after cutover.
- **Analytics:** the platform uses Cloudflare Web Analytics instead of PostHog, subject to the privacy check (T-026). The PostHog tasks (T-022 to T-024 and T-027) are on hold.

## Update, 5 December 2026 (later): MWT first, then extraction
The owner's approved decisions Q-1 to Q-10 ([charity-platform gap assessment §7.1](https://github.com/kamilshah/charity-platform/blob/main/docs/architecture/PLATFORM-GAP-ASSESSMENT.md); summary in `docs/PLATFORM-MIGRATION-READINESS.md` §6) and binding decisions B1–B7 (constitution §5) change the earlier plan:
- **Built here first:** Gift Aid, donations (PayPal), contact and notifications are **completed and proven in this repository first**, behind storage and provider adapters. They are then extracted into the Charity Platform deliberately.
- **Donor records:** they stay in the charity's own Google Drive. The platform keeps no donations database.
- **Running independently:** this website stays live and independently deployable until the migration is tested and approved.
- **MWT's own CMS infrastructure is paused (Q-8):** content is edited through pull requests, with AI drafts and human approval.
- **The register:** `docs/PLATFORM-MIGRATION-READINESS.md` tracks each capability's readiness, interfaces and data. It replaces the "Nothing changes here yet" and "Gift Aid is frozen" points above.

