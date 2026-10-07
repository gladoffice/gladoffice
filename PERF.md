<!-- SPDX-License-Identifier: Apache-2.0 -->
# GladOffice performance and native-dependency audit

## Status

The XLSX native engine has been compiled successfully for `wasm32-unknown-unknown` and exercised in an actual Firefox dedicated Worker. Final isolated timing/profile comparison is in progress; no whole-suite Lighthouse score or cross-browser completion is implied by these focused results.

## Verified design

- The shell and client constructors do not request XLSX WASM. The real Vite-bundled worker smoke test observed zero WASM requests before user intent and zero main-thread compile/instantiate calls.
- Shared upstream Rust parsers preserve workbook metadata, styles, formulas, visual definitions and range JSON. Memory-backed seekable sources replace OS files; worker-local chunk maps replace native temporary caches; parsing executes synchronously inside a dedicated Worker instead of spawning native threads.
- Calamine conversion and IronCalc recalculation are real Rust/WASM calls. Browser-local IronCalc models persist across edits and rebuild for undo. The upstream native sidecar remains supported.
- A no-edit XLSX archive save is byte-identical. Edited saves copy untouched compressed members; the existing gateway owns XML mutations.
- No WASI imports, SharedArrayBuffer, COOP or COEP are required. Browser ZIP expansion is bounded and checked against actual decoded length.

## Reproducible profiles

`packages/xlsx-wasm/scripts/build.mjs --all` builds Rust `s`, `z` and `3` profiles with LTO, one codegen unit, panic=abort and stripping. `WASM_OPT` optionally emits separate Binaryen `-Oz`/`-O3` variants. `scripts/profile.mjs` records raw/gzip-9/Brotli-11 sizes, fresh-worker load, parse/index, cold IronCalc and cached recalculation times with raw samples. It checks semantic and archive assertions during each trial. `scripts/profile-codecs.mjs` compares PDF.js codec sizes and worker compilation only; codec-specific decoding fixtures are not yet available.

Final numbers and default-profile decision will be appended after a quiet benchmark window. Loopback measurements are not estimates of real broadband latency.

## Native/Node dependency decisions

| Capability | Browser decision | Limitation |
| --- | --- | --- |
| Rust XLSX sidecar | wasm-bindgen dedicated Worker; same parser + Calamine + IronCalc | Memory-indexed; input 128 MiB, entry 64 MiB, expanded archive 256 MiB caps |
| IronCalc ZIP importer | Preserve source; disable unused bzip2/zstd/AES features in scoped vendor manifest | Password-encrypted/non-DEFLATE files unsupported |
| Slides HarfBuzz | Browser Canvas/FontFace shapes and draws matching font aliases | Cross-platform font/line-break equivalence needs visual testing |
| Font filesystem scans | Embedded font bytes and lazy browser FontFace loading | No OS-font enumeration; packaged CJK unicode-range subsets absent |
| SQLite full-device search | Exclude desktop crawler/index; browser-local recent files and editor search | No whole-device content search |
| PDF.js OpenJPEG/JBIG2/QCMS | Retain on-demand codec WASM in PDF.js Worker | Codec-specific semantic benchmarks not run |
| PDF QuickJS | Omit unused scripting runtime; PDF document scripting disabled | Interactive document scripts/XFA unsupported |
| PDFium / HarfBuzz font subsetter | Exclude native-font-dependent content rewrite; use PDF.js + pdf-lib for supported operations | Existing PDF content rewrite, secure redaction, PDF-to-Word unavailable in browser adapter |
| Swift Vision / Windows OCR | Drop native helper processes; visible unsupported capability | No OCR model download in baseline |
| Desktop CLI / updater / OS menus / process tools | Exclude from web graph; browser shell/platform substitutes | Desktop-specific functions intentionally unavailable |
| Desktop AI subprocess tools | Exclude; user-initiated BYOK browser provider adapters | Provider CORS restrictions still apply |

The inventory script found 563 native-oriented imports in 218 source files in this pre-integration checkout. These include intentionally retained desktop code and build tools, so the count does not imply those dependencies are bundled. The shell's generated-module graph check must separately reject Electron/Node in the actual web build.

## Verification limits

Existing native Rust tests passed (208), and five additional memory/archive/recalc/conversion/bomb tests passed. Worker client tests passed (5). Package TypeScript checking and production-bundled Firefox smoke passed. Full shell integration, upstream OOXML fixture corpus, Chromium/WebKit suite gates, font fidelity and Lighthouse remain integration-owner checks; do not infer them from these worker results.
