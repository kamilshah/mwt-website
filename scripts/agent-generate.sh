#!/usr/bin/env bash
# Sends an agent request ({ "system": ..., "prompt": ... }) to the configured provider and writes
# the { files: [...] } JSON response for scripts/apply-agent-files.mjs.
# Usage: scripts/agent-generate.sh <request.json> <out.json>
# Env:   AGENT_PROVIDER = gemini (default) | claude
#        gemini: GEMINI_API_KEY, optional GEMINI_MODELS
#        claude: ANTHROPIC_API_KEY, optional CLAUDE_MODEL / CLAUDE_EFFORT
set -euo pipefail
case "${AGENT_PROVIDER:-gemini}" in
  gemini) exec node scripts/gemini-generate.mjs --json-files "$1" "$2" ;;
  claude) exec node scripts/claude-generate.mjs "$1" "$2" ;;
  *) echo "Unknown AGENT_PROVIDER '${AGENT_PROVIDER}' (use gemini or claude)." >&2; exit 2 ;;
esac
