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

`patches/*.patch` are applied to the LibreOffice checkout by `build-writer.sh` (the other
modules reuse that checkout); one already applied is skipped, and one that conflicts
stops the build. `no-dynamic-execution.patch` links with
`-sDYNAMIC_EXECUTION=0`: embind then calls through closures instead of `new Function`, so
the converter runs under the site's Content-Security-Policy, which has no `'unsafe-eval'`.

## Package for the web build

```bash
node package.mjs out/convert source=~/build/lo-wasm/core \
  writer=~/build/lo-wasm/core/instdir:~/build/lo-wasm/trimmed3 \
  impress=~/build/lo-wasm/build-impress/instdir:~/build/lo-wasm/trimmed-impress \
  calc=~/build/lo-wasm/build-calc/instdir:~/build/lo-wasm/trimmed-calc
GLADOFFICE_CONVERT_DIR=$PWD/out/convert bun run build:web
```

Each module goes into `convert/<module>.<hash>/`: the wasm in parts under 24 MiB (Cloudflare
Pages serves files up to 25 MiB), the trimmed data file, `runner.html`/`runner.js` (the
hidden converter frame `packages/office-convert` opens, one per module and page) and
`convert.js`, which runs on LibreOffice's main thread and converts each job the frame
passes it over a BroadcastChannel (the export filter comes with the job). It also carries LibreOffice's licence files and `SOURCE.txt` with
`patches/`: MPL-2.0 asks that whoever receives the program can get its source, so the
folder names the LibreOffice commit built and holds our changes to it.
`convert/manifest.json` lists the modules; packaging one module again keeps the others in
it and replaces only its own folder, so re-runs are safe.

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
node trim-data.mjs ~/build/lo-wasm/core > trimmed.filelist
python3 ~/build/lo-wasm/emsdk/upstream/emscripten/tools/file_packager.py \
  trimmed/soffice.data --preload $(cat trimmed.filelist) \
  --js-output=trimmed/soffice.data.js --separate-metadata
```

The UI descriptions in `share/config/soffice.cfg` must stay: a hidden document still
builds a few widgets, and loading fails without them.

## Measure in a browser

```bash
node harness/server.mjs ~/build/lo-wasm/core/instdir/program [trimmed]   # port 4177
node harness/run.mjs out "sample.doc:MS Word 2007 XML:docx" "sample.docx:MS Word 97:doc"
```

- The server sends the cross-origin isolation headers the threaded build needs
  (`Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy:
require-corp`) and serves inputs from `harness/fixtures/`.
- It prepends `Module.uno_scripts = ['./convert.js']` to `soffice.js`, so the
  LibreOffice main thread (a worker, `PROXY_TO_PTHREAD`) runs the conversion once UNO is
  up: `loadComponentFromURL('file:///tmp/input', …, Hidden)` then `storeToURL` with
  the filter of the current job (`/job?filter=…&ext=…`).
- The page writes the input into the file system in `preRun` and reads the output
  back with `FS.readFile` (file system calls from the worker are proxied to the page).
- `run.mjs` opens a fresh page per job and prints the total time and LibreOffice's
  load and store times.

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
**Measured in Chromium** (`tools/lo-wasm/harness`, served locally, a fresh page per
file): start plus conversion 1.3 s (trimmed data) to 2.5 s (full data); loading a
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
