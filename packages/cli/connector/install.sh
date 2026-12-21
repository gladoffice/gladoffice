#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# GladOffice connector, Alpha install by command (docs/spec/agent-connector.md#alpha-scope):
#   curl -fsSL https://gladoffice.com/connector.sh | bash
#   curl -fsSL https://gladoffice.com/connector.sh | bash -s -- --remove
# Checks for Node.js 22.12 or newer, then runs `npx -y 'gladoffice@0.0.0 - <version>' setup`, which
# connects this computer's browsers and coding agents to GladOffice. Arguments go to setup.
set -euo pipefail

GLADOFFICE_VERSION="1.0.0-alpha.0.dev.2"
NODE_MIN_MAJOR=22
NODE_MIN_MINOR=12

main() {
  if ! command -v node >/dev/null 2>&1; then
    no_node "Node.js was not found."
  fi
  local version major minor
  version="$(node -p 'process.versions.node' 2>/dev/null || true)"
  major="${version%%.*}"
  minor="${version#*.}"
  minor="${minor%%.*}"
  case "$major$minor" in
    '' | *[!0-9]*) no_node "Node.js did not report its version." ;;
  esac
  if [ "$major" -lt "$NODE_MIN_MAJOR" ] ||
    { [ "$major" -eq "$NODE_MIN_MAJOR" ] && [ "$minor" -lt "$NODE_MIN_MINOR" ]; }; then
    no_node "Node.js $version is too old."
  fi
  if ! command -v npx >/dev/null 2>&1; then
    no_node "npx was not found beside Node.js $version."
  fi
  echo "Setting up the GladOffice connector (up to $GLADOFFICE_VERSION) with Node.js $version"
  # the newest npm release up to the site's version: the site may deploy before npm has it.
  # The hyphen range, not <=, as in install.ps1, where cmd.exe would read < as a redirection.
  # stdin is this script when piped from curl: setup must not read it
  npx -y "gladoffice@0.0.0 - $GLADOFFICE_VERSION" setup "$@" </dev/null
}

no_node() {
  {
    echo "$1"
    echo "The GladOffice connector needs Node.js $NODE_MIN_MAJOR.$NODE_MIN_MINOR or newer."
    echo "Install it from https://nodejs.org (the LTS version), or with your package manager"
    echo "(macOS: brew install node), then run this command again."
  } >&2
  exit 1
}

main "$@"
