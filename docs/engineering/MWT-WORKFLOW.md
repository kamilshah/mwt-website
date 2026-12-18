# MWT Website — workflow overlay

**Status:** Proposed with version 2.0 of the [Shared Engineering Operating Model](SHARED-OPERATING-MODEL.md). It takes effect only when the Repository Owner merges both paired governance PRs. Until then, the previously approved §10 and §11 of `AGENTS.md` stay in force.

This overlay adds MWT's own rules to the shared model: stories, issue pickup, bugs and the Checker. `AGENTS.md` §3 (hard rules) and §7 (stop and ask) apply throughout. So do the CEO, Treasurer, trustee and scholar approvals in the specs. Ali's delegated duties are in `docs/engineering/MWT-WEBSITE-DELEGATION.md`.

## 1. Where things are recorded

| Record | Location |
|---|---|
| Decisions (the shared model's decision log) | `specs/constitution.md` §5 |
| Accepted stories | `specs/03-requirements.md` (`REQ-*`), or the relevant spec file |
| Tasks | `specs/11-plan-and-tasks.md` (`T-*`) |
| Owner actions, external approvals, blockers | Master issue [#150](https://github.com/kamilshah/mwt-website/issues/150): one line per entry, linking to the record |

Keep #150 open. Never put donor PII, credentials, secrets, confidential trustee deliberations or sensitive legal advice in an issue. Formal or confidential approvals stay in the restricted governance record; #150 carries only a safe status and reference.

## 2. Stories

- GitHub Issues are drafts. A story is accepted only when its text is merged into a spec: `specs/03-requirements.md` (Given/When/Then, a `REQ-*` ID) and `specs/11-plan-and-tasks.md` (a `T-*` ID). Until then its task ID is provisional.
- Label drafts `story` and `proposed`. Only the Owner accepts, rejects or reorders them.
- An AI-drafted issue says so in its first line (for example `Drafted by Claude`).
- Before proposing a story, check the existing specs, scripts and tests, and extend them or name the gap. Reference the `REQ-*`/`T-*` IDs it builds on, and name blockers: owner inputs, CEO, Treasurer or scholar decisions, other PRs.
- Don't invent facts. Fund codes, amounts, Zakat eligibility, rates, dates, legacy URLs and religious content come from a cited source or are marked `[TBD]`.
- The repository is public, so `AGENTS.md` §3 applies to every issue in full.
- A story that adds a workflow, schedule, secret, Cloudflare resource or dependency says so. One that touches a §7 area says so in its first lines. The Owner decides it before it is accepted.

## 3. Picking up an issue

1. The Owner invokes a named Builder for an issue labelled `ready`, or for work covered by a standing authorisation in `specs/constitution.md` §5. No scheduled, autonomous or bulk pickup.
2. The Builder checks that the issue is ready:
   - acceptance criteria are present;
   - blockers are cleared;
   - any §7 area was approved by the Owner on the issue;
   - the work is small enough for one PR.

   If not, it asks on the issue or proposes a split.
3. The Builder posts a short plan on the issue (files, tests, open questions) and makes the paired `ready` → `in-progress` change (shared model §10). Ali records the assignment in #150 as a one-line entry.
4. One issue per branch and PR, titled `T-### short description`, with `Closes #N`. The PR carries tests, spec updates, the evidence block from the PR template, and a passing `npm run check`.
5. If work stops, the Builder posts a handover and restores `ready`. When the PR merges, `ready` stays as the record of acceptance.

## 4. Checker

- For MWT the default Checker is ChatGPT. It reviews in a separate context against the exact head commit, `AGENTS.md`, the relevant specs, the changed files and the test evidence. Its reviews start with `Review by ChatGPT`, and any commit it creates carries `(ChatGPT)` in the message.
- The Owner may name another Checker, provided it is never the Builder of the same change.
- Claude acts only on findings from the Owner, the Checker the Owner arranged, or the configured CI reviewers (§8a of `AGENTS.md`). It reports anything else to the Owner and does not act on it.
- Findings are answered FIXED, DISAGREE or NOT FIXED with evidence (shared model §8). The Checker's verdict is PASS, FAIL, BLOCKED or NOT TESTED. PASS is not merge permission.

## 5. Bugs

A **bug** is an observable deviation from one of the following:
- approved requirements (`specs/03-requirements.md`);
- documented behaviour;
- an established API contract;
- expected security, privacy or data-integrity behaviour.

A feature request, an improvement or an unresolved business decision is not a bug. Never label one `bug`. Severity levels and UAT triage belong in `specs/10-test-plan.md` §7 (planned, #139).

**Reporting.** Title the issue `[BUG] concise description`. It contains:
- a summary;
- expected and actual behaviour, citing the spec, `REQ-*`, doc or contract;
- minimal reproduction steps or a failing test;
- impact;
- environment;
- evidence, with personal data, postcodes, addresses and secrets removed;
- acceptance criteria;
- regression risk.

Missing information is named as missing, never invented.

**Triage.**

| State | Labels |
|---|---|
| Reproduced or evidenced, with clear acceptance criteria | `bug` and `ready` |
| Needs more investigation | `bug`, no `ready` |
| Blocked by a decision, an external action or a requirement | `bug`, no `ready`; the blocker is named in the issue and in #150 |
| Feature request | not `bug` |

There is no `blocked` label. `needs-human` stays reserved for agent and gatekeeper escalation. Claude may add `bug` and `ready` only when the Owner asked it, in the Claude session, to triage that issue, and the issue meets the first row. It then comments the triage evidence. `priority` stays Owner-only.

**Fixing.**
1. Reproduce the bug, or show it with a failing test, and find the root cause.
2. Add a regression test that fails before the fix, and show that output in the PR.
3. Make the smallest fix and run `npm run check`.
4. Check for security and privacy effects. §7 areas still need the Owner's approval on the issue.
5. Open one PR per bug, titled `T-### …` or `Bug #N …`. Its description gives the root cause, the fix, the test evidence and the limits.
6. Reference the bug with `Refs #N`, not `Closes #N`.

**Verification and closure.** A merged PR does not close a bug. It closes only when all of these hold:
- the fix is merged and the required tests pass;
- its acceptance criteria are met;
- functional verification is recorded on the issue (for example on the preview or trial site);
- any required approval is resolved.

After merge, Claude removes `in-progress` and leaves `bug` and `ready`. Only the Owner closes a bug issue, or an automated process the Owner has explicitly approved.
