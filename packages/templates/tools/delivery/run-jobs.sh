#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Run the shards of a queue with Codex, one `codex exec` per shard, `parallel` at once, then
# up to two retry rounds for the shards `jobs.mjs left` still reports (IMPORT.md, Model work).
#   bash tools/delivery/run-jobs.sh <jobs dir | queue file> [parallel=16]
# Each shard's model, effort, working folder and prompt come from <shard>.job.json beside it.
# Logs: <jobs>/logs/<shard>.log; progress: <jobs>/done-<queue>.txt, ending with ALL DONE.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
target="$1"
parallel="${2:-16}"
if [ -d "$target" ]; then queue="$target/queue.txt"; else queue="$target"; fi
dir="$(cd "$(dirname "$queue")" && pwd)"
queue="$dir/$(basename "$queue")"
done_file="$dir/done-$(basename "$queue" .txt).txt"
mkdir -p "$dir/logs"

run_one() {
  local dir="$1" shard="$2" here="$3" done_file="$4"
  local job="$dir/$shard.job.json"
  local model effort cwd prompt
  model=$(node -p 'require(process.argv[1]).model' "$job")
  effort=$(node -p 'require(process.argv[1]).effort' "$job")
  cwd=$(node -p 'require(process.argv[1]).cwd' "$job")
  prompt=$(node -p 'require(process.argv[1]).prompt' "$job")
  local start=$SECONDS
  codex exec -m "$model" -c model_reasoning_effort="$effort" -s workspace-write --skip-git-repo-check \
    -C "$cwd" "$prompt" < /dev/null > "$dir/logs/$shard.log" 2>&1
  local code=$?
  echo "$(date +%H:%M:%S) $shard exit=$code $((SECONDS - start))s" >> "$done_file"
}
export -f run_one

left() {
  node "$here/jobs.mjs" left --jobs "$queue" 2>/dev/null
}

# a rerun starts only the shards without a valid output
todo="$(left)"
echo "$(date +%H:%M:%S) start $(echo -n "$todo" | grep -c .) of $(wc -l < "$queue") shard(s), $parallel at once" >> "$done_file"
[ -z "$todo" ] || echo "$todo" | xargs -P "$parallel" -I{} bash -c 'run_one "$@"' _ "$dir" {} "$here" "$done_file"
for round in 1 2; do
  retry="$(left)"
  [ -n "$retry" ] || break
  echo "$(date +%H:%M:%S) retry round $round: $(echo "$retry" | wc -l) shard(s)" >> "$done_file"
  echo "$retry" | xargs -P "$parallel" -I{} bash -c 'run_one "$@"' _ "$dir" {} "$here" "$done_file"
done
echo "$(date +%H:%M:%S) left after retries: $(left | wc -l) shard(s)" >> "$done_file"
echo "$(date +%H:%M:%S) ALL DONE" >> "$done_file"
tail -1 "$done_file"
