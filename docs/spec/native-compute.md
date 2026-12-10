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

### PDF rendering

The desktop app draws the pages OCR reads with a native PDFium (owner decision, 2026-12-10).
The editor's pages and thumbnails stay on the WASM PDFium worker
([editors/pdf.md](editors/pdf.md), PDFium off the page thread): measured, native page drawing
is not faster (Measured, below), so by the measurement rule above it is not used for them
(coordinator decision, 2026-12-10). Editing, annotations, forms, text selection and every
operation stay on the page's WASM PDFium, the document of record.

- **Library:** PDFium chromium/8179, the prebuilt shared library of bblanchon/pdfium-binaries
  (PDFium BSD-3-Clause and Apache-2.0; the packaging MIT), staged at build time by
  `apps/desktop/scripts/pdfium.mjs` (pinned SHA-256 per target) into the bundles'
  `pdfium` folder and opened at run time through `pdfium-render` 0.9.7 (MIT OR Apache-2.0,
  dynamic loading). The build is pdfium-render's newest API (`pdfium_8179`); the two move
  together. Never downloaded at run time. A build without the staged library has no native
  renderer (`pdfRender: null`). `GLADOFFICE_PDFIUM_PATH` names another library (tests,
  measurement).
- **Caps part:** `"pdfRender": { "pdfium": "8179" } | null`, null when the library is missing
  or fails to open.
- **Commands** (`src/native/pdf_render.rs`):
  - `native_pdf_open`: raw body the PDF's bytes, meta `{ password? }`; answers UTF-8 JSON
    `{ id, pageCount, pages: [[width, height], …] }` (points). Eight documents stay open at
    most; the oldest closes first.
  - `native_pdf_render`: meta `{ id, page, scale, rotation?, annotations?, forms?, png? }`
    (`scale` in pixels per point, `rotation` quarter turns on top of the page's own, the
    flags default to true, true, false); answers a frame `{ width, height, format }` then
    tight RGBA (for measurement) or a PNG (OCR). The size is the page renderer's `rasterSize`
    (`round(points × scale)`, at least 1), and over the page renderer's budget of 32M pixels
    it refuses.
  - `native_pdf_close`: meta `{ id }`.
- **Threads.** PDFium keeps process-wide state (font caches, the page-object caches) and is
  not thread-safe even across documents, and pdfium-render binds one library per process. A
  lock per document would therefore not be safe; every PDFium call runs under one process-wide
  lock. Each request runs in Tauri's blocking pool (`spawn_blocking`), and the work outside
  PDFium (copying the bitmap out as RGBA, PNG encoding for OCR) runs there in parallel,
  outside the lock. Drawing pages in parallel would take one PDFium per process (worker
  processes); that is left until the numbers below ask for it.
- **The copy and the dirty rule** (`apps/pdf/src/app/render/nativeOcr.ts`, called from
  `convertActions.ocr`): an OCR run opens one native copy of the store's `file.bytes`, the
  bytes the run's own document was opened from, and closes it when the run ends. It does so
  only while `storedBytesCurrent` (`pageMirror.ts`) holds: no page has changed in place (an
  edit-mode edit moves that page's revision) since the store installed its document. After
  such an edit OCR draws with the WASM worker as before until the store installs the next
  document; no bytes are re-sent to keep a native copy current, and nothing is opened
  natively while the user only views or edits.
- **Fallback:** OCR's renderer calls the native path through
  `withNativeFallback(…, 'PDF page rendering')`; on any failure that page is drawn by the
  WASM renderer the run had already set up. A copy that fails to open leaves the run on WASM.
- **The page's thread.** The native commands are called from the page, where OCR's renderer
  lives; no worker calls them, so the worker-to-page route of the ONNX work is not needed.

Acceptance (Rust, `src/native/pdf_render_tests.rs`, with the library staged; without it the
drawing tests say so and pass): `raster_size_matches_the_pages_renderer`,
`opens_answers_page_sizes_and_closes`, `refuses_what_it_cannot_draw`,
`draws_page_one_as_the_wasm_renderer_does` (matrix.pdf page 1 at scale 1 against the WASM
render in `tests/fixtures/matrix-page1-wasm-scale1.png`, written by
`apps/pdf/tests/engine/native-render-reference.test.ts`: mean channel difference under 2 and
under 1 % of pixels off by more than 64; measured 0.46 and 0.55 %, glyph-edge anti-aliasing),
`a_quarter_turn_swaps_the_bitmaps_sides`, `png_and_rgba_frames_agree`,
`pages_drawn_from_many_threads_match_one_thread`. Vitest
(`apps/pdf/tests/app/native-pages.test.ts`): `the editor draws its pages in WASM even where
the native renderer is offered`, `OCR pages are drawn natively from the stored bytes at the
OCR scale, without annotations or forms, as PNG`, `a native failure draws that OCR page in
WASM`, `without the native renderer in caps OCR keeps its WASM renderer and nothing native is
called`, `a page changed in place leaves the stored bytes behind until the store installs the
next document`.

#### Measured

50 pages at 150 dpi (scale 150/72, 1275 × 1650 for A4), three runs each, median (min–max),
2026-12-10 on the reference machine under other agents' load (load average noted per file).
Native: `GLADOFFICE_PDF_BENCH=<file> cargo test --release --lib
native::pdf_render::tests::bench -- --ignored --nocapture` (Rust side only: no webview IPC).
WASM: `GLADOFFICE_PDF_BENCH=<file> bunx vitest run tests/engine/native-render-reference.test.ts
--silent=false --reporter=verbose` in `apps/pdf` (Node, the same `renderPage` and
`encodeRgbaAsPng` as the editor and OCR; pages released after each run, so every run parses
its pages as the native one does). PNG is the OCR form (render + encode).

| file (pages are text and tables)           | load  | WASM RGBA          | native RGBA, 1 thread | native RGBA, 4 threads | WASM PNG           | native PNG, 1 thread | native PNG, 4 threads |
| ------------------------------------------ | ----- | ------------------ | --------------------- | ---------------------- | ------------------ | -------------------- | --------------------- |
| ISO-IEC-29500-1.pdf (5,032 pages, 32 MB)   | 29–57 | 0.84 s (0.78–1.18) | 1.25 s (1.25–1.38)    | 0.94 s (0.86–0.96)     | 7.22 s (7.18–7.83) | 7.06 s (6.42–7.34)   | 2.67 s (2.33–3.61)    |
| credit_rep_202611.pdf (4,059 pages, 53 MB) | 38–43 | 1.47 s (1.42–1.55) | 1.34 s (0.89–1.36)    | 1.92 s (1.13–2.19)     | 7.74 s (6.70–8.95) | 7.88 s (6.70–8.12)   | 1.91 s (1.89–2.06)    |

Native PNG above is the png crate's `Fast` level. The shipped level is `Fastest` (OCR reads
the PNG at once on the same machine, so file size does not matter), measured after it:

| native, PNG `Fastest` | load   | 1 thread           | 4 threads          |
| --------------------- | ------ | ------------------ | ------------------ |
| ISO-IEC-29500-1.pdf   | 45–68  | 1.70 s (1.44–1.82) | 1.24 s (1.03–1.31) |
| credit_rep_202611.pdf | 45–134 | 5.88 s (5.57–7.28) | 4.77 s (4.25–5.32) |

The second row ran while the load average climbed to 134 on 20 cores and is not a clean
number; it is to be measured again on a quiet machine.

Reading:

- **Drawing one page is not faster natively.** Under the one lock the native PDFium draws
  these pages at about WASM's speed (0.5× to 1.1× across runs at this load); four threads
  gain only the copy-out. Before the webview's IPC copy of about 8 MB per page is even
  counted, the native page path does not meet the measurement rule for the editor's pages
  and thumbnails on these inputs.
- **OCR's pages are faster natively**, about 4× on the cleanly measured file (render + PNG:
  1.70 s against WASM's 7.22 s for 50 pages, one at a time as OCR asks for them; 1.3× on the
  second file under a load of up to 134), almost all from the encoder: the png crate's
  `Fastest` (fdeflate) against the page's `CompressionStream` deflate. Against the
  0.8 s per OCR page measured on feat/native-mc-ocr this saves about 0.1 s per page at
  150 dpi (more at OCR's 300 dpi, four times the pixels).
- **Heavier pages** (the corpus has no true scan or map PDF; the nearest, read-only from
  fixtures-local): `Rec2017_011.pdf` (58 pages, an image on nearly every page, JPEG) and
  `10x10000.pdf` (193 pages of a dense ruled grid, vector only). 50 pages at 150 dpi,
  native with PNG at `Fastest`; the native runs had the higher load:

  | file        | load native / WASM | WASM RGBA | native RGBA, 1 / 4 threads | WASM PNG | native PNG, 1 / 4 threads |
  | ----------- | ------------------ | --------- | -------------------------- | -------- | ------------------------- |
  | Rec2017_011 | 107 / 29           | 2.11 s    | 3.82 s / 3.21 s            | 8.62 s   | 3.67 s / 3.00 s           |
  | 10x10000    | 73 / 34            | 1.11 s    | 1.34 s / 1.12 s            | 7.17 s   | 1.66 s / 1.11 s           |

  The page route does not win here either (0.55× and 0.83×, partly the load gap); OCR's
  pages win again, 2.3× and 4.3×.

- Decided (coordinator, 2026-12-10): the editor's page route is off; OCR keeps the native
  path. The page route comes back only if a heavier input or per-process parallel PDFium
  measures a gain, including the webview's IPC copy.
