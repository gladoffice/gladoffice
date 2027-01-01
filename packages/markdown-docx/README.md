<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/markdown-docx

Markdown ↔ HTML ↔ Word through a headless Tiptap editor with one shared schema, used by
Docs (Markdown files and import), Code & Text (preview, Word and HTML export) and the CLI.
It also draws Mermaid and WaveDrom diagrams for those exports, and parses Markdown off the
page with size and time limits. Reading local files stays in the CLI; Word parsing and
writing are `@gladoffice/docx-engine`'s.

## API

Exports `.`, `./diagrams`, `./off-thread`, `./html-code`, `./markdown-escape`, `./line-starts`,
`./math-syntax`, `./math-tokens`, `./editor`:

- `markdownToDocx`, `markdownToHtml`, `htmlToMarkdown`, `htmlToDocument` (HTML to Word with its
  colours, docs/spec/docs-alt-chunks.md), `parseMarkdown`, `serializeMarkdown`,
  `renderMathInHtml` (MathML into the equations of an HTML file).
- `parseMarkdownOffThread`, `lexMarkdownOffThread`, `MARKUP_LIMITS`, `MarkupLimitError`
  (`./off-thread`): every page-side parse goes through these.
- `drawDiagram`, `renderDiagramImage`, `sanitizeSvg` (`./diagrams`): needs a DOM; sanitised SVG.
- `escapeLineStarts` (`./line-starts`): text kept from reading as a block of Markdown.
- `containsMathSyntax`, `mathTokenizers`: inline math syntax, shared with the worker.

## Layout

- `src/editor.ts` (headless editor), `src/docx.ts` (Word writer over docx-engine), `src/footnotes.ts`
  (Markdown's footnotes for the Word writer), `src/diagrams*.ts`,
  `src/off-thread.ts` with `markup-worker.ts` and `markup-jobs.ts`; `tests/`.

## Test

`bun run --filter @gladoffice/markdown-docx test` and
`bun run --filter @gladoffice/markdown-docx typecheck`. E2E: `e2e/web/markdown-conversion.spec.ts`,
`e2e/web/markup-limits.spec.ts`.

## Rules

- Licence: Apache-2.0; files from GenOffice also say `Modified by GladOffice.` once changed
  ([AGENTS.md](../../AGENTS.md)).
- Diagrams are document content: they keep their own palette in both themes.

## Spec

[docs/spec/docs-markdown-ui.md](../../docs/spec/docs-markdown-ui.md), [docs/spec/quality.md](../../docs/spec/quality.md) (Markdown and HTML limits).
