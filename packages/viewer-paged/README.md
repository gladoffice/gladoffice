<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/viewer-paged

The DjVu & XPS viewer: fixed pages in one scrolling view, our own XPS reader, the DjVu
decoder (`@gladoffice/djvu`) in a worker; Save As PDF and PNG. PDFs are not opened here
(that is the PDF editor, `apps/pdf`).

## Public API

- `.`: `mountEditor(container, context)` and `EXTENSIONS` (`djvu`, `djv`, `xps`, `oxps`);
  the viewer and then the format's reader load on use.
- `./xps-read`: the XPS package without a DOM (`src/xps/package.ts`).
- `./reader`: what the agent reads (`info`, `page:<n>` text); DOM-free.
- `./xml-tree`: the forgiving XML tree reader the XPS reader and the CLI's EPUB reader share (`parseXmlTree`, `elements`).

The CLI's `paged_read` uses `./reader` and `./xps-read`.

## Layout

- `src/paged.ts`: the `PagedDocument` interface every format implements.
- `src/view.ts`, `src/PagedView.svelte`, `src/PagedActions.svelte`, `src/viewer.svelte.ts`:
  the page view (pages drawn only near the viewport, zoom, Fit width).
- `src/djvu.ts`, `src/djvu-worker.ts`, `src/djvu-server.ts`, `src/djvu-decoder.ts`: DjVu.
- `src/xps/`: the XPS reader and renderer.
- `src/convert.ts`, `src/png.ts`: Save As PDF (pdf-lib) and PNG, loaded on the Save As.
- `src/i18n.ts`, `src/locales/`: dictionaries; `tests/`: DjVu, XPS, view, convert, reader.

## Tests

- `bun run --filter @gladoffice/viewer-paged test` and `bun run --filter @gladoffice/viewer-paged typecheck`
- E2E: `e2e/web/viewer-paged.spec.ts`.

## Rules

- The DjVu decoder and the XPS reader are lazy, each loaded for its format; the PDF and
  PNG writers load on Save As (viewers.md, Budgets: own first-open code at most 60 KiB).
- Theme tokens only. Strings in `src/locales/`: `en.ts` the source, `zh-TW.ts` generated
  by `tools/zh-tw.mjs`, the rest from the delegated translators (never by hand).

## Spec

[docs/spec/viewers.md](../../docs/spec/viewers.md) (Fixed-page documents, Budgets).
