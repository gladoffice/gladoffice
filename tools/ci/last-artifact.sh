#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# The run that kept the newest artifact of a name, from the branches given (any without one)
# and never from a fork's run; nothing when there is none.
#   tools/ci/last-artifact.sh <name> [branch]...
set -euo pipefail
name=$1
shift
BRANCHES="$*" gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=$name&per_page=100" \
  --jq '(env.BRANCHES | split(" ") | map(select(. != ""))) as $branches | [.artifacts[] | select((.expired | not)
    and .workflow_run.head_repository_id == .workflow_run.repository_id
    and ($branches == [] or (.workflow_run.head_branch | IN($branches[]))))]
    | sort_by(.created_at) | last | .workflow_run.id // empty'
