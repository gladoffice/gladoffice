<!-- SPDX-License-Identifier: Apache-2.0 -->

# Mobile app

The mobile app is the desktop app's Tauri crate (`apps/desktop/src-tauri`) and the same
static web build, packaged for Android, and later iOS (owner decision, 2026-10-17: one
app and one page, KISS). Its interface is the web app's phone layout in the system
WebView. It runs the in-app AI with the user's own key (mode 1, [ai.md](ai.md)); outside
AI harnesses (mode 2, the bridge) are not offered on mobile.

## What differs from the desktop

The Rust registers the same commands on every platform, so `build.rs`, the handler list
and the page's calls stay one list. A capability per platform decides what the window may
call:

| Capability                  | Platforms             | Grants                                                                                        |
| --------------------------- | --------------------- | --------------------------------------------------------------------------------------------- |
| `capabilities/default.json` | Linux, macOS, Windows | every app command                                                                             |
| `capabilities/mobile.json`  | Android, iOS          | `keychain_get`, `keychain_set`, `keychain_delete`, `fetch_send`, `fetch_read`, `fetch_cancel` |

- **No file associations.** `tauri.android.conf.json` and `tauri.ios.conf.json` empty the
  desktop's `bundle.fileAssociations`, so the app does not offer to open documents from
  other apps until it can (see Remaining).
- **Left out.** The file dialog, single-instance and window-state plugins are desktop
  dependencies only. The bridge endpoint (socket, manifest, router) is not compiled;
  `bridge_receive` and `bridge_send` answer "The mobile app has no bridge endpoint.", and
  `pick_open_files` and `pick_save_file` that it has no native file dialog. The page never
  calls them there.
- **The page knows.** The app's plugin `gladoffice-mobile` (`src/mobile.rs`) sets
  `window.__GLADOFFICE_MOBILE__` before the page runs; `isTauriMobile()` in
  `@gladoffice/platform` reads it, in an editor frame from the top window. `platform.app`
  is then `'mobile'` (`'desktop'` in the desktop app, absent in a browser).
- **Files.** The shell keeps the browser's paths: the file input to open, a download to
  save, IndexedDB for recents and recovery. Android's WebView offers the file input
  through the system picker (wry's `onShowFileChooser`). Saving by download and opening
  files from other apps (intents) are not done yet (see Remaining).
- **System bars.** Android 15 and later draw apps edge to edge. `MainActivity.kt` pads the
  content view by the system bars, display cutouts and the keyboard, so the page's phone
  layout fits between them and the dock's composer stays above the keyboard.
- **Bridge.** On mobile the shell starts neither the desktop bridge listener nor the
  extension's window listener.
- **IPC.** Android's IPC has no raw request bodies: bytes arrive as a JSON array of
  numbers. `fetch_send`, `write_file` and `bridge_send` accept both (`body_bytes` in
  `lib.rs`).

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
  the custom endpoint's help says the app sends requests itself. Jev through TypeSafe is
  offered as on the desktop.

The CSP is the desktop's. On Android the IPC uses the WebView's `postMessage`, not the
`ipc:` scheme, and the page is served from `http://tauri.localhost`.

## Building

`apps/desktop/src-tauri/gen/android` is the project `tauri android init` made (Tauri CLI
2.12), committed as Tauri recommends; only `gen/schemas` stays ignored. Its additions:
`KeychainPlugin.kt`, the rustls Maven repository and dependency, and ProGuard keeps for
both. The launcher icons come from `bunx tauri icon <1024-pixel PNG of
scripts/app-icon.svg>`.

```bash
export ANDROID_HOME=~/Android/Sdk NDK_HOME=~/Android/Sdk/ndk/27.0.12077973
export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64
cd apps/desktop && bunx tauri android build --debug --apk --target aarch64 --target x86_64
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

- **Size (owner decision).** The app embeds the whole `dist` like the desktop app: about
  1.8 GB on 2026-10-17, of which templates 1.4 GB and fonts 322 MB, so the debug APK is
  about 1.8 GB per ABI. Phone stores and phones need far less (Google Play: 200 MB for the
  base module). Options: build the mobile `dist` with the template and font sites
  (`GLADOFFICE_TEMPLATES_URL`, `GLADOFFICE_IMAGES_URL`, `GLADOFFICE_FONTS_URL`, own domains, adding them to the
  CSP), ship a smaller set, or Play asset packs.

- **iOS.** Not built (needs macOS and Xcode): `tauri ios init`, then check the keyring
  iOS Keychain backend, the WebView's file input and the phone layout. The crate and the
  page are written for it (`cfg(mobile)`, the mobile capability lists iOS, the flag is set
  by the same plugin), and the iOS settings wording may need its own "clear storage" text.
- **Saving files** on Android: wry's WebView sets no `DownloadListener`, so a download
  does nothing; Save needs one, or a save command through the system's document picker. Opening
  files shared from other apps (intents) is not wired either.
- **Release**: signing, version codes, Android native notices (the Linux inventory in
  `apps/desktop/scripts/native-notices.mjs` does not cover the Android crate graph or the
  Maven artifacts), and backup rules (the encrypted preferences need not be backed up).

## Acceptance (test names)

Rust (`cargo test` in `apps/desktop/src-tauri`):
`every_app_command_is_allowed_only_for_the_main_windows_own_content`,
`the_mobile_app_allows_only_the_keychain_and_requests`,
`a_byte_body_arrives_raw_or_as_the_json_array_android_sends`,
`the_android_build_ships_the_certificate_checks_cargo_locked`,
`the_android_plugin_refusals_read_as_fixed_text`,
`the_mobile_app_claims_no_file_types_it_cannot_open_yet`.

Platform (`packages/platform/tests/tauri-ai.test.ts`): `keeps the keychain and fetch but
opens and saves files as a browser does`, `an editor frame reads the mobile app from its
top window`.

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
