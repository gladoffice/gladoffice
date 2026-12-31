#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
# The app's command inside the Flatpak (docs/spec/desktop.md, Flatpak).
# A second start finds the running app by a socket in the temporary folder, and each start has
# a /tmp of its own; this folder is the same for all of them.
export TMPDIR="$XDG_RUNTIME_DIR/app/$FLATPAK_ID"
# Chromium's sandbox cannot be made inside Flatpak's: zypak asks Flatpak for it instead
exec zypak-wrapper /app/gladoffice/gladoffice "$@"
