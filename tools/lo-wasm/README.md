<!-- SPDX-License-Identifier: Apache-2.0 -->

# LibreOffice for WebAssembly: build and measure

The spike behind tier 3 of the file-format plan (`docs/spec/architecture.md`, File
formats; the measurements are under "Measurements (2026-10-10)" below).

## Build

- `build-writer.sh` clones emsdk 4.0.10 and LibreOffice core (shallow) into
  `~/build/lo-wasm` and builds the headless Writer module
  (`--disable-gui --with-wasm-module=writer --with-package-format=emscripten`).
- `build-module.sh impress|calc` builds another module out of tree, reusing that
  checkout and its downloaded tarballs.
- Both source `~/.local/share/gladoffice-sysdeps/lo-build-env.sh`, which puts the build
  tools on `PATH` (flex, bison, autoconf, automake, gperf, nasm, xsltproc unpacked
  without root, `ACLOCAL_PATH` including `/usr/share/aclocal`, and a venv with meson
  and ninja). On a machine with those installed, drop that line.
- A build takes about 75 minutes on 20 cores and 4 GB of `workdir`.

## Patches

`apply-patches.sh`, called by both full-build scripts and `relink.sh`, applies
`patches/*.patch` to the shared LibreOffice checkout. An already applied patch is
skipped; a conflicting patch stops the build. `no-dynamic-execution.patch` links with
`-sDYNAMIC_EXECUTION=0`: embind then calls through closures instead of `new Function`, so
the converter runs under the site's Content-Security-Policy, which has no `'unsafe-eval'`.

`native-converter.patch` replaces the generated JS-to-UNO API with one C++
`gladoffice_convert(inputUrl, outputUrl, filter)` entry. It uses the same hidden load,
export filter and close/dispose sequence. JavaScript only passes UTF-8 strings and
receives an error string. The existing startup promises and MessagePort remain;
Emscripten's small `val` support is still used to load the startup scripts, but the
`unoembind` library, generated bindings and binding generator are no longer built.
UNO exception RTTI is exported only when it exists in the linked application (the
native bridge already constructs missing RTTI).

For the existing build trees, apply the patches and relink without configuring or
rebuilding the already trimmed ICU data:

```bash
bash tools/lo-wasm/relink.sh writer
bash tools/lo-wasm/relink.sh impress
bash tools/lo-wasm/relink.sh calc
```

Wait for each command to exit before packaging: Emscripten writes an intermediate
WASM before Binaryen finishes optimizing it. `BINARYEN_CORES` defaults to 4 for these
incremental relinks to avoid taking every CPU on the shared build machine.
Packaging rejects an old binary without the native conversion entry.

## Package for the web build

```bash
node tools/lo-wasm/package.mjs out/convert source=~/build/lo-wasm/core \
  writer=~/build/lo-wasm/core/instdir:~/build/lo-wasm/trimmed4 \
  impress=~/build/lo-wasm/build-impress/instdir:~/build/lo-wasm/trimmed-impress2 \
  calc=~/build/lo-wasm/build-calc/instdir:~/build/lo-wasm/trimmed-calc2
GLADOFFICE_CONVERT_DIR=$PWD/out/convert bun run build:web
```

Each module goes into `convert/<module>.<hash>/`: the wasm in parts under 24 MiB (Cloudflare
Pages serves files up to 25 MiB), the trimmed data file, `runner.html`/`runner.js` (the
hidden converter frame `packages/office-convert` opens, one per module and page) and
`convert.js`, which runs on LibreOffice's main thread and converts each job the frame
passes it on the message port LibreOffice opens between the frame and that thread
(`Module.uno_main`, `Module.uno_mainPort`; the export filter comes with the job). The
runtime files change without a LibreOffice build: package again from the same build
directories to ship them. It also carries LibreOffice's licence files and `SOURCE.txt` with
`patches/`: MPL-2.0 asks that whoever receives the program can get its source, so the
folder names the LibreOffice commit built and holds our changes to it.
`convert/manifest.json` lists the modules; packaging one module again keeps the others in
it and replaces only its own folder, so re-runs are safe.

The web build does not serve this layout as it is: with `GLADOFFICE_CONVERT_DIR` it cuts
each module's wasm and `soffice.data` into gzip-packed pieces of at most 20 MiB, named by
their content, writes `parts.json` for them and installs `runtime/runner.html` and
`runtime/runner.js` from this repository, which unpack and join the pieces
(`apps/web/config/convert-files.ts`; docs/spec/architecture.md, Deploying the
converter). A change to those two files therefore ships with the next web build, without
packaging again; `convert.js` still comes from the package, since its entry name must
match the wasm it was packaged with.

## Trim ICU

`trim-icu.sh core|impress|calc` removes ICU data a converter does not use (display names,
most collations, character-set tables) from a finished build and relinks it: about 8 MB
less to download (brotli) per module, with the same conversions. Run it before packaging.

## Trim the data file

`soffice.data` holds the in-memory file system. Its fonts (we serve our own), icon
theme, gallery and sample documents are not needed for conversion, except one text font
(Liberation Sans Regular, 0.4 MB): without it OpenSymbol is LibreOffice's only font and so
its default, and a Word 97 export marks the text's fonts as symbol fonts (a document saved
as doc twice comes back as symbol characters):

```bash
node tools/lo-wasm/trim-data.mjs ~/build/lo-wasm/core > trimmed.filelist
python3 ~/build/lo-wasm/emsdk/upstream/emscripten/tools/file_packager.py \
  trimmed/soffice.data --preload $(cat trimmed.filelist) \
  --js-output=trimmed/soffice.data.js --separate-metadata
```

The UI descriptions in `share/config/soffice.cfg` must stay: a hidden document still
builds a few widgets, and loading fails without them.

## Measurements (2026-10-10)

Measured (npm `@matbee/libreoffice-converter` 2.7.2, all modules):
`soffice.wasm` 140.6 MB raw / 37.4 MB brotli, `soffice.data` 95.1 MB / 17.4 MB, about
55 MB brotli in total. A single filter cannot be split out (filters write into the
whole application core), but a build per application (`--with-wasm-module=writer`,
and Impress, Calc) with a trimmed `soffice.data` (fonts, templates, gallery,
dictionaries) should be far smaller.
**Writer-only spike (2026-10-10, `tools/lo-wasm/`, Emscripten 4.0.10,
`--disable-gui --with-wasm-module=writer`, core 6dd1d8df2):** builds in 76 minutes on
this box. `soffice.wasm` 122 MB raw / 27.2 MB brotli (stripping changes nothing; it
carries no debug info, and `wasm-opt -Oz` gains only 0.2 MB). `soffice.data` 77 MB / 14.8 MB as built, but 50 MB of it is
fonts (we serve our own) and the icon theme and gallery are unused: trimmed
(`tools/lo-wasm/trim-data.mjs`) it is 23 MB raw / **1.1 MB** brotli. So Writer costs
about **28 MB brotli**, downloaded once, only when such a file is opened. Removing the
UI descriptions (`soffice.cfg`) as well breaks loading. The build uses pthreads, so
the page that runs it needs cross-origin isolation (COOP/COEP); in our app that means
a dedicated converter page or worker origin with those headers.
**Measured in Chromium** (a measuring harness since removed, served locally, a fresh
page per file): start plus conversion 1.3 s (trimmed data) to 2.5 s (full data); loading a
document 0.25–1.7 s, saving 0.05–0.6 s. **Fidelity:** 33 files (the 26 Docs
pagination fixtures and 7 real documents from the owner's disk, up to 830 paragraphs,
17 tables and 31 drawings) went docx → doc → docx: every file converted, every
paragraph count, table count and picture came back, and the text matched exactly in
30 files and at 97.6–99.97 % in the other three. sample.doc, .odt and .rtf → docx
kept all 17 paragraphs and the table; doc → odt works too. With the trimmed data the
output was identical.
**Shrinking the wasm (2026-10-10):** of its 127 MB, 72.5 MB is code and 54 MB data,
31.6 MB of that ICU's data (9.4 MB brotli). Removing ICU's display names (zone,
unit, language, currency, region) and most collations with `icupkg` (the trimmed
`.dat` rebuilt into `libicudata.a`, then a relink) takes the wasm to 24.3 MB brotli,
about **25.4 MB** with the trimmed data file; the 33 documents convert exactly as
before. Next: ICU's character-set tables (4.9 MB raw, LibreOffice has its own),
dropping the JS↔UNO bindings (`unoembind`) for the LibreOfficeKit C API, and lazy
loading with `wasm-split` (limited with threads, to try). Dropping ICU's
character-set tables too (LibreOffice converts encodings itself) gives 23.3 MB brotli,
**about 24.4 MB** with the data file, and the 35 conversions stay identical.
**Impress and Calc (2026-10-10):** built the same way (67 min each), both about the
Writer size before trimming (shared core). Impress: four decks (5–33 slides, up to 65
pictures) went pptx → ppt → pptx and pptx → odp → pptx: slide, picture and table counts
all kept, text 95.6–100 % alike (runs re-split). Calc: xls and ods → xlsx, xlsx → xls
and ods → xlsx: every cell value identical, formulas kept (LibreOffice writes shared
formulas out in full), about 1.6 s from cold. Still to do: the same ICU trim for both,
and the converter in the app (a lazy worker per module, our fonts mounted into its file
system; COOP/COEP for the page that runs it).

## Size experiments (2026-10-15)

Use the deployed 2026-10-14 package as the baseline, not the earlier untrimmed
127 MB builds. It already has the ICU and font/data trims. Reproduce download
measurements with:

```bash
node tools/lo-wasm/measure.mjs /path/to/convert
```

The command compresses each HTTP file separately at Brotli quality 11 and reports
bytes for WASM, data, glue/metadata and their total. Chunk boundaries are included;
compressing one concatenated WASM gives a different and misleading download total.
Licences and source patches are distributed but not requested during conversion.

The verified package is
`../convert-release-2026-10-15/convert`. The previous
2026-10-14 package is preserved. Validation passed: 16 office-convert unit tests,
package and E2E typechecks, lint, formatting, English-comment and theme checks,
the production web build and bundle graph, and 22 Chromium converter cases on
port 4241 (including 20 fresh-tab workbook opens).

The native-entry build, with exactly the previous data files:

| Module    | Previous total (bytes) | Native total (bytes) | Saved (bytes) | Reduction |
| --------- | ---------------------- | -------------------- | ------------- | --------- |
| Writer    | 26,462,585             | 25,675,699           | 786,886       | 2.97%     |
| Impress   | 26,365,341             | 25,508,823           | 856,518       | 3.25%     |
| Calc      | 27,462,336             | 26,692,477           | 769,859       | 2.80%     |
| All three | 80,290,262             | 77,876,999           | 2,413,263     | 3.01%     |

WASM alone, compressed per part, falls from 24,947,657 to 24,223,997 bytes
(Writer), 24,896,476 to 24,103,249 (Impress), and 26,010,084 to 25,303,415
(Calc). The unchanged data contributes 1,387,689 / 1,344,001 / 1,327,736 bytes.
JavaScript and metadata fall from 124–127 KB to 61–64 KB. Raw WASM shrinks from
107,890,490 / 108,382,433 / 112,473,872 bytes to
100,755,376 / 101,317,923 / 105,391,536 bytes. Keep the native entry: the
per-family download saves 0.77–0.86 MB, and each WASM is about 7 MB smaller before
compression, without changing the conversion filters or adding another loader.

Other cuts investigated:

- **Data:** notebookbar descriptions are 4.23/7.47/3.06 MB raw for
  Writer/Impress/Calc, but only 59,355/62,690/48,008 bytes when compressed as a
  separate group at quality 11. The other widget descriptions are
  358,161/302,272/319,009 bytes. These are standalone group sizes, not measured
  savings from the packed data file. The earlier all-widget trim breaks
  hidden loading; retain the data rather than maintain a fragile widget allowlist
  for such a small gain. Liberation Sans must also stay (the symbol-font regression
  described above). No extra data trim is shipped.
- **Filters/components:** the per-application configuration already strips other
  applications, database access, canvas, EPUB and many optional import filters.
  AbiWord, MS Works, MWAW and WordPerfect are absent from the Writer constructor
  map even though their archives occur on the linker command line: unreferenced
  archives are not included. Retain the remaining shared layout, chart, drawing,
  image and font components, since supported documents use them.
- **On-demand code:** Emscripten 4.0.10's `SPLIT_MODULE` was tried with a small
  `-pthread -sPROXY_TO_PTHREAD=1 -fwasm-exceptions -sDYNAMIC_EXECUTION=0` program,
  moving one exported function with `wasm-split --split-funcs=cold`. In both Node
  and isolated Chromium, the first deferred call throws
  `TypeError: Cannot read properties of undefined (reading 'slice')` at
  `wasmBinaryFile.slice(...)` in the worker. This is the upstream
  [threaded split-loader issue](https://github.com/emscripten-core/emscripten/issues/27064).
  A mechanical split of the old Writer module produces valid WASM files of
  39,951,008 and 73,146,237 bytes (113,097,245 combined versus 107,890,490 before),
  but moves all code to the deferred module, which startup would immediately need.
  It is a structural experiment, not a measured usable download reduction.
  No split loader or deferred module is shipped. Revisit only with a working
  threaded loader and representative profiles from all conversion formats;
  [Emscripten's profiling workflow](https://emscripten.org/docs/optimizing/Module-Splitting.html)
  needs profile data shared between threads.

### Verify the packaged converter

The baseline comparison in `e2e/web/convert.spec.ts` runs real files through both
releases: `kitchen-sink.docx` via doc/odt/rtf, `chart-deck.pptx` via ppt/odp, and
`styled-workbook.xls` via ods/xls. It compares every resulting OOXML part, with
only export timestamps and LibreOffice's randomly generated chart axis IDs
normalized (cross-axis references are preserved). The normal converter test also
checks that a failed export reports its error and the same instance then converts
successfully. The editor tests open, edit, save and reopen the legacy formats.

```bash
GLADOFFICE_CONVERT_DIR=../convert-release-2026-10-15/convert \
  bun run build:web
# Start the preview on the port assigned to this worktree.
bunx vite preview --config apps/web/vite.config.ts --port 4241 --strictPort
TMPDIR=$HOME/.cache/gladoffice-e2e-tmp \
GLADOFFICE_TEST_URL=http://127.0.0.1:4241 \
GLADOFFICE_TEST_CONVERT_BASELINE=<the previous release>/convert \
GLADOFFICE_TEST_CONVERT_ROUNDS=5 \
  bunx playwright test -c e2e/web/playwright.config.ts --project=chromium --max-failures 3 \
  e2e/web/convert.spec.ts e2e/web/docs-converter.spec.ts e2e/web/slides-convert.spec.ts \
  e2e/web/sheets-converter.spec.ts e2e/web/converter-stress.spec.ts
```

Run the preview in a separate terminal; stop it after testing. Five stress rounds
open 20 workbooks in fresh tabs. The baseline option is only for release comparison;
the other converter tests run with any deployed package.

## Pages, Numbers, Visio and Publisher (2026-11-12)

Three patches widen what the modules read (docs/spec/viewers.md, More formats):

- `iwork-filters.patch`: the stock WebAssembly configuration drops libetonyek from a
  Writer-only or Calc-only build (`configure.ac` sets `test_libetonyek=no` with the other
  drawing libraries), and `writerperfect/Library_wpftwriter.mk` / `Library_wpftcalc.mk` compile
  and register `PagesImportFilter` and `NumbersImportFilter` only without
  `ENABLE_WASM_STRIP_SWEXPORTS` / `…_SCEXPORTS`. The patch keeps libetonyek for Writer and
  Calc and the two filters (Pages in its own component list,
  `wpftwriter.component.pages`); the strip switches, which are also C++ defines, stay. Their
  filter and type-detection configuration was never stripped.
- `draw-filters.patch`: Impress already linked all of `wpftdraw`, so Visio
  (`VisioImportFilter`, `vsdx` and `vsd`) and Publisher (`MSPUBImportFilter`) were there.
  Under `ENABLE_WASM_STRIP_EXTRA` the patch leaves CorelDRAW (and CMX), FreeHand, PageMaker,
  QuarkXPress and Zoner out: their sources, libraries, component entries and filter
  configuration.
- `native-converter.patch`: when the export filter writes presentations and the loaded
  document is not one (a Visio or Publisher drawing), `gladoffice_convert` stores it as an
  OpenDocument drawing (`draw8`) next to the output in the memory file system, loads that
  with `impress8_draw` and exports the presentation, then removes the temporary file.

`package.mjs` lists a format in `manifest.json` `reads` only when its module's wasm holds
the import filter's name.

Rebuilding an existing tree: `configure.ac` changes, so a top-level `make` in a checkout
reruns `autogen.sh`. In `core` that turned into a full rebuild (56 minutes with
`make PARALLELISM=10`, one compile error fixed in between): the build trees were moved to
`/data` behind the `~/build` symlink, configure now records the resolved path, and every
external tarball's recorded path changed. The out-of-tree Calc and Impress builds avoided it:
add `ETONYEK` to `BUILD_TYPE` in `build-calc/config_host.mk` (exactly what the patched
configure does) and touch `config_host.mk` in both, then `make PARALLELISM=10` (Calc 9 + 5
minutes, Impress 5). gbuild does not notice a changed component list or filter list in a
makefile: delete the built `workdir/ComponentTarget/writerperfect/source/{calc/wpftcalc,draw/wpftdraw}.component*`,
`workdir/XcuFilter{Types,Filters}Target/fcfg_draw_*.xcu` and, after a `BUILD_TYPE` change,
`workdir/CustomTarget/readlicense_oo/license/LICENSE*` so that they are generated again
(the licence files then name libetonyek in Writer and Calc; Impress's already named
libetonyek, libvisio, libmspub and librevenge). The re-unpacked ICU in `core` needed
`trim-icu.sh core` again; `icupkg` from ICU 78 only reads files named `*.dat`, so the script
now lists and trims a copy. A rebuilt `soffice.data` can list a font under its absolute build
path; `trim-data.mjs` drops those as well, and the trimmed file lists are unchanged.

Download per module, measured with `measure.mjs` (Brotli 11, per HTTP file), against the
2026-10-15 package; the new package is `../convert-release-2026-11-12/convert`:

| Module    | 2026-10-15 (bytes) | 2026-11-12 (bytes) | Change (bytes) | Change |
| --------- | ------------------ | ------------------ | -------------- | ------ |
| Writer    | 25,675,700         | 25,869,101         | +193,401       | +0.75% |
| Impress   | 25,508,823         | 25,078,860         | −429,963       | −1.69% |
| Calc      | 26,692,477         | 26,799,687         | +107,210       | +0.40% |
| All three | 77,877,000         | 77,747,648         | −129,352       | −0.17% |

Raw wasm: Writer 100,755,376 → 101,911,027 bytes, Calc 105,391,536 → 106,526,575, Impress
101,317,923 → 100,118,677.

## Exceptions in the import libraries and legacy code pages (2026-11-13)

The 2026-11-12 package failed on real files (`tmp/owner-checks/rare`, files from the
libvisio, libetonyek, LibreOffice and Apache POI test suites, kept out of the repository):
Numbers 0 of 3, Visio vsdx 0 of 8 and vsd 5 of 11 (`RuntimeError: unreachable`, or "could not
open the input document" for Numbers), and four Visio and Publisher files lost their 8-bit text.
Two causes:

- **The import libraries had no exception handling.** gbuild gives LibreOffice's own C++
  `-fwasm-exceptions` through `gb_LinkTarget_CXXFLAGS` (`gb_EMSCRIPTEN_EXCEPT` in
  `solenv/gbuild/platform/EMSCRIPTEN_INTEL_GCC.mk`), but the externals built with their own
  configure get only `gb_CXXFLAGS` (pthreads and `SUPPORT_LONGJMP=wasm`). `llvm-nm` on their
  archives showed `__cxa_throw` and no `__cxa_begin_catch` or `__cpp_exception` at all: their
  catch blocks were compiled away, so an exception libvisio or libetonyek throws and catches
  itself (an index where a colour was expected, a format probe that fails) ended the
  conversion. `patches/external-exceptions.patch` adds `$(gb_EMSCRIPTEN_EXCEPT)` (empty on other
  platforms) to the CXXFLAGS of libetonyek, libvisio, libmspub, librevenge and libodfgen; after
  the rebuild their archives hold the catch code (libetonyek 44 catch sites, libvisio 10,
  libodfgen 6, librevenge 4, libmspub 2). The other externals (libwpd, libwps, libmwaw,
  liborcus and the like) are built the same way but are not in the paths of the formats we read;
  they are unchanged.
- **8-bit text needs ICU's code-page tables and alias table.** libvisio (`windows-874`, `932`,
  `936`, `949`, `950`, `1250`–`1258`) and libmspub (the same Windows names, picked after ICU's
  charset detection) convert 8-bit text with `ucnv_open` and silently drop it when that fails.
  `trim-icu.sh` removed every `.cnv` table; it now keeps, for Impress only, the 14 tables those
  names resolve to (`uconv --list-code windows-N`) and the bases of the three extension-only
  CJK tables (`ibm-1386`, `ibm-1363`, `ibm-1373`): 17 files, 523,712 bytes raw. That alone did
  not help: LibreOffice builds ICU with `--with-data-packaging=static`, where `udata_getLength()`
  is −1 (unknown), and ICU 78's `initAliasData` (`common/ucnv_io.cpp`) reads that as a missing
  table of contents, rejects `cnvalias.icu` and so fails every `ucnv_open` by an alias name
  (opening `ibm-5348_P100-1997` by its canonical name worked). `patches/icu-alias-length.patch`
  adds one ICU patch to LibreOffice's `external/icu` (`gladoffice-alias-length.patch.1`): a
  length below 0 is taken as unknown. The ICU 78 sources and LibreOffice's ICU patches at hand
  have no fix for this; whether upstream ICU has a report was not checked.

**Writer is unchanged.** Its package folder (`writer.bb124c15fa24`) is the 2026-11-12 one, byte
for byte, so a deploy does not download it again: Writer keeps libetonyek, librevenge and
libodfgen without exception handling (all five Pages samples opened before), and its ICU is
untouched. Rebuild it the same way when Pages files fail.

How the existing trees were rebuilt (the patches are in the shared `core` checkout; `core`
itself was not rebuilt):

- Calc: `make libetonyek.clean librevenge.clean libodfgen.clean`, then `make PARALLELISM=10`
  (25 minutes; the externals rebuilt with the new flags, writerperfect recompiled, soffice
  relinked). gbuild does not track compiler flags, so the `.clean` is needed: without it the
  externals' configure reruns but their objects stay.
- Impress: the same with `libvisio.clean libmspub.clean` as well (23 minutes), then
  `trim-icu.sh impress` (12 minutes, ICU data and relink). The ICU source patch was then applied
  **by hand** in `build-impress/workdir/UnpackedTarball/icu` (`patch -p1 <
external/icu/gladoffice-alias-length.patch.1`), `libicuuc.a` rebuilt with ICU's own
  `make` in `source/common`, and soffice relinked with `relink.sh impress` (5 minutes), which
  builds only the desktop module and so does not re-unpack ICU. The next full `make` in any
  tree sees the changed `external/icu/UnpackedTarball_icu.mk`, unpacks ICU again with the patch
  and rebuilds everything that uses it; run `trim-icu.sh` after it.

Download per module (`measure.mjs`, Brotli 11 per HTTP file); the new package is
`../convert-release-2026-11-13/convert`:

| Module    | 2026-10-15 (bytes) | 2026-11-12 (bytes) | 2026-11-13 (bytes) | Change from 11-12 |
| --------- | ------------------ | ------------------ | ------------------ | ----------------- |
| Writer    | 25,675,700         | 25,869,101         | 25,869,101         | 0                 |
| Impress   | 25,508,823         | 25,078,860         | 25,337,572         | +258,712 (+1.03%) |
| Calc      | 26,692,477         | 26,799,687         | 26,827,999         | +28,312 (+0.11%)  |
| All three | 77,877,000         | 77,747,648         | 78,034,672         | +287,024 (+0.37%) |

Raw wasm: Calc 106,526,575 → 106,669,178 bytes (exception handling), Impress 100,118,677 →
100,304,274 (exception handling) → 100,806,019 (code-page tables and the ICU fix). Against
2026-10-15 the three modules are 157,672 bytes (0.20%) larger.

Verified (Chromium, a web build with this package):
the converter check on all 47 real samples opened Numbers 3 of 3 (before 0), vsdx 7 of 8 (0),
vsd 10 of 11 (5), Publisher 12 of 12, Pages 5 of 5 and Keynote 8 of 8, and every file that
opens has desktop LibreOffice's word and shape counts on the same files. The four files that had
lost their 8-bit text (two Visio 5 and 6 drawings, a Visio 5 connection sample and a Russian
Publisher file) now carry it; the Russian one reads as desktop LibreOffice reads it, mojibake
included (libmspub's charset guess). Still failing: `core-EDB-22679-1.vsd`, which desktop
LibreOffice cannot open either, and `poi-60973.vsdx` (four pages, 518 shapes), which desktop
LibreOffice 26.2 opens with the system's libvisio 0.1.10. Here libvisio 0.1.11 returns false
without an exception (the load ends in an `ErrorCodeRequest2` interaction, `SAL_LOG` in the
converter frame); dropping the package's dangling `docProps` relationships did not change it, and
the cause was not found. `e2e/web/convert-rare.spec.ts` passed, with the owner-supplied staging
samples and a new authored guard, `a Visio drawing whose reading throws and catches inside
libvisio opens in Design` (`visioSample({ caught: true })`: a line colour given as a
colour-table index, which libvisio reads by throwing and catching; on the 2026-11-12 package
this fails with `RuntimeError: unreachable`). The baseline run of "Verify the packaged
converter" against the 2026-10-15 package (`convert.spec.ts`, `docs-converter`,
`slides-convert`, `sheets-converter`) passed, 21 of 21: the old formats convert to the same
OOXML parts as before, after the ICU fix too.
