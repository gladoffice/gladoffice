<!-- SPDX-License-Identifier: Apache-2.0 -->

# Desktop app on Electron

Owner decision, 2026-12-10 19:20: the desktop app moves from Tauri to **Electron on Windows,
macOS and Linux**. Reasons: WebKitGTK's bugs (file drops arrive empty on 2.52 under Wayland, no
H.264, module workers fail under `tauri://`, slow canvas); one engine, the Chromium every E2E
run already tests; and Tauri's updater cannot move its users to another shell later, so no
Tauri desktop package ships at all. **Alpha ships the web app only**; the Electron desktop
comes as an Alpha update. The Rust code stays and is called through a napi-rs addon: no logic
is rewritten.

This page is the design. It replaces the Tauri parts of [desktop.md](desktop.md),
[native-compute.md](native-compute.md), [desktop-file-access.md](desktop-file-access.md),
[desktop-network.md](desktop-network.md) and [desktop-verification.md](desktop-verification.md)
step by step (Migration, below); until a step lands, those pages describe the code as it is.
Everything a user sees (Updates & storage, file associations, the window frame, the dialogs'
start folder, git folders, local agents, the bridge, native compute and its WASM fallback)
keeps its behaviour and its spec.

## Process model

| Process        | Runs                                                                         | Holds                                                                                                                                                                                                                                               |
| -------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Main (Node)    | `apps/desktop/electron/main.ts`, bundled to one file                         | the window, the `app://` and `gladoffice-content://` protocols, the IPC gate, the addon's app functions (files, grants, git, keychain, fetch, agents, bridge, updates, storage), native dialogs, single instance, window state, the close guard     |
| Preload        | `preload.ts`, `contextIsolation: true`, `sandbox: true`, no Node integration | one frozen object, `window.gladofficeDesktop`, through `contextBridge`: `invoke(command, args, body?)`, `on(event, listener)`, `pathOf(file)`, `computePort()`; never `ipcRenderer` itself                                                          |
| Renderer       | the web build, as on the web                                                 | the shell and editors; `@gladoffice/platform` picks the desktop transport when `gladofficeDesktop` exists in its own or the top window                                                                                                              |
| Native compute | one `utilityProcess` (`compute.ts`), started on the first `native_*` call    | the addon's `native_*` functions (ONNX Runtime, OCR, PDFium, AVIF, trace, MP3, LibreOffice, the sheets bridge). The page talks to it over a `MessagePort` the main process hands over; bytes are transferred, never copied through the main process |
| Sheets engine  | `gladoffice-engine`, a small Rust binary from the same crate                 | the spreadsheet engine's process, as `sheets_process.rs` runs it today (the Electron binary cannot re-run itself as the engine, as the Tauri binary did)                                                                                            |

- **Why a utility process for compute.** A C library (Tesseract, PDFium, ONNX Runtime, an
  installed LibreOffice) can still crash its process ([native-compute.md](native-compute.md),
  A panic is an error). In Tauri that closed the app with every open document; here it ends
  only the compute process: the pending calls reject, the page runs the WASM path
  (`withNativeFallback`), and the next native call starts a new process. After three crashes
  in one session the probe answers `null` for the rest of it.
- **No blocking.** Every addon function that touches the disk, the network, git or a native
  library is an `AsyncTask` (napi-rs) or runs on the addon's own Tokio runtime; the main
  process's event loop never waits on it. The bridge endpoint and the agent host keep their
  Tokio code unchanged.
- **One window.** The app keeps one main window (`main`); editors stay frames inside it. No
  `window.open`: `setWindowOpenHandler` denies every request and hands an `https:` URL to
  `shell.openExternal` (the external-link rule in AGENTS.md).

## Rust layout

The Tauri crate splits in two; the files move with `git mv` so their history and tests stay:

- `apps/desktop/native/core` (`gladoffice-desktop-core`, a plain library): every current
  module except `lib.rs`'s Tauri glue, `linux_webview.rs`, `usercontent.rs` and `mobile.rs`.
  `tauri::State`, `AppHandle` and `emit` give way to one context, `Host`: the app's folders
  (config, data, cache, resources), an `emit(event, json)` callback and the main window's
  language. `current_exe()` lookups for bundled libraries (`ocr.rs`, `onnx.rs`,
  `pdf_render.rs`) take `Host::resources` instead.
- `apps/desktop/native/node` (`gladoffice-desktop-node`, a `cdylib` built with napi-rs): one
  exported function per command, each a few lines that parse arguments and call the core.
  `emit` is a napi `ThreadsafeFunction` into the main process, which forwards it to the
  window (`webContents.send`) or, for compute progress, the compute process posts it on its
  port.
- `gladoffice-engine` is a `[[bin]]` of the core crate: the sheets engine's stdin/stdout
  protocol, unchanged.

The command names stay as they are (`read_file`, `native_onnx_run`, …), so the page's calls,
`build.rs`'s list and the acceptance names stay one list.

## Commands

Every current command, what serves it on Electron and what changes. "Addon" means the Rust
function unchanged behind napi; "Electron" means an Electron API replaces a Tauri plugin.

| Area                    | Commands / plugin today                                                                                                                                                                                                                                    | On Electron                                                                                                                                                                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open and save           | `pick_open_files`, `pick_save_file`, `read_file`, `write_file`, `file_size`, `read_file_range`                                                                                                                                                             | dialogs: Electron `dialog.showOpenDialog` / `showSaveDialog`, started where `start_folder.rs` says (addon), the picked paths granted by the addon; reads and atomic writes (`atomic_save.rs`, `ReplaceFileW` on Windows) addon                       |
| Grants                  | `grants.rs`, `granted_paths.rs`, `granted-paths.json`                                                                                                                                                                                                      | addon, unchanged. New: a dropped file is granted (Drag and drop, below)                                                                                                                                                                              |
| Package folders         | `pick_folder`, `list_dir`, `make_dir`, `remove_path`                                                                                                                                                                                                       | `dialog.showOpenDialog({ properties: ['openDirectory'] })`, the rest addon                                                                                                                                                                           |
| Android document picker | `pick_save_document`, `write_document` (`documents.rs`)                                                                                                                                                                                                    | not on the desktop (mobile only; Mobile, below)                                                                                                                                                                                                      |
| Git folders             | `git_folders`, `git_folder_enable`, `…_disable`, `git_folder_of`, `git_changes`, `git_commit`, `git_log`, `git_read`, `git_compare`, `git_set_note`                                                                                                        | addon (`git_folder.rs`, `git_gix.rs`, gix 0.90), as async tasks                                                                                                                                                                                      |
| Close guard             | `close_guard_arm`, `close_window_now`, `on_window_event`                                                                                                                                                                                                   | Electron: the window's `close` event is prevented while armed and `close-requested` is sent once; `close_window_now` destroys the window; the hung-page fallback timer stays. The logic (80 lines) moves to `main.ts`                                |
| Launch files            | `get_launch_files`, `open-files`, `openable_paths`, `utf8_relaunch`                                                                                                                                                                                        | `openable_paths` / `openable_files` addon; argv at start, `second-instance` (argv, cwd) and macOS `open-file` feed it. `utf8_relaunch` goes: Electron hands argv over as strings and never panics on a name                                          |
| Single instance         | `tauri-plugin-single-instance`                                                                                                                                                                                                                             | Electron `app.requestSingleInstanceLock()`                                                                                                                                                                                                           |
| Window state            | `tauri-plugin-window-state`                                                                                                                                                                                                                                | `main.ts`: size, position, maximised and full screen in `window-state.json` (config folder), restored only onto a visible display; never decorations                                                                                                 |
| Window buttons          | `plugin:window` (`minimize`, `toggle_maximize`, `close`, `is_maximized`), `data-tauri-drag-region`                                                                                                                                                         | commands `window_minimize`, `window_toggle_maximize`, `window_close`, `window_is_maximized` and the event `window-maximized`; the bar drags through `-webkit-app-region: drag` (controls `no-drag`), which Chromium also maximises on a double-click |
| Dialog plugin           | `tauri-plugin-dialog`                                                                                                                                                                                                                                      | Electron `dialog`                                                                                                                                                                                                                                    |
| Agent confirmation      | `agent_confirm.rs` (rfd)                                                                                                                                                                                                                                   | Electron `dialog.showMessageBox` from the main process, called by the addon's `agent_settings_set` through the host before it saves; the words stay in `locales/<lang>.json`, read by the addon                                                      |
| Local agents            | `agent_probe`, `agent_start`, `agent_send`, `agent_stop`, `agent_settings_get`, `agent_settings_set`                                                                                                                                                       | addon (`agents.rs`, `local_agents.rs`, `user_path.rs`); the Tauri channel becomes the `agent-message` event carrying `{ agent, index, message \| end }`, so `ipcChannel`'s ordering code stays                                                       |
| Bridge server           | `bridge_receive`, `bridge_send`, `bridge-mail`                                                                                                                                                                                                             | addon (`bridge.rs`, `bridge_server.rs`), its socket or named pipe and manifest unchanged                                                                                                                                                             |
| Keychain                | `keychain_get`, `keychain_set`, `keychain_delete`                                                                                                                                                                                                          | addon (`keyring`: Secret Service, Keychain, Credential Manager). Not Electron's `safeStorage`, which would change where existing secrets live between platforms                                                                                      |
| Fetch                   | `fetch_send`, `fetch_read`, `fetch_cancel`                                                                                                                                                                                                                 | addon (`fetch.rs`, reqwest with the system proxy), unchanged rules                                                                                                                                                                                   |
| Updates                 | `updates_get`, `updates_set_mode`, `updates_check`, `updates_install`, `updates_open_download`, `update-status`                                                                                                                                            | addon, see Updates                                                                                                                                                                                                                                   |
| Storage                 | `app_storage`, `clear_web_cache`, `clear_app_data`                                                                                                                                                                                                         | measuring and deleting folders: addon; the web cache and web data: Electron `session.defaultSession.clearCache()` and `clearStorageData()`; the cache folder is `<userData>/Cache`                                                                   |
| System region           | `system_region`                                                                                                                                                                                                                                            | addon (`system_region.rs`); Electron's `app.getSystemLocale()` is kept as a cross-check in its test                                                                                                                                                  |
| Fonts                   | `font_file` (`fonts.rs`)                                                                                                                                                                                                                                   | deleted: Chromium has Local Font Access (`queryLocalFonts`), which the web path already uses; the permission handler allows `local-fonts` for the app's own origin only                                                                              |
| Linux distribution      | `linux_distro` (`linux_webview.rs`)                                                                                                                                                                                                                        | deleted with the GStreamer install notices it fed                                                                                                                                                                                                    |
| OpenH264 from Cisco     | `openh264_status`, `…_enable`, `…_refresh`, `…_disable`, `…_start`, `…_encode`, `…_finish`, `…_licence`                                                                                                                                                    | depends on the codec answer (Video codecs, open question 1): kept as an addon command on all three systems, or deleted                                                                                                                               |
| Content origin          | `register_uri_scheme_protocol("gladoffice-content")`, `usercontent.rs`                                                                                                                                                                                     | Electron `protocol.handle('gladoffice-content', …)` serving `dist-usercontent/` with `desktop-headers.json`; `usercontent.rs` is deleted                                                                                                             |
| Native compute          | `native_caps`, `native_echo`, `native_onnx_load`/`run`/`release`, `native_sheets_call`, `native_libreoffice_convert`, `native_ocr_recognize`/`release`, `native_image_encode`, `native_pdf_open`/`render`/`close`, `native_trace_run`, `native_mp3_encode` | addon in the compute process, see Native compute                                                                                                                                                                                                     |
| Mobile                  | `mobile.rs`, `documents.rs`, `capabilities/mobile.json`, `gen/android`                                                                                                                                                                                     | not part of the desktop; see Mobile                                                                                                                                                                                                                  |

## Native compute and the bytes frame

- `invokeNative(command, bytes, meta)` keeps its signature. On Electron it posts
  `{ id, command, meta, bytes }` on the compute port with `bytes.buffer` in the transfer list;
  the answer `{ id, bytes }` or `{ id, error }` comes back the same way. No JSON for the bytes,
  no copy through the main process, and no `x-native-meta` header: `meta` is a plain object
  in the message.
- The Rust side keeps `request_meta` and `encode_frame`: the addon's dispatcher hands each
  `native_*` function `(meta, &[u8])` and gets bytes back, a frame when the command returns
  metadata. `decodeFrame` on the page is unchanged, as are the frame's tests.
- Progress (`native-ocr-progress` and the like) is posted on the same port as
  `{ event, payload }`; `onNativeEvent` keeps its signature.
- An editor frame gets its port from the top window's `gladofficeDesktop.computePort()`, as it
  reaches the Tauri internals today. A frame of the content origin cannot: it is another
  origin and the top window refuses it.
- `native_caps` answers the same shape, so the probe, the opt-out key and every feature's
  fallback are unchanged. The Tauri limit "a failed IPC protocol falls back to postMessage
  with JSON numbers" goes away.

## Security model

Tauri's capabilities become one gate in the main process, with the same intent: only the main
window's own page may call, only listed commands, only on granted paths.

- **Origins.** The app is served from `app://gladoffice/` and nothing else. Both schemes are
  registered before `ready` with `protocol.registerSchemesAsPrivileged`: `app` with
  `standard`, `secure`, `supportFetchAPI`, `corsEnabled`, `stream` and `codeCache`;
  `gladoffice-content` with `standard`, `secure`, `supportFetchAPI` and `stream`, never
  `bypassCSP`. The `app` handler serves files from the packaged `dist/` (inside the asar)
  and refuses any path outside it (normalised, no `..`, no symlink out), answering 404.
- **Headers.** Every `app://` response carries the web build's `_headers` policy as the
  desktop variant: the CSP (`BASE_CSP` with our sites, as `siteCsp` makes it today, `ipc:` and
  `http://ipc.localhost` removed), `Cross-Origin-Opener-Policy: same-origin`,
  `Cross-Origin-Embedder-Policy: require-corp` and `Cross-Origin-Resource-Policy: same-origin`.
  The page is then cross-origin isolated: `SharedArrayBuffer` and module workers work as on
  the web, and the JavaScriptCore switch (`JSC_useSharedArrayBuffer`) and the converter's
  `sharedMemory` path without isolation go. Acceptance includes `crossOriginIsolated === true`
  and a module worker started from `app://`.
- **IPC gate.** One channel, `gladoffice:invoke`. The handler refuses unless
  `event.senderFrame` is the main window's top frame or a frame of the same `app://gladoffice`
  origin, and the command is in `COMMANDS` (`electron/commands.ts`, the list `build.rs` keeps
  today; a test checks it equals the addon's exports plus the window commands). Each command
  has a small validator (types, lengths, enums; paths are strings, never resolved here) and
  the addon still checks every path against the grants. Unknown keys are refused.
- **Preload.** `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`,
  `nodeIntegrationInSubFrames: false`, `webSecurity: true`. The exposed object holds functions
  only; nothing returns `ipcRenderer`, an `IpcRendererEvent` or a Node object.
- **Navigation.** `will-navigate`, `will-redirect` and `will-attach-webview` refuse anything
  but the app's origin; `setWindowOpenHandler` denies (external links as above). The content
  origin's frames keep their sandbox without `allow-same-origin`
  ([architecture.md](architecture.md), Outside content).
- **Permissions.** `setPermissionRequestHandler` and `setPermissionCheckHandler` allow only
  the app's origin and only `clipboard-sanitized-write`, `fullscreen`, `local-fonts` and
  `media` (microphone, for hum to score and recording); everything else is denied.
- **No runtime requests of Electron's own.** The spellchecker's dictionary download is off
  (`setSpellCheckerDictionaryDownloadURL` to our own site, or the spellchecker off until it
  has one); no crash reporter upload; no remote debugging port in a release. The only
  outgoing requests stay those of [desktop-network.md](desktop-network.md) and AGENTS.md.
- **Fuses** (`@electron/fuses`, set at packaging): `RunAsNode` off,
  `EnableNodeOptionsEnvironmentVariable` off, `EnableNodeCliInspectArguments` off,
  `EnableEmbeddedAsarIntegrityValidation` on, `OnlyLoadAppFromAsar` on,
  `EnableCookieEncryption` on, `GrantFileProtocolExtraPrivileges` off.
- **Drag and drop.** Chromium delivers dropped files as `File` objects on every system,
  Wayland included. `pathOf(file)` in the preload calls `webUtils.getPathForFile`; the main
  process grants that path, so a dropped file saves in place like an opened one. The page
  cannot forge it: a `File` it builds itself has no path, and the preload is the only way to
  the IPC.

## Loading code under the app scheme

Lessons from the Linux webview (2026-12-10: the image editor's format worker failed under
`tauri://`, and the failure was taken for a new release). The `app` handler answers so that
lazy chunks, workers and WASM load as they do from the web host:

- **Every response, not only the page.** The headers above go on scripts, worker scripts,
  their lazy chunks, WASM and media too: a module worker started by an isolated page needs a
  compatible `Cross-Origin-Embedder-Policy` and `Cross-Origin-Resource-Policy` on its own
  script and on every module it imports, or it fails to start.
- **Types by extension, as the web host.** `text/javascript` for `.js` and `.mjs`,
  `application/wasm` for `.wasm` (streaming compile needs it), `text/css`, and the rest as in
  `apps/web/config/static-headers.ts`; a module script with another type is refused.
- **A missing file is a 404, never the app page.** As the deploy's `not_found_handling`, so a
  missing chunk fails as a load error and never as HTML parsed as script.
- **The app page answers with a query.** `app://gladoffice/?release=…` serves `index.html`
  (the query ignored): the shell asks it whether a failed chunk belongs to another build
  (architecture.md, A release removes the previous release's lazy chunks). In a packaged app
  the build never changes under a running window, so a failed chunk there is always the
  editor's own failure and never shows "A new version is available".
- **Ranges.** `stream` and `Range` requests answered with 206 for clips and sound, which seek.
- **No service worker** (it would need `allowServiceWorkers`, and the app has nothing to cache
  offline); `registerServiceWorker` keeps returning for the desktop.
- **CSP keeps** `worker-src 'self' blob:` and `script-src 'self' 'wasm-unsafe-eval' blob:`:
  workers built from a `blob:` URL (the office converter's, the models worker) and WASM.
- Acceptance in the probe spec (Tests, below), beside the module worker: `a picture over 4 MP
opens through the format worker`, `a missing chunk answers 404 with the scripts' headers`,
  `a failed editor chunk shows the failure panel, not the new-version notice`.

## Video codecs

Electron's prebuilt binaries include Chromium's proprietary codecs: H.264 and AAC decode in
`<video>` and WebCodecs, and H.264 encode in `VideoEncoder` (Chromium's built-in OpenH264,
plus the system's hardware encoders where present). So MP4 export and H.264 clip import work
the same on all three systems, without GStreamer, without the WebM fallback on Linux and
without the Cisco download. AAC encoding follows Chromium: the system's encoder on Windows
and macOS; Linux has none, so an MP4's sound there takes the web build's existing fallback
(design-animation.md, Encoding). Step 1 measures what the real build offers
(`VideoEncoder.isConfigSupported` for `avc1`, `AudioEncoder` for `mp4a`) before anything
relies on it.

**Licensing note.** Shipping a binary with H.264 and AAC codecs can need patent licences
(the AVC and AAC pools), whoever compiled them; Chrome, VS Code and other Electron apps ship
them. Cisco's OpenH264 licence covers only Cisco's own binary, not Chromium's build of
OpenH264. The alternative is Electron's codec-free `ffmpeg` library (a separate asset of every
Electron release, Chromium-branded) in place of the default one, with the Cisco opt-in kept
on all three systems for H.264 encoding and no H.264 decoding. The owner decides (open
question 1); the design works either way.

## Updates

- **Own updater, kept.** `updates.rs`'s policy (the three settings, the daily check, which
  package does what, the once-only Windows installer, semver) stays. Only the download and
  check move off `tauri-plugin-updater`: `reqwest` (already in the graph) downloads and
  `minisign-verify` (already in the lock through the plugin) checks the signature against
  the public key compiled into the addon. Same updater key, same `latest.json` shape, same
  owner steps.
- **Our own domain only.** `latest.json` and every package it names move from GitHub to
  `https://dl.gladoffice.com/desktop/` (R2, the media hosting already decided); the app never
  asks GitHub. The apt repository's `_redirects` points its pool at the same host.
  `GLADOFFICE_UPDATE_URL` still names a local file for tests.
- **Per package:** AppImage replaces its file; the Windows NSIS installer runs at the next
  start (`/S` and relaunch, the electron-builder installer's own switches); `.deb` and `.rpm`
  never update themselves (apt, and dnf once an rpm repository exists); MSIX through the
  Store. macOS: Electron's `autoUpdater` (Squirrel.Mac) needs a Developer ID-signed app, so
  macOS updates come with the Apple account (Packaging); until then the dialog offers
  Download.
- Rejected: electron-updater. It trusts HTTPS and a SHA-512 in an unsigned `latest.yml`
  (plus Authenticode on Windows, which Alpha lacks), weaker than the minisign check users
  would otherwise get, and it adds a runtime dependency.

## Packaging and signing

Built with electron-builder (a build-time tool only; owner OK needed as a new dev
dependency). The app is `app.asar` plus `resources/` beside it: the addon
(`gladoffice-desktop-node.node`, `asarUnpack`), `gladoffice-engine`, and the staged
`onnxruntime/`, `tesseract/`, `pdfium/` folders as today. Electron's `locales/` keep only our
21 languages. Version, identifier `com.gladoffice.app`, product name, icons, the
`fileAssociations` list and the descriptions move from `tauri.conf.json` to
`apps/desktop/electron-builder.json` unchanged.

| System  | Packages                                          | Signing                                                                                                                               |
| ------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Linux   | `.deb`, `.rpm`, AppImage (x64; arm64 later)       | update packages minisign-signed; `.deb` through our signed apt repository, as today (debconf post-processing kept)                    |
| Windows | NSIS per-user installer (x64); MSIX for the Store | as decided: unsigned NSIS for the first release, then SignPath; MSIX signed by the Store; `msix.mjs` re-pointed at the Electron build |
| macOS   | `.dmg` (arm64, x64)                               | pending the Apple Developer account: Developer ID signing, hardened runtime with the JIT entitlement, notarization in CI              |

- File associations keep their two groups. On Windows the NSIS hook
  (`windows/file-associations.nsh`) is ported to electron-builder's `customInstall` /
  `customUnInstall` macros with the same "Alternate, never steal the default" behaviour and
  its existing tests. Linux: the desktop file lists every MIME type and the `.deb`/`.rpm`
  install `gladoffice.xml`. macOS: `Info.plist`'s exported types move to `extendInfo`.
- An `.rpm` is new (dnf repository later; the `.rpm` updates by download until then).
- Licence notices: Electron's `LICENSE` and `LICENSES.chromium.html` ship in every package
  and the Licences page links them; `native-notices.mjs` covers the addon's crates on all
  three systems (closing the Windows gap in TODO).

## What gets deleted

- `apps/desktop/src-tauri/` as a Tauri project: `tauri*.conf.json` (desktop ones),
  `capabilities/default.json`, `permissions/`, `gen/schemas/`, `build.rs`'s Tauri parts,
  `Cargo.toml`'s `tauri*`, `rfd`, `webkit2gtk`, `webview2-com` dependencies, `@tauri-apps/cli`.
- `linux_webview.rs` (`JSC_useSharedArrayBuffer`, the DMA-buffer sink switch, `linux_distro`),
  `usercontent.rs`, `fonts.rs`, `utf8_relaunch`, `close_guard.rs` (moved to TypeScript).
- WebKitGTK workarounds on the page: the Linux media notices and their install command, the
  `sharedMemory`-without-isolation path for the app, the WebM-instead-of-MP4 notice in the
  app, the "no service worker because of the custom scheme" reasoning (the desktop still
  registers none for now), `appimage-gst.mjs` and the AppImage's GStreamer plugins.
- `packages/platform/src/tauri.ts` becomes `desktop.ts` with the same exports renamed
  (`isTauri` → `isDesktopApp`, `tauriPickers` → `desktopPickers`, …); `tauri-agent-host.ts`
  and `tauri-git.ts` likewise. `__TAURI_INTERNALS__` disappears from the page.
- OpenH264 from Cisco, if open question 1 keeps the built-in codecs.

## Mobile

`mobile.md` makes the Android app (and later iOS) the same Tauri crate; it is not released,
and TODO's "Mobile shell" still weighs Tauri Mobile against Capacitor. This decision is about
the desktop: on a phone the system WebView is Chromium (Android) or WebKit (iOS) under any
shell, so the WebKitGTK reasons do not apply. Proposed: the mobile app keeps Tauri, as
`apps/mobile/src-tauri` with only its commands (keychain, fetch, the Android document picker),
built on `gladoffice-desktop-core` like the addon; the desktop never builds it. Until the owner
answers (open question 3), the mobile parts move unchanged and are not built.

## Sizes and memory

Budgets, checked at every release build (`apps/desktop/scripts/sizes.mjs`, the existing
Sizes table updated):

| What                                         | Budget                                                       |
| -------------------------------------------- | ------------------------------------------------------------ |
| Electron runtime in the package (21 locales) | ≤ 110 MB unpacked                                            |
| Addon + `gladoffice-engine`                  | ≤ 30 MB (today's Rust code without Tauri and WebKit glue)    |
| `.deb` / `.rpm` / NSIS                       | ≤ Tauri's measured size + 90 MiB (about 290 MiB)             |
| AppImage                                     | ≤ 300 MiB (no WebKitGTK, no GStreamer: below Tauri's 384 MB) |
| RAM, Home open, idle 30 s (sum of PSS)       | ≤ the web app in Chrome + 120 MB                             |
| RAM, compute process before any native call  | 0 (not started)                                              |
| Cold start to Home painted                   | ≤ 2.0 s on the reference machine                             |

## Tests

- **Rust.** Every `cargo test` stays, moved with its module, run on the core crate. New:
  the addon's exports equal `COMMANDS`; a panicking `native_*` call answers an error through
  napi.
- **Unit (Vitest).** `packages/platform`'s Tauri tests become desktop transport tests with a
  fake `gladofficeDesktop`; `electron/` gets tests for the gate (unknown command, wrong frame,
  bad arguments refused), the protocol handler (no path outside `dist/`, headers present),
  window state and the close guard.
- **E2E (Playwright's `_electron`).** A project `electron` in `e2e/desktop/` launches the
  packaged app with a temporary `userData` folder, headless under Xvfb on Linux CI, on all
  three CI systems. Specs:
  - `the app page is cross-origin isolated and starts a module worker`
  - `a file dropped on Home opens and Save writes it in place` (a real file: Playwright sets
    it on a file input, so the `File` carries its path; the page receives it through a `drop`
    event with that `File`, and the test checks the bytes on disk after Save)
  - `a file named on the command line opens, and a second launch hands its file to the running window`
  - `closing with unsaved changes asks, and a pending git version is made before the window closes`
  - `a frame of the content origin cannot call the app`
  - `the page has no ipcRenderer, require or process`
  - `a native call survives a crashed compute process by running the WASM path`
  - `an MP4 export is H.264` (and AAC where the system encodes it)
  - `the updater installs a signed AppImage from a local latest.json and refuses a bad signature`
  - the existing web specs tagged `@desktop` (open, save, Save As start folder, git folder,
    local agent with a stub agent) run in this project too.
- **OS-level drop.** Playwright cannot drag from the system's file manager. The release suite
  adds one manual check per release on GNOME Wayland, KDE Wayland, Windows 11 and macOS: drag a
  `.docx` from the file manager onto Home (docs/RELEASE.md checklist).

## Migration

Each step is one branch, reviewed and merged on its own, with a size budget (lines added
minus deleted, moves not counted) and an estimate in agent hours. Steps 2 and 3 can run in
parallel with step 1.

| Step | Work                                                                                                                                                                     | Budget         | Agent hours |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- | ----------- |
| 1    | `apps/desktop/electron`: main, preload, `app://` and `gladoffice-content://`, headers, window, single instance; probe spec (isolation, module worker, codecs, drop path) | +600           | 4           |
| 2    | Rust split: `native/core` with `Host`, `native/node` with napi-rs, `gladoffice-engine`; all `cargo test` green                                                           | +400           | 7           |
| 3    | Platform transport `desktop.ts` (invoke, events, agent channel, frames, compute port); renames                                                                           | +150           | 4           |
| 4    | IPC gate and validators; files, grants, dialogs and start folder, package folders, git, keychain, fetch, region, storage, close guard, window state, launch files        | +900           | 8           |
| 5    | Compute utility process, `MessagePort`, crash restart, progress events                                                                                                   | +400           | 5           |
| 6    | Agents, bridge server, agent confirmation                                                                                                                                | +250           | 3           |
| 7    | Updates: minisign-verify and reqwest in place of the plugin, `dl.gladoffice.com`, release scripts                                                                        | +150           | 5           |
| 8    | Packaging: electron-builder config, deb/rpm/AppImage/NSIS, MSIX re-pointed, debconf, file associations hook, fuses, notices, sizes script                                | +500           | 8           |
| 9    | Deletion: the Tauri project, WebKitGTK workarounds, `fonts.rs`, `usercontent.rs`, OpenH264 per answer 1, the Linux media notices and their strings                       | −3,000 or more | 4           |
| 10   | E2E `electron` project, desktop specs, CI workflow on three systems                                                                                                      | +700           | 8           |
| 11   | Specs (the pages this one replaces), TODO, READMEs, the AGENTS.md line the owner approves                                                                                | docs           | 3           |

About 59 agent hours in total, plus the owner's steps (Apple account, SignPath, the
`dl.gladoffice.com` bucket). The Alpha update ships after step 10 passes on Linux and Windows;
macOS follows its signing.

## Lines that change elsewhere

Line numbers are in `int/b38z` at `4b62f5dcb9`. They change in step 11 (or with the step
named), not in this commit.

**AGENTS.md** (owner approval needed; exact text proposed). Lines 53 to 56, today:

> loads its embeds as usual (owner decision, 2026-11-03), and, in the Linux desktop app only,
> Cisco's OpenH264 binary from ciscobinary.openh264.org after the user turns it on in
> Settings › Video export and confirms the download (owner decisions, 2026-12-02 and
> 2026-12-03).

Proposed, if the built-in codecs are kept (open question 1, answer a):

> loads its embeds as usual (owner decision, 2026-11-03), and the desktop app's update check
> and download from our own `dl.gladoffice.com` (owner decision, 2026-12-10).

Proposed, if the codec-free build and the Cisco opt-in are chosen (answer b):

> loads its embeds as usual (owner decision, 2026-11-03), the desktop app's update check and
> download from our own `dl.gladoffice.com` (owner decision, 2026-12-10), and, in the desktop
> app, Cisco's OpenH264 binary from ciscobinary.openh264.org after the user turns it on in
> Settings › Video export and confirms the download (owner decisions, 2026-12-02, 2026-12-03
> and 2026-12-10).

No other AGENTS.md line names Tauri or WebKitGTK.

**TODO.md**: 29 (Linux desktop media, "stay on Tauri": closed by this decision), 30 (file
associations: electron-builder), 64 (video export on WebView2/WKWebView: one engine now), 265
(the decision itself: link this page), 273 (Smart Denoise's native path: addon), 291 (git
folders: addon), 376 (update owner steps: the domain), 558 (WebKitGTK `VideoEncoder` quirk:
history only), 661 and 703 and 720 (done items: history only, unchanged), 1174 (mobile shell:
open question 3), 1244 (Windows 11 snap layouts: Electron's `titleBarOverlay` gives them, a
Beta choice), 1245 (consider Electron: done), 1358 (Colorize: unchanged wording about the
apps). New items: one per migration step under the Alpha update.

**Specs**, by file and line (`grep -n -i 'tauri\|webkitgtk'`):

| File                                                                                                                                                                       | Lines                                                                                                                                                                       | Change                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| docs/spec/desktop.md                                                                                                                                                       | 5, 19, 74, 84, 97–103, 118–154, 197, 231, 252, 264, 267, 336–374, 454–513, 543, 566, 622, 682, 708, 716, 766, 774, 781, 853, 878, 879, 966, 994, 1025–1054, 1168–1209, 1254 | shell, carried parts, Linux media (most of it deleted), window frame, updates, packages, sizes, acceptance |
| docs/spec/native-compute.md                                                                                                                                                | 5, 38, 65–96, 157, 169, 252–256, 343, 423, 453, 561, 1164, 1323, 1450                                                                                                       | IPC section rewritten for the port; command registration; packaging paths                                  |
| docs/spec/mobile.md                                                                                                                                                        | 5, 22, 34, 59, 103, 118, 144, 255–268, 285, 302, 313                                                                                                                        | per open question 3                                                                                        |
| docs/spec/desktop-verification.md                                                                                                                                          | 5, 18, 23, 33, 90–92, 103–106, 127                                                                                                                                          | Electron checks, fuses                                                                                     |
| docs/spec/desktop-network.md                                                                                                                                               | 11, 16, 23, 24, 87, 88, 99, 108                                                                                                                                             | `connect-src` without `ipc:`; updates on our domain                                                        |
| docs/spec/architecture.md                                                                                                                                                  | 39, 47, 1203, 1258, 1300, 2458–2486                                                                                                                                         | Desktop (phase 10): Electron, rpm built, updates                                                           |
| docs/spec/browser-bridge.md                                                                                                                                                | 26, 151, 522, 544, 555, 569, 582, 600, 607                                                                                                                                  | event and command transport only                                                                           |
| docs/spec/ai-acp.md                                                                                                                                                        | 143, 193, 235, 318, 322, 330, 526                                                                                                                                           | agent channel, native confirmation dialog                                                                  |
| docs/spec/git-folder.md                                                                                                                                                    | 45, 361, 379, 398, 587, 593                                                                                                                                                 | close guard and command paths                                                                              |
| docs/spec/shell.md                                                                                                                                                         | 229, 4066, 4133, 4239, 4269, 4281                                                                                                                                           | drag region, window commands                                                                               |
| docs/spec/agent-connector.md                                                                                                                                               | 51, 113, 114, 671, 711                                                                                                                                                      | the sidecar beside an Electron app                                                                         |
| docs/spec/video.md, editors/design-animation.md                                                                                                                            | video.md 1056–1068; design-animation.md 385, 624–631                                                                                                                        | desktop encoding: Chromium's                                                                               |
| docs/spec/desktop-native-notices.md                                                                                                                                        | 48, 51, 52, 107                                                                                                                                                             | Electron and Chromium notices, all systems                                                                 |
| docs/spec/desktop-atomic-save.md, desktop-file-access.md, desktop-ci.md                                                                                                    | 62, 64, 95; 6; 21                                                                                                                                                           | paths and build commands                                                                                   |
| docs/spec/font-embedding.md                                                                                                                                                | 403, 404, 533                                                                                                                                                               | device font bytes through Local Font Access                                                                |
| docs/spec/gladdoc.md, docs/format/gladaudio.md                                                                                                                             | gladdoc.md 272, 303, 327; gladaudio.md 1064–1113                                                                                                                            | desktop file paths only                                                                                    |
| docs/spec/README.md, map.md                                                                                                                                                | README 8, 111, 359; map 21, 33                                                                                                                                              | the shell's name; a link to this page                                                                      |
| docs/spec/parity/shell-design.md, parity/docs.md, parity/markdown-html.md, parity/pdf.md                                                                                   | as grep lists                                                                                                                                                               | reword where they mean the Tauri app; Safari/WebKit rows stay                                              |
| docs/spec/ai.md 920, site-pages.md 220, editors/pdf.md 9, editors/presentation.md 564, music/interchange.md 24, docs-svelte-acceptance.md 929, docs-export-lifecycle.md 37 | one line each                                                                                                                                                               | the shell's name                                                                                           |
| docs/testing/ci.md 202, 318, 329, 378; docs/HANDOVER.md 31, 113, 220, 234; docs/deploy-cloudflare.md 62                                                                    | as listed                                                                                                                                                                   | desktop jobs, handover state, `dl.gladoffice.com`                                                          |
| apps/desktop/README.md, packages/platform/README.md 91                                                                                                                     | whole page; one line                                                                                                                                                        | rewritten for Electron                                                                                     |

Research pages (`docs/research/beta-plans/cloud-storage.md` 146, 267; `speech-to-text.md` 195, 199) and `docs/agent-harness/audit.md` 113 are records and stay.

## Open questions for the owner

1. **Codecs.** (a) Ship Electron's default build with H.264 and AAC (MP4 everywhere, no Cisco
   download; patent licences are the distributor's matter), or (b) the codec-free `ffmpeg`
   with the Cisco OpenH264 opt-in on all three systems (no H.264 import)? Proposed: (a), after
   the owner checks the licensing note.
2. **Update host.** Move `latest.json`, the packages and the apt pool's redirect from GitHub to
   `dl.gladoffice.com` (R2), so the app never asks a third-party domain? Proposed: yes.
3. **Mobile.** Keep Tauri for the Android (and later iOS) app as `apps/mobile` on the shared
   core crate, or decide mobile anew (Capacitor) when it is scheduled? Proposed: keep Tauri,
   not built until mobile is scheduled.
4. **Packaging tool.** electron-builder as a build-time dev dependency (deb, rpm, AppImage,
   NSIS, dmg, notarization in one tool), with our own updater at run time? Proposed: yes.
5. **Window buttons on Windows.** Keep our own drawn buttons (as today), or use Electron's
   `titleBarOverlay` there to get Windows 11 snap layouts? Proposed: keep ours for the Alpha
   update, `titleBarOverlay` as a Beta item.
