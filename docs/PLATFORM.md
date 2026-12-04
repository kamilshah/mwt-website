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
