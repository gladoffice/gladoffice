#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# The run that kept the newest artifact of a name, on any branch of this repository but never
# a fork's; nothing when there is none. With a commit, only a run of that commit or of one
# before it counts, among the newest 20. The step's log names the run taken and those skipped.
#   tools/ci/last-artifact.sh <name> [commit]
set -euo pipefail
found=$(gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=$1&per_page=100" \
  --jq '[.artifacts[] | select((.expired | not)
    and .workflow_run.head_repository_id == .workflow_run.repository_id)]
    | sort_by(.created_at) | reverse | .[:20][] | .workflow_run | "\(.id) \(.head_branch) \(.head_sha)"')
while read -r run branch commit; do
  if [ -z "$run" ]; then break; fi
  status=ahead
  if [ -n "${2:-}" ]; then
    # a commit that a history rewrite took away is no ancestor
    status=$(gh api "repos/$GITHUB_REPOSITORY/compare/$commit...$2" --jq .status 2>&1 < /dev/null) \
      || [[ $status == *"HTTP 404"* ]] || { echo "$status" >&2; exit 1; }
  fi
  if [[ $status == ahead || $status == identical ]]; then
    echo "$1 of run $run, branch $branch, commit $commit" >&2
    echo "$run"
    exit 0
  fi
  echo "Skipped $1 of run $run, branch $branch: $commit is not an ancestor of $2" >&2
done <<< "$found"
