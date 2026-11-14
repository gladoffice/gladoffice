<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/viewer-notebook

The Notebook viewer: Jupyter notebooks (`.ipynb`) with rendered Markdown, highlighted code
and their outputs, never running them; Save As HTML, PDF and PY. Editing a notebook's
source as text is Code & Text's job (`apps/code`).

## Public API

- `.`: `mountEditor(container, context)` and `EXTENSIONS` (`ipynb`).
- `./nbformat`: the notebook reader (nbformat 4; 3 upgraded on reading), DOM-free.
- `./render`: a notebook as sanitized HTML; `./py`: Save As PY (percent format, `# %%`).

The CLI uses `./nbformat`, `./render` and `./py`.

## Layout

- `src/viewer.svelte.ts`, `src/NotebookView.svelte`: the viewer on the shared frame.
- `src/highlight.ts`: Lezer highlighting (Python, JavaScript/TypeScript), loaded on use.
- `src/ansi.ts`: ANSI colours in outputs as theme-token classes.
- `src/pdf.ts`: Save As PDF through `@gladoffice/viewer-email/text-pdf`, loaded on use.
- `src/reader.ts`: what the agent reads; `src/i18n.ts`, `src/locales/`: dictionaries;
  `tests/`: unit tests.

## Tests

- `bun run --filter @gladoffice/viewer-notebook test` and `bun run --filter @gladoffice/viewer-notebook typecheck`
- E2E: `e2e/web/file-menu-actions.spec.ts` (Save As).

## Rules

- Untrusted content: Markdown and HTML outputs go through DOMPurify
  (`@gladoffice/viewer-email/sanitize`), HTML outputs inside a sandboxed frame; pictures
  are always `<img>`; nothing remote is fetched.
- The sanitizer and the highlighter stay out of the first open (viewers.md, Budgets).
- Theme tokens only. Strings in `src/locales/`: `en.ts` the source, `zh-TW.ts` generated
  by `tools/zh-tw.mjs`, the rest from the delegated translators (never by hand).

## Spec

[docs/spec/viewers.md](../../docs/spec/viewers.md) (Notebook, Rules, Budgets).
