# Third-party notices

The PDF editor (imported from gladoffice-pdf, MIT) bundles or derives from the following
open-source software. The web build's complete, generated inventory is
`dist/licenses/THIRD-PARTY-NOTICES.txt` (see `tools/gen-web-notices.mjs`).

| Component | License | Notes |
|---|---|---|
| PDFium | BSD-3-Clause / Apache-2.0 | PDF engine, compiled to WebAssembly by EmbedPDF (`@embedpdf/pdfium`); the same WASM file serves the viewer and the Office conversion worker |
| EmbedPDF (`@embedpdf/pdfium`) | MIT | PDFium WASM build with `EPDF*` extension functions |
| Stirling PDF | MIT | The in-place text editing core under `src/engine/text/` is derived from `frontend/editor/src/core/tools/pdfTextEditor` of Stirling PDF (Copyright (c) Stirling PDF contributors). Each derived file carries an attribution header. |
| tesseract.js / tesseract.js-core | Apache-2.0 | OCR engine (worker and the SIMD LSTM WebAssembly core), served from our origin |
| tessdata_fast | Apache-2.0 | OCR models for 21 languages in `assets/tessdata`, gzipped, served from our origin under `pdf/tessdata/` and fetched when first used |
| fflate | MIT | ZIP / deflate |
| PKI.js / ASN1.js | BSD-3-Clause | X.509 path, RFC 3161 timestamp and embedded revocation evidence verification |
| node-forge | BSD-3-Clause | PKCS#12, X.509 and CMS for digital signatures |
| Noto fonts | OFL-1.1 | Noto Sans fallback; Noto Sans CJK 2.004 SC/TC/JP subsets instantiated at weight 400, loaded on demand. Sources and reproduction: `scripts/build-cjk-font.py`. Licenses: `assets/fonts/NotoSans-OFL.txt`, `assets/fonts/NotoSansCJK-OFL.txt`. |
| Hanazono 2017 | OFL-1.1 / Hanazono Font License | Rare Han fallback derived from HanaMinB, renamed GladOffice Rare Han; Unicode glyph aliases made distinct; served gzipped (`RareHan.ttf.gz`) because the program exceeds the static host's 25 MiB file limit. Original source archive mirrored by Debian. Source hashes and reproduction: `scripts/build-cjk-font.py`; full licenses: `assets/fonts/Hanazono-LICENSE.txt`. |
| DOMPurify 3.4.15 | MPL-2.0 OR Apache-2.0 (used under Apache-2.0) | Sanitises HTML before HTML → PDF conversion |
| html2canvas 1.4.1 | MIT | Rasterises sanitised HTML for HTML → PDF conversion |
| QuickJS (`quickjs-emscripten-core`, `@jitl/quickjs-wasmfile-release-sync` 0.32.0) | MIT | Sandboxed JavaScript engine (WebAssembly) for form calculation and validation scripts |
| react-rnd | MIT | Move/resize handles in edit mode |
| React, Tailwind CSS, Radix UI, zustand, i18next, Lucide | MIT / ISC | UI stack |
