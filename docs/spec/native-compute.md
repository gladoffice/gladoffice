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
- An engine error is an ordinary `{ ok: false }`. A panic is caught, the engine is dropped
  and the answer is `fatal`, as a WASM trap ends the worker: the editor reopens its file.

**Caps part.** `sheets` is true only in a build whose panics unwind
(`cfg!(panic = "unwind")`). The release profile has `panic = "abort"`, under which an engine
panic would close the app with every open document, where the WASM path loses only its
worker; the release build therefore does not offer native sheets until its profile unwinds
(an owner decision: binary size against safety).

**Page side.** `nativeSheetsWorker(wasm)` (`@gladoffice/platform/native-sheets`) is the
engine worker for `XlsxWorkerClient`'s `workerFactory` (Sheets' editor, the AI attachment
reader). Tauri's IPC is not reachable from a worker, so the choice is made on the page, not
in the worker's loop. It asks `nativeCaps()` on the first request; without `sheets` every
request goes to `wasm()` unchanged. With it the engine's commands run natively, and the WASM
worker starts only for a host's own tasks (Sheets' save plan, repair, CSV decode), which run
there with the archives they name. `open` and the stateless archive commands fall back to
the worker through `withNativeFallback`; a session opened in the worker (after a fallback, or
by a task's `openText`) is read there from then on. A failed call on a native session has
nowhere else to go and is fatal.

**Known differences.**

- Sheets formats TEXT() in recalculation with its own formatter (`set_text_format`, a JS
  callback its worker installs; spreadsheet.md, TEXT). The native engine has no JS to call
  and uses IronCalc's formatter, so TEXT results can differ until that formatter runs in
  Rust. As the release build does not offer native sheets, this shows only in development
  builds.
- A sheet's `tables` come in hash-map order: fixed in WASM (no random hash seed there),
  random natively. The same tables, in another order.

**Tests.** `apps/desktop/scripts/sheets-native-golden.mjs` runs the protocol's requests
(open; readRange and readFormulaCells per sheet; two recalculations; archiveManifest,
readEntries, scanEntries, a clean saveArchive; close) on the 31 sheet fixtures through the
WASM build and writes `src/native/sheets_golden.json`; `cargo test --lib native::sheets`
replays them natively and compares every answer (byte results by hash). Rerun the script
after an engine change. Vitest: `packages/platform/tests/native-sheets.test.ts` (the choice,
the fallback, tasks in the worker, held and kept archives, dispose).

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

Reading: native opens large workbooks about 1.6 times faster and recalculates 1.1 to 1.4
times faster; IronCalc is single-threaded, so recalculation gains come only from native code,
not from cores. The other gain is room: past WASM's 4 GB a workbook opens only natively.
