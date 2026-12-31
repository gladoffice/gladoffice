#!/bin/bash
# SPDX-License-Identifier: Apache-2.0
# Installs the Flatpak from a local repository, starts it and removes it again
# (docs/spec/desktop.md, Flatpak). On a throwaway computer only, with the runtime installed:
# desktop-flatpak.yml runs it under a D-Bus session of its own, which zypak needs.
#   dbus-run-session -- flatpak-smoke.sh <repo>
set -euxo pipefail
repo=$(realpath "$1")
id=com.gladoffice.GladOffice

flatpak remote-add --user --no-gpg-verify gladoffice-check "$repo"
flatpak install --user --noninteractive gladoffice-check "$id"
[ "$(flatpak run --command=cat "$id" /app/gladoffice/resources/package-type)" = flatpak ]
linked=$(flatpak run --command=sh "$id" -c \
  "find /app/gladoffice -type f \( -name '*.so*' -o -name '*.node' -o -name gladoffice -o -name gladoffice-engine \) -exec ldd {} +")
if grep 'not found' <<<"$linked"; then
  echo "Neither the runtime nor the base has these libraries"
  exit 1
fi

# the sandbox sees the home folder, but not the system's /tmp
TMPDIR=$(mktemp -d "$HOME/gladoffice-check-XXXXXX")
export TMPDIR
node "$(dirname "$0")/launch-check.mjs" --flatpak "$id"

flatpak uninstall --user --noninteractive "$id"
if flatpak info "$id"; then
  echo "The Flatpak was not removed"
  exit 1
fi
