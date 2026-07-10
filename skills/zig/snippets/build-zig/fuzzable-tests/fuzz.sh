#!/usr/bin/env bash
set -euo pipefail
limit=${1:-100}
zig build test --fuzz="$limit"
