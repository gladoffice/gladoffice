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

## Image encoding

AVIF out (Image editor's Save as and Export, Batch images, Batch convert;
[image-editor.md](image-editor.md), AVIF out) runs in the desktop app with rav1e through
`ravif` (owner decision, 2026-12-10), on all cores. The web build keeps jSquash's
single-threaded libavif/libaom WebAssembly in the format workers. JPEG XL is not added:
its encoder (libjxl) is a C++ build with CMake, not a simple dependency.

- **Command:** `native_image_encode` (`src/native/image_encode.rs`). Raw body: the
  picture's RGBA, 8 bits a channel, unassociated alpha, row by row. Metadata:
  `{ "width", "height", "format": "avif", "quality" }`. Answer: the AVIF file's bytes. A
  size that does not match the bytes, an empty picture, a side over 16,384 or more than
  64 Mpx, a quality that is not a number or another format is an error (the page then
  encodes with WASM); a quality outside 0–100 is clamped. The release build aborts on a
  panic, so every input is checked before rav1e sees it, and the tests encode 1 × 1, thin,
  odd-sized and partly or fully transparent pictures at every quality. Quality 100 is the
  web encoder's finest setting, not lossless; the app's 100 matches its size and SSIM
  (Calibration).
- **Caps part:** `"imageEncode": ["avif"]`; an app before this answers no `imageEncode`,
  which the page reads as none.
- **The same setting gives the same file.** `quality` is the web encoder's 0–100 scale
  (libavif's): libavif turns it into libaom's 0–63 quantizer, `⌊((100 − q) × 63 + 50) / 100⌋`,
  which libaom maps to AV1's quantizer index (`4 × n`, 249 and 255 at the top). rav1e
  writes 4:4:4 chroma where libaom writes 4:2:0, so at the same index its files are about
  35% larger and finer. The app therefore encodes a calibrated number of index steps
  coarser (`INDEX_STEPS`: 13 at quality 20, 16 at 40, 22 at 60, 26 at 80, 16 at 90, 10 at
  95, 4 at 100; straight lines between the points along libaom's index, the end values
  held outside them) and picks the ravif quality whose own mapping gives that index. A
  picture saved at any calibrated quality then has the web encoder's size within 5%
  (Calibration below); a higher quality never gets a coarser index.
  Speed 6 and 8-bit output, as the web encoder's defaults. An opaque picture gets no alpha
  plane (ravif, as libavif); the alpha plane uses the same quality, as the web encoder's
  `qualityAlpha: -1`.
- **Threads:** rayon's global pool, one thread per core, shared by the pictures a batch
  encodes at once, so parallel lanes never multiply the threads. rav1e splits a picture
  into tiles and encodes them in parallel.
- **The page's side:** `encodeAvif` (`packages/image-editor/src/formats/avif-native.ts`)
  runs on the page, where the IPC is, before the format worker would be asked: native when
  `nativeCaps().imageEncode` includes `avif`, through `withNativeFallback` to the format
  worker's WASM encoder. No worker needs a port: every AVIF request starts on the page
  (`encodeLayers`, which Save, Export and both batch dialogs use).
- **Build:** rav1e's x86-64 assembly needs `nasm` at build time (Linux and Windows CI install
  it); the release profile builds rav1e at `opt-level = 3`, the rest of the app stays at
  `"s"`.

Acceptance criteria:

- Rust (`cargo test --lib native::image_encode`): `an_opaque_picture_encodes_as_avif`,
  `a_transparent_picture_keeps_an_alpha_plane`, `higher_quality_is_larger`,
  `wrong_sizes_are_refused`, `the_quality_scale_follows_libavifs_quantizer`,
  `a_higher_quality_never_gets_a_coarser_index`, `tiny_odd_and_thin_pictures_encode`,
  `every_quality_encodes`, `mixed_alpha_keeps_an_alpha_plane`.
- Vitest (`packages/image-editor/tests/avif-native.test.ts`): `the browser encodes with
WASM and never asks the app`, `an app without a native AVIF encoder encodes with WASM`,
  `the desktop app encodes natively: the RGBA bytes raw, the settings as metadata`,
  `a native failure falls back to WASM`.

### Measured (2026-12-10)

20 photos (the style site's photo pictures, scaled and cropped to 1200 × 900, raw RGBA),
quality 60 (the Image editor's AVIF start), three runs each, one picture at a time and
four at once (Batch convert's lanes on this machine). Native: the `bench_photos` test
(`-- --ignored`, release profile with rav1e at `opt-level = 3`, without LTO). WASM: the
same jSquash build the app uses, in Node worker threads (V8, as Chromium; the desktop
webview's engine may be slower). The native numbers leave out the IPC copy of 4.3 MB per
picture (IPC throughput above). Other agents kept the load average at 55–79 on 20 cores
(noted per run). Seconds for the 20 photos:

| Encoder                 | One at a time, 3 runs (load)     | Four at once, 3 runs (load)     |
| ----------------------- | -------------------------------- | ------------------------------- |
| WASM (libaom, 1 thread) | 98.3 (61), 117.9 (66), 78.5 (63) | 36.5 (55), 46.0 (63), 45.3 (79) |
| Native (rav1e, rayon)   | 20.7 (66), 15.5 (64), 14.3 (59)  | 9.7 (55), 12.4 (56), 12.7 (59)  |
| Speed-up (medians)      | 6.3×                             | 3.7×                            |

(The times were taken with a fixed offset of 24 steps, before the calibration below, which
uses 22 at quality 60: about 3% larger files, the same work.)

#### Calibration

The same 20 photos at each calibrated quality; every file decodes with dav1d through
ffmpeg; SSIM and PSNR over RGB against the original pixels, means of the 20. The steps were
searched with `AVIF_BENCH_STEPS` in `bench_photos` (`AVIF_BENCH_OUT`, `AVIF_BENCH_Q`):

| Quality | Steps | WASM: bytes, SSIM, PSNR     | Native: bytes, SSIM, PSNR    | Size  | SSIM    |
| ------- | ----- | --------------------------- | ---------------------------- | ----- | ------- |
| 20      | 13    | 250,625, 0.8610, 30.68 dB   | 254,994, 0.8445, 30.25 dB    | +1.7% | −0.0165 |
| 40      | 16    | 639,600, 0.9289, 34.46 dB   | 664,574, 0.9239, 34.29 dB    | +3.9% | −0.0050 |
| 60      | 22    | 1,470,913, 0.9667, 38.63 dB | 1,472,422, 0.9663, 38.72 dB  | +0.1% | −0.0004 |
| 80      | 26    | 2,520,133, 0.9810, 41.53 dB | 2,532,574, 0.9825, 42.19 dB  | +0.5% | +0.0015 |
| 90      | 16    | 4,011,786, 0.9883, 43.78 dB | 3,944,634, 0.9903, 45.33 dB  | −1.7% | +0.0020 |
| 95      | 10    | 5,469,490, 0.9916, 44.93 dB | 5,498,055, 0.9939, 47.54 dB  | +0.5% | +0.0023 |
| 100     | 4     | 9,967,305, 0.9956, 46.40 dB | 10,078,498, 0.9972, 50.86 dB | +1.1% | +0.0016 |

From 60 up the native file matches the web encoder's size and is as fine or finer. At 20
and 40 both aims cannot be met at once: rav1e loses more SSIM than libaom at coarse
indexes. The table keeps the size (the setting means the same file size); the SSIM within
0.003 would need 8 steps at 20 (287,021 bytes, +14.5%, SSIM −0.0045) and 12 at 40 (714,630
bytes, +11.7%, SSIM −0.0002). Other measured points: 20 at 16 steps (−4.6%, −0.0229), 40 at
15 (+5.6%, −0.0039), 60 at 24 (−2.9%, −0.0016), 90 at 24 (−11.9%), 95 at 8 (+5.2%) and 14
(−7.4%), 100 at 0 (+17.3%) and 8 (−15.4%).

At the same quantizer index (no steps) native files were 37% larger at 60
(2,008,149 bytes, SSIM 0.9765) and 33% at 80; at equal size (interpolated between
the measured settings) SSIM differed by less than 0.002, so rav1e's 4:4:4 costs no fidelity per byte, only size per setting.

4:2:0 was tried as well (rav1e directly with avif-serialize, libavif's BT.601 full-range
conversion, chroma averaged over 2 × 2, libaom's index unchanged) and not kept: rav1e's
files stay larger than libaom's at the same index even in 4:2:0, so it would need an offset
too, and 4:4:4 plus 24 follows the web encoder's size curve more closely. Bytes, SSIM, PSNR:

| Quality | WASM (libaom 4:2:0)         | Native 4:4:4, index + 24    | Native 4:2:0, same index    |
| ------- | --------------------------- | --------------------------- | --------------------------- |
| 40      | 639,600, 0.9289, 34.46 dB   | 570,154, 0.9134, 33.57 dB   | 852,623, 0.9411, 35.61 dB   |
| 60      | 1,470,913, 0.9667, 38.63 dB | 1,427,656, 0.9651, 38.53 dB | 1,903,894, 0.9739, 39.72 dB |
| 80      | 2,520,133, 0.9810, 41.53 dB | 2,585,643, 0.9830, 42.34 dB | 3,137,265, 0.9852, 42.37 dB |
| 95      | 5,469,490, 0.9916, 44.93 dB | 4,206,888, 0.9912, 45.78 dB | 6,476,976, 0.9929, 45.22 dB |

Sizes against the web encoder's: 4:4:4 plus 24 is −11%, −3%, +3% and −23%; 4:2:0 at the
same index +33%, +29%, +24% and +18%. At 95 the native file has the web encoder's SSIM at
three quarters of its size; at 40 it is 11% smaller and a little softer (SSIM −0.015).
