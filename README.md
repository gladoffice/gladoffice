# GladOffice PDF

**Not just a viewer. The one true editor.**
**查看，更能编辑PDF**

GladOffice PDF is an open-source (Apache-2.0) PDF editor for Windows, macOS, Linux and the web.
It edits the text and images of existing documents in place while keeping the original
fonts, and covers the whole Nitro-Pro-style toolbox: annotations and comments, forms,
redaction, digital signatures, page layout, OCR, conversions and printing.

Website: [gladoffice-pdf.com](https://gladoffice-pdf.com)

![Editing existing text in place, with several documents open in tabs](docs/screenshots/editor.png)

| Form with calculation scripts | 简体中文界面 |
|---|---|
| ![Form totals computed by the form's own scripts](docs/screenshots/forms.png) | ![The Review tab in Simplified Chinese](docs/screenshots/chinese.png) |

## Features

| Tab | What you get |
|---|---|
| Home | Hand / select tools, zoom, **Edit mode** (edit existing text and images in place, keeping subset fonts), Type text, QuickSign (draw / type / image), Combine, Convert to Word, Highlight, Sticky note, Find |
| Convert | From Office files and images, To Word / Excel / PowerPoint (desktop + LibreOffice), To images (PNG / JPEG), To text, OCR (invisible searchable text layer, English bundled, other languages downloaded on demand), Extract images, Extract text, HTML → PDF, Batch processing (rotate, watermark, Bates, flatten, compress; ZIP of results and report), PDF/A conversion and validation (desktop), Scan (desktop) |
| Review | Highlight / underline / strikeout / squiggly, notes, text boxes, callouts, shapes, pencil and eraser, stamps, comments panel with replies, Compare documents (visual difference, side by side, text), Measure (distance, perimeter, area, calibrated scale) |
| Forms | Text, check box, radio, combo, list, button and signature fields; fill; import / export XFDF; reset; flatten; opt-in calculation and validation scripts (sandboxed) |
| Protect | Password protection with permissions (AES-256), Remove security, Remove metadata, Sign / Certify (visible or invisible, DocMDP, optional RFC 3161 timestamp), Validate, Trusted certificates, self-signed digital IDs (PKCS#12), Mark text / Mark area / Apply redactions (true content removal, optional rasterisation) |
| Page Layout | Insert / delete / extract / replace / rotate / reorder, crop, split, header & footer, page numbers, Bates numbering, watermark, background, bookmarks, links, attachments, compress |
| File | New (blank, from images, combine), Open, Recent, Save / Save as, Print, Properties, Language (English, Français, 简体中文, 繁體中文) |

- **Documents**: several PDFs open at once in tabs (Ctrl+Tab to switch). Closing a tab, the window or the browser page asks before unsaved changes are lost.
- **Desktop**: a Tauri 2 shell (Rust) around a React + TypeScript app. File associations, recents, window state, LibreOffice detection for Office conversions.
- **Web**: the same app as a static site and installable PWA. Everything runs in the browser through WebAssembly. Files never leave your machine.
- **Engine**: PDFium compiled to WebAssembly (`@embedpdf/pdfium`), the Stirling PDF text-editing core (MIT), node-forge for signatures, tesseract.js for OCR.

## Development

```bash
pnpm install       # also copies the tesseract.js worker/core into public/tesseract
pnpm dev           # web app at http://localhost:1420
pnpm tauri dev     # desktop app (needs the Rust toolchain and Tauri prerequisites)
pnpm test          # engine + app unit tests (vitest)
pnpm exec playwright install --with-deps chromium firefox webkit
pnpm test:e2e      # Playwright tests; Chromium plus Firefox/WebKit recent-file coverage
pnpm typecheck
pnpm lint
pnpm build         # web static build in dist/
pnpm tauri build   # desktop installers
```

### Desktop tools

Some desktop features call programs you install separately; nothing is bundled or
downloaded. When a tool is missing, its dialog says what to install; in the web app
these buttons are disabled. Every tool runs as a bounded job: no shell, a private temporary
directory, a time limit, output size limits, and cancellation that stops the whole
process tree and removes temporary files.

| Feature | Program | Found at | Override |
|---|---|---|---|
| Office ↔ PDF | [LibreOffice](https://www.libreoffice.org) (`soffice --headless`, own temporary profile per job, 10-minute limit) | `PATH`, standard install folders | `GLADOFFICE_PDF_SOFFICE` |
| PDF/A convert | [Ghostscript](https://ghostscript.com) (`gs` / `gswin64c.exe`, run with `-dSAFER`) plus an sRGB ICC profile | `PATH`, standard install folders; ICC next to Ghostscript or `/usr/share/color/icc` | `GLADOFFICE_PDF_GHOSTSCRIPT`, `GLADOFFICE_PDF_ICC` |
| PDF/A validate | [veraPDF](https://verapdf.org) (needs Java) | `PATH`, `~/verapdf`, `/opt/verapdf` | `GLADOFFICE_PDF_VERAPDF` |
| Scan | [NAPS2](https://www.naps2.com) console (WIA/TWAIN on Windows, Apple on macOS, SANE/eSCL) | `PATH`, standard install folders | `GLADOFFICE_PDF_NAPS2` |

PDF/A: conversions are validated independently with veraPDF, and only a compliant result
can be downloaded; conversion flattens interactive content and invalidates signatures.
Scanning was tested against a simulated NAPS2 only (no real scanner, Windows or macOS
run yet).

### Limits

- Batch processing: up to 100 files, 256 MB in and 256 MB out; signed files are skipped
  unless invalidating their signatures is explicitly allowed.
- HTML → PDF: UTF-8 HTML up to 5 MB and 100 pages, basic CSS and embedded PNG/JPEG; scripts
  and external resources are removed; the output is images (run OCR for selectable text).
- Measurements are saved as annotations with a separate label; editing a saved shape
  later does not recalculate its label.
- Compare matches pages by index.

### Form scripts

PDF forms can carry JavaScript for calculations (totals) and validation (allowed
ranges). GladOffice PDF never runs it until you turn on Forms ▸ Run scripts for that
document (a hint appears when a form has scripts). Scripts then run in a QuickJS
WebAssembly sandbox inside a dedicated worker, with memory, stack and one-second time
limits and no access to the page, files or network. Supported: calculation (`/C`) and
validation (`/V`) scripts in the document's calculation order, `event`, `getField`,
`app.alert`, `util.printf`, `AFSimple_Calculate`, `AFRange_Validate`, `AFMakeNumber`.
Keystroke/format scripts and document-level scripts are not run, so numbers are shown
without the form's display formatting.

### Languages

`src/locales/en.json` is the source; `fr.json` and `zh-CN.json` are translated.
Traditional Chinese (`zh-TW.json`) is generated from `zh-CN.json` with OpenCC (Taiwan
phrases) by `scripts/generate-zh-tw.mjs`, which runs on install, when Vite starts or
builds, and before tests; Taiwan-specific wording is kept in
`src/locales/overrides/zh-TW.json`. Do not edit `zh-TW.json` by hand.

### Other notes

Browsers without file handles store local copies for Recent files in IndexedDB.
Clearing the recent list removes these copies. Files remain on the device.

The icon master is `public/favicon.svg`. Rebuild desktop, web and maskable icons with
`node scripts/build-icons.mjs`.

Chinese/Japanese text editing and OCR load regular Noto Sans SC (10.7 MB), TC
(7.2 MB), or JP (5.9 MB) on demand. File → CJK glyph forms selects the fallback;
the font picker can also apply a regional face explicitly. Rare Han characters
use an additional 30.7 MB font derived from Hanazono 2017 (extensions B–F).
Characters outside the installed packages report a coverage error. The desktop
bundle includes all programs; the web caches each only after first use. Rebuild
fonts and test fixtures with `python3 scripts/build-cjk-font.py` (fonttools 4.63.0).

Digital signatures distinguish intact content from trusted identity. Under Protect →
Trusted certificates, import X.509 DER/PEM certificates and verify their fingerprints
before trusting them. Trust decisions stay on the device; document certificates are
never trusted automatically. Signing can request an RFC 3161 timestamp from a user
specified HTTPS server (only the signature digest is sent; browser CORS must be allowed).
The timestamp’s nonce, imprint, signature, timestamp-only key usage and trusted chain
are checked before signing completes. DER certificates, CRLs and OCSP responses can
be embedded in a DSS revision for offline validation. The panel marks evidence as
verified only when both signer and timestamp paths and revocation evidence validate
at the trusted timestamp. Missing evidence remains explicitly incomplete. Claimed
CMS signing times do not establish historical certificate validity.

Applying redactions removes affected form fields and linked comments, then fully
rewrites the PDF to remove old revisions and unused objects. This invalidates
existing digital signatures while retaining document encryption. The operation
leaves the open document unchanged if the rewrite cannot complete safely.

### Layout

```
src/engine/    PDF engine: pdfium/ (PDFium wrappers), text/ (in-place text editing core),
               sign/ (digital signatures), ocr/, convert/, forms/, pdfdoc/
src/platform/  web and Tauri implementations of the Platform interface
src/app/       React UI: ribbon tabs, page stage layers, panels, dialogs, stores
src/locales/   en.json (source), fr.json, zh-CN.json; zh-TW.json is generated (OpenCC)
src-tauri/     Rust: file access, launch files, bounded jobs for LibreOffice, Ghostscript, veraPDF, NAPS2
docs/design.md     design spec (architecture, feature list, decisions)
site/          the gladoffice-pdf.com homepage (see site/README.md)
TODO.md            the one list of remaining work
```

## Roadmap

Remaining tasks, known limitations and ideas are tracked in `TODO.md`. The design and
architecture are in `docs/design.md`.

## Releases

Tags `v*` build installers for Linux, Windows and macOS through GitHub Actions
(`release.yml`). The website and the web app are deployed to Cloudflare Pages by
`site.yml`: the homepage at `gladoffice-pdf.com`, the web app at `gladoffice-pdf.com/app/`.
See `site/README.md`.

## License

MIT. See `LICENSE` and `THIRD_PARTY_NOTICES.md`. The in-place text editing core is
derived from [Stirling PDF](https://github.com/Stirling-Tools/stirling-pdf) (MIT).
