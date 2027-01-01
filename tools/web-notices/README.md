<!-- SPDX-License-Identifier: Apache-2.0 -->

# Web-distribution notices

`tools/gen-web-notices.mjs` is the web build's mandatory, offline legal inventory.
It deliberately does not run the desktop installer generator or infer shipped
packages from dependency declarations. It accepts the exact Vite/Rollup main
and worker module graphs, resolves each installed npm package/version, and
reads all published license, copyright and notice files without rewriting them.

The synchronous build integration is:

```js
generateWebNotices({
  root: repoRoot,
  graph: { modules: moduleGraph },
  output: `${outDir}/licenses/THIRD-PARTY-NOTICES.txt`,
  dist: outDir,
})
```

Run after copied PDF.js resources exist and before hashing the distribution.
The command-line equivalent, after a successful web build, is:

```sh
node tools/gen-web-notices.mjs --root . --graph dist/gladoffice-build.json \
  --dist dist --fonts packages/fonts/hosted --cutout --speech --content-site \
  --dictionaries --output dist/licenses/THIRD-PARTY-NOTICES.txt
node --test tools/web-notices/tests/generator.test.mjs
```

The flags are the build's options (`apps/web/config/licenses-output.ts`), one for one: keep
every one the build passes, or the output misses what the build ships. The repository keeps
no copy of the generated file (it drifted from what the build shipped): the site serves each
build's own at https://gladoffice.com/licenses/THIRD-PARTY-NOTICES.txt, and every GitHub
Release carries its build's copy (`.github/workflows/release-web.yml`, publish). `--fonts` matches the build's hosted-font inventory even when those files
are served from `dist-font` rather than the main `dist`; `--cutout` adds Remove Background's
runtime and models (onnxruntime-web), `--speech` the speech model, voices and G2P data,
`--content-site` lottie-web in the content origin's Lottie page, and `--dictionaries` the
desktop app's spelling dictionaries (a build with a font site serves them).

A malformed/empty graph, unresolvable package, missing full license, unreviewed
font binary, or unavailable Cargo source is a build error. Output is replaced
atomically only after the complete inventory succeeds. An SPDX identifier or a
repository URL never substitutes for the full license. Original legal documents
are copied verbatim; the Apache-2.0 SPDX in this directory applies only to the new
script, tests, documentation and inventory metadata, not the reproduced texts.

## Browser assets and Rust

- Copied PDF.js CMaps, standard fonts and WASM codec directories contribute their
  own full license texts, in addition to PDF.js's Apache license.
- Vendored engine code contributes its original licenses and source/modification
  README, including the MPL-2.0 MTX decoder. This generator does not relicense it.
- Every emitted font is matched by SHA-256 against `font-provenance.json`.
  Its name-table copyright/license records are reproduced and the full OFL or
  Apache text is included. These are independently licensed font assets, not
  licensed by the npm package that carries the stylesheet. The blank PUA font
  is original upstream Apache-2.0 work, not GladOffice's own work or a third-party font.
- Rust inventory uses `cargo metadata --locked --offline --filter-platform
wasm32-unknown-unknown` for `packages/xlsx-wasm/rust/Cargo.toml`, then traverses
  resolved normal/build dependencies, excluding dev-only edges. It includes
  code-generators conservatively and does not claim they are statically linked.
  The active toolchain's complete standard-library copyright inventory and
  license files are also included; this covers Rust runtime attribution that
  Cargo metadata does not enumerate. The inventory is conservative across
  platforms and is clearly labeled as such.
  Use the same `PATH`, `CARGO_HOME`, `RUSTUP_HOME` and optional `CARGO` as the WASM
  build. There is no silent native-sidecar Cargo.lock or SPDX-only fallback.
- `ironcalc_base` 0.7.1 omits its repository license files from the published
  crate; its vendored copy (`packages/xlsx-wasm/vendor/ironcalc_base`) carries the
  upstream MIT and Apache texts of the same source tree. `bitcode_derive` 0.6.9 uses
  its matching parent crate's MIT license (selected from its dual-license offer). A
  matching published Git revision is verified before that fallback is used. Both bitcode packages' `.cargo_vcs_info.json` identify upstream
  commit `f41da053c08178189aaee8c62f4c6e738add6eda`. Neither is GladOffice-owned code.

Copied assets that no module imports are found by their emitted file name and bring in
their package: `pdfjs/` files (PDF.js), `harfbuzz-subset*.wasm` (harfbuzzjs 1.5.0 with
its native engine notices) and fonts (a content-hashed `RareHan.ttf-<hash>.gz` counts
as a font file). A new copied binary needs the same treatment.

## Bundles that carry other packages

A package's prebuilt file can carry other packages' code (SVGO's browser build, Tesseract's
worker), which the module graph never sees. For every file of the graph inside an npm
package:

- a source map beside it (`<file>.map`) names the packages it was built from (its `sources`
  under `node_modules/<name>/`): each is listed, as Node resolves it from the carrying
  package, with its own licence files; one that is not installed fails the build;
- the extracted-comments file beside it (`<file>.LICENSE.txt`, webpack's) is kept with the
  carrying package's texts;
- a prebuilt file without a source map has its packages listed in `provenance.json` ›
  `embedded`, bound to the carrying package's version like a supplement (a new version
  fails until reviewed). Each named package and the packages it depends on (its
  `dependencies`, resolved from it) are listed. SVGO 4.1.0's `svgo.browser.js` carries
  css-select, css-tree, css-what, csso and sax (its other dependencies, commander and
  picocolors, belong to its command line).

The CLI build's `THIRD-PARTY-LICENSES.txt` lists the same carried packages through the same
code (`carriedPackages`, called by `thirdPartyLicenses` in `packages/cli/build.mjs`; `the
licence list carries the packages inside a prebuilt bundle`, `packages/cli/tests/licences.test.ts`).

The packages listed are the installed releases, which the carrying package's ranges allow;
the carried copy may be another release of the same package under the same licence. A
bundle that carries code which is no installed package keeps a reviewed supplement instead:
without a source map (fontkit's ES build: Google's Brotli decoder, Node's string_decoder,
base64-arraybuffer), or named by its source map and listed in `provenance.json` › `carried`
for the carrying package's version, whose supplements hold their texts (@mermaid-js/parser
1.2.1: langium, chevrotain and its three packages, chevrotain-allstar, the four
vscode-languageserver-node packages and path-browserify; pdfjs-dist 6.2.108's legacy build:
core-js 3.49.0). A source-map path's package is its innermost `node_modules/<name>/` (pnpm's
`.pnpm/` folders skipped); html2canvas's map writes its dependencies' own sources as
`node_modules/<name>/node_modules/src/`, which counts as `<name>`.

Acceptance (`tests/generator.test.mjs`): `a bundle's source map brings in the packages it
carries`, `a reviewed list names the packages inside a bundle without a source map`.

## Derived source outside vendor/

A module of the graph outside `node_modules/` whose header names another licence than
Apache-2.0 (`SPDX-License-Identifier: MIT`) is third-party code GladOffice adapted, unless
it is the template library's own MIT code (`packages/templates/`). Its header must carry
the marker of a reviewed entry in `provenance.json` › `derived` (the upstream's name as the
headers write it); the entry's saved licence text and the files that carry the marker are
listed once per upstream, and a file without a known marker fails the build. The entries:
Stirling PDF (`Stirling PDF contributors`: the PDF editor's text editing core and the
helpers moved out of it; its `LICENSE` at commit `21b53c2`, whose MIT terms cover
`frontend/editor/src/core/`) and Tiptap (`From @tiptap/core`: the Docs editor's copy of its
stylesheet; the package's own MIT `LICENSE`). Acceptance: `derived source in the graph
brings in its upstream's licence; an unknown one fails`.

## Rust toolchain

The Rust standard-library notices come from the active `rustc`. Each shipped WASM built
from a listed Cargo manifest names the compiler that built it (`rustc/<commit>/` in its
panic paths); a binary built by another compiler than the active one fails the build, so
its notices are always those of the toolchain that built it. CI pins that toolchain and
keys the built-WASM cache on it (`.github/actions/wasm/action.yml`). Acceptance: `a WASM
built by another rustc than the active one fails`.

## Licences the Rust graphs may carry

A crate's licence expression must offer at least one licence of the reviewed set, the
root `deny.toml` (of MPL-2.0 the native notices print the source location): `OR` takes the best branch, `AND` needs both, `/` reads as `OR`. The web build's
WASM graphs and the desktop's native graph (`apps/desktop/scripts/native-notices.mjs`)
both fail on any other (GPL, AGPL, LGPL alone…), and so do CI's cargo-deny steps, one for each
shipped graph, which read the same file; the spreadsheet engine's own step reads upstream's
shorter list beside its manifest. Acceptance: `a crate licence outside the
reviewed set fails`.

## Licence files the asset groups need

A group of independently licensed files names every legal file it needs: Remove
Background's `LICENSE-U-2-Net` and `LICENSE-rembg.txt`, `LICENSE-Real-ESRGAN`, each model
folder's own; speech's `LICENSE-kokoro.txt`, `en/LICENSE-cmudict.txt`,
`zh/LICENSE-jieba.txt` and `zh/LICENSE-pypinyin.txt`. One missing fails the build, however
long the others are. Acceptance: `each licence an asset group names must be there`.

## Fonts with their own licence file

A font entry in `font-provenance.json` may name its own `licenseFile` (a repository path),
which replaces the generic OFL or Apache text: GladOffice Rare Han uses
`apps/pdf/assets/fonts/Hanazono-LICENSE.txt` (the GlyphWiki Project's copyright, its
reserved names, the Hanazono Font License and the OFL), Noto Sans its `NotoSans-OFL.txt`.
Acceptance: `a font with its own licence file is listed with it`.

## Reviewed supplements

`provenance.json` binds each supplemental text to an exact npm version and a
SHA-256 of the saved legal file. Changing a dependency version requires review.

- `@fluentui/react-icons` 2.0.333 omits LICENSE from its npm package. Its upstream
  root MIT text is preserved here, verified Git blob
  `bc9c36b28f467f7006c4e5f1be4ca0a1a0b895f3`.
- `harfbuzzjs` 1.5.0 includes the JavaScript wrapper's MIT license but its compiled
  HarfBuzz also needs the native engine's COPYING. Tag `v1.5.0` points its HarfBuzz
  submodule to `4de187dd0a915d13c976fa8bd474c084229f3aab`; the exact COPYING at that
  revision is retained. The npm license is preserved alongside it.

- `@embedpdf/pdfium` 2.15.1 ships `pdfium.wasm`, built by EmbedPDF (branch `v2` of
  `embedpdf/embed-pdf-viewer`, `packages/pdfium`, PDFium fork `embedpdf/pdfium` at
  `73a041a5c1aaffa09ebb64f1981ff501cb91a41c`, `pdf_is_complete_lib=true`, which collects
  the enabled dependencies into its static library, with Emscripten 3.1.70). The package
  carries only its own MIT and the PDFium BSD text; the linked libraries' texts are
  kept here, each from its official source at the version that PDFium pins:
  FreeType 2.14.1 (FTL, with the credit line the FTL asks for and the project's licensing
  overview), libpng 1.6.43, zlib 1.3.1, OpenJPEG 2.5.4, libjpeg-turbo 3.1.0 (IJG and
  BSD-3-Clause), Little CMS 2.15 (MIT) and the Emscripten 3.1.70 runtime texts (the same
  bytes as the 4.0.13 ones above). Verified in the shipped wasm: the strings `1.6.43`
  (libpng version) and `1.3.1` (zlib), the libpng, OpenJPEG and Little CMS message tables,
  FreeType's module and property names, and libjpeg's `jpeg_natural_order` table.
  The follow-up review also includes Anti-Grain Geometry 2.3 (`copying`), fast_float
  7.0.0 (`LICENSE-MIT`) and Abseil (`LICENSE`, Apache-2.0). Their exact dependency
  revisions and saved legal texts are bound in `provenance.json`.
- `@resvg/resvg-wasm` 2.6.2 (the CLI's `resvg.wasm`) ships no licence for the Rust crates
  in its `index_bg.wasm`. resvg-js keeps no Cargo.lock, so `resvg-js-2.6.2-Cargo.lock`
  records the graph: crates.io versions as published before the v2.6.2 commit
  (2024-03-26), the patched resvg and woff2 git crates at the revisions the binary names;
  every registry crate path inside the binary matches it. `resvg-crates.mjs` writes
  `licenses/resvg-js-crates-LICENSES.txt` from that graph (the run's header says how): each
  crate's licence files, the notices of other copyright holders inside its source files
  (Google's in brotli and tiny-skia, Dmitry Vyukov's in futures-channel…), and the Rust
  standard library of the rustc revision the binary names (a 2023 nightly, not the active
  toolchain the CLI's own inventory comes from).
- `pdfjs-dist` 6.2.108's `wasm/qcms_bg.wasm` (copied to `pdfjs/<version>/wasm/`) carries
  only the qcms and pdf.js.qcms licences. The binary is pdf.js commit `e7acffce` ("Update
  qcms wrapper", the same Git blob as the package's), built from
  [mozilla/pdf.js.qcms](https://github.com/mozilla/pdf.js.qcms) at `2ae4ee72`, whose Docker
  build copies no Cargo.lock and runs `cargo update`. `pdfjs-qcms-2ae4ee7-Cargo.lock` records
  the graph that run resolved: wasm-bindgen 0.2.126 and qcms 0.3.0 (the two crate paths the
  binary names) and, for every other crate, the newest crates.io release of the checked-in
  lock's major (0.x: minor) version published before pdf.js's commit (2026-07-27 18:33 UTC).
  The binary names rustc `8bab26f4f68e0e26f0bb7960be334d5b520ea452` (Rust 1.97.1).
  `qcms-crates.mjs` writes `licenses/pdfjs-qcms-crates-LICENSES.txt` from that graph with the
  1.97.1 toolchain's standard-library inventory (installed with
  `rustup toolchain install 1.97.1 --profile minimal`; it fails unless that rustc is the one
  the binary names), and `provenance.json` holds the binary's SHA-256, so a new pdf.js
  version or another `qcms_bg.wasm` fails until the script runs again. Acceptance:
  `PDF.js's qcms WebAssembly brings in the Rust crates compiled into it`.

### PDFium's enabled native code (reviewed 2026-10-25)

The installed wasm is byte-identical to
[`packages/pdfium/src/vendor/pdfium.wasm`](https://github.com/embedpdf/embed-pdf-viewer/blob/dfb2df818065c704a0241beb0791e2fd0d55a10e/packages/pdfium/src/vendor/pdfium.wasm)
at EmbedPDF commit `dfb2df818065c704a0241beb0791e2fd0d55a10e` (its package version is
2.15.1 and its PDFium submodule is the revision above).
Its [build script](https://github.com/embedpdf/embed-pdf-viewer/blob/dfb2df818065c704a0241beb0791e2fd0d55a10e/packages/pdfium/scripts/build.sh)
sets `pdf_use_skia=false`, `pdf_enable_xfa=false`, `pdf_enable_v8=false`,
`pdf_is_complete_lib=true` and `symbol_level=0`.

`strings`, `llvm-readobj --sections --symbols` and `llvm-nm` show API exports, but
no internal component names or name/debug sections. Missing component names alone
cannot establish absence. The enabled build and its source calls establish the
following; fast_float's power-of-ten table also matches the wasm's data bytes.

| Component        | In this build | Source review at the pinned PDFium revision                                                                                                                                                                                                                                                                                          |
| ---------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AGG 2.3          | Yes           | `core/fxge/BUILD.gn` enables the AGG renderer; `agg/cfx_agg_devicedriver.cpp` calls its rasterizer, strokes and paths. Its exact licence is `third_party/agg23/copying`.                                                                                                                                                             |
| fast_float 7.0.0 | Yes           | `core/fxcrt/fx_string.cpp` and `fx_extension.cpp` call `fast_float::from_chars`; DEPS pins `cb1d42aaa1e14b09e1452cfdef373d051b8c02a4`.                                                                                                                                                                                               |
| Abseil           | Yes           | `core/fpdfapi/page/cpdf_sampledfunc.cpp` uses `absl::InlinedVector`; `core/fpdfdoc/cpdf_nametree.cpp` uses `absl::flat_hash_set`. DEPS pins Chromium revision `675d3d37ecbec78fd51378c6774c45715b1e4382`, whose `README.chromium` identifies upstream `0437a6d16a02455a07bb59da6f08ef01c6a20682`. Their LICENSE files are identical. |
| dragonbox        | No            | Its header-only target has no incoming dependency among the 49 `BUILD.gn` files, and no source includes or calls it. Merely fetching its DEPS entry does not ship it.                                                                                                                                                                |
| bigint           | No            | `third_party/BUILD.gn` defines its target only under `pdf_enable_xfa`; its consumer is `fxbarcode`, part of the disabled XFA build.                                                                                                                                                                                                  |

Dragonbox and bigint therefore add no supplements for this package version.
Acceptance: `the PDFium wasm package brings in the licenses of the libraries it links`
(`tests/generator.test.mjs`) requires the three added texts alongside the earlier
native notices and continues to reject an unreviewed package upgrade.

Font metadata was extracted with FontTools from the checked-in fonts and
installed KaTeX font bytes (name IDs 0, 13 and 14, all unique records). OFL
attribution/reserved names are additionally retained from the existing
`apps/docs/src/renderer/fonts/LICENSE-OFL.txt`. Font upgrades require inspecting
the original license/source and refreshing hashes plus embedded records; never
just replace hashes to bypass a changed-font failure. Normal builds need only
Node and the WASM Cargo environment, not Python or FontTools.

HarfBuzz's `v1.5.0` release workflow pins Emscripten 4.0.13. Its generated
runtime is covered by the exact Emscripten, musl, libc++, libc++abi and
compiler-rt license/copyright texts saved here. These inventories are retained
conservatively even where link-time optimization excludes portions. HarfBuzz's
Unicode 17 tables also trigger inclusion of the original Unicode license
(`licenses/unicode-license-v3.txt`), as does the Calendar viewer's
`packages/viewer-calendar/src/windows-zones.json` (Unicode CLDR data,
`tools/windows-zones.mjs`) and Tools' `packages/tools-core/src/zones/places.json` (the same,
`packages/tools-core/tools/zone-places.mjs`).
A registered package with a new version fails closed until its supplements
are reviewed, even if the new package still publishes a wrapper LICENSE.

## Exact web-graph package omissions

The first complete browser graph contained 281 npm packages. The following
version-bound supplements cover npm packaging omissions without substituting
license identifiers for text:

- `@nodable/entities` 3.1.0: root MIT license from its declared upstream
  `nodable/val-parsers`. Reviewed 2026-11-13 for the 3.0.0 → 3.1.0 bump: the package
  still declares MIT and the same repository, and still ships no license file of its
  own; 3.0.0 had been checked against the upstream `Entity/package.json` (Git blob
  `a45f577462532b13ce4362d33c71d88787bee872`).
- `@univerjs/protocol` 0.25.1: original Apache license at upstream tag `v0.25.1`,
  plus the original DreamNum copyright header from the installed ES module.
- `franc-min` 6.2.0: complete upstream MIT license at tag `6.2.0`, including all
  four original copyright holders.
- `react-remove-scroll-bar` 2.3.8: original MIT text from the package's declared
  repository, including author Anton Korzunov. The installed package declares
  the same MIT license and author. The upstream repository's package.json is
  still 2.3.7 and has no matching 2.3.8 tag; provenance deliberately identifies
  the verified license blob rather than inventing a release tag.
- `fastdom` 1.0.12, `ot-json1` 1.0.2, `ot-text-unicode` 4.0.0 and `unicount` 1.1.0:
  complete legal sections extracted verbatim from the exact installed README.
  Both source README and extracted license SHA-256 are recorded.
- `@pdf-lib/fontkit` 1.1.1: its ES build carries Google's Brotli decoder (Apache-2.0,
  `Copyright 2013 Google Inc.`), Node's string_decoder (MIT, Joyent) and base64-arraybuffer (MIT,
  Niklas von Hertzen), none an installed package; their notices as the bundle writes them,
  with the full Apache-2.0 and MIT texts, are kept in `fontkit-embedded-NOTICES.txt`.
- `boolbase` 1.0.0 (inside SVGO) ships no licence file; its repository's ISC `LICENSE` by the
  same author, added in 2015 for the terms the package declares, is kept.
- `lazy-val` 1.0.5 (in the desktop main process, through electron-updater) declares MIT with
  author Vladimir Krivosheev, and neither the package nor its repository has a licence file;
  the MIT text with that holder is kept, saying so.
- `pako` 1.0.11 and 2.1.0 declare `MIT AND Zlib` but ship only the MIT `LICENSE`; the Zlib
  notice that heads their `lib/zlib/` files (Jean-loup Gailly and Mark Adler, Vitaly Puzrin
  and Andrey Tupitsin) is kept in `pako-zlib-NOTICE.txt` for each.

`ot-text-unicode` 4.0.0 has inconsistent upstream metadata: package.json says
ISC, while the README labels its reproduced permission text MIT. The generated
inventory explicitly reports both claims and preserves the exact published
terms, including their wording; it does not synthesize a different license.

Three reviewed Korean font hashes were refreshed after the root integration
rebranded their internal CFF font names (commit `54bb3e4f`). FontTools comparison
confirmed identical CFF bytes after replacing only the old internal font name,
and identical copyright/license name records. Outlines and metrics did not
change. These source bytes, rather than pre-rebrand font hashes, are recorded.

The Music MP3 Worker also seeds `tools/mp3-wasm/Cargo.toml` when its module or
WASM asset is shipped. Its locked rusty_mp3 dependency and the Rust standard
library are included; our Apache-2.0 wrapper is covered by the root license.

The bundled AAC encoder (`fdk_aac*.wasm`, or `packages/audio-core/src/encoders/fdk-aac.ts`
in the graph) adds fdk-aac-free 2.0.3 with the complete Fraunhofer FDK AAC licence from
`tools/aac-wasm/LICENSE-FDK-AAC.txt` (the release archive's `NOTICE`, unchanged); the source
offer is in NOTICE.md (tools/aac-wasm/README.md).
