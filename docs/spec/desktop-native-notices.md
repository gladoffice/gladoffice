<!-- SPDX-License-Identifier: Apache-2.0 -->

# Desktop native dependency notice inventory

The desktop has its own native notice payload, separate from the unchanged web
notice inventory. Generate it offline from locked Cargo metadata filtered to the
actual target and traversed from the addon (`gladoffice-desktop-node`, on
`gladoffice-desktop-core`) through normal and build edges. Dev-only and unrelated nodes are excluded, and so are GladOffice's own crates in
the repository (path crates named `gladoffice-…`: the tracer and MP3 wrapper the web build
also uses, native-compute.md); a vendored third-party path crate (vtracer) keeps its
notice. Build/code-generation dependencies
are included conservatively; graph membership does not prove static linkage.

Every third-party crate retains its exact version, declared license expression,
registry/repository origin, published source revision when available, and complete
original license/NOTICE/copyright files. The inventory binds Cargo.lock and every
text by SHA-256 and includes the active Rust standard-library legal inventory.
No SPDX-only or generic guessed copyright fallback is allowed. Reviewed supplemental
texts must be version-bound and verify their source revision and recorded hashes.
Missing, empty, symlinked or altered input files cause a nonzero failure before
any previous completed output is replaced. Generation makes no network requests.

MPL-2.0 components are explicitly listed with exact crate-source download locations.
Recipients must be told where corresponding MPL-covered source is available; a
metadata license expression alone does not meet that requirement. Preserve source
notices and any modifications. This inventory does not certify the complete native
installer: system libraries, their dynamic/static linkage, packaging helpers,
platform-specific dependencies and downstream source-distribution obligations
remain separate release review. Existing web notices are never rewritten.

Acceptance criteria:

- `native graph includes reachable normal and build dependencies but excludes dev-only nodes`
- `native graph rejects a missing root or missing resolved dependency`
- `native notices retain original license and copyright bytes and deterministic provenance`
- `native notices fail closed when a full license text is unavailable`
- `native supplements require exact versions source revisions and text hashes`
- `native notices reject symlinked legal text inputs`
- `native notices identify MPL source availability separately from compliance approval`
- `native generation leaves the web notice inventory unchanged`
- `native notices leave out the app’s own crates but keep a vendored one`

Run from the repository root with the same cached Cargo/Rust environment as the
native build:

```sh
node --test apps/desktop/scripts/native-notices.test.mjs
node apps/desktop/scripts/native-notices.mjs --manifest apps/desktop/native/node/Cargo.toml --output /absolute/path/to/native-notices
```

`apps/desktop/scripts/package.mjs` runs generation for the addon's manifest on every system
while it stages the app, and puts the generated pair in `resources/licenses/` beside
Electron's `LICENSE` (as `LICENSE.electron.txt`) and Chromium's `LICENSES.chromium.html`, so
every package carries them and the Licences page links them
([desktop-electron.md](desktop-electron.md), Packaging and signing). The Windows installer of
1.0.0-alpha.0.dev.9, unpacked on 2026-12-31, holds the notices of its own target
(`x86_64-pc-windows-msvc`, 339 components, the Windows crates included) and those of ONNX
Runtime, Tesseract and Leptonica beside their libraries. The `.deb` and the `.rpm` also install
the folder at `/usr/share/doc/gladoffice/native-licenses`. Web inventory mapping stays
unchanged. The deb inspector
requires the current Cargo.lock-bound source inventory and compares both native
payload files byte-for-byte, rejects wrong target architecture, stale/mismatched
inventory hashes, missing/extra files and symlinks. Packaging verification remains
separate from generating notices.

Additional acceptance criteria:

- `Linux bundling generates a separate native payload without changing the web hook`
- `desktop preflight requires the Linux native notice hook and separate payload`
- `deb inspection rejects missing native notice payload`
- `deb inspection rejects altered native notice payload`
- `deb inspection rejects extra native notice payload`
- `deb inspection rejects symlinked native notice payload`

## The main process's JavaScript

`electron/build.mjs` bundles the main process, the preloads and the compute process with
esbuild; the npm packages they carry (electron-updater and what it imports: builder-util-runtime,
js-yaml, semver, lazy-val, fs-extra and others) are in no Cargo graph and in no web
graph. The build writes the bundles' inputs (esbuild's metafile) to
`electron/out/bundle-inputs.json`; `package.mjs` turns them into
`resources/licenses/THIRD-PARTY-JS-NOTICES.txt` with the web notices' own npm inventory
(`generateBundleNotices`, `tools/gen-web-notices.mjs`: every package with its full licence
files and reviewed supplements, and the packages carried inside a prebuilt file), so every
package ships it beside the native notices. The deb inspector requires it like Electron's
licences. Acceptance: `the main process bundle's packages are listed with their licences`
(`tools/web-notices/tests/generator.test.mjs`), `deb inspection rejects JavaScript notices
missing from the native notice payload` (`verify-deb.test.mjs`).

Every crate's licence expression must offer a licence of the reviewed set
(`tools/web-notices/README.md`, Licences the Rust graphs may carry); another fails the
generation. Acceptance: `native notices refuse a crate licence outside the reviewed set`.

## The AppImage's runtime and libraries

electron-builder's AppImage toolset puts a runtime in front of the AppImage (type2-runtime
20251108, MIT, with libfuse, LGPL-2.1, squashfuse, musl, zstd, zlib and mimalloc linked in) and
Ubuntu 18.04 libraries in its `usr/lib`, of which ours carries libnotify alone (LGPL-2.1).
`apps/desktop/licenses/APPIMAGE-NOTICES.txt` holds their licences and where their source is; `package.mjs` copies it to `resources/licenses/` on Linux
and the deb inspector requires it. The texts come from the toolset's 1.2.1 release, whose x64
runtime and libraries are byte for byte those of 1.0.3, which carries no licence files. A new
`toolsets.appimage` needs the file made again.

The toolset has six: libXss, libXtst, libnotify, GConf, libappindicator and libindicator (GPL-3).
The app needs none of them to start: Electron 45 names only libnotify, for notifications, and our own
binaries name none (2026-12-24). electron-builder has no option to leave them out; it copies the
whole folder of its toolset, or of the one `APPIMAGE_TOOLS_PATH` names, so `package.mjs` gives it a
copy without the other five (`trimToolset`). Acceptance (`verify-appimage.test.mjs`): `the AppImage
carries libnotify alone of the toolset libraries, and no GPL-3 one`.

## ONNX Runtime and ort

Native AI inference ([native-compute.md](native-compute.md), ONNX Runtime; owner,
2026-12-10) adds two components:

- **ort 2.0.0-rc.13** and **ort-sys 2.0.0-rc.13** (MIT OR Apache-2.0, pyke.io and
  Nicolas Bigaouette), with libloading: Cargo crates in the locked Linux graph, so the
  generator above lists them with their own licence files like every other crate. Their
  crate archives carry LICENSE-MIT and LICENSE-APACHE; no supplement is needed.
- **ONNX Runtime 1.28.3** (Microsoft, MIT): not a crate but Microsoft's official release
  shared library, staged by `apps/desktop/scripts/onnxruntime.mjs` (pinned SHA-256) into
  `/usr/lib/gladoffice/onnxruntime/` together with the release's own `LICENSE` and
  `ThirdPartyNotices.txt`, unchanged; those two files are its notice in every package
  (Linux, macOS, Windows). NVIDIA's CUDA libraries are never shipped; the optional CUDA
  build (`--cuda`) adds only ONNX Runtime's own CUDA provider library, covered by the same
  two files.

Acceptance criteria (`apps/desktop/scripts/onnxruntime.test.mjs`):

- `each desktop target stages a pinned ONNX Runtime release from Microsoft`
- `Windows x64 stages ONNX Runtime with DirectML from NuGet and DirectML.dll only on request`
- `the CUDA build adds only ONNX Runtime CUDA provider, never NVIDIA libraries`
- `a download whose hash differs is refused`
- `a NuGet package and a release tarball unpack into the staged folder`
- `the bundles ship the staged folder where the app looks for it`

Windows x64 ships ONNX Runtime's DirectML build (NuGet `Microsoft.ML.OnnxRuntime.DirectML`
1.24.4, MIT) with its `LICENSE` and `ThirdPartyNotices.txt`. `DirectML.dll` itself
(`Microsoft.AI.DirectML`) is under Microsoft's DirectML licence terms, not MIT, and is
staged only with `--directml-redist`, never by the release workflow, until the owner
decides; when it is, its licence travels beside it as `DirectML-LICENSE.txt`.

## Tesseract and Leptonica

Native OCR ([native-compute.md](native-compute.md), OCR; owner, 2026-12-10) adds:

- **libloading 0.9** (ISC), **png 0.18** and **flate2 1** (MIT OR Apache-2.0): Cargo crates
  in the locked Linux graph, so the
  generator above lists them with their own licence files like every other crate.
- **Tesseract 5.5.1** (Apache-2.0) with **Leptonica 1.85.0** (BSD-2-Clause) linked in: not
  crates but one shared library built from the pinned, unmodified release sources by
  `apps/desktop/scripts/tesseract.mjs` into `/usr/lib/gladoffice/tesseract/` (macOS
  `Resources/tesseract`, Windows `tesseract\` beside the exe), together with Tesseract's
  `LICENSE` as `tesseract-LICENSE` and Leptonica's `leptonica-license.txt` as
  `leptonica-LICENSE`; those two files are their notice in every package. The only build
  change is a compile flag that silences Leptonica's warnings; no source is patched.
- An installed system Tesseract, used only when the app carries none, is the user's own and
  is not redistributed.

Acceptance criteria (`apps/desktop/scripts/tesseract.test.mjs`):

- `Tesseract and Leptonica come from pinned source tarballs`
- `the build leaves out codecs, network, OpenMP, OpenCL and training tools`
- `each platform stages the file name the app opens`
- `a download whose hash differs is refused`
- `the bundles ship the built folder where the app looks for it`

The standalone generation is not native compile, package, installation or GUI
acceptance. That the Windows and macOS packages carry the payload is checked on their own
package builds (step 10 of [desktop-electron.md](desktop-electron.md)).

## AVIF encoding (ravif and rav1e)

Native AVIF encoding ([native-compute.md](native-compute.md), Image encoding; owner,
2026-12-10) adds Cargo crates only: **ravif 0.13.0** (BSD-3-Clause), **rav1e 0.8.1**
(BSD-2-Clause, with the Alliance for Open Media Patent License 1.0 in its `PATENTS` file)
and their dependencies (avif-serialize, v_frame, av1-grain, av-scenechange, rayon, rgb,
imgref and others; MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause or CC0-1.0). They are in
the locked Linux graph, so the generator above lists each with its own licence files; no
supplement is needed. `nasm-rs` and `built` run at build time only, and NASM, the assembler
rav1e's build calls, is a build tool and is not shipped.

## LibreOffice

Native office conversions ([native-compute.md](native-compute.md), LibreOffice; owner,
2026-12-10) run the user's own installed LibreOffice, on Linux and Windows. The app finds it on the system and
never bundles, downloads or redistributes it, and adds no crate, so nothing is added to the
notices.
