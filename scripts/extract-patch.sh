#!/usr/bin/env bash
# Strips Markdown code fences from a model response and keeps everything from the first
# "diff --git" line. Prints nothing if the response is NO_CHANGES or has no patch.
# Usage: scripts/extract-patch.sh <response.txt> > patch.diff
set -euo pipefail
sed -e '/^```[a-z]*$/d' "$1" | awk '/^diff --git /{found=1} found'
