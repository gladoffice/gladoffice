# GladOffice PDF

**Not just a viewer. The one true editor.**
**查看，更能编辑PDF**

GladOffice PDF is an open-source (Apache-2.0) PDF editor for Windows, macOS, Linux and the web.
It edits existing text and images in place while keeping the document's original fonts,
and covers the full Nitro-Pro-style toolbox: annotations, forms, redaction, digital
signatures, page layout, OCR and conversions.

- Desktop: Tauri 2 (Rust) shell around a React + TypeScript app.
- Web: the same app as a static site; everything runs in the browser, files never leave it.
- Engine: PDFium compiled to WebAssembly (`@embedpdf/pdfium`).

## Development

```bash
pnpm install
pnpm dev          # web app at http://localhost:1420
pnpm tauri dev    # desktop app
pnpm test         # engine + app unit tests
pnpm typecheck
pnpm build        # web static build in dist/
pnpm tauri build  # desktop installers
```

## License

MIT. See `LICENSE` and `THIRD_PARTY_NOTICES.md`.
