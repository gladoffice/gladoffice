# Third-party notices

GladOffice PDF bundles or derives from the following open-source software.

| Component | License | Notes |
|---|---|---|
| PDFium | BSD-3-Clause / Apache-2.0 | PDF engine, compiled to WebAssembly by EmbedPDF (`@embedpdf/pdfium`) |
| EmbedPDF (`@embedpdf/pdfium`) | MIT | PDFium WASM build with `EPDF*` extension functions |
| Stirling PDF | MIT | The in-place text editing core under `src/engine/text/` is derived from `frontend/editor/src/core/tools/pdfTextEditor` of Stirling PDF (Copyright (c) Stirling PDF contributors). Each derived file carries an attribution header. |
| tesseract.js | Apache-2.0 | OCR |
| node-forge | BSD-3-Clause | PKCS#12, X.509 and CMS for digital signatures |
| Noto fonts | OFL-1.1 | Fallback fonts |
| React, Vite, Tailwind CSS, Radix UI, zustand, i18next, Lucide | MIT / ISC | UI stack |
| Tauri | MIT / Apache-2.0 | Desktop shell |
