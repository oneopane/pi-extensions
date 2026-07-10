#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
SKILL_DIR=$(cd "$SCRIPT_DIR/.." && pwd)
BUILD_SNIPPETS_DIR="$SKILL_DIR/snippets/build-zig"

if ! command -v zig >/dev/null 2>&1; then
  echo "error: zig is required" >&2
  exit 1
fi

if [ ! -d "$BUILD_SNIPPETS_DIR" ]; then
  echo "No build snippet directory found at $BUILD_SNIPPETS_DIR"
  exit 0
fi

if ! find "$BUILD_SNIPPETS_DIR" -mindepth 1 -maxdepth 1 -type d | grep -q .; then
  echo "No build snippet packages found under $BUILD_SNIPPETS_DIR"
  exit 0
fi

passed=0
failed=0

while IFS= read -r package_dir; do
  rel=${package_dir#"$SKILL_DIR"/}
  echo "BUILD $rel"
  if [ -x "$package_dir/validate.sh" ]; then
    if (cd "$package_dir" && ./validate.sh); then
      passed=$((passed + 1))
    else
      failed=$((failed + 1))
    fi
  else
    if (cd "$package_dir" && zig build); then
      passed=$((passed + 1))
    else
      failed=$((failed + 1))
    fi
  fi
  echo
done < <(find "$BUILD_SNIPPETS_DIR" -mindepth 1 -maxdepth 1 -type d | sort)

echo "build packages passed: $passed"
echo "build packages failed: $failed"

if [ $failed -ne 0 ]; then
  exit 1
fi
