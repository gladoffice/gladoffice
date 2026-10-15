#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Rebuild the converter entry and relink an existing module without reconfiguring ICU.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
B=$HOME/build/lo-wasm
case "${1:-}" in
  writer) D=$B/core ;;
  impress|calc) D=$B/build-$1 ;;
  *) echo 'usage: relink.sh writer|impress|calc' >&2; exit 1 ;;
esac
. "$HOME/.local/share/gladoffice-sysdeps/lo-build-env.sh"
. "$B/emsdk/emsdk_env.sh" > /dev/null 2>&1
bash "$HERE/apply-patches.sh" "$B/core"
# Binaryen otherwise uses every available CPU, even on a shared build machine.
export BINARYEN_CORES=${BINARYEN_CORES:-4}
make -j 20 -rs -C "$B/core/desktop" BUILDDIR="$D" \
  -W "$B/core/static/emscripten/uno.js"
