# TODO

This is the single source of truth for remaining work. Everything in the design spec
(`docs/design.md`, including its eight milestones) is implemented, tested and committed
as of 2026-09-05. The per-milestone execution plans were removed once done (they are in
the git history before commit "docs: consolidate planning files"); new work goes here.

## Resumed by owner (2026-09-23)

Development resumed on 2026-09-23. The 2026-09-22 work was committed as `2886f04`
(unit suite 80 files / 644 tests, typecheck and lint green on that tree). The project
now lives at `~/githubprojects/gladoffice-pdf/gladoffice-pdf`.
[development-status.md](docs/development-status.md) still records the details of that
pass (verification results, native-tool notes, form JavaScript research).

## Owner decisions of 2026-09-23 (done)

- [x] Prompt to save unsaved changes before a document is closed or replaced: window
      close (desktop and web), opening another file, File ▸ Close, New, Recent,
      double-clicked / drag-dropped files. Desktop uses Tauri `onCloseRequested`
      (mock-tested; not yet clicked in a real desktop window), web uses `beforeunload`.
- [x] Traditional Chinese UI (`zh-TW`), generated from `zh-CN.json` with OpenCC (cn → twp)
      by `scripts/generate-zh-tw.mjs` on install, Vite dev/build and before tests; Taiwan
      wording fixes live in `src/locales/overrides/zh-TW.json` (single-pass phrase rules and
      per-key strings, reviewed by a Sonnet pass). The generated file is not committed.
- [x] Multi-document tabs (`src/app/document/tabs.ts`, `DocumentTabs.tsx`; Ctrl+Tab /
      Ctrl+PageUp/PageDown; multi-open and multi-drop; same-path dedupe; text edits are
      committed as one undo step when leaving a tab in edit mode). Unit + e2e tests pass.
- Not now: PP-OCRv5 / offline Chinese OCR (tesseract.js stays).

## Website (in progress, 2026-09-24)

Homepage in `site/` (static, no framework), deployed by GitHub CI to Cloudflare Pages at
gladoffice-pdf.com, web app under `/app/`. Languages: en (default), fr, zh-CN, zh-TW (zh-TW
generated from zh-CN with OpenCC). Code comments and docs in English. Do not deploy yet.

- [x] Demo documents: `site/demo/*.html` → `pnpm exec tsx site/scripts/make-demo-docs.ts`
      (Chromium subset fonts; expense form with real calculation/validation scripts).
- [x] Screenshot capture from the real app in 4 languages: `pnpm dev`, then
      `node site/scripts/capture.mjs` → `site/.shots/` (edit, forms, review, layout, convert,
      protect per language; forms-page / review-page crops; `site/demo/proposal-edited.pdf`).
- [ ] RESUME HERE: `site/scripts/optimize-shots.py` (PNG → WebP into `site/src/assets/shots/`,
      plus Poppler before/after crops of the invoice terms from proposal.pdf vs
      proposal-edited.pdf), then `site/build.mjs` + `site/src/{template.mjs,styles.css,main.js}`
      + `site/src/i18n/{en,fr,zh-CN}.json` (app labels via `{{app:key}}` from src/locales).
      Sections: hero (split, OS-detected download CTA + "Open in browser"), before/after
      slider, 5-cell bento (forms, review, protect, convert, pages), privacy band, downloads
      (release assets fetched at build time from GitHub API; fallback to Releases page),
      guide tabs with per-language screenshots + shortcuts, FAQ, footer. Geist fonts,
      Phosphor icons (both devDependencies), cobalt #174be8 accent, light/dark.
- [ ] CI: `.github/workflows/site.yml` (build app with `--base=/app/` + site, deploy with
      `cloudflare/wrangler-action` pages deploy; secrets CLOUDFLARE_API_TOKEN /
      CLOUDFLARE_ACCOUNT_ID); remove `web.yml` (GitHub Pages); `_headers`, sitemap, robots.

## Publication deferred by owner (2026-09-22: do not push)

Local release preparation continues. Do not create a remote repository, push, deploy,
or publish a release until the owner resumes publication.

## For the owner (needs your accounts or machines)

- [ ] Create the GitHub repository and push (`package.json` and `Cargo.toml` point at
      `https://github.com/gladoffice-pdf/gladoffice-pdf`; change them if the repo lives elsewhere).
- [ ] Enable GitHub Pages (Settings ▸ Pages ▸ Source: GitHub Actions) and point the
      `gladoffice-pdf.com` DNS at Pages; `web.yml` writes `dist/CNAME` on every deploy.
- [ ] Tag the first release (`git tag v0.1.0 && git push --tags`); `release.yml` builds
      Linux / Windows / macOS installers into a draft GitHub Release. Review and publish it.
- [ ] Run the desktop app once on Windows and macOS (`pnpm tauri dev`). Linux Rust checks,
      tests and a debug `.deb` build have been verified. Things to check there:
      file association double-click, Recent files, LibreOffice detection, print dialog,
      the CSP in `src-tauri/tauri.conf.json` (open the devtools console for CSP errors).
- [ ] Optional: code signing / notarisation certificates for Windows and macOS installers
      (tauri-action reads them from repository secrets), and the Tauri updater plugin.


## Known limitations to fix (engine / app)

- [x] Signatures: explicit local certificate trust, chain validation, RFC 3161
      timestamps, and imported offline DSS/CRL/OCSP evidence. Crypto and browser
      trust-flow tests passed. No automatic revocation fetching; see README.
- [x] Form JavaScript calculations and validation: field `/AA /C` and `/AA /V` scripts run in
      QuickJS inside a dedicated worker (memory, stack and time limits; no host objects),
      only after Forms ▸ Run scripts is switched on for that document. Calculations follow
      `/AcroForm /CO`. Supported: `event`, `getField` (read/write), `app.alert`, `util.printf`,
      `AFSimple_Calculate`, `AFRange_Validate`, `AFMakeNumber`; other `AF*` helpers are no-ops.
      Not run: keystroke/format scripts (display formatting), document-level and page scripts.


## Additional features requested for the remaining-work pass

- [x] Compare documents: visual difference, side-by-side and extracted-text views;
      matches by page index. Engine and browser tests passed.
- [x] Bates numbering: prefix/suffix, padding, start, page selection and rotation;
      engine and browser save tests passed.
- [x] Measurement tools: distance/perimeter/area, units and scale calibration;
      annotations with a separate static label. Geometry/rotation/save and browser
      tests passed. Editing a saved shape does not recalculate its label.
- [x] Form JavaScript (calculations, validation) — see above
- [x] Batch processing: rotate, watermark, continuous Bates, flatten and compress;
      isolated failures, cancellation, unique filenames and ZIP report. Engine
      and browser tests passed.
- [x] PDF/A conversion and validation: desktop Ghostscript + veraPDF; 1b/2b/3b
      conversions independently passed veraPDF. Download only compliant output;
      validation reports can be saved. Requires separately installed tools.
- [x] Scanner input (desktop): NAPS2 device discovery and scanning, platform driver
      choices and cancellation. Mock subprocess and bridge tests passed; real
      scanner/Windows/macOS checks remain excluded, as requested.
- [x] HTML → PDF: local UTF-8 HTML/basic CSS/embedded PNG/JPEG, paginated raster
      output. Scripts/external resources removed. Browser conversion, pagination
      and no-external-request tests passed; use OCR for selectable text.

## Remaining before local completion (resume later)

- [x] Implement isolated form JavaScript calculations/validation and regression tests.
- [x] Run the complete unit suite and all Playwright projects against the final tree
      (2026-09-23: 84 files / 672 unit tests, 23 Playwright tests, production build).
- [x] Review new dialogs visually, including French/Chinese and small viewports
      (`scripts/screenshot-dialogs.mjs`; fixed Measure at 800×560 and wrapping primary buttons).
- [x] Document new tools, backend installation/environment overrides and limits;
      update third-party notices (DOMPurify, html2canvas, OpenCC, QuickJS done).
- [x] Review native tool subprocess handling, Rust minimum-version declaration and
      cross-platform command discovery (2026-09-23: `rust-version` raised to 1.88, what the
      locked dependencies need, verified with a 1.88 toolchain; Windows cancellation no longer
      flashes a console; clippy clean; 12 Rust tests incl. real LibreOffice, Ghostscript and
      veraPDF pass). Actual device/Windows/macOS runs are excluded.
- [x] Run final Rust checks and build the production web app and current Linux package
      (2026-09-23: `pnpm tauri build --bundles deb` → `GladOffice PDF_0.1.0_amd64.deb`, 40 MB,
      release binary starts with a PDF on this Linux desktop; web `pnpm build` passes).
- [x] Update release notes and record exact final verification results (`CHANGELOG.md`;
      verification recorded in the items above and in `docs/development-status.md`).

## Housekeeping

- [x] Add screenshots to `README.md` (`node scripts/screenshot-readme.mjs` regenerates `docs/screenshots/`).
- [ ] Translations: `fr.json` and `zh-CN.json` were machine-produced (Opus) and reviewed
      (Sonnet); a native-speaker read-through of the dialogs is still worthwhile.

## Completed on 2026-09-22

- [x] Added a regular-weight CJK fallback for text editing/insertion, OCR text layers,
      headers and watermarks. Web loads and caches it on demand; desktop includes it.
      Font loading precedes edits and saves; a failed download leaves the original unchanged.
      Fixed shared-glyph Unicode aliases so `文` does not extract as the Kangxi radical `⽂`.
- [x] Redaction removes affected annotations, linked replies/popups and shared form fields,
      including matching annotation/field text outside the marked area. Saves fully rewrite
      and prune unreachable objects, old appearances and earlier revisions, even for signed
      documents. Existing signatures are invalidated; encryption is preserved.
- [x] Fixed both lint warnings, pinned pnpm 10.32.1 for local development and CI, and
      updated the Intel macOS release runner to `macos-15-intel`.

## Completed in the remaining-work pass (2026-09-22)

- [x] Browser font copies synthesize a missing OS/2 table without changing glyph
      outlines or advances. Browser FontFace loading and matching widths verified.
- [x] Mixed words preserve covered characters in their original font and use fallback
      only for unsupported characters. Native save/reopen regression verified.
- [x] OCR rendering and PNG encoding run in an isolated PDFium Web Worker in browsers,
      with a 32-million-pixel cap. Browser OCR/save/search regression passed.
- [x] Recent files without file handles persist as local IndexedDB snapshots; clear
      removes snapshots. Reload/reopen/clear verified in Chromium, Firefox and WebKit.
- [x] Playwright uses its pinned Chromium instead of system Chrome; CI installs all
      three browser engines explicitly.
- [x] Office conversions report phases/elapsed time and support cancellation of the
      native process group, with temporary-profile cleanup and a 10-minute timeout.
      Native cancellation/real conversion and frontend abort/progress tests passed.
- [x] Replaced placeholder artwork with one SVG master and reproducible desktop/web
      exports, including a separate maskable PWA icon.

- [x] Regional SC/TC/JP fallback selection and explicit font choices, plus Hanazono
      supplementary Han support (extensions B–F), including mixed-font editing,
      headers/watermarks and invisible OCR. Unicode save/undo/redo regressions pass.
- [x] Edited words retain their source object slots. Independently inserted text
      joins visual reading order when it can do so without moving behind overlapping
      content. Original overlapping paint order remains intentional.
- [x] Form tooltips are saved on the field dictionary and read by the native viewer.
      Independent fixtures verify Unicode strings with RC4-40/128, AES-128 and
      AES-256 revisions 5/6, with both opening and owner passwords.
