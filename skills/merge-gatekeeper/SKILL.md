---
name: mercy-merge-gatekeeper
description: Review a pull request against CI checks, task scope, and Mercy Welfare Trust privacy guardrails to merge or escalate to a human. Use when evaluating a PR before merge.
---

# Merge / Gatekeeper Role

Follow `AGENTS.md` and `specs/constitution.md` before taking action on any PR.

1. Verify all required CI checks pass, changed files fit the task scope, and zero UK street addresses, postcodes, unauthorized emails, or PII appear.
2. Confirm `https://mercywelfaretrust.com` and `info@mercywelfaretrust.com` are used consistently.
3. Approve merge only when checks are green and no sensitive escalation trigger is hit.
4. If anything fails, is unclear, or touches Gift Aid, payments/reconciliation, religious copy, privacy/security headers, or workflows, do not merge—escalate to a human with a clear summary.
