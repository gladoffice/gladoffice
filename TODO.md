# TODO

This is the single source of truth for remaining work. Everything in the design spec
(`docs/design.md`, including its eight milestones) is implemented, tested and committed
as of 2026-09-05. The per-milestone execution plans were removed once done (they are in
the git history before commit "docs: consolidate planning files"); new work goes here.

## For the owner (needs your accounts or machines)

- [ ] Create the GitHub repository and push (`package.json` and `Cargo.toml` point at
      `https://github.com/gladoffice-pdf/gladoffice-pdf`; change them if the repo lives elsewhere).
- [ ] Enable GitHub Pages (Settings ▸ Pages ▸ Source: GitHub Actions) and point the
      `gladoffice-pdf.com` DNS at Pages; `web.yml` writes `dist/CNAME` on every deploy.
- [ ] Tag the first release (`git tag v0.1.0 && git push --tags`); `release.yml` builds
      Linux / Windows / macOS installers into a draft GitHub Release. Review and publish it.
- [ ] Run the desktop app once on Windows and macOS (`pnpm tauri dev`). Only the Linux web
      build and the Node engine tests were verified while building. Things to check there:
      file association double-click, Recent files, LibreOffice detection, print dialog,
      the CSP in `src-tauri/tauri.conf.json` (open the devtools console for CSP errors).
- [ ] Optional: code signing / notarisation certificates for Windows and macOS installers
      (tauri-action reads them from repository secrets), and the Tauri updater plugin.
- [ ] Replace the placeholder app icon (`src-tauri/icons/`, `public/icons/`,
      `public/favicon.svg`, `src/app/components/Logo.tsx`) with final artwork.

## Known limitations to fix (engine / app)

- [ ] CJK text: the bundled fallback font (Noto Sans) has no CJK glyphs, so typing Chinese
      or Japanese into a document whose fonts lack them, OCR of Chinese pages, and OCR'd
      text layers for `chi_sim` / `jpn` need an on-demand CJK font package
      (spec §3.10: download and cache Noto Sans CJK when first needed).
- [ ] Text editing: newly typed words are appended to the end of the page's object list,
      so text extraction order can differ from reading order (Stirling behaviour).
- [ ] Text editing: some subset fonts without an `OS/2` table are rejected by Chrome's
      font sanitiser, so the WYSIWYG overlay falls back to a system font for them
      (the saved PDF is still correct).
- [ ] Text editing: per-character font fallback is disabled; a word that mixes covered and
      uncovered characters is set entirely in the fallback font.
- [ ] Forms: a field's tooltip (`/TU`) is written on the widget, which other viewers do not
      show (PDFium reads it from the field dictionary).
- [ ] Signatures: no trust store, so every certificate shows as "self-signed" or
      "issued by …" without chain validation; no RFC 3161 timestamps; no LTV.
- [ ] Redaction of text inside form fields and annotations only removes page content;
      annotation contents are not searched for the marked text.
- [ ] OCR: pages are rendered at 300 dpi in the main thread; very large pages can stall the
      UI for a few seconds (move rendering + PNG encoding to a worker).
- [ ] Web: the Recent list only works in browsers with the File System Access API
      (Chromium); Firefox and Safari get no recents.
- [ ] Office conversions on the desktop are all-or-nothing through LibreOffice; there is
      no progress reporting and no cancel.

## Nice to have (out of the v1 spec, Nitro has them)

- [ ] Compare documents
- [ ] Bates numbering
- [ ] Measurement tools
- [ ] Form JavaScript (calculations, validation)
- [ ] Batch processing
- [ ] PDF/A conversion and validation
- [ ] Scanner input (desktop)
- [ ] HTML → PDF

## Housekeeping

- [ ] Two lint warnings are tolerated: an unused import in `src/engine/pdfium/forms.ts`
      and a hook-reference warning in `src/app/components/stage/LinkLayer.tsx`.
- [ ] `tests/e2e` runs against system Chrome (`channel: 'chrome'`) because the Playwright
      Chromium download timed out here; CI installs Chrome through `pnpm exec playwright install chrome`
      if needed.
- [ ] Add screenshots to `README.md` (`scripts/screenshot-*.mjs` produce them from the dev server).
- [ ] Translations: `fr.json` and `zh-CN.json` were machine-produced (Opus) and reviewed
      (Sonnet); a native-speaker read-through of the dialogs is still worthwhile.
