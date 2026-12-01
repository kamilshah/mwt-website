# Editorial and Delivery Workflow

| Field | Value |
|---|---|
| Status | Draft |
| Owner | IT Director |
| Reviewers | CEO, Treasurer |
| Version | 0.2 |
| Last updated | 2026-12-01 |
| Depends on | constitution, 06-content-model |

> Inherits all rules in `specs/constitution.md`. Never include a UK street address or postcode; use `info@mercywelfaretrust.com` as the only public email and `https://mercywelfaretrust.com` as the canonical domain.

## 1. Environments
| Environment | URL | Purpose |
|---|---|---|
| Local | `npm run dev` (http://localhost:3000) or `npm run preview:local` for the built site | Development |
| Preview (per PR/branch) | `https://<branch>.mwt-website-preview.pages.dev` (posted on each PR) | CEO/volunteer review. Deleted automatically when the PR is merged or closed (workflow *Clean Up Cloudflare Preview*, `scripts/delete-branch-previews.mjs`) |
| Production | `https://mercywelfaretrust.com` | |

## 2. Branching and release
Branch naming, PR template, merge rules, who may merge.

## 3. Content publishing flow
Draft → AI-assisted Markdown → PR → preview URL → Treasurer fund-code check → CEO approval → merge → deploy → revalidate.
- Campaign media arrives through Google Drive `Campaigns/<slug>/` with alt text and a consent reference (`06-content-model.md` §5).
- Periodic refresh: the Zakat page's silver nisab £ value (612.36g × current silver price) is refreshed `[TBD: monthly]` by `[TBD: owner]` and always shown with its "as of" date; seasonal funds (Ramadan 2027) are reviewed before each season.
- Deferred until confirmed: checkout details (PayPal, Santander, JustGiving, MuslimGiving) and GA4/Google Ads conversion mappings.

## 4. Approval matrix
| Change type | Author | Reviewer | Approver |
|---|---|---|---|
| Seasonal campaign | Volunteer | Treasurer | CEO |
| Policy text (100% donation, Gift Aid, privacy) | IT Director | Treasurer | CEO + Trustees |
| Code/infra | | | IT Director |

## 5. CI checks
- [x] Privacy scan (addresses/postcodes/email) — `npm run privacy:scan`, on source and built output
- [x] CSpell — `npm run spellcheck`
- [x] Type check, lint, build — `npm run typecheck`, `npm run lint`, `npm run build`
- [x] Unit and component tests — `npm test` (Vitest + `node:test` in `tests/unit/`)
- [ ] End-to-end tests — `npm run test:e2e` (Playwright, desktop and mobile, against the built site) runs locally; a CI job is `[TBD]`
- [ ] Accessibility (axe)
- [ ] Lighthouse thresholds
- [ ] Link check
- [ ] Frontmatter validation

## 6. Rollback and incident response
## 7. Access and secrets management
Contact form function settings (Cloudflare Pages → Settings → Variables and secrets, Production and Preview; local: `.dev.vars`, git-ignored). Names are listed in `.env.example`, which never holds values:

| Name | Kind | Purpose |
|---|---|---|
| `CONTACT_TO_EMAIL` | Variable | Inbox that receives enquiries |
| `CONTACT_FROM_EMAIL` | Variable | Verified sender address at the email provider |
| `EMAIL_API_KEY` | Secret | Email provider API key (provider `[TBD]`) |
| `EMAIL_API_URL` | Variable (optional) | Provider endpoint; defaults to Resend's |

The preview deploy job checks out `functions/` and `lib/contact/` (sparse checkout) so `wrangler pages deploy dist` uploads the Pages Function with the static site. Production deployment: `[TBD]`.
## 8. DNS and hosting runbook (IONOS)
Not yet. The launch gate, target environments and cutover/WordPress removal plan are in `11-plan-and-tasks.md` §5. Do not change DNS or IONOS until that gate is fully ticked.
