# AGENTS.md

Operating manual for AI coding agents working in this repository.
Humans: the authoritative rules live in `specs/constitution.md`. This file summarises them and points to the specs[cite: 11].

## 1. Project snapshot

- **What:** Public website for **Mercy Welfare Trust** (UK Registered Charity No. 1147907), a Next.js rebuild of the existing WordPress site[cite: 11].
- **Canonical domain:** `https://mercywelfaretrust.com`[cite: 11]
- **Stack:** Next.js App Router (16 LTS), React, TypeScript (strict), Node.js LTS[cite: 11].
- **Method:** Spec-driven development. `specs/` is the contract; code must satisfy it[cite: 11].

## 2. Read first, in this order

1. `specs/constitution.md`[cite: 11]
2. The spec(s) for your task (see the index in section 8)[cite: 11]
3. `specs/11-plan-and-tasks.md` for the task ID, dependencies and acceptance criteria[cite: 11]
   If these conflict or a needed decision is missing, **stop and ask** (section 7)[cite: 11].

## 3. Hard rules (never break)

1. **No UK street addresses or postcodes** anywhere: code, content, metadata, JSON-LD, tests, specs, Drive assets, or examples. Form fields that collect donor Gift Aid details must follow `specs/05-gift-aid.md` and never display or store a UK street address or postcode publicly[cite: 11].
2. **Only public email:** `info@mercywelfaretrust.com` (never introduce other public email addresses or non-canonical contact domains)[cite: 11].
3. **Only canonical domain:** `https://mercywelfaretrust.com` for links, canonicals, sitemap, JSON-LD, and redirects[cite: 11].
4. **No PII** (names, emails, phones, Gift Aid addresses) in logs, analytics parameters, client bundles, test fixtures, PR descriptions, or CI output[cite: 11].
5. **Do not write or alter religious content** (Qur'an, Hadith, fiqh rulings, Zakat/Kaffarah/Fidya rules). Use text from `specs/02-content-migration.md` verbatim; flag anything that looks wrong[cite: 11].
6. **Do not invent facts:** rates, dates, amounts, fund codes, bank details, charity details, or beneficiary stories. If it is not in a spec, ask[cite: 11].
7. **Gift Aid, donation flows, and reconciliation** follow `specs/05-gift-aid.md` and `specs/04-donation-and-payments.md` only[cite: 11].

## 4. Commands

> Replace `[TBD]` once decided. Run the full check before every PR[cite: 11].

| Purpose              | Command                         |
| -------------------- | ------------------------------- | ---------- |
| Install              | `npm ci`                        |
| Dev server           | `npm run dev`                   |
| Build                | `npm run build`                 |
| Lint                 | `npm run lint`                  |
| Type check           | `npm run typecheck`             |
| Unit/component tests | `npm test`                      |
| E2E tests            | `[TBD]`                         |
| Spell check          | `npx cspell "**/*.{md,ts,tsx}"` |
| Privacy scan         | `npm run privacy:scan`          |
| **Run everything**   | `npm run check`                 | [cite: 11] |

## 5. Code conventions

- App Router under `app/`; shared UI in `components/`; campaign Markdown in `content/campaigns/`; helpers in `lib/` (`lib/privacy/guardrails.ts`, `lib/seo/metadata.ts`, `lib/content/catalog.ts`, `lib/finance/reconciliation.ts`)[cite: 11].
- **Server Components by default.** Add `'use client'` only for the donation catalogue/basket, Gift Aid form, and contact form[cite: 11].
- Every route exports metadata with a unique title, description, and `alternates.canonical` under `https://mercywelfaretrust.com`[cite: 11].
- Use `next/image` with local or explicitly allow-listed assets (including synced campaign media from Google Drive once approved); every image needs alt text[cite: 11].
- Use design tokens from `specs/07-design-system.md`; no hard-coded colours[cite: 11].
- Accessibility target: WCAG 2.2 AA. Semantic HTML first, labelled form controls, visible focus[cite: 11].
- Fund names and slugs come from the catalogue in `specs/04-donation-and-payments.md`; never hard-code a new fund code[cite: 11].
- Use typographic apostrophes in user-facing copy where the spec does[cite: 11].

## 6. Workflow

- **One task per branch and PR.** Title: `T-### short description`. Link the spec section(s) and task ID[cite: 11].
- Every PR must have a green CI run and a preview URL[cite: 11].
- Content and campaign changes need review by the Treasurer (fund codes) and approval by the CEO before merge to production[cite: 11].
- Do not push to `main`. Do not change CI, security headers, or the privacy scanner unless the task says so[cite: 11].
- Add or update tests with each change; map them to requirement IDs in `specs/10-test-plan.md`[cite: 11].

## 7. Stop and ask when

- Two specs disagree, or a spec is silent on something the task needs[cite: 11].
- An open item is involved (for example the Fidya rate £6 vs £7, campaign expiry rules, or Gift Aid storage)[cite: 11].
- The task touches donor data, payments, multi-channel reconciliation, analytics tags, the privacy policy, or religious text[cite: 11].
- You would need to add a dependency, a remote image host, or a third-party script[cite: 11].
  Ask in the PR or issue with the exact question and your proposed default. Do not guess[cite: 11].

## 8. Spec index

| File                                  | Covers                            |
| ------------------------------------- | --------------------------------- | ---------- |
| `specs/constitution.md`               | Rules, budgets, decision log      |
| `specs/02-content-migration.md`       | Final copy, URL map               |
| `specs/03-requirements.md`            | User stories, acceptance criteria |
| `specs/04-donation-and-payments.md`   | Funds, channels, flow             |
| `specs/05-gift-aid.md`                | Declaration, storage, retention   |
| `specs/06-content-model.md`           | Markdown schema, Drive media      |
| `specs/07-design-system.md`           | Tokens, components                |
| `specs/08-seo-redirects-analytics.md` | Redirects, metadata, events       |
| `specs/09-editorial-and-delivery.md`  | Previews, approvals, CI           |
| `specs/10-test-plan.md`               | Tests and gates                   |
| `specs/11-plan-and-tasks.md`          | Task list                         | [cite: 11] |

## 9. Definition of done

- [ ] Meets the task's acceptance criteria
- [ ] `npm run check` passes (lint, types, tests, CSpell, privacy scan)
- [ ] No addresses, postcodes, extra emails, or PII introduced
- [ ] Preview URL works on mobile and desktop
- [ ] Spec updated if behaviour changed[cite: 11]
