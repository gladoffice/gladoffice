#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
# Modified by GladOffice: browser adaptation and branding.
# deb/rpm post-remove: drop the gladoffice symlink only on a real uninstall.
# rpm runs the old package's %postun after the new %post during an upgrade
# (with $1 = 1); deb passes "upgrade" there. Removing then would kill the
# link the new version just created.
case "$1" in
  0|remove|purge) ;;
  *) exit 0 ;;
esac
link="/usr/bin/gladoffice"
# same ownership rule as the post-install: only a link into our install dir is ours
if [ -L "$link" ]; then
  case "$(readlink "$link")" in
    /opt/GladOffice/*) rm -f "$link" ;;
  esac
fi
exit 0
