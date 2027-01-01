<!-- SPDX-License-Identifier: Apache-2.0 -->

# Asset modifications

Ten custom WOFF2 files were renamed and their family/PostScript/name/CFF branding changed. Outlines and original copyright/license records remain unchanged; original font licenses still apply.

## GladOffice logo

The owner supplied the original logo kit on 2026-10-15 and the replacement mark on
2026-12-26 (`A.svg`, `A-16.svg`, `A-outfit-horizontal.svg` and `final.png`). The horizontal
and stacked lockups in `apps/web/public/gladoffice-logo{,-v}.svg` keep the original
Outfit outlines and ring bounds; the horizontal one has less room between them. The web and Styles SVG favicons keep their theme colours.

`apps/desktop/scripts/icons.mjs` draws the desktop, Android, extension, web app, touch
and ICO favicon images from `app-icon.svg`, with the pixel smile from `A-16.svg` at
16 px (shell.md, Brand mark). It draws `og-image.png` from the horizontal lockup.
The Styles share pictures use the inline logo at site build time.

The header and the About and Privacy pages inline the horizontal lockup
(`apps/web/src/logo.ts`) with coordinates rounded to two decimals, the wordmark's paths
merged into one, and its colours taken from the brand tokens in
`packages/ui/src/tokens.css`, so it follows the theme. The kit states no license; it is
the project's own mark, provided by the owner.

### Brand wordmark font

`packages/ui/src/fonts/wordmark-glad.woff2` and `wordmark-office.woff2` draw the name GladOffice in
running text like the logo's wordmark (docs/spec/shell.md, Brand wordmark). They are made by
`tools/build-wordmark-font.py` (FontTools 4.63.0) from the hosted Outfit Latin slice
`packages/fonts/hosted/outfit/6c18d579fd87c377.woff2` (SHA-256
`6c18d579fd87c3776be068b762cbc83fde3acb543d49eabd3ade842eb987e887`, Outfit 1.100, SIL OFL 1.1,
no Reserved Font Name): a static instance at weight 700 with only G, l, a and d, and one at
weight 400 with only O, f, i, c and e; layout tables (GDEF, GPOS, GSUB, STAT), hinting and the
variation tables are dropped; the copyright and license URL name records and the source's
dates are kept; outlines and metrics are not changed. 820 bytes each (SHA-256
`8226923f84ad63b15f3b42ce53bc0243667c73202231db6d98aed6f73ab6f256` and
`ab6cc687a57284a91fb6fbb2a5ab6543001087f90e25b1ab6f57ade1e39e7a4c`). The weights and the
letter-spacing (−0.022 em, no kerning or ligatures) were fitted against the outline paths of
`apps/web/public/gladoffice-logo.svg`: every glyph's edges agree within 0.004 of the logo's
units (owner request, 2026-11-14).

## UI fonts: Inter and JetBrains Mono

The app's interface font (`--font-ui`) and its monospaced one (`--font-mono`) ship with the app
(docs/spec/shell.md, One UI font; owner decision, 2026-12-19). The files in
`packages/ui/src/fonts/` are byte-for-byte copies of upright variable slices of the hosted
families, renamed only: Inter 4.001 (SIL OFL 1.1, no Reserved Font Name) from
`packages/fonts/hosted/inter`: `Inter-latin.woff2` (`3100e775e8616cd2.woff2`),
`Inter-latin-ext.woff2` (`34b9c504cab7a73e.woff2`), `Inter-vietnamese.woff2`
(`5c66f9e07e90c6d4.woff2`), `Inter-cyrillic.woff2` (`71d5ee93cc1e9f1d.woff2`) and
`Inter-greek.woff2` (`1be3448e292fbf05.woff2`); JetBrains Mono 2.211 (SIL OFL 1.1, no Reserved
Font Name) from `packages/fonts/hosted/jetbrainsmono`: `JetBrainsMono-latin.woff2`
(`18be452724bfdc23.woff2`). Their SHA-256 sums are those in each family's `faces.json` and in
`tools/web-notices/font-provenance.json`; each family's `OFL.txt` is beside them as
`Inter-OFL.txt` and `JetBrainsMono-OFL.txt`.

## Web shell editor tiles

`apps/web/src/icons.ts` draws each editor as a white glyph on a rounded square in that editor's colour. The glyphs are not upstream artwork:

- Docs, Sheets, Slides and HTML: Lucide `file-text`, `sheet`, `presentation` and `code-xml` (ISC), vendored in `apps/web/src/vendor/lucide/` with their license, which ships in `licenses/`.
- Design and Website & App: Lucide `palette` and `app-window` (ISC), vendored the same way.
- Music: Lucide `music` (ISC, lucide-static 1.41.0), vendored the same way.
- SVG: Lucide `pen-tool` (ISC, lucide 1.53.0), vendored the same way.
- Video: Lucide `clapperboard` (ISC, lucide 1.53.0), vendored the same way.
- Batch convert's Home card: Lucide `files` (ISC, lucide 1.53.0), vendored the same way.
- The DjVu & XPS and CAD drawing viewers' tiles: Lucide `book-copy` and `drafting-compass` (ISC, lucide 1.53.0), vendored the same way.
- The tab's speaker while a document plays: Lucide `volume-2` (ISC, lucide 1.53.0), vendored the same way.
- The style pages' table-of-contents button: Lucide `list` (ISC, lucide 1.53.0), vendored the same way.
- The Install dialog's offline marks: Lucide `check` and `cloud-check` (ISC, lucide 1.53.0), vendored the same way.
- The image editor's tool, layer, head and menu icons: 53 Lucide icons (ISC, lucide 1.53.0), vendored in `packages/image-editor/src/vendor/lucide/` with their license.
- The SVG editor's tool, panel and menu icons: Lucide icons (ISC, lucide 1.53.0; `shapes` for Basic shapes added 2026-12-04), vendored in `apps/svg/src/vendor/lucide/` with their license.
- The desktop window's own buttons (Minimize, Maximize, Restore): Lucide `minus`, `square` and `copy` (ISC, lucide 1.53.0), vendored the same way.
- The top bar's Settings button: Lucide `settings` (ISC, lucide 1.53.0), vendored the same way.
- The agent dock's tabs and its Annotate button: Lucide `key-round` and `bot` (ISC, lucide 0.554.0) and `square-pen` (ISC, lucide 1.53.0), vendored the same way.
- The Background music dialog's upload button: Lucide `upload` (ISC, lucide 1.53.0), vendored in `packages/artboard/src/vendor/lucide/` with its license.
- Markdown: the Markdown mark by Dustin Curtis (CC0 1.0, public domain).
- PDF: the letters P, D and F converted to outlines from the bundled Poppins Bold (SIL OFL 1.1); the font's license ships with the fonts.

Shell toolbar glyphs (including the language picker's `languages`) and the arrows on Home's format bubbles (`arrow-left-right`, `arrow-up-right`) are vendored Lucide icons (ISC) as above, plus the GitHub mark (`mark-github-16`) from @primer/octicons 19.15.0 (MIT, `apps/web/src/vendor/octicons/`), used only to link to this project's repository.

## Help site format icons

`apps/styles-site/src/help/lib/format-icon-data.ts` is generated by
`apps/styles-site/scripts/make-icon-data.mjs` (docs/spec/help-site.md, Icons):

- `GLYPHS`: Lucide icons (ISC, from `node_modules/lucide`, the version named in the file's
  header): the format categories' and app tiles' glyphs and every `glyph` a Help page
  names, as the icons' unchanged SVG elements. Lucide's license ships in `licenses/` with the
  vendored Lucide icons above.
- `LETTERS`: the outlines of A-Z and 0-9 of Barlow Semi Condensed Bold (SIL OFL 1.1, the font
  site's `packages/fonts/hosted/barlowsemicondensed`), coordinates rounded to whole font
  units, drawn as paths so the format icons' labels need no font. The font's license is in
  that folder.

## Modified by GladOffice: font identities

Only naming/CFF identity fields changed; original glyphs, copyright and license records are preserved.

On the rename to GladOffice (2026-10-15) the ten files below and the PDF editor's
`RareHan.ttf.gz` were renamed to GladOffice: the ten file names, the `@font-face` families,
and inside each font the former brand in every `name` record (family, full, PostScript
and unique names) and the CFF font name, replaced by "GladOffice" with fontTools 4.63 (`TTFont(...)`, edit the records, `save` in the same
flavour; `RareHan.ttf` is gunzipped first and gzipped again at level 9). No other table
changed: a table-by-table comparison found every table except `name`, `CFF ` (font name
only) and `head` (timestamps) byte-identical and every outline the same. The derived
fonts never carry an upstream family or Reserved Font Name.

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

## Bundled metric-compatible faces as WOFF2 (2026-11-10)

Owner decision, 2026-11-10: browsers draw the bundled Carlito GO, Caladea and Liberation
Sans, Serif and Mono faces from WOFF2 files (docs/spec/fonts.md, Bundled
metric-compatible faces). Each `.woff2` beside a `.ttf` in `packages/ui/src/fonts/` (where
the Caladea and Liberation files moved from `apps/docs/src/renderer/fonts/` on 2026-11-12,
unchanged) is that TrueType file encoded by
`node packages/fonts/tools/woff2.mjs` (woff2-encoder 2.0.0, MIT: Google's WOFF2 encoder
with Brotli). The encoding is lossless: every glyph outline and advance, the line metrics
and every table except `glyf`, `loca` and `head` (re-encoded by WOFF2; `head` differs only
in its checksum adjustment and the lossless-conversion flag) are identical after
decoding, checked by `packages/fonts/tests/bundled-woff2.test.ts`. The encoder drops
Caladea's `DSIG` digital signature, which a re-encoded file can no longer satisfy. No
WOFF metadata block is written. Under the
[OFL FAQ, 2.2 and 2.2.1](https://openfontlicense.org/ofl-faq/) a WOFF2 file whose font
data is unchanged except for WOFF compression is not a Modified Version, so Liberation
(Reserved Font Name "Liberation") keeps its name; Carlito GO is already a renamed Modified
Version (above and `apps/docs/src/renderer/fonts/README.md`); Caladea is Apache-2.0 and
this file records the change. The TrueType files stay, unchanged, for the PDF exports.
`tools/web-notices/font-provenance.json` binds each WOFF2 file's SHA-256 to the same
license records as its TrueType file.

| Face                       | TrueType bytes |                 WOFF2 bytes |
| -------------------------- | -------------: | --------------------------: |
| Carlito-Bold               |        686,240 |                     198,324 |
| Carlito-BoldItalic         |        812,344 |                     206,892 |
| Carlito-Italic             |        619,052 |                     202,256 |
| Carlito-Regular            |        631,712 |                     190,616 |
| Caladea-Bold               |         58,892 |                      18,388 |
| Caladea-BoldItalic         |         61,828 |                      19,368 |
| Caladea-Italic             |         61,860 |                      19,644 |
| Caladea-Regular            |         58,964 |                      18,848 |
| LiberationMono-Bold        |        307,996 |                     123,176 |
| LiberationMono-BoldItalic  |        284,068 |                     117,112 |
| LiberationMono-Italic      |        281,536 |                     114,788 |
| LiberationMono-Regular     |        319,508 |                     126,008 |
| LiberationSans-Bold        |        414,456 |                     148,296 |
| LiberationSans-BoldItalic  |        408,996 |                     151,052 |
| LiberationSans-Italic      |        415,816 |                     153,304 |
| LiberationSans-Regular     |        410,712 |                     146,892 |
| LiberationSerif-Bold       |        370,096 |                     140,992 |
| LiberationSerif-BoldItalic |        376,772 |                     147,368 |
| LiberationSerif-Italic     |        375,632 |                     147,536 |
| LiberationSerif-Regular    |        393,576 |                     146,548 |
| **All 20**                 |  **7,350,056** | **2,537,408** (65.5 % less) |

The gladoffice CLI package (agent Alpha pack, 2026-11-18) ships only these WOFF2 files for
its Word and Excel to PDF pages (`packages/cli/dist/office-files/`); when the PDF writer
asks for a `.ttf`, the CLI decodes the WOFF2 back to TrueType in memory
(`@gladoffice/fonts/woff2`) and nothing is written to disk. The decoded file is the same
font data (the lossless encoding above), so no further change is made; the OFL text ships
as `office-fonts-LICENSE.txt` and Caladea's licence as `LICENSE`.

## Self-hosted design fonts

`packages/fonts/hosted/` holds unmodified WOFF2 files of 356 Google Fonts families (SIL
Open Font License 1.1 or Apache-2.0), downloaded once by
`packages/templates/tools/fonts/fetch.mjs`. Each family directory keeps the license file
Google ships with it; `manifest.json` and `<family>/faces.json` record every file with its
unicode-range and sha256. Files are renamed after their content hash; their contents are
not changed.

On 2026-10-15, the fetcher replaced the 52 static CJK families' legacy whole WOFF2
files with Google's own modern-browser unicode-range slices: 71 files became
7,714. No local subsetting, hinting changes, OpenType edits or font renaming was
performed. Every downloaded file is copied byte-for-byte and content-addressed;
all 52 license files are unchanged. Reproduce the selected refresh with
`node packages/templates/tools/fonts/fetch.mjs --whole` on the pre-refresh manifest,
or `--family "Ma Shan Zheng"` (repeatable) afterward. Node 24.21.0 was used; the
fetcher pins its browser user agent, and the manifests record the downloaded hashes.

Reserved Font Names declared in those families' license preambles:

- IBM Plex Sans JP and IBM Plex Sans KR reserve **Plex**.
- Nanum Brush Script, Nanum Gothic, Nanum Gothic Coding, Nanum Myeongjo and Nanum
  Pen Script reserve **Nanum, Naver Nanum, NanumGothic, Naver NanumGothic,
  NanumMyeongjo, Naver NanumMyeongjo, NanumBrush, Naver NanumBrush, NanumPen,
  Naver NanumPen**.

- Virgil (from github.com/excalidraw/virgil, not Google) reserves **Virgil**; its WOFF2
  is served unchanged under that name.

The other 45 preambles declare no Reserved Font Name ("all rights reserved" in
Gothic A1 is a copyright notice, not an RFN declaration). The
[OFL FAQ, sections 2.6–2.8](https://openfontlicense.org/ofl-faq/) treats webfont
subsetting as modification; this change redistributes Google's existing slices
without modifying them or their names. Any future local modifications must revisit
the RFN requirements with the owner. The upstream coverage differences are described
in `docs/spec/fonts.md`.

On 2026-10-22, the same fetcher added 20 Google families for website templates (Alegreya
SC, Alegreya Sans, Anybody, Archivo Narrow, B612, B612 Mono, Besley, Bevan, Cardo, Chivo
Mono, Cormorant SC, Cormorant Unicase, Cutive Mono, Fragment Mono, League Gothic,
Michroma, Sorts Mill Goudy, Spline Sans, Spline Sans Mono and Syncopate; Syncopate is
Apache-2.0, the others OFL-1.1) and refreshed 48 hosted families to keep their italic
files and more variable axes (`wdth`, and `opsz`, `SOFT`, `WONK` for five families). The
files are again Google's own, byte-for-byte; none of the new license preambles declares a
Reserved Font Name. Recursive, added at the same time, was removed on 2026-11-01 when no
template used it.

RTL PDF export reuses these faces without changing the stored assets. Shaping uses
the existing MIT `@pdf-lib/fontkit` 1.1.1 and `bidi-js` 1.1.0; font subsetting keeps
the existing `harfbuzzjs` 1.5.0. Their licenses are included by the browser notice
generator (`tools/web-notices/`, including HarfBuzz's native COPYING). The RTL unit
tests read the existing Noto Sans Arabic, Heebo and Cairo files directly; no new runtime
downloads are added. The CLI's npm package (`packages/cli/build.mjs`) copies the hosted
WOFF2 slices of Heebo, Noto Sans Arabic, Noto Naskh Arabic, Noto Sans Devanagari, Noto
Sans Thai, Noto Sans SC, Noto Sans KR and Source Serif 4 unchanged into
`pdf-fonts/<slug>/`, each with its OFL.txt; Source Serif 4's OFL.txt is replaced by the
complete text with Adobe's copyright line and Reserved Font Name
(`packages/cli/licenses/sourceserif4-OFL.txt`).

## STIX Two Math (the math font)

`packages/fonts/hosted/stixtwomath/094191335def3f04.woff2` is STIX Two Math 2.13 b171,
unmodified: `fonts/static_otf_woff2/STIXTwoMath-Regular.woff2` of
[stipub/stixfonts](https://github.com/stipub/stixfonts) release `v2.13b171` (commit
`744a22a4dd626cd14d75728aef34fc8ad7c85db0`, the latest release on 2026-11-03), copied
byte for byte and named after its content hash. Equations draw in it where the device has
no Cambria Math (`docs/spec/fonts.md`, The math font). It is not subset or sliced, so its
`MATH` table, glyph variants and `ssty` feature stay whole.

- `STIXTwoMath-Regular.woff2` (551,908 bytes):
  `094191335def3f0452c81ec0713cfc2f29bb6af8cecbf79b60881fbf2db97562`
- [OFL.txt](https://raw.githubusercontent.com/stipub/stixfonts/v2.13b171/OFL.txt) (beside
  the font, unchanged): `0c8825913b60d858aacdb33c4ca6660a7d64b0d6464702efbb19313f5765861a`

The licence is SIL OFL 1.1 with the Reserved Font Name "TM Math"; the font keeps its own
name, STIX Two Math, and STIX Fonts is a trademark of the IEEE (named in `OFL.txt`).

## Locally sliced Xiaolai fonts

Owner request, 2026-10-15. Source: [lxgw/kose-font, v3.126](https://github.com/lxgw/kose-font/releases/tag/v3.126)
(the latest release checked on that date). Downloaded assets and SHA-256:

- `Xiaolai-Regular.ttf`: `e2f68daf0e72777a8cf58bc83de1b98634b251e537ddbfca24b0ae50d1802da2`
- `XiaolaiMono-Regular.ttf`: `802b658db492e02ae5b659f5b56d7d4ef8f77609515bdcc82f462ae912888c33`
- Tag's `OFL.txt`: `0df7e09be4c2c850a48bd8beb9cd64b343aad49cd5d3f6cfb2ad2e3d28a56ca4`

The latest assets replace the old XiaolaiSC-Regular and XiaolaiMonoSC-Regular
filenames. GladOffice displays **Xiaolai SC** and **Xiaolai Mono SC** while retaining
the internal upstream names Xiaolai and Xiaolai Mono. The unmaintained Japanese
variant is not shipped. Copyright 2020–2024 LXGW and 2014 Nozomi Seto; OFL-1.1.
The release's OFL.txt copyright preamble declares no Reserved Font Name.

Modification: locally sliced to unicode-range WOFF2 with FontTools 4.63.0
pyftsubset and Brotli 1.2.0. The Noto Sans SC range table is reused, with extra
ranges preserving all source characters. All layout features, hinting and name
records are retained; this includes vertical substitutions, and kerning where
present. These are modified font files under OFL-1.1. Each hosted directory,
`packages/fonts/hosted/xiaolaisc/` and `xiaolaimonosc/`, carries the unmodified
OFL.txt, and faces.json records every output SHA-256. Reproduction:
`packages/fonts/tools/slice.py packages/fonts/tools/xiaolai.json`, using the venv
and pinned requirements documented in `docs/spec/fonts.md`.

## Locally sliced Simplified Chinese fonts

Owner request, 2026-10-20. All four families are OFL-1.1. The pinned upstream
LICENSE/OFL files were read in full, including their copyright preambles and
Reserved Font Name declarations. Profiles below pin every download (including
license text and release archives) and every extracted source TTF by SHA-256.
Sources stay in the build cache; only WOFF2 slices, face lists and licenses ship.

Modification: FontTools 4.63.0 pyftsubset and Brotli 1.2.0 produce unicode-range
WOFF2 slices using the unchanged Noto Sans SC ranges and extra Unicode blocks.
All source cmap characters, layout features and hinting are preserved. WenKai GB
and Joy Sans replace every localized family, full, unique, PostScript and related
naming record to remove reserved names; copyright, trademark, author and license
records stay intact. Zhuque and Resource Han Rounded retain upstream names.
Every hosted directory carries its original license verbatim. The manifest and
generated third-party notices identify the release, source files, hashes and
modification. `docs/spec/fonts.md` records coverage, slice counts and bytes.
Reproduce each profile with the documented venv and
`python packages/fonts/tools/slice.py packages/fonts/tools/<profile>.json`;
Resource Han Rounded additionally needs the cross-platform `7z` command.

### GladOffice WenKai GB

Source: [lxgw/LxgwWenkaiGB v1.530](https://github.com/lxgw/LxgwWenkaiGB/releases/tag/v1.530). Copyright 2022-2026 LXGW and 2020 The Klee Project Authors. OFL.txt reserves LXGW and four Chinese author aliases. Its additional webfont permission refers other platforms to the author for confirmation; no such permission is assumed here. Both displayed and internal names become **GladOffice WenKai GB**. Full GB edition, regular 400 and medium 500, mainland standard glyph forms.

Profile: `packages/fonts/tools/wenkai-gb.json`. SHA-256:

- [OFL.txt](https://raw.githubusercontent.com/lxgw/LxgwWenkaiGB/v1.530/OFL.txt): `a8aa32c38a3402ba4e40fb6d39c913300dd4a0336290dce5c14e3a2f9308d092`
- `LXGWWenKaiGB-Regular.ttf`: `5561d48097d92e5ab99fe7b1459d381bbcdff533bfc479207b089c6860c3990e`
- `LXGWWenKaiGB-Medium.ttf`: `6d30174e433f33c582f6dc2e221aea0d53ca70f2f6ee12929bb60577bb24cc73`

### GladOffice Joy Sans

Source: [atelier-anchor/smiley-sans v2.0.1](https://github.com/atelier-anchor/smiley-sans/releases/tag/v2.0.1). Copyright 2022-2024 atelierAnchor. LICENSE reserves Smiley and the Chinese family name. Both displayed and internal names become **GladOffice Joy Sans**. The single 400 face retains its intrinsic oblique outlines; it is not artificially straightened.

Profile: `packages/fonts/tools/joy-sans.json`. SHA-256:

- [LICENSE](https://raw.githubusercontent.com/atelier-anchor/smiley-sans/v2.0.1/LICENSE): `9401f4050f1b66c26b6ccdc8b0e14a3c1cc37aac122eda84386f25854a9bec72`
- Release archive `smiley-sans-v2.0.1.zip`: `299c0be6c960ae37361762eca76f7d0cd516615435bb96c0d4b98a1e70178a07`
- `SmileySans-Oblique.ttf`: `b447d7e781f08bc95c4c9f23ba71ed2b8ebb639aa7184485c71c4ca5afcd25c4`

### Zhuque Fangsong

Source: [TrionesType/zhuque v0.212](https://github.com/TrionesType/zhuque/releases/tag/v0.212). Copyright 2023 Zhejiang JadeFoci Techonology Co. LTD (upstream spelling). LICENSE.txt has no Reserved Font Name declaration. Displayed as **Zhuque Fangsong**, 400; the internal technical-preview name stays intact. v0.212 is the latest prerelease; upstream has no stable release.

Profile: `packages/fonts/tools/zhuque-fangsong.json`. SHA-256:

- [LICENSE.txt](https://raw.githubusercontent.com/TrionesType/zhuque/v0.212/LICENSE.txt): `66cc01ad4df62fca6936431a426104cb32a52ce8da49de9a7d643e02d7659043`
- Release archive `ZhuqueFangsong-v0.212.zip`: `bb8b661a7643d2296a72d9d10530a00949419c4e527fb61783f73c2ba1a8c062`
- `ZhuqueFangsong-Regular.ttf`: `558c62730844fe54ba220146ed62f859d4e2880188d92d985f8921c6e3743bc4`

### Resource Han Rounded CN

Source: [CyanoHao/Resource-Han-Rounded v0.990](https://github.com/CyanoHao/Resource-Han-Rounded/releases/tag/v0.990). Copyright 2018-2019 Cyano Hao and 2014, 2015, 2018 Adobe. LICENSE.txt reserves Source only; Resource Han Rounded is not reserved. **Resource Han Rounded CN** and its internal names are retained, weights 400 and 700. v0.990 is GitHub's latest stable release, using the CN region subset rather than the full SC face or the v1.910 CFF2 variable prerelease.

Profile: `packages/fonts/tools/resource-han-rounded.json`. SHA-256:

- [LICENSE.txt](https://raw.githubusercontent.com/CyanoHao/Resource-Han-Rounded/v0.990/LICENSE.txt): `7abe5f490780cd2fd5a67502b993e244ef87d631fb7b98244e9819ff590da4af`
- Release archive `RHR-CN-0.990.7z`: `e7005f7b4a7a0b8352d32c4a1358ff47564eb73be7fdb2db00d9f792755e9dc7`
- `ResourceHanRoundedCN-Regular.ttf`: `1c5c623f008eabef10c45135a48b01b46311f9369c28857355872cfe05f48dc0`
- `ResourceHanRoundedCN-Bold.ttf`: `f713907a21a10701cd68a7ce3e345ccdce46c789e1809d65ace54e095d7107c3`

### Fusion Pixel 12px

Owner decision, 2026-11-19: the pixel Chinese face for pixel-style templates, on the second font site (`packages/fonts/hosted/font1-fusionpixel12px/`). Source: [TakWolf/fusion-pixel-font 2026.11.10](https://github.com/TakWolf/fusion-pixel-font/releases/tag/2026.11.10), the latest release. Copyright (c) 2022 TakWolf. OFL-1.1; LICENSE-OFL declares no Reserved Font Name. Only the 12px proportional Simplified Chinese build (`zh_hans`) is hosted, displayed as **Fusion Pixel 12px**, 400; its internal names (`Fusion Pixel 12px Prop zh-Hans`) stay intact. The font is built from Ark Pixel (copyright 2021 TakWolf, OFL-1.1), Cubic 11 (OFL-1.1, carrying the notices of JF Dot M+H 12, copyright 2005 M+ FONTS PROJECT, and of M+ BITMAP FONTS, copyright 2002-2004 COZ) and Galmuri (copyright 2019-2025 Lee Minseo, OFL-1.1); none declares a Reserved Font Name. Their licences, from the release's `LICENSES/` folder, follow LICENSE-OFL verbatim in the shipped LICENSE-OFL, each after a line `=== <archive path> ===` (`bundledLicenses`, `docs/spec/fonts.md`, The pixel Chinese family). Modification: unicode-range WOFF2 slicing as for the families above; all source characters, layout features, hinting and name records are retained.

Profile: `packages/fonts/tools/fusion-pixel.json`. SHA-256:

- [LICENSE-OFL](https://raw.githubusercontent.com/TakWolf/fusion-pixel-font/2026.11.10/LICENSE-OFL): `bc518cf64b8032c07690f33cc270c35c179255a6ac8efa7c165ebae7e8f76a63` (the same bytes as the release's `OFL.txt`)
- Release archive `fusion-pixel-font-12px-proportional-ttf-v2026.11.10.zip`: `aa6b4da3f80d95af45f41d74b37db0fa3a832d7f428adeb7234b4758d50bbae9` (GitHub's published digest agrees)
- `fusion-pixel-12px-proportional-zh_hans.ttf`: `7e93fedda2c55bb37badb2262aaf43b08e3cb5976a0e3de2d90986ce59fe902e`
- `LICENSES/ark-pixel/OFL.txt`: `3ab41567e68e3988ba1ef16dd2644eca95ca5648ea12e7d46e6287fc0bbe5aee`
- `LICENSES/cubic-11/OFL.txt`: `2b6e5938e5cffa0b9e183bd05f8c363e174e7ebed1a0556e2855fd1707fa2188`
- `LICENSES/galmuri/LICENSE.txt`: `86a3ee9495f942f0243f18c103da9faca27adb88142613edb8bb852e56c892c1`

## Ten open families (2027-01-01)

Decision 2027-01-01; `docs/spec/fonts.md`, Ten families for the picker. All are under OFL-1.1,
none declares a Reserved Font Name, and all keep their upstream names. "Google" and "TikTok"
appear only as parts of the names of these fonts: GladOffice has no link with either company.

### From Google Fonts

WOFF2 files served by Google, byte for byte, through `packages/templates/tools/fonts/fetch.mjs`
(google/fonts at `d50d12f162efc7bde4ce60f64b03949c56c9f317`). `OFL.txt` is in each folder.

- **Google Sans** (v77): Copyright 2025 The Google Sans Project Authors. Its Arabic subset is not hosted; subsets without letters are left out here and in the next two.
- **Google Sans Flex** (v28): Copyright 2015 The Google Sans Flex Authors.
- **Google Sans Code** (v22): Copyright 2025 The Google Sans Code Project Authors.
- **TikTok Sans** (v8): Copyright 2024 TikTok Inc.
- **Geist Pixel** (v1): Copyright 2026 The Geist Project Authors.
- **Redaction** (v1): Copyright 2019 The Redaction Project Authors.
- **Firjar** (v1): Copyright 2025 The Firjar Project Authors.

### Allo

Source: [joshpuckett/allo v1.2.5](https://github.com/joshpuckett/allo/releases/tag/v1.2.5). Copyright 2026 Josh Puckett and (c) 2016 The Inter Project Authors. Modification: the optical size axis pinned to its default (14), then unicode-range WOFF2 slices made with FontTools 4.63.0; the weight and `ROND` axes, layout features, hinting and names are retained.

Profile: `packages/fonts/tools/allo.json`. SHA-256:

- [OFL.txt](https://raw.githubusercontent.com/joshpuckett/allo/v1.2.5/OFL.txt): `abd0d6f604be7d1471efaa0bf89bca030d4a666437bfb507b85974d127902690`
- Release archive `Allo-1.2.5.zip`: `301c3bb758b13d5c4f1031a8f41642d2cd3132ec10540f6df68cc80afa5eb5a5`
- `AlloVariable.ttf`: `57288cb3d84ea5646abbe4b0402baa81bfab62f83b41dfd9819e0b8b4746bb0e`

### Geist Serif

Source: [vercel/geist-font v1.10.0](https://github.com/vercel/geist-font/releases/tag/v1.10.0). Copyright 2026 The Geist Project Authors. Modification: unicode-range WOFF2 slices; the `ELSH` axis, layout features, hinting and names are retained.

Profile: `packages/fonts/tools/geist-serif.json`. SHA-256:

- [OFL.txt](https://raw.githubusercontent.com/vercel/geist-font/v1.10.0/OFL.txt): `021caa749f89fecd7c2e40a50499de29e84d2bc19251659b47d499c2fbfffc17`
- Release archive `geist-font-v1.10.0.zip`: `d1d0044f445342e257e83689207d38c0ebb027906b37f353d31ffb773af13232`
- `GeistSerif[ELSH].ttf`: `fd2039ee75e966b3672dd61fa75dcc5395b3c7c296c1dbb1863ddcdfcafaf91b`

### Maple Mono

Source: [subframe7536/maple-font v8.1](https://github.com/subframe7536/maple-font/releases/tag/v8.1), the variable edition without Chinese. Copyright 2022 The Maple Mono Project Authors. Modification: unicode-range WOFF2 slices; the weight axis, layout features (code ligatures among them), hinting and names are retained.

Profile: `packages/fonts/tools/maple-mono.json`. SHA-256:

- [OFL.txt](https://raw.githubusercontent.com/subframe7536/maple-font/v8.1/OFL.txt): `eb2d28d2e565a0757e3d64e34ebb452e75a0cad87c0ab3faf4e08ba7596de902`
- Release archive `MapleMono-VF.zip`: `e9c35334e5e68894d26331794df29c8e80cd57b939e47b7a6507916094eb3624`
- `MapleMono[wght].ttf`: `cf0b700838ab26b2d17f43c5bb1289f7618912282f87ef4682c2d3923201e61a`
- `MapleMono-Italic[wght].ttf`: `c7e9ae3aa097db74692c583a48f0d3d35ffb282e9b7bafe131a75c56cde6579c`

## Design templates

`packages/templates/` (templates, artwork under `assets/img` with its provenance in
`assets/manifest.json`) is GladOffice code and artwork (Apache-2.0). Five code-art sources in `assets/src`
received comment-only edits during import.

### Style pictures (image library)

The 2,549 style pictures (2026-10-20; `packages/templates/IMAGES.md`, Style pictures) are
copied unchanged from byeskills (same owner), where they were generated for the visual
style catalogue by Codex and Dot and reviewed one by one: the full pictures
(`assets/img/<style>--<theme>.webp`, 1200×800), their thumbnails (`assets/img/thumb/`,
600×400) and the SVG sources of the two drawn in code (`assets/src/geo-abstract--*.svg`).
Licence CC0-1.0, recorded per picture in `assets/manifest.json` with its generator and
prompt. Source: the stylepick stimuli manifest (`packages/stylepick/stimuli/manifest.json`,
version of commit a1d788958), which gives each picture's bytes and SHA-256; the import
tool (`tools/images/import-style-pictures.mjs`) checked every file against it.

The 30 style pictures of Dot's package STYLES14-P (2026-12-02: a still life and a landscape for
each of the thirteen styles added that day, and a person picture for four of them) were
generated for GladOffice by Dot with its own image tool (`image_gen`, model not reported), from
the package's text prompts only: no reference picture, stock photo or third-party asset. They
are copied unchanged, byte for byte, as `assets/img/img2-<style>--<theme>.webp` with their
thumbnails. Licence CC0-1.0, recorded per picture in `assets/manifest.json` with its generator
and prompt. Source: the delivery zip, checked against its SHA256SUMS and the package's
validator (0 errors); its rows, measured here, are in the stimuli manifest.

The 19 style pictures of Dot's package STYLES8P (2026-12-30: a still life and a landscape for each
of the eight styles added that day, and a person picture for three of them) were generated for
GladOffice by Dot with OpenAI's built-in image tool (`image_gen`, model not reported), prompted by
GPT-6.2 Astra max, from the package's text prompts only: no reference picture, stock photo or
third-party asset. They are copied unchanged, byte for byte, as
`assets/img/img2-<style>--<theme>.webp` with their thumbnails. Licence CC0-1.0, recorded per
picture in `assets/manifest.json` with its generator and prompt. Source: the delivery, checked
against its SHA256SUMS; its rows, measured here, are in the stimuli manifest.

Four pictures of the wedding film g44041 (2027-01-01) are smaller WebP files of pictures the
library already had, so that the film keeps under its size limit: `img2-g44041-olive-grove`,
`-garden-arch`, `-ribbon-and-rings` and `-courtyard-table`. Each keeps its source's author,
prompt and licence (CC0-1.0) and names it as `derivedFrom` in `assets/manifest.json`.

### Typical pictures (image library)

The 492 typical pictures of Dot's package PX1 (2026-11-18; `packages/templates/IMAGES.md`,
Typical pictures) were generated for GladOffice by Dot with its own image tool
(`image_gen`, model not reported), from text prompts only: no reference picture, stock
photo or third-party asset. They are copied unchanged, byte for byte, as
`assets/img/img1-typical-<id>.webp`. Licence CC0-1.0, recorded per picture in
`assets/manifest.json` with its generator, prompt and `pack: PX1`. Source: the 11 PX1
delivery zips (B01 to B03 in their r2 version), each checked against the delivery's
SHA-256 list and every picture against its sidecar's SHA-256 by the import tool
(`tools/images/import-typical-pictures.mjs`). Of the 497 delivered, 5 were left out after
the visual review (two hand or arm defects, one reflection that reads as letters, one
pasted-looking surface, one headset that copies a known product).

The 415 typical pictures of Dot's package PX2 (2026-11-18) were made and are recorded the same
way (`pack: PX2`), from the 10 PX2 delivery zips, each checked against the delivery's SHA-256
list. Of the 421 delivered, 6 were left out after the visual review (two generator sparkle
marks in a corner, a shadow falling the wrong way, ghost smudges on an abstract field, a
"kraft paper" that reads as felt, an injera that reads as perforated mesh).

The 507 typical pictures of Dot's package PX3 (2026-11-18, imported 2026-11-19 on picture
site 2) were made and are recorded the same way (`pack: PX3`), from the 11 PX3 delivery zips,
each checked against the delivery's SHA-256 list. Of the 511 delivered, 4 were left out after
the visual review (headphones with a glitched ear cushion, a surfboard with a faded
pseudo-logo, a typewriter seen from behind that could not work, a spiral staircase with
broken geometry). Two descriptions were corrected before the import: dish-051 shows four
chicken thighs, not three; family-life-001 shows a grandfather and his granddaughter.
The four left out came back redrawn in Dot's package R5 (2026-11-20; `pack: R5`, same ids,
checked against the delivery's SHA-256 list, looked at full size and in Firefox and WebKit),
so all 511 PX3 pictures are in the library.

The 242 typical pictures of Dot's package PX4 (2026-11-23, imported 2026-11-24 on picture
site 2) were made and are recorded the same way (`pack: PX4`), from the 10 PX4 delivery zips,
each checked against the delivery's SHA-256 list. Of the 249 delivered, 7 were left out after
the visual review (a dolphin's splash in the wrong place, dolphins with side-on fins on bodies
seen from above, a helicopter with mismatched landing skids, a mirror reflection that does
not match the man, a phone and a drone that copy known products, two right hands).
The seven came back redrawn in Dot's package TR18 (part PX4-FIX, 2026-11-24; same ids,
`pack: PX4`, local pack `img-20261124px4fix-01.tar`), each checked against the delivery's
SHA-256 list and looked at full size, so all 249 PX4 pictures are in the library.

The 526 typical pictures of Dot's package PX5 (2026-11-29, imported the same day on picture
site 2) were made and are recorded the same way (`pack: PX5`), from the 14 PX5 batch zips,
each checked against Dot's report and the SHA-256 list inside it. Of the 547 delivered, 21 were
left out after the visual review (vans, cars, a water bottle and a headset that copy known
products, pasted flat planes and an outpaint seam, a missing arm, a mirror that shows the backs
of the people facing it, an impossible flight deck and road, a mandolin held back to front,
brand-like marks on shoes, a drum head and a life vest, a number plate, a busy text side).

The 1,313 typical pictures of Dot's package PX6 (2026-11-29, imported the same day on picture
site 2) were made and are recorded the same way (`pack: PX6`), from the 33 PX6 batch zips,
each checked against Dot's report and the SHA-256 list inside it. Of the 1,339 delivered, 26
were left out after the visual review (cars, a jeep, a coach and laptops that copy known
products or are not the subject, a swoosh-like shoe mark, malformed bodies and animal limbs,
a chessboard, Go board, crab, erhu, dishwasher, water wheel and welding mask that could not
exist, a pasted panel, artificial-looking bacteria, an eclipse that reads as a day moon, a
massage that does not read as one).

The 47 PX5 and PX6 pictures left out came back redrawn in Dot's package PXR1 (2026-11-29; same
ids, `pack: PXR1`, local pack `img-20261129pxr1-01.tar`), checked against the delivery's SHA-256
list and looked at full size against each original reason: 43 are in the library; 4 were left
out again (a dishwasher and an erhu that still could not work, an SUV that copies a known front,
a busy text side).

The 2,554 typical pictures of Dot's package PX7 (2026-11-30, imported the same day on picture
site 2) were made and are recorded the same way (`pack: PX7`; 2,556 photographs and 74
illustrations were delivered in 66 batch zips, and 3 redraws in PX7-R, each checked against its
in-zip SHA256SUMS and the SHA-256 list of Dot's PX7-REPORT and looked at on contact sheets and
full-size crops). Of the 2,633 delivered, 79 were left out (a
calm text area that is a pasted flat block, an invented face that repeats inside its batch, a
lizard with a fifth foot, a dartboard that is an archery target, a mirror-reversed microscope,
forearms with different sleeves, a smart-speaker design that copies a known one, religious
dress and a biblical-style scene, a wedding that does not read as one, one corner sparkle). Of the 4 pictures
PXR1 left out twice, 3 came back in PX7-R and are in the library; the erhu was abandoned.

The 79 PX7 pictures left out came back redrawn in Dot's package PX7RW (2026-11-30; same ids, `pack:
PX7RW`, local pack `img-20261130px7i-01.tar`), checked against the delivery's SHA-256 list and each
looked at against its own rejection reason (a calm text area that now continues the scene, a face
clearly different from the kept pictures, a correct anatomy, object or subject): all 79 are in the
library.

Dot generated the 31 native-alpha pictures in PX-C01 (2026-12-01) for GladOffice
with OpenAI's built-in image generator and dedicated them to CC0-1.0. All 8 photos
and 23 illustrations passed the light- and dark-background review. The PNGs were
encoded as WebP on picture site 2, keeping their canvas dimensions and alpha.
`assets/manifest.json` records each exact prompt, generator, alpha note and brief tags.

Dot's 2026-12-01 PX-C02, PX-C03 and PX-C04 deliveries added 33, 31 and 31
native-alpha cut-outs respectively, generated for GladOffice with OpenAI's built-in
image generator and dedicated to CC0-1.0. The img2 WebPs retain the source canvas
and alpha. PX-C03-019 was omitted because its clear tumbler retained a pale matte.

Dot's 2026-12-02 and 2026-12-03 PX-D01 to PX-D28 deliveries added 88, 94, 92, 100, 102, 101, 103, 97,
100, 99, 99, 97, 106, 101, 106, 101, 105, 96, 104, 98, 102, 102, 94, 97, 102, 103, 107 and 102 native-alpha cut-outs, and the PX-CR1 redo replaced the omitted PX-C03-019 with a clear tumbler that
shows the page through the glass, all generated for GladOffice with OpenAI's built-in image
generator and dedicated to CC0-1.0. Each manifest record keeps the sidecar's `medium`
(three labels were corrected after looking at the pictures: PX-D01-067, 070 and 076 are
photographs) and the subject tags of its brief. The img2 WebPs retain the source canvas
and alpha. PX-D02-050 and PX-D05-093 were omitted because their WebPs stayed over the
400,000-byte limit at the lowest quality step, and PX-D13-058 and PX-D13-063 because the
glass jar and the vacuum bag kept a blotchy white haze that shows as a grey cloud on a dark ground.
PX-D14-024, PX-D14-083, PX-D18-009, PX-D18-060, PX-D20-019, PX-D20-022, PX-D20-026,
PX-D20-027, PX-D26-104 and PX-D27-048 were omitted for the same haze in a glass jar, a
glass, a printer hood, a pump bottle, a blister shell, an amber bottle, a gel pad cover, a
clear cap, a water bottle and a recovery cone.

Dot's 2026-12-04 PX-E01 to PX-E16 and PX-E18 deliveries (wave 1 and 2 of the asset gap plan) added 90, 99, 80, 106, 104, 95,
97, 97, 80, 100, 99, 100, 110, 102, 106, 109 and 103 native-alpha cut-outs, generated for GladOffice with OpenAI's built-in
image generator and dedicated to CC0-1.0. Each manifest record keeps the sidecar's `medium`
and the sidecar's tags (the PX-E briefs ask Dot to keep the suggested tags that are visible and add the
missing ones; the meta tags of the brief are not kept). The img2 WebPs retain the source canvas
and alpha. PX-E02-001, PX-E06-071, PX-E11-065, PX-E16-019, PX-E18-025, PX-E18-040, PX-E18-042,
PX-E18-044, PX-E18-045, PX-E18-052 and PX-E18-056 were omitted because the glass of a light bulb, the
windshield of a three-wheeler taxi, the walls of a glass storage jar, a glass bowl, two wine bottles, a frosted pump bottle,
three frosted dropper bottles, a frosted serum bottle, a cosmetic jar, a honey jar and three sample jars kept a baked white haze that shows as a grey cloud or
a milky band on a dark ground. PX-E15-059 and PX-E15-060 are not in Dot's partial PX-E15 delivery (106 of 108).
Dot's 2026-12-05 PX-E19 to PX-E30 deliveries (wave 3 of the asset gap plan) added 100, 99, 108, 99, 110, 98, 102,
98, 93, 90, 90 and 90 native-alpha cut-outs, generated for GladOffice with OpenAI's built-in
image generator and dedicated to CC0-1.0. Each manifest record keeps the sidecar's `medium`
and the sidecar's tags (the PX-E briefs ask Dot to keep the suggested tags that are visible and add the
missing ones; the meta tags of the brief are not kept). The img2 WebPs retain the source canvas
and alpha. PX-E20-089, PX-E22-005, PX-E22-010, PX-E22-049, PX-E26-065 and PX-E27-020 were omitted
because the glass lid of a cold frame, the panes of a display cabinet, the two glass shelves of a drinks
trolley, the clear plastic tiles of a magnetic tile house, the gaps between the sprays of a baby's-breath bunch and
a glass pitcher kept a baked white haze that shows as a grey cloud on a dark ground. PX-E26-035 is not in Dot's
partial PX-E26 delivery (99 of 100: the generating tool did not reach the eight petals the brief asks for), and
PX-E29-001 to PX-E29-006 (lion-dance heads and tail, dragon-dance head and body) are not in Dot's partial PX-E29
delivery (90 of 96: Dot excluded them as performance masks and procession costume, outside the owner's
everyday-object limits).

Dot's 2026-12-05 PX-ER1 delivery redid those 13 pictures under their original ids and added 13 native-alpha
cut-outs, generated for GladOffice with OpenAI's built-in image generator and dedicated to CC0-1.0: the six
glass and clear-plastic pictures that were omitted for baked white haze (a cold frame with a glass lid, a
glass display cabinet, a two-tier bar cart with glass shelves, a magnetic tile house, a baby's-breath
bunch and a glass pitcher), three cosmos blooms with eight petals each (PX-E26-035), and the six
PX-E29-001 to PX-E29-006 pictures re-briefed by the owner on 2026-12-05 as handcrafted festival
decorations (a lion head on a stand, a lion head on a shelf, a lion head with an open jaw, a ribbon tail
ornament, a dragon head on a stand and a dragon body on low stands), with no person, hand or procession.
The import measured baked haze on every picture (largest share of pale half-transparent pixels 4.9 percent, on the baby's-breath
bunch; the six omitted pictures had 7.8 to 20.7 percent) and looked at all 13 on a light and a dark ground at
native size. The delivered PNGs carry no metadata chunk; the WebPs are encoded from their pixels, so
no provenance record travels with them.

Dot's 2026-12-05 PX-E17 delivery (wave 2 of the asset gap plan; a partial delivery of 48 of the 110 briefed pictures,
which arrived after the PX-E01 to PX-E16 and PX-E18 import) added 47 native-alpha cut-outs, generated for GladOffice
with OpenAI's built-in image generator and dedicated to CC0-1.0: twelve cakes and tarts, eight sweets and candies,
four pastries, twelve ice creams and frozen desserts, ten sewing machines and notions, and a leather patch. Each
manifest record keeps the sidecar's `medium` and the sidecar's tags (the meta tags of the brief are not kept). The img2
WebPs retain the source canvas and alpha. PX-E17-036 (a glass jar of gummy bears: pale half-transparent pixels over
3.8 percent of the canvas, one blob of 52,448 pixels, a grey cloud in the glass above the sweets on a dark ground) was
omitted because it is over the haze limit (5 percent of the canvas, or a blob of 30,000 pixels). PX-E17-042 (five
caramels in clear twist wraps: 8.0 percent of the canvas, blob of 8,864 pixels) is over the same limit but was
imported in a second, later pack on the owner's decision of 2026-12-06: the pale pixels are the cellophane of the
twist wraps themselves, and on a dark ground the wraps read as clear plastic with no grey cloud. The other 62 PX-E17
ids are not in Dot's delivery and are not imported. The delivered PNGs carry only the image chunks (no C2PA, EXIF, XMP or text chunk); the WebPs are
encoded from their pixels, so no provenance record travels with them.

Dot's 2026-12-06 PX-RD1 delivery (the redo package RD1 of the asset gap plan; a partial delivery of 67 of the 75 briefed
pictures, with four SVG drawings) added 67 native-alpha cut-outs, generated for GladOffice with OpenAI's built-in image
generator and dedicated to CC0-1.0: the eleven pictures omitted for a baked white haze in waves 1 and 2, redone clear
under their original ids (a light bulb, a three-wheeled taxi, a glass jar with a clip lid, a swirled glass bowl, a pair of
wine bottles, a pump bottle, three dropper bottles, a serum bottle, a cosmetic jar, a honey jar and three sample jars),
and 56 of the 62 PX-E17 pictures that the partial PX-E17 delivery of 2026-12-05 did not contain (creamy and cold desserts,
chocolate and brownies, candy, pastry, yarn and knitting, embroidery and needlework, leather and fabric). Each manifest
record keeps the sidecar's `medium` and the sidecar's tags (the meta tags of the brief are not kept). The import measured
baked haze on every picture (largest share of pale half-transparent pixels 3.3 percent of the canvas, largest blob 18,832
pixels, both under the limit of 5 percent and 30,000 pixels) and looked at all 67 on a light and a dark ground at native
size; none was left out. The delivered PNGs carry only the image chunks (no C2PA, EXIF, XMP or text chunk); the WebPs are
encoded from their pixels, so no provenance record travels with them. Eight briefed pictures are not in the delivery and
are not imported: PX-E15-059 and PX-E15-060 (the generating tool refused them), PX-E17-017, PX-E17-022, PX-E17-053,
PX-E17-092 and PX-E17-096 (an approval hold with no retry) and PX-E17-046 (three candidates left a milky lid or headspace
on a dark ground).

Dot's 2026-12-06 PX-RD2 delivery (the redo package RD2 of the asset gap plan; all 8 briefed pictures, no SVG drawing) added
seven native-alpha cut-outs and replaced one, generated for GladOffice with OpenAI's built-in image generator and dedicated
to CC0-1.0: the five pictures that the earlier deliveries lacked and that the owner released on 2026-12-06 (a layered trifle in
a footed glass bowl, a yoghurt parfait glass, a stack of folded crepes with a lemon wedge, a small embroidery hoop with a
stitched leaf wreath and a felt needle case), PX-E17-036 (a glass jar of gummy bears, left out of the PX-E17 import for haze)
and PX-E17-046 (a footed jar of wrapped boiled sweets), both redone with real alpha in the empty glass, and PX-E17-069 (an
affogato in a clear glass), which replaces the picture of the PX-E17 import that showed a faint grey mist in the empty top of
the glass on a dark ground. Each manifest record keeps the sidecar's `medium` and the sidecar's tags (the meta tags of the
brief are not kept). The import measured baked haze on every picture (largest share of pale half-transparent pixels 0.051
percent of the canvas, largest blob 192 pixels, far under the limit of 5 percent and 30,000 pixels) and looked at all 8 on a
light and a dark ground at native size, the clear glass of the five glass pieces included; none was left out. The delivered
PNGs carry only image chunks (one also a background-colour and a chromaticity chunk; no C2PA, EXIF, XMP or text chunk); the
WebPs are encoded from their pixels, so no provenance record travels with them. PX-E15-059 and PX-E15-060 were cancelled by the
owner on 2026-12-06 and are not made.

### Slot pictures (template frames)

The 230 slot pictures of Dot's package TP1 (2026-11-19; `packages/templates/IMAGES.md`,
Slot pictures) were generated for GladOffice by Dot with its own image tool (`image_gen`,
model not reported), from text prompts only: no reference picture, stock photo or
third-party asset (the stand-ins and page renders in the package were for looking at only).
They are copied unchanged, byte for byte, as `assets/img/img2-<template suffix>-<element>.webp`
and replace the stand-in library pictures in their template frames. Licence CC0-1.0,
recorded per picture in `assets/manifest.json` with its generator, prompt and `pack: TP1`.
Source: the 6 TP1 delivery zips (B01 to B03 in their r2 version), each checked against the
delivery's SHA-256 list and every picture against its sidecar's SHA-256 by the import tool
(`tools/images/import-slot-pictures.mjs`). Of the 239 delivered, 9 were left out after the
visual review of each picture and of each template rendered before and after (one wrong
object, two anatomy faults, six that render too small or too pale in their frames); their
frames keep the stand-ins.
Those 9 were redone in Dot's package R6B (2026-11-20, same tool, prompts only, CC0-1.0;
zip and sidecar SHA-256 checked) and are copied unchanged into the same 9 frames, recorded with
`pack: TP1` like the rest.

### STYLES14-T template pictures

The 78 pictures of the 27 coverage templates of Dot's package STYLES14-T (2026-12-02; one website
and one presentation for each of the thirteen styles of that day, and the Honeycomb website
`website-fenwick-apiary-coop-g39826`) were generated for GladOffice by Dot with its own image tool
("OpenAI built-in image generation"), from text prompts only; the high-water cove of the tide deck
is an edit of Dot's own low-water picture. No reference picture, stock photo or third-party
asset. They are copied unchanged, byte for byte, as `assets/img/img2-s14t-<style>-<subject>.webp`.
Licence CC0-1.0, recorded per picture in `assets/manifest.json` with its generator, prompt, author
`GPT 6.2 Astra xhigh` and `pack: STYLES14-T`. Source: the six delivery zips (B01 to B05 and HC1),
each checked against its SHA256SUMS and the kit's verify.mjs, and every picture looked at.

## SVG asset library (apps/svg/library)

The SVG asset library (the `svg-library` release pack, served as `svg/library/` beside the
template files; docs/spec/svg-asset-library.md) is original work drawn for GladOffice by Dot
(GPT-6 Astra xhigh), with the redrawn masters of the cat, the construction worker and the
casual man drawn by Fable 5.2, except the assets of the four set styles below. Nothing else is
traced or copied from a third party. The assets are imported unchanged, byte for byte, by
`tools/svg-assets/import.mjs` into one JSON bundle per category and style
(`bundles/<category>--<style>.json`); the import adds no change to a drawing. Licence CC0-1.0
(owner, 2026-11-17), declared in the library's `index.json` and its translation files.

Dot (GPT-6.2 Astra xhigh) drew the SVG-G series for GladOffice under CC0-1.0.
The G01 through G08 imports added 211 drawings. The SVG-GR1 delivery replaced
15 of those and added 81 previously rejected drawings with revised line weights.
The SVG-GR2 delivery added 23 more previously rejected drawings and replaced 13
earlier library drawings with thinner-line redraws. The SVG-H01 delivery added 40
drawings of the H series, and the SVG-H02v2 through SVG-H07v2 deliveries (line weights
checked by the role of each line) added 254 more. The SVG-H08v2 through SVG-H65v2
deliveries added 2,295 more. The SVG-H66v2 through SVG-H75v2 deliveries added 401 more
and the SVG-H76v2 through SVG-H85v2 deliveries 411 more, all drawn by Duet (Claude Opus
5.5, medium effort) for Dot's briefs. The H66v2 through H75v2 files said only
`"author":"Claude"`, which the import refuses; the author was completed to
`Claude Opus 5.5 medium` from Duet's other packs (the same worker signed the H76v2 through
H85v2 files that way, and an unknown effort is written as medium; decision of 2026-12-03).
That is the only change to those 401 SVGs. The storage the H76v2 through H85v2 files were
saved to had added a C2PA provenance record to every SVG (an `xmlns:c2pa` declaration on the
root and one `<c2pa:manifest>` element inside `<metadata>`); the stock checker refuses it, so
a copy of each delivery without that record was gated and imported. Removing the record is
the only change to those 411 SVGs. The SVG-J01 through SVG-J70 deliveries (waves 1 and 2 of the
asset gap plan, 2026-12-04; Dot, GPT-6.2 Astra xhigh) added 3,116 more; four were not imported
(SVG-J16 symbols-spiral-corner-ornament-mono-line and symbols-double-line-corner-curve-mono-line failed the
padding rule, and SVG-J51 symbols-great-sphinx-mono-line and symbols-easter-island-stone-heads-flat-cut are
missing from the delivery). The SVG-J71 through SVG-J103 deliveries (wave 3 of the
asset gap plan, 2026-12-04; Dot, GPT-6.2 Astra xhigh) added 1,450 more, none rejected. The
SVG-RD1 delivery (the redo package RD1 of the asset gap plan, 2026-12-06; Dot, GPT-6.2 Astra xhigh,
original artwork dedicated to CC0-1.0) redrew those four drawings under their ids and added them, none rejected:
the two corner decorations now span 878 to 897 of the 1,000 units (they spanned about 300) and pass the
padding rule, and the Great Sphinx and Easter Island icons that Dot had left out of SVG-J51 came with it. The
SVG-STYLEPILOT1 delivery (the pilot of the `isometric` and `hand-drawn` styles, 2026-12-04; Dot,
GPT-6.2 Astra xhigh, original artwork dedicated to CC0-1.0) added 16 more, none rejected: eight
isometric drawings, four hand-drawn illustrations and four hand-drawn decorations. The
SVG-STYLES1 delivery (the first full batch of the two styles, 2026-12-06; Dot, GPT-6.2 Astra xhigh,
original artwork dedicated to CC0-1.0) added 239 of its 240 drawings: 119 `isometric` (34 buildings, 48 objects,
16 vehicles, 11 nature blocks and 10 symbols) and 120 `hand-drawn` (40 objects, 30 nature, 30 symbols, 8 animals,
6 buildings and 6 vehicles). `nature-swamp-block-isometric` was not imported: its two dead trees read as
cacti or cross-shaped poles. The library includes 315 drawings from the G series, 3,401 from the H series,
4,570 from the J series (3,116 of waves 1 and 2, 1,450 of wave 3, 4 of the redo RD1), 16 from the style pilot
and 239 from SVG-STYLES1, and preserves the accepted SVGs byte for byte, except for the changes named
above (the pilot's 16 and the 239 of SVG-STYLES1 went in unchanged).

The 394 pixel assets (style `pixel`, the PG1 series drawn as `.px` text grids by Dot,
GPT-6.2 Astra xhigh, under CC0-1.0; sources in `apps/svg/pixel-sources/`) are also pictures
of the template picture library (owner decision, 2026-12-04; `packages/templates/IMAGES.md`,
Pixel pictures): `tools/svg-assets/pixel/raster.mjs` writes each `.px` as
`packages/templates/assets/img/img2-pixel-<id>.png` at its native grid size, a PNG for a
still and a looping APNG of its first moving clip for an animated asset. The pixels are those of the
asset's SVG (checked for every asset by the tests); nothing is redrawn, and the pictures stay
CC0-1.0, recorded per picture in `assets/manifest.json` (`origin: pixel`).

The 16 map outlines of batch MAPS-NE1 (`symbols-map-*-mono-line`: the world, the seven
continents and eight regions; owner decision, 2026-12-03) are generated, not drawn:
`tools/svg-assets/natural-earth.mjs` fills the land polygons of Natural Earth 1:50m Land
(version 4.1.0) into a raster, keeps a continent's land (by Natural Earth 1:110m Geography
Regions, version 5.0.0) or the land inside a region's frame, traces it back to one filled
shape and simplifies it. Natural Earth is in the public domain; the outlines carry no country
border, name or flag, are authored "GladOffice (Natural Earth data)" and are dedicated CC0 1.0
like the rest of the library (`docs/spec/assets-sources.md`, Map data).

Batch SVG-MORE1 (31 December 2026) added 308 drawings, and batch SUBJECTS1 (the same day) 30 with
ready motions, drawn in code (`tools/svg-assets/subjects/`). Claude Opus 5.6 at medium effort drew
all 338 for GladOffice as original work under CC0-1.0, the world map below excepted. That day 30
older drawings got ready motions and `buildings-fuel-station-flat-cut` two more tags; only their
metadata changed.

Batch SVG-GAPS1 (1 January 2027) added 175 drawings of everyday things (office, school, health,
travel, household, workshop, garden). Claude Opus 5.6 at medium effort drew them for GladOffice as
original work under CC0-1.0.

Batch SVG-GAPS2 (1 January 2027) added 173 drawings of tools and industry, laboratory, food,
sport and games, music instruments, festivals and customs, weather and maps. Claude Opus 5.6 at
medium effort drew them for GladOffice as original work under CC0-1.0.

Batch SVG-GAPS3 (1 January 2027) added 192 drawings of clothing, furniture, electronics, school
science, wild animals, plants, everyday activities and business ideas. Claude Opus 5.6 at medium
effort drew them for GladOffice as original work under CC0-1.0; the people show nobody in
particular.

Batch SVG-GAPS4 (1 January 2027) added 240 drawings of space, rocks, history, anatomy, toys, pets,
crafts, stage and film, law and money, emergency and safety, signs without text, bridges and
building types. Claude Opus 5.6 at medium effort drew them for GladOffice as original work under
CC0-1.0.

`symbols-world-map-in-six-colours-flat-cut` (batch SVG-MORE1, 31 December 2026) is the outline
of `symbols-map-world-mono-line`, so Natural Earth's land, thinned and coloured by continent (the
line between Europe and Asia is a rough one along the Urals and the Caucasus). Its author field
names the model that did it and Natural Earth's data; CC0 1.0 like the rest.

The set styles (`humaaans`, `open-peeps`, `kenney-toon`, `kenney-shape`; owner, 2026-11-21) are
drawings from four CC0 1.0 illustration sets, re-cut and rigged for GladOffice by Dot (GPT-6.2
Astra xhigh): Humaaans and Open Peeps by Pablo Stanley (https://www.humaaans.com/,
https://www.openpeeps.com/; Open Peeps also coloured with its official palette), and Toon
Characters 1 and Shape Characters by Kenney (https://kenney.nl/, the files from OpenGameArt).
Each asset's source files, licence and changes are in `apps/svg/library-provenance.json`; the
import writes the list below from it, one line per asset. On import a set-style file's metadata may change in two places
only (docs/spec/svg-asset-library.md, 14): a numbered id becomes one made from the asset's name
(the line says what it was delivered as), and a Title Case name is put in sentence case.

<!-- svg-set-styles:start -->

- `people-adventurer-man-kenney-toon` (RG2-D00): Toon Characters 1 by Kenney (https://opengameart.org/content/toon-characters-1, CC0-1.0), `Male adventurer/Vector/character_maleAdventurer.svg`; re-cut and rigged for GladOffice.
- `people-adventurer-woman-kenney-toon` (RG2-D02): Toon Characters 1 by Kenney (https://opengameart.org/content/toon-characters-1, CC0-1.0), `Female adventurer/Vector/character_femaleAdventurer.svg`; re-cut and rigged for GladOffice.
- `people-afro-glasses-and-prosthetic-leg-open-peeps` (RG2-D02, delivered as `people-peep-standing-02-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-2.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-afro-haired-person-with-crossed-legs-open-peeps` (RG2-D03, delivered as `people-peep-sitting-07-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-7.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-afro-tee-and-trainers-open-peeps` (RG2-D02, delivered as `people-peep-standing-25-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-25.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-airy-haired-sitter-on-ball-humaaans` (RG2-D01, delivered as `people-sitting-01-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/sitting-1.svg`; re-cut and rigged for GladOffice.
- `people-bald-seated-person-with-crossed-legs-open-peeps` (RG2-D03, delivered as `people-peep-sitting-17-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-17.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-beanie-and-loving-grin-open-peeps` (RG2-D02b, delivered as `people-peep-standing-11-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-11.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-bearded-man-humaaans` (RG2-D00): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-19.svg`; re-cut and rigged for GladOffice.
- `people-bearded-person-in-broad-brimmed-hat-open-peeps` (RG2-D02b, delivered as `people-peep-standing-23-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-23.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-bearded-scientist-in-lab-coat-humaaans` (RG2-D01, delivered as `people-standing-11-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-11.svg`; re-cut and rigged for GladOffice.
- `people-bearded-wheelchair-user-humaaans` (RG2-D01, delivered as `people-sitting-03-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/sitting-3.svg`, `Single Pieces/Bottom/Sitting/Wheelchair.svg`; re-cut and rigged for GladOffice.
- `people-blazer-bun-and-prosthetic-leg-open-peeps` (RG2-D02, delivered as `people-peep-standing-08-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-8.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-blue-diamond-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-blue-round-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-blue-square-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-blue-squircle-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-bob-haircut-and-rolled-pink-sleeves-open-peeps` (RG2-D02b, delivered as `people-peep-standing-24-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-24.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-bow-high-bun-and-pullover-open-peeps` (RG2-D02, delivered as `people-peep-standing-12-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-12.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-bun-woman-open-peeps` (RG2-D00): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-16.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-buns-and-blazer-with-prosthetic-leg-open-peeps` (RG2-D02b, delivered as `people-peep-standing-07-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-7.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-button-up-and-prosthetic-leg-open-peeps` (RG2-D02, delivered as `people-peep-standing-29-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-29.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-button-up-and-wide-brim-hat-open-peeps` (RG2-D02b, delivered as `people-peep-standing-03-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-3.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-casual-man-kenney-toon` (RG2-D02): Toon Characters 1 by Kenney (https://opengameart.org/content/toon-characters-1, CC0-1.0), `Male person/Vector/character_malePerson.svg`; re-cut and rigged for GladOffice.
- `people-casual-woman-kenney-toon` (RG2-D00): Toon Characters 1 by Kenney (https://opengameart.org/content/toon-characters-1, CC0-1.0), `Female person/Vector/character_femalePerson.svg`; re-cut and rigged for GladOffice.
- `people-cross-legged-sitter-with-curly-hair-open-peeps` (RG2-D03, delivered as `people-peep-sitting-12-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-12.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-curly-haired-cyclist-with-basket-open-peeps` (RG2-D03, delivered as `people-peep-sitting-13-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-13.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-curly-haired-person-in-blazer-open-peeps` (RG2-D02b, delivered as `people-peep-standing-18-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-18.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-curly-haired-person-in-gray-top-humaaans` (RG2-D01, delivered as `people-standing-16-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-16.svg`; re-cut and rigged for GladOffice.
- `people-curly-haired-person-seated-on-cube-humaaans` (RG2-D01b, delivered as `people-sitting-04-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/sitting-4.svg`; re-cut and rigged for GladOffice.
- `people-curly-haired-sitter-in-jacket-open-peeps` (RG2-D03, delivered as `people-peep-sitting-01-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-1.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-curly-haired-sitter-in-medical-mask-open-peeps` (RG2-D03, delivered as `people-peep-mask-sitting-1-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/sit-mask-1.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-cyclist-on-city-bicycle-open-peeps` (RG2-D03, delivered as `people-peep-sitting-16-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-16.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-cyclist-with-heart-eyes-open-peeps` (RG2-D03, delivered as `people-peep-sitting-08-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-8.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-expectant-runner-in-turban-humaaans` (RG2-D01, delivered as `people-standing-07-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-7.svg`; re-cut and rigged for GladOffice.
- `people-flat-top-person-in-buttoned-shirt-open-peeps` (RG2-D02, delivered as `people-peep-standing-20-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-20.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-flat-top-sunglasses-and-prosthetic-leg-open-peeps` (RG2-D02, delivered as `people-peep-standing-28-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-28.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-glasses-and-lavender-jacket-open-peeps` (RG2-D02b, delivered as `people-peep-standing-14-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-14.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-green-diamond-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-green-round-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-green-square-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-green-squircle-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-hijab-sitter-on-block-humaaans` (RG2-D01, delivered as `people-sitting-05-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/sitting-5.svg`; re-cut and rigged for GladOffice.
- `people-hijab-woman-open-peeps` (RG2-D00): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-5.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-kneeling-person-with-bun-and-smile-open-peeps` (RG2-D03b, delivered as `people-peep-sitting-10-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-10.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-kneeling-sitter-in-medical-mask-open-peeps` (RG2-D03, delivered as `people-peep-mask-sitting-5-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/sit-mask-5.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-kneeling-sitter-with-long-hair-open-peeps` (RG2-D03, delivered as `people-peep-sitting-09-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-9.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-long-haired-person-in-black-sweater-open-peeps` (RG2-D02b, delivered as `people-peep-standing-04-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-4.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-long-haired-person-in-blazer-open-peeps` (RG2-D02, delivered as `people-peep-standing-09-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-9.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-long-haired-person-with-loving-smile-open-peeps` (RG2-D02, delivered as `people-peep-standing-26-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-26.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-long-haired-runner-in-blue-humaaans` (RG2-D01c, delivered as `people-standing-13-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-13.svg`; re-cut and rigged for GladOffice.
- `people-man-in-navy-turtleneck-humaaans` (RG2-D01, delivered as `people-standing-02-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-2.svg`; re-cut and rigged for GladOffice.
- `people-masked-clinician-in-white-lab-coat-open-peeps` (RG2-D04, delivered as `people-peep-medic-3-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/doc-nurse-3.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-masked-clinician-wearing-stethoscope-open-peeps` (RG2-D04b, delivered as `people-peep-medic-5-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/doc-nurse-5.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-masked-clinician-with-surgical-cap-open-peeps` (RG2-D04b, delivered as `people-peep-medic-7-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/doc-nurse-7.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-masked-cyclist-with-pink-bicycle-open-peeps` (RG2-D03, delivered as `people-peep-mask-sitting-3-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/sit-mask-3.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-masked-medic-in-lavender-scrubs-open-peeps` (RG2-D04b, delivered as `people-peep-medic-1-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/doc-nurse-1.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-masked-person-in-polka-dot-blouse-open-peeps` (RG2-D03, delivered as `people-peep-mask-standing-7-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/pose-mask-7.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-masked-person-in-teal-tunic-open-peeps` (RG2-D03, delivered as `people-peep-mask-standing-8-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/pose-mask-8.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-masked-person-pointing-in-bandana-open-peeps` (RG2-D03, delivered as `people-peep-mask-standing-3-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/pose-mask-3.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-masked-person-squatting-open-peeps` (RG2-D03c, delivered as `people-peep-mask-sitting-4-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/sit-mask-4.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-masked-person-with-silver-bun-open-peeps` (RG2-D03, delivered as `people-peep-mask-standing-4-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/pose-mask-4.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-masked-person-with-silver-moustache-open-peeps` (RG2-D03b, delivered as `people-peep-mask-standing-2-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/pose-mask-2.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-masked-person-with-teal-prosthesis-open-peeps` (RG2-D03c, delivered as `people-peep-mask-standing-5-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/pose-mask-5.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-masked-seated-person-in-magenta-jacket-open-peeps` (RG2-D03, delivered as `people-peep-mask-sitting-2-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/sit-mask-2.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-masked-walker-in-black-hat-open-peeps` (RG2-D03, delivered as `people-peep-mask-standing-6-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/pose-mask-6.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-masked-walker-in-green-and-beanie-open-peeps` (RG2-D03, delivered as `people-peep-mask-standing-1-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/pose-mask-1.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-medic-with-stethoscope-open-peeps` (RG2-D04b, delivered as `people-peep-medic-4-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/doc-nurse-4.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-medic-with-teal-respirator-open-peeps` (RG2-D04, delivered as `people-peep-medic-6-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/doc-nurse-6.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-older-man-open-peeps` (RG2-D00): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-30.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-orange-hoodie-sitter-on-cube-humaaans` (RG2-D01, delivered as `people-sitting-08-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/sitting-8.svg`; re-cut and rigged for GladOffice.
- `people-person-cycling-with-front-basket-open-peeps` (RG2-D03, delivered as `people-peep-sitting-03-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-3.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-person-in-knit-cap-and-dotted-sweater-open-peeps` (RG2-D02b, delivered as `people-peep-standing-19-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-19.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-person-in-lab-coat-humaaans` (RG2-D01c, delivered as `people-standing-17-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-17.svg`; re-cut and rigged for GladOffice.
- `people-person-in-navy-pocket-jacket-humaaans` (RG2-D01, delivered as `people-standing-18-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-18.svg`; re-cut and rigged for GladOffice.
- `people-person-in-orange-hoodie-humaaans` (RG2-D01, delivered as `people-standing-23-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-23.svg`; re-cut and rigged for GladOffice.
- `people-person-in-red-turtleneck-humaaans` (RG2-D01, delivered as `people-standing-05-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-5.svg`; re-cut and rigged for GladOffice.
- `people-person-seated-with-their-knees-up-open-peeps` (RG2-D03, delivered as `people-peep-sitting-18-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-18.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-person-squatting-with-hands-on-knees-open-peeps` (RG2-D03c, delivered as `people-peep-sitting-04-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-4.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-person-with-bob-and-round-glasses-open-peeps` (RG2-D02b, delivered as `people-peep-standing-22-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-22.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-person-with-glasses-and-black-sweater-open-peeps` (RG2-D02b, delivered as `people-peep-standing-06-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-6.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-person-with-glasses-and-prosthesis-open-peeps` (RG2-D02b, delivered as `people-peep-standing-01-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-1.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-person-with-high-braided-ponytail-open-peeps` (RG2-D02b, delivered as `people-peep-standing-10-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-10.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-pink-diamond-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-pink-round-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-pink-square-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-pink-squircle-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-pointing-hand-and-curly-bangs-open-peeps` (RG2-D02, delivered as `people-peep-standing-17-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-17.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-pointing-sitter-on-block-humaaans` (RG2-D01, delivered as `people-sitting-02-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/sitting-2.svg`; re-cut and rigged for GladOffice.
- `people-polka-dot-sweater-and-beard-open-peeps` (RG2-D02, delivered as `people-peep-standing-21-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-21.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-ponytail-in-blue-sweatshirt-humaaans` (RG2-D01, delivered as `people-standing-03-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-3.svg`; re-cut and rigged for GladOffice.
- `people-ponytail-woman-humaaans` (RG2-D00): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-1.svg`; re-cut and rigged for GladOffice.
- `people-ponytailed-runner-in-teal-coat-humaaans` (RG2-D01b, delivered as `people-standing-22-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-22.svg`; re-cut and rigged for GladOffice.
- `people-purple-diamond-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-purple-round-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-purple-square-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-purple-squircle-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-red-diamond-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-red-round-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-red-square-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-red-squircle-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-robot-kenney-toon` (RG2-D02): Toon Characters 1 by Kenney (https://opengameart.org/content/toon-characters-1, CC0-1.0), `Robot/Vector/character_robot.svg`; re-cut and rigged for GladOffice.
- `people-runner-in-orange-hoodie-humaaans` (RG2-D01, delivered as `people-standing-06-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-6.svg`; re-cut and rigged for GladOffice.
- `people-runner-in-red-jacket-humaaans` (RG2-D01, delivered as `people-standing-09-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-9.svg`; re-cut and rigged for GladOffice.
- `people-runner-in-teal-hijab-humaaans` (RG2-D01, delivered as `people-standing-20-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-20.svg`; re-cut and rigged for GladOffice.
- `people-runner-in-teal-trench-coat-humaaans` (RG2-D01, delivered as `people-standing-04-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-4.svg`; re-cut and rigged for GladOffice.
- `people-runner-with-afro-and-mustache-open-peeps` (RG2-D02, delivered as `people-peep-standing-27-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-27.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-runner-with-high-bun-humaaans` (RG2-D01, delivered as `people-standing-10-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-10.svg`; re-cut and rigged for GladOffice.
- `people-runner-with-lavender-hijab-humaaans` (RG2-D01b, delivered as `people-standing-21-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-21.svg`; re-cut and rigged for GladOffice.
- `people-scientist-in-periwinkle-hijab-humaaans` (RG2-D01, delivered as `people-standing-14-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-14.svg`; re-cut and rigged for GladOffice.
- `people-seated-person-in-striped-top-and-bun-open-peeps` (RG2-D03, delivered as `people-peep-sitting-02-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-2.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-shaven-headed-person-in-open-vest-open-peeps` (RG2-D02b, delivered as `people-peep-standing-13-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-13.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-shielded-medic-open-peeps` (RG2-D04b, delivered as `people-peep-medic-2-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/covid-19/SVG/doc-nurse-2.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-silver-haired-person-in-rolled-sleeves-open-peeps` (RG2-D02b, delivered as `people-peep-standing-15-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Standing/peep-standing-15.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-sitter-in-knitted-cap-open-peeps` (RG2-D03, delivered as `people-peep-sitting-05-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-5.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-smiling-person-sitting-with-folded-legs-open-peeps` (RG2-D03e, delivered as `people-peep-sitting-11-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-11.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-smiling-seated-person-with-crossed-legs-open-peeps` (RG2-D03, delivered as `people-peep-sitting-06-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-6.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-trench-coat-sitter-on-ball-humaaans` (RG2-D01, delivered as `people-sitting-06-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/sitting-6.svg`; re-cut and rigged for GladOffice.
- `people-waving-person-in-manual-wheelchair-open-peeps` (RG2-D03e, delivered as `people-peep-sitting-15-open-peeps`): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-15.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-wheelchair-user-humaaans` (RG2-D00): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/sitting-7.svg`, `Single Pieces/Bottom/Sitting/Wheelchair.svg`; re-cut and rigged for GladOffice.
- `people-wheelchair-user-open-peeps` (RG2-D00b): Open Peeps by Pablo Stanley (https://www.openpeeps.com/, CC0-1.0), `Templates/Sitting/peep-sitting-14.svg`; re-cut and rigged for GladOffice, coloured with its official palette.
- `people-woman-in-blue-skirt-and-long-sleeves-humaaans` (RG2-D01b, delivered as `people-standing-08-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-8.svg`; re-cut and rigged for GladOffice.
- `people-woman-in-blue-with-wavy-hair-humaaans` (RG2-D01c, delivered as `people-standing-24-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-24.svg`; re-cut and rigged for GladOffice.
- `people-woman-in-red-jacket-and-skirt-humaaans` (RG2-D01b, delivered as `people-standing-15-humaaans`): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-15.svg`; re-cut and rigged for GladOffice.
- `people-yellow-diamond-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-yellow-round-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-yellow-square-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-yellow-squircle-mascot-kenney-shape` (RG2-D04): Shape Characters by Kenney (https://opengameart.org/content/shape-characters, CC0-1.0), `Vector/overview.svg`; re-cut and rigged for GladOffice.
- `people-young-person-humaaans` (RG2-D00): Humaaans by Pablo Stanley (https://www.humaaans.com/, CC0-1.0), `Humaaans/standing-12.svg`; re-cut and rigged for GladOffice.
- `people-zombie-kenney-toon` (RG2-D00): Toon Characters 1 by Kenney (https://opengameart.org/content/toon-characters-1, CC0-1.0), `Zombie/Vector/character_zombie.svg`; re-cut and rigged for GladOffice.

<!-- svg-set-styles:end -->

## PDF editor assets (apps/pdf/assets)

- `fonts/RareHan.ttf.gz`: GladOffice's Rare Han fallback (derived from Hanazono 2017 HanaMinB, OFL-1.1) with its name records changed to "GladOffice Rare Han", then gzip-compressed because the 30.7 MB program is over the 25 MiB per-file hosting limit. Glyphs, copyright and license records are unchanged; `scripts/build-cjk-font.py` reproduces it.
- `fonts/NotoSans-Regular.ttf`: Noto Sans (OFL-1.1), unmodified. The formerly bundled Noto Sans CJK SC/TC/JP programs were removed: the CJK fallback is the GladOffice Noto families (`docs/spec/fonts.md`).
- `tessdata/*.traineddata.gz`: tesseract-ocr/tessdata_fast models (Apache-2.0), unmodified apart from gzip compression; English was already bundled, and the other 20 languages were added.

## Remove Background model (packages/cutout/assets)

- `u2netp_fp16.onnx` (2,373,690 bytes, sha256
  `fba1be32d377adf1eff4192d1c83e150e11d009b79a622b8f2a47812065267cf`): U²-Net small,
  the U-2-Net weights by Xuebin Qin et al. (https://github.com/xuebinqin/U-2-Net,
  Apache-2.0, `LICENSE-U-2-Net`) in the ONNX export published with rembg
  (`u2netp.onnx` from https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx,
  4,574,861 bytes, sha256 `309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8`;
  rembg is MIT, `LICENSE-rembg.txt`). Modified by GladOffice: the weights converted to
  float16 with onnxconverter-common's `float16.convert_float_to_float16(model,
keep_io_types=True)`, so inputs and outputs stay float32 (2026-11-02). Compared on
  thirteen pictures with the float32 model it changed no mask visibly; int8
  quantisation was rejected because it broke the masks.
- `LICENSE-U-2-Net` from https://github.com/xuebinqin/U-2-Net/blob/master/LICENSE and
  `LICENSE-rembg.txt` from https://github.com/danielgatis/rembg/blob/main/LICENSE.txt,
  unmodified.
- onnxruntime-web 1.31.1 (MIT) is an npm dependency; the build copies its
  `ort.wasm.min.mjs`, `ort.webgpu.min.mjs` and their WebAssembly glue and binaries
  unmodified into `cutout/<hash>/`, the WebGPU binary cut into two pieces under the
  host's file limit (docs/spec/architecture.md, Heavy files on use).

## Smart Upscale & Enhance model (packages/cutout/assets)

- `realesr-general-x4v3_fp16.onnx` (2,458,513 bytes, sha256
  `36846af46bff18f485440a2e1943dd5699dea00fda97efa98ddc4c10f5ccd6cc`): Real-ESRGAN's small
  general model (realesr-general-x4v3, SRVGGNetCompact), the weights by Xintao Wang
  (https://github.com/xinntao/Real-ESRGAN, BSD-3-Clause, Copyright (c) 2021, Xintao Wang,
  `LICENSE-Real-ESRGAN`) from
  https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-general-x4v3.pth
  (sha256 `8dc7edb9ac80ccdc30c3a5dca6616509367f05fbc184ad95b731f05bece96292`). Modified by
  GladOffice: converted to ONNX (opset 17, torch 2.13) by `packages/cutout/tools/convert-upscale.py`,
  with the weights stored as float16 and cast to float32 for the computation; input
  `input` and output `output` stay float32 (RGB 0..1, any height and width, the output 4×).
  Against the original float32 model in torch the largest difference is 5.8e-3, about 1–2 %
  of 8-bit pixels differ by 1 (2026-11-18). The file is the one converted on 2026-11-18 on
  branch feat/image-upscale (03e0a27452), carried over unchanged on 2026-12-02 (not
  re-fetched or re-converted).
- Training data, disclosed as the owner decided on 2026-11-18 when accepting the model: its
  authors trained it on DF2K (DIV2K and Flickr2K) and OST. DIV2K's terms say it is "made
  available for academic research purpose only"; Flickr2K and OST state no licence. The
  weights themselves are released under BSD-3-Clause.
- `LICENSE-Real-ESRGAN` from https://github.com/xinntao/Real-ESRGAN/blob/master/LICENSE,
  unmodified. It runs on the same onnxruntime-web files as Remove Background (`ort/<hash>/`)
  and is served from the models' folder, `cutout/<hash>/`.

## Offline speech files (packages/tts/files, the `tts` pack)

- `model.onnx`: Kokoro-82M v1.1-zh (hexgrad, Apache-2.0), from the ONNX export
  `onnx-community/Kokoro-82M-v1.1-zh-ONNX` at revision
  `6cc0f0d2ebe369a68b0df87c2b65c1af8c0ac3e3` (`onnx/model.onnx`, 339,369,442 bytes, sha256
  `94b973941b1852754f979be5d5e20be666d5c81d9bb886b88ae1dc85c9b895ca`); upstream
  `hexgrad/Kokoro-82M-v1.1-zh` at revision `01e7505bd6a7a2ac4975463114c3a7650a9f7218`.
  Modified by GladOffice: the node doc strings removed (13.7 MB of exporter stack traces; the
  computation is unchanged), and the 188 float tensors of at least 4,096 values stored as 4-bit
  values with one fp16 scale per 32 weights, rebuilt by plain opset-17 ops that onnxruntime
  folds back into float weights when it opens the model (q4; owner decision, 2026-11-18;
  `tools/tts/model/build_variants.py q4` rebuilds it byte for byte, sha256
  `c21ad4b42ac5636afae1154b8813368c560dcfe73fb7dd4d735f2eaaae7da25b`). The
  model card says the Chinese speakers' data was "freely and permissively granted" by
  LongMaoData; that statement is all the licence information published for that data, and
  the owner accepted it (2026-11-18).
- `voices/<id>.bin`: the model's voice style vectors, unmodified (Apache-2.0); the list and
  each file's SHA-256 are in `tools/tts/model/install.mjs`. `voices/am_adam.bin` is a
  Kokoro-82M v1.0 voice (`onnx-community/Kokoro-82M-v1.0-ONNX` at revision
  `1939ad2a8e416c0acfeecc08a694d14ef25f2231`, upstream `hexgrad/Kokoro-82M`, Apache-2.0),
  unmodified, used with the v1.1-zh model.
- `LICENSE-kokoro.txt`: the Apache-2.0 text from hexgrad/kokoro, unmodified.
- `zh/dict.txt`: the jieba dictionary (v0.42.1, MIT) trimmed to its 100,000 most useful lines;
  `zh/phrases.txt` and `zh/chars.txt`: pypinyin's default phrase readings and the first
  reading of each character (v0.55.0, MIT), rewritten in a compact form;
  `zh/LICENSE-jieba.txt`, `zh/LICENSE-pypinyin.txt` unmodified. Built by
  `tools/tts/zh/build.mjs` (sources and SHA-256 in its README).
- `en/lexicon.txt`: the CMU Pronouncing Dictionary (BSD-style) with one pronunciation per word
  and the regular inflections the runtime rebuilds left out; `en/LICENSE-cmudict.txt`
  unmodified. Built by `tools/tts/en/build.mjs`.
- `packages/tts/src/robot/data/zh.json` (kept in git): a selection of `zh/dict.txt` and
  `zh/phrases.txt`, and `zh/chars.txt` with the characters grouped by reading, with the same
  licences inside. Built by `tools/tts/robot/build.mjs`.
- `packages/tts/src/g2p/zh/traditional.json` (in git): the common characters of the simplified
  table of `packages/stt/data/zh-script.json` below (OpenCC, Apache-2.0). Built by
  `tools/tts/zh/traditional.mjs`.
- The build gzips every file into `tts/<hash>/` pieces of at most 20 MiB (docs/spec/tts.md, 6).
- `packages/music-core/src/sing/lexicon-en.json` (docs/spec/music/singer.md; the robot voice reads
  it too) and `packages/music-core/models/sing-zh.txt`: cut from the files above by
  `packages/music-core/tools/sing-data.ts`: the CMU Pronouncing Dictionary's words, chosen with the
  en_US and en_GB spelling dictionaries' word lists, which are not copied, and pypinyin's readings of common
  characters and of the words that read them another way. Each file has its licence inside.
- `packages/music-core/models/sing-{cs,id,la,nl,pl,sv,tr,vi}.txt` (docs/spec/music/singer.md, Spelling
  rules): GladOffice's own spelling rules, written by hand. They were measured against WikiPron's word
  lists (Wiktionary, CC BY-SA), of which nothing is copied.

## Speech to text files (packages/stt/files, the `stt` pack)

- `base/` and `small/` `encoder.onnx`, `decoder.onnx`, `config.json`: Whisper base and small
  by OpenAI (code and weights MIT, `LICENSE-whisper.txt` from openai/whisper at
  `86098128c0b4f24f0e2aa2994de830614b474227`, unmodified), from the checkpoints at OpenAI's
  own URLs, each checked against the SHA-256 in its URL (`tools/stt/model/fetch.py`).
  Modified by GladOffice: exported to ONNX by our own PyTorch modules (the encoder also returns
  every decoder layer's cross-attention keys and values; the decoder takes a self-attention
  cache and returns the alignment heads' attention), then int8 dynamic quantisation of the
  MatMul, Gather and Conv weights (`tools/stt/model/export.py`, `quantize.py`; 2026-12-10).
  Training data, disclosed by the decision of 2026-12-10: OpenAI trained Whisper on
  680,000 hours of audio and transcripts collected from the internet, not published.
- `vocab.tiktoken`: Whisper's `multilingual.tiktoken` from the same commit, unmodified.
- `vad.onnx`: Silero VAD v6 `silero_vad.onnx` (snakers4/silero-vad at
  `446da2ad95fc90d67a3b12e12ea3f5410b9b3ec4`, MIT), unmodified; `LICENSE-silero-vad.txt` unmodified.
- `packages/stt/data/zh-script.json` (in git): single-character simplified and traditional
  tables taken from OpenCC's conversion data (Apache-2.0) through opencc-js 1.4.2 by
  `tools/stt/zh-script.mjs`.
- The pack holds every model and data file gzipped (`<name>.gz`, level 9); the build cuts them into
  pieces of at most 20 MiB under `models/<sha>/` (docs/spec/stt.md, 3).

## Offline translation files (packages/translate/files, the `translate` pack)

- `engine.wasm` and the eight folders `<from>-<to>/` (`model.bin`, `lex.bin`, `vocab.spm`, or
  `srcvocab.spm` and `trgvocab.spm`): Mozilla's Bergamot engine v0.6.0 and its translation models
  as Firefox downloads them, MPL-2.0 (`LICENSE-mozilla-translations.txt`, from
  https://github.com/mozilla/translations), taken on 2026-12-31 from Mozilla's Remote Settings
  collections `translations-wasm-v2` and `translations-models-v2`. The address, size and SHA-256 of
  each file as unpacked are in `tools/translate/models.json`, against which
  `tools/translate/fetch.mjs` checks them.
- Unmodified but for the packing: Mozilla's Zstandard replaced by gzip (`<name>.gz`). The build cuts
  them into pieces of at most 20 MiB under `models/<sha>/` (docs/spec/translate-offline.md, Files).
- `packages/translate/src/vendor/bergamot/` (in git): the engine's script from Firefox, two lines
  changed; its README has the source and the changes.

## Image editor AI fill model (the `inpaint` pack, packages/cutout/inpaint; licence in packages/cutout/assets/inpaint)

- `migan_pipeline_fp16.onnx` (14,225,979 bytes, sha256
  `2d714b54d56a269e977a84238bc87b1a9318f000295f95dc08b87c469140b40e`): MI-GAN 512, the
  Places2 model by Picsart AI Research (https://github.com/Picsart-AI-Research/MI-GAN; code
  and weights MIT, `LICENSE-MI-GAN`, "Copyright (c) 2024 Picsart AI Research (PAIR)"), in its
  ONNX pipeline export (`migan_pipeline_v2.onnx`, 28,079,181 bytes, sha256
  `6f1f3530a1a2324b19752018ce756088b07973cda8d7d890034ace5c8a48c40b`; uint8 image and mask
  in, uint8 image out). Modified by GladOffice: the weights converted to float16 with
  onnxconverter-common's `float16.convert_float_to_float16(model, keep_io_types=True,
node_block_list=<every Cast node>)`, so inputs, outputs and the pipeline's own casts stay as
  they were (a conversion that also converted the casts did not load in onnxruntime)
  (2026-11-20). On three test pictures its fill differs from the float32 model's by at most
  one level a channel, and onnxruntime-web 1.31.1's WebAssembly backend gives the same
  answer as onnxruntime on the CPU. The float32 original is the fallback. Training data:
  Places2, offered "for academic research and education purposes"; the owner accepted those
  terms for GladOffice (2026-11-20). The FFHQ face model (CC BY-NC-SA data) is not used, and
  none of the repository's NVIDIA StyleGAN2-ADA files are shipped.
- `LICENSE-MI-GAN` from the MI-GAN repository's `LICENSE-WEIGHTS` (the same text as its
  `LICENSE`), unmodified.
- Kept out of git in the `inpaint` release pack (tools/packs; restored by `bun run assets:fetch`).
- Served as it is from `cutout/<hash>/` with Remove Background's model; the runtime is the
  shared onnxruntime-web of `ort/<hash>/` (@gladoffice/heavy-files). Downloaded only on the first fill with AI ticked
  (docs/spec/image-editor.md, Content-aware fill, AI mode).

## Image editor Colorize model (the `colorize` pack, packages/cutout/colorize; licence in packages/cutout/assets/colorize)

- `ddcolor-tiny_fp16.onnx` (135,452,126 bytes, sha256
  `cf4d458b57d4abbf255bf07e2c7f7ea33dca107bea7476ba7970eef2573ade8d`): DDColor tiny
  (`ddcolor_paper_tiny`, ConvNeXt-T encoder, 55.0 M parameters) by Xiaoyang Kang et al.
  (https://github.com/piddnad/DDColor; code and weights Apache-2.0, `LICENSE-DDColor`), from
  the weights on Hugging Face (`piddnad/ddcolor_paper_tiny`, revision
  `cf9fd99c1d7472689ec7413441c1b799a51866a3`, `pytorch_model.bin`, 220,372,845 bytes, sha256
  `8a1277bc90a1bfbb6d2d83933a9a6bc821931879ca93e26e4fcec12165d41fce`) and upstream's network
  code at commit `2adb63f2656ac41cbdf7b894cddd94121a3faf13`. Modified by GladOffice: exported
  to ONNX (opset 17, fixed 1 × 3 × 512 × 512 input, output `ab`) with its float32 weights
  stored as float16, each cast back to float32 inside the graph, so inputs, outputs and
  arithmetic stay float32 (`packages/cutout/tools/convert-ddcolor.py`, 2026-12-10). On a test
  input its a*b* differ from PyTorch's float32 answer by at most 0.14 (the float32 export by
  0.001). Training data: ImageNet, whose terms allow non-commercial research and educational
  use; the owner accepted that for GladOffice (2026-12-10, as DIV2K and Places2). No community
  ONNX export is used.
- `LICENSE-DDColor` from the DDColor repository's `LICENSE` at that commit, unmodified.
- Kept out of git in the `colorize` release pack (tools/packs; restored by `bun run assets:fetch`).
- Served from `cutout/<hash>/` in pieces of at most 20 MiB, on the shared onnxruntime-web of
  `ort/<hash>/`; downloaded only on the first Colorize (docs/spec/image-editor.md, Colorize).

## Smart Denoise model (the `denoise` pack, packages/cutout/denoise; licence in packages/cutout/assets/denoise)

- `nafnet-sidd-w32_fp16.onnx` (58,803,940 bytes, sha256
  `f32751e30ab11bf9f2a53521c76a5ee8fdfd299909c91f65df161190647072a9`): NAFNet-SIDD-width32 by
  Megvii Research (https://github.com/megvii-research/NAFNet; code MIT, "Copyright (c) 2022
  megvii-model", with BasicSR's Apache-2.0 notice, `LICENSE-NAFNet`; the weights carry no
  separate licence), from the checkpoint the upstream README links (Google Drive id
  `1lsByk21Xw-6aW7epCwOQxvm6HYCQZPHZ`, `NAFNet-SIDD-width32.pth`, 116,861,841 bytes, sha256
  `89c70e808d1783b6c07911306e106aaf0d4f7f3da8c61078b99ff7f8929a26f4`; 29,159,715 parameters).
  Modified by GladOffice: converted to ONNX (opset 17, torch 2.13) by
  `packages/cutout/tools/convert-nafnet.py` (2026-12-10), the network written out from
  upstream's `NAFNet_arch.py` without its padding step (the page pads each tile to a multiple
  of 16), the weights stored as float16 and cast to float32 for the computation; input `input`
  and output `output` stay float32 (RGB 0..1, height and width multiples of 16). On a 512 × 512
  photo with Gaussian noise (σ 25) it raises PSNR from 20.4 to 26.3 dB, and its output differs
  from the float32 export's by 89.6 dB PSNR (onnxruntime 1.28 on the CPU, 2026-12-10).
- Training data: SIDD (Smartphone Image Denoising Dataset, https://abdokamel.github.io/sidd/):
  "The dataset and the associated code repositories are under the MIT License."
- `LICENSE-NAFNet`: the NAFNet repository's `LICENSE`, unmodified.
- Kept out of git in the `denoise` release pack (tools/packs; restored by `bun run assets:fetch`).
- Served as it is from `cutout/<hash>/` in pieces of at most 20 MiB; the runtime is the shared
  onnxruntime-web of `ort/<hash>/` (@gladoffice/heavy-files). Downloaded only on the first use
  of Filter › Smart Denoise… (docs/spec/image-editor.md, Smart Denoise).

## Office test corpora

`fixtures/docs` (32 .docx), `fixtures/sheets` (30 .xlsx) and `fixtures/slides` (12 .pptx)
were generated by GladOffice on 2026-11-03 for its tests, with the npm package `docx`
9.10.0, XlsxWriter 3.3.1, python-pptx 1.0.2 and lxml 6.1.3 (raw OOXML where a writer lacks
a feature). Text, data, pictures (drawn by script with Pillow) and the short media clips are
our own and Apache-2.0. They contain no user documents or third-party assets. Each folder's
README lists the files, what each one tests and how it was made.

## PDF browser fixtures

`e2e/web/fixtures/pdf/sample.pdf` and `form-scripts.pdf` are unchanged MIT test fixtures
from the imported PDF editor tree at `cb677b18:apps/pdf/tests/e2e/fixtures/`. Restored
for the shell browser parity tests; the font fixtures are reused at their existing paths.

## Motion preview fixtures

`e2e/web/fixtures/motion/poster.webp` (a 112 x 200 flat frame) and `clip.mp4` (3 s, H.264, a
moving square) are our own, Apache-2.0, generated with ffmpeg's `color` and `drawbox` sources for
`e2e/web/template-motion.spec.ts`, which serves them for the video cards' motion previews.

## E2E photo fixture

`e2e/fixtures/photo/jar.webp` (512 x 512, WebP quality 82, metadata stripped) is the template
picture `packages/templates/assets/img/g31243-jar.webp` (CC0-1.0, a jar on a plain background)
scaled down from 1254 x 1254 with ImageMagick. It stays in git, so the push tier's checkout, which
has no template pictures, can run `e2e/web/image-editor-looks.spec.ts` and
`image-editor-photo-fixes.spec.ts`.

## DrawingML preset geometry

`packages/artboard/src/data/ooxml-shapes.ts` and `ooxml-warps.ts` are generated by `packages/artboard/tools/ooxml-presets.mjs` from ECMA-376 Part 1's `presetShapeDefinitions.xml` and `presetTextWarpDefinitions.xml` (Ecma International; the copies LibreOffice ships in `oox/source/`). They keep each preset's adjustment defaults, guide formulas, handles and paths in a compact text form; nothing else is copied.

## Docs clipboard glyph

`apps/docs/src/web-svelte/PasteOptions.svelte` ports the upstream `IconPaste` glyph
from `apps/docs/src/renderer/components/icons.tsx`. The SVG paths and appearance
are unchanged; JSX markup becomes Svelte markup. The original Apache-2.0 license
and the GladOffice modification notice are retained.

## Docs Svelte Clipboard glyphs

`apps/docs/src/web-svelte/ClipboardIcon.svelte` reuses the Apache-2.0 upstream
Paste, paste-format, Cut, Copy, Format Painter and caret paths from
`apps/docs/src/renderer/components/icons.tsx`. Geometry and painted stroke widths
are unchanged. The Clipboard group and post-paste options share this component;
the unused React clipboard glyphs are removed.

- Docs Svelte `StyleGallery.svelte` and `StylesPane.svelte`: copied the existing
  upstream Styles Pane and Close SVG paths from `components/icons.tsx`, retaining
  their sizes and pinned stroke widths. The gallery reuses `ClipboardIcon.svelte`
  for the existing caret. No external artwork or runtime request was added.

- Docs Svelte `DrawIcon.svelte`: copied the existing upstream Cursor, Pen,
  Highlighter and Eraser SVG paths from `components/icons.tsx`, preserving the
  28 px size, pinned stroke width and highlighter line opacity. Ink colors remain
  document content. No external artwork or runtime request was added.

- Docs Svelte `ViewIcon.svelte`: copied the existing upstream View-tab and
  status-bar SVG glyphs from `components/icons.tsx`, including their pinned stroke
  widths, zoom text and font family. Reused glyphs remain in React until their
  remaining consumers migrate; unused glyphs are removed. No external assets.

- Docs Svelte `ReviewIcon.svelte` and inline AI glyphs in `Review.svelte` preserve
  Apache-2.0 upstream Docs paths from `renderer/components/icons.tsx` and
  `ribbon-tabs.tsx`; the existing Editor and Translate PNG assets are reused.
- Docs Svelte `NavigationPane.svelte` preserves Apache-2.0 upstream Docs Close,
  Search and navigation twisty paths from `icons.tsx` and `NavPane.tsx`.
- Docs Svelte ruler and page-setup components preserve the Apache-2.0 upstream
  Docs geometry and controls; no external assets were added.
- Docs Svelte `PasswordIcon.svelte` preserves the Apache-2.0 upstream Docs
  eye, eye-off and alert paths from `renderer/components/icons.tsx`.

- Docs Svelte `PageRibbonIcon.svelte`, `ReferencesIcon.svelte`, `InsertIcon.svelte`,
  `PictureTabIcon.svelte` and `HeaderFooterIcon.svelte` preserve Apache-2.0
  upstream paths from `renderer/components/icons.tsx`. Unused React picture glyphs
  are removed; shared glyphs remain until their other consumers migrate.
- Docs `InsertShapePreview.svelte` draws the Apache-2.0 upstream gallery data and
  geometry from `@gladoffice/ui/shape-library` (extracted from
  `packages/ui/src/shape-gallery.tsx`). `ribbon-color-model.ts` preserves the
  existing palette constants.

- Docs Svelte `FontGroupIcon.svelte` and `TableRibbonIcon.svelte` preserve
  Apache-2.0 upstream font and table paths from `renderer/components/icons.tsx`
  and `table-icons.tsx`, including letter geometry and pinned strokes. React
  exports without remaining consumers are deleted; no external assets are added.

- Docs Svelte `ParagraphIcon.svelte` and `ShapeFormatIcon.svelte` preserve the
  Apache-2.0 upstream paragraph, list, color, alignment and object-order glyphs
  from `renderer/components/icons.tsx`. `ContextMenuPanel.svelte` preserves its
  sparkle path, and the unused React sparkle export is deleted.
- Docs Svelte `ImageViewer.svelte` preserves the five Apache-2.0 upstream
  zoom-out, zoom-in, fit, save and close paths from upstream's
  `packages/ui/src/image-viewer.tsx` (deleted here once unused). Existing viewer CSS and translated titles
  are reused at their original paths; no external assets or requests are added.

- Docs Svelte `RibbonIcon.svelte` preserves the Apache-2.0 upstream Search,
  Replace, Select All and caret paths from `renderer/components/icons.tsx`.
  The complete ribbon reuses the migrated glyph components and removes React
  exports without remaining consumers. `renderer/ribbon-density.ts` ports the
  existing Apache-2.0 density preference and shortcut rules from the shared UI
  ribbon controller; no external assets or requests are added.

## PowerPoint built-in table styles

`packages/pptx-artboard/data/table-styles/base-styles.xml` reproduces MS-OE376
section 2.1.1343 XML under Microsoft's Open Specifications implementation-distribution
permission. Changes comprise a whitespace/namespace wrapper; the generator derives
74 style identifiers and preserves wholeTbl/tcTxStyle colors based on independent
PowerPoint 16 hash evidence. See that directory's README.md and
MICROSOFT-LICENSE.txt for provenance and permissions.

## Review regression fixtures

The following small files were generated by GladOffice's review scripts for regression
coverage, copied unchanged from the review reproduction directory, and are Apache-2.0:

- `packages/pptx-artboard/tests/fixtures/group-tiff.pptx`: grouped rectangle and 2 × 2 TIFF.
- `packages/pptx-artboard/tests/fixtures/time-field.pptx`: PowerPoint date/time fields.
- `apps/sheets/tests/fixtures/chart-sheet.xlsx`: a worksheet and chart sheet.
- `apps/sheets/tests/fixtures/custom-chart.xlsx`: a chart sheet at a custom package path.
- `apps/sheets/tests/fixtures/fallback-60001-rows.xlsx`: a sparse large worksheet for formula recalculation.
- `apps/sheets/tests/fixtures/converted.ods`: a small conversion and formula fixture.

These fixtures contain no user documents or third-party assets.

## Screen recording fixtures

`packages/cli/tests/fixtures/typing.webm` (9 s, letters appearing one after another) and
`film.webm` (6 s, two of the template pictures, `CC0-1.0`, one moving a little before the other,
with noise) were made with ffmpeg for the zoomPath test and are Apache-2.0.

## Template cut-outs

Template pictures with `"method": "cutout"` in `packages/templates/assets/manifest.json`
(`<original>-cut.webp`) are derived from the template picture named in their `derivedFrom`,
which stays unchanged: the object is cut out on a transparent ground with
`packages/templates/tools/images/cutout.mjs` (rembg 2.0.85, MIT, running the BiRefNet
`birefnet-general` model, MIT, on the CPU while a template is made), trimmed and re-encoded as
WebP. They keep the original's licence (`CC0-1.0`). The model and its weights are build-time
tools, never shipped or fetched at run time (packages/templates/IMAGES.md, Cut-outs).
The three accepted near-ground cut-outs (g20995, g3032 and g5131, 2026-10-25) use
the full-size originals, limited to the part each element showed, with cut sides faded
when away from the page edge; the accepted sample placements are preserved.
The 424 cut-outs of the near-ground bulk run (2026-10-27, the 433 pages the owner accepted;
`packages/templates/src/near-ground-bulk-accepted.json`) are made the same way, on
picture site 1 (`img1-…-cut.webp`); four were re-encoded more strongly, two of them
scaled down, to stay within the size limits.

## Dot's pictures for held templates (package R)

The 26 portraits of eight presentation templates (g30299, g30675, g31216, g31497, g31885,
g31890, g31942, g31993; 2026-10-23) were generated by Dot (GPT 6 Astra xhigh, the image tool
of its harness) for task list R and replaced the stand-ins of the same names. Changes: the
three 4:5 slots of g31993 are cropped from the centre of the 2:3 originals, the square ones are
scaled from 1254 to 1024 px (704 px for g31942, to keep the template within its picture
budget), and every picture is re-encoded as WebP by `packages/templates/tools/images/lib.mjs`. The unchanged
original is kept as `assets/src/<name>.png` (the picture's `source` in `assets/manifest.json`,
with Dot's prompt and generator). Licence CC0-1.0.

## Dot's pictures from package B in package-C templates

Package B (2026-10-24, 1,819 pictures) was Dot's delivery (GPT 6 Astra xhigh, the image tool of
its harness). Package C's templates reuse some of those pictures, and their import recorded the
author as unknown or as "provided/supplied package B"; those 32 records in
`packages/templates/assets/manifest.json` (g31207, g31366, g31466, g31572, g31578, g31755,
g31768, g31923) name Dot as the author (release audit, 2026-11-17). The pictures and their
licence, CC0-1.0, are unchanged.

## Android debug network security config

`apps/mobile/src-tauri/gen/android/app/src/debug/res/xml/network_security_config.xml` is
`res/xml/network_security_config.xml` of the Maven library
`org.rustls:rustls-platform-verifier` 0.2.0 (MIT OR Apache-2.0), copied unchanged, with a
comment and one `domain-config` added that allows plain HTTP to `127.0.0.1` and `localhost`.
It applies to debug builds only (docs/spec/mobile.md, Local runs).

## Music notation font

`node_modules/@vexflow-fonts/bravura/bravura.woff2` (Bravura 1.392, Steinberg, SIL OFL
1.1, @vexflow-fonts/bravura 1.0.2) is copied unchanged into the web build as a hashed
asset that only the music editor loads (`apps/music/src/notation.ts`); its SHA-256 is in
`tools/web-notices/font-provenance.json`. No glyph, name or metric is changed, so the
Reserved Font Name is kept as it is.

## MP3 encoder

`packages/audio-core/src/encoders/rusty_mp3.wasm` is built from the Apache-2.0 wrapper in `tools/mp3-wasm/`
with the unmodified Apache-2.0 `rusty_mp3` 1.0.5 crate (crates.io, pinned in Cargo.lock;
<https://github.com/Remade-With-Rust/remade_ffmpeg_rs/tree/0fa510be877735378911f60f7bafcde157823288/crates/rusty_mp3>).
The wrapper sanitizes PCM, takes it in pieces and renames the first frame's tag from `Info` to
`Xing`, making the tag's CRC anew; it adds no samples. Build with `node tools/mp3-wasm/build.mjs`
(Rust release for wasm32-unknown-unknown, four jobs; wasm-opt -Oz when available).
The dependency itself is not patched. Full Apache-2.0 and Rust runtime legal texts
are included by the web notice generator from the locked Cargo graph.

## AAC encoder

`packages/audio-core/src/encoders/fdk_aac.wasm` (2026-12-02; 291,967 bytes, SHA-256
`7a227498257481e92803dcbfb8142419fbe7797b514ce28d74151952296aab0e`) is compiled from Fedora's
fdk-aac-free 2.0.3 release archive (`fdk-aac-free-2.0.3.tar.gz`, SHA-512
`d5dcb11d95acd3671fe0d92f5a4954b3f25faf0937d7f94a02bec9d7e556b321f4e3205b91fe40b3475f04ee9f879609c6419a6c699f5d854658c9a6f8b524f1`,
Fedora's lookaside cache; Fraunhofer FDK AAC licence, `tools/aac-wasm/LICENSE-FDK-AAC.txt`,
which is the archive's `NOTICE` unchanged) with GladOffice's Apache-2.0 C interface
`tools/aac-wasm/glad_aac.c`, by `node tools/aac-wasm/build.mjs` (wasi-sdk 34, `-Oz`, the
encoder's sources only: libAACenc, libMpegTPEnc, libSYS, libPCMutils and part of libFDK).
No file of the library is changed, so the "Third-Party Modified Version" name Fedora uses
stays as it is and no change notice is due. Only the encoder is linked; the decoder, SBR
and the rest are not in the binary. The archive is not in the repository: NOTICE.md offers it.

## MusicXML interoperability fixtures

Two byte-for-byte OpenScore Lieder MXL downloads, fetched 2026-10-24, and the MuseScore files of
the same two scores (`.mscz` beside each `.mxl`, same address but for the ending), fetched
2026-12-30, are stored in `packages/music-core/tests/fixtures/musicxml/openscore/`. No notes, metadata or ZIP
entries were edited, and no offline conversion was needed. OpenScore publishes the
scores under CC0 1.0 Universal (the repository's
[license](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/LICENSE.txt)
and [license statement](https://github.com/OpenScore/Lieder#license-and-acknowledgement)).

- `lc6019054.mxl`: **An Laura**, Corona Schröter, _25 Lieder_, no. 3.
  Exact file: <https://raw.githubusercontent.com/OpenScore/Lieder/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Schr%C3%B6ter,_Corona/25_Lieder/03_An_Laura/lc6019054.mxl>.
- `lc6486443.mxl`: **Wandrers Nachtlied**, Franz Schubert, D.768, _4 Lieder_, Op.96, no. 3.
  Exact file: <https://raw.githubusercontent.com/OpenScore/Lieder/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Schubert,_Franz/4_Lieder,_Op.96/3_Wandrers_Nachtlied,_D.768/lc6486443.mxl>.

The adjacent hand-written MusicXML files are Apache-2.0 format-feature unit fixtures,
not classical library content.

## Happy Birthday to You (music library)

`packages/music-library/library/pieces/classical-hill-happy-birthday.gladmusic` (CC0, as every
library score) was transcribed by hand on 2026-12-03 from **Good-Morning to All**, music by
Mildred J. Hill (1859–1916), words by Patty Smith Hill (1868–1946), in _Song Stories for the
Kindergarten_, new edition, revised (Chicago: Clayton F. Summy Co., 1896), p. 3, voice and piano:
the public-domain page image `ss015.gif` of <https://archive.org/details/SongStoriesForTheKindergarten>
(also on IMSLP as `PMLP98489-song-stories-for-the-kindergarten.pdf`; the 1893 first edition is
`PMLP98386-Hill-GoodMorningtoAll1893.pdf`). No modern engraving or arrangement was used.
Changes (owner decision, 2026-12-03): the four upbeats are two eighths instead of a quarter in
the voice and in the right hand that doubles it; a fermata on the name (bar 6, beat 2); the
traditional birthday words, with the name "friend"; 112 BPM for "Brightly". Every other note of
the melody and the piano part is the print's. The repair record
`packages/music-library/classical/classical-hill-happy-birthday.repairs.json` lists the print
bar by bar. A few countries with terms longer than life plus 70 years (Mexico, life plus 100)
may protect the melody until about 2046; the owner accepted this.

## Instrument models fitted to recordings

GladOffice ships no recorded audio. The data files in `packages/music-core/models/` are
parameters measured from reference recordings (partial and noise envelopes, body
responses, band energies) by the tools in `packages/music-core/tools/analyze/`
(docs/spec/music.md, Realism). The recordings themselves stay outside the repository.
Only these sources are used:

- **University of Iowa Electronic Music Studios, Musical Instrument Samples (MIS)**,
  https://theremin.music.uiowa.edu/MIS.html: "Since 1997, these recordings have been
  freely available on this website and may be downloaded and used for any projects,
  without restrictions."
- **CC0 or public domain** recordings, each checked on its own page (Freesound items whose
  page reads "Creative Commons 0", http://creativecommons.org/publicdomain/zero/1.0/).
  No CC-BY, share-alike, non-commercial or no-derivatives material is used.

| Data file                               | Fitted to                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `piano.bin`                             | Iowa MIS piano: Steinway & Sons model B, 87 notes (pp, mf, ff)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `body-guitar.json`                      | Iowa MIS guitar: Raimundo 118 classical guitar, nylon strings (2011)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `erhu.bin`                              | Freesound CC0: Hybridkin [#748144](https://freesound.org/people/Hybridkin/sounds/748144/), irzirgpznj [#477169](https://freesound.org/people/irzirgpznj/sounds/477169/), tarane468 [#569838](https://freesound.org/people/tarane468/sounds/569838/)–[#569841](https://freesound.org/people/tarane468/sounds/569841/). Each item page quoted "Creative Commons 0"; complete item/file URLs, author, dates and provenance caveat remain in the external `samples/free/erhu/SOURCE.txt`. Eight single-note harmonic/noise envelopes; no audio.                                      |
| `asia-koto.bin`, `body-koto.json`       | Freesound CC0: zacate, [The Koto #714936](https://freesound.org/people/zacate/sounds/714936/) (ten plucks, acoustic provenance unspecified); Mondschein90, [Koto Hit #175672](https://freesound.org/people/Mondschein90/sounds/175672/) (one pluck, explicitly DSK Asian DreamZ in FL Studio 10). Each individual page quotes "Creative Commons 0". Only harmonic/noise envelopes, phases, body-control estimates and tuning parameters ship; no audio. Item/file URLs, authors, licence snapshots and access date 2026-10-24 remain in external `samples/free/koto/SOURCE.txt`. |
| `asia-guzheng.bin`, `body-guzheng.json` | Pufermufin, [LOVELY CHINESE GUZHENG PLUCKED #396868](https://freesound.org/people/Pufermufin/sounds/396868/), Blue Spark/Blue Bluebird microphones through Scarlett 6i6. The individual page quotes "Creative Commons 0". Fifteen plain-pluck harmonic/noise envelopes and body/tuning parameters; no audio. Provenance, URLs and licence snapshot: external `samples/free/guzheng/SOURCE.txt`, accessed 2026-10-24.                                                                                                                                                             |
| `asia-pipa.bin`, `body-pipa.json`       | selfdestructbutton, [lil pipa riff #569572](https://freesound.org/people/selfdestructbutton/sounds/569572/), described as GarageBand. The individual page quotes "Creative Commons 0". Five pluck harmonic/noise envelopes and body/tuning parameters; no audio or certified acoustic provenance. Item/file URLs, author, licence snapshot and access date 2026-10-24: external `samples/free/pipa/SOURCE.txt`.                                                                                                                                                                  |

Oud and kora body models retain only commuted-loop coefficients, spectral band
levels and ten-point amplitude corrections (no recorded audio or phases):

- `body-world-oud.json`: hammondman, [G2 #172682](https://freesound.org/people/hammondman/sounds/172682/),
  [A2 #172683](https://freesound.org/people/hammondman/sounds/172683/) and
  [C3 #172684](https://freesound.org/people/hammondman/sounds/172684/). Each item's
  own page quotes "Creative Commons 0". Three HQ MP3 previews; upper-register body
  levels are acoustic extrapolations, not measured recordings.
- `body-world-kora.json`: nome_diva, [Kora.wav #585284](https://freesound.org/people/nome_diva/sounds/585284/),
  with Ronan Mallejac, NagraVI + QTC50. The item's own page quotes "Creative Commons 0".
  Seven short notes from the owner-approved HQ MP3 preview; one observed dynamic.

The item/file URLs, authors, licence-page snapshots and download date (2026-10-24)
are in the external `samples/free/{oud,kora}/SOURCE.txt`. Corpus entries preserve
cut times and highpass settings. Lossy previews, room noise and adjacent string tails
limit these fits; no original WAV recordings were obtained.

World-flute parameter models (no recorded waveform):

| Data file               | Reference and licence                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `flutes-dizi.bin`       | Hypnotriod, Freesound [384940](https://freesound.org/people/Hypnotriod/sounds/384940/), [384944](https://freesound.org/people/Hypnotriod/sounds/384944/), [384941](https://freesound.org/people/Hypnotriod/sounds/384941/), [384954](https://freesound.org/people/Hypnotriod/sounds/384954/), [384961](https://freesound.org/people/Hypnotriod/sounds/384961/). Each individual page: "Creative Commons 0". Five natural-note harmonic/noise envelope fits. |
| `flutes-shakuhachi.bin` | --DeletedUser-- / SVGguru, [Commons A4 tone](https://commons.wikimedia.org/wiki/File:Shakuhachi-flute-440Hz.ogg): "This file is made available under the Creative Commons CC0 1.0 Universal Public Domain Dedication." One harmonic/noise envelope fit. [synthtodd 588270](https://freesound.org/people/synthtodd/sounds/588270/): "Creative Commons 0"; pitch-motion reference only.                                                                       |
| `flutes-quena.bin`      | MarleneAyni, [Freesound 569392](https://freesound.org/people/MarleneAyni/sounds/569392/): "Creative Commons 0". Fifteen detached G-scale harmonic/noise envelope fits.                                                                                                                                                                                                                                                                                      |
| `flutes-ney.bin`        | avnonsen, [Freesound 440817](https://freesound.org/people/avnonsen/sounds/440817/): "Creative Commons 0". Seven stable single-note harmonic/noise envelope fits from the solo phrase.                                                                                                                                                                                                                                                                       |

The approved local recordings, individual item-page snapshots, direct file URLs,
quoted licences and access date (2026-10-24) remain in external
`samples/free/<instrument>/SOURCE.txt`. Corpus cuts and limitations are specified
in `docs/spec/music-flutes.md`; fitting is reproducible with `tools/analyze/flutes.ts`.

The classic keyboard models contain only modal parameters and envelopes:

| Data file            | Reference and licence                                                                                                                                                                                                                                                                                                               |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `classic-bell.json`  | Versilian Studios LLC, [VCSL Tubular Bells 1](https://github.com/sgossner/VCSL/tree/master/Idiophones/Struck%20Idiophones/Tubular%20Bells%201), [licence](https://github.com/sgossner/VCSL/blob/master/LICENSE): "CC0 1.0 Universal". Frequencies and amplitude envelopes measured from 18 notes; the top tube's balance corrected. |
| `classic-organ.json` | hammondman, [tonewheel organ sound samples](https://freesound.org/people/hammondman/packs/18844/), 13 individually checked item pages (333754, 333759–333770): "Creative Commons 0". HQ MP3 previews, real organ with slow rotary speaker; harmonic envelopes measured.                                                             |

Per-item page URLs, preview URLs, quoted licences and retrieval date (2026-10-24)
are in the reference folders' `SOURCE.txt` outside the repository. The electric piano
uses published acoustics without recorded assets. jRhodes was excluded because its
upstream sample licence conflicts with the CC0 statement in a downstream SFZ file.

Each data-driven preset names its source in its `source` field, shown in the editor.

Every file in `packages/music-core/models/` and the preset that loads it (2026-10-24
integration audit). The reference recordings, their licences and the analysis are named
in that preset's `source` field and its family spec (`docs/spec/music-*.md`):

| Data file                                                | Preset (its `source` names the reference)               |
| -------------------------------------------------------- | ------------------------------------------------------- |
| `bands-clap.json`                                        | clap                                                    |
| `bands-cowbell.json`                                     | cowbell                                                 |
| `bands-crash.json`                                       | crash                                                   |
| `bands-gong.json`                                        | gong                                                    |
| `bands-hihat.json`                                       | hiHat                                                   |
| `bands-kick.json`                                        | kickDrum                                                |
| `bands-percussion-taiko.json`                            | taiko                                                   |
| `bands-ride.json`                                        | ride                                                    |
| `bands-shaker.json`                                      | shaker                                                  |
| `bands-snare.json`                                       | snareDrum                                               |
| `bands-tambourine.json`                                  | tambourine                                              |
| `bands-toms.json`                                        | toms                                                    |
| `bands-triangle.json`                                    | triangle                                                |
| `bands-woodblock.json`                                   | woodblock                                               |
| `body-banjo.json`                                        | banjo                                                   |
| `body-guitar.json`                                       | nylonGuitar, steelGuitar                                |
| `body-guzheng.json`                                      | guzheng                                                 |
| `body-harp.json`                                         | harp                                                    |
| `body-koto.json`                                         | koto                                                    |
| `body-mandolin.json`                                     | mandolin                                                |
| `body-pipa.json`                                         | pipa                                                    |
| `body-ukulele.json`                                      | ukulele                                                 |
| `body-world-charango.json`                               | charango                                                |
| `body-world-kora.json`                                   | kora                                                    |
| `body-world-oud.json`                                    | oud                                                     |
| `brass-horn.bin`                                         | frenchHorn                                              |
| `brass-trumpet.bin`, `brass-trumpet-vib.bin`             | trumpet, brassSection                                   |
| `brass-section-trombone.bin`                             | brassSection                                            |
| `trombone.bin`                                           | trombone                                                |
| `tuba.bin`                                               | tuba                                                    |
| `violin.bin`, `viola.bin`, `cello.bin`, `doubleBass.bin` | violin, viola, cello, doubleBass, fiddle, stringSection |
| `classic-bell.json`                                      | bell                                                    |
| `classic-organ.json`                                     | organ                                                   |
| `electric-cleanGuitar.json`                              | cleanGuitar                                             |
| `electric-distortionGuitar.json`                         | distortionGuitar                                        |
| `electric-fingerBass.json`                               | fingerBass                                              |
| `electric-slapBass.json`                                 | slapBass                                                |
| `flute.bin`, `flute-straight.bin`                        | flute                                                   |
| `keys-celesta.bin`                                       | celesta                                                 |
| `keys-glockenspiel.bin`                                  | glockenspiel                                            |
| `keys-harpsichord.bin`                                   | harpsichord                                             |
| `keys-marimba.bin`                                       | marimba                                                 |
| `keys-music-box.bin`                                     | musicBox                                                |
| `keys-vibraphone.bin`                                    | vibraphone                                              |
| `keys-xylophone.bin`                                     | xylophone                                               |
| `modal-steelpan.json`                                    | steelpan                                                |
| `modal-timpani.json`                                     | timpani                                                 |
| `modes-congas.json`                                      | congas and the other hand drums                         |
| `piano.bin`                                              | piano                                                   |
| `reeds-accordion.bin`                                    | accordion                                               |
| `reeds-bagpipe.bin`, `reeds-drones.json`                 | bagpipe                                                 |
| `reeds-bandoneon.bin`                                    | bandoneon                                               |
| `winds-clarinet.bin`                                     | clarinet                                                |
| `winds-harmonica.bin`                                    | harmonica                                               |
| `winds-saxophone.bin`, `winds-saxophone-novib.bin`       | saxophone                                               |

## The desktop app's larger models (packages/cutout/larger, the `larger` pack)

**Speech to text** (`turbo/`): Whisper large-v3-turbo by OpenAI (code and weights MIT,
`LICENSE-whisper.txt`), from OpenAI's own URL, checked, exported and quantised by the same scripts as
base and small (Speech to text files); copies of that pack's vocabulary and VAD model with their
licences. Each file gzipped (`<name>.gzip`, level 9). Training data: about 5 million hours of audio
collected from the internet, partly with transcripts made by an earlier Whisper, not published.

| File                        |       Bytes | SHA-256                                                            |
| --------------------------- | ----------: | ------------------------------------------------------------------ |
| `turbo/encoder.onnx.gzip`   | 382,148,763 | `c4783bbea181d86546bdbfc1fa12471b246a26c9966ac0b7976754921f45d97d` |
| `turbo/decoder.onnx.gzip`   | 153,574,082 | `59ab7c579facd3faeae607dab810c5d591a4b11624e4469904fe2faa22d2a842` |
| `turbo/config.json.gzip`    |         125 | `0867ad0ac3e2ce6d31c54670a42990a98884f4ae0305d36441dd37b2583c6831` |
| `turbo/vocab.tiktoken.gzip` |     370,469 | `2951626a3f103d7cb4db96505c837edfbcd7bc0b5bf72922fa0feec1f1e57c62` |
| `turbo/vad.onnx.gzip`       |   1,936,520 | `4be9f94f4c6eee1d9995ce35ab73c43bd1959ec1d2e28c2fd2826e7689100252` |

**Recognize text**: PaddlePaddle's official ONNX files (Apache-2.0; https://huggingface.co/PaddlePaddle, the repositories,
revisions and source hashes are in `packages/ocr/tools/convert-ppocr.py`). Modified by GladOffice: that
script moves the first and last steps into each graph; the weights are unchanged.
`ppocr-characters.json` holds the recognisers' characters from their `inference.yml`. The pack holds
PaddleOCR's licence, `LICENSE-PaddleOCR`, as `packages/cutout/assets/ppocr` does.

| File                           | Source                         |      Bytes | SHA-256                                                            |
| ------------------------------ | ------------------------------ | ---------: | ------------------------------------------------------------------ |
| `ppocr-characters.json`        | the four recognisers           |     94,494 | `43d5c2e5c6941592ca86d0f09d67446ef30fa3b3ee16da17b3fc8a287dd02d6e` |
| `ppocr-turn.onnx`              | PP-LCNet_x1_0_doc_ori          |  6,788,433 | `bbc8cc8a6fb069eca973fbb15ef3c92cc97706430dc41b088b7e2aa00fed1180` |
| `ppocr-v6-det.onnx`            | PP-OCRv6_small_det             |  9,880,841 | `9c2bbd94638c5997f071201cd29835f6f36b622c6610ce145d7cc0505e739dde` |
| `ppocr-v6-rec.onnx`            | PP-OCRv6_small_rec             | 21,159,862 | `c7c23237f770a629c00a1fa239010d16b5c302dbbbd2726adea90231e4aac9e7` |
| `ppocr-v5-korean-rec.onnx`     | korean_PP-OCRv5_mobile_rec     | 13,419,282 | `70aa1619ad1bcfab77d55f1588a26471cac43bdda9202f408e8b19b96364d0ac` |
| `ppocr-v5-devanagari-rec.onnx` | devanagari_PP-OCRv5_mobile_rec |  7,912,810 | `8a72b588571363aeae6cbb52e74e69a4d421a8e08b1b114e1f3d6f5490db5413` |
| `ppocr-v5-thai-rec.onnx`       | th_PP-OCRv5_mobile_rec         |  7,891,506 | `ea8f94d16cd172353fd2b36dc0016d0ffe6c6bc255f9778137aa98c7e2da310e` |

## Sound effects analysed from recordings

The slide sound effects (`packages/music-core/src/sfx/`) ship no recorded audio. Five
recipes carry parameters measured from CC0 reference recordings (`models.ts`,
`applause-model.ts`, `claps.ts`, generated by `packages/music-core/scripts/sfx-models/`);
each names its reference in its `source` field in `ids.ts`, and
`docs/spec/sound-effects.md` (Analysed recipes) lists the exact pages and cuts: AudioSea,
Freesound 583130 (applause); Joseph SARDIN, BigSoundBank 1765–1767 (claps), 2394 (camera)
and 2211 (page turn); kyles, Freesound 452572 (cash register); Julien_Matthey, Freesound
118341 (hammer). The recordings stay outside the repository.

## Music library pieces

The 3,757 pieces in `packages/music-library/library/pieces/` are CC0 1.0 Universal score data,
not recordings. The original pieces were written by AI models; each names its author
in `meta.composer`. Classical score files are also CC0; their public-domain or CC0
sources remain in their metadata. The dedication and full legal text are in
`packages/music-library/library/LICENSE-CONTENT` (`docs/spec/music-library.md`).

On 2026-12-31, 98 pieces composed by Claude Opus 5.6 at medium effort were added, 91 of them in 30
styles that the library lacked. They are original work under CC0-1.0 like the rest; no recording,
sample or existing score is in them.

On 2026-10-26, 231 ready-encoded classical scores were added from the owner's
`music-library/classical/top200` (144) and `top500` (87) batches. Their musical data,
instruments and mixes are unchanged; titles use library typography and composers
are filled from the source lists. Each `classical/<id>.json` names the work and period;
`classical/<id>.repairs.json`, linked from `meta.source.record`, keeps composer dates,
publication evidence, encoding credits/licences, historical piano-version contributors,
and the pending listening review with the original deviations and score-check issues.
Pachelbel's Canon remains unchanged and is now classified as Baroque. All 232 classical
scores are CC0 under `LICENSE-CONTENT`; no scans, source encodings or recordings ship.
The sources the library may use, with their conditions, are listed in
`docs/spec/assets-sources.md`; `bun run check:asset-sources` checks every record against it.

### PDMX rights review

Owner decision, 2026-11-17: the 124 classical scores that came from PDMX stay in the
library. This section is the rights review that their repair records cite
(`packages/music-library/classical/*.repairs.json`, `sourceRecord`).

- **What PDMX is.** PDMX (<https://github.com/pnlong/PDMX>) is a dataset of MuseScore
  uploads (musescore.com). As a compilation the dataset is licensed CC BY 4.0. Each
  score in it also carries its own licence field: the licence its uploader chose on
  MuseScore.
- **What GladOffice took.** Only individual scores whose own licence field is CC0
  (`cc-zero`, 108 scores) or, for 16 scores, the Public Domain Mark 1.0 (`publicdomain`).
  It took no score under any other licence and no part of the dataset as such.
- **Where each score is recorded.** Each of the 124 pieces records its MuseScore score id
  and its licence in `meta.source` (`url` is `https://musescore.com/score/<id>`, plus
  `license` and `edition`), and its repair record keeps the per-score fields PDMX gives for
  it. To find a score by its id: `rg 'musescore.com/score/<id>' packages/music-library`.
  `bun run check:asset-sources` fails for a PDMX score whose `url` has no score id or
  whose licence is not CC0 or public domain.
- **Why the compilation licence does not apply.** The CC BY 4.0 licence covers the
  PDMX compilation. An individual score that its uploader dedicated with CC0 is not
  relicensed by being collected, so the score files ship under CC0 (`library/LICENSE-CONTENT`)
  with no CC BY condition. PDMX is credited anyway: NOTICE.md and the Licences page (`/licenses`)
  thank it, and each record names PDMX as the source.
- **Good faith and removal.** GladOffice relies in good faith on the uploader's CC0
  declaration; it cannot check that every uploader held the right to dedicate the
  encoding. Each piece is also a work of a composer who died at least 70 years ago, first
  published in 1930 or earlier (the owner's date rule; the evidence is in each record's
  `pd`), so only the uploader's encoding is in question. If a rights problem with a PDMX
  score is reported, the score is removed (its `.gladmusic` file, its `classical/`
  records and its catalogue, search and translation entries) and the removal is noted
  here. Removals so far: none.

## Office Open XML schemas (tools/ooxml-validate/schemas)

The ISO/IEC 29500-4:2016 Transitional schemas (identical to ECMA-376 Part 4; Ecma
publishes them for free use and redistribution) are copied from the `ref/xsd` directory of
python-docx (MIT). The PresentationML set was added earlier; for the Office compatibility
check of docx and xlsx (2026-11-03) `wml.xsd`, `sml.xsd`, `dml-wordprocessingDrawing.xsd`,
`dml-spreadsheetDrawing.xsd`, `shared-math.xsd` and `shared-customXmlSchemaProperties.xsd`
were added unchanged, except that `wml.xsd` and `shared-math.xsd` now import the XML
namespace from `xml.xsd` beside them, and `sml.xsd` imports it too and lets SpreadsheetML
`t` carry `xml:space` as Excel writes it (marked `GladOffice amendment`). `xml.xsd` is the W3C
schema for the `xml:` namespace (https://www.w3.org/2001/xml.xsd, W3C Software and Document
License), copied unchanged. `packages/ooxml-repair/src/order.json` is generated from these
schemas (element names and their order only) by `packages/ooxml-repair/tools/gen-order.mjs`.

## E-book reader (packages/ebook/src/vendor/foliate-js)

The e-book viewer reads books with foliate-js (MIT), copied from
<https://github.com/johnfactotum/foliate-js> at commit
`78914aef4466eb960965702401634c2cb348e9b1` (2026-05-01): `view.js`, `epub.js`,
`epubcfi.js`, `mobi.js`, `fb2.js`, `comic-book.js`, `paginator.js`, `fixed-layout.js`,
`overlayer.js`, `progress.js`, `text-walker.js` and `LICENSE`, and from its `vendor/` folder
the bundled `zip.js` (@zip.js/zip.js 2.8.22, BSD-3-Clause), whose licence file
(`vendor/LICENSE-zipjs`) is copied from that npm package (its bundled `fflate.js` was
dropped on 2026-11-13: MOBI font records now inflate with our own capped zlib,
`packages/ebook/src/unzlib.ts`, over the repository's fflate). The PDF reader (PDF.js), search, read aloud, dictionaries, OPDS and the
demo UI are left out. Changed: `view.js` no longer opens PDFs and its `search()` and
`initTTS()` reject instead of loading the modules left out; `paginator.js` and
`fixed-layout.js` sandbox the book's frames without `allow-scripts`, so a book's scripts
never run; `epub.js` removes a page's scripts and the addresses of its objects and embeds as it reads
it (Trusted Types refuse a remote address set there, which left the page blank); `comic-book.js` takes a comic's pages by their extension in any case
(`PAGE01.JPG`). The folder's `README.md` repeats this record for the notices.

## Model library (packages/model-library)

The 3D editor's model library (docs/spec/scene3d.md, Model library) takes CC0 models from
Kenney kits and Poly Haven, listed per pack with their licence texts in
`packages/model-library/SOURCES.md` and `licences/`. `tools/model-library/import.mjs`
converts each one, and changes nothing else:

- Each model becomes one self-contained GLB (`files/models/<id>.glb`): the kit's GLB or the
  glTF with its `.bin` and pictures packed into one binary buffer, the pictures embedded as
  they came (PNG or JPEG, no re-encoding), with our own packer (`lib/glb.mjs`). Meshes,
  materials, animations and skins are kept as they are.
- Kenney kits are drawn at toy scale; the models of a kit are put under one new root node
  scaled by the kit's factor in `tools/model-library/picks.mjs` (for example 2 for the
  Furniture Kit, 0.4 for the Food Kit), so they come near real size in metres.
- Poly Haven models are taken at their 1k texture resolution, as the API serves them.
- The 40 models above 600 KB (all Poly Haven) had their pictures re-encoded on 2026-11-27
  with `tools/model-library/lighten-glb.mjs` (at most 1024 px a side, JPEG quality 82 where
  opaque, PNG where transparent, kept only when smaller): 45.1 MB → 33.1 MB in all, geometry
  and materials unchanged (docs/spec/fly-through.md, 4.1, Lighter library models).
- Thumbnails (`files/thumbs/<id>.webp`, 256 px) are our own renders of the GLBs.
- The `gladoffice-originals` pack (the stoneware bowl) is not copied: our own code makes it
  (`tools/model-library/sources/gladoffice.mjs`, `import.mjs gladoffice`), from no outside
  model, picture or scan, dedicated to the public domain with CC0 1.0 like the rest of the
  library (`licences/gladoffice-originals.txt`).
- The sample scene `scene-character-hello` (`files/scenes/`, listed in `scenes.json`) embeds
  the library model `kenney-people-character-female-c` from Kenney Mini Characters
  (https://kenney.nl/assets/mini-characters, CC0 1.0, licence text
  `licences/kenney-mini-characters.txt`). Its mesh, skin and clips are unchanged; the scene
  places, turns and lights it and plays its `emote-yes` clip in a loop.

## DjVu test fixtures (packages/djvu/tests/fixtures)

Small DjVu files and reference bitmaps made by GladOffice on 2026-11-12 with
`packages/djvu/tools/make-fixtures.ts`, which documents every step. The pictures are our own,
drawn in code (`packages/djvu/tests/pictures.ts`: a bitmap font, shapes and gradients), and Apache-2.0.
DjVuLibre 3.5.29's command-line programs (GPL; the Ubuntu packages djvulibre-bin and
libdjvulibre21, unpacked without root and run as programs only, never read, linked or shipped)
encoded them (`c44`, `cjb2`, `djvumake`, `djvused`, `djvm`, `djvmcvt`, `bzz`) and rendered the
reference bitmaps (`ddjvu`; the larger ones BZZ-packed with `bzz`). The shared-dictionary
document is encoded by our own fixture encoder (`packages/djvu/tools/jb2-encoder.ts`) and
rendered by `ddjvu` like the others. The `edge-*` IW44 pictures (odd sizes, detail up to the
right and top edges), `half-47x61c` (half-resolution chroma) and the `colour-pm44`/`grey-bm44`
files (the colour and grey pictures' chunks rewrapped as legacy FORM:PM44/BM44 files) and
`many.djvu` (24 pages bundled from the fixtures' own pages) were added the same way on
2026-11-13. No third-party content is in the
files.

## tiptap stylesheet

`apps/docs/src/renderer/tiptap.css` is the built-in stylesheet of `@tiptap/core` 3.31.0
(MIT, Tiptap GmbH), copied so that no editor writes it with `innerHTML` (Trusted Types,
`docs/spec/architecture.md`). One change: the gap cursor's border is `currentColor`
instead of `black`, as the UI rules allow no raw colours.

## 3D space bodies (packages/artboard/src/fly-through/space/bodies)

The built-in Earth, Moon, Mercury, Mars and Jupiter of the 3D space stage
(docs/spec/fly-through.md, 9.5) are textured with US government public domain maps
(Earth and Moon downloaded 2026-11-27, the planets 2026-11-28), resized with ImageMagick
and saved as WebP. No CC-BY or other licensed source is used (none from Solar System
Scope); the Sun is drawn by a shader, and Venus, Saturn, Uranus and Neptune are painted by
code (`bodies/procedural.ts`), with no picture.

- `earth-2k.webp` (2048 × 1024, quality 78) and `earth-1k.webp` (1024 × 512): NASA Earth
  Observatory, Blue Marble Next Generation, April 2004, `world.200404.3x5400x2700.jpg`
  (https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-base/april/world.200404.3x5400x2700.jpg,
  from https://visibleearth.nasa.gov/images/74218/). Credit: NASA Earth Observatory
  (Reto Stöckli).
- `earth-night-2k.webp` (2048 × 1024, quality 70): NASA Earth Observatory, Black Marble 2012,
  `dnb_land_ocean_ice.2012.3600x1800.jpg` (image record 79765). Credit: NASA Earth
  Observatory / NOAA NGDC.
- `moon-2k.webp` (2048 × 1024, greyscale, a 0.6 px blur, quality 55): the LRO LROC WAC
  Global Morphology Mosaic 100 m (June 2013), USGS Astrogeology ("Access Constraints: public
  domain"; https://astrogeology.usgs.gov/search/map/moon_lro_lroc_wac_global_morphology_mosaic_100m),
  read as a 4096 × 2048 PNG from the USGS planetary WMS
  (`planetarymaps.usgs.gov`, layer `LROC_WAC`). Credit: NASA/GSFC/Arizona State University
  (LROC team), USGS Astrogeology Science Center.
- `mercury-2k.webp` (2048 × 1024, greyscale, levels 2 %–72 %, a 0.6 px blur, quality 55):
  the MESSENGER MDIS global mosaic (Map Projected Basemap RDR, 166 m, end of mission, May
  2016), read as a 2048 × 1024 PNG from the USGS planetary WMS
  (`planetarymaps.usgs.gov/cgi-bin/mapserv?map=/maps/mercury/mercury_simp_cyl.map`, layer
  `MESSENGER`). A work of NASA and the USGS (US federal works, public domain); the USGS
  catalogue lists the MESSENGER MDIS global mosaics with "Access Constraints: public domain"
  (https://astrogeology.usgs.gov/search/map/mercury_messenger_mdis_global_color_mosaic_665m).
  Credit: NASA/Johns Hopkins University Applied Physics Laboratory/Carnegie Institution of
  Washington, USGS Astrogeology Science Center.
- `mars-2k.webp` (2048 × 1024, a 0.5 px blur, quality 68): the Viking MDIM 2.1 colorized
  global mosaic (232 m), read as a 2048 × 1024 PNG from the USGS planetary WMS
  (`…/maps/mars/mars_simp_cyl.map`, layer `MDIM21_color`). USGS catalogue: "Access
  Constraints: Public domain"
  (https://astrogeology.usgs.gov/search/map/mars_viking_colorized_global_mosaic_232m).
  Credit: NASA/JPL, USGS Astrogeology Science Center, NASA Ames.
- `jupiter-2k.webp` (2048 × 1024 from 3601 × 1801, quality 75): Cassini's Best Maps of
  Jupiter (Cylindrical Map), PIA07782, 2006
  (https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia07/pia07782/PIA07782.jpg,
  from https://science.nasa.gov/photojournal/cassinis-best-maps-of-jupiter-cylindrical-map/).
  NASA imagery, "generally not subject to copyright in the United States", texture maps
  included (NASA Images and Media Usage Guidelines,
  https://www.nasa.gov/nasa-brand-center/images-and-media/). Credit: NASA/JPL/Space Science
  Institute.

## Globe places (packages/artboard/src/fly-through/space/places.ts)

The countries' and regions' centres and fit altitudes in the 3D space stage's globe search
(docs/spec/fly-through.md, Places on the globe) are our own numbers, computed once at dev
time from Natural Earth's `ne_50m_admin_0_countries` (version 5, public domain,
https://www.naturalearthdata.com/about/terms-of-use/): for each admin-0 feature, the bounding
box of its largest piece and of the pieces within 2,500 km of it (longitudes unwrapped around
that piece), its centre, and the altitude at which every vertex fits a 16:9 frame at 42°
with a 15 % margin (0.01 to 2.5 Earth radii). No geometry, border or outline is shipped,
only the table (English name, type, lat, lon, altitude, aliases). Uninhabited and
disputed-zone features were left out (Antarctica is a continent; Ashmore and Cartier, Heard
and McDonald, the French Southern Lands, South Georgia, the Pitcairn Islands, the Indian Ocean
Territories, the British Indian Ocean Territory, Siachen, Somaliland, Northern Cyprus), and
some names were set to neutral short ones ("Mainland China", "Macau", "United States",
"DR Congo", "Côte d'Ivoire", "Czechia", "Timor-Leste" and others), with Natural Earth's
names kept as aliases. The seven continents' and four oceans' extents were set by hand.

## Map data (packages/geo/files, the geo pack)

`packages/geo/tools/build-data.mjs` writes the maps' data (docs/spec/map-element.md, 1) from
Natural Earth's GeoJSON in nvkelso/natural-earth-vector (version 5.2.0-pre, public domain,
https://www.naturalearthdata.com/about/terms-of-use/): `ne_50m_admin_0_countries` (each
country's id, ISO A2 code, English names, label point and outline), `ne_10m_admin_1_states_provinces`
(each state's country and English name and its outline) and `ne_10m_populated_places_simple`
(name, ASCII name, country, latitude, longitude and population). Outlines are simplified
(Douglas–Peucker, 0.01° for countries, 0.03° for states), rounded to 0.01° and stored as
deltas; every other field is left out. Borders are Natural Earth's default point of view with
the globe's rule (Globe places, above): Somaliland's and Northern Cyprus's outlines are merged
into Somalia and Cyprus (their states and places too), Siachen is kept as land of no country,
and a country takes the globe's neutral short name where the globe has one ("Mainland China",
"DR Congo", "United States" and others), Natural Earth's names kept as search names.

## Public holidays (packages/tools-core/src/holidays/data)

`tools/holidays.mjs` writes one file a country or region from the output of AHCal's generator (MIT)
of 2027-01-01, which reads python-holidays 0.111 (MIT, https://github.com/vacanza/holidays), the
holiday notices of China's State Council of 2008 to 2027 (gov.cn) and Unicode CLDR 47's English
names of states (docs/spec/holidays.md). The generator adds Chinese names and computes lunar dates
beyond python-holidays' tables. Changed here: only days off are kept (no observances), days and
weekends that differ from a government's list are corrected (the tables in the script), each
holiday's years are packed into one row, a state's differences are in its country's file,
"Macao" is spelled "Macau", and Traditional Chinese names are made from the Simplified ones with
OpenCC (the local ones for Hong Kong, Macau and Taiwan). Three territories without any public
holiday are left out.

## Spelling dictionaries (packages/fonts/dict, the dict pack)

`tools/spell-dicts.mjs` copies Chromium's Hunspell dictionaries from
https://chromium.googlesource.com/chromium/deps/hunspell_dictionaries at commit
cee14e319bb7603a1157bb4d1e216be64ee82b77 (the `.bdic` versions Electron 45.7.0 asks for; the
files are byte-equal to Electron 45.7.0's `hunspell_dictionaries.zip`). Contents unchanged.
Each language's newest `.bdic` (47; the older `sh-3-0`, `sr-3-0` and `uk-UA-4-0` and the test
`xx-XX` left out) is renamed to lower case (`en-US-10-2.bdic` → `en-us-10-2.bdic`), the name
Electron requests; every other file of the repository but its scripts (`*.py`,
`codereview.settings`, `.gitignore`) keeps its name and path under `source/`. Licences:
NOTICE.md, Spelling dictionaries.
