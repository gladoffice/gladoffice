#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Run the shards of one description stage with Codex (tools/descriptions/jobs.ts), `parallel` at
# once (default 8), each one starting only while the machine has at least MIN_FREE_GB available,
# then up to two retry rounds for shards without a complete output.json.
#   bash tools/descriptions/run.sh <stage dir> [parallel=8]
# Logs: <stage dir>/<NN>/log.txt; progress: <stage dir>/done.txt, ending with ALL DONE.
set -u
dir="$(cd "$1" && pwd)"
parallel="${2:-8}"
export MIN_FREE_GB="${MIN_FREE_GB:-15}"
done_file="$dir/done.txt"

run_one() {
  local dir="$1" nn="$2" done_file="$3"
  local job="$dir/$nn/job.json"
  while [ "$(free -g | awk '/^Mem:/ {print $7}')" -lt "$MIN_FREE_GB" ]; do sleep 30; done
  local model effort cwd prompt start=$SECONDS
  model=$(node -p 'require(process.argv[1]).model' "$job")
  effort=$(node -p 'require(process.argv[1]).effort' "$job")
  cwd=$(node -p 'require(process.argv[1]).cwd' "$job")
  prompt=$(node -p 'require(process.argv[1]).prompt' "$job")
  codex exec -m "$model" -c model_reasoning_effort="$effort" -s workspace-write --skip-git-repo-check \
    -C "$cwd" "$prompt" < /dev/null > "$dir/$nn/log.txt" 2>&1
  echo "$(date +%H:%M:%S) $nn exit=$? $((SECONDS - start))s" >> "$done_file"
}
export -f run_one

# shards whose output.json is missing, not JSON, or lacks an id of input.json
left() {
  node -e '
    const fs = require("fs"), path = require("path"), dir = process.argv[1]
    for (const nn of fs.readFileSync(path.join(dir, "queue.txt"), "utf8").split("\n").filter(Boolean)) {
      try {
        const ids = JSON.parse(fs.readFileSync(path.join(dir, nn, "input.json"), "utf8")).map((s) => s.id)
        const out = JSON.parse(fs.readFileSync(path.join(dir, nn, "output.json"), "utf8"))
        if (ids.some((id) => out[id] === undefined)) console.log(nn)
      } catch { console.log(nn) }
    }' "$dir"
}

todo="$(left)"
echo "$(date +%H:%M:%S) start $(echo -n "$todo" | grep -c .) shard(s), $parallel at once" >> "$done_file"
[ -z "$todo" ] || echo "$todo" | xargs -P "$parallel" -I{} bash -c 'run_one "$@"' _ "$dir" {} "$done_file"
for round in 1 2; do
  retry="$(left)"
  [ -n "$retry" ] || break
  echo "$(date +%H:%M:%S) retry round $round: $(echo "$retry" | wc -l) shard(s)" >> "$done_file"
  echo "$retry" | xargs -P "$parallel" -I{} bash -c 'run_one "$@"' _ "$dir" {} "$done_file"
done
echo "$(date +%H:%M:%S) left: $(left | wc -l) shard(s)" >> "$done_file"
echo "$(date +%H:%M:%S) ALL DONE" >> "$done_file"
tail -2 "$done_file"
