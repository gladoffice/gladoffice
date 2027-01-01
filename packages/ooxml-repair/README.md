<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/ooxml-repair

The last step of every docx, xlsx and pptx save (and their macro and template variants):
fixes only what makes Word, Excel or PowerPoint refuse a file or offer to repair it (child
order, ids, missing table grids, content types, formulas in file form, pictures Office
cannot read). A conformant part comes back untouched. It is not a validator
(`tools/ooxml-validate/` checks against the schemas in tests) and not an engine.

## API

`.` (`src/index.ts`), and small subpaths that load without the rest (`package.json` lists them all;
the ones that matter follow):

- `repairPackage(bytes, kind, options?)`: unzip, repair, rezip; the same bytes when nothing
  needed a fix. Loaded lazily by the save paths.
- `repairDocx`, `repairXlsx`, `repairPptx(parts)`: return only the parts they changed.
- `officeKind(name)`: `docx`, `xlsx`, `pptx` or `null` from a file name.
- `browserConvertPicture`, `pictureFormat`: WebP or AVIF media to JPEG or PNG (browser decoder).
  `officePicture` is both for one picture on its way into a document, with its new media type.

`./hidden-data` (`src/hidden-data/`), loaded on use only: Inspect document in Docs, Sheets
and Slides and the CLI's `inspect` and `clean`
([docs/spec/office-hidden-data.md](../../docs/spec/office-hidden-data.md)).

- `inspectHiddenData(bytes, kind)`: the categories of hidden data a package holds, with
  counts and short items.
- `removeHiddenData(bytes, kind, categories)`: the package without them (minimal changes,
  then `repairPackage`).
- `HIDDEN_DATA_CATEGORIES`, `HIDDEN_DATA_DEFAULTS`, `HIDDEN_DATA_DELETES_CONTENT`.

`./doc-info` and `./doc-info-*`: File › Document properties › Info, read and written
([docs/spec/document-info.md](../../docs/spec/document-info.md)). `./alt-text`: a shape's alternative
text in a presentation or workbook.

`./jpeg` (`src/hidden-data/jpeg.ts`): the JPEG helpers without the rest of hidden-data:
`jpegMetadata`, `stripJpegMetadata`; `jpegOrientation` reads a picture's EXIF orientation and `jpegUpright` gives the turn and
flip that set it upright, with the bytes marked orientation 1 (Docs' `insert_picture`, the
CLI).

`./png` (`src/hidden-data/png.ts`): `pngOrientation`, with `exifTurn` of `./jpeg` for a PDF page
that turns the picture itself.

`./picture` (`src/hidden-data/picture.ts`): `stripPictureMetadata`, for a picture of any format
the picture-metadata category reads; `stripPictureUrl`, for its data URL (design and website
exports), and `stripPicturesIn`, for every one in HTML or Markdown (Word to HTML, EPUB, Markdown).

`./video` (`src/hidden-data/video.ts`): `stripVideoMetadata`, an MP4 or MOV without its user data
and QuickTime keys (the location, the device), every byte in its place (design and website exports).

`./old-content` (`src/old-content.ts`): `dropOldContent` and `dropOldContentFrom` (parts in a
`Map`), which every save that changed something calls: the thumbnail, `app.xml`'s lists of
titles and links and a workbook's folder path go.

`./xml` (`src/xml.ts`): the light XML tree the repairs edit parts with (`parse`,
`serialize`, `child`, `attr`, `setAttr`, `removeAttr`, `make`, `insertChild`); a part keeps
its bytes until an edit touches it. Slides' Set Up Slide Show settings use it
(`packages/pptx-artboard/src/show-props.ts`).

## Layout

- `src/rules.ts` (ids, order, spaces, Word tables), `formulas.ts`, `pictures.ts`,
  `package.ts` (content types, relationships), `xml.ts` (a small parser and serializer).
- `src/order.json`: generated, do not hand-edit (see below).
- `tools/gen-order.mjs`: writes `order.json` from the ISO/IEC 29500-4 Transitional schemas in
  `tools/ooxml-validate/schemas`.
- `src/hidden-data/`: `pkg.ts` (parts, relationships, the tidy save), `common.ts`,
  `word.ts`, `sheet.ts`, `slides.ts` (the categories), `jpeg.ts` (picture metadata).
- `tests/`: repair rules, formulas, pictures, a large sheet, the fixtures schema check, and
  hidden data (`hidden-fixtures.ts` builds a package of each kind with every category;
  `bun run --filter @gladoffice/ooxml-repair generate:hidden` writes them to
  `tests/fixtures/` for the CLI tests and the E2E specs).

## Test

`bun run --filter @gladoffice/ooxml-repair test` and
`bun run --filter @gladoffice/ooxml-repair typecheck`. Regenerate the order table with
`bun run --filter @gladoffice/ooxml-repair generate`.

## Spec

[docs/spec/architecture.md](../../docs/spec/architecture.md) (Office compatibility on save),
[docs/spec/office-hidden-data.md](../../docs/spec/office-hidden-data.md).
