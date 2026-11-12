#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Trims ICU's data in a LibreOffice WASM build, then relinks soffice (tools/lo-wasm/README.md, Measurements):
# drops ICU's display names (zone, unit, language, currency, region), the collations other
# than root, Chinese, Japanese, Korean, German and English, and its character-set tables
# (LibreOffice converts encodings itself). About 8 MB less wasm (brotli), same conversions.
# usage: trim-icu.sh core|impress|calc
set -euo pipefail
M=$1
B=$HOME/build/lo-wasm
D=$B/$([ "$M" = core ] && echo core || echo "build-$M")
log() { echo "[$(date '+%F %T')] $M: $*" | tee -a $B/progress.log; }
. $HOME/.local/share/gladoffice-sysdeps/lo-build-env.sh
. $B/emsdk/emsdk_env.sh > /dev/null 2>&1
TOOLS=$B/core/workdir_for_build/UnpackedTarball/icu/source
export LD_LIBRARY_PATH=$TOOLS/lib
DATA=$D/workdir/UnpackedTarball/icu/source/data
DAT=$(cd $DATA/in && ls icudt*l.dat)
# keep the untrimmed file once, and trim from it
[ -f "$DATA/in/$DAT.full" ] || cp "$DATA/in/$DAT" "$DATA/in/$DAT.full"
WORK=$(mktemp -d)
mkdir $WORK/in $WORK/out
# icupkg only reads files named *.dat: list and trim a copy of the full file
cp "$DATA/in/$DAT.full" "$WORK/in/$DAT"
$TOOLS/bin/icupkg -l "$WORK/in/$DAT" > $WORK/list.txt
{
  grep -E '^(zone|unit|lang|curr|region)/' $WORK/list.txt
  grep -E '^coll/' $WORK/list.txt | grep -vE '^coll/(root|ucadata|zh|ja|ko|de|en)'
  grep -E '\.cnv$' $WORK/list.txt
} > $WORK/remove.txt
$TOOLS/bin/icupkg -r $WORK/remove.txt "$WORK/in/$DAT" "$WORK/out/$DAT"
cp "$WORK/out/$DAT" "$DATA/in/$DAT"
rm -r $WORK "$DATA/out"
log "ICU data trimmed; rebuilding libicudata.a"
(cd $DATA && make) > $D/trim-icu.log 2>&1
# soffice.js gone: the next make relinks soffice against the trimmed library
rm -f $D/instdir/program/soffice.js
(cd $D && make -rs desktop) >> $D/trim-icu.log 2>&1
log "relinked: $(du -h $D/instdir/program/soffice.wasm | cut -f1)"
