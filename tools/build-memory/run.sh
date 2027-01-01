#!/bin/bash
# SPDX-License-Identifier: Apache-2.0
# One instrumented web build: /usr/bin/time -v, memory log, process-tree RSS sampler, plugin timing.
# usage: tools/build-memory/run.sh <label> [heap_mb]   (output in $BUILD_MEM_OUT/<label>/)
set -e
label=${1:?label}
heap=${2:-12288}
root=$(cd "$(dirname "$0")/../.." && pwd)
out=${BUILD_MEM_OUT:?set BUILD_MEM_OUT to the output folder}/$label
mkdir -p "$out"
cd "$root"
node tools/zh-tw.mjs > /dev/null
cd apps/web
export BUILD_MEM_DIR=$out
/usr/bin/time -v -o "$out/time.txt" node --expose-gc --no-compact $BM_NODE_FLAGS --max-old-space-size="$heap" --import "$root/tools/build-memory/preload.mjs" \
  "$root/node_modules/vite/bin/vite.js" build --config "$root/tools/build-memory/vite.config.mjs" > "$out/build.log" 2>&1 &
tpid=$!
(
  while kill -0 $tpid 2>/dev/null; do
    tree=$(ps -eo pid=,ppid=,rss= | awk -v root="$tpid" '{p[$1]=$2; r[$1]=$3} END {for (i in p) {x=i; while (x!="" && x!=0) {if (x==root) {s+=r[i]; break}; x=p[x]}} print s*1024}')
    echo "{\"epoch\":$(date +%s%3N),\"tree\":$tree}" >> "$out/tree.jsonl"
    sleep 3
  done
) &
wait $tpid && echo "exit 0" || echo "exit $?"
