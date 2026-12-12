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
  --dist dist --fonts packages/fonts/hosted --cutout --output THIRD-PARTY-NOTICES.txt
node --test tools/web-notices/tests/generator.test.mjs
```

`--fonts` matches the build's hosted-font inventory even when those files are served
from `dist-font` rather than the main `dist`. Keep it when regenerating the root notice,
and `--cutout` too: the build lists Remove Background's runtime and model (`cutout: true`),
so without it the root copy misses onnxruntime-web.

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
Unicode 17 tables also trigger inclusion of the original Unicode license.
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
offer is in NOTICE (tools/aac-wasm/README.md).
