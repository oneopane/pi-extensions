#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

"$SCRIPT_DIR/validate-skill-snippets.sh"
echo
"$SCRIPT_DIR/validate-build-snippets.sh"
