# Modified by GladOffice: browser fork adaptation and branding; original licensing retained.
# SPDX-License-Identifier: Apache-2.0
# GladOffice headless batch conversion image (the batch-conversion slice of
# the Docker ask, gladoffice#1808; sibling of packaging/flatpak and
# packaging/nix): wraps the official release deb and drives the app's own
# --headless-export entry point per file under Xvfb. No GladOffice source is
# rebuilt here, so the conversion behavior is bit-for-bit the release's.
#
# Build:
#   docker build -t gladoffice-batch packaging/docker
# Convert every convertible document under ./docs into ./pdf:
#   docker run --rm -v "$PWD/docs:/data:ro" -v "$PWD/pdf:/output" gladoffice-batch
# See packaging/docker/README.md for the knobs.
#
# On a new release bump GLADOFFICE_VERSION and GLADOFFICE_DEB_SHA256.

FROM debian:bookworm-slim

ARG GLADOFFICE_VERSION=0.11.0
ARG GLADOFFICE_DEB_SHA256=a59241bd30dcee12314990f7d438ec2bc4a5e93c5c1c242b203361529dc44c29

# The deb's own Depends line pulls in the Electron runtime libraries (nss,
# gtk, alsa, ...); curl is build-time only. fonts-noto-cjm/-core/-emoji so
# headless renders do not fall back to tofu for CJK documents — mount extra
# fonts into /usr/local/share/fonts for anything exotic.
RUN apt-get update \
  && apt-get install -y --no-install-recommends curl ca-certificates \
  && curl -fsSL -o /tmp/gladoffice.deb \
       "about:blank#removed-cloud-service" \
  && echo "${GLADOFFICE_DEB_SHA256}  /tmp/gladoffice.deb" | sha256sum -c - \
  && apt-get install -y --no-install-recommends /tmp/gladoffice.deb \
  && rm -f /tmp/gladoffice.deb \
  && apt-get purge -y curl \
  && apt-get autoremove -y \
  && rm -rf /var/lib/apt/lists/*

# The deb's Depends target desktop distros where mesa and ALSA are always
# present; a slim container needs the rest of the Chromium runtime spelled
# out. libgbm1 and libasound2 are the two the release binary actually trips
# over (verified by running this image) and both are absent from the deb's
# own Depends list; libxkbcommon0 is what electron dlopens next.
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
       xvfb \
       fonts-noto-cjk \
       fonts-noto-core \
       fonts-noto-color-emoji \
       libgbm1 \
       libasound2 \
       libxkbcommon0 \
  && rm -rf /var/lib/apt/lists/*

# The deb ships an in-app updater feed baked for the native install layout.
# In a container the release image IS the update channel: dropping
# app-update.yml is exactly how fork/PR builds disable the updater
# (see apps/shell/electron-builder.cjs — no file, no auto-update), instead of
# letting the app download and swap binaries under the package manager's feet.
RUN rm -f /opt/GladOffice/resources/app-update.yml

# chromium's setuid sandbox cannot work here (no setuid inside image layers),
# so the entrypoint passes --no-sandbox; running as a non-root user keeps the
# blast radius of that small. uid 1000 matches the first host user, which is
# who usually owns the mounted volumes.
RUN useradd -u 1000 -m gladoffice \
  && mkdir -p /data /output \
  && chown gladoffice:gladoffice /data /output
USER gladoffice

COPY --chmod=755 batch-convert /usr/local/bin/batch-convert

ENTRYPOINT ["/usr/local/bin/batch-convert"]
