<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/pdf-text

Real, selectable text in PDFs made from laid-out HTML pages. A writer reads the words of a
page (hiding them), takes a picture of the page, then draws the words over the picture in
subset embedded faces, so the PDF looks like the page and its text can be selected and
searched. Right-to-left words stay together in bidi order. The PDF exports of Docs, Sheets,
Design and other editors use it. It does not lay pages out or choose fonts
(`@gladoffice/fonts` supplies the bytes) and is not the PDF editor (`apps/pdf`).

## API

Exports `.`, `./subset`, `./page-svg`, `./faces`, `./shaping`, and `./picture-notice` with
`./picture-sample` (which texts of an exported PDF a search does not find):

- `readWords`, `HIDDEN_TEXT`: the words of a page with their boxes and faces.
- `pagePicture`: the page as a picture.
- `pagePictures`, `ownOriginDataUrl` (`./page-svg`): the SVG a picture is drawn from, the
  page's own markup and its document's stylesheets, no computed style read per element
  (the Docs and Sheets PDF exports).
- `embedFaces`, `drawWords`: embed the faces and draw the words with pdf-lib.
- `PdfTags`, `asArtifact`, `drawPictureRuns`: a tagged PDF's structure tree (the Docs export;
  docs/spec/document-accessibility.md, Part B). A writer that hands no tags gets the same file as before.
- `joinPdfs`: several PDFs as one, for a workbook printed sheet by sheet.
- `subsetter`, `fetchSubsetWasm` (`./subset`): HarfBuzz's hb-subset
  (harfbuzzjs' `harfbuzz-subset.wasm`) cuts a face to the characters drawn.
- `faceLoader`, `loadFontkit`: fontkit loads on use, with the `regenerator-runtime` global
  its Indic and Universal shapers need; load fontkit only through `loadFontkit`.

## Layout

- `src/`: one file per step; `shaping.ts` and `shaped-font.ts` for bidi and shaped scripts.
- `tests/`: the writer, the page DOM reader, right-to-left text, Indic shaping.

## Test

`bun run --filter @gladoffice/pdf-text test` and
`bun run --filter @gladoffice/pdf-text typecheck`.

## Rules

- Page pictures are document content: drawn on white in either theme.

## Spec

[docs/spec/docs-pdf-export.md](../../docs/spec/docs-pdf-export.md) (Faces) and
[docs/spec/fonts.md](../../docs/spec/fonts.md) (Exports).
