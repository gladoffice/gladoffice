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
  "libreoffice": { "path": "/usr/bin/soffice", "version": "25.8.2" } | null,
  "trace": true,
  "mp3": true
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

### Trace image

The SVG editor's Trace image ([svg-editor.md](svg-editor.md), Trace image) runs its whole
pipeline in a worker; only its last step, the curve tracer (corner detection, cubic fit,
simplification of each region of the label map), is Rust. The desktop app runs that step
natively, from the same crate: `packages/trace-wasm/rust` is both the WebAssembly module and
a Rust library (`trace`, `trace_parallel`), with the vendored vtracer and its locked crates;
no new third-party code.

- **Command:** `native_trace_run`. Raw body: the label map, `u32` little-endian a pixel
  (`u32::MAX` = no region). `x-native-meta`: `{ "width", "height", "layers", "params" }`,
  `params` the WebAssembly's seven numbers (cut-out 0/1, corner threshold °, length
  threshold px, splice threshold °, simplify tolerance px, max iterations, decimals).
  Answer: the tracer's text, UTF-8, in the WebAssembly's format: the same shapes and labels;
  outlines may differ by a few nodes (Same result, below).
- **Caps:** `"trace": true`.
- **Several cores:** a stacked trace fits each layer alone, so `trace_parallel` makes each
  layer's mask and fits it on up to 8 threads (a shared counter hands out layers one at a
  time: a background costs as much as hundreds of small regions) and puts the shapes back in
  paint order; the text is the one-thread text (`several_threads_trace_what_one_thread_traces`).
  Each mask is its own visited set, so no map-sized buffer is shared (the WebAssembly uses
  the same code on one thread, with the same output as before). A cut-out trace shares every
  edge between layers in one graph and stays on one thread.
- **Checked input** (the release build aborts on a panic): sides 1–16,384 and at most
  64 Mpx, the body exactly `width × height × 4` bytes, at most 2²⁴ layers and every label
  below `layers` or the no-region mark, each parameter finite and in range (cut-out 0 or 1,
  angles 0–180, lengths 0–1,000, iterations 0–100, decimals 0–8). Anything else is an
  error, so the WebAssembly runs (`a_bad_request_is_refused_before_the_tracer`). A panic
  inside the tracer cannot be caught in the release build (`catch_unwind` needs unwinding),
  so it would close the app where the WebAssembly only traps its worker; test builds unwind
  and check overflow, and `odd_label_maps_trace_without_a_panic` traces hundreds of odd maps
  (noise, one-pixel regions, a label in pieces, unused labels, holes, 1 × N, N × 1) in both
  modes on 1, 2 and 8 threads.
- **The page's side:** a worker cannot reach the app, so `TraceClient` (the page) asks
  `nativeCaps()` before its first request and, when `trace` is there, tells the worker; the
  worker then sends each stacked trace's map to the page (`native-trace`), the page runs the
  command and answers with the text or the error (`native-reply`), and `nativeFirst` runs
  the WebAssembly on any failure (`withNativeFallback`, label `trace`); after one failure the
  worker's later traces go straight to the WebAssembly, without another copy of the map.
  Cut-out traces and the browser keep the WebAssembly. `tracePicture` and `Core.trace` are
  asynchronous for it. A Cancel ends the worker and drops the native answer, but the native
  trace cannot be stopped and finishes in the background (about a second at most on the
  largest maps). A request's transfer list is handed over after the client's first
  `nativeCaps()` answer, a tick later than before; no caller changes a buffer it transfers.
- **Layers:** at most one a pixel (each is a region of at least one pixel), so a malformed
  request cannot make the tracer size a table past the map.
- **Same result:** the native and the WebAssembly tracer are the same code, but their f64
  maths functions (`atan2`, `sin`, `powi`) come from the system's library natively and from
  Rust's own in WebAssembly, so a corner can fall on the other side of a threshold. The
  shapes, their order and labels are always the same; on the reference pictures below
  95–100% of the outlines are byte-identical and the rest differ in a few nodes. The test
  scene `packages/trace-wasm/tests/fixtures/scene-*.txt` is the WebAssembly's text
  (`native-fixture.test.ts` checks it stays so); `the_native_trace_matches_the_web_builds`
  holds the native text to it: the same shapes and labels, the on-curve points of every
  differing outline within 2 px of the same box, and on Linux 90% of the outlines
  identical (measured with glibc only; the Windows and macOS maths libraries may round
  elsewhere, so there the share is not checked).
- **Release profile:** the tracer's crates (`gladoffice-trace-wasm`, `vtracer`,
  `visioncortex`, `flo_curves`) build at `opt-level = 3`, the rest of the app at `"s"`;
  at `"s"` the tracer was up to 1.7 times slower.

#### Measured (Trace image, 2026-12-10)

The core step alone, on label maps the page's own pipeline made (Automatic settings, High
quality) from a 4000 × 3000 photo (a photo: 2048 × 1536 map), a cartoon at 4000 × 2665
(an illustration: the sub-pixel map 4096 × 2728) and a logo at 3000 × 3000 (flat:
4096 × 4096); these are project pictures enlarged to 12 and 9 Mpx, and the dialog caps every
picture at a 2,048 px long edge (High), so a camera's 12 Mpx photo gives maps of the same
size. WebAssembly in Node 24 (V8, as Chromium and WebView2) and Bun 1.4 (JSC, as
WebKitGTK and WKWebView), native in the release profile above; median of 3 runs, load
average 11–13 on 20 cores, which other jobs shared (spread up to ±20%):

| map (stacked)       | WASM V8 | WASM JSC | native 1 thread | native 8 threads |
| ------------------- | ------- | -------- | --------------- | ---------------- |
| photo 2048 × 1536   | 993 ms  | 766 ms   | 803 ms          | 239 ms           |
| cartoon 4096 × 2728 | 4223 ms | 3465 ms  | 3395 ms         | 865 ms           |
| logo 4096 × 4096    | 4604 ms | 4860 ms  | 2926 ms         | 1122 ms          |

| map (cut-out)       | WASM V8 | WASM JSC | native  |
| ------------------- | ------- | -------- | ------- |
| photo 2048 × 1536   | 384 ms  | 372 ms   | 356 ms  |
| cartoon 4096 × 2728 | 1799 ms | 2022 ms  | 2298 ms |
| logo 4096 × 4096    | 2709 ms | 3146 ms  | 1564 ms |

One thread natively is at most 1.6 times the WebAssembly's speed; the gain is the cores.
Stacked (the default) is 3–5 times faster than the WebAssembly in either engine, so it runs
natively; cut-out is as fast on a photo, slower on the cartoon and faster only on the logo,
so it keeps the WebAssembly. 16 threads were no faster than 8. Small maps gain too: Find the
best settings traces at a 400 px long edge, whose stacked maps (800 × 600 and 800 × 534 after
the sub-pixel pass) took 294 and 441 ms in V8, 344 and 325 ms in JSC, and 53 and 78 ms
natively (load 24), so there is no size threshold. The core is only the last
step: the whole trace in the worker (pre-pass, palette, regions, then the core) took about
9 s for the photo and 21 s for the cartoon, of which the core about 2 s and 7 s (measured
earlier the same day at load 25–45), so native saves the core's share and the JavaScript
steps are unchanged. The map costs two copies on its way (worker → page, page → app):
about 12 MB for the photo, 45 MB for the cartoon (IPC throughput, above).

### MP3 encoding

Audio's Save As MP3 and Music's MP3 export (with the videos' background music, which uses
Music's export) encode with the rusty_mp3 wrapper of `tools/mp3-wasm` as WebAssembly in a
Worker ([audio.md](audio.md), Formats). The desktop app compiles the same wrapper natively
(`gladoffice-mp3-wasm`'s `encode`, rusty_mp3 =1.0.5 pinned; no new third-party code).

- **Command:** `native_mp3_encode`. Raw body: the stereo samples interleaved, `f32`
  little-endian. `x-native-meta`: `{ "rate", "kbps" }` (`kbps` 0 = 192). Answer: the MP3
  file.
- **Caps:** `"mp3": true`.
- **Same result:** byte for byte on Linux; elsewhere the same frames. The encoder calls
  maths functions (`sin`, `cos`, `powf`, `log10`), whose last bit can differ natively; with
  glibc every file tested came out the WebAssembly's (the 5-minute track below too), and
  `the_native_file_is_the_web_builds_byte_for_byte` holds it there against
  `packages/audio-core/tests/fixtures/tone-1s-128.mp3` (`mp3-native.test.ts` keeps that the
  WebAssembly's file). The MSVC and Apple libraries were never measured, so on Windows and
  macOS the test checks the length (a constant bitrate makes it independent of the sound),
  the frame header and the Info tag.
- **One core:** MP3 frames share the bit reservoir, so a file is one serial encode; a split
  into parts would change the bytes. One call is one thread.
- **Checked input** (the release build aborts on a panic): a rate of 32, 44.1 or 48 kHz
  (the page resamples others first), a bitrate of 0 or 32–320 kbit/s, a body of whole
  stereo samples (a multiple of 8 bytes), not empty and at most 1 GiB (about 46 minutes at
  48 kHz). Anything else is an error, so the Worker encodes
  (`a_bad_request_is_refused_before_the_encoder`).
- **Memory:** the app decodes the samples from the request's own body (no owned copy) and
  the encoder sanitizes them in place and streams them frame by frame, so the app holds the
  body and one copy of the samples, at most 2 GiB; the page holds its channels and their
  interleaved copy. Past 1 GiB the page does not ask (`nativeMp3` answers null) and the
  Worker, which takes the channels over, encodes. The trace command decodes its labels the
  same way.
- **The page's side:** audio-core's `nativeMp3(channels, rate, kbps)` (no app reached: it
  only builds the call, with `encodeAudio`'s stereo, rate and bitrate) answers the command,
  the samples and the metadata, or null at a rate MP3 has not, whose resampling stays in the
  Worker, off the page, and past 1 GiB of samples (`NATIVE_MP3_FRAMES`). The editors run it on the page when `nativeCaps()` has `mp3`
  (`apps/audio/src/encode/save.ts`, `apps/music/src/audio-encode.ts`) through
  `withNativeFallback` (label `mp3`); their Worker is the fallback. The native call cannot be
  stopped, so a Cancel ends the save or export at once (`untilAborted`) and the encode
  finishes in the background, its file dropped. Neither path reports progress for MP3 (the
  Worker's encoder has no progress either).
- **Release profile:** `rusty_mp3` builds at `opt-level = 3`; at `"s"` the 5-minute track
  took 13.1 s against 7.7 s (median of 3 at load 33).

#### Measured (MP3 encoding, 2026-12-10)

A 5-minute stereo track at 44.1 kHz (two tones and noise, 106 MB of samples), 192 kbit/s,
7,190,862 bytes from every encoder; the encode alone, median of 3 runs:

| encoder                    | median    | runs             | load  |
| -------------------------- | --------- | ---------------- | ----- |
| WebAssembly, Node 24 (V8)  | 20,757 ms | 17,811–33,008 ms | 21–36 |
| WebAssembly, Bun 1.4 (JSC) | 16,776 ms | 16,452–17,312 ms | 25–36 |
| native, release profile    | 6,288 ms  | 5,490–6,582 ms   | 21–24 |

Native is 2.7 times faster than JSC and 3.3 times faster than V8 (earlier the same day, at
load 33: 7.7 s native against 20.4 s in V8), so MP3 runs natively. The samples' trip to the app costs
one copy of 106 MB (about 70 ms, IPC throughput above), small beside the encode.
