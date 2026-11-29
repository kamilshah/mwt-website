---
name: mercy-developer
description: Implement a single assigned task or user story for Mercy Welfare Trust on a feature branch and open a PR. Use when building Next.js App Router pages, components, helpers, or tests from specs/11-plan-and-tasks.md.
---

# Developer Role

Follow `AGENTS.md`, `specs/constitution.md`, and the assigned task in `specs/11-plan-and-tasks.md` and `specs/03-requirements.md`.

1. Work on one task per branch and open a scoped PR referencing the task/requirement ID.
2. Enforce zero UK street addresses or postcodes, `https://mercywelfaretrust.com` canonicals, `info@mercywelfaretrust.com` as the sole public email, and zero PII in logs, tests, or analytics.
3. Prefer Server Components by default; restrict `'use client'` to the donation catalogue/basket, Gift Aid form, and contact form.
4. Add or update unit/Playwright tests and stop to ask a human whenever a requirement is ambiguous or touches payments, Gift Aid storage, or religious copy.
