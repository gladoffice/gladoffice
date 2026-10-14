<!-- SPDX-License-Identifier: Apache-2.0 -->

# Scanned PDF to Office

Convert → To Word and To PowerPoint automatically run the existing local Tesseract
OCR on a temporary PDF copy before rebuilding the Office file. Only pages with no
non-whitespace text are recognized; even a short existing text layer is retained.
Excel keeps its existing conversion behavior. The open PDF, its dirty state and
undo history do not change.

Recognition uses English plus the current interface language, at the existing
300 dpi default with orientation detection. For another document language, the
user can first run Convert → OCR with the desired language. Models, workers and
fonts come from the application's origin, and load only when recognition is needed.

On each newly recognized page, visible editable text replaces the original page
objects, including all images and artwork. This avoids duplicate words behind the
editable text, including background images synthesized by the Office converter.
Pages where OCR finds no usable words retain their original image content. Words
use the existing OCR confidence cutoff (30/100). OCR is approximate and does not
recover the original typography. Recognition or asset-loading failures use the
existing error dialog, and the user can retry after restoring access to the local
assets. Pages with an existing text layer keep the converter's current behavior.

Recognition and rebuilding run inside the conversion worker. Cancel terminates
that worker and its child workers, releases the temporary PDF, and produces no
download. Page progress remains visible during OCR and rebuilding.

A page without an image or with any existing non-whitespace text does not start
OCR. Newly recognized pages need no minimum character count or image coverage.

Acceptance tests:

- `recognizes a scanned copy without changing the source PDF`
- `leaves even short existing text and blank pages unchanged`
- `keeps image content when OCR finds no words`
- `scanned copy rebuilds as editable Word and PowerPoint`
- `scanned PDF exports editable Word and PowerPoint using same-origin OCR`
- `scanned meeting minutes export readable Word and PowerPoint documents`
- `cancelling scanned PDF conversion leaves the PDF unchanged and allows retry`
- `OCR asset failure reports an error and allows conversion retry`

The browser tests live in `apps/pdf/tests/e2e/` and retain downloaded Office files
for independent rendering. The meeting-minutes case rasterizes the real
LibreOffice PDF fixture before opening it in the editor. With this worktree's preview
running on port 4190, run:

```sh
TMPDIR=~/.cache/gladoffice-e2e-tmp GLADOFFICE_TEST_URL=http://127.0.0.1:4190 \
  bun run --filter @gladoffice/pdf test:e2e --project=chromium --max-failures=3
```
