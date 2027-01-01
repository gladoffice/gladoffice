<!-- SPDX-License-Identifier: Apache-2.0 -->

# Native compute

The desktop app (`apps/desktop`, Electron; [desktop.md](desktop.md),
[desktop-electron.md](desktop-electron.md)) runs heavy work in
native code where native is measurably faster: AI inference (ONNX Runtime), the sheets
engine, the office conversions through an installed LibreOffice, text recognition
(Tesseract), AVIF encoding (rav1e through ravif), Trace image's curve tracer and MP3
encoding (the web build's own Rust crates). The web build and the mobile app keep their WASM paths unchanged (owner decision, 2026-12-10, pulling forward the
Beta item "Native compute in the desktop app", TODO.md). It ships in Alpha: the earlier rule
that Alpha keeps every heavy engine as WASM no longer holds for the desktop app (owner
decision, 2026-12-10). This page is the shared frame;
each feature adds its own section below, appending only. The multi-core sections (OCR,
batch) need no native code and run in every build.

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
- **New third-party libraries** need the owner's OK and an entry in `NOTICE.md` and
  [desktop-native-notices.md](desktop-native-notices.md). Allowed for this work (owner,
  2026-12-10): `ort` with the ONNX Runtime shared library, DirectML on Windows, an
  installed LibreOffice (found, not bundled), Tesseract with Leptonica and ravif with
  rav1e. CUDA is never bundled.

## Capability probe

`native_caps` (`apps/desktop/native/core/src/native/mod.rs`) answers JSON:

```text
{
  "version": 1,
  "onnx": { "providers": ["cpu", "cuda", "directml"], "unorm8": true, "keep": true } | null,
  "sheets": true | false,
  "libreoffice": { "path": "/usr/bin/soffice", "version": "25.8.2" } | null,
  "ocr": { "version": "5.5.1", "library": "bundled" | "system", "langs": ["eng"] } | null,
  "imageEncode": ["avif"],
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

Native calls run in the app's compute process (an Electron `utilityProcess`, `compute.ts`,
started on the first `native_*` call; [desktop-electron.md](desktop-electron.md#the-compute-process-step-5)),
which loads the napi-rs addon `gladoffice-desktop-node` built on `gladoffice-desktop-core`.
The page talks to it over a `MessagePort` the main process hands over, so bytes never pass
through JSON or the main process:

- **Request:** `invokeNative(command, bytes, meta)` posts `{ id, command, meta, bytes }` on
  the port with an empty transfer list (the bytes are cloned once); `meta` is a plain
  object. The compute process calls the addon's function of that name with `(meta, bytes)`
  (`native/node/src/native.rs`), which hands them to the core's command.
- **Response:** `{ id, bytes }` or `{ id, error }` on the same port, the bytes an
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

- **Commands** are named `native_<feature>_<verb>` (e.g. `native_onnx_run`), one napi
  export each in `native/node/src/native.rs`; the compute process runs only names of that
  form. The mobile app has none of them.
- **Progress** (`native-ocr-progress` and the like) comes on the same port as
  `{ event, payload }`; `onNativeEvent` keeps its signature.
- **A crash ends only the compute process:** the calls in flight reject, the page runs the
  WASM path, and the next native call starts a new process; after three crashes in one
  session the probe answers `null` for the rest of it.
- **Heavy work never blocks:** every command is an async napi function whose work runs on
  the core's blocking pool (`native::blocking`, `rt.rs`), where a panic answers an error.
  So are `native_caps`, whose first probe opens ONNX Runtime and NVIDIA's libraries, and
  `native_onnx_release`, whose dropped GPU session frees the provider's handles.

## In the packaged app

`e2e/desktop/native.spec.ts` checks what the package's own addon and libraries do in the app,
in the Desktop suite on Linux, Windows and macOS. A packaged app quits on Playwright's switches,
so the development build loads them from the package's resources folder
(`GLADOFFICE_PACKAGED_RESOURCES`; without it the spec skips). The page asks for a GPU provider or
nothing and GitHub's machines have no GPU, so the spec stands on the page's compute port: it
gives the runtime's CPU provider under a GPU's name, has the runtime refuse a run, or asks for
a provider that is not there. The models come with the build (Remove Background, Smart
Upscale) and from the `denoise` pack through a local stand-in for our site; nothing is
downloaded from anyone else.

- `the probe lists what the package’s libraries give on this system`: `directml` on Windows
  where `DirectML.dll` is there (`cpu` alone where it is not), `cpu` alone on Linux and macOS,
  and the bundled Tesseract
- for Remove Background, Smart Upscale and Smart Denoise each: `runs in the native ONNX
Runtime`, `finishes on WebAssembly when a native run fails`, `runs on WebAssembly when no
provider opens the model`, and `gives its result with this system's own GPU provider` (skipped
  where none is listed; the log names the provider, or its error and WebAssembly)
- `Tesseract reads with a cache folder whose name is not ASCII, one language and two`
- `an installed LibreOffice is started on Linux and Windows, never on macOS` (a program that
  answers as LibreOffice does, on `PATH`; the first two are the control). The conversion itself needs the converter package,
  which the check builds do not carry

A model on a real GPU through DirectML is proven only where the log names that
provider.

## Opt-out

Every native path will be switchable off in Settings (Beta UI). Until then the
localStorage key `gladoffice.native.off`, set to `"1"`, makes `nativeCaps()` answer `null`
for the rest of the page's life (read when the page first asks), so every feature runs its
WASM path. It exists for A/B measurement and as the user's escape hatch.

## A panic is an error

Every native command does its work through one helper, `native::blocking`: off the main
thread, inside `catch_unwind`. A panic there answers the error "The native code stopped on
an internal error", the page falls back to its WASM path as for any native failure, and the
next call runs normally; a WASM path that panics only traps its worker, and native code
must not do worse by closing the app with every open document. The desktop crate's release
profile therefore unwinds (`panic = "unwind"`;
`a_panicking_command_answers_an_error_and_the_next_call_works`,
`the_release_build_unwinds_so_a_panic_can_be_caught`). A panic hook keeps every other panic
as it was, ending the app: only a panic on a thread running a native command's work, or on
a nameless helper thread that work started, is left to unwind
(`a_panic_is_caught_only_inside_a_native_command`); `every_native_command_works_through_blocking`
checks the commands. Locks a panic may leave poisoned are used as they stand, except an
ONNX session's, which is closed so the page loads its model again. Measured on Linux x64
(2026-12-10) with the same sources and an empty web build: the release binary grows from 20,348,576 to
22,954,016 bytes (+2.6 MB, 12.8% of the code); the shipped binary, which embeds the web
build (291 MB on 2026-12-09), grows by under 1%. Not covered: a panic inside a C library's
callback into Rust (Tesseract's progress callback) still aborts, as Rust does at an
`extern "C"` boundary; the C libraries themselves can still crash the process, which is
why Sheets runs in its own process.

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
`@gladoffice/platform/native-compute`) timed three times per size.

#### On Electron (the compute process's port)

The Electron app's page reaches native code over a `MessagePort` to the compute process
([desktop-electron.md](desktop-electron.md), The compute process), so the whole round trip
can be measured headless: `e2e/desktop/compute.spec.ts` with `GLADOFFICE_COMPUTE_OUT` set
(the release addon through `GLADOFFICE_ADDON`, the CUDA 13 ONNX Runtime through
`GLADOFFICE_NATIVE_RESOURCES`, NVIDIA's libraries on `LD_LIBRARY_PATH`). 2026-12-10, Electron
45.7, i7-12700H, RTX 3050 Ti; **beside a full Chromium E2E suite and other agents' builds,
load average 25–30 at each start**. Three runs of the spec; in each, a size is posted four
times and the first is dropped. A round trip moves the payload both ways (page → compute
process → page), each crossing one structured-clone copy (no transfer: desktop-electron.md,
Calls), plus the addon's own copy in `native_echo`.

| payload | round trip, median of each run | throughput (payload / round trip) |
| ------- | ------------------------------ | --------------------------------- |
| 1 MB    | 7, 10, 16 ms                   | 63–140 MB/s                       |
| 20 MB   | 162, 210, 167 ms               | 95–123 MB/s                       |
| 100 MB  | 855, 1,145, 877 ms             | 87–117 MB/s                       |

About 8–10 ms per MB there and back on this loaded machine, ten times the Rust frame's own
cost above: the port, not the frame, is the bridge's cost. Upscale tile (324×324, 1.3 MB in,
20 MB out) on CUDA through the port, three spec runs, three runs each after a first:

| run | model (`ms` in the answer) | round trip on the page | port's share |
| --- | -------------------------- | ---------------------- | ------------ |
| 1   | 584–590 ms                 | 772–942 ms             | 190–350 ms   |
| 2   | 593–596 ms                 | 850–1,032 ms           | 260–440 ms   |
| 3   | 589–597 ms                 | 767–788 ms             | 180–190 ms   |

First run in each process 1.0–1.2 s (cuDNN picks its kernels), session load 0.8–2.5 s. The
port adds about 0.2–0.4 s per tile, matching the 20 MB echo; the tile is still 15–80× faster
than WASM's 9.6–106.6 s (ONNX Runtime, Measured). The model's own time, 590 ms, is 2.5× the
234 ms the Tauri-era `native::onnx::tests::measure` gave for the same tile and provider: that
is the GPU's state, not the process (next section).

#### Other bytes paths, measured (step 5b)

Could another way between the page and native code reach the Tauri-era 1.4–1.8 GB/s? That
figure is the Rust frame's own copy in a test binary (above); Tauri's webview round trip was
never measured, so it is no target a page-to-process path can be held to. The same single
copy inside the Electron page runs at a similar speed (100 MB `slice()`: 64–116 ms).

Bench: a headless Electron 45.7 app (`--ozone-platform=headless`, no window, no network
port) with the release addon, `nice -n 10`, 2026-12-10, **load average 14–18** (the machine's
quietest that evening; other agents' builds still ran). Each path takes each size six times
in turn with the others, the first dropped; the table gives the median of the five, from two
launches. A round trip carries the payload to native code and back, checked on arrival.

| path (page → … → page)                                                      | 1 MB         | 20 MB    | 100 MB       |
| --------------------------------------------------------------------------- | ------------ | -------- | ------------ |
| (a) port to the compute process, addon `native_echo` (step 5's path)        | 6.6, 12.8 ms | 156, 168 | 769, 1,032   |
| (a) the same, echoed in JavaScript (no addon)                               | 5.4, 9.3     | 123, 147 | 616, 791     |
| (a) port to the main process, echoed in JavaScript                          | 6.2, 10.2    | 129, 157 | 629, 755     |
| (b) `fetch` POST to `protocol.handle` in the main process, addon            | 14.7, 21.7   | 260, 335 | 1,463, 1,846 |
| (b) the same, echoed in JavaScript                                          | 10.9, 19.8   | 239, 283 | 1,189, 1,630 |
| (b) `fetch` to the deprecated `registerBufferProtocol`, addon               | 8.9, 15.3    | 183, 235 | 989, 1,243   |
| (c) `fetch` to the main process, forwarded on a port to the compute process | 18.5, 27.9   | 368, 523 | 2,778, 2,651 |
| (d) `ipcRenderer.invoke` to the main process, addon                         | 8.1, 13.0    | 181, 191 | 999, 1,008   |
| one way only: port to the compute process, a 1-byte answer                  | 5.5          | 78       | 428          |
| inside the page: `structuredClone` (no process crossed)                     | 1.9          | 30       | 178          |
| plain Node, addon `native_echo` alone (napi in, Rust copy, napi out)        | 2.4          | 38       | 167          |

A third launch with this branch's own release addon (load 11–12) kept the order: 100 MB
round trips of 652 ms through the port, 684 ms by `invoke`, 794 ms by
`registerBufferProtocol`, 1,178 ms by `protocol.handle` and 1,621 ms forwarded; its 20 MB
step ran into a burst of other jobs (an in-page clone of 20 MB took 97 ms) and is left out.

- **No path beats the port.** A protocol handler costs 1.5–2.5× the port: Electron feeds the
  request body and the `Response` through JavaScript streams in the main process.
  Forwarding from the main process to the compute process (c) adds a second crossing and
  costs 3–3.5×. `invoke` ties with the port but lands in the main process.
- **The port's cost is copying memory, not messaging.** One way equals about 2.5 in-page
  structured clones, a round trip about five; on this machine, with its memory bandwidth
  shared with the other jobs, one copy of 100 MB takes 65–190 ms. The addon's own copy in
  `native_echo` is 10–25% of the round trip.
- **A transfer would save at most the page's own copy**, and Electron loses the message
  (desktop-electron.md, Calls); nothing on our side changes that.
- **So the design stays:** the port to the compute process, no transfer. Bytes paths get
  faster by moving fewer bytes: an answer in the smallest type its caller uses (the upscale
  tile's 20 MB of float32 is 5 MB as 8-bit RGBA), not by another channel.
- **Security and crashes point the same way.** A `protocol.handle` callback gets no sender
  frame, only the request's `Origin`, so it could not apply the IPC gate's frame check, and
  native work in the main process would let a C library's crash end the app (desktop-electron.md,
  Process model). With (b) slower anyway, there is no trade-off left to make.

CUDA upscale tile again, the same evening, the same tile and session settings, three runs
after a first:

| where                                                | model (`ms`)  | round trip |
| ---------------------------------------------------- | ------------- | ---------- |
| (a) port to the compute process                      | 584–589 ms    | 819–826 ms |
| (b) `fetch` to the main process, addon there         | 584–590       | 817–998    |
| (c) `fetch` to the main process, then the port       | 579–587       | 816–892    |
| plain Node, the addon alone (`call` = the napi call) | 584–597       | 625–742    |
| `native::onnx::tests::measure`, Rust alone           | run() 829–886 | –          |

The model takes 580–597 ms in every process, and the Rust test that gave 234 ms earlier now
takes 853 ms for the whole `run()` (its cut-out 96 ms against 35 ms). Sampled during the run
(`nvidia-smi`), the GPU held P5 at 1.5–1.7 GHz and about 20 W, 66–71 °C, with the reasons
"software power cap" and "software thermal slowdown" (`0x24`): with the CPU loaded by other
jobs, the laptop gives its GPU less power. The 2.5× is the GPU's state, not the compute
process; the port adds 230–240 ms per tile, the 1.3 MB in and the 20 MB answer.

## Features

Each feature appends its section here: what runs natively, its commands, its caps part,
its fallback and its numbers.

### ONNX Runtime (AI inference)

The models the page already runs in onnxruntime-web (Remove Background's U²-Net, Smart
Upscale & Enhance's Real-ESRGAN, the image editor's AI fill, speech) run in the native ONNX
Runtime in the desktop app: on the GPU through CUDA when the user has NVIDIA's runtime
installed, DirectML on Windows, Core ML on macOS, else on the CPU with all cores. The page's
other paths are WebGPU, where Chromium has an adapter, and WebAssembly; trying the page's
WebGPU before native CPU waits for step 10's measurement on a machine with a real GPU and
display ([desktop-electron.md](desktop-electron.md#owner-decisions-2026-12-10), decision 9).

- **Library.** `ort` (Rust binding, MIT OR Apache-2.0) with its `load-dynamic` feature opens
  Microsoft's ONNX Runtime shared library (MIT), pinned to **1.28.3** (Windows x64:
  **1.24.4**, the newest DirectML build; so `ort` asks for API 24) and shipped beside the
  app; it is never downloaded at runtime. `apps/desktop/scripts/onnxruntime.mjs` fetches
  Microsoft's release for the build's target at build time and checks its SHA-256 (pins in
  the script). The app looks for it, in order: `ORT_DYLIB_PATH` (debug builds and
  tests only; a release build ignores it), then the app's `onnxruntime/` folder (beside the executable on Windows,
  `../lib/gladoffice/onnxruntime/` on Linux, `../Resources/onnxruntime/` on macOS). No
  library, or one that fails to open: `onnx` is `null` in the probe and the page stays on
  WASM.
- **Providers.** CUDA's own libraries (cudart, cuBLAS, cuDNN) are never bundled. The caps
  part lists the providers that may work, in the order a load tries them:
  `{ "providers": ["cuda"?, "directml"?, "cpu"] }`, `cpu` always last. `cuda`
  is listed when the loaded ONNX Runtime has the CUDA provider and (on Linux) the system
  opens NVIDIA's `libcudart.so.13` and `libcublas.so.13`; `directml` when the runtime has
  the DirectML provider and `DirectML.dll` loads (the app's own copy if shipped, else
  Windows' own). Core ML is not listed (2026-12-28): on GitHub's Apple silicon Mac it
  refused the Smart Upscale model, and it opened the Smart Denoise model and answered a
  picture rougher than the noisy one without an error, which no fallback sees; macOS keeps
  the web paths (WebGPU, WebAssembly). A DirectML session runs without memory
  patterns and sequentially, as that provider requires. On Windows the app's `DirectML.dll`
  (when shipped) and the runtime are loaded first with `LoadLibraryExW` and
  `LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_DEFAULT_DIRS`, so their own imports
  load from beside them; the process's DLL search path is never changed.
- **Sessions.** At most **4** open sessions; opening a fifth closes the least recently used.
  A run on a closed session is an error (`The session is not open.`), on which the page
  loads the model again or falls back.

#### Commands

`native_onnx_load` opens a session.

- Body: the model's bytes (raw).
- `x-native-meta`: `{ "threads"?: number, "providers"?: string[] }`.
  `threads` is the intra-op thread count (default: ONNX Runtime's, the physical cores);
  `providers` is the order to try, the caller's order, keeping those the caps list has
  (default: the caps list's order). The first provider that opens the model wins; one that
  fails to register or to open the model is skipped, so the answer names the one that runs.
- Answer: bytes, the UTF-8 JSON below (every command answers bytes, which `invokeNative`
  reads), with `provider` one of `cuda`, `directml`, `cpu` and a dynamic
  dimension as `-1`:

  ```text
  { "session": number, "provider": string,
    "inputs": [{ "name", "dtype", "dims" }], "outputs": [{ "name", "dtype", "dims" }] }
  ```

`native_onnx_run` runs a session once.

- Body: the input tensors' bytes, each little-endian and row-major, one after another.
- `x-native-meta`, with `offset` and `length` in bytes within the body, and `outputs`
  (default: every output of the model, in the model's order):

  ```text
  { "session": number, "outputs"?: string[],
    "inputs": [{ "name", "dtype", "dims", "offset", "length" }] }
  ```

- Answer: a frame whose metadata is
  `{ "outputs": [{ "name", "dtype", "dims", "offset", "length" }], "ms": number }`
  (`ms`: the run's own time, without IPC); the payload is the output tensors' bytes in the
  same form as the input.
- **8-bit pixels** (`unorm8`), only when the caps' `onnx` part has `"unorm8": true`: an addon
  without it would misread such a run, so the page never sends one there. A tiled model's
  tensors are pixels the page makes from bytes and turns back into bytes, so they cross as
  bytes, a quarter of float32 (the upscale tile's 20 MB answer is 5 MB, its 1.3 MB input 0.3 MB):
  - an input with `"unorm8": true` keeps `dtype` `float32` but carries one byte `b` an element
    (`length` is the element count); the model gets `b / 255`, computed in f64 and stored as
    f32, as the page's `Float32Array` does;
  - `"unorm8": n` in the run's metadata (n ≥ 1) answers every output, each float32
    `[N, C, H, W]` with H and W multiples of n, as `uint8` `[N, C, H/n, W/n]`: each n × n
    block's values clamped to 0..1, summed in f64 row by row, then `round(sum / n² × 255)`
    (NaN gives 0). That is the page's own arithmetic (`toUnorm8`, `writeTile`), so the
    picture is bit-identical to the float32 answer's.

  Only Smart Upscale & Enhance and Smart Denoise use it (Tiled models). Remove Background's
  saliency map is stretched by its own minimum and maximum before it is scaled (400 KB of
  float32), and Colorize's a\*b\* are blended at a strength (2 MB, one pass): bytes would
  change both results, so they stay float32.

- **Kept values** (`keep`), only when the caps' `onnx` part has `"keep": true`: a model that
  feeds its outputs back (Whisper's caches, megabytes a token) leaves them in the app.
  - `"keep": { output: name }` in the run's metadata keeps that output in the session under
    `name` instead of answering it. A name used again replaces its value; a session keeps at
    most **8** and refuses a ninth. They go with the session, so nothing is released by hand.
  - an input `{ "name", "kept": { "session": number, "name": string } }` carries no bytes: it
    is the value that session keeps, which may be another one's (the encoder's, for the
    decoder). A name that is not kept, or a session that was closed, is an error.

- `dtype` is onnxruntime-web's name: `float32`, `int64`, `int32`, `uint8`, `int8`, `bool`.
  Any other type is an error and the page falls back. No float16: none of the shipped
  models takes or gives it (checked 2026-12-10: U²-Net small and Real-ESRGAN take and give
  float32, MI-GAN uint8, Kokoro int64 and float32; their fp16 is inside). A tensor whose `length` is not its dims' product times the type's size,
  or that runs past the body, is refused.
- The run is `spawn_blocking`; two runs of one session wait for each other.

`native_onnx_release` closes the session its `x-native-meta` names, `{ "session": number }`
(an empty body), and answers empty bytes. Closing a session that is not open is not an
error; metadata that names no session is.

ONNX Runtime's telemetry is turned off right after its environment opens (its Windows
build logs events that Windows may send to Microsoft). Opening the environment itself may
still log one process event on Windows before that; to be checked against ONNX Runtime
1.24.4's source before the Windows release.

#### Packaging

`node apps/desktop/scripts/onnxruntime.mjs stage <target triple> <folder> [--cuda] [--directml-redist]`
downloads Microsoft's release for the target (pinned version and SHA-256), checks it, and
copies only the runtime's shared libraries, its `LICENSE` and its `ThirdPartyNotices.txt`
into `<folder>`; the release workflow runs it before packaging. `scripts/package.mjs`
(`--libraries`) puts the folder in the app's `resources/` beside `app.asar`
(`process.resourcesPath`, handed to the addon as its resources folder) on every system, and
the Microsoft Store layout copies it too (`scripts/msix.mjs`)
([desktop-electron.md](desktop-electron.md#building-the-packages-step-8)). A development run
or a package built `--without-libraries` still works; the app then has no native inference.

- Linux, Apple silicon Macs, Windows arm64: Microsoft's GitHub release, the CPU build.
- Intel Macs: none, as Microsoft publishes no build; `onnx` is `null` in the probe and the
  models run in WebAssembly (`the probe lists what the package’s libraries give on this system`).
- Windows x64: Microsoft's NuGet package `Microsoft.ML.OnnxRuntime.DirectML` 1.24.4 (MIT;
  ONNX Runtime with its DirectML provider), unpacked by the script's own zip reader.
- `--cuda` (Linux x64 and Windows x64) takes the CUDA 13 build instead, whose CUDA provider
  library adds about 280 MB. Not in the bundles (coordinator, 2026-12-10; the size is the
  owner's question).
- `--directml-redist` (Windows x64) adds `DirectML.dll` from Microsoft's NuGet package
  `Microsoft.AI.DirectML` 1.15.4, with its licence as `DirectML-LICENSE.txt`. Not in the
  bundles: that DLL is under Microsoft's DirectML licence terms, not MIT (they allow
  redistribution inside an application, forbid reverse engineering, and say the software
  may send usage data to Microsoft), so it needs the owner's decision. Without it the
  DirectML provider uses Windows' own `DirectML.dll`; where that one is too old for ONNX
  Runtime the provider fails to register and the session opens on the CPU.

Acceptance criteria (Rust, `native::onnx::tests`):

- `unorm8 inputs are bytes over 255 and outputs the pages block average`
- `an identity model returns its input`
- `a model with two named inputs adds them`
- `a session over the cap closes the least recently used`
- `a run on a released session is an error`
- `a tensor whose length does not match its dims is refused`
- `the caps list gpus first and cpu always last`
- `a load tries the callers providers in the callers order`
- `a kept output feeds later runs until its name is used again`
- `a session keeps a bounded number of values`
- `the upscale model matches the WASM reference` (the real Real-ESRGAN model on a small
  picture, against values recorded from onnxruntime-web)

#### Measured

2026-12-10, i7-12700H (20 threads), RTX 3050 Ti Laptop (driver 595.91), Linux. Native:
`native::onnx::tests::measure` (release build, ONNX Runtime 1.28.3; CUDA 13 build with
NVIDIA's CUDA 13 runtime and cuDNN 9 from their pip wheels, outside the repository). WASM:
onnxruntime-web 1.31.1's WebAssembly build in Node 24 with its default threads, the same
inputs. The model's own run time without IPC; median of three runs after a first
(warm-up) run, min–max in brackets. **The machine was shared with other agents' builds
(load average 50–70)**, so the CPU and WASM numbers are noisy and only their order of
magnitude holds; CUDA, mostly on the GPU, is the least affected.

| Input                                    | CUDA             | Native CPU         | WASM               |
| ---------------------------------------- | ---------------- | ------------------ | ------------------ |
| Upscale tile, 324×324 (256 px + margins) | 234 ms (220–291) | 17.2 s (15.5–20.4) | 61.9 s (9.6–106.6) |
| Upscale, whole 512×512 picture           | 675 ms (514–710) | 28.6 s (28.1–30.2) | 33.3 s (19.6–51.7) |
| Cut-out (U²-Net small), 320×320          | 35 ms (34–62)    | 3.4 s (2.1–3.8)    | 4.3 s (3.0–6.0)    |

- **CUDA is 40–120× faster than WASM** on these models and is the path worth shipping
  for NVIDIA users. Its first session pays the provider's start (9.7 s for the first load
  in the process, 1–3.6 s for a first run while cuDNN picks its kernels); a session is
  therefore kept open between tiles and jobs.
- **Native CPU is about as fast as WASM** here (the fp16 models' half-precision kernels
  are slow on x86 in both); with no GPU provider the page may prefer its WASM path for
  these models until a quiet-machine measurement shows a clear gain.
- Not measured yet: DirectML (Windows) and Core ML (macOS), which need those machines, and
  the IPC cost in the real webview (see IPC throughput): a 324×324 tile is 1.3 MB in and
  20 MB out.

#### The page's side

The four models (Remove Background, Smart Upscale & Enhance, the AI fill, speech) keep their
code; only the runtime they open changes. `@gladoffice/heavy-files/ort` has a third backend,
`native`, beside `webgpu` and `wasm`:

- **One adapter.** `openOrt(folder, 'native', …)` downloads nothing and answers the subset of
  onnxruntime-web the models use (`packages/heavy-files/src/native-onnx.ts`):
  `InferenceSession.create(model)` (`native_onnx_load` with the model's bytes and
  `{ "providers": ["cuda", "directml", "coreml"] }`, unless the caller names others (speech to
  text's larger model asks for `cpu`; [stt.md](stt.md), 6): a GPU or nothing, since native on the
  CPU is no faster than WebAssembly and slower than WebGPU; an answer whose `provider` was
  not asked for is released and refused, so the model takes its web path), a session's `inputNames`, `outputNames`,
  `run(feeds)` (`native_onnx_run`, the feeds' bytes one after another, `offset` and `length`
  in the metadata, the answer's frame decoded into tensors by name; `run(feeds, { unorm8 })`
  sends its uint8 feeds as 8-bit pixels, Commands) and `release()`
  (`native_onnx_release`), and `new Tensor(type, data, dims)` for `float32`, `int64`,
  `int32`, `uint8`, `int8` and `bool`. A tensor of another type (`float16`) is refused before
  any call, so the model falls back. A model may also be given as a reader: it is read when its session
  opens, and moves instead of being copied and kept. An output is copied out of the frame, since a typed
  array needs its element's alignment.
- **Native first.** `withBackend` (the AI fill and speech) and Remove Background's
  `withFallback` (the cut-out and the upscaler) try `native` first when the page offers it,
  through `nativeFirst`, which is `withNativeFallback(…, 'ONNX Runtime')`: a native load that
  fails runs the model's previous path (WebGPU on a real adapter, else WebAssembly; speech
  WebAssembly only). A native run that fails moves the cut-out and the upscaler to the
  previous path (WebGPU on a real adapter, else WebAssembly); only WebGPU's own failure turns
  WebGPU off for the worker. The AI fill runs that fill on the previous path; speech
  reports it and its next request opens the model again on WebAssembly. Speech's download
  bar never moves back: after a failed native open it holds its place until the WebAssembly
  open passes it.
- **Workers reach the app through the page.** The models run in Web Workers, where the
  app's bridge (`gladofficeDesktop`) is not available (it is the window's). Each page module that starts a model worker
  calls `serveNativeOnnx(worker)` (`@gladoffice/heavy-files/native-page`, one line), which
  posts the worker one hello (`gladoffice-native-onnx`): a `MessagePort` when
  `nativeCaps().onnx` lists a GPU provider (`cuda`, `directml` or `coreml`), else none: on
  the CPU native measured about WebAssembly's speed on these models (Measured, above), so a
  CPU-only app keeps the web paths. `serveNativeOnnx(worker, { cpu: true })` gives the port on
  a CPU-only app too, when its caps say `keep`. The worker's calls go through that port to
  `invokeNative` on the page, which passes only `native_onnx_*` commands; the answer's
  buffer is transferred back. A run's tensors move to the page without a copy (their body is
  the worker's own); a model's bytes are copied, as the session keeps them to open the model
  again and the caller's web path opens them when native fails. The worker listens for the hello before its own handler and
  stops it there, so the request handlers never see it; a worker that hears no hello within
  3 s counts as having no native runtime. Moving the models' sessions to the page was the
  alternative; it would split each model's code in two, where the port is one line per page.
- **Answers as bytes.** Every native command answers bytes and `invokeNative` returns them;
  `native_onnx_load`'s bytes are its JSON's UTF-8, which the page parses. The answer's
  `ArrayBuffer` is built in the top window, so in an editor frame it is from another realm:
  `invokeNative` never tests it with `instanceof`. `native_onnx_release` is sent as every other call: `{ "session" }` in
  `x-native-meta` and an empty body. A release that fails is ignored.
- **Sessions follow their worker.** Sessions stay open while their worker lives: across
  tiles, cut-outs and fills, and for speech until the page goes. A worker cannot release on
  its way out (it is terminated), so the page does: `serveNativeOnnx` keeps the ids its
  worker's loads answered, and releases those still open when the worker is terminated
  (`worker.terminate`, as the AI fill does after a minute) and on `pagehide`. The app's
  four-session cap may still close a live session; a run that answers
  `The session is not open.` opens the model again (the session keeps its bytes) and runs
  once more. Speech opens its model again after any failed run, and a failed native run
  sends that worker to WebAssembly.
- **float16.** No model here feeds or reads float16 tensors (the fp16 models take and give
  float32); one that did would fall back, never be converted.

Acceptance criteria (Vitest, `packages/heavy-files/tests/native-onnx.test.ts`):
`opens a model, names its inputs and outputs, and releases it`, `round-trips float32, int64
and uint8 tensors through a frame`, `refuses float16 before the call, and a tensor cut
short`, `falls back to onnxruntime-web when the native runtime fails, and warns once`,
`never tries native without it, and runs native alone when it works`, `says there is none in
a browser`, `in the desktop app with only the CPU, says there is none`, `in the desktop app,
hands the worker a port to the ONNX commands only`, `asks for a GPU provider only, and refuses
and releases a CPU session`, `opens the model again, once, when the app closed its session`,
`releases the sessions a worker left open when it is terminated or the page goes`, `hands
its tiles to the page without a copy and keeps its model`;
(`packages/tts/tests/protocol.test.ts`) `a model that fails to run is opened again for the
next request`; (`packages/platform/tests/native-compute.test.ts`)
`invokeNative reads an ArrayBuffer from another realm (an editor frame asks the top window)`;
(`packages/cutout/tests/upscale-tiles.test.ts`) `the native runtime goes first and moves to
the web path when it cannot open or run`. E2E in the desktop app (at the first desktop build
on a test machine; no window here): Remove Background, Smart Upscale, the AI fill and Read
aloud each give their result with `onnx` in the probe, and again with
`gladoffice.native.off` set to `"1"`.

### Sheets

**What runs natively.** The spreadsheet engine: the same Rust source as the WASM build
(`apps/sheets/native/xlsx-engine`, with IronCalc patched to `packages/xlsx-wasm/vendor` as
the WASM build does), a path dependency of the desktop crate, so no new third-party crate and
no engine edit. The mobile app keeps the WASM engine. Native gains: no 4 GB WASM memory
ceiling, no WASM bounds checks, and the session's archive is shared with the engine instead
of copied into WASM memory. IronCalc evaluates on one thread, so a recalculation is not
multithreaded; two workbooks (two clients) do run at once.

**Command.** `native_sheets_call` answers the engine worker's protocol
(`packages/xlsx-wasm/src/protocol.ts`, `host.ts`) with the same results:

- The request is a frame in the body, not in the metadata header (a recalculation's
  complete edit set can run to megabytes): `{ engine, command, args, keep? }`, where every
  byte array in `args` is `{ "$bytes": [offset, length] }` into the frame's payload, and a
  held archive is `{ held, bytes? }` as the worker gets it.
- The answer is a frame: `{ ok: true, result, texts?, rich? }` or
  `{ ok: false, message, fatal }`, byte arrays again as `$bytes`. A range's long texts (256
  characters or more) and rich runs that many cells share are sent once, as `{ "$text": i }`
  and `{ "$rich": i }` into `texts` and `rich` (host.ts boxes them for the same reason).
- `engine` is the page client's random id: each client has its own sessions, recalculation
  models and held archives, as each worker does; `dispose` (the client's `terminate`) drops
  them. Every call runs in `spawn_blocking`; each engine has its own lock.
- An engine error is an ordinary `{ ok: false }`.

**Its own process.** Each page client's engine runs in a child process, so that a crash in it
loses that engine only, as a WASM trap
loses its worker, never the app with every open document. The child is `gladoffice-engine`,
a small Rust binary of the core crate in the app's `resources/` (`native/sheets_process.rs`,
`use_engine_binary`): the Electron binary cannot run itself again as the engine
([desktop-electron.md](desktop-electron.md#process-model)). It reads the command's frames from stdin and writes the answers to a copy of its
stdout, each with a u64 length first, after a `GLADSHEETS1` line that says it is ready;
its fd 1 (Windows: its standard output handle) then points at stderr, which is null, so what
the engine prints (IronCalc's importer `println!`s features it does not know) never reaches
the frames. The parent refuses a length past any frame's, never allocates from a length
alone, and takes any unreadable reply as the engine's death.

It starts on the client's first call. It ends on `dispose`, when the editor frame that
started it is removed (the frame lists its engines, `pageSheetsEngines`, and the shell ends
that list when the tab closes, the frame reloads or a hidden editor frame is released: a
removed frame runs no `terminate`), when the page that started it reloads (engines are keyed
by the webview's label and the client's id), and with the app (`RunEvent::Exit`, or its
stdin closes; on Windows every engine is in a kill-on-close job, so it ends with the app
however the app ends). An engine that dies between calls is collected on the next call to
any engine, not left a zombie, and its client's next call answers fatal. Ending kills the
process even mid-call, so a timed-out recalculation does not run on; ended ids are
remembered, so a late call (a fire-and-forget `release`) never starts one again, and a
`release` never starts a process. An idle engine is not ended: its open workbooks would be
lost, as an idle worker's are not. When the child dies mid-call the answer is `fatal`
(`The spreadsheet engine stopped`) and the editor reopens its file; the client's next call
starts a fresh child. Inside the child a panic is caught (the release build unwinds; A
panic is an error) and the engine is dropped with it.

**Caps part.** `sheets` is true in every desktop build; the mobile app answers false.

**Page side.** `nativeSheetsWorker(wasm)` (`@gladoffice/platform/native-sheets`) is the
engine worker for `XlsxWorkerClient`'s `workerFactory` (Sheets' editor, the AI attachment
reader). The app's bridge is not reachable from a worker, so the choice is made on the page, not
in the worker's loop. It asks `nativeCaps()` on the first request; without `sheets` every
request goes to `wasm()` unchanged. With it the engine's commands run natively, and the WASM
worker starts only for a host's own tasks (Sheets' save plan, repair, CSV decode), which run
there with the archives they name. `open` and the stateless archive commands fall back to
the worker through `withNativeFallback` when the native call cannot run (no engine process);
the engine's own error (a damaged file) is the answer, as the same engine would give it in
WASM, so a file is never opened twice. A session opened in the worker (after a fallback, or
by a task's `openText`) is read there from then on. A failed call on a native session has
nowhere else to go and is fatal.

**TEXT().** Sheets formats TEXT() in recalculation with its own formatter (`set_text_format`,
the JS `textFunction` its worker installs per session date system; spreadsheet.md, TEXT).
The native engine has no JS to call, so before each recalculation it installs
`native/sheets_text.rs` with the session's date system: IronCalc's own number formatter
(`ironcalc_base::formatter`, already in the graph) for number codes, with the editor's
answers where the two part (text sections and `@`, `General` as numfmt and Excel write it:
11 characters, 10 significant digits or the exponent form, bare `£ ¥ €`, the sign of a
one-section negative, `E+00`, fractions as numfmt's `dec2frac`), and dates, times and
elapsed times (both date systems, `[h]`, `.000`, `a/p` in the code's case, a date code with
a text section after it as Format Cells writes them) rendered there.
After `[h]` or `[s]`, the same plain unit repeats the elapsed total. Literals between
digits preserve grouping and fraction spacing. An exponent keeps its case and only
shows a positive sign for `E+`. Commas and percent signs beside it do not scale the value.
The installed formatter's `None` gives #VALUE!.
`native::sheets_text::tests::text_agrees_with_the_editor_on_its_case_table` checks
`sheets_text_cases.json`, written from `textFunction` by the golden script.

**Known differences.**

- TEXT: 1,491 of the 1,621 cases agree. A date or time code on a negative serial or one past
  9999-12-31 (110 cases) answers General natively, where numfmt writes dates Excel never
  shows (`0:00` for -1, `-24:00` for an elapsed -1, a year past 9999). A number past a
  double's 15 significant digits under a digit code (20 cases) shows the double's digits,
  where numfmt shows float noise (`…011,999,980.00`) and Excel zeros.
- A number that is not finite (only a crafted file's `<v>NaN</v>` makes one) comes as `null`
  natively, where the WASM build keeps `NaN`: JSON has no NaN, and serde_json writes `null`
  before any hook could mark it. Left so: a crafted file only needs to fail safely.
- A sheet's `tables` come in hash-map order in the engine: fixed in WASM (no random hash
  seed there), random natively. The native command sorts them by name, so the order is
  stable; WASM's order is the hash order, so the two can still list the same tables in
  another order (the golden test compares tables as a set).

**Tests.** `apps/desktop/scripts/sheets-native-golden.mjs` runs the protocol's requests
(open; readRange and readFormulaCells per sheet; two recalculations; archiveManifest,
readEntries, scanEntries, a clean saveArchive; close) on the 31 sheet fixtures through the
WASM build, with the editor's TEXT formatter installed, and writes
`src/native/sheets_golden.json` and `src/native/sheets_text_cases.json` (run it with Bun: it
imports sheets-core's TypeScript); `cargo test --lib native::sheets`
replays them natively and compares every answer (byte results by hash). Rerun the script
after an engine change. `native::sheets_process::tests` run the engine in a child (the test
binary itself), kill it mid-session (fatal for that client only, a fresh child after) and
reload a page (its engines end, another page's stay), recalculate a workbook whose import
prints, dispose a busy engine, and call a disposed one. Vitest:
`packages/platform/tests/native-sheets.test.ts` (the choice, the fallback, tasks in the
worker, held and kept archives, dispose, the page's engine list, a failed request) and
`apps/web/tests/workspace-sheets-engines.test.ts` (closing a tab ends its frame's engines).

#### Measured (Sheets)

The engine alone, without the webview's IPC (not measurable here, see IPC throughput):
native through `call()` as the command runs it (`native::sheets::tests::bench`, release
profile at opt-level 3 without LTO; the shipped `s` profile measured 2,700 ms open and
11,700 ms first recalculation at load 64), WASM through the same engine methods in Node
(`apps/desktop/scripts/sheets-native-bench.mjs`, the generated speed build). Open the
workbook; first recalculation with one edit (imports the IronCalc model, evaluates, reads
A1:J20); next recalculation with another edit. Three runs each on a fresh engine,
2026-12-10, 20 cores.

`fixtures/corpus/xlsx/5def81e6d17a-test-performance.xlsx` (18.7 MB, 1.48 million cells,
formulas), load average 20 to 22:

| run | native open | WASM open | native first recalc | WASM first recalc | native next | WASM next |
| --- | ----------- | --------- | ------------------- | ----------------- | ----------- | --------- |
| 1   | 1,099 ms    | 2,363 ms  | 4,692 ms            | 7,552 ms          | 1,583 ms    | 2,306 ms  |
| 2   | 1,107 ms    | 1,670 ms  | 5,153 ms            | 6,220 ms          | 2,066 ms    | 2,199 ms  |
| 3   | 1,028 ms    | 1,710 ms  | 4,851 ms            | 5,899 ms          | 1,679 ms    | 2,310 ms  |

Medians: open 1.10 s against 1.71 s (1.6×), first recalculation 4.85 s against 6.22 s
(1.3×), next recalculation 1.68 s against 2.31 s (1.4×). The same file at load 49 to 51 gave
open 1.74 s against 2.66 s but first recalculation 8.21 s against 7.33 s: under heavy load
the gain shrinks to the noise. Peak memory: native 1.41 GB, WASM (Node) 0.90 GB.

`fixtures/corpus/xlsx/d146d8e69740-ts24individual_occupation-transition-matrix-2011-to-2024.xls.xlsx`
(10.6 MB, 2.9 million cells), load average 23 to 36: native open 1,468 / 1,482 / 1,560 ms
against WASM 2,362 / 2,446 / 2,286 ms (1.6×); first recalculation 3,715 / 3,712 / 3,098 ms
against 3,596 / 4,381 / 4,063 ms (1.1×); next 539 / 412 / 341 ms against 389 / 603 / 416 ms
(the same).

The child process's pipe on top (`native::sheets_process::tests::bench`, the same profile,
18.7 MB workbook, load average 31 to 37): open through the child 972 / 973 / 956 ms against
1,122 / 920 / 923 ms in process, about 40 ms (5 %) for writing the workbook to the child and
reading the answer back.

Reading: native opens large workbooks about 1.6 times faster and recalculates 1.1 to 1.4
times faster; IronCalc is single-threaded, so recalculation gains come only from native code,
not from cores. The other gain is room: past WASM's 4 GB a workbook opens only natively.

### LibreOffice

The desktop app on Linux and Windows converts the legacy and open office formats (doc, rtf, odt, ppt, odp,
xls, ods and back; Pages, Numbers, Keynote, Visio and Publisher open-only) through the
**LibreOffice installed on the user's system** instead of the WebAssembly converter
(owner decision, 2026-12-05). LibreOffice is found, never bundled or downloaded (bundling
is a later decision); the web build, the mobile app and the desktop app on macOS
use the WebAssembly converter ([architecture.md](architecture.md), The converter).

- **Only where it is proven** (`used_on`, `proven`; decision, 2026-12-23): on macOS the app
  never looks for LibreOffice or starts it, `caps()` answers `null`, and the page goes
  straight to the WebAssembly converter; on Windows it does so too when the version is older
  than 26.2.5.2, the oldest one tried there. What is known of each system:
  - Linux: conversions and the two rules below (No other machine is contacted) were measured
    with LibreOffice 26.2.5.2;
  - Windows: measured on 2027-01-01 with 26.2.5.2, 26.2.7.3 and 26.8.4.1 (runs 53062312129 and
    53068300726). Plain documents of every kind convert, also from a folder with a short 8.3
    name, accents or spaces. About 70 kinds of link, each in a document of its own, and the
    binary documents LibreOffice makes of them, named a share (`file://///server/…`), another
    computer and a web server: about 315 documents a version, of which the product refused
    about 95. The share's audit, the DNS
    client's log, a packet trace and the web server's log held none of the product's, and the
    attempts that were certain before and after them. With LibreOffice's own defaults 86
    (26.2.5.2), 16 and 12 documents asked; with the desktop's profile but without the look into
    the content 46, 11 and 8 did, each one a document the product refuses. Six ways to write a
    share's address were tried with the profile; only the one with five slashes was asked for;
  - macOS: nothing was run.

  Below, what is said of macOS describes code that is kept for when it is proven.

- **Finding it** (`apps/desktop/native/core/src/native/libreoffice.rs`, `find`): the first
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
  created `0700`). Before each call the folder must be the user's own, not a link, and open
  to no one else (`0700`); otherwise the call fails, so a folder another user made first in
  a shared `/tmp` (Linux without `XDG_RUNTIME_DIR`) never gives LibreOffice their profile
  (`a_pool_folder_another_user_could_reach_is_refused`). The job's input and output folder is removed when the call ends,
  however it ends.
- **Profiles:** never the user's own. Each call takes an idle profile from a pool or makes
  a new slot (`profile-<seed>-<n>`, `<seed>` a hash of the seeded settings, so a slot an
  older build seeded is never taken again, and is removed when a run of the app makes its
  first slot, unless a LibreOffice of that build holds its lock: `an existing profile gets the current seed`, office-convert review
  2026-12-17), so concurrent calls never share one; a warm profile saves
  about 0.2 s a call (Measured). Every profile is seeded before its first start with
  `MacroSecurityLevel` 3, `DisableMacrosExecution` true and `BlockUntrustedRefererLinks`
  true: **document macros never run** (a conversion runs none whatever the profile says, as
  LibreOffice 26.2 loads its input; the seed stops one where a load would run it, such as a
  plain open, and a test opens a document with an open macro both ways); and with
  `Content/Update/Link` at never (Writer 0,
  Calc 1: the two number it differently):
  linked sections, DDE fields and linked sheets are **never updated**, so a conversion reads no
  other file or address into its output. LibreOffice loads some linked pictures without asking
  `BlockUntrustedRefererLinks` (a `.doc`'s, a workbook's; found 2026-12-23 with 26.2.5.2, five
  requests for each), so the seed also sets a manual HTTP and HTTPS proxy that is not there
  (127.0.0.1, port 9) with no exceptions: **no HTTP or HTTPS request leaves the machine**. A
  stale `.lock` from a killed run is removed before a new slot starts.
- **No other machine is contacted, whatever the scheme.** Those pictures (and a `.pptx`'s or
  `.xlsx`'s linked one) were also asked for over `smb:`, `ftp:` and `dav:` through the
  desktop's network mounts (GIO), and on Windows a share (`file://server/`, `\\server\`)
  could be sent the user's sign-in hash. Two rules stop it, proven on Linux (2026-12-23) and
  Windows (2027-01-01):
  - the desktop's profile replaces LibreOffice's list of content providers (`profile_settings`)
    with two: files whose address starts with the pool's own folder, and
    `vnd.sun.star.expand`, which LibreOffice needs to start. Every other scheme, share and
    local file has no provider. LibreOffice's temporary files go into the job's folder
    (`TMPDIR`, `TMP`, `TEMP`), as it may open no other, and so does its folder of extensions for
    all users (`UNO_SHARED_PACKAGES_CACHE`): where LibreOffice may write to its own one (an
    administrator's Windows, an unpacked copy on Linux) it makes it at the start through the
    content broker, and quits without a word when that refuses. The WebAssembly converter has no
    such item: its files are its own and the page's policy stops its requests;
  - LibreOffice opens some files without its content broker: the picture an RTF field
    names, a linked sound or film in a presentation or ODF text, and the picture an embedded SVG
    links to (found 2027-01-01 with 26.2.5.2: of 70 kinds of link, tried one by one under
    `strace`, only these three were opened with the desktop's profile; LibreOffice 26.2.7.2 and
    26.8.2.1 mended the SVG). A document that may hold one (any RTF field,
    as its name can be written in escapes; ODF's `plugin`, PowerPoint's `videoFile` and
    `audioFile`; an SVG's `image` or `feImage`, and any SVG in base64, in an RTF's hex digits or
    gzipped; found by content, also in a document inside a zipped one), one that could hide such a
    name (an entity of its own, XML in an encoding such as UTF-7, a document encrypted with
    Excel's default password, which LibreOffice opens without asking), a zip that
    cannot be read, or one whose local headers and central directory disagree in more than
    the files' times (LibreOffice could read a part the check did not see; 26.2 refuses such a file itself, an older one
    may not) is refused before LibreOffice starts (`may_open_files_itself`), and the
    WebAssembly converter takes it. On Windows a document with an OLE object is refused too (an
    ODF object that is not a part of its document, any in an RTF, an Office XML or a binary
    document): LibreOffice hands a linked one to Windows, which opens its address. A pool folder
    that is not on a drive, such as a temporary folder on a share, is refused there as well.
- **Timeout:** 180 s. Past it the whole process group is killed (the `soffice` launcher
  starts `soffice.bin` as its child; on Windows `taskkill /T`), the profile is deleted
  (it may be half written) and the call fails.
- **Page side** (`packages/office-convert`, `convert` and `available`): when
  `nativeCaps().libreoffice` is set, `convert` calls the command through
  `withNativeFallback(native, wasm, 'LibreOffice')`, so any native failure runs the
  WebAssembly converter instead; `available` answers true for every pair the converter
  knows. A conversion cancelled while LibreOffice runs rejects at once with the cancel (the
  process runs to its end; its result is dropped, and a failure after the cancel starts no
  WebAssembly fallback).
- **Notices:** an installed LibreOffice is not distributed with the app, so it needs no
  entry in `NOTICE.md` or [desktop-native-notices.md](desktop-native-notices.md) until it is
  bundled.

Acceptance criteria: native (`cargo test --lib native::libreoffice`):
`reads_the_version_soffice_prints`,
`only_the_converters_formats_and_plain_filter_names_reach_soffice`,
`a_profile_path_becomes_a_file_url`, `an_installed_libreoffice_is_used_only_where_that_is_proven`,
`caps_answers_the_installed_libreoffice_or_null`,
`converts_legacy_and_open_formats_to_ooxml`, `writes_legacy_formats_too`,
`profiles_never_run_document_macros`, `a_documents_open_macro_never_runs_in_a_conversion`,
`a_documents_linked_picture_is_never_fetched`,
`a_documents_linked_picture_elsewhere_on_this_computer_is_never_opened`,
`a_document_libreoffice_opens_files_for_itself_never_reaches_it`,
`a_document_with_an_ole_object_never_reaches_windows_ole`,
`the_folder_libreoffice_may_open_is_never_a_network_share`,
`the_seeded_profile_stops_an_open_macro_that_runs_without_it`,
`a_document_libreoffice_cannot_read_never_answers_empty_bytes`,
`a_pool_folder_another_user_could_reach_is_refused`,
`concurrent_conversions_each_get_their_own_profile`,
`a_conversion_past_its_time_is_killed_and_cleaned_up` (the conversions skip without an
installed LibreOffice); Vitest (`packages/office-convert/tests/native.test.ts`): `uses the
installed LibreOffice when the app has one, with the target filter`, `falls back to the
WebAssembly converter when the native conversion fails`, `keeps the WebAssembly converter
where the app has no LibreOffice, and on the web`, `offers conversions the installed
LibreOffice can do even without the WebAssembly modules`, `a cancelled conversion is not
answered, even when LibreOffice finished`, `Cancel answers at once while LibreOffice is still
converting`.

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

### Multi-core OCR

OCR of a scanned PDF recognises its pages in parallel, in the browser and in the desktop app
alike (owner, 2026-12-05, TODO.md Beta "Multi-core research", pulled forward 2026-12-10). It
needs no native code: tesseract.js already runs each recogniser in its own Web Worker (a
`worker_threads` thread in Node), so several workers read several pages at once. The image
editor's Recognize text reads one picture with its own worker and is not part of this.

- **The pool** (`OcrPool` in `@gladoffice/ocr`, `packages/ocr/src/pool.ts`): the Tesseract workers of one language
  set. A run hands out its pages to at most `ocrPoolSize(pages)` workers, each taking the
  next page when it finishes one; workers are started only as a run needs them, so a
  single-page run starts one. The others start once the first has loaded its language data,
  so a first use downloads it once (then it is in the browser's cache), not once per worker.
  The PDF editor keeps one warm worker between runs, as before (editors/pdf.md, OCR: 2
  minutes idle, dropped after a failed or cancelled run and when another language set is
  used): when a run ends well the pool ends all its workers but the first at once, so four
  workers' 660 MB do not wait idle; the next run starts only the workers it lacks.
- **Drawing ahead:** a page is drawn (rendered and encoded as PNG) before a worker is free
  to read it: when a worker takes page i, page i + size is asked for, so the one drawing
  thread works while the workers read, and at most `size` drawn pages (about 1 MB of PNG
  each) wait. Only the upright drawing is made ahead; the turned ones that orientation
  detection needs are drawn when asked.
- **How many workers:** min(pages, cores − 1, 4, memory budget), through the shared
  `workerCount` (`@gladoffice/platform/map-limited`; Multi-core batch). Cores are
  `navigator.hardwareConcurrency` (Node has it too); the memory budget is a quarter of
  `navigator.deviceMemory` divided by one worker's measured size for the run's largest page
  drawing (`ocrWorkerMb`: 44 MB plus 14 MB per megapixel, so about 166 MB for A4 at 300 dpi
  and 492 MB at the 32-megapixel drawing cap). Where the browser does not give
  `deviceMemory` (Firefox, Safari, iOS) at most 2 workers run: nothing says more
  would fit, and mobile Safari closes a tab near 1 GB. Four is the cap: one thread draws every page (about
  0.8 s each), which keeps up with four workers (about 1.1 s per page between them) but not
  with many more, and four workers already hold about 660 MB while reading (measurements
  below). A second PDFium worker for drawing is not used: it would cost a second copy of
  the open document for a gain that drawing ahead already takes.
- **Order:** pages are read in any order but delivered in page order: page k's text layer is
  added only after the pages before it. The progress keeps its meaning: `done` counts pages
  whose text layer is added, `page` is the page a status line comes from.
- **A failing page:** a page whose recognition or drawing throws is left without text, its
  worker is ended and replaced for the next page, and the run goes on; the run's result
  counts it in `pagesFailed`. When no page was read, the run throws the first page's error.
  A page that could not be drawn fails alone and keeps its worker. A worker whose thread
  dies (a Web Worker's `error`, a Node thread's `error` or `exit`) fails the page it was
  reading, since tesseract.js never settles that job, and the run goes on with a fresh
  worker; a kept worker that died while idle is replaced before the next run uses it.
  A worker that cannot start (language data missing) fails the whole run: tesseract.js tells
  only the `errorHandler` and never settles its start, so the handler fails it. Workers are made
  with an `errorHandler`, because tesseract.js otherwise rethrows a failed job inside its
  worker's message handler: in the Office conversion's worker that uncaught error ended the
  whole conversion. The OCR dialog's closing message names the unread pages
  (`dialogs.ocr.unread`); the AI op's reply does too.
- **Progress while starting:** a worker loading its language data reports it as the page it
  is about to read, so a first use in a large language shows the download.
- **Cancel:** the run's `beforePage` throwing (the AI run's stop, a document that changed)
  or its `AbortSignal` (the busy overlay's Cancel) ends every worker of the pool at once,
  mid-page, and the run rejects at once; tesseract.js has no other way to stop a page. No
  page is drawn ahead after it (the drawings already sent to the PDFium worker, at most one
  per worker, still finish), and a page whose text was being added when it came is left
  alone. The Office conversion's progress counts pages done, so it only moves forward.

Measured 2026-12-10 on this machine (20 cores, Node 24, `ocrPages` as the Office conversion
calls it: pages drawn at 300 dpi on the calling thread, recognised in `worker_threads`), a
12-page French report from the Word corpus turned into a scan (each page rasterised at
200 dpi), `fra`, orientation detection off, niced through the shared heavy-job lanes while
other agents kept the load at 20 to 60, so wall times are noisy and CPU time is the steady
figure. Script: `../tmp/native-mc-ocr/zz-ocr-bench.test.ts`.

| Workers | Wall, 3 runs (load)                    | CPU time           | Words |
| ------- | -------------------------------------- | ------------------ | ----- |
| 1       | 101.1 s (22), 98.9 s (52), 71.1 s (30) | 73.7, 60.3, 61.7 s | 3,757 |
| 4       | 53.1 s (44), 22.2 s (38), 19.7 s (31)  | 74.3, 60.2, 57.3 s | 3,757 |

The same CPU time and the same words: the pool adds no work and changes no result; at
similar load four workers finish 3.6× sooner (71.1 → 19.7 s). Recognition alone (8 reads of
one page, one worker against four): 46.7 → 19.9 s and 65.6 → 17.3 s at load 50 to 74, CPU
35 to 38 s either way. One page costs about 0.5 s to draw and 0.3 s to encode as PNG, both
on the single drawing thread, against about 4.5 s of recognition. Memory: one worker holds
44 MB after loading `fra` and about 160 MB after reading a 300 dpi page (WebAssembly memory
does not shrink), four about 660 MB; hence `ocrWorkerMb` (44 MB plus 14 MB per megapixel of the
page's 8.4-megapixel drawing), and the idle pool keeps only one.

Drawing ahead, four workers, the run before it (each worker drew its next page only after
reading the last) against drawing ahead, interleaved, same setup:

| Four workers  | Wall, 3 runs (load)                   | CPU time           |
| ------------- | ------------------------------------- | ------------------ |
| without       | 19.4 s (33), 20.7 s (26), 47.5 s (23) | 57.3, 59.7, 73.4 s |
| drawing ahead | 18.2 s (30), 17.6 s (24), 27.8 s (39) | 58.8, 52.0, 70.9 s |

6 to 15 % sooner in the quieter runs, against a floor of CPU time ÷ 4 = 13 to 15 s; the rest
is the first page's drawing and the last pages' tail, which a second drawing worker would
not remove.

Measured 2026-12-31, eight dense pages of the same report as a scan (grey JPEG at 200 dpi),
`fra`, orientation detection on, medians of three runs. Chromium: headless, against the dev
server, the PDFium worker drawing, load 4 to 6. Node: the built CLI's `pdf apply` with
`pdf_ocr`, the whole command, load 9 to 11. The words are the same for every number of workers.

| Workers | Chromium | The CLI | The CLI's peak memory |
| ------- | -------- | ------- | --------------------- |
| 1       | 17.5 s   | 25.6 s  | 0.7 GB                |
| 2       | 10.1 s   | 15.4 s  | 0.9 GB                |
| 3       | 8.7 s    | –       | –                     |
| 4       | 6.9 s    | 10.4 s  | 1.2 GB                |

The browser's pool of four is 2.5 times as fast as one worker, and so is the CLI's.

**In the CLI** (`pdf apply` with `pdf_ocr`, `convert` of a scanned PDF, a recipe's OCR step) Node
tells no `deviceMemory`, so the CLI gives the number itself (decision 2026-12-31): `poolSize()`,
the batch convert's rule (half the cores, 2 GB of free memory a worker, at most four), when that is
more than two. Else the rule above stays (two at most): macOS counts no cached memory as free, so
`poolSize()` is mostly one there. Four workers
read these pages in 10.4 s, the two it used before in 15.4 s, for 0.3 GB more. In a batch convert's own workers the rule above stays (two at most), since several files
run at once there. Tests: `OCR takes three or four workers by the batch's limit, else
keeps its own rule` (`packages/cli/tests/ocr-workers.test.ts`), `pdf_ocr and the Office conversion read
on the workers the caller allows` (`apps/pdf/tests/engine/ocr-worker-cap.test.ts`).

Acceptance: `the pool delivers results in page order whatever order the pages finish`,
`the pool uses at most its size and one worker for one page`, `the other workers start once
the first one is ready`, `after a run the pool keeps one warm worker and ends the others`, `a failing page is reported
and the others are kept`, `cancelling the pool ends every worker and rejects at once`,
`the pool size follows cores, memory, page size and the cap`, `a starting worker reports its
language download`, `a page error that is not the worker’s keeps the worker`, `a worker that
dies fails its page, and the run goes on with a fresh worker`
(`packages/ocr/tests/pool.test.ts`), `a failed recognition never throws outside its own
promise`, `a worker that dies says so, in Node and in a browser`, `a worker whose language
data cannot load fails to start` (`packages/ocr/tests/worker-options.test.ts`);
`OCR recognises pages on several workers and adds the text in page order`, `OCR keeps the
other pages when one page fails`, `cancelling OCR ends every worker`, `OCR draws the next
pages while the workers read, at most one per worker waiting`, `OCR without a memory figure
reads on two workers and draws nothing after Cancel` (`apps/pdf/tests/engine/ocr-warm.test.ts`);
`the OCR dialog names the pages that could not be read` (`apps/pdf/tests/app/pdf-agent-ocr.test.ts`).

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
  tries an installed Tesseract 5 (`libtesseract.so.5`; Homebrew's `libtesseract.5.dylib`),
  so an unpackaged build has the same code path. Windows has no such fallback: a bare DLL
  name would be searched for on the current folder and `PATH`, which other programs control,
  so there it is the bundled copy or tesseract.js.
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
worker is native, else with tesseract.js's `ocrWorkerMb`; where the webview does not tell the
memory, native engines may still run four (`native engines plan with their own memory and are
not held to two where it is unknown`, `packages/ocr/tests/pool.test.ts`). Leptonica's messages are off
(`setMsgSeverity(L_SEVERITY_NONE)` when the library exports it, else its warnings are
compiled out), so a new engine writes nothing to the app's error output.

### OCR with the large model (PP-OCRv6)

Desktop app only (decision 2026-12-31). Once its models are downloaded, `@gladoffice/ocr` reads
pages with PaddleOCR's PP-OCRv6 small (Apache-2.0, code and weights) on the app's ONNX Runtime
instead of Tesseract. The callers (the PDF editor's OCR and Office conversion, the image editor's
Recognize text, the AI attachments) do not change: `createOcrWorker` answers a worker with the
same `recognize` and `terminate`, whose words have a box, a confidence, a line and a block.

**Which languages.** One recogniser reads a page, chosen by the languages asked for; English goes
with every one. Any other mix, Vietnamese (the models lack its tone-marked letters), Hebrew
(no model), Russian and Arabic (measured below) stay with Tesseract.

| Languages                                                       | Recogniser             |
| --------------------------------------------------------------- | ---------------------- |
| eng chi_sim chi_tra jpn fra deu spa por ita nld pol ces ind msa | PP-OCRv6 small         |
| kor, hin, tha                                                   | that script's PP-OCRv5 |

**Measured** (31 December 2026, native ONNX Runtime 1.28.0 with 4 threads against tesseract.js with
the same `tessdata_fast` files as the app; median character error, spaces left out). Drawn: one
page of our help text at 300 dpi, straight, turned, slanted by 3° and photographed. Scans: proofread
Wikisource pages taken at random, before any was read; their texts have marks the print lacks, so
only the difference counts.

| Language            | Drawn: PP-OCR | Tesseract | Scans: PP-OCR | Tesseract | Scans where PP-OCR is better |
| ------------------- | ------------- | --------- | ------------- | --------- | ---------------------------- |
| English             | 0.05 %        | 0.6 %     | 2.1 %         | 2.3 %     | 8 of 8                       |
| German              | 0.05 %        | 0.4 %     | 20 %          | 27 %      | 5 of 6                       |
| French              |               |           | 3.5 %         | 4.2 %     | 5 of 6                       |
| Simplified Chinese  | 0.07 %        | 3.6 %     |               |           |                              |
| Traditional Chinese | 0.13 %        | 3.9 %     | 25 %          | 103 %     | 6 of 6 (4 vertical)          |
| Japanese            | 0.40 %        | 6.1 %     | 16 %          | 100 %     | 6 of 6 (5 vertical)          |
| Korean              | 0.7 %         | 16 %      | 100 %         | 99 %      | 2 of 5 (old vertical books)  |
| Hindi               | 2.6 %         | 3.6 %     | 9.6 %         | 13 %      | 6 of 6                       |
| Thai                | 0.8 %         | 3.3 %     | 23 %          | 51 %      | 5 of 6                       |
| Russian (left out)  | 3.7 %         | 0.6 %     | 14 %          | 16 %      | 4 of 6                       |
| Arabic (left out)   | 26 %          | 17 %      | 41 %          | 49 %      | 6 of 6                       |

The Russian and Arabic recognisers leave out the Latin words on a page. A scan takes about 3.5 s
(Tesseract 4 to 9 s on level text), a 300 dpi page 5 to 9 s, on a busy computer; the processor time
is two to three times Tesseract's. At most 2.5 GB of memory. PP-OCRv6 medium read about as well, took
three to ten times as long and up to 5.8 GB, so it is not used. Its dictionary has no „ and no ¡: a German
opening quotation mark is lost or read as another.

**When.** The app's caps offer `onnx` (there is no WebAssembly path), the
model is downloaded and fits (`withLarger`; desktop.md, Larger AI models), and the languages have a
recogniser. Else the worker is the one of today: the app's Tesseract, then tesseract.js. From the
first page that fails, that one reads the rest, the large model is ended at once and it is not opened
again in that visit.

**The models** are PaddlePaddle's official ONNX files with their first and last steps moved into the
graph (`packages/ocr/tools/convert-ppocr.py`), so that only bytes cross the app's port: pixels go in
as `uint8` `[N, H, W, 3]` RGB, the detector answers its map as `uint8`, and a recogniser answers
the best character and its probability at each step (`int32`, `float32`) instead of 18,710 floats a
step, 7 MB a line. The weights are not changed. One file, `ppocr-characters.json`, holds each
recogniser's characters.

**Reading a page** (`packages/ocr/src/large/`, no browser global, so tests run it in Node):

1. The page's quarter turn, by the orientation model on a small copy. `recognizeBestOrientation`
   asks it first and reads that way up; the other turns are read only when that reads poorly.
2. Text regions, by the detector on a copy of at most 1,344 × 1,920 pixels by area, so that a long
   screenshot's letters stay legible: connected areas of the map, each its smallest turned
   rectangle, grown by the model's own ratio. A slanted line keeps its slant.
3. Each region, straightened to 48 pixels high, goes through the recogniser in batches of like
   width. One at least three times as tall as wide is read from top to bottom; from one and a half
   times it is read both ways and the surer reading kept (a lone "1"). Only Chinese and Japanese
   are kept as columns; other text on its side, as a chart's axis, is left out.
4. Words: the recogniser gives spaces and each character's place along the line. A word's edges
   are the clear columns between two words, and a line's top and bottom are its first and last rows
   with ink, so the boxes fit the print as Tesseract's do. Chinese and
   Japanese have no spaces: a run is cut every four characters, Thai at its words (`Intl.Segmenter`),
   so that a slanted line's boxes stay as low as its print and a page's score counts more than its
   lines. The cuts are where `joinOcrWords` puts no space. A column's words are its characters.
5. Lines and blocks: regions side by side are one line, by the height of their letters; a clear
   gutter between two sides of running text makes columns, a wide space makes a new block. A
   table's rows stay rows. Columns of vertical text go from right to left, after the level text.

It runs in one Web Worker for the page (`serveNativeOnnx` with `cpu`), however many workers the
page pool asks for: the runtime already uses every core for one page, and the app keeps four
sessions in all. The pool still draws the next pages meanwhile. The last `terminate` ends the
Web Worker and its sessions.

The Office conversion reads its pages in a worker of its own; it reaches the page's model through
a `MessagePort` (`serveLarge`, `largeThrough`). It replaces a scan by its text only when the page is one
of text. Tesseract reads a photo as unsure letters, so its score tells; the large model leaves out
what it is unsure of, and four clear words on a sign score as a page does. With it the page
also needs 60 letters over 3 % of its area, else the picture stays.

Size budget: 1,050 lines of source without tests and the conversion script.

Tables: not built. PaddleOCR's own figure for its small table model is 64 % and it needs another
152 MB; the Office conversion finds ruled tables itself.

Acceptance (`packages/ocr/tests/large.test.ts`, `large-worker.test.ts`):
`a slanted region is its smallest turned rectangle, grown`, `a faint or tiny area is no region`,
`a region is straightened, and as a column read from top to bottom`,
`repeated steps are one character and spaces part words`,
`word edges are the clear columns between words and the box fits the ink`,
`a wide gap parts words in a script without spaces`,
`a Chinese line is several words, and its text is joined without spaces`, `Thai is cut at its words`,
`a slanted line's words are no taller than their print and slant`,
`lines go by the height of their letters, not of a slanted box`,
`columns of vertical text are read from right to left, after the level text`,
`a long screenshot keeps the size of its letters for the detector`,
`a tall region is a column only when it reads as Chinese or Japanese`,
`a narrow single character is read upright and turned, and the surer reading kept`,
`a page of columns is a page of text to the large model`,
`a model that failed on a page is not opened again in the visit`,
`two columns are read one after the other and a table by rows`,
`one recogniser reads the languages asked for, or none does`,
`the large model reads when it is here, else the worker of today`,
`a page the large model cannot read is read by the worker of today`,
`workers share one large model and the last to end closes it`,
`the page's turn is asked first and read once`; `apps/pdf/tests/engine/officeOcr.test.ts`:
`a photo of a sign keeps its picture though the large model reads the sign well`.

### Multi-core batch (owner, 2026-12-05; pulled forward 2026-12-10)

Batch operations process files in parallel where the work leaves the page's thread (a worker,
the browser's own image decoder and encoders); work that needs the page (a hidden editor's
DOM, the one PDFium instance on the page) stays one file at a time. This is the web build's
path, so the desktop app gets it too; no native code.

#### The shared helper (`@gladoffice/platform/map-limited`)

- `mapLimited(items, limit, run, { signal?, weigh?, budget? })`: each item's result in the
  items' order, with at most `limit` runs at once, started in the items' order (a limit that
  is not a positive number is 1). A run that throws stops new starts and rejects (callers that
  must go on catch inside `run`). Once `signal` is aborted no item starts; the running ones
  end on their own (each run hears the signal itself), and the result has no entry for the
  items that never started. With `weigh` (a file's bytes) the running items' weights stay
  within `budget` (`BATCH_BYTES`, 64 MB, by default): items are admitted in order, and an
  item heavier than the budget waits until nothing runs and runs alone, so a few large files
  (layered PSDs, big TIFFs, read whole before they decode) never decode side by side
  (review B-P2a, 2026-12-10).
- `batchLimit(cores?, memoryGb?)`: how many files at once: half the cores
  (`navigator.hardwareConcurrency`), at least 1 and at most 4, and at most half the memory in
  GB where the browser reports it (`navigator.deviceMemory`, Chromium only; a rounded value,
  so a 2 GB phone gets 1); where it is unknown (Firefox, Safari, so possibly a phone) at most 2.
  This machine (20 cores, 32 reported) gets 4. A flat 24-megapixel picture holds about 100 MB
  of pixels a copy; larger inputs are held back by the bytes budget above.
- **Pool sizes**: `workerCount({ cores, memoryGb, jobMb, coreShare, spareCores, memoryShare,
max, unknownMemory, jobs })` is the one rule every pool uses: the cores it may use, the
  memory it may take at `jobMb` a job, the cap (4) and 2 where the memory is unknown.
  `batchLimit` is `workerCount` with half the cores and 2 GB a file; OCR's `ocrPoolSize`
  (Multi-core OCR) is `workerCount` with a core kept, a quarter of the memory and
  its measured MB a worker (`map-limited.test.ts` pins both). Pools do not see each other:
  OCR in one tab and a batch in another each size themselves. Nor do they count the
  desktop's native memory: open ONNX sessions (up to 4, each holding its weights; ONNX
  Runtime) and the sheets engine processes (Sheets) are outside every pool's budget. The
  memory shares above (a quarter for OCR, half for a batch) leave the rest for them; a
  shared count is not worth a cross-process ledger while the shares hold.
- The build's compressed sizes (`apps/web/config/compressed-sizes.ts`) use the same
  `mapLimited`; the copy there is deleted.

#### Which batches run in parallel

- **Batch convert** (conversions.md 10.3): pictures through the picture batch, and files that
  are skipped before they open, run in up to `batchLimit()` lanes. Files that open in a
  hidden editor (a frame or a page container: DOM, layout and the editor's memory; only one
  host exists at a time) and pictures → PDF (PDFium's WebAssembly, one instance on the page)
  run one at a time in one page lane, beside the picture lanes.
- **Batch images** (conversions.md 4, `convertPictures`): up to `batchLimit()` files at once
  (`concurrency` option; the Image tab's Batch dialog and Batch convert both use it).
- **The format worker** (image-editor.md, AVIF out): a pool of up to `batchLimit()` workers
  (`src/formats/run.ts`); a request goes to an idle worker, else a new one while under the
  limit, else the least busy. The first worker is kept as before; the others close after 10 s
  without work, so an editor that converted a batch does not keep four workers.
- **Stay serial**, with the reason:
  - the PDF editor's batch (Bates numbers run on from file to file in input order; PDFium
    runs on the page);
  - design Bulk create (`file.bulk`, the agent op `bulkCreate`): one model operation in
    memory that takes milliseconds; its pages then render in the editor's own DOM;
  - every hidden-editor export (above);
  - the Design editor's page pictures (`pagesZip`): the drawing is the page's own DOM and
    canvas, so two or three pages at once in one page gain an eighth at most (below);
  - the CLI's mail merge (`merge --split`): 200 records take 2 to 3 s more than one, about
    12 ms each, less than a worker's start is worth.
- **Page pictures in the CLI** (`render` of a `.glad` or a presentation; agent-editors.md,
  Render): a document of 24 pages or more is drawn by two browsers, each taking the next page
  when it finishes one, when `poolSize()` (the batch convert's rule: half the cores, 2 GB of
  free memory a job) allows two; never more for one render, as in the batch convert. The files
  are listed in page order. A second browser that does not start leaves its pages to the first.
  A page that fails fails the command, as with one browser, once the page the other is at is
  written, and both are closed. One browser still draws shorter documents, frames over time (video.md, 6), and documents with a video's clips or a
  3D model, which each browser would have to hold.
- **The CLI's batch convert** (conversions.md, Batch convert in the CLI and MCP): up to
  `batchLimit(availableParallelism(), freemem() in GB)` files at once, each in a Node worker
  thread (`packages/cli/src/commands/convert-pool.ts`). A worker loads the convert module once
  and converts one file at a time with its own engines (the spreadsheet engine's WebAssembly,
  PDFium, the docx engine), so no engine instance is shared between files that run at once and
  no route has to stay serial for one; a Word or Excel PDF starts its own headless browser per
  file, as before, so those weigh at least half the bytes budget (`jobWeight`: PDF, JPEG, WebP,
  AVIF and video targets, and JPEG, WebP, AVIF, BMP, design and SVG sources): at most two
  browsers run at once. A worker runs each file as one command of its own (`withWrites`,
  `withOpenScope`, as `cli.ts` does): an output found missing is created only while it is
  still missing, so two files that run at once never overwrite one output (the second is
  refused with `output_exists`, as one at a time), and the files a worker wrote go back with
  its answer into the command's own list (`noteWritten`), so an HTTP MCP client gets a link
  to each (review B-P1). Names, the `--json` report (`converted`, `skipped`, `files`), the exit code
  and `status: partial` are the same as one at a time: targets and unique names are planned
  in input order before any file runs, and results are reported in input order. A worker that
  crashes or ends (its `error` or `exit` event) fails only its own file
  (`conversion_failed`); the others go on (review B-P2b). A refusal keeps
  its code, message, suggestion and detail across the thread. `GLADOFFICE_CONVERT_JOBS` sets
  how many (1: one at a time in the CLI's own thread). Workers start only from the built
  module (`dist/lazy-commands-convert-run.mjs`); run from the TypeScript source (the unit
  tests) the batch is one at a time. The progress line on stderr counts the files started.

#### Progress, Cancel, errors

- Progress "{current} of {total}" counts the files started, so it only grows and ends at the
  total; the name is the document converting in a hidden editor while one does (its export's
  percent stays under its name as pictures start beside it), else the file that started last
  (review B-P3b). Each start still paints before that file is
  read (`nextPaint`; shell.md, Long actions).
- Cancel: no file starts after it; a running hidden editor is disposed at once (as before),
  running pictures finish, and nothing is exported.
- One file's failure is listed with its reason and the others go on. Results, skipped files
  and notes are in the input order, and output names are made unique in the input order, so
  a parallel run gives the same ZIP as a serial one.

#### Acceptance

- Unit (`packages/platform/tests/map-limited.test.ts`): `results come in the input order`,
  `no more than the limit run at once`, `a throw stops new starts`, `an aborted signal starts
nothing more`, `the batch limit is half the cores, at most 4, and fits the memory`.
- Unit (`packages/image-editor/tests/batch.test.ts`): `pictures convert in parallel up to the
limit and come back in input order`, `one unreadable picture does not stop the others`,
  `Cancel stops after the current file` (no file starts after Cancel).
- Unit (`apps/web/tests/convert-runner.test.ts`): `pictures convert in parallel while hidden
editors stay one at a time`, `results and skipped files keep the input order in a parallel
run`, and the existing tests (one host at a time, Cancel, progress).
- Unit (`packages/image-editor/tests/format-pool.test.ts`): `format requests spread over
several workers up to the limit`, `a crashed worker rejects only its own requests`;
  (`batch.test.ts`) `a picture over the bytes budget converts alone`; (`map-limited.test.ts`)
  `the weights in flight stay within the budget and a heavier item runs alone`, `a limit that
is not a number runs one at a time`.
- Unit (`packages/cli/tests/convert-pool.test.ts`): `the report keeps the input order when
files finish in another order`, `a worker's answer and error reach the batch as the file's
result`, `two files that run at once never overwrite one output, and the written files are
reported`, `a picture or a Word PDF weighs at least half the bytes budget: two browsers at
once`, `the worker pool runs up to its size at once and a crashed worker fails only its file`
  (a worker that exits fails its file too, and its files reach the command's list); `packages/cli/tests/convert-batch.test.ts` unchanged.
- Unit (`packages/cli/tests/render-browsers.test.ts`): `pages come back in their order, each
browser drawing one at a time`, `a failure is thrown after the page the other browser is at, and
nothing starts after it`, `a short deck, or little memory, takes one browser`, `a long
deck is drawn by two browsers and listed in page order`, `a second browser that does not start leaves every page to the first`, `a page that fails ends the render and closes both
browsers`.
- Built package (`packages/cli/tests/dist-convert-pool.test.ts`, runs dist/): `a worker
converts its file and never runs the command line itself`, `an HTTP MCP client gets a download
link for every file the workers wrote` (fails without the written files sent back, B-P1).
- E2E (later, Chromium): `e2e/web/batch-convert.spec.ts`, `e2e/web/image-batch.spec.ts`,
  `e2e/web/batch-convert-dialog-exports.spec.ts`.

#### Measured (Multi-core batch, 2026-12-10)

Batch convert's runner (`convertFiles`) in headless Chromium against the dev server, 20 PNG
photos of 1200 × 900 with noise, serial (`concurrency: 1`, as before) and parallel (the
default, 4 here) alternating so both see the same load; this machine has 20 cores, and other
agents kept its load at 25–58 (the load average at each run's start is noted). Milliseconds:

| Target                       | Serial, 3 runs (load)                 | Parallel, 3 runs (load)               | Speed-up |
| ---------------------------- | ------------------------------------- | ------------------------------------- | -------- |
| AVIF (format workers)        | 97,761 (38), 62,663 (58), 71,217 (30) | 32,501 (53), 18,060 (34), 16,224 (30) | 3.0–4.4× |
| JPEG (the browser's encoder) | 1,621 (29), 1,462 (28), 1,551 (28)    | 976 (29), 890 (28), 1,131 (28)        | 1.4–1.6× |
| TIFF (format workers)        | 2,037 (27), 1,641 (27), 1,780 (25)    | 1,129 (27), 722 (25), 823 (25)        | 1.8–2.3× |

Documents through hidden editors are unchanged (one at a time). The dev server misplaces the
AVIF encoder's WebAssembly (its optimized dependencies), so the measuring script served that
file from `node_modules`; a built preview serves it itself.

The CLI's batch convert, built (`node packages/cli/bin/gladoffice convert … --out <dir>`),
`GLADOFFICE_CONVERT_JOBS=1` (one at a time, as before) and the pool (4 here) alternating;
seconds, the load average at each run's start in brackets. 20 PNG photos of 1200 × 900 with
noise to WebP (the browser's codec, a headless Chromium per file); 10 documents: 4 DOCX → PDF
(a Chromium per file), 3 XLSX → CSV, 3 Markdown → DOCX. The `--json` reports of both are the
same but for the folder name.

| Batch        | One at a time                                           | Pool, before the two-browser cap | Pool, two browsers at most |
| ------------ | ------------------------------------------------------- | -------------------------------- | -------------------------- |
| 20 pictures  | 81.9 (66), 57.6 (68), 105.7 (59), 82.0 (90), 104.9 (84) | 36.0 (62), 27.8 (51), 26.8 (78)  | 48.8 (77), 39.0 (88)       |
| 10 documents | 21.1 (62), 23.1 (61), 22.8 (61), 29.8 (50), 31.2 (85)   | 11.1 (58), 12.8 (60), 17.2 (65)  | 26.5 (72), 21.6 (90)       |

The pool is kept for every route: it helped both batches, also with the browsers capped at two
(the review's memory limit, B-P2a), at a load of 50–90 from other agents; with fewer
browsers at once the documents gain least, as their time is the browsers'.

#### Measured (Multi-core batch, 2026-12-31)

Load 8 to 13 unless noted, medians of three runs.

- The built CLI, 12 mixed files to PDF (2 Markdown, 2 Word, 2 Excel, 4 PNG, 2 designs): 22.9 s one
  at a time, 14.9 s with two at once, 15.1 s with the pool of four (1.5 times): at most two
  browsers run, so four add nothing to two.
- The app, the same files, documents to PDF and pictures to AVIF, headless Chromium against the
  dev server (its unbundled modules make every hidden editor slow to open), one run each: 85.5 s
  with one picture at a time, 76.6 s as shipped. The eight documents' one lane takes nearly all of
  it, and they share the page's thread, so more lanes would not help.
- Design page pictures in one page, 8 slides at 2×, by the export's own code: 2.4 s one at a time,
  2.4 s with two at once, 2.1 s with three. In browser pages of their own, which the app cannot
  have, 1.5 s and 1.2 s.
- `render` in the built CLI at 2×, a deck's 8 slides repeated; one browser peaks at about
  630 MB, two at 1,010 MB; the PNG files are the same bytes:

| Pages | One browser | Two browsers | Speed-up |
| ----- | ----------- | ------------ | -------- |
| 12    | 6.3 s       | 4.9 s        | 1.3×     |
| 24    | 11.4 s      | 7.1 s        | 1.6×     |
| 36    | 15.4 s      | 9.2 s        | 1.7×     |

About 1.7 s of each run is the start, so 24 pages is where the second browser reaches 1.6 times.

### Image encoding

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
  encodes with WASM); a quality outside 0–100 is clamped. Every input is checked before
  rav1e sees it, so nothing untested reaches it, and the tests encode 1 × 1, thin,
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
- **Graphics go to the web encoder** (2027-01-01): a picture of at most 2 Mpx in which over
  70% of the pixels are within one level a channel of their left neighbour (two fully
  transparent pixels count as alike; about 256 rows are looked at, 5 to 8 ms) is a graphic,
  a screenshot or a photo on a plain ground. It is encoded with the WASM encoder also where
  a native one exists, so its file is the web's, byte for byte. rav1e has no palette and no
  block copy, which libaom uses for such pictures, and no setting of it makes up for that
  (Measured, graphics). The price is time: about 1 to 5 s. Over 2 Mpx (1920 × 1080 is under it) the
  native encoder stays: a dense 2400 × 1530 screenshot took one WASM thread over half a minute
  on a busy computer, and the native encoder under 2 s. When the WASM encoder is missing or
  fails, the native one writes the graphic.
- **Chroma of the WASM encoder:** a graphic by the same rule (`isGraphic`,
  `src/formats/graphic.ts`), of any size and in the browser too, is written in 4:4:4; a
  photo stays 4:2:0. At 4:2:0 a red and a green line of one pixel side by side came out as
  the same brown. Measured on eight graphics and screenshots (2027-01-01): 1 to 14% more
  bytes at quality 60 and 5 to 27% at 80 (the 27% is 690 bytes), a higher SSIMULACRA2 in all
  eight at 60 (a chart of thin lines 64.7 → 85.7), and about 15% more time.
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
  `a native failure falls back to WASM`, `a picture past the native limits encodes with WASM
without asking or warning` (the page checks the command's size limits itself), `a graphic or
screenshot encodes with WASM, a photo natively`, `pixels nobody sees count as smooth,
whatever their colour`, `a graphic over 2 megapixels encodes natively, as WASM would take
too long`, `a graphic encodes natively when the WASM encoder is missing or fails`.
- Vitest (`packages/image-editor/tests/formats.test.ts`): `thin lines of two colours stay
apart in the AVIF of a graphic`.

#### Measured (Image encoding, 2026-12-10)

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

##### Calibration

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

##### Measured, graphics (2027-01-01)

Six graphics (a gradient, a colour mesh, a poster with text, a gradient with grain, a map, a
logo card), three app screenshots (2400 × 1260 to 1530) and five photos. The native file
against the web encoder's, as geometric means: at the app's setting, and the size it would
need for the web file's SSIMULACRA2 (from files at three or four quantizer indexes; the
graphics' means leave out up to three pictures whose files were all far from that score):

| rav1e's settings                                      | Graphics, 60 | Screenshots, 60 | Photos, 60 |
| ----------------------------------------------------- | ------------ | --------------- | ---------- |
| The app's (ravif, speed 6), same setting              | +87%         | +56%            | +1%        |
| The app's, same SSIMULACRA2                           | +77%         | +63%            | +6%        |
| rav1e's own speed 6, blocks to 64 (ravif stops at 16) | +48%         | +75%            | +7%        |
| The same, blocks to 32                                | +54%         | +76%            | +7%        |
| The same, blocks to 64, 10 bits                       | +48%         | +72%            | +3%        |
| The same, blocks to 64, 4:2:0                         | +69%         | +77%            | +8%        |

With the rule (Graphics go to the web encoder), at the app's setting, all of the WASM files
here still in 4:2:0:

| Pictures                                             | 60, before | 60, after | 80, before | 80, after |
| ---------------------------------------------------- | ---------- | --------- | ---------- | --------- |
| The graphics but the one with grain                  | 56 to 105% | 0         | 64 to 163% | 0         |
| The three screenshots                                | 22 to 85%  | 0         | 27 to 76%  | 0         |
| The five photos                                      | −6 to +8%  | −6 to +4% | −5 to +9%  | −5 to +3% |
| 32 template pictures (drawn, rendered, photos), mean | +29%       | +1%       | +26%       | +1%       |
| The same, the largest                                | +139%      | +22%      | +145%      | +17%      |

The 32 were picked evenly over the smooth share from 0.60 to 0.96. A picture that stays
native is at most 22% larger. Of the calibration's 20 photos one passes the 70%. Not caught:
a smooth gradient with grain (4.3 KB against 1.9 KB at 60, 62 KB against 4 KB at 80), whose
neighbours differ as a photo's do. Seconds a picture on a machine
at load 50: graphics 0.5 natively and 2.4 with WASM, screenshots 1.2 and 17 (35 to 43 for
the densest, a spreadsheet; 3 to 5 for the other two). libaom's speed 7 halves the
spreadsheet's time for 6% more bytes; the speed stays the web's 6, so the files stay the same.

### PDF rendering

Every PDF page is drawn by the page's WASM PDFium, in the desktop app too. The desktop app
drew OCR's pages with a native PDFium (pdfium-render) from 2026-12-10 to 2026-12-12; it was
deleted with its library, staging script and notices (owner decision,
[desktop-electron.md](desktop-electron.md), Owner decisions 9). Measured on 50 pages at
150 dpi (2026-12-10, `../tmp/electron/encoders-vs-chromium.md`): native page drawing was no
faster than WASM (0.5× to 1.1×), and OCR's pages were faster natively only through the PNG
encoder (the png crate's `Fastest` against the page's `CompressionStream` deflate). Chromium's
own encoder (`OffscreenCanvas.convertToBlob`) closes most of that gap: 126 ms a 300 dpi page
against native 87 ms and the own encoder's 212 ms, under 1 % of a page's recognition. So
`rasterizeForOcr` (`apps/pdf/src/engine/ocr/raster.ts`) encodes OCR pages with
`convertToBlob` wherever `OffscreenCanvas` exists (the web app, the desktop app, the PDFium
worker) and with `encodeRgbaAsPng` where it does not (Node: the CLI and MCP).

Acceptance (`apps/pdf/tests/engine/ocr-raster.test.ts`): `OCR pages are encoded through
convertToBlob as PNG`, `without OffscreenCanvas OCR pages are still PNG`; in Chromium, with
the real encoder (`e2e/web/pdf-office-ocr.spec.ts`): `OCR page pictures are Chromium PNGs of
the PDFium raster, pixel for pixel`.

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
- **Checked input:** sides 1–16,384 and at most
  64 Mpx, the body exactly `width × height × 4` bytes, at most 2²⁴ layers and every label
  below `layers` or the no-region mark, each parameter finite and in range (cut-out 0 or 1,
  angles 0–180, lengths 0–1,000, iterations 0–100, decimals 0–8). Anything else is an
  error, so the WebAssembly runs (`a_bad_request_is_refused_before_the_tracer`). A panic
  inside the tracer answers an error (A panic is an error), but the release build does not
  check integer overflow; test builds do, and `odd_label_maps_trace_without_a_panic` traces hundreds of odd maps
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

- **Command:** `native_mp3_encode`. Raw body: the samples of one channel or two interleaved,
  `f32` little-endian. `x-native-meta`: `{ "rate", "kbps", "channels" }` (`kbps` 0 = 192;
  `channels` 1 or 2). Answer: the MP3 file, mono for one channel (an MP3 written back into
  itself keeps its channels and rate: audio.md, Bitrate).
- **Caps:** `"mp3": true`.
- **Same result:** byte for byte on Linux; elsewhere the same frames. The encoder calls
  maths functions (`sin`, `cos`, `powf`, `log10`), whose last bit can differ natively; with
  glibc every file tested came out the WebAssembly's (the 5-minute track below too), and
  `the_native_file_is_the_web_builds_byte_for_byte` holds it there against
  `packages/audio-core/tests/fixtures/tone-1s-128.mp3` (`mp3-native.test.ts` keeps that the
  WebAssembly's file). The MSVC and Apple libraries were never measured, so on Windows and
  macOS the test checks the length (a constant bitrate makes it independent of the sound),
  the frame header and the Xing tag.
- **One core:** MP3 frames share the bit reservoir, so a file is one serial encode; a split
  into parts would change the bytes. One call is one thread.
- **Checked input:** one of the nine MPEG-1, 2 and 2.5 rates, 8 to 48 kHz, which choose
  the MPEG version (the page resamples others first), a bitrate of 0 or 8–320 kbit/s
  (rusty_mp3 snaps it to the version's table: MPEG-2 and 2.5 stop at 160), 1 or 2
  channels, a body of whole samples (a multiple of 4 bytes per channel), not empty and at
  most 1 GiB (about 46 minutes of 48 kHz stereo). Anything else is an error, so the Worker encodes
  (`a_bad_request_is_refused_before_the_encoder`).
- **Memory:** the app decodes the samples from the request's own body (no owned copy) and
  the encoder sanitizes them in place and streams them frame by frame, so the app holds the
  body and one copy of the samples, at most 2 GiB; the page holds its channels and their
  interleaved copy. Past 1 GiB the page does not ask (`nativeMp3` answers null) and the
  Worker, which takes the channels over, encodes. The trace command decodes its labels the
  same way.
- **The page's side:** audio-core's `nativeMp3(channels, rate, kbps, inPlace)` (no app
  reached: it only builds the call, with `encodeAudio`'s channels, rate and bitrate)
  answers the command, the samples and the metadata, or null at a rate that MP3 encode
  does not keep, whose resampling stays in the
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

#### Measured in the app (AVIF, Trace image, MP3; 2026-12-12)

The three paths above, measured in the Electron app itself (build b40, release addon): the
page calls the compute process through the compute port, against the app's own WebAssembly
worker chunks from the same build; the same release addon called in plain Node on the same
inputs gives the compute alone. Medians of three runs at load 6–10 on 20 cores
(`../tmp/native-rtt/measure.sh`; inputs as above: the 20 photos at 1200 × 900, the 12 MP photo
at High, the 5-minute stereo track). Milliseconds:

| path                     | native in the app | of which the port | addon in Node | WASM in the app |
| ------------------------ | ----------------- | ----------------- | ------------- | --------------- |
| AVIF, 20 photos          | 20,865            | 614               | 17,468        | 79,253          |
| Trace image, whole trace | 12,804            | 102               | 645           | 15,106          |
| MP3, 5-minute track      | 11,713            | 776               | 8,772         | 22,360          |

AVIF is 3.8 times faster natively, MP3 1.9 times. Of the trace, the native call takes 996 ms
(the core 645 ms) and the rest is the worker's JavaScript steps, so the whole trace gains
15 %. The port's share is 1–7 % in all three; the MP3's page-side interleave adds 1,037 ms.

### Tiled models (Smart Upscale and Smart Denoise)

The image editor's tiled models (docs/spec/image-editor.md, Smart Upscale & Enhance and Smart
Denoise) share one tile runner and one worker (`packages/cutout`, `TILE_MODELS`), so Smart
Denoise's NAFNet takes the same native path as the upscaler (ONNX Runtime, The page's side):
the worker's `withFallback` opens the model on `native` first when the app's caps list a GPU
provider, and a native open or run that fails moves the job, from the tile it failed on, to
WebGPU (with a real adapter) or WebAssembly. A CPU-only app keeps the web path. Both models take
and give float32 tensors (their fp16 weights are inside the graph). The page makes a tile's input
from bytes and turns its output, averaged to the result's scale, back into bytes, so where the
caps say `unorm8` the tile crosses the IPC as 8-bit pixels (Commands): the worker hears it in the
page's hello and gives the tile runner a `runBytes`; a runtime without it (the web paths, an older
app) gets float32 and the runner makes the same bytes itself (`toUnorm8`). An upscale tile is then
0.3 MB in and 5 MB out at ×4 (1.3 MB at ×2, 0.3 MB at Keep size) instead of 1.3 and 20 MB; a
denoise tile (320×320 at most: 256 px, a 32 px margin, padded to a multiple of 16) 0.3 MB each
way instead of 1.2 MB.

Acceptance criteria: (Vitest, `packages/cutout/tests/upscale-tiles.test.ts`) `a denoise job runs
on the native runtime first with float32 tiles and finishes on the web path when native fails`,
`an app that takes 8-bit tiles gets them as bytes, and the picture is the same as from float32`;
(`packages/cutout/tests/native-unorm8.test.ts`, with the built addon and ONNX Runtime) `gives the
page's own bytes of its float32 answer` for the upscaler at each scale and the denoiser;
(`packages/heavy-files/tests/native-onnx.test.ts`) `a run in 8-bit pixels sends its uint8 feeds
as unorm8 float32 inputs and asks for unorm8 outputs`, `tells the worker whether the app takes
8-bit pixels, from its caps`, `hears from the hello whether the app takes 8-bit pixels`; (Rust,
`native::onnx::tests`) `the denoise model matches the wasm reference` (the real model from the
`denoise` pack on a 16×16 picture, against values recorded from onnxruntime-web; skipped
without the pack).

#### Measured (tiled models)

2026-12-10, the machine of ONNX Runtime's Measured (i7-12700H, RTX 3050 Ti Laptop, Linux). A
12 MP photo (4000×3000) through the tile runner's plan: Smart Denoise is 192 tiles of 320×320;
Enhance (keep size) runs the upscaler on the 1000×750 picture it works on, 12 tiles of 324×324.
Native: `native::onnx::tests::measure_tiles` (CUDA 13 build of ONNX Runtime 1.28.3, as above),
the model's run time without IPC, median of three whole jobs after a warm-up tile, load average
20–30. WASM: onnxruntime-web 1.31.1's WebAssembly build in Node 24 (default threads), median of
three runs of two tiles each, scaled to the job's tiles (every tile has the same size), load
average 25–51, so its numbers are noisy.

| 12 MP photo                   | CUDA                      | WASM                             |
| ----------------------------- | ------------------------- | -------------------------------- |
| Smart Denoise (192 tiles)     | 49 s (34–50), 0.26 s/tile | about 19 min (18–29), 6.0 s/tile |
| Enhance, keep size (12 tiles) | 5.4 s (5.2–5.6)           | about 5.3 min (4.5–5.5)          |

- **CUDA is about 23× (denoise) and 60× (enhance) faster than WebAssembly** for a whole photo:
  Smart Denoise on a 12 MP photo goes from about 20 minutes to under a minute. The first tile
  of a fresh session pays cuDNN's kernel choice (1.6 s for NAFNet, 0.5 s for the upscaler).
- **IPC** adds 1.2 MB each way for a denoise tile (320×320 float32), small against a 260 ms run
  (IPC throughput, above).
- **WebGPU not measured**: headless Chromium on this machine gets no WebGPU adapter (with and
  without Vulkan); the desktop app's WebGPU against native is measured in step 10 under a
  real display (desktop-electron.md, decision 9). WebGPU against DirectML (Windows) and Core ML
  (macOS) needs those machines.

8-bit tiles through the Electron compute process (2026-12-10, `e2e/desktop/compute.spec.ts`,
the release addon, CUDA; the upscale tile of On Electron above, ×4, float32 and 8-bit runs in
turn in one session; three spec runs, three runs each after a warm-up; beside another agent's
full Chromium E2E suite, load average 16–18):

| run | float32 (21.4 MB), round trip | 8-bit (5.4 MB), round trip | model (`ms`), both |
| --- | ----------------------------- | -------------------------- | ------------------ |
| 1   | 733–741 ms                    | 635–677 ms                 | 585–595 ms         |
| 2   | 725–754 ms                    | 654–674 ms                 | 584–592 ms         |
| 3   | 1,259–1,593 ms                | 998–1,068 ms               | 588–602 ms         |

The port's share (round trip less the model) falls from 141–162 ms to 50–88 ms in the quiet
runs, about 80 ms of a tile's 0.73 s; the third run met a burst of the other suite's load and
shows the same order. The 8-bit answers equal the page's own bytes of the float32 answers for
the upscaler at ×4, ×2 and Keep size and for the denoiser (`native-unorm8.test.ts`, CUDA).

### The command line (npm CLI)

The `gladoffice` npm package (`packages/cli`, the CLI and MCP server) runs the desktop's
native compute where the desktop has a native path, the CLI has the same operation and no
bundled shared library is needed (decision 2026-12-21; first in `1.0.0-alpha.0.dev.3`). The
web app stays on WASM. Native is an accelerator here too: every routed operation keeps its
WASM path, which runs whenever the addon is missing, does not load, is another version, is
turned off or refuses a call.

**Routed** (the operation, the desktop command, the shared caller the CLI goes through):

| Operation                                                    | Command               | Caller in the CLI                                                                            |
| ------------------------------------------------------------ | --------------------- | -------------------------------------------------------------------------------------------- |
| AVIF out (`convert --to avif`, `image apply` saves, batches) | `native_image_encode` | `encodeAvif` (`@gladoffice/image-editor/formats/avif-native`) around the WASM `avifBytes`    |
| Trace image (`svg apply` `traceImage`), stacked traces       | `native_trace_run`    | `traceRgba` (`@gladoffice/trace-wasm/headless`): `nativeFirst` when the caps say `trace`     |
| MP3 out (`audio render`, `music render`, a video's sound)    | `native_mp3_encode`   | `encodeSound` (`src/formats/audio.ts`): `nativeMp3` and `withNativeFallback`, as the editors |

**Not routed**, and why:

- **ONNX Runtime** (cut-out, denoise, upscale, speech): the CLI is CPU only, and native CPU
  measured about WebAssembly's speed (ONNX Runtime, Measured); the desktop itself opens
  native sessions on a GPU provider only. Microsoft's CPU library would add about 24 MB
  (Linux x64, 1.28.3) to each platform package for no gain, so no ONNX Runtime library ships
  and the CLI keeps onnxruntime-web.
- **OCR** (Tesseract): 2–3× faster natively, but it needs `libtesseract` (7 MB on Linux,
  built with CMake for each of the six targets) and a language-data host for the CLI's
  folders (the core reads them through `Host::asset`). Left for a later step (TODO.md).
- **Sheets**: 1.1–1.6× (Sheets, Measured), through a second binary and the worker protocol
  instead of the CLI's in-process engine; not worth the adapter.
- **LibreOffice**: the CLI does not convert through LibreOffice.
- GPU builds, the keychain, Electron and git are never in the CLI's addon.

**The crate.** `apps/desktop/native/cli` (`gladoffice-cli-native`, a napi-rs `cdylib` in the
desktop workspace: one `Cargo.lock`, one release profile, the tracer and encoders at
`opt-level = 3`) depends on `gladoffice-desktop-core` with `default-features = false`. The
core's `shell` feature (on by default, so the desktop is unchanged) holds everything that is
not native compute: files and grants, git folders (gix), the keychain (keyring), AI requests
(reqwest), agents, the bridge and updates. Without it the core builds `host`, `rt` and
`native` only, so the addon links no D-Bus, TLS or git code. The addon exports `version()`
(the crate's version, a release version in `VERSION_FILES`), `caps()` (the desktop probe's
shape with only the routed parts: `onnx`, `libreoffice` and `ocr` null, `sheets` false,
`imageEncode`, `trace` and `mp3` from the core's own `caps()`), and the three commands with
the desktop's names and `(meta, bytes)` form, answering bytes. A panic in native work is an
error (A panic is an error); the addon installs no panic hook in Node's process.

**The packages.** Six platform packages, each holding one file, `gladoffice.node`, with its
licences:

| Package                        | Rust target                 | Runner             | `os` / `cpu` / `libc` |
| ------------------------------ | --------------------------- | ------------------ | --------------------- |
| `@gladoffice/cli-linux-x64`    | `x86_64-unknown-linux-gnu`  | `ubuntu-22.04`     | linux / x64 / glibc   |
| `@gladoffice/cli-linux-arm64`  | `aarch64-unknown-linux-gnu` | `ubuntu-22.04-arm` | linux / arm64 / glibc |
| `@gladoffice/cli-darwin-x64`   | `x86_64-apple-darwin`       | `macos-15-intel`   | darwin / x64          |
| `@gladoffice/cli-darwin-arm64` | `aarch64-apple-darwin`      | `macos-15`         | darwin / arm64        |
| `@gladoffice/cli-win32-x64`    | `x86_64-pc-windows-msvc`    | `windows-2022`     | win32 / x64           |
| `@gladoffice/cli-win32-arm64`  | `aarch64-pc-windows-msvc`   | `windows-11-arm`   | win32 / arm64         |

- The list lives once, in `packages/cli/native/platforms.json` (package suffix, Rust target,
  runner); the loader, the packing script and the workflows read it, and a test holds the
  workflow's matrix to it.
- Linux builds on Ubuntu 22.04 (glibc 2.35), so the addon loads on every glibc distribution
  of that age or newer; an older glibc fails to load it and the CLI uses WASM. musl (Alpine)
  has no package: `libc: ["glibc"]` keeps npm from installing the Linux packages there, and a
  copy installed anyway fails to load, so Alpine runs WASM.
- Windows on Arm (`win32-arm64`) builds rav1e without its `asm` feature: its aarch64
  assembly is GNU `.S` files that MSVC's tools do not assemble (the core's `Cargo.toml` gives
  `asm` to every other desktop target). There rav1e's Rust code alone encodes, by rav1e's own
  account several times slower than with its SIMD kernels, still on all cores; not measured
  (no such machine here). The desktop app ships no Windows on Arm build.
- Each package carries `LICENSE` (Apache-2.0) and `licenses/`, the native notice inventory of
  the addon's crate graph for its target (`apps/desktop/scripts/native-notices.mjs --manifest
apps/desktop/native/cli/Cargo.toml --target <triple>`; desktop-native-notices.md). No
  third-party crate is new: they are the desktop's (rav1e and ravif, vtracer, rusty_mp3,
  napi-rs, tokio, serde).
- No platform package is a workspace and none is committed: the packing script
  (`packages/cli/scripts/native-packages.mjs`) writes each from a built addon, with the CLI's
  version.
- `gladoffice` lists the six as exact-version `optionalDependencies` in the tarball it
  publishes, as the esbuild and napi-rs packages do. The packing script writes them into a
  staged copy of the package (never into the workspace's `package.json`, whose `bun install`
  would ask npm for versions not yet published and change the lockfile once they are). npm
  installs only the package whose `os`, `cpu` and `libc` match. A version released without a
  Mac lists the four Linux and Windows packages only and runs on WASM on macOS (decision
  2026-12-22): `gladoffice` never names a package that is not on npm, because npm 11's
  `npm ci` refuses a lockfile written while one is missing.

**Loading** (`packages/cli/src/native-addon.ts`), once, lazily, on the first routed call:

1. `GLADOFFICE_WASM_ONLY=1` turns native off for the process (tests, or a user who wants
   the WASM path): nothing is loaded.
2. The addon file: `GLADOFFICE_NATIVE_ADDON` when set (tests, CI, a local cargo build), else
   `@gladoffice/cli-<process.platform>-<process.arch>/gladoffice.node` resolved from the
   installed CLI. A checkout without the variable has no addon.
3. `require` it; any error (no file, another system, a missing glibc symbol, a broken file)
   gives no addon, silently.
4. Its `version()` must equal the CLI's version (`VERSION` without a `-dev` suffix); another
   version gives no addon.
5. Its `caps()` must have `version` 1; it becomes `nativeCaps()`'s answer.

The CLI hands the loader to `@gladoffice/platform/native-compute` as its host
(`setNativeHost`): `nativeCaps()` and `invokeNative()` then answer from the addon instead of
the Electron compute port, so the shared callers above run unchanged. With no addon the host
answers null caps and every feature takes its WASM path, as in a browser. A call the addon
refuses falls back through `withNativeFallback`, which writes its one warning per label to
stderr; load errors print nothing.

**Same result**, each by the desktop's rule: MP3 byte for byte on Linux (elsewhere the
length, frame header and Xing tag); Trace image the same shapes and labels and, on Linux x64
alone (measured with glibc on x86-64 only), the on-curve points of every differing outline
within 2 px and 90% of the outlines identical; elsewhere at most 1% of the outlines more than
2 px off and none past 8 px (macOS's and Windows' maths libraries moved one photo outline
3.46 px on GitHub's runners, 2026-12-21), the shares logged; AVIF
the web encoder's calibrated file size (Image encoding, Calibration) and a picture as close
to the source. The AVIF test reads the pictures in a browser: every runner has one (Chrome
on the x64 Ubuntu, macOS and Windows images, Edge on Windows 11 on Arm, Playwright's Chromium,
which cli-native.yml installs, on Ubuntu on Arm).

Acceptance criteria. Vitest, `packages/cli/tests/native-addon.test.ts`:
`without an addon every routed operation uses WASM`,
`GLADOFFICE_WASM_ONLY keeps a working addon unused`,
`an addon that fails to load is ignored silently`, `an addon of another version is ignored`,
`the addon's caps become nativeCaps and its commands invokeNative`. Parity,
`packages/cli/tests/native-parity.test.ts`, run where `GLADOFFICE_NATIVE_ADDON` names a built
addon: `native MP3 is the WASM file`, `native trace has the WASM's shapes and labels`,
`native AVIF has the WASM file's size and quality`,
`a graphic is the WASM file, with the addon too`. Rust: `cargo build -p
gladoffice-cli-native` alone builds the core without `shell`.

**CI and release.**

- Push tier (`ci.yml`): the Linux x64 addon is built (`cargo build --release --locked -p
gladoffice-cli-native`) and the parity tests run against it on every push, so the native
  path cannot rot.
- `cli-native.yml`, a reusable workflow (`workflow_call`, and `workflow_dispatch` to try all
  six before tagging): the matrix of `platforms.json` builds each addon on its runner, runs
  the parity tests there, writes its notices and packs its platform package as the artifact
  `gladoffice-cli-<os>-<arch>`.
- `release-web.yml`: `build` packs `gladoffice` with the six `optionalDependencies`, and again
  with the four of Linux and Windows; `cli-provenance` attests those four platform tarballs
  with the CLI's two, apart from the web build's `provenance`, so the web deploy never waits
  for a platform build; `cli-provenance-macos` attests the two macOS ones, and nothing waits
  for it. `npm` verifies each attestation and version, publishes the platform packages first
  (each once per version, under the same channel), then `gladoffice`, so its optional
  dependencies resolve the moment it appears: all six if both macOS packages are attested when
  it runs, else the four and the `gladoffice` that names them (RELEASE.md, The npm package,
  Without a Mac).
- npm trusted publishing is configured per package, and only for a package that exists: the
  owner publishes a placeholder of each platform package once by hand before the first tag
  that publishes them (RELEASE.md, The npm package).

#### Measured (the command line)

2026-12-21, Linux x64: an i7-12700H (20 threads), Ubuntu with glibc 2.43, Node 24.21; the
addon a local `cargo build --release --locked -p gladoffice-cli-native` of `b01e184193`
(version `1.0.0-alpha.0.dev.2`); the WASM the CLI's own `dist/`.

**Size.** The addon does not replace the WASM files: they stay for the fallback, so an
install that gets a platform package is the addon larger.

| File                                  | Bytes     | gzip -9   |
| ------------------------------------- | --------- | --------- |
| `gladoffice.node` (release, stripped) | 3,473,096 | 1,441,967 |
| `avif_enc.wasm`                       | 3,485,872 | 1,116,248 |
| `trace.wasm`                          | 113,766   | 48,236    |
| `rusty_mp3.wasm`                      | 141,745   | 67,871    |
| the three WASM files                  | 3,741,383 | 1,232,355 |

**Speed.** In the CLI's process, through its own functions (`convert --to avif`,
`svgTracer`, `encodeSound`), the median of 5 calls after a first one; load average 1–7
(other agents' jobs). Milliseconds:

| Operation (input)                                                  | WASM   | Native | Gain |
| ------------------------------------------------------------------ | ------ | ------ | ---- |
| `convert --to avif`, quality 60 (a 1200 × 900 photo, PNG)          | 2,163  | 644    | 3.4× |
| `convert --to avif`, quality 60 (a 4000 × 3000 photo, a 15 MB PNG) | 16,801 | 6,674  | 2.5× |
| MP3, 192 kbit/s (5 minutes of 44.1 kHz stereo)                     | 8,864  | 3,553  | 2.5× |
| MP3 in place, 64 kbit/s (1 minute of 22.05 kHz mono)               | 388    | 146    | 2.7× |
| Trace image, Automatic (a 3000 × 3000 logo)                        | 6,387  | 4,315  | 1.5× |
| Trace image, Automatic (a 4000 × 3000 photo)                       | 4,548  | 3,843  | 1.2× |
| Trace image, Automatic (a 4000 × 2665 cartoon)                     | 7,874  | 6,174  | 1.3× |

A cold call, a new `gladoffice` process each time (start, module load, the WASM compile or
the addon's load, the work), median of 5 at load 0.9–1.1; `gladoffice --version` alone takes
85 ms. Milliseconds:

| Command                                                       | WASM  | Native | Gain |
| ------------------------------------------------------------- | ----- | ------ | ---- |
| `convert photo.png --to avif` (1200 × 900)                    | 2,331 | 681    | 3.4× |
| `audio render track.wav --out track.mp3` (5 minutes stereo)   | 9,774 | 4,227  | 2.3× |
| `svg apply logo.svg` with `traceImage` (the 3000 × 3000 logo) | 7,549 | 5,647  | 1.3× |

The tracer gains least: only its curve fitting is native, the rest of the pipeline is the
same JavaScript (Trace image, Measured), and at the CLI's Medium quality the fitting is the
smaller share. The large AVIF reads and scales the same 15 MB PNG either way.

**Same result** (`native-parity.test.ts`, this machine):

- MP3: byte for byte in all eight files (44.1 kHz stereo at 192 and 128 kbit/s, speech at
  96, 48 kHz, and in place 22.05, 16, 8 and 24 kHz).
- Trace image: the same shapes, labels and order everywhere; identical shapes 6 of 6 (logo,
  Flat and Automatic), 263 of 278 (photo, Photo), 384 of 407 (photo, Automatic, High) and
  137 of 151 (scan, Line art: 90.7%, near the 90% the test asks; another glibc may round
  elsewhere).
- AVIF: the test's photos are the four planet maps in git (earth, moon, mars, jupiter,
  2048 × 1024, NASA imagery in `packages/artboard/src/fly-through/space/bodies/`; the
  pictures in the Office fixtures are flat drawings): +1.2%, +4.4% and +9.8% of the web
  encoder's bytes at 60, 80 and 90, SSIM (the test's, RGB) −0.0026, −0.0001 and +0.0000.
  Four style-site photos (1200 × 800): −3.5%, +0.9% and +7.5%, SSIM (ffmpeg, RGB) −0.0018,
  +0.0013 and +0.0015. Three of the calibration's photos alone at 60: +4.2%, +8.0% and
  −6.7%. The 5% holds over many photos, not each one, so the test allows 10% over its four;
  both sets grow toward +10% at 90 (the calibration's 16 steps there may be a little fine
  for these pictures), so at 90 it allows 12%. Since 2027-01-01 earth counts as a graphic and
  Mercury's map stands in its place. A graphic is the WASM file byte for byte (Image
  encoding, Graphics go to the web encoder).
