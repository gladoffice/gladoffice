<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/desktop

The GladOffice desktop app: a Tauri 2 shell around the static web build, for Linux and
Windows (macOS in Beta), carrying the office converter, OCR data and Remove Background so
documents work offline. Every editor runs in the webview; native code only reads and writes
the files the user picked, serves the bridge endpoint, keeps AI settings in the system
keychain, sends the in-app AI's requests, starts the AI panel's local agent as the user's
local agent settings allow (`src-tauri/src/agents.rs`, `local_agents.rs`, `user_path.rs`;
docs/spec/ai-acp.md), updates the app and manages its storage; editors
and UI belong in `apps/web` and the editor packages. The mobile app is the same crate.

## Layout

- `src-tauri/`: the Rust crate (`src/lib.rs`, atomic save, granted paths, the dialogs'
  start folder (`start_folder.rs`), documents,
  bridge server, agent host, keychain, fetch, updates, storage, mobile), `tauri*.conf.json`,
  `capabilities/`, `icons/`, `resources/`; `gen/android/`: the Android project, with the
  mobile app's own Kotlin plugins.
- `scripts/app-web.mjs`: builds the `dist/` the app embeds (Tauri's `beforeBuildCommand`).
- `scripts/release-assets.mjs`, `latest-json.mjs`, `apt-repo.mjs`, `deb-apt-source.mjs`,
  `verify-deb.mjs`, `preflight.mjs`, `smoke.mjs`: release, apt repository and checks.
- `scripts/native-notices.mjs` and `scripts/native-notices/`: the Cargo licence inventory.
- `scripts/msix.mjs`: the Microsoft Store package's layout and manifest, packed with the
  Windows SDK's makeappx (docs/spec/desktop.md, Microsoft Store package (MSIX)).
- `converter.json`: the pinned converter package; `release-assets.json`: the release asset
  names; `store.json`: the Store identity (Partner Center), languages and MSIX name;
  `apt/`: the apt repository's key and maintainer scripts.
- `src-tauri/src/openh264/` and `openh264/BINARY_LICENSE.txt`: OpenH264 from Cisco, the
  Linux opt-in H.264 encoder downloaded from Cisco at run time and pinned by hash; never
  bundled (docs/spec/desktop.md, OpenH264 from Cisco).

## Tests

- `bun run --filter @gladoffice/desktop test` (`cargo test` on `src-tauri`).
- `node --test apps/desktop/scripts/*.test.mjs` for the scripts (CI lists them in the
  release suites' `desktop` job, `.github/workflows/release-suite.yml`; `docs/testing/ci.md`).
- `bun run --filter @gladoffice/desktop build` (`tauri build`) takes the converter from
  `GLADOFFICE_CONVERT_DIR` unless told to build without it; `dev` runs `tauri dev`. An
  AppImage first needs the release workflow's staging step (`scripts/appimage-gst.mjs
  stage` into `.cache/gst-plugins` at the repository root, `GSTREAMER_PLUGINS_DIR` set to
  it); `appimage-gst.mjs verify` checks the result.
- No typecheck script; not part of the root `test:all`.

## Rules

- `src-tauri/icons/` is rendered from `scripts/app-icon.svg` by
  `bun run --filter @gladoffice/desktop icons` (needs `resvg`); do not edit the icons.
- Third-party licence texts under `scripts/native-notices/licenses/` stay as received, and so
  does `openh264/BINARY_LICENSE.txt` (Cisco's).
- Cisco's OpenH264 binary never enters the repository, an installer, a pack or CI; a new
  version is pinned by hand in `src-tauri/src/openh264/mod.rs` (`PINS`) and desktop.md.

## Spec

[docs/spec/desktop.md](../../docs/spec/desktop.md) and the `desktop-*.md` specs it links
(file access, network, atomic save, verification, CI, native notices);
[docs/spec/mobile.md](../../docs/spec/mobile.md) for the shared crate.
