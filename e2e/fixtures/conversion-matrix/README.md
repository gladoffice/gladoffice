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

| file                                                                                                                                                                                                                            | made with                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pic.png`, `matrix.md`, `matrix.html`, `matrix.csv`, `matrix.abc`, `matrix.mid`, `matrix.epub`, `matrix.ics`, `matrix.vcf`, `matrix.ipynb`, `matrix.tar`, `matrix.tgz`, `matrix.txt.gz`                                         | `python3 -I make/fixtures.py <dir>` (standard library only; the MIDI and EPUB are written byte by byte)                                                                                                                                       |
| `matrix.pdf` (2 pages, with the picture)                                                                                                                                                                                        | LibreOffice 26.2: `soffice --headless --convert-to pdf:writer_web_pdf_Export matrix.html`                                                                                                                                                     |
| `matrix.docx` (heading, table; its picture is a linked file, as LibreOffice's HTML import makes it; the link was made relative afterwards)                                                                                      | LibreOffice: `soffice --headless --writer --convert-to "docx:MS Word 2007 XML" matrix.html`                                                                                                                                                   |
| `matrix.xlsx`, `matrix.xls`, `matrix.ods`                                                                                                                                                                                       | LibreOffice: `soffice --headless --infilter=CSV:44,34,76 --convert-to xlsx\|xls\|ods matrix.csv`                                                                                                                                              |
| `matrix.xlsb`                                                                                                                                                                                                                   | `python3 -I make/xlsb.py matrix.xlsb` (a minimal BIFF12 workbook; LibreOffice reads it back to `matrix.csv`)                                                                                                                                  |
| `matrix.msg`                                                                                                                                                                                                                    | the repository's `cfb` package with the stream layout of `msgFile()` in `packages/viewer-email/tests/email.test.ts` (subject "Matrix mail subject ✓", Ann Lee → Bob Stone, body "Matrix body line.", attachment `numbers.csv` = `q,n\n1,2\n`) |
| `matrix.glad.json` (the design as a JSON source: schema 6 with its pages inline, defaults left out; the specs split and zip it into `matrix.glad` with `e2e/web/glad-file.ts`, since what lives in git stays text, docs/spec/editors/design.md, The .glad file) | our CLI: `gladoffice design create --blank 800x600 --name "Matrix Design"`, then `design apply` with a page fill `#f4efe6`, a red 300 × 200 box and the text "Conversion Matrix" at 72 px; its `document.json`                                |
| `matrix.dxf` (layers WALLS and NOTES: a line, a circle and the text "Conversion Matrix")                                                                                                                                        | written by hand as DXF group codes, like `DXF` in `packages/cli/tests/viewers.test.ts`                                                                                                                                                        |
| `matrix.srt` (a byte-order mark, CRLF, `<i>`, `<font>`, `&amp;`), `matrix.vtt` (a title, `NOTE`, `STYLE`, a cue identifier and settings, a voice, a class, past an hour)                                                        | written by hand; `apps/code/tests/convert.test.ts` reads them too                                                                                                                                                                             |

The matrix test also uses repository fixtures (`fixtures/music/morning-light.gladmusic`,
`fixtures/docs/06-images-inline.docx`, `apps/sheets/fixtures/compatibility-macro.xlsm`,
`packages/music-core/tests/fixtures/musicxml/…`, `packages/viewer-archive/tests/fixtures/copy.7z`)
and copies files under the aliases (`.markdown`, `.xml`, `.midi`) at run time.

## Viewers section

`viewers/` holds the browser matrix's viewer, Image and Audio sources
(`e2e/web/conversion-matrix/viewers.ts`), all made for GladOffice; `sh make/viewers.sh`
writes them again (ffmpeg, ImageMagick, python3 with fontTools, bun):

| file                                                                                                                                                                                                   | made with                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `tone.wav` (1 s, 440 Hz, 8 kHz mono), `tone.mp3`, `tone.flac`, `tone.ogg` (Opus)                                                                                                                       | ffmpeg's `sine` source                                                                             |
| `clip.mp4` (H.264 and AAC), `clip.webm` (VP9 and Opus): 1 s, 160 × 120, with sound                                                                                                                     | ffmpeg's `testsrc` and `sine` sources                                                              |
| `photo.png`, `.jpg`, `.webp`, `.bmp` (16 × 12 gradient), `anim.gif` (two frames)                                                                                                                       | ImageMagick                                                                                        |
| `mail.eml`, `cube.obj`, `cube.gltf` (buffer inside as `data:`), `cube.glb` (a 12-triangle cube), `tale.fbz`, `comic.cbz` (three pages), `drawing.svg`, `gbk.txt`, `sjis.txt`, `euckr.txt`, `utf16.txt` | `python3 -I make/viewers.py viewers`                                                               |
| `matrix.otf` (three glyphs, CFF outlines)                                                                                                                                                              | `python3 make/viewers-font.py viewers/matrix.otf` (fontTools)                                      |
| `book.azw3`                                                                                                                                                                                            | `bun make/viewers-book.ts viewers/book.azw3`: the e-book tests' sample book through our KF8 writer |

The section also reads this folder's `matrix.epub`, `matrix.tgz`, `matrix.msg`, `matrix.ics`,
`matrix.vcf` and `matrix.ipynb`, and the repository's `packages/ui/src/fonts/Caladea-Regular.ttf`
and `.woff2`, `packages/viewer-archive/tests/fixtures/copy.7z`,
`packages/image-editor/tests/fixtures/tiny-lzw.tif` and `layers.psd`.
