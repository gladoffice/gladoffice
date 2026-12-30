<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/pptx-render

The pptx render layer: turns a parsed slide (`@gladoffice/pptx-engine`) into a
framework-free render tree in pixels: coordinates, fills and strokes, preset geometry,
font metrics, text layout (wrapping, spacing, autofit), charts, 3D bevels. It draws
nothing itself; Slides imports through `@gladoffice/pptx-artboard`, and Docs, Sheets and the
CLI pipelines reuse parts (chart layout, preset geometry, image DPI).

## API

Exports `.`, `./preset-geometry`, `./auto-num`, `./image-dpi`:

- `buildRenderSlide` (`src/build-slide.ts`): slide → `RenderTree` (`src/render-tree.ts`).
- `buildChartNode` (`src/build-chart.ts`): chart layout, drawn as SVG by `pptx-artboard`.
- `HeuristicMetrics`, `OpentypeMetrics` (`src/metrics.ts`): font metrics providers.
- `imageSizeFromBytes`, `imageDpiFromBytes` (`./image-dpi`): light, import this subpath
  rather than the root where only these are needed.

## Layout

- `src/`: one module per layer (`coords`, `fill`, `metrics`, `text-layout`, `build-slide`,
  `build-chart`, `preset-geometry`, `pattern-fills`, `scene3d`, `cell-bevel`, `auto-num`).
- `tests/`: render-tree assertions, no canvas needed.

## Test

`bun run --filter @gladoffice/pptx-render test` and
`bun run --filter @gladoffice/pptx-render typecheck`.

## Rules

- Upstream GenOffice code (Apache-2.0): keep edits minimal so upstream's updates merge
  cleanly (`UPSTREAM.md`), and put GladOffice additions in other packages. Every edited file says
  `Modified by GladOffice.` after its SPDX line ([AGENTS.md](../../AGENTS.md)). This README is Apache-2.0.

## Spec

[docs/spec/pptx-mapping.md](../../docs/spec/pptx-mapping.md) (path shorthand **R**).
