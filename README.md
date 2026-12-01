# mwt-website

Website for **Mercy Welfare Trust** (UK Registered Charity 1147907): a Next.js rebuild of the
existing site at <https://mercywelfaretrust.com>. Public contact: info@mercywelfaretrust.com.

## Getting started

Requires Node.js 22 or later.

```bash
npm ci
npm run dev        # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm run build` | Static export to `out/`, copied to `dist/` with `dist/preview.zip` |
| `npm run preview:local` | Serves `dist/` at http://127.0.0.1:4173 |
| `npm test` | Vitest component tests and `node:test` script/guardrail tests |
| `npm run check` | Lint, type check, tests, spell check and privacy scan (run before every PR) |

## How the project works

- **Specs first.** `specs/` is the contract and `specs/constitution.md` holds the rules. Start there.
- **Rules for AI agents:** see [`AGENTS.md`](AGENTS.md).
- **Privacy:** no UK street addresses, postcodes or personal data anywhere. `npm run privacy:scan` enforces this in CI.

## CI overview

| Workflow | Trigger | Purpose |
| --- | --- | --- |
| Build on Pass | PRs, `main` | Lint, types, tests, spell check, privacy scan, build, Cloudflare Pages preview |
| Unit Tests | PRs | Fast guardrail tests |
| Free AI PR Reviewer | PRs | Gemini review plus address scan; can dispatch the review-fix agent |
| AI Spell Check | PRs | Spelling report and suggested dictionary words (never pushes) |
| AI PR Description | PRs | Adds an AI summary block to the PR body, keeping what you wrote |
| Agent Review Fix / Dev & Tester / `/ai-fix` | Dispatch, requirement changes, PR comments | AI agents that propose patches, all checked by `scripts/validate-agent-patch.mjs` |
| Merge Gatekeeper | After the checks above | Escalates risky PRs; optional auto-merge only after an AI review approves the head commit |
| Drive Preview / Clean Up Drive Preview | Manual | Stage or remove a preview archive in Google Drive |
