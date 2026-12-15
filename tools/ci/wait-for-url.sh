#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Waits until every URL answers, at most 90 s each; a server that never answers fails the
# step with its log, instead of letting the tests run against nothing (docs/testing/ci.md).
#   tools/ci/wait-for-url.sh <server log> <url>...
set -uo pipefail
log=$1
shift
for url in "$@"; do
  ready=false
  for _ in {1..90}; do
    if curl -fsS "$url" > /dev/null 2>&1; then ready=true; break; fi
    sleep 1
  done
  if [ "$ready" != true ]; then
    echo "::error::$url did not answer within 90 s"
    cat "$log" >&2
    exit 1
  fi
done
