<!-- SPDX-License-Identifier: Apache-2.0 -->

# AAC encoder WASM

Builds `packages/audio-core/src/encoders/fdk_aac.wasm`, the AAC-LC encoder GladOffice uses
only where the browser cannot encode AAC (docs/spec/video.md, 4 › The bundled AAC encoder;
owner decision, 2026-12-02).

- **Library:** fdk-aac-free 2.0.3, the "Third-Party Modified Version of the Fraunhofer FDK
  AAC Codec Library for Android" that Fedora ships, with HE-AAC removed (Fedora Legal's
  review: <https://bugzilla.redhat.com/1501522>). Unmodified. Only the encoder's sources are
  compiled, and only AAC-LC is used.
- **Interface:** `glad_aac.c` (Apache-2.0): open with rate, channels, bitrate and the
  afterburner; interleaved Float32 in (NaN and infinities become silence, the rest is
  clamped to 16 bits); one raw access unit out per call; the AudioSpecificConfig, the
  frame length (1,024) and the delay (1,600) for the MP4. One encoder per WebAssembly
  instance.
- **Toolchain:** wasi-sdk 34 (clang 21) for Linux x86-64, pinned by URL and SHA-256 in
  `build.mjs`. No Emscripten, configure or make; the module imports a few WASI calls the
  encoder never makes while encoding (`fdk-aac.ts` stubs them).
- **Source:** Fedora's release archive, pinned by SHA-512 and fetched from Fedora's
  lookaside cache (else the archive's `Source0` address). It is not committed.

## Build

```sh
node tools/aac-wasm/build.mjs                  # one compiler at a time
node tools/aac-wasm/build.mjs --jobs 4         # faster
node tools/aac-wasm/build.mjs --cache /path    # where the toolchain and source go
```

The toolchain (190 MB) and the source go into `../tmp/aac-wasm-build/` next to the checkout,
are checked against their hashes and reused on the next build. The build extracts the
archive fresh, compiles with `-Oz`, `-ffunction-sections`, `-fdata-sections`, no exceptions
or RTTI, maps the local folders out of the binary, links a reactor with
`--gc-sections --strip-all`, a 256 KB stack and at most 16 MB of memory, and prints the
size and SHA-256. The library stamps `__DATE__` and `__TIME__` into its version records, so
the build sets `SOURCE_DATE_EPOCH` to the release's date (2025-08-21). The same inputs give
the same bytes: the 2026-12-02 build is 291,967
bytes, SHA-256 `7a227498257481e92803dcbfb8142419fbe7797b514ce28d74151952296aab0e` (about
135 KB Brotli). No wasm-opt pass: Binaryen's saved 8 % but made the build depend on another
tool.

Test after a build:

```sh
bun run --filter @gladoffice/audio-core test tests/aac-fallback.test.ts
```

## Licence duties

The Fraunhofer licence (`LICENSE-FDK-AAC.txt`, the archive's `NOTICE` unchanged) asks:

- its complete text with every binary: the web build's `licenses/THIRD-PARTY-NOTICES.txt`
  (`tools/gen-web-notices.mjs` adds it when the build carries `fdk_aac*.wasm`), to which
  NOTICE.md points; the CLI copies it beside its `fdk_aac.wasm`;
- the complete source free of charge to everyone who gets the binary: NOTICE.md offers the
  archive (a GladOffice release asset, `source-fdk-aac-free-2.0.3`, and Fedora's lookaside
  cache) and this folder; the release runbook uploads the asset (docs/RELEASE.md);
- a modified library carries a notice of the change and the "Third-Party Modified Version"
  name: we change no file of it; a change would need both;
- no fee for the library, and Fraunhofer's name is not used to promote GladOffice.

It grants no patent licence; Fedora ships the LC-only tree as free of patent claims.
