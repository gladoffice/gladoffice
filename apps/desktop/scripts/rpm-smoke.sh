#!/bin/bash
# SPDX-License-Identifier: Apache-2.0
# Installs the .rpm as a user does, starts the app and removes it again
# (docs/spec/desktop.md, The .rpm). As root in a throwaway Fedora container, never on a
# computer of one's own: the Desktop suite's `rpm` job runs it.
#   rpm-smoke.sh <GladOffice-linux-x86_64.rpm> <Node's folder>
set -euxo pipefail
rpm=$1
node=$2/bin/node
app=/opt/GladOffice

# first, so that nothing installed for the checks hides a dependency the package leaves out
dnf install -y "$rpm"
# the checks' own tools: none brings a library the app could lack
command -v ldd
command -v find || dnf install -y findutils
[ "$(readlink -f /usr/bin/gladoffice)" = "$app/gladoffice" ]
linked=$(find "$app" -type f \( -name '*.so*' -o -name '*.node' -o -name gladoffice -o -name gladoffice-engine \) \
  -exec ldd {} +)
if grep 'not found' <<<"$linked"; then
  echo "The package does not ask for these libraries"
  exit 1
fi

# Chromium refuses to start for root with its sandbox on
dnf install -y util-linux shadow-utils libstdc++ libatomic
useradd --create-home --home-dir /srv/check check
runuser -u check -- env HOME=/srv/check "$node" "$(dirname "$0")/launch-check.mjs" /usr/bin/gladoffice

# as an update does, this runs the old copy's removal script after the new one's install step;
# rpm itself refuses an unsigned package since rpm 6, while dnf takes a file the user names
rpm -U --replacepkgs --nosignature "$rpm"
[ -x /usr/bin/gladoffice ]

dnf remove -y gladoffice
for left in /usr/bin/gladoffice "$app" /usr/share/doc/gladoffice; do
  if [ -e "$left" ] || [ -L "$left" ]; then
    echo "The package left $left"
    exit 1
  fi
done
