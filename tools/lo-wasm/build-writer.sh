#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# LibreOffice WASM spike: Writer-only, headless (docs/spec/architecture.md, File formats)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
B=$HOME/build/lo-wasm
log() { echo "[$(date '+%F %T')] $*" | tee -a $B/progress.log; }
. $HOME/.local/share/gladoffice-sysdeps/lo-build-env.sh
cd $B
if [ ! -d emsdk ]; then log "emsdk: clone"; git clone -q --depth 1 https://github.com/emscripten-core/emsdk.git; fi
log "emsdk: install 4.0.10"
(cd emsdk && ./emsdk install 4.0.10 >> $B/emsdk.log 2>&1 && ./emsdk activate 4.0.10 >> $B/emsdk.log 2>&1)
. $B/emsdk/emsdk_env.sh >> $B/emsdk.log 2>&1
log "emcc: $(emcc --version | head -1)"
if [ ! -d core ]; then log "core: clone (shallow)"; git clone -q --depth 1 https://github.com/LibreOffice/core.git core; fi
# GladOffice patches (patches/*.patch): applied once, skipped when already in; a patch that
# neither applies nor is already in stops the build
for p in "$HERE"/patches/*.patch; do
  if git -C core apply --check "$p" 2>/dev/null; then
    git -C core apply "$p"
    log "patch: $(basename "$p")"
  elif git -C core apply --reverse --check "$p" 2>/dev/null; then
    log "patch: $(basename "$p") already applied"
  else
    log "patch: $(basename "$p") does not apply to this checkout"
    exit 1
  fi
done
cd core
log "core: $(git log -1 --format='%h %cd' --date=short)"
cat > autogen.input <<'IN'
--disable-debug
--enable-sal-log
--disable-crashdump
--host=wasm32-local-emscripten
--disable-gui
--with-wasm-module=writer
--with-package-format=emscripten
--with-parallelism=12
IN
log "autogen"
./autogen.sh > $B/autogen.log 2>&1 || { log "autogen FAILED (see autogen.log)"; tail -30 $B/autogen.log >> $B/progress.log; exit 1; }
log "make (this takes hours)"
start=$(date +%s)
make > $B/make.log 2>&1 || { log "make FAILED after $(( ($(date +%s)-start)/60 )) min (see make.log)"; tail -40 $B/make.log >> $B/progress.log; exit 1; }
log "make done in $(( ($(date +%s)-start)/60 )) min"
find . -name 'soffice.wasm' -o -name 'soffice.data' | while read f; do
  raw=$(stat -c %s "$f"); br=$(brotli -q 11 -c "$f" 2>/dev/null | wc -c || echo 0); gz=$(gzip -9 -c "$f" | wc -c)
  log "output $f raw=$((raw/1048576))MB gzip=$((gz/1048576))MB brotli=$((br/1048576))MB"
done
log "DONE"
