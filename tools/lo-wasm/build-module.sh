#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Out-of-tree LibreOffice WASM build for one module (impress or calc), headless.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
M=$1
B=$HOME/build/lo-wasm
D=$B/build-$M
log() { echo "[$(date '+%F %T')] $M: $*" | tee -a $B/progress.log; }
. $HOME/.local/share/gladoffice-sysdeps/lo-build-env.sh
. $B/emsdk/emsdk_env.sh > /dev/null 2>&1
bash "$HERE/apply-patches.sh" "$B/core"
mkdir -p $D && cd $D
cat > autogen.input <<IN
--disable-debug
--enable-sal-log
--disable-crashdump
--host=wasm32-local-emscripten
--disable-gui
--with-wasm-module=$M
--with-package-format=emscripten
--with-parallelism=12
--with-external-tar=$B/core/external/tarballs
IN
log autogen
$B/core/autogen.sh > autogen.log 2>&1 || { log "autogen FAILED"; tail -30 autogen.log >> $B/progress.log; exit 1; }
log "make (this takes about an hour)"
start=$(date +%s)
make > make.log 2>&1 || { log "make FAILED after $(( ($(date +%s)-start)/60 )) min"; tail -40 make.log >> $B/progress.log; exit 1; }
log "make done in $(( ($(date +%s)-start)/60 )) min"
