#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# The commit of the newest green push run of ci.yml on main, or nothing when there is none: the
# base of ci.yml's changed-file checks. Against the previous push, a file broken in a push that
# failed would pass in the next one unseen (docs/testing/ci.md). An API error fails the step.
set -euo pipefail
gh api "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs?event=push&branch=main&status=success&per_page=1" \
  --jq '.workflow_runs[0].head_sha // empty'
