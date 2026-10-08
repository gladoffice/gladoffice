# GladOffice PDF — Design Spec

Date: 2026-09-05
Status: approved by Tom Chen (see conversation of 2026-09-05)

## 1. Product

**GladOffice PDF** (gladoffice-pdf.com) is an open-source (Apache-2.0) PDF editor.

Tagline (EN): **Not just a viewer. The one true editor.**
Tagline (ZH): **查看，更能编辑PDF**

It targets feature parity with Nitro Pro (Windows, Ribbon UI). Features Nitro has, we
have; features Nitro lacks, we generally skip. The one non-negotiable, best-in-class
capability is **editing existing text and images in place while keeping the original
fonts**, done the way Stirling PDF V2 does it (write raw charcodes into the original
font resource instead of re-drawing with a substitute font).

Ships as:

- Desktop app (Tauri 2): Windows (msi/nsis), macOS (dmg, arm64 + x64), Linux (deb, rpm, AppImage).
- Web app: static site, 100% client-side, PWA offline. Files never leave the browser.

UI languages in v1: English (default), French, Simplified Chinese.

## 2. Scope

### 2.1 In scope (v1)

Grouped by Ribbon tab, mirroring Nitro Pro.

| Tab | Features |
|---|---|
| File | New (blank / from images / from files), Open, Recent, Save, Save As, Print, Document Properties (metadata), Close |
| Home | Hand / Select tools, zoom controls, **Edit mode**, Type Text (add new text), QuickSign (draw / type / image), Combine, Convert to Word (needs LibreOffice), Highlight, Sticky note, Find |
| Convert | PDF → PNG/JPEG, PDF → TXT, Images → PDF, Office ↔ PDF (desktop, only when LibreOffice is detected), OCR (tesseract.js), Extract all images, Extract text |
| Review | Highlight / Underline / Strikeout / Squiggly, Sticky note, Text box (FreeText), Callout (FreeText + callout line), Shapes (rectangle, ellipse, line, arrow, polygon, polyline), Pencil (ink), Eraser, Stamps (built-in + custom image), Comments panel with replies |
| Forms | Create fields (text, checkbox, radio, combo, list, push button, signature field), field properties, fill fields, XFDF import/export, Reset, Flatten |
| Protect | Password + permissions (AES-256), Remove security, Digital signature (.p12/.pfx, visible or invisible appearance, optional DocMDP certify), Create self-signed digital ID, Validate signatures, Redaction (text / area, true content removal, optional page rasterization), Remove metadata |
| Page Layout | Insert / delete / extract / replace / rotate / crop / split pages, drag reorder, Header & footer, Page numbers, Watermark (text / image), Background, Bookmarks, Links, Attachments, Compress (image downsample + re-encode + drop unused objects) |

**Edit mode** (the core): click a text run to edit it in place, in its original font
(embedded font program is turned into a `FontFace` for WYSIWYG typing); change text,
font, size, colour, alignment, line spacing; reflow inside the paragraph box; move /
resize text boxes. Images: move, resize, rotate, replace, delete, z-order, extract, add
(file or clipboard). Path objects: select, move, delete. Full undo / redo. Saves rewrite
the file (PDFium's incremental mode re-serialises every object, doubling the file) except
for signed documents, which get an appended revision so existing signatures stay valid.

### 2.2 Out of scope (v1)

Compare documents, Bates numbering, batch processing, measurement tools, form
JavaScript, PDF/A, signature timestamps (RFC 3161 TSA), scanner input, HTML → PDF,
cloud storage connectors, collaboration, accounts, telemetry.

## 3. Architecture

### 3.1 Chosen approach

**Single engine, single document, main thread.** One PDFium WASM instance
(`@embedpdf/pdfium` 2.15) owns the open document. Viewing, annotating, form editing,
redaction and content editing all operate on the same `FPDF_DOCUMENT` handle. Pages
are rendered by our own renderer into `<canvas>` elements. We use the raw PDFium C API
(plus EmbedPDF's `EPDF*` extensions) directly and do **not** use the EmbedPDF plugin
framework or viewer.

Rejected alternatives:

- EmbedPDF plugin viewer + Stirling editor as a separate mode (Stirling's real
  architecture): two engine instances, two copies of the document, export/reopen on
  mode switch. Too much synchronisation code.
- Rust-native PDFium on desktop, WASM on web: two bindings, everything twice.

### 3.2 Stack

| Layer | Choice | License |
|---|---|---|
| Desktop shell | Tauri 2, Rust | MIT/Apache |
| UI | React 19, TypeScript, Vite 7 | MIT |
| Styling / primitives | Tailwind 4, Radix UI primitives, Lucide icons | MIT / ISC |
| State | zustand | MIT |
| i18n | i18next + react-i18next | MIT |
| PDF engine | `@embedpdf/pdfium` 2.15 (PDFium WASM + EPDF extensions) | MIT / BSD-3 (PDFium) |
| Text editing core | ported from Stirling PDF `frontend/editor/src/core/tools/pdfTextEditor` | MIT |
| OCR | tesseract.js 7 | Apache-2.0 |
| Digital signatures | node-forge (PKCS#12, CMS, X.509, RSA) | BSD-3 |
| Tests | vitest (engine tests run PDFium in Node), Playwright smoke tests | MIT |

### 3.3 Repository layout (single package)

```
gladoffice-pdf/
  package.json  pnpm-lock.yaml  vite.config.ts  tsconfig.json  index.html
  src/
    engine/        framework-free TypeScript; no React imports allowed
      pdfium/      module loading, memory helpers, renderer, text extraction,
                   page ops, annotations, forms, bookmarks, links, attachments,
                   security, redaction, images, metadata, save
      text/        Stirling-derived editing core (charcode/, commands/, model/,
                   pdfdoc/, pdfium/, store/, util/) with MIT headers + NOTICE
      sign/        PKCS#12 load, self-signed ID, CMS build, incremental writer,
                   signature verification
      ocr/         tesseract.js driver + invisible text layer writer
      convert/     images→pdf, pdf→images/text, office via platform
      index.ts     public engine API surface
    platform/      Platform interface + web.ts + tauri.ts implementations
    app/           React UI: ribbon, panes, page stage, editor overlays, dialogs,
                   stores, hooks
    locales/       en.json  fr.json  zh-CN.json
  src-tauri/       Rust: Tauri commands (fonts, LibreOffice, file assoc, print)
  public/          pdfium.wasm (copied by Vite), fallback fonts, tessdata (eng)
  docs/superpowers/{specs,plans}
  .github/workflows/  ci.yml  release.yml  web.yml
  THIRD_PARTY_NOTICES.md  LICENSE  README.md
```

Rule: `src/engine` and `src/platform` never import from `src/app`. `src/app` talks to
the engine only through `src/engine/index.ts` and the editor store.

### 3.4 Engine (`src/engine`)

**`pdfium/module.ts`** — loads `@embedpdf/pdfium` once (`WrappedPdfiumModule`), exposes
`getPdfium()`; helpers `withBuffer`, `readUtf16`, `writeUtf16`, `malloc/free` scopes.

**`pdfium/document.ts`** — `PdfDocument` class wrapping `FPDF_DOCUMENT`: open(bytes,
password), page count, `page(i)` handle cache, form-fill environment
(`FPDFDOC_InitFormFillEnvironment`), save (`FPDF_SaveAsCopy` incremental or full),
dispose. All other engine modules take a `PdfDocument`.

**`pdfium/render.ts`** — `renderPage(doc, index, {scale, rotation, flags})` →
`ImageData`; uses `FPDF_RenderPageBitmap` + `FPDF_FFLDraw` for form widgets; falls
back to progressive rendering (`FPDF_RenderPageBitmap_Start/Continue`) for pages that
take > 50 ms so the UI can yield. Thumbnails render at ≤ 160 px wide at idle.

**`pdfium/text.ts`** — text extraction, character boxes, search (`FPDFText_FindStart`),
selection quads for markup annotations.

**`pdfium/pages.ts`** — insert blank (`FPDFPage_New`), delete, rotate, import from
another document (`FPDF_ImportPagesByIndex`), reorder (implemented as import into a
new document in the target order, then swap), crop/media box, split (export subsets),
extract, replace.

**`pdfium/annots.ts`** — CRUD for all annotation subtypes we expose, using
`EPDFPage_CreateAnnot`, `FPDFAnnot_Set*`, `EPDFAnnot_Set*`, `EPDFAnnot_GenerateAppearance`
for appearance streams, ink lists via `FPDFAnnot_AddInkStroke`, replies via
`/IRT` (`EPDFAnnot_SetLinkedAnnot`, `EPDFAnnot_SetReplyType`). Stamps are stamp
annotations with an appearance built from an image page object
(`FPDFAnnot_AppendObject`).

**`pdfium/forms.ts`** — field creation (`EPDFPage_CreateFormField`), properties
(`EPDFAnnot_SetFormFieldName/Options/Value`, flags, MK colours, default appearance),
value set + `EPDFAnnot_GenerateFormFieldAP`, flatten (`FPDFPage_Flatten`), XFDF
import/export (own XML code).

**`pdfium/bookmarks.ts`, `links.ts`, `attachments.ts`, `metadata.ts`** — thin wrappers
over `EPDFBookmark_*`, `EPDFAction_*`/`EPDFDest_*`/`FPDFAnnot_SetURI`,
`FPDFDoc_AddAttachment`, `EPDF_SetMetaText`.

**`pdfium/security.ts`** — `EPDF_SetEncryption` (AES-256, user/owner passwords,
permission bits), `EPDF_RemoveEncryption`, `EPDF_IsEncrypted`.

**`pdfium/redact.ts`** — mark (Redact annotations) then apply
(`EPDFPage_ApplyRedactions`); optional rasterize-page mode: render page, replace all
content with one image object.

**`pdfium/images.ts`** — extract (`FPDFImageObj_GetImageDataDecoded` /
`GetRenderedBitmap` → PNG), insert (`EPDFImageObj_SetJpeg/SetPng` +
`FPDFPage_InsertObject`), replace, downsample for compression.

**`pdfium/decorations.ts`** — header/footer, page numbers, watermark, background:
implemented as page objects appended (or prepended for background) to the content
stream via `FPDFPageObj_NewTextObj` / `NewImageObj` / `CreateNewPath`, then
`FPDFPage_GenerateContent`. Watermarks are tagged with a marked-content-free convention:
an `/OTP_Watermark` entry is not available through PDFium, so removal is done by
tracking object indices in the session only (documented limitation).

**`text/`** — Stirling core, ported with these changes:

- `charcode/BackendResolver.ts` removed; `charcodeRegistry` default order is
  `content-stream` → `cmap`.
- `@app/services/pdfiumService` replaced by `engine/pdfium/module.ts` + `document.ts`.
- `@app/utils/pdfiumBitmapUtils` moved to `engine/pdfium/bitmap.ts`.
- `util/spellcheck.ts` React hook moved to `app/`.
- `util/fallbackFont.ts` loads Noto from `platform.assetUrl()`.
- `util/localFonts.ts` / `deviceFontEmbed.ts` use `Platform.listLocalFonts()` /
  `Platform.readLocalFont()`; web implementation uses Local Font Access API when
  present, Tauri implementation uses Rust `fontdb`.
- Every ported file keeps its original header plus
  `// Portions Copyright (c) Stirling PDF contributors, MIT License`.

Commit flow for a text edit is unchanged from Stirling: `FPDFText_SetText` fast path →
measure `FPDFPageObj_GetBounds` (fail if any visible glyph < 0.15 em) → slow path
resolves charcodes and calls `FPDFText_SetCharcodes` → per-character fallback (local
same-family font > bundled Noto) → `FPDFPage_GenerateContent` → incremental save
through `prepareForEditing` (`consolidateContents`, `preserveShadings`) and
`appendRevision`.

**`sign/`** — all in TypeScript with node-forge:

- `pkcs12.ts`: parse .p12/.pfx (legacy 3DES and AES PBES2), pick signing key + cert chain.
- `selfSigned.ts`: create RSA-2048 self-signed certificate + p12 export ("Create digital ID").
- `cms.ts`: build detached CMS SignedData (`adbe.pkcs7.detached`), signed attributes
  contentType / messageDigest / signingTime; SHA-256; RSA PKCS#1 v1.5.
- `placeholder.ts`: writes the incremental update: signature field widget + `/V` sig dict
  with `/ByteRange` and zero-filled `/Contents`, AcroForm `/SigFlags 3`, optional
  DocMDP `/Reference` for certification, appearance stream for visible signatures
  (rendered text + optional image). Uses `text/pdfdoc/raw.ts` + `revision.ts`
  (handles both classic xref tables and xref streams).
- `finalize.ts`: hash ByteRange, embed CMS hex, pad.
- `verify.ts`: for each `FPDF_GetSignatureObject`: parse CMS, check message digest over
  ByteRange, verify signature with signer cert, report signer name / date / reason /
  covers-whole-document / certificate self-signed or unknown issuer (no trust store).

**`ocr/`** — render page at 300 dpi → tesseract.js recognize (word boxes) → add
invisible text objects (`FPDFTextObj_SetTextRenderMode` = invisible) with a bundled
Noto font at each word box, scaled to box width → `GenerateContent`. Language packs:
`eng` bundled; others fetched on demand and cached (tesseract.js cache).

**`convert/`** — images→pdf (JPEG passthrough, PNG via bitmap), pdf→images (renderer),
pdf→text, office conversions delegate to `Platform.convertWithLibreOffice()`.

### 3.5 Platform (`src/platform`)

```ts
interface Platform {
  kind: 'web' | 'tauri';
  openFiles(filters): Promise<OpenedFile[]>;         // {name, bytes, handle?}
  save(file, bytes): Promise<SaveResult>;             // write back to handle when possible
  saveAs(suggestedName, bytes, filters): Promise<SaveResult>;
  recentFiles(): Promise<RecentEntry[]>; addRecent(entry): Promise<void>;
  listLocalFonts(): Promise<LocalFontMeta[]>; readLocalFont(id): Promise<Uint8Array>;
  hasLibreOffice(): Promise<boolean>;
  convertWithLibreOffice(bytes, from, to): Promise<Uint8Array>;
  print(bytes, pageImages): Promise<void>;
  assetUrl(path): string;
  onOpenWithFile(cb): void;   // file association / CLI args (tauri only)
}
```

Web: File System Access API when available (write-back to the same file), otherwise
`<input type=file>` + download. Local Font Access API guarded. LibreOffice always false.

Tauri: `tauri-plugin-dialog`, `tauri-plugin-fs`, `tauri-plugin-window-state`,
`tauri-plugin-single-instance`, `tauri-plugin-opener`, `tauri-plugin-store` (recents).
Rust commands: `list_system_fonts` (fontdb), `read_system_font`, `detect_libreoffice`
(searches PATH + well-known install dirs), `libreoffice_convert` (runs
`soffice --headless --convert-to`), `get_launch_file` (argv / file association).

### 3.6 App (`src/app`)

**Layout** (Nitro Pro Ribbon):

```
┌──────────────────────────────────────────────────────────────┐
│ File │ Home │ Convert │ Review │ Forms │ Protect │ Page Layout │  ← tabs
├──────────────────────────────────────────────────────────────┤
│ [Hand][Select] | [Edit][Type Text] | [QuickSign] | [Combine] … │  ← ribbon groups
├──────┬───────────────────────────────────────────┬───────────┤
│Pages │                                           │ Properties│
│Bookm.│   page stage (continuous scroll,          │ (context) │
│Attach│   canvases + overlay layers)              │           │
│Sign. │                                           │           │
│Comm. │                                           │           │
├──────┴───────────────────────────────────────────┴───────────┤
│ Page 3 / 12   ·   Zoom 125%   ·   status                       │
└──────────────────────────────────────────────────────────────┘
```

Contextual tabs appear when needed (e.g. **Edit** tab when in edit mode with font /
size / colour / alignment / z-order controls, like Nitro's contextual ribbon).

**Stores (zustand)**: `documentStore` (open document, dirty flag, page count, page
sizes, revision counter), `viewStore` (zoom, scroll page, tool, ribbon tab, panels),
`selectionStore` (selected annotation / object / text range), `editorStore` (adapter
over the Stirling `EditorStore` for edit mode), `settingsStore` (language, theme,
recent files).

**Page stage**: virtualised list of `PageView`s; each has a canvas (rendered by
`render.ts` at devicePixelRatio × zoom, freed when far from viewport) and overlay
layers: text selection layer, annotation layer (hit testing + handles), form widget
layer (inputs positioned over widgets, values pushed to engine), edit overlay (Stirling
`TextRunOverlay` / `ImageHandle` equivalents). Every mutating action goes through a
command with undo, then bumps the page revision to trigger a re-render.

**Dialogs**: password prompt, document properties, security, sign, create digital ID,
signature validation, redaction apply confirm, watermark / header-footer / page numbers
/ background, compress, split, insert pages, OCR, convert, print preview, about.

**i18n**: every user-visible string goes through `t()`; keys namespaced by feature.
`en.json` is authored with the code; `fr.json` and `zh-CN.json` are produced by an Opus
subagent from `en.json` (per global rule: no translation work on Fable).

### 3.7 Data flow

1. Open: `Platform.openFiles()` → bytes → `PdfDocument.open` → `documentStore.set`.
2. View: `PageView` requests `renderPage` when near viewport; result drawn to canvas.
3. Mutation: UI → command (`engine` op with inverse) → `historyStack.push` →
   `documentStore.bumpRevision(page)` → affected `PageView`s re-render.
4. Save: `serialize()` in `engine/text/session.ts` — full rewrite by default, incremental
   when `FPDF_GetSignatureCount > 0`; the shading repair runs after either. A digital
   signature appends its own revision last.
5. After save the document is re-opened from the saved bytes so PDFium's in-memory
   state and the bytes on disk are identical (avoids stale-object bugs).

### 3.8 Error handling

- Engine functions throw `PdfError { code, message, detail }`; UI maps codes to i18n.
- Password-protected: open fails with `NEEDS_PASSWORD` → prompt → retry.
- Text edit slow-path failure (no charcode, no fallback glyph) → character replaced by
  Noto and a non-blocking toast "Some characters used a substitute font".
- Save failures never lose work: bytes stay in memory, user can Save As.
- LibreOffice missing → the buttons are shown disabled with a tooltip explaining why.
- WASM load failure → full-screen error with retry.

### 3.9 Testing

- **Engine (vitest, Node)**: fixture PDFs in `tests/fixtures/` (generated by our own
  code + a few small public-domain PDFs with subset fonts, xref streams, shadings,
  multi-segment contents). Tests: open/render; text edit keeps font resource name and
  `FontFile` bytes identical and reopened text matches; charcode strategies; page ops;
  annotations round-trip; forms create/fill/flatten; encryption round-trip; redaction
  removes text from `FPDFText`; signing produces a CMS that `openssl cms -verify`
  accepts and `verify.ts` reports valid; incremental update parses with PDFium.
- **UI (vitest + testing-library)**: ribbon rendering, stores, i18n key coverage (every
  key in `en.json` exists in `fr.json` and `zh-CN.json`).
- **E2E (Playwright, web build)**: open sample, edit a word, save, reopen, assert text.
- **Rust**: `cargo test` for LibreOffice detection and font listing.

### 3.10 Build, CI, release

- `pnpm dev` (web), `pnpm tauri dev` (desktop), `pnpm build` (web static),
  `pnpm tauri build`.
- `ci.yml`: pnpm install, `tsc --noEmit`, vitest, eslint, `cargo check` (ubuntu).
- `release.yml` (on tag `v*`): tauri-action matrix ubuntu-22.04 / windows-latest /
  macos-latest (aarch64 + x86_64), uploads installers to a GitHub Release.
- `web.yml`: builds the web app and deploys to GitHub Pages (custom domain
  gladoffice-pdf.com configured by the owner).
- Bundle identifier `com.gladoffice-pdf.app`. Fallback fonts (Noto Sans) and `eng`
  tessdata are bundled; CJK/other fonts and OCR languages download on demand.

## 4. Milestones (order of implementation)

All eight milestones were completed on 2026-09-05. This section is kept as the record of
the build order; remaining and future work lives in `TODO.md` at the repository root.

1. Scaffold: Vite + React + Tailwind + Tauri, engine module loading, open/render/scroll/zoom, pages pane, i18n skeleton, CI.
2. Text/image edit mode: port Stirling core, WYSIWYG overlay, save incremental, tests proving fonts are kept.
3. Page Layout: page ops, reorder, crop, split, bookmarks, links, attachments, watermark/header/footer/page numbers/background, compress.
4. Review: annotations + comments panel; Home quick tools; QuickSign.
5. Forms: create/edit/fill/flatten/XFDF.
6. Protect: encryption, redaction, metadata, digital signatures (sign/certify/validate/create ID).
7. Convert + OCR + LibreOffice bridge; print; File tab polish; properties.
8. Desktop integration (file association, recents, window state), release workflows, French + Chinese translations, README, notices.
