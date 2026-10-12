<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF editor (`@gladoffice/pdf`)

The GladOffice PDF editor. It is [gladoffice-pdf](https://gladoffice-pdf.com) (same author),
imported with its history and maintained here as its only source. It edits the text
and images of existing PDFs in place while keeping the original fonts, and covers
annotations and comments, forms, redaction, digital signatures, page layout, OCR,
conversions and printing. Everything runs in the browser through WebAssembly.

## How it runs in GladOffice

- `src/web/index.ts` exports `mountEditor(container, context)` (the editor contract in
  `docs/spec/architecture.md`). The shell loads it in its same-origin editor frame; one
  frame shows one document. The shell owns tabs, files, recent files and saving: the
  File menu (the shared `@gladoffice/ui` `FileMenu`) and Ctrl/⌘+O/S/Shift+S ask the shell.
  A PDF made from the open one (combined, from images, from HTML) is offered as a new
  file instead of replacing the open document.
- `save()` serializes the current bytes; an unchanged document saves byte-identically
  (signatures stay valid). Every content change is reported through `onDirty(true)`.
- `setLang(lang)` switches i18next live; `setTheme('light' | 'dark')` sets
  `data-theme`. Tailwind's palette is re-pointed at the GladOffice tokens in
  `src/web/theme.css`; page surfaces (`.pdf-paper`) keep their own colours.
- `vite.gladoffice.ts` plugs the app into the web build: the React Compiler and Tailwind
  for this app only, its `@/` alias, browser stand-ins for the Node-only parts of
  `pdf2docx`, and the OCR data under the fixed path `pdf/tessdata/`.

## Conversions

Convert → To Word / Excel / PowerPoint rebuilds the document with
`@gladoffice/pdf2docx` (`rebuild`, `rebuild-pptx`, `rebuild-xlsx`) in a worker
(`src/engine/convert/office.worker.ts`). The worker loads the same PDFium WASM file as
the viewer. In the browser the converter cannot read system fonts, so its line fitting
is skipped and font substitution assumes the common Windows/macOS families. Scanned
pages stay page images; OCR them first for editable text.

## Assets (all served from our origin)

- `assets/fonts`: Noto Sans fallback, loaded when first needed; GladOffice Rare Han
  (Hanazono 2017, extensions B–F) as `RareHan.ttf.gz` (17.9 MB; 30.7 MB uncompressed,
  over the 25 MiB per-file hosting limit). Rebuild it with
  `python3 scripts/build-cjk-font.py` (fonttools 4.63.0). The CJK fallback is the
  GladOffice Noto Sans SC, TC and JP families from `@gladoffice/fonts` (`docs/spec/fonts.md`).
- `assets/tessdata`: tessdata_fast models for the 21 GladOffice languages, gzipped.
- tesseract.js worker and its SIMD LSTM core come from `node_modules`.

## Development

```bash
bun run --filter @gladoffice/pdf typecheck
bun run --filter @gladoffice/pdf test          # engine (node) and app (jsdom) unit tests
bun run dev                       # the GladOffice shell; open a PDF from Home
```

Strings: `src/locales/en.json` is the source; every GladOffice language has its own file,
written by delegated translation models (`docs/spec/i18n.md`).
`tests/app/i18n-parity.test.ts` checks keys and `{{placeholders}}` mechanically.

## Behaviour notes

- Batch processing: up to 100 files, 256 MB in and 256 MB out; signed files are skipped
  unless invalidating their signatures is explicitly allowed.
- HTML → PDF: UTF-8 HTML up to 5 MB and 100 pages, basic CSS and embedded PNG/JPEG;
  scripts and external resources are removed; the output is images (run OCR for
  selectable text).
- Measurements are saved as annotations with a separate label; editing a saved shape
  later does not recalculate its label. Compare matches pages by index.
- Form scripts never run until Forms ▸ Run scripts is turned on for that document.
  They then run in a QuickJS WebAssembly sandbox in a dedicated worker, with memory,
  stack and one-second limits and no access to the page, files or network. Supported:
  calculation (`/C`) and validation (`/V`) scripts, `event`, `getField`, `app.alert`,
  `util.printf`, `AFSimple_Calculate`, `AFRange_Validate`, `AFMakeNumber`.
- Digital signatures distinguish intact content from trusted identity. Trusted
  certificates are imported by the user and stay on the device. Signing can request an
  RFC 3161 timestamp from a user-specified HTTPS server (only the signature digest is
  sent). Applying redactions removes affected fields and linked comments, then fully
  rewrites the PDF, which invalidates existing signatures.

## Layout

```
src/web/       the GladOffice island: mountEditor, host platform, theme, font URLs
src/engine/    PDF engine: pdfium/, text/ (in-place text editing core), sign/, ocr/,
               convert/ (incl. the pdf2docx worker), forms/, pdfdoc/
src/platform/  the small host interface the app uses for extra input and output files
src/app/       React UI: ribbon tabs, page stage layers, panels, dialogs, stores
src/locales/   one JSON dictionary per GladOffice language (en is the source)
```

## License

MIT. See `LICENSE` and `THIRD_PARTY_NOTICES.md`. The in-place text editing core is
derived from [Stirling PDF](https://github.com/Stirling-Tools/stirling-pdf) (MIT).
