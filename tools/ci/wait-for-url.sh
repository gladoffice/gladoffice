#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Waits until a server answers at every URL, at most WAIT_SECONDS (90) each; a server that
# never answers fails the step with its log, instead of letting the tests run against nothing
# (docs/testing/ci.md). Any HTTP status counts as an answer: a static server without --pages
# answers 404 for a folder, and that server is up.
#   tools/ci/wait-for-url.sh <server log> <url>...
set -uo pipefail
log=$1
shift
for url in "$@"; do
  ready=false
  for _ in $(seq 1 "${WAIT_SECONDS:-90}"); do
    if curl -sS -o /dev/null "$url" 2> /dev/null; then
      ready=true
      break
    fi
    sleep 1
  done
  if [ "$ready" != true ]; then
    echo "::error::$url did not answer within ${WAIT_SECONDS:-90} s"
    cat "$log" >&2
    exit 1
  fi
done
