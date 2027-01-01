<!-- SPDX-License-Identifier: Apache-2.0 -->

# Mobile app

The mobile app is a Tauri app (`apps/mobile/src-tauri`) and the same static web build,
packaged for Android, and later iOS (owner decision, 2026-10-17: one app and one page,
KISS). Its interface is the web app's phone layout in the system WebView. It runs the
in-app AI with the user's own key (mode 1, [ai.md](ai.md)); outside AI harnesses (mode 2,
the bridge) are not offered on mobile.

It **stays on Tauri** and is **not built now** (owner decision, 2026-12-10;
[desktop-electron.md](desktop-electron.md), Mobile): it keeps only its own commands
(keychain, fetch, the Android document picker), built on the shared `gladoffice-desktop-core`
crate (`apps/desktop/native/core`) that the Electron desktop's napi addon also uses. The
desktop never builds it, and CI skips it until mobile is scheduled. On a phone the system
WebView is Chromium (Android) or WebKit (iOS), so the WebKitGTK reasons for the desktop's
move do not apply.

## What differs from the desktop

The desktop app is Electron ([desktop-electron.md](desktop-electron.md)); the mobile app
shares its Rust core and the page, not its shell. Its capability decides what the window
may call:

| Capability                 | Platforms    | Grants                                                                                                                                |
| -------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `capabilities/mobile.json` | Android, iOS | `keychain_get`, `keychain_set`, `keychain_delete`, `fetch_send`, `fetch_read`, `fetch_cancel`, `pick_save_document`, `write_document` |

- **No file associations.** `tauri.conf.json` claims no file types, so the app does not
  offer to open documents from other apps until it can (see Remaining).
- **Left out.** The crate registers only the eight commands above: no file dialogs, bridge
  endpoint, window commands, updates, agents, git folders, native compute or content origin
  (the Tauri desktop's `usercontent.rs` was deleted in step 9 of desktop-electron.md, so
  outside content has no origin of its own in the mobile app until it is scheduled; see
  Remaining). The page never calls the others there. `pick_save_document` and
  `write_document` answer on iOS that only the Android app saves through the system's
  document picker.
- **The page knows.** The app's plugin `gladoffice-mobile` (`src/mobile.rs`) sets
  `window.__GLADOFFICE_MOBILE__` before the page runs, to `'android'` or `'ios'`;
  `isTauriMobile()` and `tauriMobileSystem()` in `@gladoffice/platform` read it, in an
  editor frame from the top window. Tauri's IPC without that flag is no app at all
  (`desktop-window.ts`). `platform.app` is then `'mobile'` (`'desktop'` in the
  Electron desktop app, absent in a browser).
- **Files.** The shell opens files as a browser does: the file input, which Android's
  WebView offers through the system picker (wry's `onShowFileChooser`), and IndexedDB for
  recents and recovery. On Android it saves through the system's document picker (Saving,
  below); on iOS it still downloads, which does nothing yet (see Remaining). Opening files
  shared from other apps (intents) is not done (see Remaining).
- **System bars.** Android 15 and later draw apps edge to edge. `MainActivity.kt` pads the
  content view by the system bars, display cutouts and the keyboard, so the page's phone
  layout fits between them and the dock's composer stays above the keyboard.
- **Bridge.** On mobile the shell starts neither the desktop bridge listener nor the
  extension's window listener.
- **IPC.** Android's IPC has no raw request bodies: bytes arrive as a JSON array of
  numbers. `fetch_send` and `write_document` accept both
  (`body_bytes` in `lib.rs`).

## Touch in the editors

The mobile app and a phone's browser show the same editors, so these hold in both:

- **A word still being composed is never lost.** A phone keyboard keeps each word open until
  a space or a suggestion, and a tap comes before the browser ends the composition. Design,
  Slides and Flyer take the text at every input ([editors/design.md](editors/design.md), Rich
  text), the Image editor's Text tool as it commits ([image-editor.md](image-editor.md)). In
  Docs and Sheets the composed text is in the document as it is typed. The PDF text editor
  takes it when the composition ends, which leaving the box does.
- **A finger scrolls the Sheets grid** and a tap selects
  ([editors/spreadsheet.md](editors/spreadsheet.md), Touch).
- **A finger held still opens the context menu** in Design and Slides
  ([editors/design-formatting.md](editors/design-formatting.md), Context menus), also on
  iPhone and iPad.
- **The screen stays on while presenting**
  ([editors/design-slide-tools.md](editors/design-slide-tools.md)).

Acceptance: E2E (`e2e/web/phone-touch.spec.ts`, Chromium with touch), named in those specs.

### Phone details

The list to go through for a new page, dialog or editor, beside the widths of
[quality.md](quality.md); the tests are in `e2e/web/break-ui.spec.ts` unless another is named.

| Detail                                                               | Held by                                                                                                                                             |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two fingers zoom the page: no `user-scalable=no`, no `maximum-scale` | `a page and its editors never forbid the zoom of two fingers`                                                                                       |
| Two quick presses do a thing once                                    | `two quick presses on a card open one document`                                                                                                     |
| A long word, a right-to-left name and an emoji name fit              | `names without a space, of the other direction and of pictures fit the tab and the list`; the overflow walk ([overflow.md](../testing/overflow.md)) |
| A control a mouse uncovers is there for a finger, 24 px or more      | the same test                                                                                                                                       |
| The keyboard takes half the window                                   | `a keyboard that takes half the window leaves the field and the buttons of a dialog in reach`                                                       |
| The phone is turned                                                  | `a phone turned with a dialog open, and back, keeps every button in reach`                                                                          |
| The active tab and its × stay in view                                | `e2e/web/shell-phone-topbar.spec.ts`                                                                                                                |

Known and open (TODO.md, Phone details): iPhone and iPad zoom in on a field whose text is
smaller than 16 px; a browser that lays its keyboard over the page (Chrome on Android, Safari)
can cover what stands at the bottom; nothing keeps clear of a phone's rounded corners when it
is turned.

## Templates, pictures and fonts

The mobile app does not ship the templates, their pictures or the GladOffice fonts
(decided 2026-10-22; they were 3.8 GB of the 3.9 GB `dist`, and Google Play takes at most
200 MB for an app's base module). It loads them on demand from the same sites as
gladoffice.com ([architecture.md](architecture.md), Templates, Pictures site and Fonts
site), our own domains, and keeps what it loaded for offline use:

- **Build.** `tauri.conf.json` sets `beforeBuildCommand` to
  `node ../desktop/scripts/app-web.mjs` (Tauri runs it in `apps/mobile`; the Electron desktop's packaging runs it with
  `--desktop`, which adds the office converter, [desktop.md](desktop.md)), which runs `bun run build:web` with
  `GLADOFFICE_TEMPLATES_URL=https://tmpl0.gladoffice.com/`,
  `GLADOFFICE_IMAGES_URL=https://img0.gladoffice.com/,https://img1.gladoffice.com/,https://img2.gladoffice.com/,https://img3.gladoffice.com/` and
  `GLADOFFICE_FONTS_URL=https://font0.gladoffice.com/,https://font1.gladoffice.com/`, unless the environment already
  names other sites (a local test). `dist` then has no `templates/` and no `fonts/`
  folder, `check-web-build` confirms it as for a deploy, and the app embeds the rest
  (about 130 MB: editors, WASM, PDF and OCR data). The `dist-tmpl`, `dist-img` and
  `dist-font` folders the same build writes are not part of the app. Since 2026-11-10 the
  desktop app loads them from the same sites (owner decision; it has no service worker,
  [desktop.md](desktop.md#what-the-app-carries)).
- **Heavy files in the app.** The embedded build also holds the heavy files the web app
  downloads on first use (OCR data, the Remove Background and AI fill models, the shared
  runtime, speech; architecture.md, Heavy files on use), and the sites-only service worker
  does not keep them, so the page reads them from the app. As on the desktop
  (desktop.md, Web-only features), `filesInApp()` (`@gladoffice/heavy-files/in-app`) is
  true here: no dialog announces a first-use download or shows download progress. The
  exceptions are the image editor's Colorize and Smart Denoise models, which the apps do not
  carry and download from our own site as the desktop app does (desktop.md, What the app
  carries; `modelInApp` in `@gladoffice/cutout`).
  Acceptance: `the heavy files are in the app in the desktop and mobile apps, not in a
browser` (`packages/heavy-files/tests/in-app.test.ts`).
- **CSP.** The mobile configurations inherit the desktop's CSP: the apps' base CSP with
  the sites added, `img-src` and `connect-src` for the template and picture sites,
  `font-src` and `connect-src` for the font site, and nothing else (`siteCsp` in
  `app-web.mjs`;
  [desktop-network.md](desktop-network.md)). The page reads the sites itself, as on the
  web: they are public files with CORS headers, not requests the app sends for it.
- **Offline.** The page registers the web build's service worker, as `sw.js?sites`. In
  that mode it keeps only the template, picture and font sites' responses, in the same
  unversioned caches and with the same strategies as on the web (templates and pictures
  stale-while-revalidate, WOFF2 cache-first, face lists network-first), so a template
  opened once opens again offline and a font used once draws again offline. It neither
  precaches nor answers the app's own files, which the app serves from its own package,
  and it takes over at once (`skipWaiting`), so an app update never shows "Update ready".
  The WebView routes a service worker's own requests through a separate client:
  `MainActivity.kt` gives it one that hands requests for the app's origin to the
  WebView's client, so the worker's script loads from the app; every other request of the
  worker goes to the network as usual.
- **Local runs.** With the sites served on the development machine (`node
tools/serve-static.mjs dist-tmpl 4175` and so on) and forwarded with `adb reverse`, set
  the three variables to `http://127.0.0.1:<port>/` for the build and pass the matching
  CSP: `bunx tauri android build ... --config "$(node ../desktop/scripts/app-web.mjs --config)"`
  prints it from the same variables. The WebView refuses plain HTTP: rustls' Android
  library brings a network security config that allows it only to the hosts of
  certificate revocation lists. A debug build replaces that config with a copy that also
  allows `127.0.0.1` and `localhost`
  (`gen/android/app/src/debug/res/xml/network_security_config.xml`); a release build keeps
  the library's. The copy names the library version and a Rust test keeps it equal to
  `Cargo.lock`'s.

## Saving

wry's WebView sets no `DownloadListener`, so a download does nothing in the app. On
Android the shell saves and exports through the system's document picker instead
(`ACTION_CREATE_DOCUMENT`), the same File System Access path the desktop's dialogs use:

- **Page.** On Android `desktopPlatformOptions()` adds `documentPickers`, whose
  `showSaveFilePicker` calls `pick_save_document` with the suggested name, and the desktop's
  handle storage (`pathHandleStorage`), which keeps a document's address and name.
  Opening stays the file input (no `showOpenFilePicker`). Editor frames keep only the
  keychain and fetch: their exports reach the shell (`EditorContext.exportFile`), which
  saves them. iOS keeps the download until it has a picker of its own.
- **Picker.** `pick_save_document` asks the app's Kotlin plugin `DocumentPlugin`
  (`gen/android/app/src/main/java/com/gladoffice/app/DocumentPlugin.kt`) to start
  `ACTION_CREATE_DOCUMENT` with the name and the MIME type Android knows for its extension
  (`application/octet-stream` when it knows none, so the provider never adds another
  extension). It answers `null` when the user closes the picker (the page then treats it
  as cancelled), or the new document's `content://` address and the name the provider
  gave it (`OpenableColumns.DISPLAY_NAME`). The plugin takes the persistable write
  permission, so the same document can be saved again after a restart.
- **Writing.** `write_document` takes the bytes as its body and the percent-encoded
  address as the `uri` header, like `write_file`. The plugin opens the document only if
  Android's own list of the app's persisted permissions grants writing it (the user
  picked it), in mode `wt` (truncate; `w` where a provider has no `wt`), and hands the
  file descriptor to Rust, which writes the bytes and closes it. A document is rewritten
  in place, not replaced atomically: a provider offers no rename. Save then writes to the
  same document; Save As and a new file ask again. A write for want of room is refused with
  `disk-full:`, as in the desktop app (`a full device refuses the save with its own code`,
  `documents.rs`; `a save to a full phone says so`, `packages/platform/tests/desktop-ai.test.ts`).
- **A save that is cut.** Emptied, then written, a document would stay cut if the app were
  killed or the phone switched off in between. So the shell first keeps the new bytes and the
  document's address in one file in `no_backup/saves` of the app's private storage (Android never
  puts that folder in a backup), synced, then writes the document, then removes the file
  (`save`, `documents.rs`). At the next start, behind the page, it looks at each file left there
  (`finish_saves`) and reads its document. The user sees nothing of it: the document is whole
  again, and the tab with unsaved work comes back as after any crash.
  - _Cut_: a strict beginning of the new bytes, empty included, as they are written in order into
    the emptied document: written again. Any other document is whole, or another program's work
    since: it is left alone and the copy goes. Two things this rule does not tell: a cut document
    that another program shortened further or emptied before the next start is finished all the
    same, and one that a power cut left with zeros in it is not.
  - _Full device_: the copy needs as much room as the document for the moment of the save. Without
    it the save is refused with `disk-full:` before the document is touched. A document that
    fills up its own storage (a full card) is cut, and the save is refused as before: the user
    knows, the tab stays unsaved, and the copy goes.
  - _Moved, deleted or away_ (a card taken out): nothing is written anywhere else; the copy
    waits up to 30 days, then goes.
  - _No longer granted_: the copy goes at once. So with a provider that gives no lasting
    permission the document stays cut after a restart; the unsaved tab is what is left.
  - _Two saves_: the app has one window. One save or one finishing writes at a time, and a save
    made while a cut document is looked at wins. The plugin opens documents off Android's main
    thread, as a cloud provider may download one first; no save waits for that look.
  - iOS has no save yet. The desktop app never writes in place (desktop-atomic-save.md).
- **Name.** A name the user changed to another extension is refused by the platform's
  extension check before anything is written; the empty document the picker made stays.

## Mobile platform layer

What a phone shell (this Tauri app now, Tauri Mobile or Capacitor for the Beta mobile
shell) needs from `@gladoffice/platform`, so the page calls one interface and each shell
brings its own implementation. Opening and saving are the existing `Platform.files`;
sharing, persistent storage and background work are the subpath
`@gladoffice/platform/mobile` (`packages/platform/src/mobile.ts`), which nothing in the
initial bundle imports except the few lines `keepWhenStored` and `persistentStorageRequest` need. None of it
adds UI; a control that uses it is specced where it appears.

- **Pick files to open**: `Platform.files.open({ accept, multiple, record })`, as today.
  Web: `showOpenFilePicker` where the browser has it, else the file input. Android app:
  the file input (the system picker through wry). A future shell: its native picker as
  `pickers().showOpenFilePicker`, or keeps the file input.
- **Save and export**: `Platform.files.save(file, { saveAs, extensions })` and
  `Platform.files.export(file)`, as today; the suggested name is `file.name`, the type
  `file.mimeType`. Web: `showSaveFilePicker`, else a download. Android app:
  `pick_save_document` and `write_document` (Saving, above). A future shell: its save
  picker as `pickers().showSaveFilePicker` returning a `BrowserFileHandle`; on iOS a
  `UIDocumentPickerViewController` export.
- **Share a file**: `PlatformShare.share(file, { title, text })` answers `'shared'`,
  `'cancelled'`, or the `ExportMethod` of its fallback. Web: Web Share level 2,
  `navigator.share({ files })` when `navigator.canShare({ files })` accepts the file; the
  user closing the sheet (AbortError) is `'cancelled'`. When the browser has no file
  sharing, refuses this file, or `share` fails otherwise (no user activation left, a type
  it will not share), the fallback is `Platform.files.export(file)` (save picker or
  download), whose cancellation is `'cancelled'` and whose failure rejects. Android app:
  the WebView has no Web Share, so it falls back to the document picker export. A future
  shell: the system share sheet (Android `ACTION_SEND`, iOS `UIActivityViewController`).
- **Keep local copies**: `PlatformPersistence.persist()` answers `'persisted'` (it already
  was), `'granted'`, `'denied'` or `'unsupported'`; `estimate()` answers `{ usage, quota }`,
  or undefined where the browser does not tell. Web: `navigator.storage.persisted()`, then
  `persist()`, a thrown error reading as `'denied'`; `navigator.storage.estimate()`.
  **Who asks, and when** (owner decision, 2026-11-25): every web page of the app (the
  shell and its editor frames) asks once the first time it stores the user's data in its
  IndexedDB store: a setting, a recent file, a recovery copy, a My templates copy (the
  platform's web storage, `keepWhenStored` with `persistentStorageRequest` in
  `packages/platform/src/mobile.ts`). Deleting asks nothing. So a visitor who stores
  nothing is never asked, and every user who does is, on phones and computers alike. One
  ask per browser tab: a `sessionStorage` mark is shared by the shell and its same-origin
  editor frames. Not while something is full screen: Firefox leaves full screen for any
  permission request, which would end a slide show; a later write asks instead. The desktop
  app does not ask: its storage is its own.
  **What browsers do**: it is a request, never a guarantee. Chromium answers at once with no
  prompt, granting it from how the site is used (installed, bookmarked, much visited, or
  with notifications allowed) and refusing it otherwise; a later ask may get another answer.
  Firefox shows a permission prompt; Safari decides on its own, without a prompt. Granted,
  the data is kept when the device runs low on space; refused, it stays "best effort" and
  may be evicted then. Either way the user can still clear it (clearing site data, private
  windows), so the files a user saves stay the only lasting copy. No UI shows the answer.
  Acceptance: `the web app asks for persistent storage`, `it waits while something is full
screen and asks once per tab` (`packages/platform/tests/mobile.test.ts`).
  Android app: the WebView's own answer. A future shell: the same, or `'persisted'` when
  its storage is the app's own.
- **Work when backgrounded**: `PlatformBackground.onHidden(flush)` returns an unsubscribe;
  `PlatformBackground.keepAlive(task)` answers the task's result. Web: `onHidden` runs
  `flush` once each time the page hides, on `visibilitychange` to hidden or `pagehide`,
  whichever comes first, and again only after `visibilitychange` to visible or
  `pageshow`; a flush that throws or rejects is ignored. `keepAlive` holds a Web Lock of
  its own name (a random UUID, since locks are shared by every tab of the origin) while the task runs (Chromium does not freeze a page that holds one), and
  without `navigator.locks` just runs the task. Android app: the web implementation;
  Android may still stop the WebView soon after the app leaves the screen. A future shell:
  `onHidden` from the app's lifecycle (`onPause`, `sceneDidEnterBackground`); `keepAlive`
  as a short background task (Android `WorkManager` or a foreground service, iOS
  `beginBackgroundTask`).

`webMobileServices(platform)` returns the three web implementations, sharing's fallback
being that platform's `files.export`. The shell does not call `share`, `onHidden` or
`keepAlive` yet: its hidden-page autosave stays on `visibilitychange`
([quality.md](quality.md), Data safety) until the mobile shell moves it to `onHidden` with
each recovery copy inside `keepAlive`.

Acceptance (`packages/platform/tests/mobile.test.ts`): `shares a file through the system
share sheet when the browser accepts files`, `a closed share sheet is cancelled, not
exported`, `share falls back to export when navigator.canShare refuses files`, `share falls
back to export when the browser has no Web Share`, `share falls back to export when share
fails otherwise`, `a cancelled fallback export is cancelled`, `the persist request reports
already persisted, granted, denied and unsupported`, `a failing persist request reads as
denied`, `the storage estimate reports usage and quota, or nothing without the API`,
`flush hooks run once on hiding, by visibilitychange or pagehide`, `flush hooks run again
after the page shows and stop after unsubscribing`, `a failing flush hook does not stop the
others`, `keepAlive holds a Web Lock while the task runs and returns its result`, `keepAlive
runs the task without Web Locks`.

## In-app AI

The same as the desktop app ([ai.md](ai.md#desktop)), with two differences:

- **Keys.** Remember stores the configuration entry `ai-configuration` through the same
  `keychain_*` commands and `platform.keychain`; Rust still checks the entry name, the
  size and gives fixed error text. On Android the store is the Kotlin plugin
  `KeychainPlugin` (`gen/android/app/src/main/java/com/gladoffice/app/KeychainPlugin.kt`):
  an AES-256-GCM key generated in the Android Keystore (alias `gladoffice-settings`, never
  exported) encrypts each entry, and the app's private preferences `gladoffice-keychain`
  hold only the nonce and ciphertext, base64. An entry its key can no longer open (a reset
  Keystore, or preferences restored from a backup without the key) is removed and reads as
  none; any other failure is `unavailable` ("The system keychain is unavailable or
  locked."). No capability grants the plugin's own commands, so the page reaches it only
  through `keychain_*`. On iOS the commands use the iOS Keychain through keyring
  (`apple-native`), as on macOS.
- **Requests.** `fetch_*` work as on the desktop ([desktop-network.md](desktop-network.md)):
  reqwest with rustls, no OpenSSL, the same limits (HTTPS, or HTTP to `localhost` and
  `127.0.0.1`). Certificates are checked by the system: rustls-platform-verifier calls
  Android's trust manager through the JVM, so the app gives it the application context
  once (`certificate_checks` in `src/mobile.rs`), and its Kotlin part comes from
  rustls' Maven archive at the version `Cargo.lock` names (a Rust test keeps them equal).
- **Wording.** The settings panel words Remember and its messages for the device
  (`rememberMobile` and the other `*Mobile` strings: "this device's secure storage",
  "Clear GladOffice's storage in your device settings"), not for a desktop keychain app;
  the custom endpoint's help says the app sends requests itself.

The CSP (`tauri.conf.json`, `BASE_CSP` with our sites, as `app-web.test.mjs` checks) has
the template, picture and font sites (Templates, pictures and fonts, above). On Android the IPC uses the WebView's `postMessage`, not the
`ipc:` scheme, and the page is served from `http://tauri.localhost`.

## Building

`apps/mobile/src-tauri/gen/android` is the project `tauri android init` made (Tauri CLI
2.12), committed as Tauri recommends; only `gen/schemas` stays ignored. Its additions:
`KeychainPlugin.kt`, the rustls Maven repository and dependency, and ProGuard keeps for
both. `apps/desktop/scripts/icons.mjs` draws the launcher icons (shell.md, Brand mark).
The adaptive icon uses the transparent foreground's alpha for its monochrome layer.

```bash
export ANDROID_HOME=~/Android/Sdk NDK_HOME=~/Android/Sdk/ndk/27.0.12077973
export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64
cd apps/mobile && bunx tauri android build --debug --apk --target aarch64 --target x86_64
# gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
```

The Rust Android targets, NDK 27, Java 21 and SDK platform 37 are needed. Release
builds need a signing key (not set up).

## Testing with a local provider

The app's requests may use HTTP only to `localhost` and `127.0.0.1` (the device's own),
and that rule stays as it is for tests. A fake provider on the development machine is
reached with `adb reverse tcp:8787 tcp:8787`, which makes the device's `127.0.0.1:8787`
the host's; the custom endpoint is then `http://127.0.0.1:8787/v1`. Nothing in the app
allows the emulator's `10.0.2.2` alias for the host.

## Remaining

- **iOS.** Not built (needs macOS and Xcode): `tauri ios init`, then check the keyring
  iOS Keychain backend, the WebView's file input and the phone layout. The crate and the
  page are written for it (`cfg(mobile)`, the mobile capability lists iOS, the flag is set
  by the same plugin), and the iOS settings wording may need its own "clear storage" text.
- **Mobile platform layer.** The native sharing, lifecycle and background-task
  implementations of `@gladoffice/platform/mobile` (Mobile platform layer, above) belong to
  the Beta mobile shell, with the shell's hidden-page autosave moved onto `onHidden` and
  `keepAlive`.
- **Content origin.** Outside content (embeds, the SVG runner, presenting) needs a
  content origin the app serves itself, as the Electron app's `gladoffice-content` scheme;
  the Tauri one went with the desktop's Tauri project.
- **Files from other apps.** Opening files shared from other apps (intents) is not
  wired, and the iOS app has no save path yet (a download does nothing in WKWebView
  either; it needs `UIDocumentPickerViewController` export).
- **Release**: signing, version codes, Android native notices (the Linux inventory in
  `apps/desktop/scripts/native-notices.mjs` does not cover the Android crate graph or the
  Maven artifacts), and backup rules (the encrypted preferences need not be backed up).

## Acceptance (test names)

Rust (`cargo test` in `apps/mobile/src-tauri`, when mobile is scheduled):
`every_command_is_allowed_only_for_the_main_windows_own_content`,
`a_byte_body_arrives_raw_or_as_the_json_array_android_sends`,
`the_android_build_ships_the_certificate_checks_cargo_locked`,
`the_android_plugin_refusals_read_as_fixed_text`,
`the_document_plugin_refusals_read_as_fixed_text`,
`a_picked_document_is_written_whole_through_its_descriptor`,
`a_save_killed_in_the_middle_is_finished_at_the_next_start` (Linux: the test ends a second process
in the middle of its write),
`only_a_document_the_save_left_cut_is_finished`,
`a_save_made_while_a_cut_one_is_looked_at_wins`,
`a_save_the_user_was_told_failed_is_not_finished_later`,
`a_cut_save_waits_for_a_document_that_is_away_and_is_dropped_for_one_no_longer_granted`,
`a_save_that_cannot_be_kept_first_leaves_the_document_as_it_was`,
`the_mobile_app_claims_no_file_types_it_cannot_open_yet`,
`only_a_debug_build_reaches_the_local_test_sites_over_http`.

Platform (`packages/platform/tests/desktop-ai.test.ts`): `keeps the keychain and fetch and
opens files as a browser does`, `an editor frame reads the mobile app from its top window`,
`saves and exports on Android through the system's document picker`, `keeps a saved
document's address across restarts and saves to it again`, `the iOS app and editor frames
save as a browser does`.

Build (`apps/desktop/scripts/app-web.test.mjs`): `the apps load templates,
pictures and fonts from our own sites`, `a local run may name other sites and gets a CSP
for them`, `the mobile app builds with the sites and allows only them in the CSP`.

Service worker (`apps/web/tests/service-worker.test.ts`): `registers the sites-only worker
in the mobile app and none in the desktop app`; (`service-worker-cache.test.ts`) `a
sites-only worker keeps the sites' files and leaves the app's own alone`.

AI (`packages/ai-web/tests/mobile-ai.test.ts`): `names the device's secure storage, never a
keychain app or a browser`; (`desktop-ai.test.ts`) `says the Instructions are stored on
this device, not in a browser`.

Smoke test (2026-10-17, Android 16 emulator, x86_64 Google APIs image, the debug APK,
driven over Playwright's Android WebView API): the app starts with the phone layout
(412 by 839 CSS pixels, no horizontal scroll) and `platform.app` is `mobile`; AI controls
stay hidden until AI settings are saved; the settings dialog fits the screen and shows the
mobile wording; a custom provider (`http://127.0.0.1:8787/v1` through `adb reverse`) with
Remember saves "Saved in this device's secure storage"; `gladoffice-keychain.xml` holds
only base64 ciphertext and a recursive search of the app's data directory (WebView
IndexedDB and storage included) finds neither the key, its base64 nor the model name;
after a force-stop the settings come back with the key; a new document's dock sends a
chat that reaches the fake provider (no `Origin` header, a 44 KB body through Android's
JSON IPC) and shows its streamed reply, with Send in view and the composer above the
keyboard; Forget empties the stored entry. From Rust on the device: `api.anthropic.com`
answers 401 to a bogus key, `badssl.com` answers, `self-signed.badssl.com` and
`expired.badssl.com` are refused, `http://10.0.2.2` is refused by the URL rule. A `.docx`
in Downloads opens through Open file and the system picker.
