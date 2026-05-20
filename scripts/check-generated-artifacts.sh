#!/usr/bin/env bash
set -euo pipefail

# Guard against committing generated Pi/Pilotty/debug artifacts.
#
# Run from anywhere in the repository:
#   bash scripts/check-generated-artifacts.sh
#
# The guard intentionally checks both VCS-tracked changes (via jj when available,
# otherwise git) and ignored/untracked generated paths (via git when available).
# Prefer setting LOG_DIR to a temp directory outside the repo for smoke scripts,
# and use KEEP_SESSIONS=1 only for manual debugging.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

GENERATED_PATHS=(
  ".pi/dummy-model/pilotty-logs/"
  ".pi/pi-extensions-e2e-logs/"
  ".pi/prompt-workbench/debug/"
  ".pi/prompt-workbench/e2e-logs/"
  ".pi/tmp-fixtures/"
)

matches=()

add_matches() {
  local source="$1"
  local line path
  while IFS= read -r line; do
    [[ -n "$line" ]] || continue
    for path in "${GENERATED_PATHS[@]}"; do
      if [[ "$line" == *"$path"* ]]; then
        matches+=("[$source] $line")
        break
      fi
    done
  done
}

if command -v jj >/dev/null 2>&1 && jj root >/dev/null 2>&1; then
  add_matches "jj status" < <(jj status --no-pager 2>/dev/null || true)
elif command -v git >/dev/null 2>&1 && git rev-parse --show-toplevel >/dev/null 2>&1; then
  add_matches "git status" < <(git status --porcelain=v1 --untracked-files=all 2>/dev/null || true)
fi

# jj does not report ignored untracked files the same way git can. Use git as a
# supplemental path-scoped check when available so generated ignored files are
# still visible locally and in CI.
if command -v git >/dev/null 2>&1 && git rev-parse --show-toplevel >/dev/null 2>&1; then
  add_matches "git generated paths" < <(git status --porcelain=v1 --untracked-files=all --ignored=matching -- "${GENERATED_PATHS[@]}" 2>/dev/null || true)
fi

if (( ${#matches[@]} > 0 )); then
  cat >&2 <<'MSG'
Generated artifact paths are present in VCS status.

Remove them when safe, keep them uncommitted for debugging, or set LOG_DIR to a
temporary directory outside the repo before running smoke/E2E scripts.
MSG
  printf '\nGenerated paths checked:\n' >&2
  printf '  - %s\n' "${GENERATED_PATHS[@]}" >&2
  printf '\nMatches:\n' >&2
  printf '  %s\n' "${matches[@]}" >&2
  exit 1
fi

printf 'No generated Pi/Pilotty/debug artifacts detected in VCS status.\n'
