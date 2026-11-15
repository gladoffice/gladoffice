<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/font-metrics

Node-only metrics of the fonts installed on the machine, read straight from their sfnt
tables (`node:fs`). Its only user is `@gladoffice/pdf2docx`'s rebuild step, which keeps a
PDF's typeface when it is installed and checks rebuilt lines against the output font's
advance widths. It is not the app's font system: browser code uses `@gladoffice/fonts`,
and the PDF editor's browser build swaps this package for a stand-in
(`apps/pdf/src/engine/convert/browser/font-metrics.ts`, wired in `apps/pdf/vite.gladoffice.ts`).

## API

One export, `.` (`src/index.ts`):

- `advanceWidths`: horizontal advances (cmap + hmtx) by exact family name; no kerning or shaping.
- `findFontCovering`, `findSystemFont`, `isFamilyInstalled`, `isTruetype`: locate an installed face.
- `familyVerticalMetrics`, `configureMetricsCache`: ascent, descent and line gap per family.

## Layout

- `src/sfnt.ts`: the table reader shared by the others; `advance.ts`, `font-locate.ts`, `metrics.ts`.
- `tests/`: advances, cmap bounds, coverage, vertical metrics, style tokens.

## Test

`bun run --filter @gladoffice/font-metrics test` and
`bun run --filter @gladoffice/font-metrics typecheck`.

## Rules

- Upstream GenOffice code (Apache-2.0): keep edits minimal so upstream fixes cherry-pick
  cleanly, and put GladOffice additions in other packages. Every edited file says
  `Modified by GladOffice.` after its SPDX line ([AGENTS.md](../../AGENTS.md)). This README is Apache-2.0.

## Spec

No spec of its own; its place among the engines is in
[docs/spec/architecture.md](../../docs/spec/architecture.md) (Repository layout), and the
browser stand-in in [docs/spec/design-docx-export.md](../../docs/spec/design-docx-export.md).
