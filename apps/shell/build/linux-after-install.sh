#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
# Modified by GladOffice: browser adaptation and branding.
# deb/rpm post-install: expose the gladoffice command line shipped inside the app.
# Only an absent name, a dead link or a link into our own install dir is taken
# over; anything else at /usr/bin/gladoffice belongs to another program (gladoffice#893).
set -e
launcher="/opt/GladOffice/resources/cli/gladoffice"
link="/usr/bin/gladoffice"
[ -x "$launcher" ] || exit 0
if [ -L "$link" ]; then
  case "$(readlink "$link")" in
    /opt/GladOffice/*) ;;
    *) [ -e "$link" ] && { echo "gladoffice: $link is another program, left as is; run: ln -s $launcher $link" >&2; exit 0; } ;;
  esac
elif [ -e "$link" ]; then
  echo "gladoffice: $link is another program, left as is; run: ln -s $launcher $link" >&2
  exit 0
fi
ln -sfn "$launcher" "$link"
exit 0
