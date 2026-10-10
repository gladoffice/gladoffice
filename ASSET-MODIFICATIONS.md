<!-- SPDX-License-Identifier: Apache-2.0 -->

# Asset modifications

Original Apache-2.0 document symbol by GladOffice contributors replaces inherited branded icons:

- apps/docs/src/renderer/assets/app-icon.png
- apps/sheets/src/renderer/assets/app-icon.png
- apps/slides/src/renderer/assets/app-icon.png

Ten custom WOFF2 files were renamed and their family/PostScript/name/CFF branding changed. Outlines and original copyright/license records remain unchanged; original font licenses still apply.

## GladOffice logo

`apps/web/public/gladoffice-logo.svg` (horizontal) and `gladoffice-logo-v.svg` (vertical) are the GladOffice logo, optimized with svgo 4.1.0 (pixel-identical to the originals at 710 px wide). `favicon.svg` is the emblem alone, cropped square from the same artwork. The header inlines the horizontal logo with its wordmark in the current text colour. No license is stated for the logo here; it is the project's own mark.

## Web shell editor tiles

`apps/web/src/icons.ts` draws each editor as a white glyph on a rounded square in that editor's colour. The glyphs are not upstream artwork:

- Docs, Sheets, Slides and HTML: Lucide `file-text`, `sheet`, `presentation` and `code-xml` (ISC), vendored in `apps/web/src/vendor/lucide/` with their license, which ships in `licenses/`.
- Design and Web & App: Lucide `palette` and `app-window` (ISC), vendored the same way.
- Markdown: the Markdown mark by Dustin Curtis (CC0 1.0, public domain).
- PDF: the letters P, D and F converted to outlines from the bundled Poppins Bold (SIL OFL 1.1); the font's license ships with the fonts.

Shell toolbar glyphs (including the language picker's `languages`) are vendored Lucide icons (ISC) as above, plus the GitHub mark (`mark-github-16`) from @primer/octicons 19.15.0 (MIT, `apps/web/src/vendor/octicons/`), used only to link to this project's repository.

## Modified by GladOffice: font identities

Only naming/CFF identity fields changed; original glyphs, copyright and license records are preserved.

- apps/docs/src/renderer/fonts/GladOfficeCheLatinKR.woff2 (original font license retained, see OFL notices)
- apps/docs/src/renderer/fonts/GladOfficeGothicKR-Regular-subset.woff2 (original font license retained, see OFL notices)
- apps/docs/src/renderer/fonts/GladOfficePUABlank.woff2 (Apache-2.0 blank PUA font)
- apps/docs/src/renderer/fonts/GladOfficePoppins-Bold-subset.woff2 (original font license retained, see OFL notices)
- apps/docs/src/renderer/fonts/GladOfficePoppins-Regular-subset.woff2 (original font license retained, see OFL notices)
- apps/docs/src/renderer/fonts/GladOfficeSansKR-Regular-subset.woff2 (original font license retained, see OFL notices)
- apps/docs/src/renderer/fonts/GladOfficeSerifKR-Regular-subset.woff2 (original font license retained, see OFL notices)
- apps/docs/src/renderer/fonts/GladOfficeTamil-Regular.woff2 (original font license retained, see OFL notices)
- apps/docs/src/renderer/fonts/GladOfficeUIKanaJP-Bold.woff2 (original font license retained, see OFL notices)
- apps/docs/src/renderer/fonts/GladOfficeUIKanaJP-Regular.woff2 (original font license retained, see OFL notices)

## Self-hosted design fonts

`packages/artboard/fonts/` holds unmodified WOFF2 files of 356 Google Fonts families (SIL
Open Font License 1.1 or Apache-2.0), downloaded once by
`packages/templates/tools/fonts/fetch.mjs`. Each family directory keeps the license file
Google ships with it; `manifest.json` and `<family>/faces.json` record every file with its
unicode-range and sha256. Files are renamed after their content hash; their contents are
not changed.

## Design templates

`packages/templates/` (templates, artwork under `assets/img` with its provenance in
`assets/manifest.json`) comes from artboard (same author), unmodified apart from
the comment text of five code-art sources in `assets/src`.

## PDF editor assets (apps/pdf/assets)

- `fonts/RareHan.ttf.gz`: gladoffice-pdf's Rare Han fallback (derived from Hanazono 2017 HanaMinB, OFL-1.1) with its name records changed from "GladOffice PDF Rare Han" to "GladOffice Rare Han", then gzip-compressed because the 30.7 MB program is over the 25 MiB per-file hosting limit. Glyphs, copyright and license records are unchanged; `scripts/build-cjk-font.py` reproduces it.
- `fonts/NotoSans*.ttf`: unchanged from gladoffice-pdf (Noto Sans, Noto Sans CJK 2.004 regional subsets at weight 400; OFL-1.1).
- `tessdata/*.traineddata.gz`: tesseract-ocr/tessdata_fast models (Apache-2.0), unmodified apart from gzip compression; English came with gladoffice-pdf, the other 20 languages were added for GladOffice.

## PDF browser fixtures

`e2e/web/fixtures/pdf/sample.pdf` and `form-scripts.pdf` are unchanged MIT test fixtures
from the imported gladoffice-pdf tree at `cb677b18:apps/pdf/tests/e2e/fixtures/`. Restored
for the shell browser parity tests; the font fixtures are reused at their existing paths.

## PowerPoint built-in table styles

`packages/pptx-artboard/data/table-styles/base-styles.xml` reproduces MS-OE376
section 2.1.1343 XML under Microsoft's Open Specifications implementation-distribution
permission. Changes comprise a whitespace/namespace wrapper; the generator derives
74 style identifiers and preserves wholeTbl/tcTxStyle colors based on independent
PowerPoint 16 hash evidence. See that directory's README.md and
MICROSOFT-LICENSE.txt for provenance and permissions.
