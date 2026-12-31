<!-- SPDX-License-Identifier: Apache-2.0 -->

# Browser XLSX engine

`@gladoffice/xlsx-wasm` runs the Apache-2.0 spreadsheet parser (`apps/sheets/native/xlsx-engine`), Calamine converter and IronCalc formula engine in a dedicated Web Worker. The browser, the desktop app's page and the CLI use it; the desktop app runs the same crate natively in a process of its own and falls back to this build (docs/spec/native-compute.md). Importing or constructing the client performs no network request. `prewarm()` can be scheduled after first paint or on user intent. No Node API, WASI runtime, virtual operating-system filesystem, SharedArrayBuffer or cross-origin isolation is required.

## Build

Install Rust stable with `wasm32-unknown-unknown` and `wasm-bindgen-cli` **0.2.114**:

```
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.114 --locked
bun run --filter @gladoffice/xlsx-wasm build
```

Run this before the Vite web build. Generated glue and binaries under `generated/` are intentionally not committed. Vite discovers the worker and emits its `.wasm` URL as a hashed asset. Static hosts must serve it with `Content-Type: application/wasm`.

`bun run --filter @gladoffice/xlsx-wasm build:profiles` builds size (`s`), minimum-size (`z`), and speed (`2`) profiles, all with LTO, one codegen unit, aborting panics, and stripped output. Optional `WASM_OPT=/path/to/wasm-opt` writes comparison variants to separate profile directories; the Rust-only build has no Binaryen prerequisite. The default is `speed`; `rust/no-zopfli` stands in for the zopfli crate, which `zip` only calls for DEFLATE levels above 9. Set `XLSX_WASM_PROFILE=small` or `release` to choose a size-oriented Rust profile. The default selection and measurements are explained in `docs/perf.md`.

## Exports

`.` (the worker client), `./worker` (the worker module), `./default-worker`
(`defaultXlsxWorker`, the `workerFactory` that starts it; not built into the client, so a
host with its own worker does not ship this one), `./host` (`serveEngine`, the
worker's message loop, for a host that adds its own tasks next to the engine: Sheets'
`apps/sheets/src/web/engine.worker.ts`; it has only type imports, so Node test threads
load it as it is) and `./engine`, the generated
wasm-bindgen module itself (`generated/gladoffice_xlsx_wasm.js`: `XlsxEngine`, the default
`init` and `initSync`) for code that runs the engine in its own thread: the CLI
(`packages/cli/src/formats/xlsx-engine.ts`) and Node tests. Its `.wasm` is read by path.

## Client API

`new XlsxWorkerClient({ workerFactory, timeoutMs?, onFatalError? })` exposes:

- `prewarm(): Promise<void>`
- `open(bytes, name?, locale?, shortDateFormat?): Promise<WorkbookMetadata>`
- `readRange({ sessionId, sheetId, range })`
- `readFormulaCells({ sessionId, sheetId })`
- `readMedia({ sessionId, visualId })`
- `recalcCells({ sessionId, edits, reads })`
- `close(sessionId)` and `dispose()`
- `archiveManifest(bytes): Promise<ArchiveEntry[]>`
- `readEntries(bytes, names): Promise<{ name, bytes: Uint8Array }[]>`
- `scanEntries(bytes, names, needle)`
- `saveArchive(bytes, { replacements?, removals?, additions? }): Promise<Uint8Array>`
- `convertWorkbook(bytes): Promise<Uint8Array>` for Calamine-supported legacy formats
- `hold(bytes)`: names `bytes` as an archive the worker holds, for `run`'s arguments
- `run(task, args, { keep?, onProgress?, transfer? })`: a task the host added; `keep`
  holds the archive it returns, `onProgress` hears each finished step

The archive commands and `open` hold their archive in the worker: the first request
that names a byte array sends a copy (its buffer transferred), later ones name it by a
handle, and an archive the worker wrote (`saveArchive`, `openCsv`, `convertWorkbook`) is
held under the result's bytes. Callers treat those byte arrays as immutable. A handle is
released when the caller lets go of its array; a restarted worker is sent each archive
again (docs/spec/editors/spreadsheet.md, Off the page).

Read/open/recalculation response fields are the engine's camelCase JSON, including nullable fields. They expose a generic return type so consumers can use existing schema validation without importing renderer dependencies. Coordinates are zero-based. Recalculation edit arrays are the complete pending edit set; shrinking that set rebuilds the cached original model so undo restores original values. Sessions are opaque IDs, never filesystem paths.

Archive replacements/additions contain `{ name, bytes: Uint8Array }`. A clean archive save returns identical original bytes. Edited saves raw-copy unchanged compressed entries and validate edit sets; modified XML parts are the responsibility of the existing XLSX gateway. Converting legacy formats is deliberately a fresh minimal XLSX, preserving the original converter's limitations rather than claiming byte fidelity.

## Lifecycle and limits

Messages are ordered even while initialization is asynchronous. Main-thread original buffers are never detached (a held archive crosses as a copy); returned byte buffers are transferred back, except one the worker still holds. Ordinary malformed-document errors reject only the request. A WASM trap, worker crash or timeout terminates the worker, rejects outstanding requests and calls `onFatalError`; the editor must reopen its preserved original and reapply its pending edits. Closing/disposal releases sessions, models and worker memory.

Browser inputs are capped at 128 MiB compressed, 64 MiB per decoded ZIP entry (`MAX_ENTRY_BYTES`, exported), and 256 MiB total decoded content. `open` checks every entry's actual decompressed length before the shared parsers run, including under-declared ZIP entries; the archive commands then parse only the central directory and inflate only the requested entries, each bounded by its declared size. A recalculation imports the open session's own copy of the bytes. Workbooks known to panic IronCalc's importer are refused with an ordinary error; any other panic aborts the module and is reported as fatal. The full indexed worksheet resides in worker memory, so very large workbooks are limited by browser memory. A synchronous WASM call cannot be cooperatively cancelled without shared memory; `dispose()` terminates the worker immediately from the caller.

## Verification and profiling

```
bun run --filter @gladoffice/xlsx-wasm test
bun run --filter @gladoffice/xlsx-wasm typecheck
bun run --filter @gladoffice/xlsx-wasm test:rust
bun run --filter @gladoffice/xlsx-wasm test:browser
XLSX_BROWSER=firefox bun run --filter @gladoffice/xlsx-wasm profile
node packages/xlsx-wasm/scripts/audit-native.mjs
```

The browser smoke test builds a real Vite worker bundle, checks exact clean roundtrip and formula results, and asserts zero main-thread WASM calls and zero WASM requests before intent. The profiling harness runs actual engine assertions inside a fresh browser process per trial. It does not mistake a successful compilation for semantic correctness. Browser binaries and environment permissions must be installed independently; launch failures are not test passes.

The deterministic `tests/fixture.xlsx` is generated by the MIT-licensed fixture script. It is binary test data and cannot contain a comment header. JSON files use their license metadata or are generated lock/results data. The `vendor/` directory is separately licensed third-party source (IronCalc's `ironcalc` and `ironcalc_base` 0.7.1) with GladOffice's marked edits: the ZIP dependency configuration, the LibreOffice relationships fix and the added formula functions (`ironcalc_base/src/functions/gladoffice.rs`); see `vendor/README.md`. The vendored formula engine's own tests run with `cargo test --lib` in `vendor/ironcalc_base`.
