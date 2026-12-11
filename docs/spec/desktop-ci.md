<!-- SPDX-License-Identifier: Apache-2.0 -->

# Desktop CI acceptance gates

The cross-platform desktop workflow preserves Linux deb and AppImage, Windows NSIS and both
Apple Silicon and Intel macOS DMG builds (the `.rpm` and a Flatpak come in Beta). Each runner executes the dependency-free
Node verification-script regressions and the full, locked Cargo desktop tests.
The Cargo tests exercise the production launch routing, percent-decoded native
paths and atomic saves; the standalone Rust routing test is not a replacement.

Linux additionally runs the existing read-only desktop preflight after installing
its prerequisites and package dependencies, before expensive WASM/native builds. The
preflight deliberately has no macOS/Windows readiness claim and must not block
those jobs solely because its native checks only support Linux. Their own Cargo
and bundle commands remain mandatory gates.

After a successful Linux bundle build, inspect every deb from that build's exact
output directory with the existing verifier. Missing packages or any failed
inspection must fail the job before artifact upload. Inspector unit tests use
synthetic fixtures only to test the inspector; they never satisfy this actual
GladOffice package gate. The app's one frontend build (`scripts/app-web.mjs --desktop`) runs
before electron-builder packages it (`scripts/package.mjs`, [desktop-electron.md](desktop-electron.md),
Building the packages). No additional parallel frontend build is introduced.

Acceptance criteria:

- `desktop CI runs script regressions and full locked native tests before bundling`
- `desktop CI limits native preflight to Linux and runs it before heavy builds`
- `desktop CI inspects actual generated debs before upload and fails on missing output`
- `desktop CI preserves Linux Windows and both macOS package targets`
- `desktop CI preserves browser engines and does not add release or signing actions`

The workflow regression suite checks wiring, command order, platform conditions
and the fail-closed artifact loop. Its simulated verifier is explicitly only a
shell-wiring test. Neither this suite nor successful source preflight certifies a
build, installation, OS associations, double-click delivery or save-in-place.

All remote CI execution remains unrun until the owner creates and authorizes a
remote workflow run. This change does not publish a release or configure signing,
notarization, credentials or updater keys. Installed Linux/macOS/Windows acceptance
and the owner's signing decision remain separate release gates. See
[desktop verification](desktop-verification.md) for the inspector and native
prerequisite contract.
