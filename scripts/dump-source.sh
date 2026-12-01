#!/usr/bin/env bash
# Prints source files with headers, for giving AI agents the current code.
# Agents return whole files, so they need to see whole files.
# Usage: scripts/dump-source.sh <max-total-bytes> <dir-or-file> ...
set -euo pipefail
MAX="$1"; shift
TOTAL=0
while IFS= read -r f; do
  SIZE=$(wc -c < "$f")
  if [ $((TOTAL + SIZE)) -gt "$MAX" ]; then
    printf '=== %s (omitted: context limit reached)\n' "$f"
    continue
  fi
  TOTAL=$((TOTAL + SIZE))
  printf '=== %s\n' "$f"
  cat "$f"
  printf '\n'
done < <(find "$@" -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.mjs' -o -name '*.css' -o -name '*.md' \) 2>/dev/null | sort)
