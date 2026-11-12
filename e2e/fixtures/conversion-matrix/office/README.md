<!-- SPDX-License-Identifier: Apache-2.0 -->

# Conversion matrix fixtures: office section

Small inputs of `e2e/web/conversion-matrix.spec.ts` that the repository did not already
have. All of them were made for GladOffice (Apache-2.0, like the rest of it); none is a
third-party file. The matrix also uses the repository's own fixtures (`fixtures/docs`,
`fixtures/sheets`, `fixtures/slides`, `fixtures/generated`, `apps/pdf/tests/fixtures`,
`packages/picture-editor/tests/fixtures`, `packages/file-parse/tests/fixtures`).

| File                                       | What it holds                                                                                        | How it was made                                                                |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `images.odt`                               | `fixtures/docs/06-images-inline.docx` as OpenDocument: title, a table, 8 pictures                    | `soffice --headless --convert-to odt 06-images-inline.docx` (LibreOffice 26.2) |
| `matrix.md`                                | a heading, a GFM table (Item/Amount, Apples 42), a 40 × 30 PNG as a `data:` URI, a second heading    | written by hand; the PNG with Pillow                                           |
| `matrix.csv`                               | a header, a quoted field with a comma (`"red, green"`), a decimal, an empty cell                     | by hand                                                                        |
| `matrix.json`                              | an array of two records (string, number, boolean)                                                    | by hand                                                                        |
| `matrix.yaml`, `matrix.toml`, `matrix.xml` | a small object with a list (YAML), a table (TOML), attributes and repeated elements (XML)            | by hand                                                                        |
| `matrix.srt`, `matrix.vtt`                 | two cues, an `<i>` tag, an ampersand, a cue setting (VTT)                                            | by hand                                                                        |
| `picture.png`                              | 320 × 200, two colour halves                                                                         | Pillow                                                                         |
| `oriented.jpg`                             | stored 300 × 150 (a green band on the left), EXIF Orientation 6: seen 150 × 300 with the band on top | Pillow, `Image.Exif()[0x0112] = 6`                                             |
| `picture.avif`                             | `picture.png` as AVIF                                                                                | ImageMagick `magick picture.png -quality 60 picture.avif`                      |
| `rich-text.xlsx`                           | sheet "Rich": A2 is one string in two runs ("Bold " bold + "italic" italic), B2 is 42                | the OOXML parts written with Python's `zipfile`                                |
