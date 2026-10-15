#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Apply the converter patches to the shared LibreOffice source before any module builds.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
for patch in "$HERE"/patches/*.patch; do
  if git -C "$1" apply --check "$patch" 2>/dev/null; then
    git -C "$1" apply "$patch"
    echo "Applied $(basename "$patch")"
  elif git -C "$1" apply --reverse --check "$patch" 2>/dev/null; then
    echo "Already applied: $(basename "$patch")"
  else
    echo "Patch does not apply: $patch" >&2
    exit 1
  fi
done
