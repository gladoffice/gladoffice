<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/docx-engine

The Word package engine: parse a docx into Docs' block model and save edits back onto the
original package (patching only the parts that changed), plus the XML builders for
paragraphs, tables, pictures, shapes, captions and fields. The editor is `apps/docs` /
`@gladoffice/docs-core`; text-only extraction is `@gladoffice/file-parse`.

## API

Exports `.` and the subpaths below:

- `parseDocx` (`src/parse.ts`) and `saveDocx` (`src/patch.ts`).
- `generateParagraphXml`, `generateTableXml` and the other builders (`src/generate.ts`).
- `assertZipWithinLimits`, `assertZipInflatesWithinLimits`, `DOCX_ZIP_LIMITS` (over `zip-gate`).
- Subpaths: `./metafile` (EMF/WMF), `./tiff`, `./math` (OMML), `./lazy-media`, `./zip-splice`,
  `./doc-properties` (a package's creator and dates, shared with pptx-engine), `./chart-workbook` (a chart's workbook with changed data).

## Layout

- `src/`: `parse-*.ts` readers, `patch.ts`/`text-patch.ts` writers, `generate.ts` builders.
- `src/glad/`: what GladOffice adds to the engine; `model.ts` holds our fields on upstream's types.
- `src/vendor/emf-converter/`: vendored EMF converter (see its `README.md`).
- `scripts/generate-fixtures.ts` (`bun run --filter @gladoffice/docx-engine fixtures`):
  writes `fixtures/generated/` at the repository root; regenerate, don't hand-edit.

## Test

`bun run --filter @gladoffice/docx-engine test` and
`bun run --filter @gladoffice/docx-engine typecheck`.

## Rules

- Upstream GenOffice code (Apache-2.0), updated by a merge ([UPSTREAM.md](../../UPSTREAM.md)): code
  of ours that the engine calls stands in `src/glad/` with a one-line hook in upstream's file, our
  tests in `tests/glad/`, everything else in other packages. Every edited file says
  `Modified by GladOffice.` after its SPDX line ([AGENTS.md](../../AGENTS.md)). This README is Apache-2.0.

## Spec

[docs/spec/quality.md](../../docs/spec/quality.md) (Malformed files) and the Docs specs
(`docs/spec/docs-*.md`).
