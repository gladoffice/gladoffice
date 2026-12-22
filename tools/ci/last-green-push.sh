#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# The base of ci.yml's changed-file checks: the commit of the newest green push run of ci.yml on
# main, or where HEAD's history left it. Against the previous push, a file broken in a push that
# failed would pass in the next one unseen (docs/testing/ci.md). With no such commit before HEAD
# (no green push yet, or gone after a force push) a warning and HEAD^1, as an unknown base would
# check nothing; nothing at all on a root commit. Any other API error fails the step.
set -euo pipefail
head=$(git rev-parse HEAD)
base=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs?event=push&branch=main&status=success&per_page=1" \
  --jq '.workflow_runs[0].head_sha // empty')
if [ -n "$base" ]; then
  green=$base
  base=$(gh api "repos/$GITHUB_REPOSITORY/compare/$green...$head" --jq .merge_base_commit.sha 2>&1) \
    || [[ $base == *"HTTP 404"* ]] || { echo "$base" >&2; exit 1; }
  # main itself left that commit: a history rewrite, whose common base can be months old
  if [[ ${GITHUB_EVENT_NAME:-} == push && $base != "$green" ]]; then base=; fi
fi
if [[ ! $base =~ ^[0-9a-f]{40}$ || $base == "$head" ]]; then
  echo "::warning::No green push before this commit: the changed-file checks compare with HEAD^1 only" >&2
  base=$(git rev-parse -q --verify HEAD^1 || true)
fi
echo "$base"
