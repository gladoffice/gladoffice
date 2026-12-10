<!-- SPDX-License-Identifier: Apache-2.0 -->

# Native compute in the desktop app

The desktop app (`apps/desktop`, Tauri 2; [desktop.md](desktop.md)) runs heavy work in
native code where native is measurably faster: AI inference (ONNX Runtime), the sheets
engine and the office conversions through an installed LibreOffice. The web build and the
mobile app keep their WASM paths unchanged (owner decision, 2026-12-10, pulling forward the
Beta item "Native compute in the desktop app", TODO.md). This page is the shared frame;
each feature adds its own section below, appending only.

## Why and the fallback rule

- **Native is an accelerator, never a requirement.** Every native path has a WASM path that
  gives the same result (within the feature's stated tolerance). The page calls the native
  path through `withNativeFallback(native, wasm, label)`: on any rejection (the command is
  missing in an older app, the native library failed to load, the input was refused, the
  call threw) the WASM path runs instead, and a warning is written to the console once per
  label. The user sees no dialog and no notice; the result is the same, only slower.
- **A feature uses native only when the probe says so.** `nativeCaps()` answers what the
  app offers; a feature whose part is `null` or `false` never calls its native commands.
- **No new runtime requests.** Native code reads only what the app bundles or what is
  installed on the user's system (an ONNX Runtime provider, LibreOffice); it never
  downloads anything ([AGENTS.md](../../AGENTS.md), No third-party requests at runtime).
- **New third-party libraries** need the owner's OK and an entry in `NOTICE` and
  [desktop-native-notices.md](desktop-native-notices.md). Allowed for this work (owner,
  2026-12-10): `ort` with the ONNX Runtime shared library, DirectML on Windows, and an
  installed LibreOffice (found, not bundled). CUDA is never bundled.

## Capability probe

`native_caps` (`apps/desktop/src-tauri/src/native/mod.rs`) answers JSON:

```text
{
  "version": 1,
  "onnx": { "providers": ["cpu", "cuda", "directml", "coreml"] } | null,
  "sheets": true | false,
  "libreoffice": { "path": "/usr/bin/soffice", "version": "25.8.2" } | null
}
```

- `version` rises only on an incompatible change of this shape; the page treats an
  unknown higher version as no native compute.
- Each feature module contributes its part through one function
  `pub fn caps() -> serde_json::Value`; until a feature module exists, the bridge answers
  `null` (or `false` for `sheets`) for it.
- On the page, `nativeCaps()` (`@gladoffice/platform/native-compute`) answers `null` in a
  browser, in the mobile app, when the probe fails (an app too old to have the command)
  and when the opt-out is set. It asks the app once per page and keeps the answer.

## IPC: bytes never go through JSON

Tauri's JSON IPC turns a byte array into an array of numbers, several times larger and far
slower. Large buffers therefore travel raw:

- **Request:** the command takes `request: tauri::ipc::Request<'_>`; the bytes are the
  raw body (`InvokeBody::Raw`, read with `crate::body_bytes`, which also accepts the
  Android JSON array) and the metadata is JSON in the `x-native-meta` header,
  percent-encoded (`encodeURIComponent`), as `write_file` and `fetch_send` do.
- **Response:** `tauri::ipc::Response::new(bytes)`, which the page receives as an
  `ArrayBuffer`. When the command must return metadata too it returns a **frame**:

  | bytes   | content                                    |
  | ------- | ------------------------------------------ |
  | 0–3     | `n`, the JSON's length, unsigned 32-bit LE |
  | 4–4+n   | the metadata, UTF-8 JSON                   |
  | 4+n–end | the payload bytes                          |

  `native::encode_frame(meta, bytes)` writes it in Rust; `decodeFrame(bytes)` on the page
  reads it without copying the payload (a view of the same buffer). A frame whose length
  runs past its end, or whose JSON does not parse, is an error, which the fallback turns
  into the WASM path.

- **Commands** are named `native_<feature>_<verb>` (e.g. `native_onnx_run`), one line each
  in `lib.rs`'s `generate_handler!`, in `build.rs`'s `COMMANDS` and in
  `capabilities/default.json` (`allow-native-<feature>-<verb>`). The mobile capability
  grants none of them.
- **Heavy work never blocks the IPC thread:** a command that computes is `async` and runs
  its work in `tauri::async_runtime::spawn_blocking`.

## Opt-out

Every native path will be switchable off in Settings (Beta UI). Until then the
localStorage key `gladoffice.native.off`, set to `"1"`, makes `nativeCaps()` answer `null`
for the rest of the page's life (read when the page first asks), so every feature runs its
WASM path. It exists for A/B measurement and as the user's escape hatch.

## Measurement rule

A native path ships only with numbers. Each feature measures native against WASM on the
reference machine (20 cores, RTX 3050 Ti, Linux): the same input, three runs each, the
machine's load average noted, and writes median and spread into its section below. A
native path that is not faster for the typical input is not used for it.

### IPC throughput (the bridge)

`native_echo` returns its raw body unchanged; it exists to measure the round trip of 1, 16
and 64 MB in the real app's webview. The webview cannot run headless here (no window may
be opened on the development machine), so the round trip is measured at the first desktop
build that runs on a test machine; until then only the Rust side is measured.

Rust side (`cargo test --release --lib native::tests::frame_throughput -- --nocapture`,
2026-12-10, load average noted in the run): see the numbers recorded in
[Measured](#measured).

#### Measured

To be filled by the bridge with the numbers of its run.

## Features

Each feature appends its section here: what runs natively, its commands, its caps part,
its fallback and its numbers.

### LibreOffice

The desktop app converts the legacy and open office formats (doc, rtf, odt, ppt, odp,
xls, ods and back; Pages, Numbers, Keynote, Visio and Publisher open-only) through the
**LibreOffice installed on the user's system** instead of the WebAssembly converter
(owner decision, 2026-12-05). LibreOffice is found, never bundled or downloaded (bundling
is a later decision); the web build and the mobile app keep the WebAssembly converter
([architecture.md](architecture.md), The converter).

- **Finding it** (`apps/desktop/src-tauri/src/native/libreoffice.rs`, `find`): the first
  `soffice` (or `libreoffice`; `soffice.com`, `soffice.exe` on Windows) on `PATH`, then the
  usual install places: `/usr/bin/soffice`, `/usr/lib/libreoffice/program/soffice`,
  `/usr/lib64/…`, `/opt/libreoffice/program/soffice`, `/usr/local/bin/soffice`;
  `/Applications/LibreOffice.app/Contents/MacOS/soffice`;
  `C:\Program Files\LibreOffice\program\soffice.com` (then `.exe`, then `Program Files (x86)`).
  Flatpak and Snap builds are not used: their sandboxes see neither our temporary folder
  nor our profile. `soffice --version` (20 s at most) gives the version; a LibreOffice
  that does not answer one is treated as absent. Looked for once per run of the app.
- **Caps part:** `libreoffice::caps()` answers `{ "path", "version" }` or `null`.
- **Command** `native_libreoffice_convert`: the document is the raw body, the metadata
  `{ from, to, filter? }` (the converter's own `FILTERS` name). `from` and `to` must be
  among the converter's formats and the filter a plain name (letters, digits, space,
  `._-()`; no `:`, so no filter options); anything else is refused. Answers the converted
  bytes; an error when LibreOffice wrote no file.
- **How it runs:** one headless `soffice --convert-to <to>:<filter> --outdir` per call, in
  `spawn_blocking`, in a folder of our own (`$XDG_RUNTIME_DIR/gladoffice-libreoffice` on
  Linux, where `/tmp` is shared by every user; the user's temporary folder elsewhere;
  created `0700`). The job's input and output folder is removed when the call ends,
  however it ends.
- **Profiles:** never the user's own. Each call takes an idle profile from a pool or makes
  a new slot (`profile-<n>`), so concurrent calls never share one; a warm profile saves
  about 0.2 s a call (Measured). Every profile is seeded before its first start with
  `MacroSecurityLevel` 3, `DisableMacrosExecution` true and `BlockUntrustedRefererLinks`
  true: **document macros never run**. A stale `.lock` from a killed run is removed before
  a new slot starts.
- **Timeout:** 180 s. Past it the whole process group is killed (the `soffice` launcher
  starts `soffice.bin` as its child; on Windows `taskkill /T`), the profile is deleted
  (it may be half written) and the call fails.
- **Page side** (`packages/office-convert`, `convert` and `available`): when
  `nativeCaps().libreoffice` is set, `convert` calls the command through
  `withNativeFallback(native, wasm, 'LibreOffice')`, so any native failure runs the
  WebAssembly converter instead; `available` answers true for every pair the converter
  knows. A conversion cancelled while LibreOffice runs is not answered (the process runs
  to its end; its result is dropped).
- **Notices:** an installed LibreOffice is not distributed with the app, so it needs no
  entry in `NOTICE` or [desktop-native-notices.md](desktop-native-notices.md) until it is
  bundled.

Acceptance criteria: native (`cargo test --lib native::libreoffice`):
`reads_the_version_soffice_prints`,
`only_the_converters_formats_and_plain_filter_names_reach_soffice`,
`a_profile_path_becomes_a_file_url`, `caps_answers_the_installed_libreoffice_or_null`,
`converts_legacy_and_open_formats_to_ooxml`, `writes_legacy_formats_too`,
`profiles_never_run_document_macros`,
`a_document_libreoffice_cannot_read_never_answers_empty_bytes`,
`concurrent_conversions_each_get_their_own_profile`,
`a_conversion_past_its_time_is_killed_and_cleaned_up` (the conversions skip without an
installed LibreOffice); Vitest (`packages/office-convert/tests/native.test.ts`): `uses the
installed LibreOffice when the app has one, with the target filter`, `falls back to the
WebAssembly converter when the native conversion fails`, `keeps the WebAssembly converter
where the app has no LibreOffice, and on the web`, `offers conversions the installed
LibreOffice can do even without the WebAssembly modules`, `a cancelled conversion is not
answered, even when LibreOffice finished`.

#### Measured (LibreOffice)

2026-12-10, LibreOffice 26.2.5.2, load average about 22 (other agents' builds running).
Native: `cargo test --lib native::libreoffice::tests::measure -- --ignored --nocapture`
(debug build; the time is almost all LibreOffice's), four calls per file, the first with a
new profile.

| File (fixture)                      | Native, new profile | Native, warm (3 runs) | WebAssembly (recorded)       |
| ----------------------------------- | ------------------- | --------------------- | ---------------------------- |
| `legacy-sample.doc` → docx (10 KB)  | 643 ms              | 402, 361, 482 ms      | 1.3–2.5 s start + conversion |
| `matrix.xls` → xlsx (6 KB)          | 502 ms              | 321, 382, 361 ms      | about 1.6 s from cold        |
| `legacy-sample.ppt` → pptx (451 KB) | 563 ms              | 362, 382, 382 ms      | 1.3–2.5 s start + conversion |

The WebAssembly converter runs only in a browser page (a threaded module in a hidden
frame); there is no Node path to time it in the same harness, so its column is the
numbers recorded in `tools/lo-wasm/README.md` (Measurements, Chromium, a fresh page per
file, module already downloaded). Against the first file of a family, native is about
2–4× faster even before the module's first-use download (about 26 MB brotli) is counted.
A later file in the same page skips WebAssembly's start (load 0.25–1.7 s plus save
0.05–0.6 s recorded), so for small files a warm WebAssembly module can be as quick as a
warm native call (about 0.35 s, mostly LibreOffice's own start); a same-harness
comparison of warm runs needs the desktop app on a test machine and is still to do.
