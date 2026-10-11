<!-- SPDX-License-Identifier: Apache-2.0 -->

# LibreOffice for WebAssembly: build and measure

The spike behind tier 3 of the file-format plan (`docs/spec/architecture.md`, File
formats; results in `docs/HANDOVER.md` §4.11). Nothing here ships yet.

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
modules reuse that checkout). `no-dynamic-execution.patch` links with
`-sDYNAMIC_EXECUTION=0`: embind then calls through closures instead of `new Function`, so
the converter runs under the site's Content-Security-Policy, which has no `'unsafe-eval'`.

## Package for the web build

```bash
node package.mjs out/convert source=~/build/lo-wasm/core \
  writer=~/build/lo-wasm/core/instdir:~/build/lo-wasm/trimmed3 \
  impress=~/build/lo-wasm/build-impress/instdir:~/build/lo-wasm/trimmed-impress \
  calc=~/build/lo-wasm/build-calc/instdir:~/build/lo-wasm/trimmed-calc
GLADOFFICE_CONVERT_DIR=$PWD/out/convert npm run build:web
```

Each module goes into `convert/<module>.<hash>/`: the wasm in parts under 24 MiB (Cloudflare
Pages serves files up to 25 MiB), the trimmed data file, `runner.html`/`runner.js` (the
hidden converter frame `packages/office-convert` opens, one per module and page) and
`convert.js`, which runs on LibreOffice's main thread and converts each job the frame
passes it over a BroadcastChannel (the export filter comes with the job). It also carries LibreOffice's licence files and `SOURCE.txt` with
`patches/`: MPL-2.0 asks that whoever receives the program can get its source, so the
folder names the LibreOffice commit built and holds our changes to it.
`convert/manifest.json` lists the modules.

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
