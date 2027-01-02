<!-- SPDX-License-Identifier: Apache-2.0 -->

# Fonts

One font system for every editor (Docs, Sheets, Design, Website & App, Slides, PDF): one
catalogue, one loader, one picker. A user sees the same fonts, in the same groups,
wherever they choose a font.

## Font names

A document keeps any name a real font has ("Rock & Roll", "Hoefler Text's", "M+ 1p"): 1 to
100 characters, but no control character and none of `" \ , : ; { } < >` (`FONT_FAMILY`,
`isFontFamilyName` in `packages/artboard/src/text/runs.ts`), which would end a quoted name, split
a font list or start markup. The ops, the reader and the published `.glad` schema take the same
names; an op given a CSS list ("Inter, sans-serif") takes its first family. A style writes a name with `cssFamily` or `fontStack` (`@gladoffice/fonts/fallback`), which
quote it, and markup escapes it. Acceptance (`glad-limits.test.ts`): `keeps the names fonts have,
and refuses what is none`, `takes the first family of a list, and no colours past the last category`.

## Two groups

Every font picker lists two groups, then the fonts the open document names that are in
neither (under "In this document", shown as unavailable, so the current font is always
visible). An Office family with a metric-compatible face is never shown as unavailable:
it is listed under GladOffice fonts (below):

- **On this device**: fonts installed on the user's machine.
  - Without any permission, the picker probes a fixed list of about 40 common Office
    and system families (`packages/ui/src/font-list.ts`, ordered for the UI language)
    with `new FontFace(name, 'local("name")').load()`, and lists those that load. This
    works in every browser. `local()` matches a face's full or PostScript name, so every
    known spelling of a family is tried. The document's own fonts are probed too, so an
    installed one is listed here rather than as unavailable.
  - The picker also offers a "Show all fonts on this device" row where Local Font
    Access exists (Chromium). It calls `queryLocalFonts()` only from that click. A
    denial is not remembered: the row stays, and the next click asks again. Firefox and
    Safari hide the row.
  - Once access is granted, every installed family is listed, deduplicated with the
    probed ones. Code that must never prompt (exports, `sfntBytes`) reads device fonts
    only when access is already granted.
  - A family that is also a GladOffice font is listed only under GladOffice fonts: that is
    the face the editors draw.
- **GladOffice fonts**: the self-hosted families in `packages/fonts` (fetched from Google
  Fonts or an upstream release at authoring time only, served from our own domain:
  the font site `font0.gladoffice.com` in the deployed build, the app's own `fonts/`
  folder otherwise; architecture.md, Fonts site). They are always available and look
  the same on every machine.
  - **Office families** (owner decision, 2026-11-12). The group starts with the Office
    families GladOffice draws everywhere with a bundled metric-compatible face
    (`metricCompatible`, `packages/fonts/src/metric-compatible.ts`): Calibri (Carlito),
    Cambria (Caladea), Arial (Liberation Sans), Times New Roman (Liberation Serif) and
    Courier New (Liberation Mono), in that order. The aliases Helvetica, Times and
    Courier are listed the same way only when the document names them. An Office family
    the device has (probed, or listed after access) stays under "On this device" and is
    not repeated here.
  - Each such row shows the Office name and, after it in secondary text, the face that
    draws it ("Calibri" then "Carlito"); the note is a font name, so it needs no
    translation. The row previews the Office name, so it shows the bundled face where
    the editor has declared it and the UI font otherwise; the picker never downloads a
    face for it.
  - Picking the row writes the Office name ("Calibri", never "Carlito") into the
    document, so docx, pptx and xlsx name Calibri and Office draws the real font. The
    editors draw it with the metric-compatible face, as they already do for a document
    that names it (Rendering and saving, per editor); the PDF editor embeds a subset of
    the face's TrueType file when the device gives no bytes for the Office family.
  - The face names (Carlito, Caladea, Liberation Sans, Serif and Mono) are never offered
    as families of their own: the device group leaves them out unless the document names
    one.
  - Like the device group, these rows are hidden while a Design filter is on.

Each row previews its own face, except families shipped as one large file per weight
(`whole` in the manifest), which show their name in the UI font. A search box filters
both groups. Among the GladOffice fonts (`searchFonts`) the families the query names come
first (libraries.md, 10, Search order; owner decision, 2026-12-02): the name is the query, starts with it at a word boundary, or holds every query word as a whole word
("lora" names "Lora", not "Flora"); then the rest, each group by popularity. Only the order changes, and the limit cuts after it.
The order's code (`@gladoffice/i18n/search-rank`) is not part of an editor's first open: the
picker loads it with its first search (`loadFontRank`; Docs also fetches it while idle after
the first open, kindBuild `likelyAfterOpen`), and until it is in, or when its load fails, the
list keeps the popularity order, and the next search tries again.
Acceptance (`packages/fonts/tests/catalog.test.ts`, `catalog-rank-failed.test.ts`): `the family the query names comes
first`, `names first changes only the order of the fonts`, `until it is in, the popularity
order alone; once in, names first`, `keeps the popularity order and is tried again on the next search`. Design keeps its category, script and CJK-style filters in the same picker;
they apply to the GladOffice fonts, and the device group (which has no such data) is hidden
while one is on.

The picker is one listbox: the search box keeps focus, ArrowUp and ArrowDown move through
the options (`aria-activedescendant`), Enter picks one. It carries no translations: its
English strings (`FONT_PICKER_STRINGS`) go through the host editor's translate function,
so each editor's dictionaries cover them.

Acceptance:

- `every editor's font picker lists device fonts and GladOffice fonts in the same groups`
- `common device fonts are found without a permission prompt`
- `device font enumeration asks only from its own click and asks again after a denial`
- `a browser without Local Font Access hides the enumeration row and keeps the probed fonts`
- `the font the document uses is listed even when neither group has it`
- `without Office fonts installed the picker lists the Office families under GladOffice fonts with their faces`
- `an installed Office family is listed only under On this device`
- `picking an Office family writes its Office name, never the face's`
- `a document's Office family is not shown as unavailable and its alias is listed once`
- `the metric-compatible faces are never listed as families of their own`
- `the PDF editor embeds the metric-compatible face for an Office family the device does not give`

## The package

`packages/fonts` (`@gladoffice/fonts`, Apache-2.0) owns everything shared:

- the hosted font files, `manifest.json` and per-family `faces.json` (moved from
  `packages/artboard/fonts`; `packages/templates/tools/fonts/fetch.mjs` writes here);
- the catalogue (families, categories, scripts, weights, `whole` flag);
- `fontFileUrl(slug, file)` (`src/urls.ts`), the one place a hosted file becomes a URL:
  `<font base>/<slug>/<file>`, where the font base is the font site, the build's own
  `fonts/` folder, or the package's own `hosted/` folder under a dev server or in unit
  tests (architecture.md, Fonts site). Every font request, from the loader, `sfntBytes`,
  the picker, exports and printing, goes through it. The font files, named by their
  content hash, are never bundled as modules or hashed assets;
- `ensureFont(family, weight?, text?)`, which loads only the faces and
  unicode-range shards needed, through the CSS Font Loading API (never blob URLs: the
  desktop CSP has no `blob:` in `font-src`). The faces are declared as `@font-face`
  rules with our own URLs in stylesheets and loaded with `document.fonts.load()`,
  not as `FontFace` objects: the PNG export, the PDF page picture and the presenter's
  audience window read `document.styleSheets` to carry fonts along, and `FontFace`
  objects cannot be read back or cross into another document. Each batch adds a
  stylesheet without reparsing earlier declarations, so loading
  more families preserves the faces already drawing text;
- device fonts: the probe list, `queryLocalFonts` access and `FontData.blob()` bytes
  (moved from `apps/pdf/src/engine/text/util/localFonts.ts`), matching a face inside a
  collection (`.ttc`) by its PostScript name;
- `sfntBytes(family, weight, text)`: the bytes PDF writers need. For a GladOffice font it
  decodes WOFF2 to TrueType/OpenType (`src/woff2.ts`: fontkit's WOFF2 reader and Brotli
  decoder, and our own rebuild of the transformed `glyf` and `loca` tables;
  the rebuilt glyph data uses long offsets when it outgrows short `loca`, keeping
  Hangul and other outlines intact. A
  WebAssembly build of Google's woff2 cannot run under the app's CSP, since its embind
  glue calls `new Function`), pins a variable font to the requested weight (its other axes to their
  defaults) and subsets it to `text` with the existing HarfBuzz subsetter. GladOffice fonts
  are cut by unicode-range into several files and a font cannot be merged back from
  them, so the result is one subset per file the text touches, each with the
  characters it draws (as the browser chose the file: the last declared one covering
  the character). For a device font it reads `FontData.blob()` and subsets. It refuses
  a face whose OS/2 `fsType` forbids embedding (Restricted License, or Bitmap embedding
  only) with the reason `restricted-license`, and gives `unavailable` when no bytes can
  be read; the exports name the font in their notice;
- the shared Svelte picker (`FontPicker`), used by every editor. PDF's React chrome
  mounts it through its existing Svelte bridge (`SvelteFeature`).

Heavy parts (the WOFF2 decoder, HarfBuzz, large catalogues) load on first use, never
in the shell's initial JavaScript.

Acceptance:

- `GladOffice fonts load only the faces and shards the text needs, from our own domain`
- `scrolling templates keeps earlier fonts loaded`
- `fonts load from the font base URL`
- `static CJK families keep Google's unicode-range slices`
- `every hosted CJK family has unicode ranges instead of whole files`
- `static CJK slices remain previewable and produce glyph-complete export subsets`
- `a short Chinese title downloads only its static CJK slices`
- `a WOFF2 GladOffice font becomes subset TrueType bytes at the requested weight`
- `WOFF2 decoding rebuilds the same glyphs and tables as Google’s decoder`
- `a device font inside a collection is read by its own face`
- `a font whose license forbids embedding is not embedded and the reason is shown`

### Fetching hosted fonts

`node packages/templates/tools/fonts/fetch.mjs` downloads Google's WOFF2 files at
build time. Static and variable CJK families both keep Google's complete set of
unicode-range slices, including the separate Latin, kana and Hangul coverage. The
old whole-file fallback for the hosting file budget is removed: the dedicated font
site has room for the slices. A family stays `whole` only if Google's modern-browser
CSS supplies no unicode-range slices. The 2026-10-15 refresh found no exceptions:
all 52 formerly whole families have slices, and no hosted family is now whole.
The picker previews every sliced family through the existing loader.

Use `--whole` to refresh only the manifest's whole families, or repeat `--family NAME`
to refresh selected families again; `--plan` lists the requested faces without writing
assets. A selected refresh preserves all other families and the selected families'
hosted weights and scripts. Obsolete font files are removed after each successful family
refresh.
Besides the templates' families, the fetcher keeps the editor's defaults, the authoring
families and `STYLE_FAMILIES`, the faces the style library pairs before any template uses
them (BIZ UDGothic, terminal-session's fixed-width Japanese, 2026-12-07). A family's category
is Google's, except `MONO_FAMILIES`, fixed-width faces Google files as sans (BIZ UDGothic),
which the manifest lists as `mono` for the picker's Mono filter and the generic fallback.
A family the manifest does not have yet gets a slug on the open font site,
`font1-<slug>` since 2026-11-19 (`newFontSlug`; architecture.md, Fonts site): `font0` keeps
its families and takes no new one. A family already hosted keeps its folder.
The hosted folder is not in git: after a refresh, `bun run assets:pack` pins the new files
and `bun run assets:upload` publishes them, and `node tools/packs/packs.mjs prune <path>`
unpins the removed ones (architecture.md, Large files outside git).
WOFF2 bytes, OpenType features, hinting and font names stay exactly as Google serves
them; no local subsetter or renaming is involved. Content hashes name the files,
`faces.json` retains Google's range order, and each family retains its license.

Subsetting is modification under the [OFL FAQ, sections 2.6–2.8](https://openfontlicense.org/ofl-faq/).
We redistribute Google's existing webfont slices without altering them. Reserved
Font Names found in the family licenses are recorded in `ASSET-MODIFICATIONS.md`;
any future local modification or renaming needs a separate decision.

The 2026-10-15 refresh used Node 24.21.0 and the Chrome 130 user agent in the fetcher.
It replaced 71 WOFF2 files (126,508,132 bytes) with 7,714 upstream slices
(156,778,040 bytes; median 15,886 bytes). Across all 356 families there are now
10,573 WOFF2 files, totaling 272,005,184 bytes (11,286 hosted files including face
lists and licenses). A four-character Ma Shan Zheng title (U+6625 U+65E5 U+5C71 U+6C34) touches three slices totaling
169,532 bytes. Measured Chromium first use in Design also loads the Latin slice:
four files, 182,772 bytes instead of the former 3,247,616-byte file (94.4% less).
The initial face-list request is additional (94,001 bytes before HTTP compression).

Google's sliced webfonts have narrower character coverage than its legacy whole
files in 43 of the 52 refreshed families. FontTools 4.63.0 cmap comparison found
43,226 formerly mapped code points absent in Cactus Classical Serif, 20,799 in
Chocolate Classical Sans, and smaller differences in other families. No affected
character occurs in the source templates using these families. Google's slices
retain the existing `vert`, `vrt2`, `palt`, `kern` and `vkrn` feature tags wherever
the former whole faces had them. No local patch fills the upstream coverage gaps;
characters absent from the selected family use the editor's existing fallback.
Before/after renders of source templates using Ma Shan Zheng, ZCOOL QingKe HuangYou,
LXGW WenKai TC and Cactus Classical Serif differ in at most 0.028% of pixels
(LXGW is identical), with no new text overflow.

### Italics and variable axes

Google serves a variable family pinned to the axes a request names; the fetcher used to
name only `wght` and no italics, so every other axis sat at its default and italic text
was the upright face slanted by the browser. Since 2026-10-22 it hosts more, by rule:

- **Italics** of a family whose template text is italic (a box's `italic` or a run's),
  and of the families in `KEPT_ITALICS` (hosted since the 2026-10-22 refresh, so a
  refresh keeps them). The request is `ital,wght@0,…;1,…` with the italic weights Google has for the
  family (`iw` in `catalog.json`). An italic file is its own face: `italic: true` in
  `faces.json`, `font-style:italic` in every rule written from it, and `italic: true` on
  the family in the manifest. Other families keep the slanted upright face.
- **The width axis** (`wdth`) of every hosted family that has one, except the Noto
  script families (fallbacks, never chosen for a width): the face carries
  `stretch: [lo, hi]` (percent) and its rules `font-stretch:lo% hi%`, so CSS
  `font-stretch` selects a width inside the range.
- **Other axes** of the families in `AXIS_FAMILIES`: Fraunces (`opsz`, `SOFT`, `WONK`),
  Bodoni Moda, Newsreader, Playfair and Big Shoulders (`opsz`).

The manifest records the hosted axes other than `wght` per family
(`axes: { wdth: [62, 125], opsz: [9, 144] }`): the editor offers the width control and
the validator checks `fontStretch` and `fontVariation` against it. The ranges and the
italic weights come from Google's family metadata (`fonts.google.com/metadata/fonts`),
written into `catalog.json` by `fetch.mjs --catalog` (the `a` and `iw` fields).

Optical size is never automatic. Every text box sets `font-optical-sizing:none`, so a
family hosted with `opsz` draws its default optical size, as it did when Google pinned
the axis, unless `fontVariation.opsz` names one; PDF subsets are pinned to the same
instance. An import that wants a browser's automatic optical sizes writes `opsz` equal
to the font size in px. A face whose `font-style` is an oblique range (`oblique 0deg 15deg`,
a `slnt` axis) is hosted as upright (`slnt` stays an axis); italic text in it is slanted like
any upright face.

The hosted files are Google's own, unchanged; only more of them are kept. Big Shoulders
Display, a family name Google retired, is Big Shoulders at `opsz` 72.

The 2026-10-22 refresh (with the families below) hosts italics for 42 families,
the width axis for 16 (Anek Devanagari, Anybody, Archivo, Bricolage Grotesque, Cabin,
Fredoka, IBM Plex Sans, Instrument Sans, League Gothic, Martian Mono, Nunito Sans,
Open Sans, Playfair, Roboto, Saira, Tektur) and other axes for six families (the five
above and Recursive, removed 2026-11-01). Refreshing 48 hosted families added 247 files and 8,011,628 bytes; the font site grew from 15,621
to 16,060 files (budget 20,000) and from 358,800,896 to 370,190,108 bytes of WOFF2. A
selected refresh keeps the scripts a family already hosts, so no subset is dropped.

Acceptance:

- `a variable family is requested with its extra axes and italics in Google's tag order`
- `italic and width faces are recorded in faces.json and the manifest`
- `an oblique-range face is hosted as upright`
- `an italic face is declared with font-style italic and a width face with its stretch range`
- `faces for a weight follow the style: italic faces for italic text, upright otherwise`
- `a PDF subset is pinned to the text's width and axes`

### Hand-drawn families for authoring

`AUTHORING_FAMILIES` in the fetcher lists hand-drawn and playful families offered to
template authors before any template uses them (2026-10-19, 25 Google families covering
Latin, Cyrillic, Greek, Hebrew, Thai, Japanese and Korean; AUTHORING.md lists them by
script). They keep every subset Google serves for them, since no template text says yet
which ones are needed. The first fetch added 833 files (11.8 MiB).

**Virgil** (Excalidraw's hand, OFL-1.1, Reserved Font Name Virgil) comes from
[excalidraw/virgil](https://github.com/excalidraw/virgil) at commit `3d4c829`: its one
WOFF2 (61,248 bytes; Latin, Latin Extended, Cyrillic and Greek) is served unchanged as a
single face, so the reserved name stays. Kose is already hosted as Xiaolai SC (below).

### The math font (2026-11-03)

Equations need a font with an OpenType `MATH` table for their stretchy parts: the
piecewise brace, matrix brackets, tall radicals and large operators grow from its glyph
variants and assemblies, and the `ssty` feature gives scripts their smaller forms.
Without one Chromium draws them at text size. Windows has Cambria Math and macOS STIX
Two Math, but Linux and ChromeOS usually have neither, so GladOffice serves **STIX Two
Math** itself (owner decision, 2026-11-03):

- Source: [stipub/stixfonts](https://github.com/stipub/stixfonts) release `v2.13b171`
  (commit `744a22a`, the latest release; the later tag `v2.14` has no font files),
  `fonts/static_otf_woff2/STIXTwoMath-Regular.woff2`, 551,908 bytes, SHA-256
  `094191335def3f0452c81ec0713cfc2f29bb6af8cecbf79b60881fbf2db97562`, with the
  repository's `OFL.txt` (OFL-1.1, Reserved Font Name "TM Math"). Served unchanged as
  one whole face (`stixtwomath/`, weight 400, no unicode-range): slicing or subsetting
  would cut the glyph variants the `MATH` table reaches only through glyph ids.
- It is a hosted family like the others (manifest, `faces.json`, licence, `font.css`,
  zip, notices), marked `math` in the manifest: no font picker, ribbon font box or
  design font list offers it (`FONT_CATALOG` leaves it out). `MATH_FAMILY`
  (`@gladoffice/fonts`) names it.
- Docs declares it only when the document holds an equation (an inline formula or a
  display equation): on open, insert, paste, AI edits and undo alike, from the steps
  that add one (`watchEquations`, `apps/docs/src/renderer/gladoffice-fonts.ts`). A
  document without one never fetches its face list. The face itself downloads only when
  an equation draws in it: the equation stack is `'Cambria Math', 'STIX Two Math',
serif`, so a machine with Cambria Math draws in that and never fetches the file.
- The Docs PDF export's page pictures carry it whole when a page's equations name it
  (docs-pdf-export.md), so the PDF draws the same tall brace.
- Slides, Design and Sheets draw an inserted equation once, into a picture from a
  `data:` SVG, which sees no web font. Their Equation dialogs use the same stack as Docs
  (`MATH_STACK`, `@gladoffice/fonts`) and declare the math font when they open, so the
  preview draws as the picture will. Their `<math>` element inherits that stack: the
  browser's own `math { font-family: math }` would otherwise skip it (until 2026-11-06
  their pictures drew in the browser's default math font, never in the stack). When the preview drew in the math font (the device
  has no Cambria Math), the picture's SVG carries that face whole as a data URL
  (`mathPictureCss`); otherwise it carries none and draws in the device's Cambria Math.
  The face is fetched once per page.

Acceptance:

- `the math font is hosted whole with its MATH table and kept out of the picker`
- `the math font loads from the font base URL`
- `the math font is declared only when the document has an equation` (Docs)
- `the font site carries the math font with its stylesheet and download`
- `a page picture with an equation carries the math font whole` (Docs PDF)
- `an equation picture carries the math font only after the page drew in it`
- `the equation picture's SVG holds the math font face`
- `a piecewise brace grows to its rows in the math font` (E2E, Chromium:
  `fixtures/docs/16-equations.docx`)

### Website families (2026-10-22)

Twenty Google families were hosted on 2026-10-22 for website templates, before any
template used them: Alegreya SC, Alegreya Sans, Anybody, Archivo Narrow, B612, B612 Mono,
Besley, Bevan, Cardo, Chivo Mono, Cormorant SC, Cormorant Unicase, Cutive Mono, Fragment
Mono, League Gothic, Michroma, Sorts Mill Goudy, Spline Sans, Spline Sans Mono and
Syncopate. Templates use all of them now, so the fetcher keeps them as it keeps any
template family. All are OFL-1.1 without a Reserved Font Name except Syncopate
(Apache-2.0). Recursive, hosted at the same time, was removed on 2026-11-01 when no
template used it.

### Slicing non-Google families

`packages/fonts/tools/slice.py` builds pinned upstream TrueType/OpenType releases
into the same hosted format. The first profile, `tools/xiaolai.json`, pins
[lxgw/kose-font v3.126](https://github.com/lxgw/kose-font/releases/tag/v3.126),
the latest release checked on 2026-10-15. Its assets are now `Xiaolai-Regular.ttf`
and `XiaolaiMono-Regular.ttf` (formerly `XiaolaiSC-Regular` and
`XiaolaiMonoSC-Regular`). GladOffice lists them as **Xiaolai SC** (handwriting) and
**Xiaolai Mono SC** (mono); internal upstream names stay Xiaolai and Xiaolai Mono.
The unmaintained Japanese variant is excluded. Both carry Simplified Chinese,
Latin, kana (`japanese`) and Hangul (`korean`) tags and the CJK calligraphy style.
The fixed translation mapping in template-semantics.md stays unchanged: adding a
family does not replace the default for its category or rewrite translations.

Reproduce from the repository root with a build-only venv under the user's cache:

```bash
python3 -m venv ~/.cache/gladoffice-fonts/venv
~/.cache/gladoffice-fonts/venv/bin/pip install -r packages/fonts/tools/requirements.txt
~/.cache/gladoffice-fonts/venv/bin/python packages/fonts/tools/slice.py packages/fonts/tools/xiaolai.json
~/.cache/gladoffice-fonts/venv/bin/python -m unittest discover -s packages/fonts/tools -p 'test_*.py'
```

A family new to the manifest is written to `hosted/font1-<slug>/` (`hosted_slug`, the open
font site; architecture.md, Fonts site); one already hosted keeps its folder.
The profile pins each download's SHA-256, including OFL.txt. Cached downloads are
verified before use. A future non-Google family supplies another profile with its
source, license, family names, categories, subsets and static font assets. Check
its license and Reserved Font Names before choosing the displayed names. Google
refreshes preserve these separately sourced families.

The script retains the exact `hosted/notosanssc/faces.json` range table and order,
including its Latin/kana ranges. It appends disjoint ranges for source code points
outside that table, grouped by 256-code-point Unicode blocks (including Hangul and
rare Han), so no source cmap coverage is lost. Empty slices have no face. FontTools
`pyftsubset` keeps all layout features (`--layout-features=*`), legacy kerning,
hinting and name records (after any required RFN renaming), with stable timestamps. This retains `vert`, `vrt2`,
`palt` and `kern` when present and their substitution glyphs; v3.126 actually has
`vert` and `dlig`, plus `calt` in the proportional face, and no GPOS table.
Files use the first 16 hex digits of their SHA-256; faces.json records full hashes.
A refresh removes obsolete slices. `--output DIRECTORY` reproduces the assets in
another directory for comparison without changing hosted files.

OFL.txt has no Reserved Font Name declaration after its copyright statements.
The locally modified slices remain OFL-1.1, with the original license beside each
family. Source hashes and unicode-range WOFF2 slicing are recorded in
ASSET-MODIFICATIONS.md, the manifest and generated third-party notices.
Each family has 535 slices and preserves all 44,871 source code points. The
proportional slices total 13,971,908 bytes; the mono slices total 13,986,384 bytes.

Acceptance:

- `Xiaolai families have pinned sources and Noto SC ranges with complete script slices`
- `Xiaolai sample text loads only matching slices and exports glyph-complete subsets`
- `Xiaolai Hangul outlines survive WOFF2 decoding when rebuilt glyph offsets need long loca`
- `the picker filters and selects both Xiaolai families in GladOffice fonts`
- `locally sliced font notices include the pinned source and modification`
- `Xiaolai SC applies from the picker and exports subset PDF text and PPTX names` (Chromium)

#### Simplified Chinese authoring families

The four additional profiles use the same Noto SC range table, append uncovered
Unicode blocks and preserve each source cmap. Profiles pin the release downloads,
archive members and original license text by SHA-256. Multiple static weights share
one family and range table. ZIP releases use Python's archive reader; the Resource
Han Rounded 7z release requires the cross-platform `7z` command at build time.
Sources and extracted TTF files stay in the build cache, never in git.

Locally modified fonts with Reserved Font Names use a distinct displayed family
and internal family, full, unique and PostScript names. Copyright, attribution and
license records stay intact. No permission for retaining a reserved name is assumed.

**GladOffice WenKai GB**, from
[LXGW WenKai GB v1.530](https://github.com/lxgw/LxgwWenkaiGB/releases/tag/v1.530),
uses the mainland GB glyph forms, handwriting category and `kai` style.
Its OFL-1.1 license reserves LXGW and the author's Chinese names. The additional
webfont permission refers other platforms to the author for confirmation, so the
local slices use the distinct GladOffice name. Regular 400 and Medium 500 each
preserve 46,926 code points in 608 slices: 1,216 slices and 24,816,040 bytes total
(400: 12,162,356 bytes; 500: 12,653,684 bytes).

**GladOffice Joy Sans**, from
[Smiley Sans v2.0.1](https://github.com/atelier-anchor/smiley-sans/releases/tag/v2.0.1),
keeps its single, intrinsically oblique 400 face, display category and `hei` style.
OFL-1.1 reserves Smiley and the original Chinese family name; the local slices
use the distinct GladOffice name. Its 265 slices total 1,849,588 bytes and preserve
all 9,440 code points.

**Zhuque Fangsong**, from
[v0.212](https://github.com/TrionesType/zhuque/releases/tag/v0.212),
is serif, style `fangsong`, weight 400. Upstream only publishes prereleases; this
is the latest technical preview. LICENSE.txt is OFL-1.1 with no Reserved Font Names.
The internal technical-preview names remain intact. Its 276 slices total
5,774,212 bytes and preserve all 12,882 code points.

**Resource Han Rounded CN**, from
[v0.990](https://github.com/CyanoHao/Resource-Han-Rounded/releases/tag/v0.990),
uses the simplified CN variant, sans category, `round` style and weights 400/700.
This is GitHub's latest stable release; v1.910 is a separate CFF2 variable-font
prerelease. LICENSE.txt is OFL-1.1 and reserves only Adobe's Source, not Resource
Han Rounded, so the upstream family name remains. Each weight preserves 30,887
code points in 305 slices: 610 slices and 13,964,684 bytes total (400: 6,944,536
bytes; 700: 7,020,148 bytes).

Script tags follow the source cmaps, including Latin, Latin Extended, Vietnamese,
Greek, Cyrillic and kana; WenKai GB and Zhuque also cover Greek Extended.
Traditional Chinese requires at least 90% of the Big5 Han
characters absent from GB2312; partial overlaps alone do not advertise that script.
WenKai GB and Resource Han Rounded each cover all 8,678 such traditional characters;
Joy Sans covers 861 and Zhuque 3,338, so neither gets a traditional tag.
WenKai GB also covers all 11,172 modern Hangul syllables and all 49 Lisu characters,
and carries the `korean` and `lisu` tags. The new `Fangsong` picker filter is
translated with the other CJK styles. Existing template font mappings stay unchanged.
All four cover the 6,763 GB2312 Han characters. The built font site has 15,622 files,
below the 19,000-file budget, so no weight is dropped and the full WenKai GB edition
is retained.

Acceptance:

- `Simplified Chinese families have pinned sources and complete Noto SC slices`
- `Simplified Chinese sample text loads only matching slices and exports glyph-complete subsets`
- `the picker filters and selects the new Simplified Chinese families`
- `Simplified Chinese font notices include every pinned source and modification`
- `Simplified Chinese fonts apply from the picker and export subset PDF text and PPTX names` (Chromium)
- `test_multiple_weights_preserve_complete_cmaps_and_remove_obsolete_slices`
- `test_renamed_slices_replace_reserved_names_and_keep_license_records`
- `test_archive_members_must_match_pinned_hashes`
- `test_slices_preserve_pinned_cmaps`

#### The pixel Chinese family (2026-11-19)

Owner decision, 2026-11-19: pixel-style templates draw Chinese in **Fusion Pixel 12px**,
from [TakWolf/fusion-pixel-font 2026.11.10](https://github.com/TakWolf/fusion-pixel-font/releases/tag/2026.11.10)
(the latest release), OFL-1.1; it replaces the open question "DotGothic16 or another pixel
CJK face" for Chinese. One family only (KISS, file budget): the 12px proportional
Simplified Chinese build, `fusion-pixel-12px-proportional-zh_hans.ttf` from the release's
`fusion-pixel-font-12px-proportional-ttf-v2026.11.10.zip`. The 12px size is the one with the
most Han characters, and proportional Latin reads better in titles than monospaced. The TTF
build (outlines of the pixel grid) is the format the slicer takes; the OTB, BDF and PCF
bitmap builds are not web fonts. It is the first family on the second font site, as
`font1-fusionpixel12px` (architecture.md, Fonts site); the profile is
`packages/fonts/tools/fusion-pixel.json`.

LICENSE-OFL declares no Reserved Font Name, so the displayed name is the upstream family
name with its size, **Fusion Pixel 12px** (display category, `decorative` CJK style), and
the internal names (`Fusion Pixel 12px Prop zh-Hans`) stay intact. The font is built from
Ark Pixel, Cubic 11 and Galmuri, whose licences the release ships in `LICENSES/`; none
declares a Reserved Font Name. A profile's `bundledLicenses` (archive members, pinned by
SHA-256) follow the pinned license in the one shipped license file, each after a line
`=== <archive path> ===`, so every notice, the /licenses page and an export that
embeds the font carry all four texts unchanged.

The zh_hans build covers all 11,172 Hangul syllables, kana, Latin, Latin Extended,
Vietnamese, Greek and Cyrillic, 6,727 of the 6,763 GB2312 Han characters, and 7,885 of
the 8,668 Big5 Han characters absent from GB2312 (91 %), above the 90 % rule above, so it
carries `chinese-traditional`, `japanese` and `korean` too: 38,213 code points in all.
Slicing gives 492 slices, 1,885,416 bytes, so font1 holds 494 files with `faces.json`
and the license (limit 20,000).

Translations (template-semantics.md, Translations): a zh translation draws text in the
Latin pixel faces (Jersey 25, Pixelify Sans, Press Start 2P, VT323) and in DotGothic16 in
Fusion Pixel 12px; zh-TW keeps it, as it draws Traditional characters; ja keeps
DotGothic16; an English, French or Spanish translation of a template in Fusion Pixel 12px
takes Pixelify Sans.

Acceptance:

- `the pixel Chinese family is on font1 with its component licences`
- `Simplified Chinese families have pinned sources and complete Noto SC slices` (with the
  Fusion Pixel profile)
- `Simplified Chinese sample text loads only matching slices and exports glyph-complete subsets`
- `the picker filters and selects the new Simplified Chinese families`
- `Simplified Chinese font notices include every pinned source and modification`
- `a Chinese translation draws pixel faces in Fusion Pixel 12px`
- `test_bundled_licenses_follow_the_pinned_license_verbatim`
- `test_bundled_licenses_must_match_pinned_hashes`
- `test_slices_preserve_pinned_cmaps`

### Ten families for the picker (decision 2027-01-01)

Ten open families join the picker though no template uses them yet. All are on font1, all are
OFL-1.1 and none declares a Reserved Font Name, so slices keep the upstream names. The sizes
are the WOFF2 files' (each folder also has `faces.json` and `OFL.txt`).

| Family           | Source                       | Weights, italics, axes        | Scripts beside Latin                                     | Files | KiB   |
| ---------------- | ---------------------------- | ----------------------------- | -------------------------------------------------------- | ----- | ----- |
| Allo             | joshpuckett/allo v1.2.5      | 100–900, `ROND`               | Vietnamese, Cyrillic                                     | 7     | 607   |
| Google Sans      | Google Fonts v77             | 400–700, italics              | 21, among them Greek, Cyrillic, Hebrew, Devanagari, Thai | 50    | 2,091 |
| Google Sans Flex | Google Fonts v28             | 1–1000, `wdth` 25–151, `ROND` | Vietnamese                                               | 5     | 510   |
| Google Sans Code | Google Fonts v22             | 300–800, italics              | Vietnamese                                               | 12    | 251   |
| TikTok Sans      | Google Fonts v8              | 300–900, `wdth` 75–150        | Greek, Cyrillic, Vietnamese                              | 6     | 265   |
| Geist Pixel      | Google Fonts v1              | 400, `ELSH`                   |                                                          | 2     | 40    |
| Geist Serif      | vercel/geist-font v1.10.0    | 400, `ELSH`                   | Vietnamese                                               | 5     | 63    |
| Maple Mono       | subframe7536/maple-font v8.1 | 100–800, italics              | Greek, Cyrillic, Vietnamese                              | 14    | 488   |
| Redaction        | Google Fonts v1              | 400, 700, italic 400          |                                                          | 6     | 99    |
| Firjar           | Google Fonts v1              | 100–800, `wdth` 75–125        | Arabic                                                   | 3     | 69    |

110 font files, 130 files with the lists and licences, about 4.6 MB; font1 then holds 874
files (limit 20,000). The manifest has 421 families, 420 of them in the picker (STIX Two Math
is for formulas).

- **From Google:** `PICKER_FAMILIES` in `fetch.mjs` keeps every script Google serves for a
  family, except `LEFT_OUT`, subsets whose files have marks but no letters of the script
  (Syriac, Cherokee and others of the Google Sans families, and the italic Arabic of Google
  Sans): the picker would offer the family for text it cannot draw. Without the subset,
  Arabic text takes the script's fallback.
  Where Google's download listing has a licence without its copyright line, the fetcher takes
  `OFL.txt` of the google/fonts repository.
- **Sliced here:** `allo.json`, `geist-serif.json` and `maple-mono.json`. A profile's `ranges`
  names a hosted family whose Google ranges cut the font (TikTok Sans's six); the characters
  outside them go into one more slice, not one a block. A variable file keeps `wght` and the
  profile's `axes`, and the others are pinned to their defaults, as Google pins the axes a
  request does not name. Maple Mono is the edition without Chinese, its ligatures kept.
- **Not hosted:** `opsz` (never automatic, above), `slnt`, `GRAD` and `MONO` of these
  families, and Google's six separate Redaction 10 to 100 families.
- `ELSH` of Geist Serif changes no outline: it swaps the dots for squares (from 25),
  triangles (from 50) or hearts (from 75) through the font's required substitutions. In Geist
  Pixel it changes the shape of the pixels.
- **PDF:** glyphs a weight or an axis swaps in (`rvrn`, `rclt`) are not in the character map,
  so pdf-lib gave them the width of a square and no text. A face with such swaps is drawn as
  shaped text is (`embedFaces`). This was wrong before for hosted families too: `$` in Outfit
  and Montserrat Black, `€` in Rubik Bold.
- `patches/@pdf-lib%2Ffontkit@1.1.1.patch`: fontkit 1.1.1 could not read a reverse chaining
  lookup (GSUB type 8: a count was missing in its table), and one such lookup, Allo's
  fractions, stopped every layout in the font.
- Google and TikTok are named only as parts of font names; nothing suggests a link with them.

Limits, as for the other families: a PDF draws the code ligatures of Maple Mono as separate
characters (so do Fira Code and JetBrains Mono), and bold italic text in Redaction, which has
no such face, is thickened by the browser but not in a PDF.

Acceptance:

- `<family> is hosted on font1 with its weights, axes and OFL text` (each of the ten)
- `the picker lists the ten families under their category and script, each with a preview`
- `a script Google serves only shared marks for is not listed`
- `the families Google does not serve are sliced from pinned releases`
- `<family> exports glyph-complete subsets at its weights` (each of the ten)
- `characters a weight or an axis draws with another glyph keep their width and text in a PDF`
- `test_a_variable_family_keeps_its_weight_range_and_hosted_axes_only`
- `test_a_family_without_han_keeps_its_other_characters_in_one_slice`
- `test_slices_preserve_pinned_cmaps`

### Bundled metric-compatible faces: WOFF2 to draw, TrueType to embed (2026-11-10)

The metric-compatible Office faces ship with the app, not from the font site: Carlito GO,
Caladea and Liberation Sans, Serif and Mono, 20 files in one shared folder,
`packages/ui/src/fonts/{Carlito,Caladea,Liberation*}-*.ttf`, which every editor imports
as `@gladoffice/ui/fonts/<file>` (2026-11-12: Caladea and Liberation moved there from
`apps/docs/src/renderer/fonts/`, so no editor depends on another editor for them). Since
2026-11-10 (owner decision, to cut download size) each has a WOFF2 sibling of the same
name (`Carlito-Regular.woff2` beside `Carlito-Regular.ttf`), and **browsers draw from the
WOFF2 file**: every `@font-face` rule and `FontFace` that draws one of them names the
`.woff2` file with `format('woff2')` (`@gladoffice/ui/fonts/office.css`, Docs `fonts.css`,
Sheets `styles.css` and its cell aliases in `cell-font-fallback.ts`, the Office faces of
Design, Website & App and Slides in `packages/artboard/src/fonts/office.ts`). Opening a document downloads only WOFF2.

Docs and Sheets register these faces from one shared sheet, `packages/ui/src/fonts/office.css`,
imported as `@gladoffice/ui/fonts/office.css` (2026-11-12; Sheets used to import the whole
Docs `fonts.css` by a relative path). It also holds the two script subsets Sheets appends
to its canvas fonts, `Noto Sans CJK GO` and `Noto Sans Arabic` (their files moved beside
the Office faces); the Docs-only aliases stay in Docs `fonts.css`.

The TrueType files stay for the code that needs sfnt bytes: the PDF exports' embedded
faces (Docs `pdf-export/faces.ts`, Sheets `web/pdf-fonts.ts`, `pdf-faces.ts` of
Design and Slides, through `OFFICE_FACES`), the layout models and metric tests that
measure them, and the PPTX font tests. A browser fetches them only when a PDF export
embeds them. The Docs page pictures read the faces from the page's own
`@font-face` rules and so would get the WOFF2 file, which hb-subset cannot read: for a
bundled face they cut its TrueType sibling instead (`trueTypeSibling`), the same file the
export loads to embed the face, so the picture's hidden text keeps the face's metrics at
no extra download (docs-pdf-export.md, Pages). Decoding the WOFF2 file in JavaScript
instead made the 38-page export 40-100 % slower (2026-11-10). Each face file is read and
cut once per export, however many rules name it (Carlito draws a dozen Office aliases)
and however many pages there are (`pictureFaces`).

The WOFF2 files are built from the TrueType files, never edited by hand:
`node packages/fonts/tools/woff2.mjs` encodes every `.ttf` of that folder with
`woff2-encoder` 2.0.0 (MIT, Google's WOFF2 encoder with Brotli, compiled to
WebAssembly; a dev dependency the decoder tests already use, never loaded by the app).
A rebuilt TrueType file (`tools/patch-carlito-vi.py`) needs the script run again; the
test below fails until it is. The encoding is lossless: no subsetting, no hinting,
outline, metric, feature or name change, and no WOFF metadata block, so by the
[OFL FAQ, 2.2 and 2.2.1](https://openfontlicense.org/ofl-faq/) it is not a Modified
Version and the Liberation names (Reserved Font Name "Liberation") stay. Carlito GO is
already a renamed Modified Version (README of `apps/docs/src/renderer/fonts`, which also
holds the OFL text, `LICENSE-OFL.txt`); Caladea is
Apache-2.0. `ASSET-MODIFICATIONS.md` records the conversion and
`tools/web-notices/font-provenance.json` each WOFF2 file's hash.

Sizes (bytes, 2026-11-10): see the table in `ASSET-MODIFICATIONS.md` (Bundled
metric-compatible faces as WOFF2).

Acceptance:

- `bundled WOFF2 faces keep their TrueType glyphs, advances, line metrics and tables`
  (`packages/fonts/tests/bundled-woff2.test.ts`)
- `the bundled metric faces draw from WOFF2 and embed from TrueType`
  (Docs `fonts.css`, Sheets, `office.ts`; `OFFICE_FACES`, `faces.ts`, `pdf-fonts.ts`)
- `a page picture cuts a bundled metric face from the TrueType file the export embeds`
  (Docs PDF)
- `each picture face is read and cut once per export, however many rules name it`

## Rendering and saving, per editor

A document always stores the family **name** the user chose. Editors render it with the
GladOffice face when the name is a GladOffice family, with the device face when installed,
and otherwise with the existing fallback rules (metric-compatible Office faces, then
script fallbacks).

- **Late fonts** (2026-12-23). What an editor or the shell measured in a fallback face it
  measures again once the font has loaded: on `loadingdone` in Chromium and Firefox. WebKit
  (26.5) fires `loading` on `document.fonts` but never `loadingdone`, drops the listeners of a
  `document.fonts` nothing refers to, reads a face it is fetching as `error`, and can keep the
  set "loading" for minutes with nothing to load (docs-pdf-export.md, Pages), so `fonts.ready`
  comes too late. So code never listens to `loadingdone` itself: `onFontsLoaded`
  (`@gladoffice/platform/font-loads`) keeps the set and, until it has fired `loadingdone`,
  looks at its faces every 100 ms while it is "loading"; more loaded faces, and no others
  since the look before, count as a finished load. It serves Home's format bubbles
  (shell.md), the Sheets grid and ribbon, and Docs' ribbon, pagination, tab stops, line
  shrinks and canvas metrics. The Sheets ribbon waits while a folded group is open: measuring
  draws the groups anew, which closed a list open in one. A resized window waits too
  (`ribbon-fold.test.ts`: `keeps the list open in it when %s, and is measured again once it closes`). Docs cuts the sheets of
  Print, Export PDF and Page Preview once, so while a face is loading or a layout pass is due
  they wait for the faces (`facesLoaded`, at most 10 s) and for the passes after them: sheets cut
  in the fallback face lost the lines that moved over a page end. Acceptance:
  `packages/platform/tests/font-loads.test.ts`, `e2e/web/late-fonts.spec.ts` and
  `sheets-fonts.spec.ts` (`a Chinese workbook opens before its slow font, and redraws in it
once it arrives`).
  A font file that never comes holds nothing for good (2026-12-25). Face lists and the font
  bytes an export or a save embeds come through `fetchLive` (`@gladoffice/platform/fetch-live`),
  which gives a file up once its server has sent nothing for 15 s; a slow one that keeps coming
  arrives whole. The export then draws the text in the next face (Exports). Browsers set no such
  limit: with the font site silent, Docs' Export PDF never ended. Acceptance:
  `packages/platform/tests/fetch-live.test.ts`; `a font file whose server never answers is
unavailable, not waited for` (`packages/fonts/tests/package.test.ts`).
- **Docs.**
  - Picking a GladOffice font loads it and redraws the affected text. A document that
    names one loads it on open. A document with an equation declares the math font
    (The math font, above).
  - Families that Docs already maps to calibrated, size-adjusted faces for Word layout
    parity (the `* GO` aliases, `lineHeightFactor` in `packages/docs-core/src/line-metrics.ts`)
    keep that mapping, so existing documents paginate as before.
  - docx stores the name in `w:rFonts` (unchanged). Word without that font substitutes
    one, unless the document embeds it ([font-embedding.md](font-embedding.md)).
  - The font fields of the Font, Style and list dialogs are the shared picker, so they
    list the Office families with metric-compatible faces always (under On this device
    when installed, else under GladOffice fonts; Two groups). The ribbon's font box
    still completes from the common Office families and applies any typed name.
- **Sheets.**
  - The ribbon's font box and Format Cells' Font tab are the shared picker, loaded when
    one first opens (never in the first-open bundle). Opening Format Cells lists no
    device fonts by itself.
  - Picking a GladOffice font awaits its load (regular and bold, for the characters the
    selection holds) before the format applies, then clears Univer's font measurement
    cache and redraws the grid. Opening a workbook loads the GladOffice fonts its cells
    name, for the characters they hold, before the range paints. A cell that gets an
    GladOffice font any other way (paste, AI edits, the format painter, undo and redo)
    loads it the same way.
  - The grid's alias faces for Office families (`cell-font-fallback.ts`) load the same way:
    a family's faces are registered and loaded when a range, a pick or an edit first uses
    it, and the range waits for them before it paints. Opening a workbook waits only for
    the text-dingbats face every cell's chain ends in, never for an alias no cell uses
    (2026-12-14: WebKit looks up each `local()` name in turn, about 50 ms a name, so the
    whole table up front held every open for 12 s; `apps/sheets/tests/cell-font-aliases-on-use.test.ts`).
    A canvas-scoped alias (`__cell-scope Segoe UI`) redraws the cells of its family when it
    loads, as below.
  - Canvas text never starts a font download, and Univer measures each font string
    once (`FontCache`) and keeps each cell's layout. So whenever a font the grid has
    already measured finishes loading (Late fonts, above), Sheets drops
    Univer's measurements in that font, resets every sheet's cell layout and redraws.
    The Chinese, Japanese and Korean face and the Arabic one end every cell's chain, so
    either arriving drops all measurements.
  - A read range waits at most 3 seconds for its fonts, so a slow font (the 2.5 MB Chinese,
    Japanese and Korean face on a slow line) does not hold the opening: the cells show in
    a fallback face and redraw when it arrives.
  - xlsx stores the name (unchanged).
  - The print frame carries `@font-face` rules for the GladOffice fonts the printed range
    uses, and the grid's aliases for Calibri, Calibri Light (2026-11-29) and Aptos (the
    installed face, else the bundled Carlito, 2026-11-12). The printed text then has the widths the grid draws
    and the print layout measures with (Text running past the last column); without
    them a machine lacking Calibri laid the page out in Arial's wider metrics, so a
    run-on tail lost its last letters and Export PDF stretched Carlito to Arial's widths.
    It also carries the editor page's rules for the script subsets the grid appends to its
    canvas fonts (`Noto Sans CJK GO`, `Noto Sans Arabic`), which close the print stack
    before the generic family (2026-12-12). The CLI's office page expands those rules into
    GladOffice slices (docs-pdf-export.md); without them the frame laid CJK and Arabic out
    in the system's fonts (`print-pages.test.ts`: `the print frame carries the editor
page's CJK and Arabic fallbacks`).
  - Export PDF takes each family's bytes from `sfntBytes` (a GladOffice font, or a
    device font once access is granted and its license allows embedding). A family
    without bytes keeps its metric-compatible face, and the status message names it.
    Text no face covers falls back to GladOffice Noto Sans SC, TC, JP and KR, the UI
    language's script first, then to the family of its script (Script fallback, Docs and
    Sheets PDFs).
- **Design, Website & App, Slides.**
  - The picker adds the device group. `.glad` stores the name.
  - An installed family draws in its device face, also an Office family the editor
    would otherwise draw in its metric-compatible face (Calibri: Carlito). Opening a
    deck reports, in the same pass as its import report, the families that neither a
    deck's own fonts, the GladOffice fonts nor the device (probed, or listed once access
    is granted) can draw, for the font notice (Font substitution notice, below).
  - A saved design that uses a device font validates with a warning (others may see a
    substitute), as a deck already does. Templates stay GladOffice-fonts only: a template
    using any other family is still an error.
  - pptx and `.glad` store the name, and embed the fonts the user chose
    ([font-embedding.md](font-embedding.md)).
- **Embedding on save** (owner decision, 2026-11-24, Alpha): docx, pptx, .gladdoc and .glad
  can carry the fonts they use, off by default, chosen per font; device font bytes come
  from Local Font Access or, in the desktop app, its native font reader
  ([font-embedding.md](font-embedding.md)).
- **PDF editor.**
  - Inserted and edited text embeds a subset of the chosen face (GladOffice or device) via
    `sfntBytes`. It never embeds a whole font file. An Office family with a
    metric-compatible face that `sfntBytes` cannot give (not installed, or no access)
    embeds a subset of the bundled TrueType face instead (Calibri: `Carlito-*.ttf`, regular
    or bold), fetched from our origin on first use, so it no longer falls back to a
    standard PDF font.
  - Its CJK fallback uses the GladOffice Noto Sans SC, TC and JP families through
    `sfntBytes`; the bundled `NotoSansSC/TC/JP-Regular.ttf` files are deleted. It is asked
    for every character the Latin fallback lacks, as it has symbols too (→, ㎡, ①).
    `RareHan.ttf.gz` and `NotoSans-Regular.ttf` stay, since no GladOffice family covers
    them; they too are embedded only as subsets (HarfBuzz, as `sfntBytes` does).
    The command line's package carries the Noto Sans alone (decision 2027-01-01). Rare Han is
    downloaded the first time a text has a character only it draws, from the address the web
    build gives it (`packages/cli/src/rare-han-pin.ts`), with a line in the log, checked
    against its pinned SHA-256 and kept in the cache folder, as the OCR language data is
    ([pdf-agent.md](pdf-agent.md), OCR without the app). Without a connection that op is
    refused and says why; with `GLADOFFICE_LIBRARY_SITE=off` and no kept copy the characters
    are drawn as □ and the warning `font_missing` names the font. A checkout reads its own
    file. `packages/cli/tests/rare-han.test.ts`: `the font for rare Chinese characters is
downloaded once from our own site and checked`, `a PDF text downloads it only for a rare
character, and is refused without it`; `packages/cli/tests/packed-commands.test.ts`: `PDF
files, with the font for rare Chinese characters kept and, downloads off, missing`. `node tools/check-web-build.mjs` fails a web build without the file.
    Historical comparison on 2026-10-14, before the static CJK slice refresh above
    (the fonts' cmaps at weight 400, read with fontTools):
    - The bundled Noto Sans, the Latin fallback, maps 3,094 code points. The GladOffice
      Noto Sans lacks 1,433 of them (Greek Extended 233, Cyrillic and Cyrillic
      Supplement 204, Devanagari 128, combining marks 193, general and supplemental
      punctuation 186, Cyrillic Extended A–C 137, Latin Extended D–E 92, and others),
      and 538 are in no GladOffice family.
    - Rare Han maps 60,317 ideographs of CJK Extensions B–F. The regional fallbacks
      Noto Sans SC, TC and JP draw 0, 33 and 383 of them, the best single GladOffice
      family (Cactus Classical Serif) 27,068, and all GladOffice families together
      28,105; 32,212 are in none.
  - PDFium embeds one font program per PDF font, and the files of a GladOffice family
    cannot be merged, so each file the text touches is its own PDF font: text that
    spans files is drawn as consecutive text objects, one per file. Each file's subset
    grows with the characters asked of it; a grown subset is a new PDF font, so text
    already on the page keeps the one it was drawn with and only the grown file is
    embedded again. The subsets belong to one document: opening or closing a document in
    the editor starts them afresh, and so does each `applyPdfOps` run (CLI and MCP) when no
    other run is under way, so a document never carries glyphs of another one's text
    (runs that overlap, as MCP calls may, share the subsets until all of them end).
  - A fallback that cannot be loaded (offline) fails the edit with the download message,
    the Latin Noto Sans as much as the CJK ones; the coverage message is only for
    characters no loaded fallback has. The editor maps both errors in one place
    (`apps/pdf/src/app/error-message.ts`).
  - The subsets are prepared before an edit applies: picking a family waits for them,
    and so does typing in a run already drawn in its family's own face. An existing
    text object keeps its own embedded font for the glyphs that font has; the rest come
    from the run's family when it is a GladOffice font or an installed one the user has
    listed (prepared in the background once the run is selected, so typing never waits
    for it), else from the fallbacks.
  - Letters a font lacks. A letter counts as one the embedded font has only when both hold,
    whatever the font's kind (simple, Type0, Type 3, with or without `/ToUnicode`):
    the font itself gives the written code that letter, and the code draws a glyph of the
    letter's own. PDFium reads a code the font has no character for as the character of that
    number, so a read-back is no proof: a Chrome subset keeps the accent of "è" as glyph 0x43,
    which read as "C". Such a code is told by `FPDFText_HasUnicodeMapError`; in a simple font
    that numbers its glyphs from 1 (LibreOffice), by a letter that reads as what the Mac or
    the Windows encoding has at its code, where others do not. A code that draws nothing, or the outline that more than three characters
    share, is .notdef: Word keeps the codes of the letters it leaves out. The same holds for
    each key typed after the first, and text nobody edited keeps its codes.
  - A run's font is named with its style. Many programs embed a bold face that calls itself
    "Liberation Sans" and say only in `/BaseFont` that it is `LiberationSans-Bold`; the run is
    then in "Liberation Sans Bold" (or "… Italic"), so the ribbon's Bold is on and letters the
    font lacks are drawn bold, from the bold face of a GladOffice or Office family too. An
    italic run's come from the italic face, or from the upright one of a family that has none
    here (the faces for Calibri and the other Office families), never from a standard PDF font.
    Chinese and Japanese letters added to a bold run come from the bold face of the regional
    fallback, or from its regular one when the bold cannot be had (`Chinese added to bold text is
bold`, `familyFonts.test.ts`).
  - A device font that cannot be read (Local Font Access not granted) or whose license
    forbids embedding is drawn in the nearest standard PDF font, and a notice names it;
    an Office family with a metric-compatible face embeds that face instead (above).
    Picking a font never asks for Local Font Access; only the picker's own row does.

Acceptance:

- `picking a GladOffice font in Docs renders it and keeps calibrated families' layout`
- `Docs font dialogs list the Office families always and an uninstalled font only when the document uses it`
- `the marker font field lists the document's fonts and the Office families with their faces`
- `the ribbon font box applies an Office font that is not installed`
- `Sheets redraws cells in a GladOffice font once it has loaded`
- `a Chinese, Japanese, Korean or Arabic face that arrives late redraws cells in any font`
  (unit, `apps/sheets/tests/font-load-redraw.test.ts`)
- `a font that never arrives holds a read range for 3 seconds at most`
  (unit, `apps/sheets/tests/read-fonts-limit.test.ts`)
- `a Chinese workbook opens before its slow font, and redraws in it once it arrives`
  (E2E, `e2e/web/sheets-fonts.spec.ts`)
- `a cell pasted in a GladOffice font draws in that font`
- `a workbook naming a GladOffice font prints in that font`
- `the print frame lays Calibri, Calibri Light and Aptos out in Carlito when they are not installed`
  (unit, `apps/sheets/tests/print-pages.test.ts`)
- `a design may use a device font with a warning; a template may not`
- `an installed family draws in its device face and is not reported missing`
- `the PDF editor embeds a subset of a GladOffice or device font, never the whole file`
- `the PDF editor's CJK fallback comes from the GladOffice Noto families`
- `a letter the font only seems to have > Chrome: is drawn by another font`, and the same for
  LibreOffice; `cairo: letters the line already uses never change its font`
  (`apps/pdf/tests/app/text/fontKeeping.test.ts`)
- `the outline that many characters share is .notdef, whatever U+0000 draws (Word, Calibri)`
  (`apps/pdf/tests/engine/text/missingGlyph.test.ts`)
- `fallback subsets start afresh for each opened document`, `an offline Latin fallback
fails with the download message` (unit, `apps/pdf/tests/engine/cjk.test.ts`)

## Font substitution notice (owner decision, 2026-11-24)

When Docs, Sheets or Slides opens a file that names fonts drawn here with another face,
the shell shows one slim, dismissible strip below the editor, in the import strip's look:
"Some fonts in this document aren't available here and are shown with similar fonts."
Its Details button lists each substitution, one per line: "Calibri → Carlito (same
widths)", "Foo Sans → Noto Sans (different look)"; where the browser picks the face
itself the line says "a similar font" instead of a face.

- **What draws a family here** (`@gladoffice/fonts/substitution`, the one resolver every
  editor uses, also for embedding fonts):
  1. Its own face: a GladOffice font, an installed font (probed, or listed once access
     is granted) or the document's own embedded font. Not a substitution.
  2. A metric-compatible face (`metricCompatible`: Calibri and Calibri Light → Carlito,
     Cambria → Caladea, Arial and Helvetica → Liberation Sans, Times New Roman and Times →
     Liberation Serif, Courier New and Courier → Liberation Mono): same widths, so the
     layout is unchanged.
  3. Anything else: the editor's alias or fallback face (Sheets' cell aliases, Docs'
     fallback chain) or the browser's own choice. A different look.

  CSS generic families (`sans-serif`, `serif`…) are never listed.

- **Calibri Light is Calibri** (owner decision, 2026-11-29). Calibri Light, the major font
  of the default Office theme (a default deck's headings, a workbook's Title style), is
  drawn in Carlito like Calibri, so it counts as metric-compatible: "Calibri Light →
  Carlito (same widths)", and a file whose only substitutions are Calibri and Calibri
  Light shows no notice. Carlito has no light weight, so the text draws at the regular
  weight; the owner accepts that. Every editor really draws it in Carlito: Docs by its
  Carlito GO chain, Slides by the Office alias, and Sheets by the grid alias
  (`CELL_FONT_ALIASES`; Calibri Light was drawn in the browser's sans before, so its
  cells now keep Calibri's widths). An installed Calibri Light still draws itself and is
  no substitution. The rule is one entry in `metricCompatible`, so it also keeps the
  family out of the export notice (Exports) and lets the PDF editor embed Carlito for it.
  It is not an Office family row: the Office families under GladOffice fonts stay as
  listed (Two groups); Calibri Light appears in a picker only where it did before, when
  the device has it or the document names it.
  Other weight-named or look-alike families are **not** grouped by this rule and stay a
  different look: Cambria Math (STIX Two Math, then Caladea), Arial Narrow and Aptos
  Narrow (no narrow metric-compatible face is bundled; Sheets stands in Carlito at a
  size-adjusted 96 %) and the Avenir Next LT Pro Light and Demi cuts (Helvetica Neue
  stand-ins). A new weight cut joins only on an owner decision.
- **When it shows (the rule):** only when at least one substitution has a different look.
  When every substitution is metric-compatible there is no notice, since the layout is
  identical. When the notice shows, Details lists the metric-compatible substitutions
  too, marked "same widths", after the others.
- **Where the families come from:**
  - Docs: the run, style and default fonts (`collectDocFonts`) the canvas finds
    unresolved (`checkMissingFonts`), less GladOffice fonts. The status bar says the file
    opened; it no longer names missing fonts.
  - Sheets: the families the workbook's cell styles name, resolved against the grid's
    alias table (`cell-font-fallback.ts`). A new workbook and a CSV, TSV or JSON import
    report nothing: their fonts are the app's own.
  - Slides (and a design converted from Visio or Publisher): the deck import's own font
    pass (`deckFontSubstitutions`), computed once with the import report. The import
    strip no longer lists fonts; the font notice does. A `.glad` file is not reported.
- **Once per file.** Dismissing the notice remembers the file by its `OfficeFile.id`
  (the identity Recent files and version history use) with the set of its
  different-look families, in the shell settings (`shell.fontNotices`, the 200 most
  recently dismissed). The notice does not show for that file again until that set
  changes. A failed read or write of the setting only means the notice shows again. A new
  report of the same families leaves a shown notice as it is (`the font notice stays, with its
focused button, when the same fonts are reported again`,
  `apps/web/tests/components/font-notice.test.ts`).
- **When the file is written.** A person's Save As or export of a Docs or Slides document says it
  again beside "Saved" and names the fonts: "Not available here, so shown with similar fonts:
  Foo Sans → Noto Sans, Bar Serif". Only those the document still uses and this device still
  lacks: the editor is asked for its font list (`font-embedding`), and only when the opened file
  had a different look. No question and no wait: the file is written either way. Only a format that
  keeps the fonts' names says so: before one that draws the text (PDF, pictures, HTML) the user was
  asked already ([font-embedding.md](font-embedding.md), 10), plain text has no fonts, and a plain
  Save or an AI's says nothing (`Save As and an export name the fonts this device lacks, a plain Save and
an AI do not`, `apps/web/tests/workspace-save-fonts.test.ts`).
- **The file is never changed.** The document keeps every name as written (docx
  `w:rFonts`, pptx `a:latin`, `a:ea` and `a:cs`, xlsx `<font><name>`); only the
  drawing substitutes.
- **Lazy.** Each editor loads the resolver after the document opened; the shell loads
  the strip only when a report needs it, and the Details list on its first click.
- **Below the editor** (decision 2026-12-27). The notice comes a moment after the file, so it
  stands under the whole editor, status bar included, where nothing above it moves when it
  comes or goes. It takes its room from the editor and covers nothing; Details opens
  upwards, and the strip is at most 40 % of the panel (25 % on a phone), then it scrolls. In the tab order it
  stays before the editor.
- **Compact on phones** (owner decision, 2026-11-25). At 480 px wide or narrower the
  strip is one row: the text, Details and Close side by side, the text cut to three lines
  with an ellipsis (2026-12-25; one line showed only its first words). Details shows the full sentence (wrapped) above the list. The strip is
  the shell's, so Docs, Sheets and Slides get it alike; a 320 × 568 phone in German keeps
  room for the editor's panes.

Acceptance:

- `a family is drawn by its own face, a metric-compatible face or a different look`
  (unit, `packages/fonts/tests/substitution.test.ts`)
- `only metric-compatible substitutions need no notice; a real one lists them all`
- `Calibri Light is drawn in Carlito with the same widths and needs no notice`
  (unit, `packages/fonts/tests/substitution.test.ts`; Slides:
  `packages/artboard/src/fonts/loader.test.ts`; Sheets: `apps/sheets/tests/font-report.test.ts`
  and `apps/sheets/tests/cell-font-fallback.test.ts`)
- `the notice key changes only with the different-look families`
- `a dismissed notice stays dismissed for that file until its substitutions change`
  (unit, `apps/web/tests/font-notice.test.ts`)
- `Sheets reports cell fonts against its alias table` (unit, `apps/sheets/tests/font-report.test.ts`)
- E2E, Chromium (`e2e/web/font-notice.spec.ts`), for Docs, Sheets and Slides each:
  `a Calibri-only file shows no font notice`, `a missing font shows the notice with its
details`, `the notice stands below the editor and moves nothing above it`, `a dismissed notice does not come back when the file reopens`, `saving keeps
the font names as written`.
- E2E, Chromium (`e2e/web/font-notice.spec.ts`): `on a 320 px phone in German the font
notice is one row and Details shows the whole sentence`; and with the notice showing
  (its file names a font drawn with another face), `docs-mobile.spec.ts` de-320 `Docs phone
navigation Find and side panes recover from persisted wide state`, which checks the
  navigation, comments and Styles panes are usable.

## Script fallback (Design, Website & App, Slides)

A text box has one family, but its text may mix scripts: a Chinese translation keeps an
Arabic shop name, Thai or Devanagari words, Greek letters or Arabic-Indic digits from
the source. When the box's family is a GladOffice font and lacks a script the text uses,
the characters of that script draw in the GladOffice fallback for the script, on screen
and in every export alike:

| Script             | Fallback             |
| ------------------ | -------------------- |
| Greek, Cyrillic    | Noto Sans            |
| Arabic             | Noto Sans Arabic     |
| Hebrew             | Heebo                |
| Thai               | Noto Sans Thai       |
| Devanagari         | Noto Sans Devanagari |
| Han                | Noto Sans SC         |
| Hiragana, Katakana | Noto Sans JP         |
| Hangul             | Noto Sans KR         |

- The table (`packages/fonts/src/scripts.mjs`) is the one the template validator checks
  coverage with (a script and the catalogue tags that cover it, `SCRIPTS`). Coverage is
  decided by the family's tags in the manifest (Google Fonts subset names), which are
  coarser than its files: Noto Sans SC's files hold Hangul, yet it has no `korean` tag,
  so Hangul in it is written in Noto Sans KR. A character belongs to a script by its
  Unicode `Script` property; a combining mark (`Inherited`) goes with the character before it,
  and a sign Arabic or Devanagari shares with other scripts (the Arabic comma, the danda) is
  drawn as theirs, unless the text before it is of a script the table lacks: the danda of a
  Bengali text stays in its Bengali family. The baht sign is drawn as Thai text is. None of
  these signs makes a family lack a script (the validator's check), and punctuation, spaces and
  digits shared by all scripts (`Common`) stay in the box's own family. The fallbacks are sans faces whatever the family's category.
- **The CLI's npm package** carries, without the hosted fonts pack, a face for every script
  of the 21 UI languages except kana (owner decision, 2026-12-12; about 4.0 MB more): Noto Sans SC, Noto
  Sans KR (sliced like Noto Sans SC), Heebo, Noto Sans Arabic, Noto Naskh Arabic, Noto Sans
  Devanagari, Noto Sans Thai, Source Serif 4 for the music score PDF's words, and the
  variable Noto Sans (about 260 KB; every weight, so the headless image text draws bold;
  2026-12-12), in
  `pdf-fonts/<slug>/` with each family's OFL.txt. One list names them
  (`packages/cli/src/bundled-font-families.mjs`): the build copies them, and the CLI reads
  them when `GLADOFFICE_FONTS_DIR` or the checkout's hosted folder lacks a file (the PDF
  exports and headless text through the font core, the office pages' `/fonts/` route). In
  a checkout the same families are read from `packages/fonts/hosted`, so an empty
  `GLADOFFICE_FONTS_DIR` draws what the package draws. Noto Sans JP (kana) and Noto Serif
  SC stay in the hosted pack. Acceptance
  (`packages/cli/tests/bundled-fonts.test.ts`): `the package carries a face for every script
of the UI languages except kana`, `the font core loads Korean, Hindi and Thai faces without
the hosted fonts`, `a score PDF draws Korean, Hindi and Thai lyrics without the hosted fonts`.
- **Screen:** the CSS `font-family` of a run in a GladOffice family is the family, then
  the fallbacks in the order Noto Sans, Noto Sans Arabic, Heebo, Noto Sans Thai, Noto
  Sans Devanagari, Noto Sans SC, Noto Sans JP, Noto Sans KR, then `sans-serif`
  (`fontStack`). A fallback is declared (and its files fetched) only when some text on
  the page needs it: the editor, thumbnails, previews, print and text measuring
  (Keeping content) ensure the fallbacks of the text they draw. Families that are not
  GladOffice fonts (device, Office, a deck's own fonts) keep `'<family>', sans-serif` and the
  system's fallback, since their coverage is unknown.
- **PDF:** each fallback is embedded as a subset at the run's weight. The shared
  `@gladoffice/pdf-text` writer keeps RTL words together, resolves Unicode bidi levels
  with `bidi-js` for each laid-out line, and shapes directional runs with the existing
  `@pdf-lib/fontkit` OpenType engine. Arabic, Persian and Urdu keep their contextual
  forms and mark positions; Hebrew, numbers and punctuation keep their bidi order.
  Indic scripts and those of the Universal Shaping Engine (Devanagari, Bengali, Tamil,
  Khmer, …) are reordered by fontkit's shapers, whose published build needs the global
  `regeneratorRuntime`: `loadFontkit` (`@gladoffice/pdf-text/faces`, the one way every
  editor and the CLI load fontkit) loads `regenerator-runtime` with it, in the browser and
  in Node. Acceptance:
  `a fontkit layout of Devanagari reorders the vowel sign i before its consonant`,
  `music render PDF shapes Devanagari lyrics, which read back as written`.
  These words, and Thai's, are drawn as RTL ones are, glyph by glyph where the font puts
  them; before 2026-12-24 pdf-lib laid them out by advances alone, so marks stood beside
  their letters. A syllable whose glyphs are drawn out of reading order spreads its
  characters over them in reading order, one each and the rest on the last, so no glyph with
  a width is left without text (readers would show a space). A word in a stand-in face
  stands on the baseline of the text's own font, in every editor's PDF and the e-book's
  (`FaceSource.fallback`, docs-pdf-export.md, Faces). Acceptance: `shaped Hindi and
Thai glyphs carry their word in reading order`, `Hindi and Thai words extract as their text,
their glyphs where the font puts them`.
  Browser line breaks, alignment and fallback-face geometry remain authoritative.
  DOM measurement reads the union bounds of complete grapheme clusters: Firefox may give a base letter
  a zero-width range while its following mark carries the cluster width. Neither
  the base letter nor joining controls may disappear from exported text, including
  when a joining control contributes the first, empty rectangle. Acceptance:
  `grapheme bounds preserve base letters and joining controls in PDF words`.
  The PDF draws the shaped glyph IDs with their advances and offsets. Separate PDF
  character codes map to the glyphs and their original Unicode sequences, including
  ligatures and glyphs shared by different characters. Each directional run uses
  one positioned text array in visual order, which readers resolve back to logical
  text. Positioned marks and non-text components (such as separate Arabic dots)
  have vector outlines; marks also carry their original Unicode in blank glyphs
  at the baseline. Marks stack as browsers stack them: the ring of Thai's sara am under the
  tone mark, an Arabic vowel above its shadda whichever was typed first (`the ring of Thai's
sara am stands under the tone mark, the tone mark above it`).
  Ligatures draw once. In right-to-left text they carry one Unicode code per character; in
  left-to-right text one code carries them all, as a virama on a code of its own lay on the
  next glyph's virama and readers dropped one (`a Hindi glyph of several letters has one code
for them, so no virama lies on the next`). Letter spacing goes after each character a reader
  sees, its marks kept on it, and never between joined letters (`letter spacing moves Hindi and
Thai letters apart, their marks with them; Arabic stays joined`).
  Blank glyphs have a minimal positive advance, one PDF unit, cancelled by text positioning, so
  readers retain the first character of a ligature; at the full width of a space they take
  words apart (measured 2027-01-01 with PDF.js and poppler). The blank glyph is one without
  outline and width that the font has for a zero-width character, which every cut to text of
  these scripts keeps (an export cuts a fallback before the PDF does, `subset.ts`):
  PDF/UA lets a width differ by one unit from the font's. Noto Sans Arabic, the Noto faces of
  the Indic scripts and Thai, Liberation and most Office faces have one. Where a font has none
  (Cairo, Amiri, Rubik), its space is the blank glyph, one unit wide as well, and drawn in the
  invisible text mode (`3 Tr`), for which PDF/UA asks no width: it has no ink, and readers take
  its text all the same. Acceptance: `the widths a PDF gives the glyphs it shows are those of
their font, to one unit`. RTL word spaces are explicit.
  Text stays selectable and searchable in logical order. Both libraries are MIT,
  already included in the generated third-party notices; the existing HarfBuzz
  subsetter retains layout glyphs. All code and font bytes come from our own domain.
  Extraction acceptance uses both PDF.js and the repository's PDFium text reader:
  Arabic, Hebrew, Persian and Urdu phrases retain their spaces and reading order;
  PDFium also preserves the accented phrase exactly. Font subsets retain the blank
  space glyph for Unicode represented by positioned outlines and ligatures.
  Zero-width joiners and non-joiners affect shaping and keep their original Unicode
  mappings; they must not turn into word spaces when fontkit hides their outlines. Every
  downloaded slice of a face that draws some of the text gets them (`a joiner goes into every
slice of the text that has it, so Marathi keeps its eyelash ra`).
  Reader limitations: PDF.js may insert whitespace before a combining mark or
  omit it between directional runs; the mixed-line assertion compares its logical
  characters. PDFium guesses the base direction of mixed Latin/RTL lines and can
  reorder their runs and punctuation, despite correct positions and Unicode maps.
- **Docs and Sheets PDFs** (and the CLI's, the same code): the families are mostly Office
  ones, whose coverage is unknown, so after every other face an export tries the fallbacks
  of Arabic, Thai and Devanagari for the characters it holds (`scriptFaces`), regular and,
  for bold text, bold; italic text is slanted. Docs adds Hangul's; Sheets has its own CJK
  order. Hebrew, Greek and Cyrillic need none: Liberation draws them. The files are fetched
  only for a document with such text, once each: Arabic 162 KB, Devanagari 118 KB, Thai
  26 KB, Hangul only the slices its syllables touch. The e-book PDF takes its fallbacks
  from the same table (`fallbackText`). Acceptance: `Arabic, Hindi, Thai and Korean have
faces that draw them, bold ones for bold text; Latin asks for none` (Docs), `Arabic, Hindi and
Thai cells fall back to the GladOffice family of their script` (Sheets).
- **HTML and SVG:** the export carries the fallbacks' files for the characters they
  draw, as it carries the box's own family, and uses the same `font-family` lists.
- **PPTX:** a run is split where the drawing family changes, each part naming its own
  family in `a:latin`, `a:ea` and `a:cs`, so PowerPoint draws what the editor drew.
- The fallbacks are not fonts the user chose: the picker's "In this document" group and
  the missing-font notices never list them.
- The template validator stays strict: a template's own text is set in a family that
  draws its scripts (one font per box, chosen for its script). A saved document (and
  `design_check`) accepts a box in a GladOffice font that keeps words in another script
  among letters the family draws itself (the fallbacks draw them); a box whose letters
  are all in scripts its family lacks is still an error, so a font is chosen for the
  text's own script. A translation keeps a text when its family and the fallbacks draw
  it (template-semantics.md, Translations). Acceptance: `a document in a GladOffice font
may keep words in another script; a template may not`.

Acceptance:

- `a run the element's font cannot draw falls back to the hosted font for its script`
- `the fallback is declared only for text that needs it`
- `a PDF export embeds the fallback face for the characters it draws`
- `an HTML export carries the fallback fonts' files`
- `a PPTX export splits a run where the fallback face changes`
- `mixed Chinese and Arabic or Thai text draws in the fallback fonts` (E2E)
- `RTL words stay together with their browser bounds` (shared PDF DOM unit)
- `Arabic words shape to contextual glyph sequences` (shared PDF unit)
- `Persian and Urdu shape with joining and positioned marks` (shared PDF unit)
- `Persian join controls retain their Unicode without drawing spaces` (shared PDF unit)
- `bidi resolves mixed runs and wrapped lines without reversing numbers` (shared PDF unit)
- `shaped RTL glyphs extract as the original Unicode text` (fonts unit, `packages/fonts/tests/pdf-text-rtl.test.ts`: it decodes the hosted WOFF2 faces)
- `Slides PDF export preserves Arabic and Hebrew text in reading order` (E2E;
  exported PDF also rasterized for visual inspection)

## Exports

- **PNG/JPG** (Design, Slides): GladOffice fonts are inlined as now; device fonts draw
  from the machine, no bytes needed.
- **Page pictures** (Design and Slides PNG/JPG, PDF page pictures, DOCX pictures,
  thumbnails and AI renders, the Code & Text preview's AI render included; the Sheets
  PDF page picture): a picture is a foreignObject
  SVG drawn from a data URL, which sees no document fonts, so the faces it draws are
  inlined. `pictureFonts` (`@gladoffice/fonts/picture`) inlines only the `@font-face`
  rules that can draw the page: of the families it names, the faces of the weights it
  asks for (or, without one, the nearest lighter and heavier faces), and of each face
  the rule each character draws in (the last declared one whose unicode-range covers
  it, as the browser picks). The characters are the page's text in both cases, its
  non-ASCII attribute values, digits and ASCII punctuation. Each file is fetched once
  per export: the pages of a PNG/JPG export of all pages, an AI render of several pages
  and a PDF share one `pictureFonts()`. modern-screenshot alone inlines every slice of every family the page
  names: a page with four Chinese families took 52 MB (2,716 rules; now 3 MB and 57
  rules), past WebKit's limit for a data URL (it refuses the picture; the limit lies
  between 32 and 64 MB). A Blob URL is no way out: a
  foreignObject SVG loaded from one taints the canvas in every engine. Docs builds its
  own, subset picture fonts ([docs-pdf-export.md](docs-pdf-export.md)). An SVG picture
  on the page is an image that sees neither, so its text's fonts go into its own markup
  ([svg-editor.md](svg-editor.md), Text in placed artwork). Acceptance:
  `a page picture inlines only the font slices its characters use`, `the pages of one
picture export share their fonts`, `render draws its pages with one set of picture
fonts`, `text render inlines only the font slices the preview draws`,
  `Simplified Chinese fonts apply from the picker and export subset PDF text and PPTX
names` (E2E, Chromium, Firefox and WebKit).
- **HTML and SVG** (Design, Slides, Website & App, and the SVG editor's Embed fonts): how
  much of each font goes in is the export's **How much of each font** choice
  (font-embedding.md, sections 3 and 7; default **Used slices**). Used slices: of a
  GladOffice font the WOFF2 files the text needs (the slices its characters fall in);
  Whole font: every slice of those faces; Used characters: those slices cut to the text.
  A device font is embedded when access is granted and its license
  allows embedding: `sfntBytes` reads `FontData.blob()` and takes the face (also one
  inside a collection, which `@font-face` cannot load) whole under Used slices and Whole
  font, or cut to the characters the export draws under Used characters, per weight used. The file is TrueType or OpenType, declared with its own
  format and MIME type (`font/ttf`, `font/otf`; HTML: `fonts/device/`). Otherwise the
  export keeps the name, and the export notice names the font. The fonts a deck
  carries are not embedded either and are named too; the system emoji font and CSS
  generic families never are. The HTML export's README marks the families it does not
  carry.
- **PDF** (Docs, Sheets, Design, Slides export, and the PDF editor): text in a GladOffice
  or embeddable device font is real, selectable text in a subset of that face. PDF exports
  always subset and have no How much of each font choice. When no
  bytes are available (no access, a forbidding license, an unsupported browser), each
  exporter keeps its current fallback (Docs and Sheets: the metric-compatible face;
  Design: the page picture) and the export notice names the font. In the Design and
  Slides PDF, text a later element covers stays in the page picture too; covered means
  one of its laid-out lines overlaps that element, not its box, so a title placeholder
  that reaches into the content below its line is still real text (acceptance,
  `packages/artboard/src/export/pdf.test.ts`: `a text box that overlaps a later element
only below its lines keeps its text real`).
- The notice leaves out a font drawn in its metric-compatible face, since the text
  keeps its layout: Calibri and Calibri Light (Carlito), Cambria (Caladea), Arial and Helvetica
  (Liberation Sans), Times New Roman and Times (Liberation Serif), Courier New and
  Courier (Liberation Mono). `metricCompatible` in `packages/fonts` holds the list. A
  similar but not metric-compatible stand-in (Verdana, Georgia, Aptos) is named.
  - Design and Slides take the text per family and weight from the document before
    the pages render, and ask `sfntBytes` once for each. An Office family uses the
    device face when it gives bytes, else its metric-compatible face as before (no
    notice). Text in a deck's own fonts stays in the page picture (named in the notice).
  - The notice is part of the "Exported" message, so it stays readable.
  - Italic text in a GladOffice family with hosted italics (Italics and variable axes)
    embeds the italic face. Italic text drawn in an upright face is
    slanted in the PDF as the browser slants it on screen (a text matrix skewed by a
    quarter of the size), in every exporter; a face with its own italic is used as is.
  - A variable face is pinned to the text's instance: `wght` to its weight, `wdth` to its
    `font-stretch` (clamped to the face's range), and the axes of its
    `font-variation-settings`; other axes stay at their defaults, as on screen.
    Acceptance: `italic text in an upright face is drawn slanted`, `italic GladOffice-font
text uses the upright face, which the PDF slants`.
- The CJK fallback in every PDF export uses the GladOffice Noto CJK families through
  `sfntBytes`, not a bundled TrueType file.

Acceptance:

- `a PDF export writes GladOffice-font text as real text in that font`
- `an export without a font's bytes names the font in its notice`
- `an export does not name a font drawn in its metric-compatible face`
- `HTML and SVG exports embed a granted device font whose license allows it`

## Identify a font

Which of the fonts we serve is the text in a picture set in (decision 2026-11-27, built
2026-12-31)? `identifyFont` in `@gladoffice/fonts/identify` answers for one line of
recognized text, with no trained model: the words are known, so each font can be drawn and
compared. The image editor and its AI op use it (image-editor.md, Recognize text), as does the
SVG editor's Trace image (svg-editor.md, Keep text as text), and through their ops the command
line and MCP.

- **In:** the picture and the line's words with their boxes and confidence, as OCR gives them.
  The line is cut out, reduced to about 48 px tall and levelled (up to 8° either way); ink and
  ground are told apart by colour, so light text on dark works too.
- **Shortlist.** A descriptor file holds, for each face, six numbers for each Latin letter,
  digit and common sign: advance, left edge, width, bottom, top, and the share of its box that
  is inked. They predict the known words' proportions, density and profile; the 24 nearest
  families go on. Weights between the described ones are interpolated.
- **Draw and compare.** Each family on the shortlist is loaded, the up to three words that say
  most (long, surely read) are drawn into their ink boxes and compared with the picture. A word
  weighs by its length and by its confidence squared: a misread word compares wrong letters.
- **Chinese, Japanese, Korean, Greek, Cyrillic, Arabic and the other scripts** have no
  descriptors: every family of the script (at most 40) is drawn, on about four characters. Kana
  and Hangul name their language; Han alone is taken by the OCR language, else as Simplified
  Chinese. A line that mixes such a script with Latin is compared by the former.
- **Shaping.** A line is shaped script by script, its slices merged in the order the command line's
  text uses (`@gladoffice/fonts/shaping`), so an Arabic or Thai word is drawn and measured beside
  Latin as it is alone.
- **Out:** up to five families, best first, each with its weight and slant, the text's colour,
  and the levelled line, from which `placeText` measures the size, start, baseline and turn of
  the text in a chosen font, and gives its outline. Null when the words cannot be told from the
  ground. When most of the fonts cannot be loaded it fails, and can be tried again.
- **A font we do not serve** gets the nearest look-alikes; nothing says that it is not the font.
- **The file** is `packages/fonts/src/identify/font-shapes.bin` (gzip, at most 150 KB), in git
  beside the code that reads it, since the two change together. It is an asset of our own origin,
  fetched on first use, and lies beside the bundle in the CLI's package.
  `bun tools/font-shapes/make.ts` writes it: run it after a change of the hosted fonts.
- **Measured** with `tools/font-shapes/made-set.py` (test pictures drawn by FreeType, not by
  our own rasteriser) and `measure.ts`: in 720 Latin lines of 60 families (16 to 40 px; clean, light on dark, JPEG,
  turned up to a few degrees; word boxes a little off, the words right) the right family is first
  in 86 % and among the five in 96 %, a font of the right class first in 99 %; from 24 px, 88 %
  and 97 %. In 204 Simplified Chinese lines 83 % and 100 %, in 429 Japanese ones 80 % and 97 %.
  About 0.2 s a line once the fonts are loaded. Real photographs, and words read wrong, do worse.

Acceptance (`packages/fonts/tests/identify.test.ts`): `the descriptors come back from their
file as they were written`, `finds a line set in Lato first, with its colour` (and five other
families), `tells a bold from a regular`, `places the text at the size, start and baseline it
was read from`, `a line turned by a few degrees is measured level and placed turned`, `a
Japanese line is compared with the Japanese fonts, without descriptors`, `gives nothing for
words that cannot be told from the ground, and stops when asked`, `a sign below the baseline keeps
its place in the file`, `Noto Sans Arabic shapes its own script in a line with Latin as it does
alone` (and Thai), `a Thai tone mark stands above its vowel`, `fails when the fonts cannot be had,
and is tried again`, `marks a line by its height, whichever way it runs`, `the descriptor file is
small and holds the fonts as they are`.

## Rules that change

- `editors.md` (Design, Fonts) and `architecture.md` (font catalog) said the picker offers
  only self-hosted families. It now offers both groups; templates alone stay
  self-hosted-only.
- No third-party requests (AGENTS.md) is unchanged: device fonts make no request, and
  GladOffice fonts come from our own domain (the font site, architecture.md, Fonts
  site). AGENTS.md's wording ("served from our own origin") is to change with the
  owner's approval.
