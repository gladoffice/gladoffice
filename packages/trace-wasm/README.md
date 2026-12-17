<!-- SPDX-License-Identifier: Apache-2.0 -->

# Trace image

`@gladoffice/trace-wasm` turns a picture into vector shapes for the SVG editor's
**Trace image…** (docs/spec/svg-editor.md, Trace image). It runs in a Web Worker and
makes no network request: the editor loads it only when the dialog opens.

## Build

The curve tracer is Rust compiled to a standalone WebAssembly module with no imports
(`alloc`, `dealloc`, `trace`; a map of connected regions in, outlines as text out):

```
rustup target add wasm32-unknown-unknown
bun run --filter @gladoffice/trace-wasm build     # also part of `bun run build:wasm`
```

It writes `generated/trace.wasm` (about 110 KB, 48 KB gzipped), which is not committed;
build it before the web build and before the tests.

- `rust/`: the wrapper crate (Apache-2.0): our frontend that turns the regions (largest first)
  into paint layers (stacked: inside its bounding box each region also covers the regions
  above it that it reaches through them, so it has no holes and no gap shows; cut-out:
  exact pixels), the curve options, and the text output. It is also a Rust library: the
  desktop app traces with it natively, stacked layers on several cores
  (`apps/desktop/native/core/src/native/trace.rs`; docs/spec/native-compute.md, Trace image).
  The build asks Cargo for the cdylib itself (`cargo rustc --crate-type cdylib`): listed
  beside the rlib in the manifest, it links about 30% larger.
- `vendor/vtracer/`: the curve tracer, `vtracer` 1.0.0-alpha.4 (MIT OR Apache-2.0, both texts kept; `vendor/README.md`),
  `crates/vtracer` of https://github.com/visioncortex/vtracer at commit
  `82fedd1a9effeaf835d47518db8da60c4f3edaa7`, unchanged except its manifest
  (`Cargo.toml`, marked Modified by GladOffice; the original is `Cargo.toml.orig`). Its
  crates.io dependencies (`visioncortex`, `flo_curves`, `roots` and theirs) are locked
  in `rust/Cargo.lock`; the web build's notices list them all
  (`tools/gen-web-notices.mjs`).

## Exports

- `.`: settings (`DEFAULTS`, `PRESETS`, `presetSettings`, `QUALITY_EDGE`), the result
  types, `toSvg`, `pathData`, `hex`, `countNodes`.
- `./headless`: `traceRgba(wasm, rgba, request)`, the worker's steps in one call without a
  worker, for the command line's `svg apply` `traceImage` (the app's `svg_trace` request:
  `TRACE_PRESETS`, `requestSettings`, in `.`).
- `./client`: `TraceClient` (one worker; `open(blob, quality)`, which reads the picture's size
  first so the worker decodes it at the traced size; `request({ type: 'pixels' | 'trace' | 'tune' })`;
  `dispose()` terminates the worker at once). In the desktop app it turns the worker's
  native tracer on (`native.ts`): the worker asks the page, the page runs
  `native_trace_run`, and any failure traces with the WebAssembly.

## The pipeline (`src/pipeline.ts`)

Ignore background (`@gladoffice/cutout/colour`, or a subject mask) → pre-pass
(`prepass.ts`) → palette (`palette.ts`: OKLab k-means++; `binarize` for black and white
and line art) → gradient regions (`gradient.ts`) → small regions (`regions.ts`) → paint
order → sub-pixel labels (`subpixel.ts`) → the WebAssembly tracer (`wasm.ts`; the native
one in the desktop app) → straight
lines and perfect shapes (`shapes.ts`); centreline for line art (`centerline.ts`). The
picture kind comes from `detect.ts`; Find the best settings is `autotune.ts`, scored with
`raster.ts` and `metrics.ts`.

## Tests

```
bun run --filter @gladoffice/trace-wasm build     # the WASM, before the tests
bun run --filter @gladoffice/trace-wasm test
```

The tests draw their pictures in code (`tests/scenes.ts`: an icon with gradients, a logo
and a scan with uneven light, each anti-aliased like a real rendering), so the repository
holds no test pictures and CI runs every acceptance test on them.

**The local quality set.** The budgets on real pictures (the logo and icon rendered from
our own SVGs, and a cartoon, a photo and a scan from project pictures) run only when
`TRACE_FIXTURES` names a folder holding `logo.png`, `icon.png`, `cartoon.png`, `photo.png`
and `scan.png`; without it they are skipped, as in CI. The folder is kept outside git (the
pictures are not published). `TRACE_REPORT` also writes each trace's SVG and figures:

```
cd packages/trace-wasm
TRACE_FIXTURES=/path/to/trace-fixtures TRACE_REPORT=/path/to/out \
  bunx vitest run tests/quality.test.ts
```

**The local text set.** `TRACE_TEXT` names a folder of text logos (`01-en-sans.png` …
`12-emblem.png`, each rendered from the SVG beside it, also kept outside git):
`tests/text.test.ts` checks each one's error budget and that their small marks (i-dots,
accents, full stops) keep their colour.
