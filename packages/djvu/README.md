<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/djvu

Our own DjVu decoder: DOM-free TypeScript written from the public DjVu 3 specification and
the Z-Coder paper, with DjVuLibre's command-line programs used only as an output oracle for
the test fixtures. It decodes pages (JB2 masks, IW44 pictures, BZZ text) and hidden text;
JPEG-coded layers are handed to a caller-supplied decoder. The viewer UI is
`packages/viewer-paged` (which runs this in a worker); the CLI reads DjVu text through it.

## API

One export, `.` (`src/index.ts`):

- `openDjvu(bytes, options?)` → `DjvuDocument`: `pageCount`, `page(i)`, `render(i, scale?)`
  (RGBA), `text(i)`, `jpegs(i)`.
- Errors: `DjvuFormatError` (not DjVu), `DjvuIndirectError` (pages in other files),
  `DjvuPageError` (one page).

## Layout

- `src/`: `iff.ts` (container), `zp.ts` (ZP coder), `bzz.ts`, `jb2.ts`, `iw44.ts`, `document.ts`.
- `tests/`: per-codec tests against reference bitmaps in `tests/fixtures/`.
- `tools/make-fixtures.ts`: rebuilds `tests/fixtures/` with DjVuLibre (run as programs only,
  never linked or shipped; usage in its header); `tools/jb2-encoder.ts` writes the
  shared-dictionary fixture. Do not hand-edit the fixtures.

## Test

`bun run --filter @gladoffice/djvu test` and `bun run --filter @gladoffice/djvu typecheck`.
E2E: `e2e/web/viewer-paged.spec.ts`.

## Rules

- Never from GPL source (DjVuLibre): where the printed specification is wrong or silent, follow
  the reference output and say so in a comment.

## Spec

[docs/spec/viewers.md](../../docs/spec/viewers.md) (Fixed-page documents: DjVu and XPS).
