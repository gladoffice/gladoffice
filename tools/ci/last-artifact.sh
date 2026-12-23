#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# The run that kept the newest artifact of a name, on any branch of this repository but never
# a fork's; nothing when there is none. Its branch and commit go to the step's log.
#   tools/ci/last-artifact.sh <name>
set -euo pipefail
found=$(gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=$1&per_page=100" \
  --jq '[.artifacts[] | select((.expired | not)
    and .workflow_run.head_repository_id == .workflow_run.repository_id)]
    | sort_by(.created_at) | last // empty | .workflow_run | "\(.id) \(.head_branch) \(.head_sha)"')
if [ -z "$found" ]; then exit 0; fi
read -r run branch commit <<< "$found"
echo "$1 of run $run, branch $branch, commit $commit" >&2
echo "$run"
