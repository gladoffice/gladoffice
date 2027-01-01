<!-- SPDX-License-Identifier: Apache-2.0 -->

# Desktop app on Electron

Owner decision, 2026-12-10 19:20: the desktop app moves from Tauri to **Electron on Windows,
macOS and Linux**. Reasons: WebKitGTK's bugs (file drops arrive empty on 2.52 under Wayland, no
H.264, module workers fail under `tauri://`, slow canvas); one engine, the Chromium every E2E
run already tests; and Tauri's updater cannot move its users to another shell later, so no
Tauri desktop package ships at all. The Rust code stays and is called through a napi-rs
addon: no logic is rewritten. (The 2026-12-10 plan, "Alpha ships the web app only; the
Electron desktop comes as an Alpha update", is replaced by the decisions below.)

Owner decisions, 2026-12-14: **Alpha ships the Electron desktop app on Linux, Windows and
macOS together with the web app, if code signing is available** (Windows: the Microsoft
Store's MSIX and a signed installer; macOS: Developer ID and notarization; the owner
provides the accounts). The releases come in this order: (1) the web app goes live first and
waits for no desktop work; (2) the Linux desktop (`.deb` and AppImage) next, signed only
with our own keys (the updater's minisign key and the apt key), and with it, since the
decision 2026-12-23, the Windows installer, unsigned, as a test build until its signing is set
up ([desktop.md](desktop.md), Unsigned Windows installer); (3) macOS, since the decision
2026-12-27 also unsigned, as a test build for Apple silicon (desktop.md, Unsigned macOS app). What each step still needs is in TODO.md (Alpha release checklist, "Desktop release
in the owner's order").

This page is the design. It replaces the Tauri parts of [desktop.md](desktop.md),
[native-compute.md](native-compute.md), [desktop-file-access.md](desktop-file-access.md),
[desktop-network.md](desktop-network.md) and [desktop-verification.md](desktop-verification.md)
step by step (Migration, below); until a step lands, those pages describe the code as it is.
Everything a user sees (Updates & storage, file associations, the window frame, the dialogs'
start folder, git folders, local agents, the bridge, native compute and its WASM fallback)
keeps its behaviour and its spec.

## Process model

| Process        | Runs                                                                         | Holds                                                                                                                                                                                                                                           |
| -------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Main (Node)    | `apps/desktop/electron/main.ts`, bundled to one file                         | the window, the `app://` and `gladoffice-content://` protocols, the IPC gate, the addon's app functions (files, grants, git, keychain, fetch, agents, bridge, updates, storage), native dialogs, single instance, window state, the close guard |
| Preload        | `preload.ts`, `contextIsolation: true`, `sandbox: true`, no Node integration | one frozen object, `window.gladofficeDesktop`, through `contextBridge`: `invoke(command, args, body?)`, `on(event, listener)`, `pathOf(file)`, `computePort(request)`; never `ipcRenderer` itself                                               |
| Renderer       | the web build, as on the web                                                 | the shell and editors; `@gladoffice/platform` picks the desktop transport when `gladofficeDesktop` exists in its own or the top window                                                                                                          |
| Native compute | one `utilityProcess` (`compute.ts`), started on the first `native_*` call    | the addon's `native_*` functions (ONNX Runtime, OCR, AVIF, trace, MP3, LibreOffice, the sheets bridge). The page talks to it over a `MessagePort` the main process hands over; bytes are cloned once, never copied through the main process     |
| Sheets engine  | `gladoffice-engine`, a small Rust binary from the same crate                 | the spreadsheet engine's process, as `sheets_process.rs` runs it today (the Electron binary cannot re-run itself as the engine, as the Tauri binary did)                                                                                        |

- **Why a utility process for compute.** A C library (Tesseract, ONNX Runtime, an
  installed LibreOffice) can still crash its process ([native-compute.md](native-compute.md),
  A panic is an error). In Tauri that closed the app with every open document; here it ends
  only the compute process: the pending calls reject, the page runs the WASM path
  (`withNativeFallback`), and the next native call starts a new process. After three crashes
  in one session the probe answers `null` for the rest of it.
- **No blocking.** Every addon function that touches the disk, the network, git or a native
  library is an `AsyncTask` (napi-rs) or runs on the addon's own Tokio runtime; the main
  process's event loop never waits on it. The offline list is parsed in a worker thread of the
  main process (`offline-worker.cjs`; desktop.md, Offline mode, The list off the main process).
  The bridge endpoint and the agent host keep their Tokio code unchanged.
- **One window.** The app keeps one main window (`main`); editors stay frames inside it. The
  quick bar (desktop.md, Quick bar) has a preload and a channel of its own (The quick bar
  window, below), and Presenter View's window (desktop.md, Presenter window) has neither. No other
  `window.open`: `setWindowOpenHandler` denies the rest and hands an `http:` or `https:`
  URL to `shell.openExternal` (the external-link rule in AGENTS.md), one per click, tap,
  Enter or Space within a second of it (no other key: typing in a document opens nothing):
  Electron has no popup blocker, and a script in a previewed embed could otherwise open tabs
  without end. Electron does not say which frame asks, so an embed can still use a click made
  elsewhere in the app. Accepted (2027-01-01): an embed runs only after the user presses
  Preview and ends when another element is selected, and what it can gain is one http(s) tab
  in the system's browser per click. Taking popups from its frame would stop that, and its
  own links ("Watch on YouTube") too.

## Rust layout

The Tauri crate splits in two; the files move with `git mv` so their history and tests stay:

- `apps/desktop/native/core` (`gladoffice-desktop-core`, a plain library): every current
  module except `lib.rs`'s Tauri glue, `linux_webview.rs`, `usercontent.rs` and `mobile.rs`.
  `tauri::State`, `AppHandle` and `emit` give way to one context, `Host`: the app's folders
  (config, data, cache, resources), an `emit(event, json)` callback and the main window's
  language. `current_exe()` lookups for bundled libraries (`ocr.rs`, `onnx.rs`) take `Host::resources` instead.
- `apps/desktop/native/node` (`gladoffice-desktop-node`, a `cdylib` built with napi-rs): one
  exported function per command, each a few lines that parse arguments and call the core.
  `emit` is a napi `ThreadsafeFunction` into the main process, which forwards it to the
  window (`webContents.send`) or, for compute progress, the compute process posts it on its
  port.
- `gladoffice-engine` is a `[[bin]]` of the core crate: the sheets engine's stdin/stdout
  protocol, unchanged.

The command names stay as they are (`read_file`, `native_onnx_run`, …), so the page's calls,
`build.rs`'s list and the acceptance names stay one list.

Step 9 deleted the Tauri desktop crate (`apps/desktop/src-tauri`) with what only it needed:
`close_guard.rs`, `fonts.rs`, `openh264/`, the rfd confirmation (`confirm_dialog.rs`) and
its thin `commands.rs` / `native_commands.rs` wrappers. What the mobile app needs moved to
`apps/mobile/src-tauri` (Mobile, below). In the core:

- `Host` also answers `documents_dir`, `home_dir` (dialog start folders), `asset(path)` and
  `asset_paths()` (OCR's language data from the web build) and `confirm(text)`: the agents'
  confirmation is shown by the shell, its words chosen by the core in the page's language
  (`agent_settings_set`'s argument), so `Host` needs no window language.
- One Tokio runtime (`rt.rs`) runs every async command and blocking job; the Tauri shell hands
  it to `tauri::async_runtime`.
- `updates.rs` keeps the policy (mode, package, status, what a release offers); checking,
  downloading and installing are the shell's (Updates).

The addon's exports that are no command are the main process's own steps, in camelCase:
`start(folders, version, package, webCache, emit, confirm)` once in the main process,
`startCompute(folders, emit)` and `computePageLoading()` in the compute process, `pageLoading()`, `shutdown()`,
`launchArgs(argv, cwd)` and `launchFiles(paths)` (granted, then answered or queued),
`dialogStart`, `folderDialogStart`, `plainName`, `filesPicked` and `folderPicked` around
Electron's dialogs. The addon installs no abort-on-panic hook, as that would end Electron's
main process: a panic in native compute is an error through `native::blocking`, checked by
`native/node/addon.test.mjs` (a panicking native call answers an error through napi).

## Commands

Every current command, what serves it on Electron and what changes. "Addon" means the Rust
function unchanged behind napi; "Electron" means an Electron API replaces a Tauri plugin.

| Area                    | Commands / plugin today                                                                                                                                                                                                | On Electron                                                                                                                                                                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open and save           | `pick_open_files`, `pick_save_file`, `read_file`, `write_file`, `file_size`, `read_file_range`, `rename_file`                                                                                                          | dialogs: Electron `dialog.showOpenDialog` / `showSaveDialog`, started where `start_folder.rs` says (addon), the picked paths granted by the addon; reads and atomic writes (`atomic_save.rs`, `ReplaceFileW` on Windows) addon                       |
| Grants                  | `grants.rs`, `granted_paths.rs`, `granted-paths.json`                                                                                                                                                                  | addon, unchanged. New: a dropped file is granted (Drag and drop, below)                                                                                                                                                                              |
| Package folders         | `pick_folder`, `list_dir`, `make_dir`, `remove_path`                                                                                                                                                                   | `dialog.showOpenDialog({ properties: ['openDirectory'] })`, the rest addon                                                                                                                                                                           |
| Android document picker | `pick_save_document`, `write_document` (`documents.rs`)                                                                                                                                                                | not on the desktop (mobile only; Mobile, below)                                                                                                                                                                                                      |
| Git folders             | `git_folders`, `git_folder_enable`, `…_disable`, `git_folder_of`, `git_changes`, `git_commit`, `git_log`, `git_read`, `git_compare`, `git_set_note`                                                                    | addon (`git_folder.rs`, `git_gix.rs`, gix 0.90), as async tasks                                                                                                                                                                                      |
| Close guard             | `close_guard_arm`, `close_window_now`, `on_window_event`                                                                                                                                                               | Electron: the window's `close` event is prevented while armed and `close-requested` is sent once; `close_window_now` destroys the window; the hung-page fallback timer stays. The logic (80 lines) moves to `main.ts`                                |
| Launch files            | `get_launch_files`, `open-files`, `openable_paths`, `utf8_relaunch`                                                                                                                                                    | `openable_paths` / `openable_files` addon; argv at start, `second-instance` (argv, cwd) and macOS `open-file` feed it. `utf8_relaunch` goes: Electron hands argv over as strings and never panics on a name                                          |
| Single instance         | `tauri-plugin-single-instance`                                                                                                                                                                                         | Electron `app.requestSingleInstanceLock()`                                                                                                                                                                                                           |
| Window state            | `tauri-plugin-window-state`                                                                                                                                                                                            | `main.ts`: size, position, maximised and full screen in `window-state.json` (config folder), restored only onto a visible display; never decorations                                                                                                 |
| Window buttons          | `plugin:window` (`minimize`, `toggle_maximize`, `close`, `is_maximized`), `data-tauri-drag-region`                                                                                                                     | commands `window_minimize`, `window_toggle_maximize`, `window_close`, `window_is_maximized` and the event `window-maximized`; the bar drags through `-webkit-app-region: drag` (controls `no-drag`), which Chromium also maximises on a double-click |
| Dialog plugin           | `tauri-plugin-dialog`                                                                                                                                                                                                  | Electron `dialog`                                                                                                                                                                                                                                    |
| Agent confirmation      | `agent_confirm.rs` (rfd)                                                                                                                                                                                               | Electron `dialog.showMessageBox` from the main process, called by the addon's `agent_settings_set` through the host before it saves; the words stay in `locales/<lang>.json`, read by the addon                                                      |
| Local agents            | `agent_probe`, `agent_start`, `agent_send`, `agent_stop`, `agent_settings_get`, `agent_settings_set`                                                                                                                   | addon (`agents.rs`, `local_agents.rs`, `user_path.rs`); the Tauri channel becomes the `agent-message` event carrying `{ agent, index, message \| end }`, so `ipcChannel`'s ordering code stays                                                       |
| Bridge server           | `bridge_receive`, `bridge_send`, `bridge-mail`                                                                                                                                                                         | addon (`bridge.rs`, `bridge_server.rs`), its socket or named pipe and manifest unchanged                                                                                                                                                             |
| Keychain                | `keychain_get`, `keychain_set`, `keychain_delete`                                                                                                                                                                      | addon (`keyring`: Secret Service, Keychain, Credential Manager). Not Electron's `safeStorage`, which would change where existing secrets live between platforms                                                                                      |
| Fetch                   | `fetch_send`, `fetch_read`, `fetch_cancel`                                                                                                                                                                             | addon (`fetch.rs`, reqwest with the system proxy), unchanged rules                                                                                                                                                                                   |
| Google's sign-in        | none                                                                                                                                                                                                                   | commands `cloud_sign_in`, `cloud_sign_in_cancel`: the main process (`cloud-sign-in.ts`) opens the system's browser and listens on 127.0.0.1 for its answer (cloud-storage.md, 7)                                                                     |
| Updates                 | `updates_get`, `updates_set_mode`, `updates_check`, `updates_install`, `updates_open_download`, `update-status`                                                                                                        | addon policy, electron-updater download, see Updates                                                                                                                                                                                                 |
| Storage                 | `app_storage`, `clear_web_cache`, `clear_app_data`                                                                                                                                                                     | measuring and deleting folders: addon; the web cache and web data: Electron `session.defaultSession.clearCache()` and `clearStorageData()`; the cache folder is `<userData>/Cache`                                                                   |
| System region           | `system_region`                                                                                                                                                                                                        | addon (`system_region.rs`); Electron's `app.getSystemLocale()` is kept as a cross-check in its test                                                                                                                                                  |
| Fonts                   | `font_file` (`fonts.rs`)                                                                                                                                                                                               | deleted: Chromium has Local Font Access (`queryLocalFonts`), which the web path already uses; the permission handler allows `local-fonts` for the app's own origin only                                                                              |
| Linux distribution      | `linux_distro` (`linux_webview.rs`)                                                                                                                                                                                    | deleted with the GStreamer install notices it fed                                                                                                                                                                                                    |
| OpenH264 from Cisco     | `openh264_status`, `…_enable`, `…_refresh`, `…_disable`, `…_start`, `…_encode`, `…_finish`, `…_licence`                                                                                                                | deleted if step 1 finds Electron encodes H.264 on Linux, else an addon command, Linux only (Video codecs)                                                                                                                                            |
| Content origin          | `register_uri_scheme_protocol("gladoffice-content")`, `usercontent.rs`                                                                                                                                                 | Electron `protocol.handle('gladoffice-content', …)` serving `dist-usercontent/` with `desktop-headers.json`; `usercontent.rs` is deleted                                                                                                             |
| Native compute          | `native_caps`, `native_echo`, `native_onnx_load`/`run`/`release`, `native_sheets_call`, `native_libreoffice_convert`, `native_ocr_recognize`/`release`, `native_image_encode`, `native_trace_run`, `native_mp3_encode` | addon in the compute process, see Native compute                                                                                                                                                                                                     |
| Mobile                  | `mobile.rs`, `documents.rs`, `capabilities/mobile.json`, `gen/android`                                                                                                                                                 | not part of the desktop; see Mobile                                                                                                                                                                                                                  |

## Native compute and the bytes frame

- `invokeNative(command, bytes, meta)` keeps its signature. On Electron it posts
  `{ id, command, meta, bytes }` on the compute port, with an empty transfer list (The
  compute process, Calls: a transferred buffer arrives as nothing); the answer `{ id, bytes }` or `{ id, error }` comes back the same way. No JSON for the bytes,
  no copy through the main process, and no `x-native-meta` header: `meta` is a plain object
  in the message.
- The Rust side keeps `request_meta` and `encode_frame`: the addon's dispatcher hands each
  `native_*` function `(meta, &[u8])` and gets bytes back, a frame when the command returns
  metadata. `decodeFrame` on the page is unchanged, as are the frame's tests.
- Progress (`native-ocr-progress` and the like) is posted on the same port as
  `{ event, payload }`; `onNativeEvent` keeps its signature.
- An editor frame gets its port from the top window's `gladofficeDesktop.computePort(request)`, as it
  reaches the Tauri internals today. A frame of the content origin cannot: it is another
  origin and the top window refuses it.
- `native_caps` answers the same shape, so the probe, the opt-out key and every feature's
  fallback are unchanged. The Tauri limit "a failed IPC protocol falls back to postMessage
  with JSON numbers" goes away.

### The compute process (step 5)

`electron/compute-host.ts` in the main process, `electron/compute.ts` in the utility process.

- **Port handoff.** `gladofficeDesktop.computePort(request)` asks the main process, which
  checks the sender as the IPC gate does (the main window, the app origin), starts the
  compute process if none runs, makes a `MessageChannelMain`, posts one end to the compute
  process and the other to the preload. `contextBridge` cannot carry a `MessagePort` (it
  arrives as an empty object; measured on Electron 45), so the preload hands the port to the
  page with `window.postMessage({ gladofficeComputePort: request }, location.origin, [port])`
  and the promise resolves once it is posted. `request` is the caller's own string, so a
  page and its frames asking at once each take their own port from the top window's
  `message` events. The preload rejects a non-string before asking for a port
  (`a bad compute request rejects without waiting for a port`). Each call of `computePort` gives a new port; a page keeps the one it got.
- **Calls.** On the port: `{ id, command, meta?, bytes? }` (`bytes` an `ArrayBuffer` or a
  view of one). **The page never puts a buffer in the transfer list:** Electron's
  `MessagePortMain` does not take Blink's transferred array buffers, and the whole message
  then arrives as `null`, so the call is never answered (measured on Electron 45.7; a
  message without transfers arrives whole). Structured clone copies the bytes into the
  message, as a transfer across processes would; the copy the page keeps is the only
  difference, and the page drops it when it stops holding the view. The compute process runs only `native_*` functions the addon exports (never
  `native_test_panic`); anything else answers `{ id, error }`. An answer is `{ id, bytes }`
  (an `ArrayBuffer` of exactly the answer's bytes) when the addon answers bytes, and
  `{ id, value }` otherwise (`native_caps`'s object,
  `native_ocr_release`'s nothing). Bytes cross the process boundary once each way, from
  the page to the compute process and back; the main process never sees them.
- **Why a port, measured (step 5b).** The port is the fastest way between the page and native
  code that Electron offers here: a `fetch` to a `protocol.handle` scheme in the main process
  costs 1.5–2.5× its round trip, the same forwarded to the compute process 3–3.5×, and
  `ipcRenderer.invoke` ties with it but runs the work in the main process. The port's cost is
  the copies of the bytes (about five in-page structured clones there and back), so a path
  gets faster by sending fewer bytes, not through another channel. A scheme handler would
  also see no sender frame, only the `Origin` header, and a native crash there would end the
  app. Numbers: [native-compute.md](native-compute.md), Other bytes paths, measured.
- **Caps.** `native_caps` travels unchanged as a value. Its `onnx.providers` already tells
  a native GPU (`cuda`, `directml`, `coreml`) apart from the native CPU (`cpu`, always last),
  so the page can later try WebGPU before the native CPU (owner decision 9, after step 10's
  GPU measurements) with no change to the probe or the port.
- **Cancel.** `{ cancel: id }` answers that call `{ id, error: "Cancelled." }` at once; its
  native work runs to its end (no native command can be stopped midway) and its answer is
  dropped, so a large result is never sent to a page that stopped waiting.
- **Progress.** The addon's `emit` in the compute process posts `{ event, payload }` on every
  open port (OCR's `native-ocr-progress` names its page's `job`, so other pages ignore it).
- **Crash.** When the compute process ends without being asked (a crash in a C library, an
  out-of-memory kill), every port to it closes and the page's port fires `close` (Chromium
  123 and later): the page rejects its calls in flight, which `withNativeFallback` turns into
  the WASM path, and asks for a new port on its next call; that request starts a new
  process. The main process counts the ends: after the third, `computePort` refuses for
  the rest of the session, so the next probe answers `null` and every feature stays on WASM.
- **Page reload.** When the main window starts loading a new page, the main process posts
  `{ type: "page-loading" }` to the compute process, which ends that page's sheets engines
  (`computePageLoading()`, the addon's `sheets_process::page_loading("main")`), as the Tauri
  shell did on its page-load event.
- **Quitting** ends the compute process with the app; that end is no crash.

Acceptance (Vitest, `electron/compute.test.ts`, fakes for the process and the ports):
`the compute process starts on the first port and each request gets its own port`,
`a crash fails nothing in the main process, and the next port starts a new process`,
`after three crashes no port is given`, `quitting is no crash`,
`a page reload is passed on to the compute process`,
`a call answers its bytes as an ArrayBuffer of exactly their length`,
`an answer that is not bytes travels as a value`,
`an unknown command, a test command and a malformed call are refused`,
`a rejected native call answers its error`,
`a cancelled call answers at once and its late answer is dropped`,
`progress goes to every open port and stops at a closed one`,
`a port that closes mid-call gets no answer`,
`a page reload ends its sheets engines`. In Electron (`e2e/desktop/compute.spec.ts`):
`the page gets a compute port, echoes bytes and reads the caps`,
`a call whose buffer is transferred is lost, so the page never transfers`,
`a crashed compute process closes the port and the next port works`.

## Page transport

`packages/platform/src/desktop.ts` (step 3) holds the page's one way to the app, Electron's
`gladofficeDesktop` or, in the mobile app only, Tauri's IPC (it counts only with the mobile
app's `__GLADOFFICE_MOBILE__` flag), chosen at run time by which one the page's window or its
top window has (`desktop-window.ts`, also read by the content frame and the connect policy). The page-facing API keeps its behaviour for every editor:

- `invoke(command, args?, body?)`: `body` is raw bytes, never JSON (`write_file`,
  `fetch_send`, `bridge_send`, `git_changes`, `git_commit`). Electron passes it beside the
  arguments; the mobile app's Tauri sends it as the request body with each argument in a
  header, URI-encoded, an object as JSON. Both reject with the app's own text (IPC calls, Answers), so
  callers compare it unchanged.
- `listen(event, listener)` hands the listener the payload (`close-requested`,
  `update-status`, `bridge-mail`, `open-files`, `window-maximized`); the mobile app sends no
  events.
- Native calls go through one function in `native-compute.ts` (`onPort`), so a
  later path for large bytes changes only it. The page asks for its port on the first native
  call with a request string of its own and takes the window message
  `{ gladofficeComputePort: request }` (from the top window in an editor frame); it never
  transfers a buffer. A port that closes (the compute process ended) rejects the calls in
  flight, and the next call asks for a new port.
- Window buttons: `windowCommand('minimize' | 'toggle_maximize' | 'close' | 'is_maximized')`
  calls `window_<name>`. The page knows it runs in the desktop app
  (`platform.app === 'desktop'`), so it registers no service worker and draws its own window
  buttons on Linux; on Windows and macOS the system's lie over the bar (desktop.md, Window
  frame). The bar drags the window through
  `app-region: drag` under `data-window-frame`, its controls `no-drag`, as the installed web
  app's title bar does.
- Agents: every agent's messages come as the `agent-message` event
  `{ agent, index, message }`; the page keeps those of the agent `agent_start` named (holding
  any that came before its answer), in `index` order, and stops listening at its
  `agent_exit`.
- The Tauri desktop's own commands (`font_file`, `linux_distro`, `openh264_*`) and
  `isTauriDesktop` were deleted in step 9 with the features they served.
- Renames: `tauri.ts` → `desktop.ts`, `tauri-agent-host.ts` → `desktop-agent-host.ts`,
  `tauri-git.ts` → `desktop-git.ts`, `tauri-folder.ts` → `desktop-folder.ts`; `isTauri` →
  `isDesktopApp`, `isTauriFrame` → `isDesktopFrame`, `tauriPickers` → `desktopPickers`,
  `tauriKeychain` → `desktopKeychain`, `tauriPlatformOptions` → `desktopPlatformOptions`,
  `tauriFrameOptions` → `desktopFrameOptions`, `tauriAgentHost` → `desktopAgentHost`,
  `tauriGitFolder` → `desktopGitFolder`. The mobile app's names (`isTauriMobile`) stay: it
  stays on Tauri.

Acceptance (`packages/platform/tests/desktop-transport.test.ts`, a fake `gladofficeDesktop`):
`Electron: a command goes with its arguments and raw body, and a refusal is the app's own
reason`, `Electron: an event's listener gets its payload`, `Electron: window buttons call the
window commands`, `Electron: an editor frame reaches the app through the top window`,
`Electron: native calls go on the compute port without a transfer, and progress comes on
it`, `Electron: a closed compute port rejects the calls in flight and the next call opens a
new one`, `Electron: an agent's messages come in order, those before agent_start's answer
included, and no other agent's`, `Tauri: a raw body sends each argument in a header`. Probe
(`e2e/desktop/probe.spec.ts`): `the page knows it is the desktop app: no service worker, its
window buttons, a command and an event through the platform`, `on Windows the system draws the
window buttons, and Maximize answers as one, which snap layouts need`.

## Security model

Tauri's capabilities become one gate in the main process, with the same intent: only the main
window's own page may call, only listed commands, only on granted paths.

- **Origins.** The app is served from `app://gladoffice/` and nothing else. Both schemes are
  registered before `ready` with `protocol.registerSchemesAsPrivileged`: `app` with
  `standard`, `secure`, `supportFetchAPI`, `corsEnabled`, `stream` and `codeCache`;
  `gladoffice-content` with `standard`, `secure`, `supportFetchAPI` and `stream`, never
  `bypassCSP`. The `app` handler serves files from the packaged `dist/` (inside the asar)
  and refuses any path outside it (normalised, no `..`, no symlink out, also for the file
  finally read: a folder's `index.html` or the app page), answering 404.
  The content origin is `gladoffice-content://localhost`, the address `content-frame.ts`
  already uses for the app; it serves only the page files named in `dist-usercontent/`'s
  `desktop-headers.json`, each with its own headers plus `frame-ancestors app://gladoffice`
  (the file, shared with the mobile app, names no ancestors), and 404 for anything else. A
  header file that cannot be read is read again on the next request. The content
  pages accept `app://gladoffice` as an app origin (`DESKTOP_APP_ORIGINS`).
- **Where the files come from.** Packaged: `dist/` and `dist-usercontent/` inside the app's
  asar. A development run (`bun run --filter @gladoffice/desktop electron:start`, not
  packaged): the repository's `dist/` and `dist-usercontent/`, or the folders named by
  `GLADOFFICE_DIST` and `GLADOFFICE_CONTENT_DIST`. In any run, `GLADOFFICE_USER_DATA` names
  the `userData` folder (the tests' temporary one). The addon and `gladoffice-engine` of a
  development run are this checkout's copies in `apps/desktop/electron/out/`, made by
  `electron:addon` (cargo's build, then a copy), or the addon `GLADOFFICE_ADDON` names;
  never the files in cargo's target folder, which worktrees share and whichever branch built
  last owns (2026-12-10: an addon without `fileDropped` ended the main process on a drop).
  The main process refuses at start an addon that lacks one of its own steps.
- **Headers.** Every `app://` response carries the web build's `_headers` policy as the
  desktop variant: the CSP (`BASE_CSP` with our sites, as `siteCsp` makes it today, `ipc:` and
  `http://ipc.localhost` removed, `frame-ancestors 'self'` added), `Cross-Origin-Opener-Policy:
same-origin`, `Cross-Origin-Embedder-Policy: require-corp`, `Cross-Origin-Resource-Policy:
same-origin`, `Referrer-Policy: no-referrer` and the web's `Permissions-Policy`.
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
- **Menu.** A packaged app has no application menu (the page has its own menus and shortcuts;
  Electron's default adds Reload and DevTools); macOS keeps the app and Edit menus, which its
  copy and paste shortcuts need. A development run keeps Electron's default menu.
- **Navigation.** `will-navigate`, `will-redirect` and `will-attach-webview` refuse anything
  but the app's origin; `setWindowOpenHandler` denies all but the presenter window, which may
  navigate nowhere (external links as above). The content
  origin's frames keep their sandbox without `allow-same-origin`
  ([architecture.md](architecture.md), Outside content).
- **Permissions.** `setPermissionRequestHandler` and `setPermissionCheckHandler` allow only
  the app's origin and only `clipboard-sanitized-write`, `fullscreen`, `local-fonts`,
  `display-capture` (it lets the app ask, and shares nothing by itself: Sharing the screen, below), `media` (microphone, for hum to score and recording; camera, for the picture of a recorded talk, decision 2026-12-31, and for the QR code tool, 2027-01-01), `midi` (keyboard input),
  `notifications` (a timer's end, once the user turned it on: [tools.md](tools.md), Timer)
  and `screen-wake-lock` (Present, a running timer). Test in `electron/policy.test.ts`:
  `only the app can use MIDI and even it cannot use system exclusive messages`.
  - **A menu's Paste reads the clipboard** (2026-12-24; `electron/menu-paste.ts`). The preload
    hears the person's own click (`isTrusted`) on an item whose `data-command` is in its list,
    in the page and in the editors' own frames, and tells the main process on a channel the
    page cannot reach; the next `clipboard-read` request within three seconds is then allowed,
    once, and only from the app's origin in the focused window. Every other read is denied, so
    `navigator.permissions` still says so.
  - Sheets: the ribbon's Paste and Paste Special count, and the grid's right-click menu, whose
    items our patch of `@univerjs/ui` gives their `data-command`.
  - Command search (2026-12-30): Run presses the command's control by script, so the preload
    hears the person's own Run instead, the click on a row's Run button or Shift+Enter in the
    field, and takes the row's command (`data-search-id`) by the same list. Choosing a row
    without Run only shows the control, which the person then clicks.
  - The threat: a script that got into the app's page could otherwise read, at any moment and
    unseen, what the person copied in another program, such as a password; now it gets nothing
    until the person clicks an item that looks to the preload like Paste, and then one read.
  - Acceptance (`menu-paste.test.ts`): `only the person's own click on a menu's Paste counts`,
    `Run on command search's Paste counts, by its button and by Shift+Enter in the field`,
    `one read for each click, soon after it, in the focused window of the app`, `a click counts
no more once another page loads`; E2E (`e2e/desktop/menu-paste.spec.ts`): `Design's menu
pastes what another program copied, and no script reads it`, `the Sheets grid's
right-click Paste pastes what another program copied`, `SVG Vector’s Edit › Paste places
the picture another program copied`, `Paste run from command search pastes what another
program copied`.
- **Sharing the screen** (decision 2026-12-31; `electron/screen-share.ts`). Electron has no picker
  for `getDisplayMedia`, so the main process asks: macOS 15 and later and Wayland show the system's
  own, elsewhere a menu in the window lists the screens and the open windows with their pictures.
  Nothing is shared without that choice, and none is remembered. On Wayland our
  menu shows too when the system gave more than one source. Windows gives the computer's sound with
  a whole screen; a window, macOS and Linux give the picture only.
  - While a whole screen chosen in our menu is recorded, `screen_pointer_start` and
    `screen_pointer_stop` note where the pointer is on it, ten times a second for at most ten
    minutes (video.md, 15). A page that has not just been given a screen gets nothing, nor does
    any on Wayland, where the pointer over other programs is not known.
  - Acceptance (`electron/screen-share.test.ts`): `the screen or window chosen is shared, and
closing the menu shares nothing`, `Wayland's own picker is not followed by ours`, `the pointer is
noted on the chosen screen only, and only after a choice`, `the notes end by themselves`. A page that loads ends them too.
- **No runtime requests of Electron's own.** Spelling: Windows and macOS use the system's
  checker (no download). On Linux Chromium fetches Hunspell dictionaries, from Google by
  default and even with the window's `spellcheck: false` (seen 2026-12-10): the download URL
  points at our own font site (`https://font0.gladoffice.com/dict/`), which hosts them
  (Spelling in the documents editor, below). No crash reporter upload; no remote debugging port in a release. The only
  outgoing requests stay those of [desktop-network.md](desktop-network.md) and AGENTS.md.
- **The guard behind them.** A session `webRequest` filter cancels, and logs once per host,
  any http(s) or WebSocket request to a site that is not our own (the https origins the CSP
  names), from Chromium itself, the app page or its workers. The in-app AI's requests go
  through the addon, not Chromium; electron-updater uses Chromium's network in a session of
  its own, guarded as Updates says. Another site is reached only while an embed the user
  added is previewed (security review P3-3, 2026-12-11), so a page bug that frames an embed
  without Preview, or an address slipped into a frame's `src`, is refused here and not only
  by page code (`EmbedPreview`, `policy.ts`). Chromium's error reports (the `NEL` and
  `Report-To` headers) pass no `webRequest` filter, so the app switches the features
  `NetworkErrorLogging` and `Reporting` off at start: a site behind Cloudflare, ours or a
  previewed embed's, would otherwise have it call a.nel.cloudflare.com. Acceptance
  (`e2e/desktop/no-third-party.spec.ts`): `the app idle on Home for 15 s makes no request to
a third party` (from Chromium's net log, refused requests included, which also says that
  reporting is off), `a request to a third party from the main process is
refused`, `a frame of another site loads only after a Preview the user pressed, and only
that site`; (`policy.test.ts`) `without a Preview no frame reaches another site`, `a
previewed iframe embed loads from its own site: its frame and what that frame asks for`,
  `a previewed snippet's page loads what it needs, but the app page frames no site`, `a
Preview starts only right after a press, and its end or a new page load refuses again`.
  - The filter sees requests only. A page's `<link rel="dns-prefetch">` has Chromium look the
    host up, which tells its name server that the file was opened (Electron 45; it connects
    for no `preconnect`), so whatever shows a file's own markup takes such links out
    (editors/code-text.md, Preview; viewers.md, E-book). Acceptance
    (`e2e/desktop/remote-references.spec.ts`): `a file’s references to other sites make no
connection and no name lookup`.
  - The page reports every Preview before its frame exists: `embed_previewed { frame }`
    (`frame`: the iframe embed's address; `null` for a snippet, which runs in the content
    origin's `embed` page), which answers the Preview's number; `embed_preview_ended { id }`
    names it when the embed goes back to the placeholder or its editor is closed (the
    editor's `pagehide`). `embed_previewed` is admitted only within 1 s of a press in the
    app window (a mouse button, Enter or Space, as the agents' guard counts one): a page
    bug cannot start a Preview on its own, though a script of the app's origin could report
    one right after any press (the renderer is trusted for consent; P3-1). A refused report
    shows the placeholder and its Preview button again. One Preview at a time: the last one
    reported wins, an older one's end changes nothing, and a new page load ends it. An
    embed previewed in an editor left open behind another tab keeps loading while the
    newer Preview lasts.
  - While none is previewed, no frame reaches another site: neither a sub-frame the app page
    makes nor a frame of another origin (a content frame; of the content pages only `embed`
    allows https at all).
  - While one is, a sub-frame the app page makes may load only the previewed iframe's origin
    (none for a snippet; a player whose frame redirects to another site is refused), and a
    frame of another origin (the embed itself, its own frames, the snippet's page) asks for
    what it needs.
- **Fuses** (`@electron/fuses`, set at packaging): `RunAsNode` off,
  `EnableNodeOptionsEnvironmentVariable` off, `EnableNodeCliInspectArguments` off,
  `EnableEmbeddedAsarIntegrityValidation` on, `OnlyLoadAppFromAsar` on,
  `EnableCookieEncryption` on, `GrantFileProtocolExtraPrivileges` off. Setting them breaks the
  signature Electron's arm64 macOS build comes with, and macOS ends such an app at its start, so
  the build signs it ad hoc again (`resetAdHocDarwinSignature`); a Developer ID signature
  replaces that one.
- **Drag and drop.** Chromium delivers dropped files as `File` objects on every system,
  Wayland included. `pathOf(file)` in the preload calls `webUtils.getPathForFile`; the main
  process grants that path, so a dropped file saves in place like an opened one. The page
  cannot forge it: a `File` it builds itself has no path, and the preload is the only way to
  the IPC. The page asks for the path as it imports a dropped file (`platform.files.fromFile`
  with the desktop's `handleOf`, `droppedFileHandle` in `packages/platform/src/desktop.ts`)
  and opens the file from that path, as a picked one; a `File` without a path opens as a copy
  that Save As places. Unit test: `packages/platform/tests/desktop.test.ts` ›
  `a dropped file opens from its path, granted first, and saves back in place`.

### IPC calls

What crosses `gladoffice:invoke`, so the page's transport (step 3) and the gate (step 4)
agree:

- **Arguments.** `invoke(command, args, body?)`. `args` is a plain object holding the
  command's named arguments as the page passes them to Tauri today, in camelCase
  (`{ path, offset, length }`, `{ suggestedName, currentPath, filters }`); a command
  without arguments takes `{}` or nothing. Bytes the Tauri call sent as the raw body, with
  their names percent-encoded in headers, go as `body`, a `Uint8Array`, and those names
  move into `args`: `write_file` `{ path }`, `git_changes` `{ path }`, `git_commit`
  `{ path, message }`, `bridge_send` `{}`, `fetch_send` `{ request }` with `request` the
  object itself, not its JSON. A command without bytes refuses a body. `agent_start` takes
  `{ entry }`: the agent's lines come as `agent-message` events.
- **Answers.** The value, with bytes as a `Uint8Array`. A refusal or failure rejects with
  its text, a plain string, as Tauri's `invoke` did (`'cancelled'`, `'not-found'`, the save
  refusals), never Electron's "Error invoking remote method" wrapper: the main process
  answers `{ ok }` or `{ error }` and the preload unwraps it.
- **Events.** One channel, `gladoffice:event`, `(name, payload)`, sent to the main window
  only: `window-maximized`, `close-requested`, `open-files`, `bridge-mail`,
  `agent-message`, `agent-permission-answered`, `update-status`, `phone-remote` (phone-remote.md),
  `publish-progress` (publish-site.md),
  `quickbar-open-recent` (the
  quick bar window has its own channel, `gladoffice:quickbar-event`: `quickbar-files`,
  `quickbar-shown`, `quickbar-toggle`: the shortcut while the bar has the focus).
- **The gate's checks, in order.** The sender is the main window and the calling frame's
  origin is `app://gladoffice` (the top frame or an editor frame; a content frame, and a
  sandboxed frame, whose origin is opaque, are refused); the command is in `COMMANDS`. The
  boundary is the origin, and the gate does not tell frames of the app's origin apart
  (security review P3-1, 2026-12-11; closed 2026-12-17): the preload runs in the top frame
  only, so an editor frame calls through `window.top` and every call arrives as the top
  frame's, and a same-origin frame reaches the shell's storage and functions anyway. A
  check for the top frame would refuse nothing, and putting the editor frames on an origin
  of their own would not make one real: the page editors and every viewer
  (`apps/web/src/page-editors.ts`) run in the shell's frame. What keeps outside content from
  this gate is the origin check, the app's CSP (no inline script) and Outside content
  (architecture.md); what an app-origin script still cannot do alone is start an agent the
  user has not allowed in this run or answer its permission question (native dialogs,
  `agent-guard.ts`). `args` has only the command's keys, each of its type and within its
  bound (a path at most 32,768 characters; every text, list and number bounded per argument; `read_file` without `max`
  reads at most 2 GiB); `body` is there exactly
  when the command takes bytes. Paths are not resolved here: the addon checks each against
  the grants, as the Tauri commands did. `updates_check`, `updates_install` and
  `updates_open_download` are the main process's, `updates_skip` the addon's (step 7); `native_*` go over the compute port
  (step 5), never through the gate.
- **The app's folders.** `config` and `data` are Electron's `userData`; `cache` is
  `<userData>/native-cache`; electron-updater keeps a download in its own cache folder
  (`~/.cache/gladoffice-updater` on Linux); Chromium's HTTP cache is
  `<userData>/Cache`. The addon protects `userData` from every grant, so no command reaches
  the app's own files.
- **Dialogs** are modal to the main window. `pick_open_files` and `pick_save_file` start
  where the addon's `dialogStart` says (desktop.md, Dialog start folder); the save
  dialog's file name is the suggested name only when `plainName` keeps it; what is picked
  goes to `filesPicked` (granted, remembered as the last folder). `pick_folder` starts at
  `folderDialogStart(currentPath)` when the page names a document, else where the system
  chooses, and its folder goes to `folderPicked` (granted, not remembered).
- **A dropped file.** `pathOf(file)` in the preload tells the main process the path on a
  channel of its own (`gladoffice:dropped`), which the page cannot reach, before it
  returns it; the addon grants it as a launch file is granted (`fileDropped`: an existing
  file or a document folder). Messages from one renderer keep their order, so the grant
  lands before the page's next call.
- **Launches.** The first instance's `process.argv`, a second launch's `argv` and `cwd`
  (`second-instance`) and macOS `open-file` go to the addon (`launchArgs`, `launchFiles`)
  and nowhere else: an argument only ever names a file to open. In a development run the
  script after Electron's own path is dropped first. A `file://` URI (the AppImage's desktop
  file hands over `%U`) becomes its path; any other URI names no file and opens nothing
  (Tests: `a launch's file URIs become paths`). A packaged app started with a
  Chromium or V8 debugging switch (`--remote-debugging-*`, `--inspect*`, `--js-flags`)
  exits before it opens a window.
- **Window state.** `window-state.json` in the config folder: `{ x, y, width, height,
maximized, fullScreen }`, the normal bounds, written whenever the window is asked to
  close. The position is used only when the window's top strip (its first 40 px, at least
  100 px of its width) lies on a display's work area; otherwise only the size, centred. A
  missing or broken file starts at 1280 × 820.
- **Close guard**, as `close_guard.rs` did: `close_guard_arm` arms it; while armed, the
  window's `close` is prevented, and the first one sends `close-requested` and starts a
  12 s fallback that destroys the window; `close_window_now` destroys it; a main-frame
  navigation disarms it and calls the addon's `pageLoading`. The page arms it in every
  desktop run. On `close-requested` the page first calls `close_guard_answered` (it is
  alive: the fallback stops, and a later close request is sent again), then asks about
  unsaved changes. A close an installer asks for (Updates) starts no fallback: a page that is
  only busy, as behind the print dialog, would lose its window without a question. Test
  (`window.test.ts`): `an installer's ask never closes a page that does not answer, the user's own
close still does`.
- **A page whose process died** (a crash, or the system ending it for want of memory). The
  page draws the window's title bar and buttons, so its window could neither be used nor
  closed. The main process makes the resets of a navigation at once, so files opened meanwhile
  wait for the next page (`LaunchQueue`), drops the fallback of a close the dead page was
  asked about, and loads the page again, which brings the tabs back with their recovery
  copies. After two such restarts within ten minutes (`page-restarts.ts`) the app's own
  dialog asks: Try again (also Escape) loads it once more and counts anew, Close ends the
  window, which holds nothing back.
- **Unsaved changes on close** (owner decision, 2026-12-11). Closing the window however it is
  asked for (its Close button, Alt+F4, the system's button, quitting the app, the last
  window) asks first, like Word: each tab with unsaved changes, one after another, asks the
  question its own close asks ("Save your changes?", "“{name}” has changes that haven’t
  been saved to a file.", Save, Discard changes, Cancel, as shell.md has a tab's close ask;
  no new strings). A tab with a running action (a recording, an export) asks the question its
  own close asks too (shell.md, Long actions). Save runs the tab's normal save (Save As for a
  document without a file);
  Discard changes closes the tab and drops its recovery copy, so it does not come back at
  the next start; Cancel, or a save that fails or is cancelled, keeps the window open
  (tabs already handled stay closed). Once every unsaved tab is closed the session is
  stored and the window waits for pending git versions (at most 10 s) and closes. Update
  now quits the app the same way, so it asks too; after Cancel the verified update installs
  at the next quit. A held close restores and focuses a minimised window, so its question is
  seen; a tab whose save is running is asked once the save ends; a question that cannot be
  loaded closes the window, and the recovery copies bring the changes back at the next start
  (Tests: `Update now with an unsaved tab asks first: Cancel keeps the app, Discard changes
installs`; `a question that cannot be asked closes the window, whose recovery copies keep
the changes`).
- **A save that never ends** (review of the Electron app, 2026-12-12). A save that has been
  working for 10 s without ending, the tab's own or the Save chosen in the question, would
  hold the close for good, so the window asks instead ("“{name}” has not finished saving.
  If you close the window now, changes since its last recovery copy can be lost.", Close
  anyway, Cancel; the one new string, English until the translators' next batch). Close
  anyway leaves that save unfinished and goes on to the next unsaved tab; Cancel keeps the
  window, and a save that ends later does not close its tab. A save that ends while the
  question shows takes it back. The time counts only while the user is not choosing: no
  dialog of the app is open and the window has the focus (a native file picker takes it).
  Once the close is decided, a further close request asks nothing until the window is gone
  or the close fails. A pending git version already waits at most 10 s. Tests
  (`apps/web/tests/close-window.test.ts`): `a save that never ends asks before the window
closes: Close anyway closes, Cancel keeps it`, `a save that ends while the question shows
takes it back and the window closes`, `the time counts only while the user is not choosing:
a question or a native picker`; (`packages/platform/tests/desktop-close.test.ts`): `a close
asked for while the window waits for a pending version asks nothing more`.
- **Agent confirmation** (step 6). The addon's `confirm({ title, message, allow, cancel })`
  is `dialog.showMessageBox` on the main window with those two buttons, Cancel the default
  and the Escape answer; only Allow answers true.
- **Held commands** (security review, 2026-12-11; `electron/agent-guard.ts`). `fetch_send`,
  `agent_start` and `agent_send` are served by the main process, which applies Work fully
  offline (desktop.md, Offline mode), the user's Allow for a request to this computer
  (desktop-network.md, Requests to this computer; `fetch_cancel` too, for a request still
  waiting for that answer) and an agent's first start in a run (ai-acp.md) before it calls
  the addon's function of that name. It sees a permission question in the agent's
  `agent-message` events on their way to the page and asks it in its own native dialog
  (owner decision, 2026-12-12; the same `dialog.showMessageBox` as the agent confirmation,
  one button per option of the agent's, its first `reject_once` or `reject_always` option
  or an added Cancel the default and the Escape answer), sends the agent that answer
  itself, then sends the page `agent-permission-answered`; `agent_send` drops every answer
  of the page's to a permission question (ai-acp.md, Permissions need the user). These
  native dialogs (permissions, requests to this computer, agent starts) open one at a
  time, in the order they were asked. The user's input in the window (a click, tap, Enter
  or Space) only decides when a refused address on this computer may be asked again; no
  permission depends on it. Turning Work fully offline on stops the agents it started.
- **Publishing a website** (`publish_*`; `electron/publish.ts`, publish-site.md, 3): the main
  process asks in the app's native dialog before each publish and alone talks to Cloudflare or GitHub, in a
  session whose guard lets out nothing else (`publishMayReach`). The articles of a published website
  (`content_*`; `electron/content.ts`, site-content.md, 7) go through the same session: the page reads without
  a question, and a person agrees to the first save to each repository. Signing in with GitHub or
  Cloudflare (`sign_in_*`; `electron/sign-in.ts`, publish-sign-in.md, 4) is the main process's too: the
  page gets the code to type in and a name, never a token. The page's `keychain_*` commands
  take the AI entry alone, so they never read a token of Publish.
- **Downloads.** Chromium saves only the page's own downloads (`blob:app://gladoffice/…`,
  `downloadFile`); any other download, from an embed or a content frame, is cancelled
  (`will-download`). Test: `only the app's own downloads are saved` (`policy.test.ts`).

### The quick bar window

The quick bar (desktop.md, Quick bar; `electron/quickbar.ts`) is a second `BrowserWindow` on
`app://gladoffice/?quickbar`, with the main window's web preferences (sandbox, context
isolation, no Node) and the default session, so every rule above (origins, headers, the
request guard, navigation, permissions, downloads) holds for it too. It is the shell's page:
`main.ts` sees `?quickbar` before the shell starts and loads the bar instead. A page of its own
would be a second build entry, which splits the shell's chunks and put the shell's initial
JavaScript over its 150 KB (2026-12-15). It is made on first use
and hidden by Esc; when the main window closes it is destroyed with it, so the app quits as
before, and when the app runs for the bar alone, closing the bar quits it.

- **Its own preload, its own channel.** `quickbar-preload.ts` exposes `gladofficeQuickBar`
  only: `call(command, args, body?)` on `gladoffice:quickbar`, `on(event, listener)` and
  `add(files)`. It has no `gladofficeDesktop`, so the platform in the bar's page and in the
  editors it converts with is the web one (`appIpc` finds no app IPC): they reach no addon
  command, and native compute is not used there (the WASM path, as in a browser). The main
  process answers a quick bar call only from the bar's own web contents, its top frame, at
  `app://gladoffice`; a call from the main window on that channel, and a quick bar call on
  `gladoffice:invoke`, are refused.
- **Calls** (each checked as the gate checks: exact keys, types, bounds; `QUICKBAR_COMMANDS`):
  `files` (the given files' numbers, names and sizes; a path keeps its number while the app
  runs, so a list replaced during a conversion never turns a number into another file),
  `read { index }` (a given file's bytes, at most
  2 GiB), `pick { extensions }` (the system's picker, modal to the bar, filtered to those
  extensions or to none; the picked files replace the list), `write { index, name }` with the
  result's bytes (beside given file `index`, or in Downloads for `null`; `name` a conversion's
  kind of name: at most 255 characters with an extension, no separator, no `:` (a Windows
  stream), not hidden, no Windows device name, no trailing dot or space, and an extension
  some target of the conversion table has, so never a program or a link that a click runs or
  follows; written with `wx` under the
  first free name, answered with the result's number), `open_source { index }`,
  `open_result { id }`, `reveal_result { id }`, `open_recent { id }` (sent to the main page as
  `quickbar-open-recent`, which opens it as Home does; a page still loading asks for it once with
  `quickbar_recent`), `open_file` (the system's open picker,
  then the picked files open in the main window), `open_app`, `clear` and `hide`. Opening a
  path goes through the addon's `launchFiles`, as a launch does (granted, then delivered or
  queued); a main window that does not exist yet is made first.
- **What the page can name.** Only files the user gave the bar: a launch's paths (`--quickbar`,
  existing regular files, resolved against the launch's folder), a picker's, or a dropped or
  pasted `File`'s path (`webUtils.getPathForFile` in the preload; a `File` the page made has
  none, and the preload takes only a real array of real `File`s, so `add` cannot be fed a
  path). Each is kept by its real path (a link followed once, when given; the system's own
  resolution first, which on Windows gives a name its case on disk and the long form of an 8.3
  short name) and refused inside the app's own folders (its data folder, its resources), letter
  case folded on Windows and macOS (`paths.ts`). The page names files and results by
  number and never sends a path; a result's folder is its source's. Clear app data makes the bar
  forget every file and result (and closes it).
- **Early launches.** A second launch that arrives while the first is still starting (Explorer
  starts one per selected file) waits and is handled once the app is up; a macOS `open-file`
  before `ready` and a `--quickbar` launch are both honoured.
- **Launch.** `--quickbar` on the command line (the first instance's or a second launch's)
  hands the files after it to the bar and nothing to the addon's `launchArgs`; a first
  instance started so opens no main window. Linux: `app.commandLine.appendSwitch('enable-features',
'GlobalShortcutsPortal')` before `ready`, so a Wayland session registers the shortcut through
  the desktop portal.
- **Shortcut.** `globalShortcut.register` with the setting (`quickbar.json`: `{ shortcut }`,
  an accelerator or `null` for off); `quickbar_settings` and `quickbar_set_shortcut { shortcut }`
  (main window, app origin) read and change it; a shortcut the system refuses is kept as the
  setting (the next start tries again) and answered `registered: false`. Accelerators are
  checked (`validShortcut`: one or more of `Control`, `Alt`, `Shift`, `Command` (macOS only)
  with one key, `A`–`Z`, `0`–`9`, `Space` or `F1`–`F12`, and at least one modifier other than
  Shift) before `register`, which throws on text it cannot read. Unregistered at `will-quit`.

Acceptance (Vitest, `apps/desktop/electron/quickbar.test.ts`): the tests listed in desktop.md,
Quick bar and file manager menus; (`gate.test.ts`) `the commands are the addon's exports and
Electron's own` covers `quickbar_settings` and `quickbar_set_shortcut`.

Acceptance (Vitest, `apps/desktop/electron/*.test.ts`): `an unknown command is refused`,
`a frame of another origin is refused`, `every app-origin call is served alike: the origin is
the boundary`, `unknown keys, wrong types and oversized values are refused`, `a body is refused
where no bytes are taken and required where they are`, `the commands are the addon's
exports and Electron's own`, `every close request waits for the page's pending version`,
`a remembered position is used only on a visible display`, `a launch's arguments only name
files`, `a packaged app refuses debugging switches`.

## Spelling in the documents editor

Owner decision 8 (step 12): the desktop Docs editor gets back upstream's spelling, checked
by Electron's spellchecker; the web app keeps the browser's own (Shift+right-click shows its
menu; there is no page API for more).

- **Checker.** The preload's `spelling(word)` answers synchronously through `webFrame`: `null`
  for a word the checker accepts (or a word over 100 characters), else Chromium's
  suggestions, an empty list when it has none. macOS uses the system's checker.
  Windows does too for the languages it has proofing for, but `webFrame` does not see that
  checker (electron issue 28684, closed as not planned): it accepts every word, or, with a
  second language that Hunspell checks, refuses correct words of the first. So on Windows the
  page draws no line of its own, and the only one is Chromium's, in the editor with the focus.
  Known limits there: text boxes never have a line, headers and footers only while they are
  edited; with only system-checked languages the menu's suggestions and Add to Dictionary never
  show, nor with two or more languages: with English and a Hunspell German, `parcel` was offered
  as `Marcel` (`spell.spec.ts` on Windows, 2026-12-26; Tests: `on Windows two languages offer no
corrections, as they came for a right word`).
  Linux uses Chromium's Hunspell dictionaries from our own font site (Linux dictionaries,
  below): the language in use (at first the app language's, Chromium's own choice) is held
  until the no-network switch is read and the request guard is on (`resume()`), then
  downloaded once into the profile, and every tab checks again when it is ready
  (`spellcheck-dictionary-initialized` sends `spelling-changed`); until then every word is
  accepted and nothing is marked, in the other languages in use either. A language whose
  dictionary cannot arrive (offline, the no-network switch) is dropped for this run when
  another is left (`spellcheck-dictionary-download-failure`), and tried again at the next
  start. Every session Chromium makes starts loading the
  app language's Hunspell dictionary at once, and on Linux downloads it (seen 2026-12-13): the
  default session is set up first thing when the app is ready, and the sessions that show no
  page (offline downloads, updates) get no spelling language at all
  (`a session that shows no page loads no dictionary`).
- **Commands** (`electron/spell.ts`, served by the main process; an editor frame may call
  them): `spell_languages` answers `{ active, available, words }`, the first two empty on
  macOS (whose checker picks the language itself and ignores the setter); `words` are the
  user's added words, which `webFrame.isWordMisspelled` goes on refusing (seen 2026-12-23,
  Electron 45.7.0), so the page accepts them itself, in every tab and after a restart;
  `spell_set_languages { languages }` (at most 32 codes) keeps only available ones, sets them
  when any is left and answers the languages, and sets nothing on macOS.
  The choice is kept in `spelling.json` in the config folder. Clear all data deletes it as its last
  step, after removing the added words and setting the app's language again. Each
  start sets it again, or without one the language in use: the sessions without spelling save
  their empty list in the same profile and, with it, that spelling is off, and Electron then
  restores the app's language but not the switch, so a chosen language was gone and nothing was
  marked (seen 2026-12-23);
  `spell_add_word { word }` adds the trimmed word (1 to 100 characters) to the session's
  dictionary. The dictionary download URL is our own site on every system: Windows also
  falls back to a Hunspell download for a language the system has no proofing for, from the
  same files.
- **Red lines.** The page draws its own wavy underline (`docs-spelling`, the CSS Custom
  Highlight API: no DOM, saved file or layout change) under misspelled words in the page's
  text: the body, headers, footers and text boxes (whose own editors turn the browser's
  spelling off, not ours). Only the body's blocks within a screen of the visible part are
  read, found by halving the page's children (a table taller than that is entered row by
  row); the text beside the body is read whole. A block's inline runs are read as one text,
  so a word split by formatting is one word. Words come from `Intl.Segmenter`; each distinct
  word is asked once, until a word is added or the languages change; the word at the caret is
  left alone while it is typed; at most 2,000 words are marked. Chromium marks the words of an
  editor with the focus too, and does not take its line back when a language is added: while
  ours are drawn its line is hidden (`::spelling-error` under `[data-own-spelling]`), so no word
  has two (seen 2026-12-23 in the packaged app; under Playwright Chromium draws none, so only a
  run with real input shows it). On Windows ours are not drawn and Chromium's stays (Checker). The lines follow Review ›
  Spelling and the large-document switch, and redraw 120 ms after an edit, a scroll, a
  resize or a caret move. UI labels (`[spellcheck="false"]` other than an editor,
  `[aria-hidden="true"]`) are skipped.
- **Menu.** Right-clicking a marked word that an open editor holds (the body, a header or
  footer being edited, a text box), or the menu key with the caret in one, puts at the top
  of the context menu up to five suggestions (bold), "No Suggestions" (greyed) when there are
  none, Add to Dictionary, and Spelling Language with the available languages (the active
  ones ticked; shown only when there are any). On Windows, where the page may find no word
  misspelled (Checker), Spelling Language closes the menu of any other place in the body too, while
  spelling is on: otherwise the languages could never be changed (Tests: `on Windows the languages
are offered on a right word too, while spelling is on`; E2E `on Windows the languages can be
changed on a right word`). A suggestion replaces the word in that editor
  as its own undo step (typing beside it never joins it), only while the word is still
  there. These entries check their own
  editor, so they also work in a header, footer or text box.
- **Linux dictionaries.** `tools/spell-dicts.mjs` takes Chromium's `hunspell_dictionaries` at
  the commit whose `.bdic` versions Electron's Chromium asks for (`DICTIONARIES_COMMIT`;
  change it with the Electron version), writes each language's newest `.bdic` (47 languages,
  the test language `xx-XX` left out) under the lower-case name Electron asks for
  (`de-de-3-0.bdic`, checked 2026-12-15 with Electron 45.7.0), and puts the repository's
  `.dic`, `.aff` and `.dic_delta` files, READMEs and licence files beside them in `source/`
  (most dictionaries are GPL, LGPL or MPL: their sources are served with them). The folder,
  `packages/fonts/dict/`, is the packed group `dict` (architecture.md, Large files outside
  git), optional (published; the push tier's web build does not fetch it); the build copies it into the first font site's
  `dict/` (`dist-font/dict/`), and `check-web-build` checks the copies against their pins. The
  licences are on the Licences & credits page (the web notices' Spelling dictionaries
  section) and in NOTICE.md. The dictionaries are not in offline mode's pinned list: Chromium
  keeps a downloaded one in the profile.

Acceptance: `electron/spell.test.ts` (`Linux offers and sets the languages our own dictionaries serve, keeping the one in use`,
`Hunspell dictionaries come from our own site only, on Windows as on Linux`, `macOS offers
no language menu, as its checker picks the language itself`, `only available spelling
languages are set`, `the chosen languages come back at the next start, whatever Chromium
kept`, `spelling is turned on again at each start, though no language was ever chosen`,
`a language whose dictionary cannot be downloaded is dropped until the next start`, `Clear all
data forgets the added words and goes back to the app's language`,
`Add to Dictionary adds the trimmed word`, `a word added or a language
set tells every open tab to check again`: the main process sends `spelling-changed`, and each
tab clears its cached answers and draws again),
`apps/docs/tests/desktop-spelling.test.ts` (`misspelled words in body, header and text box
text get the spelling highlight`, `the word at the caret is not marked while it is typed`,
`only blocks near the window are read`, `no spelling marks without the desktop checker`, `a suggestion replaces the word as one
undoable edit`, `a word added to the dictionary loses its line, though the checker still
refuses it`, `our lines replace Chromium's, but on Windows only Chromium's shows`, `the spelling entries lead the context menu with Add to Dictionary and the
languages`), `e2e/desktop/spell.spec.ts` (`spelling on Linux: the commands offer the hosted
languages and set one`, `a misspelled word gets a red line and a suggestion, with a dictionary
from our own site only`, `a language whose dictionary cannot arrive leaves the others
checking`, `Clear all data forgets the added words and the chosen languages`, `a restart marks
words though no language was ever chosen`, `a second spelling language checks too, and both work offline once
downloaded`: the published dictionaries, the painted line and Chromium's net log), `tools/tests/spell-dicts.test.mjs` (`each language's newest
dictionary is served, without the test language`), `tools/tests/check-web-build-packs.test.mjs`
(`the spelling dictionaries are checked on the first font site`), the web notices' test
(`the spelling dictionaries' licences are listed with their sources`).

## Loading code under the app scheme

Lessons from the Linux webview (2026-12-10: the image editor's format worker failed under
`tauri://`, and the failure was taken for a new release). The `app` handler answers so that
lazy chunks, workers and WASM load as they do from the web host:

- **Every response, not only the page.** The headers above go on scripts, worker scripts,
  their lazy chunks, WASM and media too: a module worker started by an isolated page needs a
  compatible `Cross-Origin-Embedder-Policy` and `Cross-Origin-Resource-Policy` on its own
  script and on every module it imports, or it fails to start.
- **Types by extension, as the web host.** `text/javascript` for `.js` and `.mjs`,
  `application/wasm` for `.wasm` (streaming compile needs it), `text/css`, and the rest from
  one table, `contentType` in `apps/web/config/static-headers.ts`, which the local static
  server (`tools/serve-static.mjs`) uses too; an extension it does not list is
  `application/octet-stream`. A module script with another type is refused.
- **Inline scripts by hash.** An HTML response's CSP adds the `sha256-` hash of each inline
  `<script>` in that file (the theme script in `index.html`), as Tauri did for its pages; no
  `'unsafe-inline'`.
- **Paths as the web host.** `/` and a folder answer its `index.html`; a path without an
  extension that names nothing answers `index.html` (the single-page fallback); a host other
  than `gladoffice` is a 404. `_redirects` is not read: the app opens its routes by hash.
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

Owner decision, 2026-12-10: the app ships **Electron's default
build**, whose Chromium decodes H.264 and AAC in `<video>` and WebCodecs on every system, so
an H.264 clip imports and plays everywhere, without GStreamer.

**Export stays as decided before** (design-animation.md, Encoding): the system's encoders
through WebCodecs, and the bundled fdk-aac-free AAC path is kept. Whether Chromium in Electron
encodes H.264 on Linux (its built-in OpenH264, or a hardware encoder) is measured in step 1
(`VideoEncoder.isConfigSupported` for `avc1`, `AudioEncoder` for `mp4a`, on all three
systems):

- it can (it does, step 1 probe): **OpenH264 from Cisco is deleted** (the switch, its
  download, the Tauri crate's `openh264/`, `apps/desktop/openh264/`, its Licences section
  and strings), done in step 9;
- it cannot: the Cisco opt-in moves to the addon unchanged, Linux only, as specced in
  desktop.md (OpenH264 from Cisco).

**Licensing note.** Shipping a binary with H.264 and AAC decoders can need patent licences
(the AVC and AAC pools), whoever compiled them; Chrome, VS Code and other Electron apps ship
them. Cisco's OpenH264 licence covers only Cisco's own binary, never Chromium's build of
OpenH264.

## Updates

Owner decisions, 2026-12-10. The packages and `latest.json` stay on **GitHub Releases**
(`https://github.com/gladoffice/gladoffice/releases`); GitHub is the one exception to "our own
domain" for this request, and AGENTS.md says so.

- **Which packages update in the app.** The AppImage and the Windows NSIS installer; the macOS
  app only once it is signed (decision 2026-12-27). A `.deb` with our apt source (apt updates it) and the Microsoft Store
  package (the Store updates it) have **no in-app updater**: no check, no first-run question,
  and Updates & storage says who updates them, as today; **Check for updates** there makes no
  request either (`updatesSystemManaged`). A `.deb` without our apt source, an
  `.rpm` and the unsigned macOS app get a notice with **Download** (the release page in the browser).
- **Download and install: electron-updater** with its generic provider pointed at one
  GitHub release (Which release, below), in the main process (a runtime dependency; owner
  OK, 2026-12-10), run by `electron/updates.ts`. The download
  follows the setting: the main process starts it when the policy says Install (Check and
  install automatically, on an AppImage or NSIS install) or on **Update now**, never for a
  package the app does not install itself, so electron-updater's own `autoDownload` stays
  off, as does `autoInstallOnAppQuit`: nothing installs without the check below.
- **Which release.** A `v*` release may carry only the web app, and one system's packages
  may come in a later release than another's (the release order: web
  first, then Linux and Windows, then macOS). So the app takes neither GitHub's newest
  entry (electron-updater's GitHub provider takes the newest `alpha` entry for an Alpha
  app, whatever it holds) nor GitHub's "latest": it reads the releases feed
  (`https://github.com/gladoffice/gladoffice/releases.atom`, newest first, the last ten
  releases) and asks, tag by tag (`v*` tags of this copy's channel or a steadier one, the
  GitHub provider's rule: a stable copy takes stable releases, a beta one beta or stable, an
  alpha one alpha, beta or stable), whether
  `releases/download/<tag>/<feed>` exists (`HEAD`), the feed being this system's
  (`latest-linux.yml` for the AppImage, `latest.yml` for Windows; for
  macOS, which has no feed, the `.dmg` itself, whose release's version is the answer, without
  electron-updater). The first release that has it goes to electron-updater's generic provider as
  `https://github.com/gladoffice/gladoffice/releases/download/<tag>/`, which reads that feed
  and downloads the package beside it (`useMultipleRangeRequest: false`, as GitHub serves
  assets); a feed whose version is not its release's fails the check, and the addon decides,
  as before, whether its version is newer. A `.deb`'s **Download** opens that release's
  `.deb` (`releases/download/v<version>/GladOffice-linux-amd64.deb`), not GitHub's latest. A web-only release and a release of another system are passed over (build files
  are releases of `gladoffice/assets`, not of this repository); when none of the ten has the feed, the check finds nothing
  (Current); a failed request other than a 404 fails the check (`releaseWithFeed`).
- **Our own signature check.** Every update package carries a minisign signature made with
  the updater key (a `.minisig` asset beside it, written by `scripts/release-assets.mjs`
  with the key from the secrets `DESKTOP_UPDATE_KEY` and `DESKTOP_UPDATE_KEY_PASSWORD`: the
  minisign key Tauri's updater used, under neutral names since 2026-12-14; prehashed, as
  minisign signs by default). Its trusted comment names the release's version (`version:<version>`, from
  `apps/desktop/package.json`), so an older signed package offered as a newer version is
  refused, and the package's file name (`file:<name>`), which must be the release asset of
  the installed package (`release-assets.json`: the AppImage's for an AppImage, the Windows
  installer's for an NSIS install), whatever name the feed gave the download: another signed
  package of the same version (the Windows installer or the `.deb` for an AppImage) is refused
  too. After electron-updater's download, the main process fetches
  `<package URL>.minisig` and the addon checks the downloaded file against the public key
  compiled into it and the version the feed offered (`updatesVerify`, `minisign-verify`);
  only a valid signature leads to an install. A signature left from an earlier run is deleted
  before the new one is fetched. A missing or bad signature deletes the checked file, the download it was copied from and its signature, logs it, shows
  the failure in the dialog and never installs. electron-updater's own SHA-512 check stays
  as a second check. A development run (not packaged) takes another public key from
  `GLADOFFICE_UPDATE_PUBLIC_KEY`, for the end-to-end test; a packaged app never does.
- **When it installs.** Check and install automatically: the verified update waits (status
  Ready) and installs when the app quits normally. **Update now**: the app quits at once,
  through the close guard (unsaved changes are asked about), installs and starts the new
  version; a quit the user cancels installs nothing until the app does quit. A new download
  takes back the install an earlier verified one had, until it is verified itself. The
  installed version performs the next update, so a fix here first helps the update after it.
- **Windows: the installer shows its window.** electron-builder's installer removes the old
  version before it unpacks the new one, so for a while no version is installed. Run
  silently (`/S`) at quit, nothing says so and Windows shuts down in the middle, which leaves
  a person without the app. So the app starts it with `--updated` and never `/S`: the small
  "Installing, please wait..." window of a first install shows, and it holds Windows back from
  shutting down until the new version is in place. electron-builder opens the app after every
  install with a window; the hook at the end of `customInstall`
  (`windows/file-associations.nsh`) ends an update installed at closing before that, so only
  Update now (`--force-run`) opens it.
- **An installer over the open app** (2026-12-24). electron-builder's installer and uninstaller end
  every process running from the installation folder (`Stop-Process`), unsaved work and all: run
  by hand after one OK, silently or for an update without a word. An update started as the app
  quits meets this too, when the user opens GladOffice again before the installer has begun. The
  recovery copies then hold the work up to the last capture only (three seconds after the last
  input, every 15 seconds while typing goes on). So the hook `customCheckAppRunning`
  (`windows/file-associations.nsh`) stands in its place, in both programs, and ends nothing. The
  app runs while Windows refuses to open its program file for writing. By hand, electron-builder's
  own question comes first (OK or Cancel). Then the installer starts
  `gladoffice.exe --close-for-installer`, which hands the running app the wish and ends: the app
  quits as its user quits it (Unsaved changes on close), but a page that never answers keeps its
  window (Close guard). After 15 seconds, longer than the app waits for a pending git version, an
  app still open gets electron-builder's box: GladOffice
  cannot be closed, Retry (asks the app again) or Cancel (the installer ends with exit code 1,
  before it changed anything). So Cancel in the app's own question stops the installation, and a
  longer look at it only needs Retry. A silent run (`/S`) shows no box and ends with exit code 1. An
  update first gives the app that started it 15 seconds to end; one opened again and closed so is
  opened again after the update. An app closed for an installer does not start a waiting update of
  its own at that quit (`Updates.giveWay`); kept open instead, it installs the update when the user
  next closes it, as it says. No GladOffice running, the start ends at once.
- **Linux: one rename replaces the AppImage.** electron-updater deletes the installed file,
  then moves the new one out of the cache, often from another disk: a full disk or a power cut
  in between leaves no app. So for an AppImage electron-updater only downloads, and
  `electron/appimage.ts` installs. The download is copied beside the installed file
  (`.<its name>.<user id>.update`, as two accounts may share one AppImage), written to the disk, and given the installed file's mode; the signature check reads that copy, the file that is installed. When the app
  quits, one rename puts it in the installed file's place, under the name the user gave it, and
  Update now starts it (the old version, if the rename failed), unpacked by its runtime
  (`APPIMAGE_EXTRACT_AND_RUN`) when the old one ran so, as without FUSE. The rename replaces
  only the file the app started from, known by its device and inode: one the user deleted,
  moved or replaced meanwhile is left as it is and the copy is deleted. A copy left by a run that did
  not quit normally is deleted at the next start. The download itself stays in the cache until that
  quit, so the next check copies it again and downloads nothing (electron-updater compares its
  SHA-512 with the feed's): a computer shut down with the app open would else download the
  whole package again every day. The quit deletes the cache folder, whether the rename
  succeeded or not, and a copy that fails deletes the download. A check that finds nothing newer
  deletes a download still in the cache, as after the user installed that version by hand (`a
download left in the cache goes once a check finds nothing newer than the app`). A package cleaned away while it waited, on
  Windows too, is downloaded again by Update now.
- **An AppImage that cannot be replaced.** Before the download and on Update now the app looks
  whether its folder takes a new file, whether the file is still the one the app started from,
  whether the folder is sticky and both belong to another account (the rename would be refused),
  and whether the disks have room for the download and its copy, each as large as the installed
  file, less what the cache already holds of a download. When one of these says no, or the copy fails, nothing quits and nothing is installed. A
  version whose copy or rename at quit failed is noted in the updater's cache folder
  (`not-installed`) and not downloaded again; a newer version is tried anew. In each case the
  status becomes `available` with the action `download`, and the notice and the dialog say
  "GladOffice {version} is available. GladOffice cannot replace its own file here, so download
  the new version." with **Download**, the release page.
- **Policy kept in Rust.** `updates.rs`'s setting file, which package does what, semver and
  the daily cadence (ten seconds after start when a day has passed, then hourly looking
  whether one has) stay; `tauri-plugin-updater` goes. The main process asks the addon
  `updatesDue` before its own check, tells it what a check found (`updatesFound`, which
  answers the status the page gets) and each later status (`updatesStatus`), and opens
  `updatesDownloadUrl` in the browser for `updates_open_download`. `GLADOFFICE_UPDATE_URL`
  names a local feed for tests (electron-updater's generic provider), with the same
  signature check, in a development run only; a packaged app ignores it.
- **Which package this is.** A packaged Windows app is the NSIS install (the core tells a Store install from its
  app package); a packaged Linux app whose electron-builder `package-type` file says `deb` or `rpm` is
  that package; one without that file is an AppImage when its runtime's `APPIMAGE` is set and the
  app runs from inside its `APPDIR` (GladOffice opened by another program's AppImage inherits
  both variables, whose file must never be replaced); a packaged macOS app is `dmg`; anything else, a development run included, is `other` and never checks by
  itself.
- **No request before an answer.** Until the user has answered the first-run question, the
  app makes no update request, automatic or otherwise; **Check for updates** in Updates &
  storage counts as the user's own request and works at any time. Before the answer such a
  check only offers what it finds (as Ask me): nothing downloads by itself.
- **The request guard.** electron-updater uses a session of its own (`electron-updater`);
  the main process guards it too and lets it reach only `github.com` and the host GitHub
  redirects release downloads to (`release-assets.githubusercontent.com`, checked
  2026-12-11), or the `GLADOFFICE_UPDATE_URL` feed's origin, and only while a check or
  download the policy allows is running. Every other request on it is refused.

### First run

After Home shows on the first start of an AppImage, NSIS or macOS install, the app asks once
(`UpdateSettingPrompt.svelte`, a shell dialog):

> **How should GladOffice update?**
>
> ◉ Check and install automatically (recommended)
> ○ Ask me when there is a new version
> ○ Don't check
>
> You can change this later in Download & storage › Updates.
>
> [OK]

- The first choice is preselected. **OK** saves the choice (`updates.json`, `answered: true`).
- Closing the dialog any other way (Escape, the close button, closing the app) leaves the
  question unanswered: no request, and the question shows again at the next start.
- The three choices are the existing setting's (`auto`, `notify`, `off`); the Updates & storage
  dialog keeps them unchanged, and choosing there (or importing settings that hold it) also
  counts as an answer: once answered, the question no longer shows, in this run either.
- Every package that checks by itself asks: the AppImage, NSIS, macOS, a `.deb` without our
  apt source, an `.rpm` and a build of unknown kind. A `.deb` with our apt source, a Flatpak and
  the Store package never ask (they never check).
- "After Home shows" means Home is the view in front: when a launch file opens first, the
  question waits until Home is in front. It shows at most once a run.
- The page reads `answered` from `updates_get` (beside `mode` and `package`); `updates_set_mode`
  saves the mode and `answered: true`. The page reaches the app only through
  `apps/web/src/lib/desktop-updates.ts` over the platform's `appCommand` and `onUpdateStatus`,
  so the transport (step 3) changes nothing in the dialogs, and the page tests fake those two.
  Both dialogs load on use, never with the first paint.

### Ask me

With **Ask me when there is a new version**, a check that finds a version shows (a shell
dialog, `UpdateReadyPrompt.svelte`):

> **GladOffice {version} is ready to update.** [What's new]
>
> ☐ Don't ask again
>
> [Update now] [Later]

- **What's new** opens the version's release page in the browser (an external link).
- **Update now** downloads, checks the signature and installs (the app restarts; unsaved
  changes are asked about as on any close).
- **Later** skips this version (`skipped: "<version>"`): no prompt again until a newer one.
- **Don't ask again** ticked, with either button: that button's action, and the setting
  becomes **Don't check**; a line in the dialog's place says "Updates are off. You can turn
  them back on in Download & storage › Updates." and an **OK** button closes it.
- The prompt takes the place of the notice for a check the app ran by itself that finds a
  version this package installs (`available` with action `offer`). A `.deb` without our apt
  source or an `.rpm` (action `download`) keeps the notice with **Download**; a check by the
  button in Updates & storage answers in that dialog, as before.
- **Later** sends `updates_skip` with the version; the app keeps it (`skipped`) and its own
  checks never report that version again. Closing the prompt any other way (Escape, the close
  button) neither installs nor skips: the next check asks again.
- **What's new** links `https://github.com/gladoffice/gladoffice/releases/tag/v{version}`.

New strings (the two dialogs, the "Updates are off" line) go to the next Dot package; English
ships first.

Acceptance. Native (`cargo test`, `updates.rs`): `no_check_runs_before_the_first_run_question_is_answered`,
`a_deb_with_our_apt_source_and_a_store_install_never_ask_nor_check`,
`a_skipped_version_is_not_offered_again_but_a_newer_one_is`,
`an_update_without_a_valid_signature_is_deleted_and_never_installed`,
`checks_once_a_day_and_never_when_turned_off`, `compares_versions_as_semver`,
`download_names_the_release_the_check_found_not_githubs_latest`. Main process
(`electron/updates.test.ts`): `the check takes the newest release that carries this
system's feed, passing over web-only releases`, `no release with this system's feed is no
update, and a failed request fails the check`, `a copy takes only releases of its own
channel or a steadier one, as the GitHub provider did`, `the Windows installer shows its
window, and opens the app only after Update now` (over electron-updater's own class), `the
installed AppImage stays whole until the verified new one, beside it, takes its place at
quit`, `Update now starts the new AppImage, or the old one when it could not be replaced`,
`an AppImage deleted, moved or replaced while the app runs is left as it is`, `two accounts
that share one AppImage keep their updates apart`, `an AppImage that runs unpacked, for want
of FUSE, starts its new version unpacked too`, `an AppImage in a folder it cannot write offers
the download page, before anything is downloaded`, `a new AppImage that cannot be put beside the installed one offers the download
page and quits nothing`, `without room for the new AppImage, or in a sticky folder where another
account owns the file, nothing is downloaded`, `a version that could not be installed is only
offered by hand, after a restart too, and a newer one installs again`, `a refused AppImage leaves
the cache too, and never takes the installed one’s place`, `an update that waited when
the computer was shut down is not downloaded again, and its download goes once installed`, `a verified package cleaned away meanwhile is downloaded again, and
one a crash left is deleted at start`.
Installer (`scripts/file-associations.test.mjs`): `the installer opens the app after a first
install and Update now, not after an update at closing`, `the installer and the uninstaller ask an
open GladOffice to close and never end it`; `electron/updates.test.ts`: `an app an installer closes
starts no installer of its own; kept open, it does when the user closes it`; E2E (`close.spec.ts`): `the Windows installer's
ask closes the app as its user would: unsaved changes ask first`; the real installer over the open
app (`windows-installer.spec.ts`, the desktop suite's Windows part): `the installer over an app with
unsaved work stops, silent or not, and the app and its work stay`, `the installer closes an app with
nothing unsaved the normal way, and opens one it closed for an update again`; on Windows the desktop suite runs the
real installer both ways (`.github/workflows/desktop-suite.yml`, Windows install and
uninstall). Page
(`apps/web/tests/components/update-prompts.test.ts`): `the first run asks how to update after
Home shows, with automatic install preselected`, `closing the first-run question leaves it
unanswered and it asks again at the next start`, `the first-run question is not shown for a
.deb with our apt source or a Store install`, `Ask me shows the new version with What's new,
Update now and Later`, `Later skips this version only`, `Don't ask again turns checks off and
says where to turn them back on`, `the Updates and storage dialog keeps its three choices and
answers the first-run question`. E2E (`e2e/desktop/updates.spec.ts`): `no update request
is made before the first-run question is answered`, `an AppImage updates from a local feed
and refuses a file with a bad signature`.

## Packaging and signing

Built with electron-builder, at build time only (owner decision, 2026-12-10). The app is `app.asar` plus `resources/` beside it: the addon
(`gladoffice-desktop-node.node`, `asarUnpack`), `gladoffice-engine`, and the staged
`onnxruntime/` and `tesseract/` folders as today. Electron's `locales/` keep only our
21 languages. Version, identifier `com.gladoffice.app`, product name, icons, the
`fileAssociations` list and the descriptions move from `tauri.conf.json` to
`apps/desktop/electron-builder.json` unchanged.

| System  | Packages                                                   | Signing                                                                                                                                                                     |
| ------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linux   | `.deb`, AppImage (x64; arm64 later); Beta: `.rpm`, Flatpak | update packages minisign-signed (`.minisig` assets); `.deb` through our signed apt repository, as today (debconf post-processing kept)                                      |
| Windows | NSIS per-user installer (x64); MSIX for the Store          | the installer ships unsigned as a test build until SignPath or a certificate signs it (decision 2026-12-23); MSIX signed by the Store; `msix.mjs` copies the Electron build |
| macOS   | `.dmg` (arm64; x64 Beta)                                   | ships with the ad-hoc signature alone, as a test build (decision 2026-12-27); once the Apple Developer account exists: Developer ID, hardened runtime, notarization in CI   |

- File associations keep their two groups. On Windows the NSIS hook
  (`windows/file-associations.nsh`) is ported to electron-builder's `customInstall` /
  `customUnInstall` macros with the same "Alternate, never steal the default" behaviour and
  its existing tests. Linux: the desktop file lists every MIME type and the `.deb`
  installs `com.gladoffice.GladOffice.xml`. macOS: `Info.plist`'s exported types move to `extendInfo`.
- **Linux in the Alpha update: `.deb` and AppImage only** (owner decision, 2026-12-11). The
  `.rpm` (built when asked for; dnf repository later, it updates by download until then) and a
  Flatpak go to Beta. The Flatpak is made from the released `.deb`, as a self-hosted bundle and
  repository on our own site; Flathub is not planned
  ([desktop.md](desktop.md#flatpak)).
- Licence notices: Electron's `LICENSE` and `LICENSES.chromium.html` ship in every package
  and the Licences page links them; `native-notices.mjs` covers the addon's crates on all
  three systems (closing the Windows gap in TODO).

### Building the packages (step 8)

`node apps/desktop/scripts/package.mjs --out <dir> --linux deb,AppImage` (or `--win`,
`--mac`, each on its own system) builds the main process and preload, stages the app and
hands electron-builder the configuration below; `--dist` and `--content` name the web build
(the app build of `scripts/app-web.mjs --desktop`) and `dist-usercontent/`,
`--cargo-target` the folder whose `release/` holds the addon and the engine (`cargo build
--release` of `native/`), `--libraries` the staged `onnxruntime/` and `tesseract/`
(`scripts/{onnxruntime,tesseract}.mjs`; a missing one fails unless
`--without-libraries`). The packages are the system's own architecture unless `--arch x64`
or `--arch arm64` names one, with the addon and libraries built for it (`--cargo-target
native/target/<triple>`). ONNX Runtime publishes no Intel macOS build, so `--mac --arch x64`
asks for none: the native compute port reports ONNX unavailable, and the app's AI features fall
back to the WASM engine, as on the web (owner decision, 2026-12-11). `--linux rpm` builds the
`.rpm` ([desktop.md](desktop.md), The .rpm). Neither is in a release yet; the Desktop suite makes
them when asked for (docs/testing/ci.md, New packages).

- **One configuration.** `electron-builder.json` holds what Tauri's configuration held
  (identifier, names, copyright, icons from `apps/desktop/icons`,
  descriptions, the association list with its `contentTypes`, the exported types as
  `mac.extendInfo`) plus the fuses, `electronLanguages` (the 21 languages, in Chromium's
  names) and the asset names. `package.mjs` adds the paths and the version and turns the
  association list into each system's form: Windows and the Store get it as it is; macOS
  gets the four package formats as document types naming their two exported types
  (`LSItemContentTypes`) and the rest by extension; Linux gets the MIME types for its desktop
  file (the `.deb`'s `Exec=/opt/GladOffice/gladoffice %F`; the AppImage's `Exec=AppRun %U`,
  as electron-builder's AppImage target always appends `%U` and a desktop file may hold one
  field code only) and installs `com.gladoffice.GladOffice.xml`, never electron-builder's own MIME file,
  which would redefine every associated type (`application/pdf` and the rest).
- **Layout.** `app.asar` holds `package.json` (`main: out/main.cjs`, `desktopName:
com.gladoffice.GladOffice.desktop`, the Linux app id: desktop.md, The Linux app id; Electron
  45 makes it the window's Wayland `app_id` and X11 `WM_CLASS`, and electron-builder, with
  `syncDesktopName`, the desktop file's name and `StartupWMClass`), `out/main.cjs`,
  `out/preload.cjs`, `dist/` and `dist-usercontent/`; the addon is
  `native/gladoffice-desktop-node.node`, unpacked to `app.asar.unpacked/native/`. Beside the
  asar in `resources/` (`process.resourcesPath`, the folder the main process hands the addon
  as `resources` and `engine`): `gladoffice-engine` (`.exe` on Windows), `onnxruntime/`,
  `tesseract/` and `licenses/` (`LICENSE.electron.txt`, `LICENSES.chromium.html`,
  `THIRD-PARTY-NATIVE-NOTICES.txt`, `native-inventory.json`). The `.deb` also
  installs the web build's notices in `/usr/share/doc/gladoffice/licenses`, the native ones in
  `…/native-licenses`, the apt key in `/usr/share/gladoffice/gladoffice.gpg` and the MIME
  definitions in `/usr/share/mime/packages/com.gladoffice.GladOffice.xml`, the paths
  `verify-deb.mjs` reads; it also checks that the launcher is
  `/usr/share/applications/com.gladoffice.GladOffice.desktop` with that `StartupWMClass`.
- **The `.deb`.** electron-builder's own maintainer scripts (the `/usr/bin/gladoffice`
  link, the sandbox helper's mode, the MIME and desktop databases, the AppArmor profile)
  stay; `deb-apt-source.mjs` puts the debconf question, the config script and the apt
  source step first in the same `postinst` and `postrm` (ours first, as sourcing
  `confmodule` may restart the script; `db_stop` before the package's own steps print). It
  depends on electron-builder's libraries, the two its list leaves out that Electron loads at
  start (`libgbm1`, `libasound2t64 | libasound2`), and `debconf (>= 0.5) | debconf-2.0`, and
  recommends nothing (no GStreamer).
- **Windows associations.** electron-builder's `APP_ASSOCIATE` keeps no earlier default, so
  `windows/file-associations.nsh` keeps it itself: `customInit` saves it as
  `<class>_backup`, `customInstall` puts it back and adds the Open with entry, and
  `customUnInstall` restores and cleans up, except when the old version's uninstaller runs
  for an update (`--updated`), which leaves them to the new install.
- **The AppImage's runtime** is static (`toolsets.appimage: "1.0.3"`, the AppImage project's
  type2-runtime 20251108). electron-builder 26's default is a legacy runtime that loads
  `libfuse.so.2`, which Ubuntu since 22.04, Fedora and others do not install, so the app did
  not start there. The static one needs only `/dev/fuse` and a `fusermount` or `fusermount3`
  on the `PATH`; without them it says how to extract the file, and
  `--appimage-extract-and-run` starts it. electron-builder downloads the toolset from
  `electron-userland/electron-builder-binaries` at build time and checks the SHA-256 it pins,
  as it does its other tools. The payload is compressed with zstd. The launcher (`AppRun`), the
  desktop file, the embedded blockmap and the feed keep their form, so electron-updater
  updates it as before. `AppRun` tests `unshare -Ur true` and starts the app with `--no-sandbox`
  where that fails, as it does where user namespaces are off: an AppImage's `chrome-sandbox`
  cannot be setuid root, and Chromium would end at once. Tried by hand on 2026-12-24 in an
  Ubuntu 24.04 root without libfuse2 (404.3 MiB, stand-in web build). `verify-appimage.mjs`, which `package.mjs` runs, fails a build whose
  runtime is not static. The licences of the runtime and of libnotify, the one library of the
  toolset packed in `usr/lib` ([desktop-native-notices.md](desktop-native-notices.md)), are in `resources/licenses/APPIMAGE-NOTICES.txt` (in the `.deb` too, as both hold
  the same app). Acceptance (`verify-appimage.test.mjs`): `an AppImage with a static runtime
passes`, `an AppImage whose runtime loads system libraries is refused`, `a file that is no
type 2 AppImage is refused`, `the AppImage is built with the static runtime its notices
describe`.
- **Update feeds.** With `publish` set to this repository's GitHub releases, a build writes
  `latest-linux.yml` (AppImage) and `latest.yml` (NSIS) naming the versionless assets, and none
  for macOS (`dmg.writeUpdateInfo` off). The release workflow
  signs each update package and the `.dmg` with minisign (`<asset>.minisig`); `release-assets.mjs` collects
  the assets, their `.minisig` and the feeds, and refuses a feed naming a file that is not an
  asset.
- **Store package.** `msix.mjs <win-unpacked> <layout>` copies the whole unpacked app into
  the layout beside `Assets/` and `AppxManifest.xml`; `Executable="gladoffice.exe"`.
- **Where each is built.** Linux packages build on Linux;
  the Windows and macOS configurations are written and checked here but built only in CI
  (step 10: the Desktop suite's `desktop` job, `desktop-suite.yml`, builds all three systems, `desktop-release.yml`
  the released ones; docs/testing/ci.md). `verify-deb.mjs <deb>
--native-licenses <stage>/resources/licenses` checks electron-builder's layout: the app in
  `/opt/GladOffice`, `Exec=/opt/GladOffice/gladoffice %F`, and the native notices with
  Electron's and Chromium's licences beside them, byte for byte.
- **What the asar takes is an allowlist** (`package.json`, the three bundles in `out/`, the
  addon, `dist/`, `dist-usercontent/`): a development run's addon and engine in
  `electron/out/` (530 MB) once went into it. `electron/layout.ts` names these paths once,
  for `package.mjs` and for the main process that loads the addon from
  `resources/app.asar.unpacked/native/`. `sizes.mjs` fails a package whose asar has anything
  else in `out/` or a file over 60 MB.
- **A failed start says so.** When the main process cannot start (the addon missing or from
  another build), it shows the reason in a system error box and quits, never leaving a
  process without a window. The box is English: it shows before any page or language exists.
- **Launch check.** On Linux, `package.mjs` starts the unpacked app with no display or session bus
  (`scripts/launch-check.mjs`: Ozone headless, a temporary `userData`, `LC_ALL=en_US.UTF-8`,
  its own process group) and waits until its page stored the region the addon gave
  (`gladoffice.desktop.systemRegion`): the packaged layout's window, page and addon, which
  the E2E projects (the development layout) never run. The unpacked folder runs with
  `--no-sandbox` (its `chrome-sandbox` is not setuid root); the release workflow runs the
  same check on the installed `.deb` (`/usr/bin/gladoffice`), with its sandbox, and on the
  AppImage, mounted by its own runtime. Acceptance
  (`launch-check.test.mjs`): `a packaged app passes once its page has stored the region the
addon gave`, `a packaged app that ends before its page runs fails with what it said`, `a
packaged app that runs without a page fails at the time limit`, `the time limit ends the
app's children too, and an app that cannot start fails`.
- **Signing the update packages.** The release's `updates` job signs each package the feeds
  name with the updater key (`minisign -S`, prehashed; the key is the one Tauri's updater
  used, so its secrets keep their names), checks each signature against the key's public
  half, and uploads the `.minisig` files before the feeds.
- **Sizes.** `node apps/desktop/scripts/sizes.mjs <out>` measures the unpacked app and the
  packages against Sizes and memory's budgets and fails over one; `package.mjs` runs it.
- **First local build (2026-12-10, Linux x64, Electron 45.7.0).** A stand-in web build was used:
  the step-1 dist without `templates/` and `fonts/`, plus the converter (365 MB; `app.asar`
  467 MB). Measured: Electron runtime 269.2 MiB unpacked (the `electron` binary alone 235 MB),
  addon + engine 16.8 MiB, `.deb` 405.2 MiB, AppImage 464.6 MiB, all within the budgets the
  owner set from them (2026-12-11: Sizes and memory; the runtime measured again on 2026-12-11
  from the `.deb`'s `/opt/GladOffice`, 269.2 MiB). NSIS and macOS sizes come from CI.
- **The .deb's feed entry.** The `.deb` is rebuilt after electron-builder wrote
  `latest-linux.yml` (its debconf question), so `package.mjs` writes its new hash and size
  into the feed.

Acceptance (`node --test apps/desktop/scripts/*.test.mjs`): `the configuration is one
electron-builder accepts`, `the fuses turn off running as Node and load the app only from its
checked asar`, `Electron's locales are the 21 interface languages`, `the addon is unpacked
from the asar and the engine and libraries are resources`, `the packages are named as the
release assets, with no version`, `each system gets its form of the one association list`,
`the association list is the Tauri app’s, and the shell opens every extension in it`, `the
Linux packages install the MIME definitions, the apt key and the notices`, `the update feed
names the .deb as rebuilt with its debconf question`, `an Electron .deb
keeps its own maintainer steps after the debconf part`, `an update keeps the earlier default
through the old version’s uninstaller`, `a build copies its packages, their signatures and
the update feeds`, `a feed naming another file, or no package at all, fails`, `the sizes
script measures Electron, the addon and engine, and each package against its budget`.

## What gets deleted

Done in step 9 (2026-12-11):

- `apps/desktop/src-tauri/` as a desktop Tauri project: `tauri*.conf.json`,
  `capabilities/default.json`, the desktop commands' `permissions/`, `build.rs`'s desktop
  list, `Cargo.toml`'s desktop `tauri-plugin-*`, `rfd`, `webkit2gtk`, `webview2-com`,
  `reqwest` and `sha2`, `Info.plist`, `gladoffice.desktop`, `windows/` and `locales/` (the
  Electron package has its own), the Tauri preflight (`scripts/preflight.mjs`) and the
  `tauri-driver` smoke test (`scripts/smoke.mjs`). `@tauri-apps/cli` stays: the mobile app
  builds with it. The icons and
  the shared-MIME definition moved to `apps/desktop/icons/` and
  `apps/desktop/resources/` (`com.gladoffice.GladOffice.xml` since 2026-12-15); the staged native libraries default to
  `.cache/desktop-libraries/`, as in CI.
- `linux_webview.rs` (`JSC_useSharedArrayBuffer`, the DMA-buffer sink switch, `linux_distro`),
  `usercontent.rs`, `fonts.rs`, `utf8_relaunch`, `close_guard.rs` (moved to TypeScript),
  `storage.rs`, `updates.rs` and the Tauri `lib.rs` glue.
- WebKitGTK workarounds on the page: the Linux media notices and their install command, the
  converter's `sharedMemory`-without-isolation path, the WebM-instead-of-MP4 advice in the
  app, `appimage-gst.mjs` and the AppImage's GStreamer plugins, and the core's WebKitGTK
  and WebView2 cache folders. The "no service worker because of the custom scheme"
  reasoning is gone with it (the desktop still registers none for now).
- `packages/platform/src/tauri.ts` became `desktop.ts` (step 3); `__TAURI_INTERNALS__` is
  the mobile app's only: the page counts it only with the mobile flag, and the desktop's
  events, window commands, agent channel and native compute go through Electron alone. The
  page's installed-font reader (`desktopFontReader`, `setNativeFontReader`) went with
  `fonts.rs`.
- OpenH264 from Cisco (Video codecs): the Settings › Video export switch, its download, the
  Licences section and privacy paragraph, the export notices and every string of them.

Kept for the mobile app, moved to `apps/mobile/src-tauri` (Mobile): `Cargo.toml` and
`Cargo.lock` (Tauri on the shared core), `build.rs` with the eight mobile commands, a
mobile-only `lib.rs`, `mobile.rs`, `documents.rs`, `capabilities/mobile.json`, those
commands' `permissions/`, one `tauri.conf.json` (the old Android and iOS overlays folded in)
and `gen/android`. The mobile app loses the Tauri content origin with `usercontent.rs`
(mobile.md, Remaining).

Deleted after step 9 (2026-12-12): the native OCR pages' PNG route with all of native PDF
rendering (Owner decisions, 9: `pdf_render.rs`, the `native_pdf_*` commands and `pdfRender`
caps part, pdfium-render, the staged `pdfium/` library and its script, notices and tests;
the page's `nativeOcr.ts`), and the top bar's `data-tauri-drag-region` marks, which nothing
read (the bar drags by `app-region`).

## Mobile

Owner decision, 2026-12-10: the mobile app (Android, later iOS; mobile.md) **stays on Tauri**,
as `apps/mobile/src-tauri` with only its commands (keychain, fetch, the Android document
picker), built on the shared `gladoffice-desktop-core` crate like the addon. It is **not built
now**: the desktop never builds it and CI skips it until mobile is scheduled. On a phone the
system WebView is Chromium (Android) or WebKit (iOS) under any shell, so the WebKitGTK reasons
do not apply.

## Sizes and memory

Budgets, checked at every release build (`apps/desktop/scripts/sizes.mjs`, the existing
Sizes table updated):

| What                                         | Budget                                                    |
| -------------------------------------------- | --------------------------------------------------------- |
| Electron runtime in the package (21 locales) | ≤ 285 MiB unpacked, on Windows 342 MiB (below)            |
| Addon + `gladoffice-engine`                  | ≤ 30 MB (today's Rust code without Tauri and WebKit glue) |
| `.deb`                                       | ≤ 425 MiB (owner decision, 2026-12-11)                    |
| NSIS (the Windows installer)                 | ≤ 401 MiB (decision 2026-12-22)                           |
| `.rpm` (Beta)                                | ≤ 425 MiB, as the `.deb`, whose files it holds            |
| AppImage                                     | ≤ 490 MiB (owner decision, 2026-12-11)                    |
| RAM, Home open, idle 30 s (sum of PSS)       | ≤ the web app in Chrome + 120 MB                          |
| RAM, compute process before any native call  | 0 (not started)                                           |
| Cold start to Home painted                   | ≤ 2.0 s on the reference machine                          |

The runtime, `.deb` and AppImage budgets are the step-8 build's 269.2 MiB unpacked, 405 and
465 MiB plus about 5 % (owner decision, 2026-12-11; the runtime's is the unpacked form of the
package budgets): Electron brings its own Chromium, and the packages carry ONNX Runtime.
On Windows the runtime's budget is 342 MiB (decision 2026-12-22): the first
Windows build measured 326.2 MiB, of which 325.4 MiB are Electron 45.7.0's own files with our
21 locales (the binary 239 MiB, `dxcompiler.dll` 25 MiB, locales 17 MiB), so 285 MiB, set
from the Linux build, cannot be met there. The Windows installer's 401 MiB (decision
2026-12-22) is the 381.9 MiB measured with the office converter, as a release carries it,
plus about 5 % (GitHub run 51091468808); without the converter it is 277 MiB.
Beta looks at downloading the models on demand instead of shipping them.

## Tests

- **Rust.** Every `cargo test` stays, moved with its module, run on the core crate. New:
  the addon's exports equal `COMMANDS`; a panicking `native_*` call answers an error through
  napi.
- **Unit (Vitest).** `packages/platform`'s Tauri tests become desktop transport tests with a
  fake `gladofficeDesktop`; `electron/` gets tests for the gate (unknown command, wrong frame,
  bad arguments refused), the protocol handler (no path outside `dist/`, headers present),
  window state and the close guard. `policy.test.ts` holds
  `will-navigate, will-redirect and will-attach-webview refuse anything but the app origin`
  and `a packaged app never takes another update key or feed from its environment`. They run
  in `bun run test:all`
  (`bun run --filter @gladoffice/desktop test:electron`) and first in the desktop's `test`.
- **E2E (Playwright's `_electron`), Linux only** (owner decision, 2026-12-10). A project
  `electron` in `e2e/desktop/` launches the packaged app with a temporary `userData` folder,
  headless under Xvfb with the Openbox window manager (without one, X11 never maximises a
  window, so the window buttons cannot be tested), on Linux CI. The desktop is Chromium, so the web Chromium E2E already
  covers the UI and every editor; this project adds only the desktop-specific specs and
  repeats no editor spec: file read and write, grants, atomic save, system dialogs, a real
  file drop, updates and the first-run question, native compute (GPU included), the close
  guard, open-with and launch files, single instance, H.264 and AAC. Specs:
  - `the app page is cross-origin isolated and starts a module worker`
  - `a granted folder is read and written, and a path outside every grant is refused`
  - `Save writes atomically: a failed write leaves the old file whole`
  - `Open and Save As use the system dialogs and start in the remembered folder`
  - `a file dropped on Home opens and Save writes it in place` (a real file: Playwright sets
    it on a file input, so the `File` carries its path; the page receives it through a `drop`
    event with that `File`, and the test checks the bytes on disk after Save, with no dialog;
    `files.spec.ts`)
  - `a file named on the command line opens, and a second launch hands its file to the running window`
  - `a pending git version is made before the window closes`
  - `Version history turns on a git folder, Save with note makes a version, and its Preview shows the saved text`
    (`git-folder.spec.ts`: real git in a temporary folder, every step through the app's menus
    and dialogs)
  - `closing with unsaved changes asks: Save writes the file and closes, Discard changes closes without bringing the tab back`
  - `Cancel in the unsaved-changes question keeps the window and its changes`
  - `a page whose process died opens again with its unsaved tab, and a file opened meanwhile
opens too` and `a page that dies again and again asks: Try again opens it, Close ends the
app` (`page-gone.spec.ts`, the limit in `window.test.ts`)
  - `a frame of the content origin cannot call the app`
  - `the page has no ipcRenderer, require or process`
  - `a native call, GPU included, gives the WASM path's result`
  - `a native call survives a crashed compute process by running the WASM path`
  - `a hosted font loads in the app page from the font site` (`hosted-fonts.spec.ts`: the
    font site's files are on the build's pinned list, so the request guard sends them to the
    offline store, which downloads them from a local stand-in serving the build's
    `dist-font/` (`GLADOFFICE_OFFLINE_SOURCE`) and checks them against the list; the page's
    CSP, its isolation, the guard and Kept on use are checked with no network). Until the font sites are deployed, the app shows fallback fonts
    for GladOffice fonts, as the `--desktop` build loads them from there (desktop.md, What the
    app carries; seen 2026-12-11 with Bangers, whose site does not resolve yet)
  - `smart denoise downloads its model from our site in the app, checked and kept`
    (`denoise.spec.ts`: the same route for a model the app does not carry, desktop.md, What the
    app carries; the stand-in serves the `denoise` pack cut as the build lists its pieces, and
    the test checks each piece was asked for once, is in Cache Storage, and that the preview and
    Apply run)
  - `an MP4 export is H.264` and `a video document with sound exports to MP4` (`mp4.spec.ts`,
    on every system): a deck of two slides and a video of two scenes, 720p at 30 fps, each
    with a sound. Checked against the document's plan: H.264, 1280 × 720, the frame count and
    the length; AAC, 48 kHz stereo, as long as the video; and the app's own Chromium decodes
    the file, each scene in its colour and the sound not silent. Mediabunny reads the
    container, as the Windows runner has no ffmpeg (`tools/verify-mp4.mjs` needs it).
    No fallback passes: Electron brings a software H.264 encoder and the app an AAC encoder,
    so WebM or Opus is a fault even on a Windows without Media Foundation (Windows Server, the
    N editions). WebM shows in the name the save dialog is given, and the test says so
  - `Recognize text reads a generated image from the app origin` (`ocr.spec.ts`: the OCR
    guard takes only files from the page's origin, and `app://` is one only while the scheme
    is registered as standard)
  - `the updater installs a signed AppImage from a local latest.json and refuses a bad signature`
  - `a local agent turned on in the AI settings answers in the AI panel` (the fake ACP agent
    of `e2e/fixtures/acp`, each widening change confirmed in the app's own dialog)
  - Open, save, Save As start folder and git folder, which no web spec reaches (the web
    specs stub the browser's pickers, and git folders are the desktop's alone), are covered
    by the specs above in this project, not by tagged web specs. The system dialogs are
    answered in the main process (`e2e/desktop/desktop-helpers.ts`), as `dialogs.test.ts`
    stubs them.
- **Test matrix by system** (owner decision, 2026-12-10). A smoke is: each editor opens,
  edits, saves and exports once, plus the OS-integration items.
  - Desktop: the full desktop E2E above runs on Linux only. Windows and macOS run a short
    smoke plus OS-integration checks in CI: start, open and save, system dialogs, drop,
    Ctrl and ⌘ shortcuts, IME, system fonts, codecs, MP4 export, GPU, update, install and
    uninstall.
  - Web: the full E2E runs on Linux in Chromium, Firefox and Playwright's WebKit (per change
    Chromium only; all three before a release, as now). macOS CI runs a smoke in real Safari
    (the only real Safari); Windows CI runs a smoke in Chrome or Edge for OS integration
    (fonts, file pickers, Ctrl shortcuts, IME, GPU).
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
| 7    | Updates: electron-updater (GitHub), minisign check, first-run and Ask me dialogs, `.minisig` assets                                                                      | +150           | 5           |
| 8    | Packaging: electron-builder config, deb/rpm/AppImage/NSIS, MSIX re-pointed, debconf, file associations hook, fuses, notices, sizes script                                | +500           | 8           |
| 9    | Deletion: the Tauri project, WebKitGTK workarounds, `fonts.rs`, `usercontent.rs`, OpenH264 per answer 1, the Linux media notices and their strings                       | −3,000 or more | 4           |
| 10   | E2E `electron` project and desktop specs (full on Linux; a smoke on Windows and macOS: Tests), CI workflow                                                               | +700           | 8           |
| 11   | Specs (the pages this one replaces), TODO, READMEs, the AGENTS.md line the owner approves                                                                                | docs           | 3           |
| 12   | Spelling in the documents editor as upstream had it (owner decision 8), then Linux dictionaries from our own domain                                                      | +400           | 6           |

About 59 agent hours in total, plus the owner's steps (Apple account, SignPath). The Alpha update ships after step 10 passes on Linux and Windows;
macOS follows, unsigned (decision 2026-12-27).

### Step 1 probe (2026-12-10)

`e2e/desktop/probe.spec.ts` (`bunx playwright test -c e2e/desktop/playwright.config.ts`,
after `bun run --filter @gladoffice/desktop electron:build` and `electron:addon`). It asserts what the design
relies on and records the rest in `GLADOFFICE_PROBE_OUT`; `GLADOFFICE_PROBE_PHOTO` and
`GLADOFFICE_PROBE_CLIP` add a local picture and clip (without them it makes a 6 MP picture
itself and plays the repository's H.264/AAC fixture). On Linux it runs with no session bus and no display
(`--ozone-platform=headless`, ANGLE's SwiftShader) unless `GLADOFFICE_E2E_DISPLAY` names one.

First run: Electron 45.7.0 (Chromium 156.0.8078.129), Linux x64, headless, on a web build
of `int/b38z`:

| Check                                                    | Result                                                                                                                       |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `crossOriginIsolated`, `SharedArrayBuffer`               | true, true (origin `app://gladoffice`)                                                                                       |
| Module worker from `app://`                              | the format worker and its imports load and answer                                                                            |
| Missing chunk; `/?release=`                              | 404 with COEP; the app page                                                                                                  |
| Page globals                                             | no `require`, `process`, `ipcRenderer`; `gladofficeDesktop` has `invoke`, `on`, `pathOf`; an unknown command is refused      |
| Content page in a sandboxed frame                        | `gladoffice-content://localhost/show.….html` loads and says it is ready                                                      |
| 6000 × 4000 JPEG in the image editor                     | opens (scaled to 4096 × 2731) through `formats.worker` in about 1.5 s, no page error                                         |
| H.264 + AAC playback                                     | the fixture (H.264 + AAC) and a 1080p30 H.264 clip play from a picked file; a template clip plays over `app://` (Range: 206) |
| H.264 / AAC decoding                                     | `VideoDecoder` `avc1`, `AudioDecoder` `mp4a.40.2`, `decodeAudioData` of AAC: yes; `canPlayType`: "probably"                  |
| `VideoEncoder` `avc1` 1080p30 (Baseline, Main, High 4.0) | supported and encodes, with `no-preference` and `prefer-software`; `prefer-hardware`: no (`video_encode: disabled_software`) |
| `AudioEncoder` `mp4a.40.2`                               | **not supported** (Opus is)                                                                                                  |
| WebGPU                                                   | no adapter (`webgpu: unavailable_software`): not measurable without a display; step 10 measures it under Xvfb and on Windows |
| `queryLocalFonts()` after a click                        | 630 faces, 252 families                                                                                                      |
| Drop path                                                | a picked file's `File`, dropped through a `DataTransfer`, gives its absolute path through `pathOf`; a built `File` gives ''  |
| Real drag from the file manager                          | not possible without a display: stays the manual release check (Tests, OS-level drop)                                        |

What it decides:

- **OpenH264 from Cisco goes** (done in step 9): Chromium in Electron encodes H.264 on Linux
  itself (its software encoder), so the opt-in download has nothing left to do (Video
  codecs). The AGENTS.md OpenH264 clause went in step 11.
- **AAC export keeps the bundled fdk-aac-free path** on Linux, as decided: Chromium has no
  AAC encoder there.
- **`fonts.rs` goes** (done in step 9): Local Font Access answers in the app once the
  permission handler allows `local-fonts`.
- Until step 3 told the page it runs in the desktop app, it tried to register its service
  worker, which `app://` refuses with a notice, and drew no window buttons on the frameless
  window (Page transport).
- A start of the app that hangs is killed after a minute and tried once more, with a line in the log
  (`e2e/desktop/electron.ts`); a start that fails and every test step are not repeated.
- Playwright's Electron launcher adds `--no-sandbox`: the E2E project checks the page's
  isolation, not Chromium's OS sandbox, which only a packaged run (step 8) shows.
- Bun does not run Electron's install script in this repository: after `bun install`,
  `node node_modules/electron/install.js` downloads the binary (CI does the same in step 10).

## Lines that change elsewhere

Line numbers are in `int/b38z` at `4b62f5dcb9`. They change in step 11 (or with the step
named), not in this commit.

**AGENTS.md**: the owner approved one addition to "No third-party requests at runtime"
(2026-12-10), committed with this page: the update check and download from the project's
GitHub releases, in the desktop app only, as the user's update setting allows, asked for at
first run before any check. The OpenH264 clause changes only if step 1 deletes the Cisco
opt-in, with the owner's approval of the text then.

No other AGENTS.md line names Tauri or WebKitGTK.

**TODO.md**: 29 (Linux desktop media, "stay on Tauri": closed by this decision), 30 (file
associations: electron-builder), 64 (video export on WebView2/WKWebView: one engine now), 265
(the decision itself: link this page), 273 (Smart Denoise's native path: addon), 291 (git
folders: addon), 376 (update owner steps: the `.minisig` assets), 558 (WebKitGTK `VideoEncoder` quirk:
history only), 661 and 703 and 720 (done items: history only, unchanged), 1174 (mobile shell:
Tauri, not built now), 1244 (Windows 11 snap layouts: Electron's `titleBarOverlay`, Beta), 1245 (consider Electron: done), 1358 (Colorize: unchanged wording about the
apps). New items: one per migration step under the Alpha update.

**Specs**, by file and line (`grep -n -i 'tauri\|webkitgtk'`):

| File                                                                                                                                                                       | Lines                                                                                                                                                                       | Change                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| docs/spec/desktop.md                                                                                                                                                       | 5, 19, 74, 84, 97–103, 118–154, 197, 231, 252, 264, 267, 336–374, 454–513, 543, 566, 622, 682, 708, 716, 766, 774, 781, 853, 878, 879, 966, 994, 1025–1054, 1168–1209, 1254 | shell, carried parts, Linux media (most of it deleted), window frame, updates, packages, sizes, acceptance |
| docs/spec/native-compute.md                                                                                                                                                | 5, 38, 65–96, 157, 169, 252–256, 343, 423, 453, 561, 1164, 1323, 1450                                                                                                       | IPC section rewritten for the port; command registration; packaging paths                                  |
| docs/spec/mobile.md                                                                                                                                                        | 5, 22, 34, 59, 103, 118, 144, 255–268, 285, 302, 313                                                                                                                        | Tauri kept, shared core crate, not built                                                                   |
| docs/spec/desktop-verification.md                                                                                                                                          | 5, 18, 23, 33, 90–92, 103–106, 127                                                                                                                                          | Electron checks, fuses                                                                                     |
| docs/spec/desktop-network.md                                                                                                                                               | 11, 16, 23, 24, 87, 88, 99, 108                                                                                                                                             | `connect-src` without `ipc:`; updates from GitHub Releases                                                 |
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
| docs/testing/ci.md 202, 318, 329, 378; docs/HANDOVER.md 31, 113, 220, 234; docs/deploy-cloudflare.md 62                                                                    | as listed                                                                                                                                                                   | desktop jobs, handover state                                                                               |
| apps/desktop/README.md, packages/platform/README.md 91                                                                                                                     | whole page; one line                                                                                                                                                        | rewritten for Electron                                                                                     |

Research pages (`docs/research/beta-plans/cloud-storage.md` 146, 267; `speech-to-text.md` 195, 199) and `docs/agent-harness/audit.md` 113 are records and stay.

## Owner decisions (2026-12-10)

1. Codecs: Electron's default build (H.264 and AAC decoding); export as decided before; the
   Cisco opt-in only if Electron cannot encode H.264 on Linux (Video codecs).
2. Updates from GitHub Releases through electron-updater, with our own minisign check; no
   in-app updater for a `.deb` with our apt source or a Store install (Updates).
3. The first-run update question and the Ask me prompt (Updates, First run and Ask me).
4. Mobile stays on Tauri on the shared core, not built now (Mobile).
5. electron-builder at build time only (Packaging and signing).
6. Windows window buttons: ours for the Alpha update, `titleBarOverlay` in Beta (done
   2026-12-31: desktop.md, Window frame).
7. Tests: the full desktop E2E runs on Linux only (the web Chromium E2E covers the UI and
   the editors); Windows and macOS run a short smoke plus OS-integration checks. The web's
   full E2E stays on Linux in three browsers, with a real-Safari smoke on macOS and a Chrome
   or Edge smoke on Windows (Tests).
8. Spelling, in the Alpha update, after the migration is merged: the desktop documents editor
   gets back upstream's spelling (the page's own red lines over the whole document, headers,
   footers and text boxes included; suggestions, Add to dictionary and the language choice in
   its own menu; checked through Electron's spellchecker). Windows and macOS use the system's
   checker. On Linux Chromium downloads Hunspell dictionaries from Google, so
   `setSpellCheckerDictionaryDownloadURL` points at our own domain, serving the `.bdic` files
   of Chromium's `hunspell_dictionaries` with each language's licence in NOTICE.md and on the
   Licences & credits page; until they are hosted, Linux sets no spelling language and sends
   no request. The web app keeps the browser's own spelling (no page API for it).
9. Native compute carries over unchanged (steps 2 and 5). Two follow-ups: AI inference tries
   the native GPU, then the page's WebGPU, then native CPU, adopted only once step 10 has
   measured on a machine with a real GPU and display (AMD or Intel included) that WebGPU beats
   native CPU (WebKitGTK had no WebGPU, so the Tauri app had no such step); and each native
   image encoder whose format Chromium encodes itself (WebP, JPEG, PNG) is measured against
   `convertToBlob` and deleted in step 9 when it is not clearly faster (AVIF stays native).
   Measured 2026-12-10 (`../tmp/electron/encoders-vs-chromium.md`): the only native one is the
   OCR pages' PNG in `native_pdf_render`, 87 ms a 300 dpi page against Chromium's 126 ms (under
   1 % of a page's OCR, files 2.2× larger), so step 9 deletes it and the native OCR render
   route it justified, and the page encodes OCR pages with `convertToBlob` instead of
   `encodeRgbaAsPng` (212 ms), on the web too. Done 2026-12-12 (native-compute.md, PDF
   rendering).
10. The shell-frame-only commands (`keychain_*`, `agent_*`, `bridge_*`, `clear_app_data`; IPC
    calls) are confirmed: an editor frame never calls them, as AI keys stay in the shell (ai.md).
11. Packages: the Alpha update ships the `.dmg`, `.deb`, AppImage and the Windows installer, and
    the Install dialog and `release-assets.json` link the `.dmg`. The `.rpm` waits for Beta, with
    a Fedora container install smoke in CI first (AppImage serves Fedora until then). Size
    budgets are set from the first real `--desktop` package build at step 10 (measured size
    plus 5 %), not from step 8's stand-in build.
