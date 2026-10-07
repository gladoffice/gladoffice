<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF browser adapter

`index.ts` mounts the upstream React PDF editor inside the shell's dedicated
same-origin iframe. PDF.js rendering, navigation, search, forms, annotations,
comments, drawings, signatures and page operations use the existing editor.
`save-pdf.ts` is an Apache-2.0 browser-derived copy of the upstream byte-operation
engine with its filesystem and native branches removed. It retains true PDF
objects and original content streams rather than replacing pages with screenshots.

`EditorHandle.save()` flushes pending renderer state and returns an `OfficeFile`;
it never opens a file picker or starts a download. The shell owns the final save.
Renderer autosave writes browser recovery through the platform. Each tab's bridge
accepts only its own opaque browser file reference. Disposing removes the React
root and cancels AI and pending saves.

Implemented saves include markup annotations, comment threads, drawings, visual
signatures, AcroForm fields, metadata, stamps, image insertion above content,
searchable StandardFont text insertion, rotate/delete/reorder, crop, resize,
insert/extract/split/merge and N-up pages. Existing bytes are returned unchanged
when a clean document is exported without edits. Generated copies use the platform
picker/download flow only after explicit editor actions.

## Explicit current limitations

- Existing PDF text/image content rewriting requires the upstream PDFium and font
  discovery port; it is excluded from this browser graph. New text insertion uses
  standard PDF Latin fonts. Unsupported characters and rotated text insertion fail
  visibly rather than silently substituting glyphs.
- Permanent redaction is disabled. Drawing a box must never be misrepresented as
  secure redaction. Unsupported save requests fail before returned bytes change.
- OS-native OCR and native PDF-to-Office conversion are excluded. No OCR model or
  native font-subsetter is downloaded.
- Encrypted PDFs are view-only, matching the underlying pdf-lib write limitation.
- PDF AI panel supplies direct-BYOK suggestions and optional extracted text context;
  it does not execute document-editing tools. Context is limited to the first 20
  pages / 40,000 characters or selected text and is sent only when explicitly checked.

PDF.js worker and versioned `pdfjs/<pdfjs-version>/{cmaps,standard_fonts,wasm}`
assets must be included by the shell build. The editor is lazy-loaded; no PDFium
WASM is part of the web graph. Rendering remains in the PDF.js worker.

## Test commands

- `npm test -w @gladoffice/pdf`: upstream suite plus browser byte-engine tests.
- `npm run typecheck -w @gladoffice/pdf`
- `vite build --config apps/pdf/vite.web-test.config.ts`: standalone browser fixture.
- `vite --config apps/pdf/vite.web-test.config.ts`: open `http://127.0.0.1:4196`.

The standalone fixture is test-only and is not an additional production app entry.

Verified 2026-10-07: Firefox 153.0 renders the real editor, adds a comment through
the toolbar, saves a true PDF annotation, reopens it visibly, and re-exports clean
bytes identically. No external network requests or page errors occurred. The test
runner is `node apps/pdf/tests/web/roundtrip.mjs` (PDF_TEST_BROWSER selects a
Playwright browser). Chromium launch is blocked by this environment’s Unix-socket
restriction; WebKit launch was attempted but required host libraries are missing. Unit suite: 885 tests across 61 files pass.
