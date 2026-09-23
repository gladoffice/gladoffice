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
| PKI.js / ASN1.js | BSD-3-Clause | X.509 path, RFC 3161 timestamp and embedded revocation evidence verification |
| node-forge | BSD-3-Clause | PKCS#12, X.509 and CMS for digital signatures |
| Noto fonts | OFL-1.1 | Noto Sans fallback; Noto Sans CJK 2.004 SC/TC/JP subsets instantiated at weight 400, loaded on demand on the web. Sources and reproduction: `scripts/build-cjk-font.py`. Licenses: `public/fonts/NotoSans-OFL.txt`, `public/fonts/NotoSansCJK-OFL.txt`. |
| Hanazono 2017 | OFL-1.1 / Hanazono Font License | Rare Han fallback derived from HanaMinB, renamed GladOffice PDF Rare Han; Unicode glyph aliases made distinct. Original source archive mirrored by Debian. Source hashes and reproduction: `scripts/build-cjk-font.py`; full licenses: `public/fonts/Hanazono-LICENSE.txt`. |
| DOMPurify 3.4.15 | MPL-2.0 OR Apache-2.0 (used under Apache-2.0) | Sanitises HTML before HTML → PDF conversion |
| html2canvas 1.4.1 | MIT | Rasterises sanitised HTML for HTML → PDF conversion |
| OpenCC (`opencc-js` 1.4.2) | MIT / Apache-2.0 (dictionaries) | Build-time only: converts the Simplified Chinese UI strings to Traditional Chinese (Taiwan); the generated strings ship, the library does not |
| QuickJS (`quickjs-emscripten-core`, `@jitl/quickjs-wasmfile-release-sync` 0.32.0) | MIT | Sandboxed JavaScript engine (WebAssembly) for form calculation and validation scripts |
| react-rnd | MIT | Move/resize handles in edit mode |
| React, Vite, Tailwind CSS, Radix UI, zustand, i18next, Lucide | MIT / ISC | UI stack |
| Tauri and its plugins (dialog, opener, store, window-state, single-instance) | MIT / Apache-2.0 | Desktop shell |
| vite-plugin-pwa / Workbox | MIT / Apache-2.0 | Offline web build |
| LibreOffice | MPL-2.0 | Not bundled: an existing installation is called for Office conversions |
