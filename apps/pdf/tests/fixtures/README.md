# Test fixtures

- `subset-fonts.pdf` — generated with LibreOffice 24.2 (`soffice --headless --convert-to pdf`) from a
  three-paragraph HTML file. Contains three **subset** TrueType fonts (`BAAAAA+DejaVuSans`,
  `CAAAAA+LiberationSerif`, `DAAAAA+DejaVuSans-Bold`, WinAnsi encoding). Used to prove that
  in-place edits keep the original fonts.
- `libreoffice-mixed.pdf` — LibreOffice 24.2 from a five-paragraph HTML file: Liberation Serif
  and Sans, one DejaVu Sans line mixing **bold**, regular and _italic_ objects (with a space
  at the end of one object AND at the start of the next, drawn over each other), a Noto
  Serif line whose subset has only the ligature glyphs "ffi", "ff" and "fl" (no lone "f"),
  and a Noto Sans CJK SC line.
- `ghostscript-chromium.pdf` — `chromium-subset.pdf` redistilled by Ghostscript 10.02.1
  (`gs -sDEVICE=pdfwrite`): new random subset prefixes, CFF (Type1C) fonts.
- `libreoffice-paragraphs.pdf` — LibreOffice 24.2 from `libreoffice-paragraphs.html`: a
  justified multi-line paragraph, underlined and bold spans, italic serif, monospace.
- `cairo-styles.pdf`, `cairo-noto.pdf` — pycairo (`cairo.PDFSurface`, toy text API):
  Liberation Sans and Noto Sans lines in bold, regular and italic, TrueType subsets.
- `chromium-accents.pdf` — printed by Chromium 151 from a two-line HTML page in Liberation Sans
  (bold heading "Modèle de lettre à terme"): the Identity-H subset keeps the accent of "è" as a
  glyph of its own, which has no text.
- `libreoffice-hindi.pdf` — LibreOffice from a two-paragraph Hindi HTML page in Noto Sans
  Devanagari: a simple font with more than 100 glyphs, numbered from 1, some without text.
- `stirling/*.pdf` — synthetic fixtures from Stirling PDF
  (`frontend/editor/src/core/tests/test-fixtures`, MIT): split content arrays, shadings, Type 3
  fonts, form XObjects, CropBox/rotation variants, a signed and an encrypted (password `test`)
  sample. Regenerable with the `generate-*` scripts in that directory.
