<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/desktop

The GladOffice desktop app: an Electron shell around the static web build, for Linux,
Windows and macOS, carrying the office converter, OCR data and Remove Background so
documents work offline. Every editor runs in the page, served as `app://gladoffice/`; native
code (Rust, behind a napi-rs addon) only reads and writes the files the user picked, serves
the bridge endpoint, keeps AI settings in the system keychain, sends the in-app AI's
requests, starts the AI panel's local agent as the user's local agent settings allow
(`native/core/src/agents.rs`, `local_agents.rs`, `user_path.rs`; docs/spec/ai-acp.md), runs
native compute, keeps the update policy and measures and clears its storage; editors and UI
belong in `apps/web` and the editor packages. The mobile app stays on Tauri, built on the
same core crate (docs/spec/mobile.md).

## Layout

- `electron/`: the main process (`main.ts`: window, single instance, window state, the close
  guard in `close-guard.ts`, native dialogs in `dialogs.ts`, launch files), the preload
  (`preload.ts`, one frozen `window.gladofficeDesktop`), the `app://` and
  `gladoffice-content://` protocols (`serve.ts`), the IPC gate (`gate.ts`, the command list
  in `commands.ts`, the permission and navigation policy in `policy.ts`), the addon loader
  (`addon.ts`), the native compute utility process (`compute.ts`, `compute-host.ts`), the phone
  remote's server and page (`phone-remote.ts`, `phone-remote-page.ts`; docs/spec/phone-remote.md),
  publishing a website to Cloudflare or GitHub (`publish.ts`; docs/spec/publish-site.md),
  its articles there (`content.ts`; docs/spec/site-content.md), signing in for both (`sign-in.ts`;
  docs/spec/publish-sign-in.md),
  offline mode (`offline.ts`, `offline-worker.ts`), the quick bar (`quickbar*.ts`), Presenter
  View's window (`presenter-window.ts`), screen sharing (`screen-share.ts`), spelling (`spell.ts`),
  updates (`updates.ts`) and the guard before AI requests and local agents (`agent-guard.ts`).
  `build.mjs` bundles them into `electron/out/`; `addon-build.mjs` builds the addon and the
  engine with cargo and copies them there.
- `native/`: the Rust workspace. `core/` (`gladoffice-desktop-core`): atomic save, granted
  paths, the dialogs' start folder (`start_folder.rs`), git folders, bridge server, agent
  host, keychain, fetch, update policy, storage, system region, launch files and native
  compute (`native/`), with one context, `Host`; its `gladoffice-engine` binary is the sheets
  engine's process. `node/` (`gladoffice-desktop-node`): the napi-rs addon, one exported
  function per command.
- `electron-builder.json`: the packages (identifier, names, icons, file associations, fuses,
  languages, asset names); `scripts/package.mjs` stages the app and builds them.
- `windows/file-associations.nsh`: the NSIS installer's association hooks; `mac/`: the
  macOS entitlements; `flatpak/` and `homebrew/`: the Flatpak's and the cask's sources. A release
  carries the `.deb`, the AppImage, the Windows installer and the Apple silicon `.dmg`; `.rpm`,
  Flatpak and an Intel `.dmg` are not released.
- `scripts/app-web.mjs`: builds the `dist/` the app carries (`--desktop`).
- `scripts/release-assets.mjs`, `apt-repo.mjs`, `deb-apt-source.mjs`, `deb-version.mjs`,
  `verify-deb.mjs`, `verify-appimage.mjs`, `launch-check.mjs`, `sizes.mjs`: release, apt
  repository and checks; `flatpak.mjs`, `homebrew-cask.mjs`: those two packages;
  `offline-list.mjs`: the pinned list offline mode checks its files against;
  `onnxruntime.mjs`, `tesseract.mjs`: the native libraries staged beside the app, into
  `.cache/desktop-libraries/`, where `package.mjs` looks (`onnxruntime.mjs` by default;
  `tesseract.mjs build <target> <folder>` names its folder).
- `scripts/native-notices.mjs` and `scripts/native-notices/`: the Cargo licence inventory.
- `scripts/msix.mjs`: the Microsoft Store package's layout and manifest from the unpacked
  Windows app, packed with the Windows SDK's makeappx (docs/spec/desktop.md, Microsoft Store
  package (MSIX)).
- `converter.json`: the pinned converter package; `release-assets.json`: the release asset
  names; `store.json`: the Store identity (Partner Center), languages and MSIX name;
  `apt/`: the apt repository's key and maintainer scripts.
- `icons/`: the app icons; `resources/com.gladoffice.GladOffice.xml`: the shared-MIME
  definition the Linux packages install, named by the Linux app id `com.gladoffice.GladOffice`
  (`LINUX_APP_ID` in `scripts/package.mjs`; docs/spec/desktop.md, The Linux app id).
- The mobile app's Tauri shell is `apps/mobile/src-tauri` (docs/spec/mobile.md); it builds
  on `native/core`.

## Tests

- `bun run --filter @gladoffice/desktop test`: the Electron unit tests (Vitest), `cargo test`
  on `native/` and the addon's own test (`native/node/addon.test.mjs`). `test:electron` runs
  the Vitest part alone.
- `node --test apps/desktop/scripts/*.test.mjs` for the scripts (CI lists them in the
  Desktop suite's `desktop` job, `.github/workflows/desktop-suite.yml`; `docs/testing/ci.md`).
- End to end: `bun run --filter @gladoffice/desktop electron:build` and `electron:addon`,
  then `bunx playwright test -c e2e/desktop/playwright.config.ts` (on Linux headless unless
  `GLADOFFICE_E2E_DISPLAY` names a display). After `bun install`, run
  `node node_modules/electron/install.js` once: Bun does not run Electron's install script.
- `electron:start` runs the app from this checkout's `dist/`; `electron:package` builds the
  packages (`node scripts/package.mjs --out <dir> --linux deb,AppImage`, `--win` or `--mac`,
  each on its own system).
- `bun run --filter @gladoffice/desktop typecheck`; not part of the root `test:all`.

## Rules

- The page reaches the app only through the preload's `gladofficeDesktop`; a new command
  goes into `electron/commands.ts` with its validator and into the addon, never as an
  `ipcRenderer` call (docs/spec/desktop-electron.md, IPC calls).
- Run `node apps/desktop/scripts/icons.mjs` from the repository root to regenerate
  `icons/`, the Android launcher, extension and web icons, and `og-image.png`.
  It uses the workspace's sharp and ICO encoder, `scripts/app-icon.svg`, the 16 px
  smile in the script and the web lockup. Edit the sources only.
- Third-party licence texts under `scripts/native-notices/licenses/` stay as received.
- A development run uses this checkout's addon in `electron/out/`, never cargo's shared
  target folder (docs/spec/desktop-electron.md, Security model).

## Spec

[docs/spec/desktop-electron.md](../../docs/spec/desktop-electron.md) (the Electron design and
migration), [docs/spec/desktop.md](../../docs/spec/desktop.md) and the `desktop-*.md` specs it
links (file access, network, atomic save, verification, CI, native notices);
[docs/spec/native-compute.md](../../docs/spec/native-compute.md);
[docs/spec/mobile.md](../../docs/spec/mobile.md) for the shared core crate.
