# Third-party notices

GladOffice PDF bundles or derives from the following open-source software.

| Component | License | Notes |
|---|---|---|
| PDFium | BSD-3-Clause / Apache-2.0 | PDF engine, compiled to WebAssembly by EmbedPDF (`@embedpdf/pdfium`) |
| EmbedPDF (`@embedpdf/pdfium`) | MIT | PDFium WASM build with `EPDF*` extension functions |
| Stirling PDF | MIT | The in-place text editing core under `src/engine/text/` is derived from `frontend/editor/src/core/tools/pdfTextEditor` of Stirling PDF (Copyright (c) Stirling PDF contributors). Each derived file carries an attribution header. |
| tesseract.js / tesseract.js-core | Apache-2.0 | OCR engine (worker and WebAssembly core copied to `public/tesseract` at install time) |
| tessdata_fast (`eng.traineddata`) | Apache-2.0 | Bundled English OCR model (`public/tessdata`); other languages are downloaded from tessdata.projectnaptha.com on demand |
| fflate | MIT | ZIP / deflate |
| node-forge | BSD-3-Clause | PKCS#12, X.509 and CMS for digital signatures |
| Noto fonts | OFL-1.1 | Fallback fonts |
| React, Vite, Tailwind CSS, Radix UI, zustand, i18next, Lucide | MIT / ISC | UI stack |
| Tauri and its plugins (dialog, opener, store, window-state, single-instance) | MIT / Apache-2.0 | Desktop shell |
| vite-plugin-pwa / Workbox | MIT / Apache-2.0 | Offline web build |
| LibreOffice | MPL-2.0 | Not bundled: an existing installation is called for Office conversions |
