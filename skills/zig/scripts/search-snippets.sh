#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
SKILL_DIR=$(cd "$SCRIPT_DIR/.." && pwd)
SNIPPETS_DIR="$SKILL_DIR/snippets"

if [ $# -lt 1 ]; then
  echo "Usage: $(basename "$0") <query>" >&2
  exit 2
fi

if ! command -v rg >/dev/null 2>&1; then
  echo "error: ripgrep (rg) is required" >&2
  exit 1
fi

query=$1
shift || true

path_matches=$(find "$SNIPPETS_DIR" -type f -name '*.zig' | sort | rg -i -- "$query" || true)
content_matches=$(rg -n -i --glob '*.zig' -- "$query" "$SNIPPETS_DIR" || true)

found=0

if [ -n "$path_matches" ]; then
  found=1
  echo "== Path matches =="
  printf '%s\n' "$path_matches"
fi

if [ -n "$content_matches" ]; then
  found=1
  if [ $found -eq 1 ]; then
    [ -n "$path_matches" ] && echo
  fi
  echo "== Content matches =="
  printf '%s\n' "$content_matches"
fi

if [ $found -eq 0 ]; then
  echo "No matches for: $query" >&2
  exit 1
fi
