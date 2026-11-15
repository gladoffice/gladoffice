<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/file-parse

Plain-text extraction from office files and PDFs, for AI attachments and tests: Word
(docx, and legacy doc), PowerPoint (pptx, ppt), Excel (xlsx) and PDF. It reads text only;
editing and rendering are the engines' job (`@gladoffice/docx-engine`, `pptx-engine`,
`xlsx-gateway`). Images are not extracted (callers send them to the model as pictures).

## API

One export, `.` (`src/index.ts`):

- `docxToText`, `pptxToText`, `xlsxToText`: the extractors the AI attachments use
  (`packages/ai-web/src/agent-attachments-office.ts`, in a worker).
- `docToText`, `pptToText`, `pdfToText`.
- `parseFileToText` (`src/parse.ts`): picks one by extension from a path; Node only (`node:fs`).

## Layout

- `src/`: one file per format; `opc.ts` the shared package reader, `xlsx-dates.ts` serial dates.
- `tests/`: per-format tests, zip-bomb gate, `fixtures/` and `helpers/`.

## Test

`bun run --filter @gladoffice/file-parse test` and
`bun run --filter @gladoffice/file-parse typecheck`.

## Rules

- Upstream GenOffice code (Apache-2.0): keep edits minimal so upstream fixes cherry-pick
  cleanly, and put GladOffice additions in other packages. Every edited file says
  `Modified by GladOffice.` after its SPDX line ([AGENTS.md](../../AGENTS.md)). This README is Apache-2.0.

## Spec

[docs/spec/ai-local-attachments.md](../../docs/spec/ai-local-attachments.md) (Documents, PDF and OCR).
