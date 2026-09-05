# Test fixtures

- `subset-fonts.pdf` — generated with LibreOffice 24.2 (`soffice --headless --convert-to pdf`) from a
  three-paragraph HTML file. Contains three **subset** TrueType fonts (`BAAAAA+DejaVuSans`,
  `CAAAAA+LiberationSerif`, `DAAAAA+DejaVuSans-Bold`, WinAnsi encoding). Used to prove that
  in-place edits keep the original fonts.
- `stirling/*.pdf` — synthetic fixtures from Stirling PDF
  (`frontend/editor/src/core/tests/test-fixtures`, MIT): split content arrays, shadings, Type 3
  fonts, form XObjects, CropBox/rotation variants, a signed and an encrypted (password `test`)
  sample. Regenerable with the `generate-*` scripts in that directory.
