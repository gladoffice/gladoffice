# Changelog

## 0.1.0 — first release (unreleased)

The first public version of GladOffice PDF, an Apache-2.0-licensed PDF editor for Windows, macOS,
Linux and the web, with a Nitro-Pro-style ribbon.

### Editing and documents

- Edit existing text and images in place, keeping the document's own (subset) fonts;
  add text, change font, size, colour, alignment and line spacing; move, resize, replace
  and reorder images. Chinese, Japanese and rare Han characters use on-demand fallback
  fonts (Noto Sans SC/TC/JP, Hanazono-derived Rare Han).
- Several documents open at once in tabs (Ctrl+Tab / Ctrl+PageUp/PageDown). Closing a tab,
  the desktop window or the browser page asks before unsaved changes are lost.
- Undo/redo, recent files (desktop paths, web file handles or local copies), printing,
  document properties, English / Français / 简体中文 / 繁體中文 interface.

### Tools

- Review: markup, notes, text boxes, callouts, shapes, ink, stamps, comments with
  replies; Compare documents; Measure distance, perimeter and area with a calibrated scale.
- Forms: create and edit all AcroForm field types, fill, XFDF import/export, reset,
  flatten; opt-in calculation and validation scripts in a QuickJS sandbox.
- Protect: AES-256 passwords and permissions, true redaction, digital signatures with
  PKCS#12 IDs, certification, RFC 3161 timestamps, explicit certificate trust and offline
  long-term validation evidence.
- Page Layout: insert, delete, extract, replace, rotate, reorder, crop, split, headers and
  footers, page numbers, Bates numbering, watermarks, backgrounds, bookmarks, links,
  attachments, compression.
- Convert: images ↔ PDF, PDF → images / text, OCR (searchable text layer), HTML → PDF,
  batch processing; on the desktop, Office ↔ PDF (LibreOffice), PDF/A conversion and
  validation (Ghostscript + veraPDF) and scanning (NAPS2).

### Known limitations

- Verified on Linux (web app in Chromium, Firefox and WebKit; desktop build and native
  tools). The Windows and macOS desktop apps and real scanners have not been run yet.
- Revocation data is only used when imported or embedded; nothing is fetched online.
- Form scripts: calculation and validation only; keystroke/format and document-level
  scripts do not run.
- HTML → PDF produces image pages; edited measurement shapes keep their old label.
- French and Chinese translations were produced and reviewed by AI models; a native
  speaker review is still pending.
