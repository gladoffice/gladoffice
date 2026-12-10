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
  percent-encoded (`encodeURIComponent`), as `write_file` and `fetch_send` do;
  `native::request_meta(&request)` reads it (`Null` without the header).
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
- **Known limit:** when Tauri's custom IPC protocol fails on a page, Tauri falls back to
  `postMessage` for the rest of that page and sends a byte array as JSON numbers, as it
  does for `write_file`. Raw bodies then cost several times their size; this is Tauri's
  behaviour for every raw command and is not detected here.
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

Rust side: `cargo test --lib native::tests::frame_throughput -- --ignored --nocapture`
(encode a frame with a small JSON head, decode it; median of 3 runs; the test profile,
unoptimized, so a release build is no slower). 2026-12-10, load average 23.7 on 20 cores:

| payload | median   | throughput |
| ------- | -------- | ---------- |
| 1 MB    | 0.55 ms  | 1,808 MB/s |
| 16 MB   | 10.18 ms | 1,572 MB/s |
| 64 MB   | 45.49 ms | 1,407 MB/s |

The frame costs one copy of the payload, about 10 ms per 16 MB on a loaded machine. The
webview's own IPC copy is the number still to measure: in the app's developer console,
`await invokeNative('native_echo', new Uint8Array(16 << 20))` (from
`@gladoffice/platform/native-compute`) timed three times per size, or the same through
`__TAURI_INTERNALS__.invoke('native_echo', bytes)`.

## Features

Each feature appends its section here: what runs natively, its commands, its caps part,
its fallback and its numbers.

### OCR (Tesseract)

What runs natively: the page recognition of `@gladoffice/ocr` (the PDF editor's OCR and the
image editor's Recognize text) runs Tesseract 5 in the app's own process instead of
tesseract.js. Everything around it stays in the page: rendering, the best-orientation passes,
the page pool (Multi-core OCR) and the text layer. A native worker replaces only the
per-page `recognize` call inside that pool; its answer has tesseract.js's block, paragraph,
line and word shape, so `wordsOf` reads both alike.

The library (owner, 2026-12-10; Tesseract Apache-2.0, Leptonica BSD-2-Clause):

- `apps/desktop/scripts/tesseract.mjs build <folder>` builds Leptonica 1.85.0 and Tesseract
  5.5.1 from their pinned source tarballs (SHA-256) with CMake into one shared library with
  Leptonica linked in: `libtesseract.so.5` (Linux), `libtesseract.5.dylib` (macOS),
  `tesseract.dll` (Windows). Minimal features: no image codecs (the app hands over decoded
  pixels), no curl, no archive, no OpenCL, no OpenMP (the page pool is the parallelism), no
  training tools. The release workflow runs it before the bundle; the bundles ship the folder
  as they ship ONNX Runtime's (`/usr/lib/gladoffice/tesseract`, `Resources/tesseract`,
  `tesseract\` beside the exe).
- The app opens it at run time (`libloading`, Tesseract's C API). Without the bundled copy it
  tries an installed Tesseract 5 (`libtesseract.so.5`; Homebrew's `libtesseract.5.dylib`;
  `libtesseract-5.dll` on the DLL path), so an unpackaged build has the same code path.
  `GLADOFFICE_TESSERACT_LIB` names the file directly (tests, measurement).

Language data: the same `tessdata_fast` files the web app serves
(`pdf/tessdata/<hash>/<lang>.traineddata.gz`, apps/pdf/vite.gladoffice.ts), read from the
app's own embedded assets and unpacked once into the app's cache folder under the same
`<hash>`. Never a download. One language is handed to Tesseract from memory
(`TessBaseAPIInit5`, the file read by Rust), so any cache folder name works; several
languages are read by Tesseract itself from the folder (it loads a second language from files
only), through its narrow `fopen`: on Windows, when the cache folder's name is not ASCII (a
user name in Chinese), the folder is reached by its 8.3 short name (`GetShortPathNameW`). The
files are never copied to a shared folder such as `%ProgramData%`: another local user could
put a crafted file there, and Tesseract's parser trusts its files. Without a short name (8.3
names turned off on that drive) tesseract.js reads the page.

Commands:

- `native_ocr_recognize`: raw body = the page image; `x-native-meta`
  `{ "format": "png" | "rgba" | "grey", "width", "height", "langs": ["eng"], "tessdata":
"pdf/tessdata/<hash>", "psm"?: 6, "dpi"?: 300 }` (`width` and `height` for raw pixels only).
  Answers UTF-8 JSON `{ "blocks": [{ "paragraphs": [{ "lines": [{ "words": [{ "text",
"bbox": { "x0", "y0", "x1", "y1" }, "confidence" }] }] }] }] }`. PSM defaults to 6 (single
  block), Tesseract's API default and so tesseract.js's; a `psm` outside 0 to 13 is refused
  (Tesseract does not check it); without `dpi` Tesseract estimates
  the resolution, as it does for tesseract.js with a canvas PNG. With a numeric `"job"` in
  the meta, the page's progress comes as the event `native-ocr-progress` `{ "job",
"progress": 0-100 }` (Tesseract's progress monitor, steps of 5 or more, then 100), which
  the native worker hands on as tesseract.js's `recognizing text` progress
  (`onNativeEvent` in `@gladoffice/platform/native-compute`).
- `native_ocr_release`: meta `{ "langs", "tessdata" }`; ends one idle engine of that
  language set (the page pool ending one worker).

Engines: one Tesseract instance per worker of the page pool, kept idle per language set
after a page and reused, so a pool of four reads four pages at once on four instances; each
call runs on a blocking thread.

Caps part: `"ocr": { "version": "5.5.1", "library": "bundled" | "system", "langs": [...] }`,
or `null` when no library opens; `langs` are the language files in the app's assets.
`createOcrWorker` takes the native path when the caps list every language asked for; a page
that fails natively (library, data, decode) is read by tesseract.js instead, on a worker
created on first need (`withNativeFallback`, label `ocr`).

Acceptance criteria:

- Rust (`src/native/ocr.rs`): `recognize_reads_a_rendered_english_line`,
  `a_raw_grey_image_reads_like_its_png`, `meta_without_langs_is_an_error`,
  `language_data_unpacks_once_into_the_cache`, `asset_paths_list_the_languages`,
  `a_release_during_a_page_ends_that_engine_when_it_comes_back` (a worker ended while its page
  is read: that engine ends when the page is done, never stays idle for good),
  `a_page_reports_its_progress_and_two_languages_read_from_files`; the test cache folder's
  name is not ASCII (two Chinese characters), so every recognition test loads from memory
  under such a name.
- Vitest (`packages/ocr/tests/native.test.ts`): `uses native when caps list every language`,
  `stays on tesseract.js when there are no caps or a language is missing`,
  `falls back to tesseract.js when a native page fails`,
  `terminate releases one native engine`, `a native page reports its progress as tesseract.js does`.

Measured 2026-12-10 on this machine (20 cores), the 12-page French report of Multi-core OCR
drawn at 300 dpi in grey (`pdftoppm -r 300 -gray`), `fra`, PSM 6, the same PNG files on both
sides, engines or workers loaded before timing, other agents keeping the load at 30 to 60.
Native: the library built by `tesseract.mjs` (Linux x64), `ocr_throughput` in `ocr.rs`
(PNG decode included). tesseract.js 7: Node `worker_threads`, the app's SIMD LSTM core.

| Engines | Native, 3 runs (load)                 | tesseract.js, 3 runs (load)           | Words        |
| ------- | ------------------------------------- | ------------------------------------- | ------------ |
| 1       | 40.7 s (49), 26.3 s (49), 22.6 s (41) | 83.1 s (57), 81.1 s (53), 92.3 s (59) | 3,862; 3,860 |
| 4       | 9.2 s (32), 11.3 s (31), 30.6 s (35)  | 19.9 s (60), 16.9 s (53), 34.3 s (47) | 3,862        |

At similar load one native engine reads the 12 pages about 3× sooner (81 → 26 s) and four
about 2× (17 → 9 to 11 s); the words agree to 2 in 3,860. The load makes single runs noisy
(30.6 s); a quiet-machine run and the webview round trip (PNG through the raw-body IPC,
about 1 MB a page) are left.

Memory (`ocr_memory` in `ocr.rs`, `fra`, resident size against before the first engine,
glibc's allocator, so later engines partly reuse freed pages): 1 engine +15 MB loaded and
+38 MB after a 300 dpi page; 2 engines +33 MB, 3 +60 MB, 4 +64 MB after each has read a page.
About 15 to 20 MB an engine, against about 160 MB a tesseract.js worker (Multi-core OCR):
four native engines hold about a tenth of four workers' memory. The page pool plans with
`nativeOcrWorkerMb` (20 MB plus 3 MB a megapixel) when `nativeWorkerMbFor(langs)` says the
worker is native, else with tesseract.js's `ocrWorkerMb`. Leptonica's messages are off
(`setMsgSeverity(L_SEVERITY_NONE)` when the library exports it, else its warnings are
compiled out), so a new engine writes nothing to the app's error output.
