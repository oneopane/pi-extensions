#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
SKILL_DIR=$(cd "$SCRIPT_DIR/.." && pwd)
SNIPPETS_DIR="$SKILL_DIR/snippets"

if ! command -v zig >/dev/null 2>&1; then
  echo "error: zig is required" >&2
  exit 1
fi

current_version=$(zig version)
echo "zig version: $current_version"

if ! find "$SNIPPETS_DIR" -type f -name '*.zig' ! -path "$SNIPPETS_DIR/build-zig/*" | grep -q .; then
  echo "No standalone snippet files found under $SNIPPETS_DIR"
  exit 0
fi

passed=0
failed=0
skipped=0

matches_version_lock() {
  local file_name required
  file_name=$(basename "$1")
  if [[ "$file_name" =~ -v([^/]+)\.zig$ ]]; then
    required="${BASH_REMATCH[1]}"
    [[ "$current_version" == "$required"* ]]
    return
  fi
  return 0
}

while IFS= read -r file; do
  rel=${file#"$SKILL_DIR"/}
  if ! matches_version_lock "$file"; then
    echo "SKIP  $rel (version-locked)"
    skipped=$((skipped + 1))
    continue
  fi

  echo "TEST  $rel"
  if zig test "$file"; then
    passed=$((passed + 1))
  else
    failed=$((failed + 1))
  fi
  echo
done < <(find "$SNIPPETS_DIR" -type f -name '*.zig' ! -path "$SNIPPETS_DIR/build-zig/*" | sort)

echo "passed: $passed"
echo "failed: $failed"
echo "skipped: $skipped"

if [ $failed -ne 0 ]; then
  exit 1
fi
