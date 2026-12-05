# AGENTS.md

Operating manual for AI coding agents working in this repository.
Humans: the authoritative rules live in `specs/constitution.md`. This file summarises them and points to the specs.

## 1. Project snapshot

- **What:** Public website for **Mercy Welfare Trust** (UK Registered Charity No. 1147907), a Next.js rebuild of the existing WordPress site.
- **Canonical domain:** `https://mercywelfaretrust.com`
- **Stack:** Next.js App Router (16 LTS), React, TypeScript (strict), Node.js LTS.
- **Method:** Spec-driven development. `specs/` is the contract; code must satisfy it.

## 2. Read first, in this order

1. `specs/constitution.md`
2. The spec(s) for your task (see the index in section 8)
3. `specs/11-plan-and-tasks.md` for the task ID, dependencies and acceptance criteria
   If these conflict or a needed decision is missing, **stop and ask** (section 7).

## 3. Hard rules (never break)

1. **No UK street addresses or postcodes** anywhere: code, content, metadata, JSON-LD, tests, specs, Drive assets, or examples. Form fields that collect donor Gift Aid details must follow `specs/05-gift-aid.md` and never display or store a UK street address or postcode publicly.
2. **Only public email:** `info@mercywelfaretrust.com` (never introduce other public email addresses or non-canonical contact domains).
3. **Only canonical domain:** `https://mercywelfaretrust.com` for links, canonicals, sitemap, JSON-LD, and redirects.
4. **No PII** (names, emails, phones, Gift Aid addresses) in logs, analytics parameters, client bundles, test fixtures, PR descriptions, or CI output.
5. **Do not write or alter religious content** (Qur'an, Hadith, fiqh rulings, Zakat/Kaffarah/Fidya rules). Use text from `specs/02-content-migration.md` verbatim; flag anything that looks wrong.
6. **Do not invent facts:** rates, dates, amounts, fund codes, bank details, charity details, or beneficiary stories. If it is not in a spec, ask.
7. **Gift Aid, donation flows, and reconciliation** follow `specs/05-gift-aid.md` and `specs/04-donation-and-payments.md` only.

## 4. Commands

Node.js 22.18 or later. Run `npm run check` before every PR. The Node tests load `.ts` files directly, which needs type stripping on by default (from v22.18.0); CI uses the latest 22.x.

| Purpose              | Command                       |
| -------------------- | ----------------------------- |
| Install              | `npm ci`                      |
| Dev server           | `npm run dev`                 |
| Build (static export to `out/`, packaged to `dist/` + `dist/preview.zip`) | `npm run build` |
| Serve the build locally | `npm run preview:local`    |
| Lint                 | `npm run lint`                |
| Type check           | `npm run typecheck`           |
| Unit/component tests | `npm test` (Vitest + `node:test`) |
| E2E tests (Playwright, builds first) | `npm run test:e2e`  |
| Spell check          | `npm run spellcheck`          |
| Privacy scan         | `npm run privacy:scan`        |
| Image variants / upload check | `npm run images` / `npm run images:check` |
| Content page check   | `npm run content:check`       |
| Spec lint (docs match code) | `npm run spec:lint`   |
| Old-address check (network) | `npm run legacy:check` |
| **Run everything**   | `npm run check`               |

## 5. Code conventions

- App Router under `app/`; shared UI in `components/`; content in `content/` (`funds.json`, `funds/`, `pages/`); helpers in `lib/` (`lib/seo/metadata.ts`, `lib/content/catalog.ts`, `lib/contact/`, `lib/giftaid/`); server code in `functions/` (Cloudflare Pages Functions); the queries and Gift Aid Sheet scripts in `integrations/google-sheet/`; privacy rules in `scripts/lib/privacy-patterns.mjs`. Campaign Markdown and reconciliation helpers are planned, not built.
- **Keep the docs true.** When behaviour, files or decisions change, update the specs in the same PR. `npm test` runs spec lint (`scripts/spec-lint.mjs`): paths named in specs, AGENTS.md, skills and docs must exist, retired facts may not reappear, and the `04` fund table must match `content/funds.json`. Mark unbuilt work "planned" or `[TBD]`.
- **Server Components by default.** Add `'use client'` only for the donation catalogue/basket, Gift Aid form, contact form, and the header navigation (`components/layout/SiteNav.tsx`: dropdowns and mobile menu).
- Every route exports metadata with a unique title, description, and `alternates.canonical` under `https://mercywelfaretrust.com`.
- Use `next/image` with local or explicitly allow-listed assets (including synced campaign media from Google Drive once approved); every image needs alt text.
- **Exception:** CMS components in `components/cms/` use plain `<img>` with width and height, and no `next/*` imports, so they render outside Next.js (REQ-CMS-001, `specs/06-content-model.md` §9).
- Use design tokens from `specs/07-design-system.md`; no hard-coded colours.
- Accessibility target: WCAG 2.2 AA. Semantic HTML first, labelled form controls, visible focus.
- Fund names and slugs come from the catalogue in `specs/04-donation-and-payments.md`; never hard-code a new fund code.
- The charity's name, registration, contact email, domain, tagline, logo and bank details come from `content/charity.json` through `lib/site.ts` (T-070); never hard-code them in shared components (`tests/unit/charity-config.test.mjs` checks).
- Use typographic apostrophes in user-facing copy where the spec does.

## 6. Workflow

- **One task per branch and PR.** Title: `T-### short description`. Link the spec section(s) and task ID.
- Every PR must have a green CI run and a preview URL.
- Content and campaign changes need review by the Treasurer (fund codes) and approval by the CEO before merge to production.
- Do not push to `main`. Do not change CI, security headers, or the privacy scanner unless the task says so.
- Add or update tests with each change; map them to requirement IDs in `specs/10-test-plan.md`. Test layout (`specs/10-test-plan.md` §1): component tests next to the code, `tests/unit/`, `tests/scripts/` (tooling, sensitive) and `tests/e2e/`; no `.only`, no silent skips, counts from the data.

## 7. Stop and ask when

- Two specs disagree, or a spec is silent on something the task needs.
- An open item is involved (for example the Fidya rate £6 vs £7, campaign expiry rules, or Gift Aid storage).
- The task touches donor data, payments, multi-channel reconciliation, analytics tags, the privacy policy, or religious text.
- You would need to add a dependency, a remote image host, or a third-party script.
- The task touches DNS, IONOS, custom domains, go-live or removing the WordPress site. First check the **launch gate** in `specs/11-plan-and-tasks.md` §5: until every gate item is ticked, remind the owner that the new site does not yet match today's website and do not change DNS or IONOS.
  Ask in the PR or issue with the exact question and your proposed default. Do not guess.

## 8. Spec index

| File                                  | Covers                            |
| ------------------------------------- | --------------------------------- |
| `specs/constitution.md`               | Rules, budgets, decision log      |
| `specs/00-existing-site-content.md`   | Content captured from the old site |
| `specs/01-site-architecture.md`       | Site map, routes                  |
| `specs/02-content-migration.md`       | Final copy, URL map               |
| `specs/03-requirements.md`            | User stories, acceptance criteria |
| `specs/04-donation-and-payments.md`   | Funds, channels, flow             |
| `specs/05-gift-aid.md`                | Declaration, storage, retention   |
| `specs/06-content-model.md`           | Markdown schema, Drive media      |
| `specs/07-design-system.md`           | Tokens, components                |
| `specs/08-seo-redirects-analytics.md` | Redirects, metadata, events       |
| `specs/09-editorial-and-delivery.md`  | Previews, approvals, CI           |
| `specs/10-test-plan.md`               | Tests and gates                   |
| `specs/11-plan-and-tasks.md`          | Task list                         |

## 8a. CI and AI agents

- PR previews deploy to Cloudflare Pages (`mwt-website-preview`): *Build on Pass* builds them with no secrets, and *Deploy Preview* (`main`'s copy) deploys them. No Cloudflare credential is ever available to pull-request code; tokens live only in the `preview`, `trial` and `production` GitHub environments (`docs/CLOUDFLARE-CREDENTIALS.md`). The Google Drive preview channel was removed (T-040).
- **One AI configuration** (`scripts/lib/ai-defaults.mjs`, T-038): repo variable `AI_PROVIDER` = `gemini` (default, the BAU provider) or `claude`; `GEMINI_MODELS` (comma-separated, tried in order) and `CLAUDE_MODEL`; secrets `GEMINI_API_KEY` and `ANTHROPIC_API_KEY`. It applies to the AI review and the Dev & Tester agent; spell check, dictionary suggestions and PR descriptions always use Gemini. OpenAI is not used. The Dev & Tester agent is **paused** (manual `workflow_dispatch` runs only; `CLAUDE_EFFORT` tunes Claude). The Developer agent sees all of `specs/` and `AGENTS.md`.
- AI agents return whole files as JSON (never diffs). `scripts/apply-agent-files.mjs` validates every path before writing, and `scripts/validate-agent-patch.mjs` re-checks the working tree. The tester adds new `*.agent.test.tsx` files and never overwrites existing colocated tests. Agents may only change `app/`, `components/`, `lib/`, `pages/`, `src/`, `public/` (developer/fix), or test files (tester). Never `specs/`, `scripts/`, `.github/`, or config.
- AI-written tests run in a separate job with no secrets before anything is pushed.
- **AI review** (`scripts/ai-review.mjs`, workflow *AI PR Reviewer*): the model must return findings that quote the diff; the script drops unverified findings and decides the verdict (APPROVED, CHANGES_REQUESTED, NEEDS_HUMAN for sensitive areas or a cut diff, NONE if it could not run). Provider: `AI_PROVIDER` (above). The reviewer runs from the base branch, and a PR that changes it, the agent scripts or AGENTS.md always needs a human. The verdict is advisory.
- **Dependabot** (`.github/dependabot.yml`) opens monthly grouped npm and Actions PRs. Keep npm versions exact and actions SHA-pinned (`tests/scripts/dependencies.test.mjs`). Preview, AI review and AI spell check skip Dependabot PRs (no secrets); all tests still run.
- The Merge Gatekeeper only auto-merges when an AI review has approved the exact head commit and the PR has no `needs-human` label; auto-merge stays off (`GATEKEEPER_MERGE_ENABLED` unset). A human approval on `main` is still required by branch protection.

## 8b. Agent roles

AGENTS.md is the only instruction file (`GEMINI.md` just loads it for Gemini CLI). Every role follows sections 2–7; this is what each role is for.

- **Product owner:** gathers and refines requirements with the human owner; writes user stories (Given/When/Then) in `specs/03-requirements.md` and tasks in `specs/11-plan-and-tasks.md`; asks short, high-impact questions with a proposed default; flags what needs the CEO, Treasurer, IT Director or a scholar. Writes no application code and merges nothing.
- **Developer:** one task per branch and PR; builds from the specs; adds tests and updates the specs in the same PR; runs `npm run check` and states anything left unverified.
- **Tester:** writes `node:test` tests in `tests/unit/` and Playwright tests in `tests/e2e/` (agent-written component tests are new `*.agent.test.tsx` files); maps them to `REQ-*`/`T-*` IDs in `specs/10-test-plan.md`; covers the privacy, domain and email guardrails; reports open `[TBD]` items instead of guessing.
- **Reviewer and gatekeeper:** `scripts/ai-review.mjs` and the Merge Gatekeeper (section 8a). Escalate to a human when a check fails, the diff is out of scope, or it touches payments, reconciliation, Gift Aid, privacy, headers, CI or religious text.

## 9. Definition of done

- [ ] Meets the task's acceptance criteria
- [ ] `npm run check` passes (lint, types, tests, CSpell, privacy scan)
- [ ] No addresses, postcodes, extra emails, or PII introduced
- [ ] Preview URL works on mobile and desktop
- [ ] Spec updated if behaviour changed
