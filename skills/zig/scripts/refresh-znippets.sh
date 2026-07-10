#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
SKILL_DIR=$(cd "$SCRIPT_DIR/.." && pwd)
DEST_ROOT="$SKILL_DIR/snippets/upstream/computerbread"
CACHE_DIR=${ZNIPPETS_CACHE_DIR:-"$HOME/.cache/pi-zig-skill/znippets"}
REPO_URL=${ZNIPPETS_REPO_URL:-"https://github.com/ComputerBread/znippets.git"}
SOURCE_DIR=""

usage() {
  cat <<'EOF'
Usage: refresh-znippets.sh [--source-dir DIR] [--cache-dir DIR] [--repo-url URL]

Refresh selected vendored snippets from ComputerBread/znippets into this skill.

Options:
  --source-dir DIR  Use an existing local checkout instead of cloning/updating cache
  --cache-dir DIR   Override local cache directory
  --repo-url URL    Override upstream repository URL
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --source-dir)
      SOURCE_DIR=$2
      shift 2
      ;;
    --cache-dir)
      CACHE_DIR=$2
      shift 2
      ;;
    --repo-url)
      REPO_URL=$2
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "error: unknown argument: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if ! command -v git >/dev/null 2>&1; then
  echo "error: git is required" >&2
  exit 1
fi

if [ -z "$SOURCE_DIR" ]; then
  SOURCE_DIR="$CACHE_DIR"
  mkdir -p "$(dirname "$SOURCE_DIR")"
  if [ ! -d "$SOURCE_DIR/.git" ]; then
    git clone --depth 1 "$REPO_URL" "$SOURCE_DIR"
  else
    git -C "$SOURCE_DIR" remote set-url origin "$REPO_URL"
    git -C "$SOURCE_DIR" remote set-head origin -a >/dev/null 2>&1 || true
    git -C "$SOURCE_DIR" fetch --depth 1 origin
    default_branch=$(git -C "$SOURCE_DIR" symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##')
    if [ -z "$default_branch" ]; then
      default_branch=master
    fi
    git -C "$SOURCE_DIR" checkout "$default_branch" >/dev/null 2>&1 || git -C "$SOURCE_DIR" checkout -B "$default_branch" "origin/$default_branch"
    git -C "$SOURCE_DIR" reset --hard "origin/$default_branch"
  fi
fi

if [ ! -d "$SOURCE_DIR" ]; then
  echo "error: source directory not found: $SOURCE_DIR" >&2
  exit 1
fi

commit=$(git -C "$SOURCE_DIR" rev-parse HEAD 2>/dev/null || echo unknown)
mkdir -p "$DEST_ROOT"

copy_one() {
  local source_rel=$1
  local dest_rel=$2
  local source_file="$SOURCE_DIR/$source_rel"
  local dest_file="$SKILL_DIR/$dest_rel"
  mkdir -p "$(dirname "$dest_file")"
  if [ ! -f "$source_file" ]; then
    echo "warning: missing upstream file: $source_rel" >&2
    return
  fi

  {
    printf '// Vendored from ComputerBread/znippets\n'
    printf '// Upstream: https://github.com/ComputerBread/znippets\n'
    printf '// Source: %s\n' "$source_rel"
    printf '// Synced commit: %s\n' "$commit"
    printf '// Refresh with: scripts/refresh-znippets.sh\n\n'
    cat "$source_file"
  } > "$dest_file"

  echo "updated $dest_rel"
}

copy_one "snippets/juicy-main/hello_world.zig" "snippets/upstream/computerbread/juicy-main/hello_world.zig"
copy_one "snippets/std.ArrayList-v0.15.2.zig" "snippets/upstream/computerbread/std.ArrayList-v0.15.2.zig"

echo "note: snippets/upstream/computerbread/std.ArrayList.zig is maintained locally for the current Zig toolchain and is not auto-refreshed"
