<!-- SPDX-License-Identifier: Apache-2.0 -->

# Conversion matrix fixtures

Small files for the conversion matrix (`docs/spec/conversions.md`, CLI matrix;
`packages/cli/tests/conversion-matrix.test.ts`). All of them were made for GladOffice,
from our own text, with the tools below. No third-party file is copied here. They share
the same content where they can, so one check fits several routes:

- a document: Heading 1 "Conversion Matrix", a paragraph, a table (`Item`/`Qty`,
  `Widget`/`42`, `Gadget`/`7`), the picture `pic.png` (40 × 30 px, red and blue halves),
  and a second page or section;
- a table: `Item,Qty,Price` / `Widget,42,3.5` / `"Gadget, large",7,12` / a row whose first cell is accented Latin followed by a short Chinese word, `1`, `0.25`.

| file                                                                                                                                                                                    | made with                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pic.png`, `matrix.md`, `matrix.html`, `matrix.csv`, `matrix.abc`, `matrix.mid`, `matrix.epub`, `matrix.ics`, `matrix.vcf`, `matrix.ipynb`, `matrix.tar`, `matrix.tgz`, `matrix.txt.gz` | `python3 -I make/fixtures.py <dir>` (standard library only; the MIDI and EPUB are written byte by byte)                                                                                                                                       |
| `matrix.pdf` (2 pages, with the picture)                                                                                                                                                | LibreOffice 26.2: `soffice --headless --convert-to pdf:writer_web_pdf_Export matrix.html`                                                                                                                                                     |
| `matrix.docx` (heading, table; its picture is a linked file, as LibreOffice's HTML import makes it; the link was made relative afterwards)                                              | LibreOffice: `soffice --headless --writer --convert-to "docx:MS Word 2007 XML" matrix.html`                                                                                                                                                   |
| `matrix.xlsx`, `matrix.xls`, `matrix.ods`                                                                                                                                               | LibreOffice: `soffice --headless --infilter=CSV:44,34,76 --convert-to xlsx\|xls\|ods matrix.csv`                                                                                                                                              |
| `matrix.xlsb`                                                                                                                                                                           | `python3 -I make/xlsb.py matrix.xlsb` (a minimal BIFF12 workbook; LibreOffice reads it back to `matrix.csv`)                                                                                                                                  |
| `matrix.msg`                                                                                                                                                                            | the repository's `cfb` package with the stream layout of `msgFile()` in `packages/viewer-email/tests/email.test.ts` (subject "Matrix mail subject ✓", Ann Lee → Bob Stone, body "Matrix body line.", attachment `numbers.csv` = `q,n\n1,2\n`) |
| `matrix.glad`                                                                                                                                                                           | our CLI: `gladoffice design create --blank 800x600 --name "Matrix Design"`, then `design apply` with a page fill `#f4efe6`, a red 300 × 200 box and the text "Conversion Matrix" at 72 px                                                     |

The matrix test also uses repository fixtures (`fixtures/music/morning-light.gladmusic`,
`fixtures/docs/06-images-inline.docx`, `apps/sheets/fixtures/compatibility-macro.xlsm`,
`packages/music-core/tests/fixtures/musicxml/…`, `packages/viewer-archive/tests/fixtures/copy.7z`)
and copies files under the aliases (`.markdown`, `.xml`, `.midi`) at run time.
