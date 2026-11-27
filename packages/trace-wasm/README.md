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

- `rust/`: the wrapper crate (MIT): our frontend that turns the regions (largest first)
  into paint layers (stacked: inside its bounding box each region also covers the regions
  above it that it reaches through them, so it has no holes and no gap shows; cut-out:
  exact pixels), the curve options, and the text output.
- `vendor/vtracer/`: the curve tracer, `vtracer` 1.0.0-alpha.4 (MIT OR Apache-2.0),
  `crates/vtracer` of https://github.com/visioncortex/vtracer at commit
  `82fedd1a9effeaf835d47518db8da60c4f3edaa7`, unchanged except its manifest
  (`Cargo.toml`, marked Modified by GladOffice; the original is `Cargo.toml.orig`). Its
  crates.io dependencies (`visioncortex`, `flo_curves`, `roots` and theirs) are locked
  in `rust/Cargo.lock`; the web build's notices list them all
  (`tools/gen-web-notices.mjs`).

## Exports

- `.`: settings (`DEFAULTS`, `PRESETS`, `presetSettings`, `QUALITY_EDGE`), the result
  types, `toSvg`, `pathData`, `hex`, `countNodes`.
- `./client`: `TraceClient` (one worker; `request({ type: 'open' | 'pixels' | 'trace' | 'tune' })`;
  `dispose()` terminates the worker at once).

## The pipeline (`src/pipeline.ts`)

Ignore background (`@gladoffice/cutout/colour`, or a subject mask) → pre-pass
(`prepass.ts`) → palette (`palette.ts`: OKLab k-means++; `binarize` for black and white
and line art) → gradient regions (`gradient.ts`) → small regions (`regions.ts`) → paint
order → sub-pixel labels (`subpixel.ts`) → the WebAssembly tracer (`wasm.ts`) → straight
lines and perfect shapes (`shapes.ts`); centreline for line art (`centerline.ts`). The
picture kind comes from `detect.ts`; Find the best settings is `autotune.ts`, scored with
`raster.ts` and `metrics.ts`.

## Tests

```
bun run --filter @gladoffice/trace-wasm build
bun run --filter @gladoffice/trace-wasm test
TRACE_REPORT=../../../tmp/svg-trace/out bunx vitest run tests/quality.test.ts   # SVGs and figures
```

The fixtures (`tests/fixtures`) are the project's own pictures: the logo and icon are
rendered from our own SVGs; the cartoon, photo and scan come from project template
pictures.
