<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice performance and native-dependency audit

Each section is a record of its date. The first ones, up to the local Ubuntu check, describe the
port of October 2026 (PDF.js, no shared memory, the first limits); the program has changed since:
[spec/architecture.md](spec/architecture.md), [spec/quality.md](spec/quality.md) and
[spec/native-compute.md](spec/native-compute.md) say what holds now. Paths under `../tmp/` are raw
output on the build machine, not in the repository.

## Decision

Ship the **Rust `speed` profile (`opt-level=3`)** for XLSX. At 10,000 rows it parsed/indexed 29% faster and performed a cold recalculation 29% faster than `s`, with a 15% lower cached recalculation time. The cost is **104,561 additional Brotli bytes** (10.6%), paid only when the spreadsheet worker is loaded. The shell never waits for that module.

Keep **the upstream PDF.js codec binaries**. Re-optimization changed compressed size by only about 0–0.5%, and no codec-specific semantic fixture suite has yet been run. A tiny compile-only timing difference does not justify replacing these tested vendor binaries.

These are focused engine measurements, not a whole-suite Lighthouse result or a claim that every editor/browser acceptance gate passed.

## Test environment and method

- 2026-10-07, coordinator-confirmed quiet window **22:45:25–22:49:17 UTC**. The other five workers and integration owner acknowledged pausing builds/tests. The execution namespace cannot independently inspect unrelated host processes, so this is not a claim of global host idleness.
- Linux, AMD EPYC 9V74, **9 visible logical CPUs**, Node 24.19.0, actual **Firefox 153.0**, Rust/cargo 1.99.0, wasm-bindgen CLI/crate 0.2.114, Binaryen 123 for comparison candidates.
- Fresh browser process per trial; fresh dedicated module Worker; no-store loopback HTTP; no CPU/network throttling. `application/wasm` enabled streaming compilation. No SharedArrayBuffer, COOP or COEP.
- Cold load is worker-local glue import, binary fetch, streaming compile/instantiate and engine construction. It excludes browser startup and is **not an internet/broadband latency prediction**. The server intentionally served uncompressed WASM locally; compressed sizes were measured separately.
- Synthetic deterministic XLSX: two numeric inputs and one formula per row. **1,000 rows / 3,000 cells**, 24,458 compressed fixture bytes, **5 trials** per profile; **10,000 rows / 30,000 cells**, 217,935 bytes, **3 trials** per profile. Ten incremental recalculations per trial; the warm column is the median of all 50 or 30 observations. Timer resolution is 1 ms.
- Parse includes open, full-sheet indexing, and serialization of the requested cells inside the worker. Recalculation includes IronCalc import/evaluation for cold, and cached-model evaluation for warm. These do not include full editor rendering or structured-clone delivery of the cell grid to the main thread.
- Every XLSX trial also asserted workbook metadata/nullable shapes, cell/formula counts, exact clean save bytes, edited save/reopen, preservation of an unrelated ZIP part, Calamine conversion, and invalid-ZIP rejection. **All 32 trials passed.**

Raw samples, SHA-256 fingerprints and environment metadata are committed in:

- [1,000-row measurements](../packages/xlsx-wasm/measurements/profile-firefox-1000.json)
- [10,000-row measurements](../packages/xlsx-wasm/measurements/profile-firefox-10000.json)
- [PDF codec compilation measurements](../packages/xlsx-wasm/measurements/profile-pdf-codecs.json)

## XLSX binary and 1,000-row results

Sizes are exact bytes. All timings are medians in milliseconds. All Rust profiles use LTO, one codegen unit, `panic=abort`, and stripping.

| Profile                     |           Raw |        gzip-9 |     Brotli-11 | Cold load | Parse/index | Cold recalc | Warm recalc |
| --------------------------- | ------------: | ------------: | ------------: | --------: | ----------: | ----------: | ----------: |
| `s` (`release`)             |     4,532,631 |     1,465,970 |       983,082 |       170 |          56 |          47 |           4 |
| `z` (`small`)               |     4,146,170 |     1,301,946 |       902,161 |       157 |          82 |          70 |           5 |
| **`3` (`speed`, selected)** | **4,981,908** | **1,640,009** | **1,087,643** |   **165** |      **44** |      **37** |       **3** |
| `s` + Binaryen `-Oz`        |     4,184,763 |     1,498,829 |     1,030,757 |       159 |          54 |          47 |           4 |

Binaryen `-Oz` reduced raw size but **increased gzip and Brotli size** relative to the same Rust `s` input. The `z` profile saved another 80,921 Brotli bytes versus `s` but made 10,000-row cold recalculation 43% slower. Neither is the default.

## 10,000-row results

| Profile              | Cold load | Parse/index | Cold recalc | Warm recalc |
| -------------------- | --------: | ----------: | ----------: | ----------: |
| `s`                  |       196 |         446 |         493 |          39 |
| `z`                  |       170 |         531 |         707 |          52 |
| **`3`, selected**    |   **177** |     **316** |     **350** |      **33** |
| `s` + Binaryen `-Oz` |       172 |         394 |         410 |        35.5 |

Selected-profile WASM linear memory after the complete scripted workload was **5,505,024 bytes** at 1,000 rows and **25,493,504 bytes** at 10,000 rows. This excludes JavaScript objects, main-thread document state and browser overhead, and is not a peak-RSS measurement.

Selected binary SHA-256: `c2fcc7d257ed4a8959f4f184033d41674e00941385c0803d2376bd9ea5c8274b`.

## Retained PDF.js 6.2.108 codec modules

Each timing is the median of **3 fresh-browser trials** using `WebAssembly.compileStreaming` in a dedicated Worker. These measure fetch/compile, **not decode/render throughput or fidelity**. All **27 compilation trials passed**. No JPX/JBIG2/ICC-specific semantic fixtures were available, so those benchmarks are explicitly **not run**.

| Module   | Variant            |     Raw | gzip-9 | Brotli-11 | Fetch/compile ms |
| -------- | ------------------ | ------: | -----: | --------: | ---------------: |
| OpenJPEG | upstream, selected | 252,032 | 82,944 |    68,190 |               14 |
| OpenJPEG | `-Oz`              | 251,248 | 83,002 |    68,308 |               13 |
| OpenJPEG | `-O3`              | 251,950 | 82,987 |    68,199 |               13 |
| JBIG2    | upstream, selected | 104,852 | 40,466 |    32,420 |               12 |
| JBIG2    | `-Oz`              | 104,248 | 40,495 |    32,455 |               11 |
| JBIG2    | `-O3`              | 104,856 | 40,444 |    32,318 |                8 |
| QCMS     | upstream, selected |  96,589 | 35,810 |    29,090 |               13 |
| QCMS     | `-Oz`              |  95,980 | 36,146 |    29,229 |               12 |
| QCMS     | `-O3`              |  96,327 | 36,120 |    29,159 |               10 |

The baseline codec total is **453,473 raw / 159,220 gzip / 129,700 Brotli bytes**, loaded only for PDFs that need them. QuickJS is not used because PDF document scripting is disabled; its 469,105-byte WASM should not be copied into the web assets.

## Verified loading and engine design

- Real production-Vite-bundled client smoke observed **zero WASM requests before intent**, and **zero main-thread compile/instantiate calls** while opening, recalculating and saving a workbook. The shell/client constructor never awaits WASM; use `prewarm()` after paint/idle or on intent. Shell first-contentful-paint and Lighthouse remain separate integration measurements.
- Existing Rust parsers remain shared with the native sidecar. A seekable immutable memory source replaces OS files; worker-local chunk maps replace temporary disk caches. The same metadata/styles/visuals/formula parser runs synchronously inside a dedicated Worker instead of spawning native threads.
- Calamine conversion and IronCalc recalculation are actual Rust/WASM calls. Models persist across edits and rebuild when undo shrinks the complete pending edit set. Legacy-format conversion preserves the native converter's limitations and does not claim byte fidelity.
- Clean XLSX archive saves return identical original bytes. Edited saves raw-copy untouched compressed members; the existing gateway owns XML mutations. The memory adapter tests reject unsafe edit paths and under-declared DEFLATE expansion.
- No WASI/system import namespaces occur in the generated module. The only WASM imports are generated wasm-bindgen JavaScript bindings. No Electron or Node runtime is part of this client/worker graph.
- Browser input caps: **128 MiB compressed workbook**, **64 MiB per decoded entry**, **256 MiB total decoded archive**. Actual decoded lengths are checked, not only ZIP declarations. Full-sheet indexes live in worker memory; extremely large books are less scalable than the native disk-streaming design.
- A panic/trap, crash or timeout terminates the worker and invalidates its sessions. The client rejects pending work and signals recovery; the editor retains its original bytes and must reopen/reapply edits. Without shared memory, a synchronous WASM call cannot cooperate with cancellation; disposing the worker terminates it from the caller.

## Native/Node dependency decisions

| Capability                                       | Browser decision                                                                         | Limitation                                                                                    |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Rust XLSX sidecar                                | wasm-bindgen worker; shared parser + Calamine + IronCalc                                 | Memory-indexed, bounded input sizes                                                           |
| IronCalc ZIP importer                            | Unchanged source; scoped vendor manifest disables unused bzip2/zstd/AES                  | Password-encrypted/non-DEFLATE files unsupported                                              |
| Slides HarfBuzz                                  | Canvas/FontFace shapes and draws matching font aliases                                   | Cross-platform font/line-break equivalence needs visual testing                               |
| Font filesystem scans                            | Embedded font bytes and lazy browser FontFace loading                                    | No OS-font enumeration; bundled CJK unicode-range subsets are reused on demand                |
| SQLite full-device search                        | Exclude desktop crawler/index; browser-local recent files and editor search              | No whole-device content search                                                                |
| PDF.js OpenJPEG/JBIG2/QCMS                       | Retain lazy codec WASM in PDF.js Worker                                                  | Codec semantic/throughput benchmarks not run                                                  |
| PDF QuickJS                                      | Omit unused scripting runtime; PDF scripting disabled                                    | Interactive document scripts/XFA unsupported                                                  |
| PDFium / HarfBuzz subsetter                      | Exclude native-font-dependent content rewrite; PDF.js + pdf-lib for supported operations | Existing PDF content rewrite, secure redaction and PDF-to-Word unavailable in browser adapter |
| Swift Vision / Windows OCR                       | Drop native helper processes; visible unsupported capability                             | No OCR language-model download in baseline                                                    |
| Desktop CLI / updater / OS menus / process tools | Exclude from web graph; browser shell/platform substitutes                               | Desktop-only functions intentionally unavailable                                              |
| Desktop AI subprocess tools                      | Exclude; user-initiated BYOK browser adapters                                            | Provider CORS restrictions still apply                                                        |

The source inventory found 563 native-oriented imports in 218 files in the pre-integration checkout. It includes retained desktop code and build tools and **does not mean those files are bundled**. The shell's module-graph gate separately rejects Electron/Node dependencies in the actual browser build.

## Reproduction and remaining gates

`packages/xlsx-wasm/scripts/build.mjs --all` builds all three Rust profiles. Set `WASM_OPT` to Binaryen 123 to create separate optimizer candidates. No optimizer is required for the selected default `speed` build. See [the package README](../packages/xlsx-wasm/README.md) for toolchain prerequisites and client contracts.

```
bun run --filter @gladoffice/xlsx-wasm build:profiles
XLSX_WASM_PROFILE=release WASM_OPT=/path/to/wasm-opt bun run --filter @gladoffice/xlsx-wasm build
XLSX_WASM_PROFILE=speed bun run --filter @gladoffice/xlsx-wasm build
XLSX_BROWSER=firefox XLSX_PROFILES=release,small,speed,release-oz XLSX_TRIALS=5 XLSX_ROWS=1000 bun run --filter @gladoffice/xlsx-wasm profile
XLSX_BROWSER=firefox XLSX_PROFILES=release,small,speed,release-oz XLSX_TRIALS=3 XLSX_ROWS=10000 bun run --filter @gladoffice/xlsx-wasm profile
WASM_OPT=/path/to/wasm-opt node packages/xlsx-wasm/scripts/profile-codecs.mjs --prepare
node packages/xlsx-wasm/scripts/profile-codecs.mjs
```

The `release-oz` candidate requires a build with `WASM_OPT` set. Browser executables and required system libraries must be installed independently.

Passed: existing native Rust suite (208 tests), five new memory-path/archive/recalc/conversion/bomb tests, five client lifecycle tests, package TypeScript and ESLint, actual production-bundled Firefox client smoke, and the measurements above. Full-suite integration, upstream browser OOXML fixture corpus, Chromium/WebKit, font fidelity, initial JS budget and Lighthouse are **separate integration-owner gates**. Environment launch/library failures must not be recorded as passing browser tests.

## Later integration update

Sheets and Slides now reuse the bundled Docs `unicode-range` font subsets on demand. Earlier native-audit notes describing missing shared subsets apply to the initial port checkpoint, not this later implementation. The final emitted distribution must still be checked for actual font requests and size.

## Local Ubuntu verification (2026-10-08)

Full `bun run build` on Ubuntu 26.04, Intel i7-12700H (20 threads), Node 24.21.0, **Rust 1.94.0**, wasm-bindgen 0.2.114. The machine was shared with other work, so this was not a quiet window. Evidence: `handoff/evidence/ubuntu-local-20261008/README.md` in the tag `archive/handoff`.

**Initial shell JavaScript** (distribution `742c7c9f0e7a90dd`):

| File                      |        Raw |       gzip |     Brotli |
| ------------------------- | ---------: | ---------: | ---------: |
| `home-*.js`               |     26,227 |      9,292 |      8,188 |
| `protocol-*.js`           |     15,769 |      6,059 |      5,358 |
| **Total (150 KB budget)** | **41,996** | **15,351** | **13,546** |

**Per-editor preload set** (Brotli, everything Home prefetches for that editor, including its workers and the XLSX WASM): Docs 1,316,326; Sheets 3,471,561; Slides 1,006,582; Markdown 748,718; HTML 446,761; PDF 533,286.

**XLSX WASM.** This build's `speed` binary is **not** the one measured above: SHA-256 `de6b0ebbaeaee96854c6758e3f7d03576e96a260a3f570236f6aeba2181f1347`, 5,104,743 raw / 1,654,428 gzip / 1,091,501 Brotli bytes (the measured binary, `c2fcc7d2…`, was built with Rust 1.99). Re-measured in Firefox 153 with the same script and trial counts, unthrottled loopback, machine not idle:

| Rows   | Cold load | Parse/index | Cold recalc | Warm recalc |
| ------ | --------: | ----------: | ----------: | ----------: |
| 1,000  |       132 |          50 |          44 |           4 |
| 10,000 |       134 |         367 |         415 |          35 |

Same order as the cloud figures; different CPU, compiler and load, so do not compare them row by row. The profile choice was not re-evaluated.

**Lighthouse 13.5.0, desktop preset, local `bun run preview`:** performance 100 (FCP 0.2 s, LCP 0.3 s, TBT 0 ms, CLS 0) in three consecutive runs; accessibility, best practices and SEO 100 in light and dark mode after the Home contrast/ARIA/robots fixes. Loopback with simulated throttling is not a public-internet measurement.

**Engines.** Production-bundled XLSX client smoke passed in Chromium 151, Firefox 153 and WebKit 26.5 with zero main-thread WASM compile/instantiate calls and zero WASM requests before intent.

## Lighthouse LCP check, batch37 (2026-11-26)

The release check of docs/RELEASE.md, run on the final batch37 build (6c21f11211, served by
`vite preview` on 4179): `node tools/lighthouse-pages.mjs http://127.0.0.1:4179 --runs 3
--presets mobile,desktop --perf-report-only`, median of three runs. **Not an idle machine:**
other agents were building and testing, load average 31–47 during the run, and the mobile
preset's 4× CPU slowdown multiplies that. These numbers are not the release measurement: the
check is to be repeated on an idle machine (and on the real hosting after the first deploy).

| Page   | Mobile LCP (s) | Mobile TBT (ms) | CLS (mobile) | Mobile score | Desktop LCP (s) | Desktop score |
| ------ | -------------- | --------------- | ------------ | ------------ | --------------- | ------------- |
| home   | 2.54           | 613             | 0.001        | 78           | 0.78            | 92            |
| docs   | 2.82           | 1745            | 0.007        | 64           | 0.71            | 82            |
| sheets | 2.84           | 7392            | 0.007        | 54           | 1.36            | 55            |
| slides | 5.69           | 8570            | 0.007        | 31           | 1.55            | 55            |
| design | 3.91           | 10504           | 0.009        | 43           | 1.63            | 52            |
| web    | 3.88           | 6897            | 0.008        | 45           | 1.59            | 52            |
| movie  | 8.46           | 26415           | 0.012        | 26           | 2.68            | 38            |
| pdf    | 6.03           | 9780            | 0.008        | 30           | 1.59            | 54            |
| image  | 5.82           | 4282            | 0.010        | 33           | 1.40            | 63            |
| svg    | 5.61           | 2941            | 0.008        | 35           | 1.53            | 62            |
| code   | 3.14           | 1859            | 0.006        | 61           | 0.78            | 78            |
| music  | 3.29           | 4031            | 0.162        | 47           | 1.09            | 69            |
| audio  | 3.20           | 1687            | 0.006        | 62           | 1.88            | 52            |

Under this load every page is over the 2.5 s mobile LCP target, Home just (2.54 s). Causes are
not established from a loaded run; the long TBT (main-thread work while the editor opens) is
the likely common factor, largest in Video, Design, PDF and Slides. Music's CLS 0.162 on mobile
is a layout shift of its own and does not depend on load. Accessibility, best practices and
SEO were at least 96 on every page.

## Heading first and Music's layout shift (perf/lcp-mobile, 2026-11-27)

Cause found on every page: the LCP element is Home's heading (an editor's new link opens on
Home first), and it waited for one task that mounted the whole app (top bar, Home's cards,
sections and footer) before the first paint; in a 4× CPU trace the cards alone were a third of
it and the editors none. Lighthouse's mobile preset multiplies that task by four, so machine load
moved every LCP. Fixes: Home's heading paints alone first and the rest follows after that frame
(shell.md, Home › Heading first); a new link opens its tab after that frame; Music's page is
drawn only once the score area has a size, and its status bar keeps the zoom group's room while
the group loads (music/editor.md, Zoom and system spacing › Nothing moves while it opens).

Measured A/B, `node tools/lighthouse-pages.mjs … --runs 3 --presets mobile --perf-report-only`,
the build before (45b959c570) and after (faf529696d) served in turn by `vite preview` on 4211,
page by page, so both saw about the same load (`../tmp/lcp/ab.sh`). Load average (1 min) about
15–25, rising to 40–57 for Home, Docs and Code. Medians of three runs:

| Page   | Load (before / after) | Mobile LCP before → after (s) | CLS before → after | Score before → after |
| ------ | --------------------- | ----------------------------- | ------------------ | -------------------- |
| music  | 24 / 17               | 3.61 → 2.77                   | 0.162 → 0.007      | 43 → 53              |
| movie  | 15 / 22               | 4.03 → 2.51                   | 0.012 → 0.012      | 43 → 71              |
| pdf    | 19 / 16               | 2.74 → 2.46                   | 0.007 → 0.001      | 72 → 70              |
| slides | 18 / 23               | 5.87 → 2.98                   | 0.007 → 0.007      | 30 → 50              |
| design | 22 / 19               | 3.72 → 3.01                   | 0.009 → 0.009      | 50 → 50              |
| home   | 25 / 42               | 6.71 → 2.42                   | 0.000 → 0.001      | 30 → 69              |
| docs   | 39 / 47               | 7.39 → 2.68                   | 0.008 → 0.006      | 27 → 56              |
| code   | 51 / 57               | 6.86 → 3.41                   | 0.006 → 0.009      | 28 → 46              |

After the fix the observed first paint is about 0.2 s on a quiet run, and the simulated LCP is
mostly the initial JavaScript and CSS on the preset's network (about 200 KB gzip before the
first paint). Runs whose LCP stayed over 2.5 s had a slow first paint in the observed trace
(the preview server and the mount task slowed by load: initial requests ending at 0.6–1 s
instead of 0.2 s). The release measurement on an idle machine is still to be done.

## Idle-machine check, integration build b38u (2026-12-09/10)

Build b38u (int/b38, e664d0f617), served by `vite preview`; 1-minute load 0.8–3.1 throughout, one
measurement at a time, headless Chromium (Lighthouse: headless Chrome 158). No third-party
requests. Raw output: `../tmp/perf-b38u/`.

### First template search in All

`node tools/measure-template-search.mjs <url> --runs 3`, query "birthday", 48 cards. The build has
the 32 `search/<category>.idx` files (3.0 MB gzip in all), and a first search in All fetches
exactly those 32 (no `.cjk`, no combined file). Targets: first results < 1.5 s, all < 3 s.

| Setting                    | Load (1 min) | First results (s), 3 runs | All results (s), 3 runs | Median first / all (s) | Longest task (ms) |
| -------------------------- | ------------ | ------------------------- | ----------------------- | ---------------------- | ----------------- |
| No throttling              | 1.9–2.2      | 0.44 / 0.46 / 0.47        | 0.45 / 0.47 / 0.49      | 0.46 / 0.47            | 0–60              |
| `--cpu-throttle 4`         | 2.1–3.1      | 1.68 / 1.96 / 2.04        | 1.71 / 2.00 / 2.07      | 1.96 / 2.00            | 177–260           |
| `--network fast-4g`, 1 run | 2.8–3.1      | 4.63                      | 4.65                    | 4.63 / 4.65            | 50                |

Unthrottled, both targets hold (0.46 s, against 7–9 s on 2026-12-02 under load 28). With the 4×
CPU slowdown all results stay under 3 s but the first results miss 1.5 s: the time is main-thread
work, joining the parts and filling the tree. On Fast 4G the search is network-bound: 3.0 MB of
`.idx` at about 1 MB/s is about 3 s of transfer, and the main thread is nearly idle.

perf/search-first-throttle (merged into int/b38 on 2026-12-10; design.md, Templates › search
index › On a slow CPU) shortened the join. The coordinator's idle A/B on this build with
`--cpu-throttle 4` gave a median of 1,524/1,562 ms for the first results on b38u against
1,509/1,521 ms with the branch, longest task about 150 → 115 ms. The same build measured 1.5–2.0
s in the two sets of runs, so the 4× figure sits at the 1.5 s target, not clearly under it.

### Lighthouse LCP

`tools/release-lcp-check.mjs --url <preview> --max-load 5` (docs/release-prep), Lighthouse 13.5.0,
mobile and desktop presets, median of three runs, fresh browser per run, load 1.7–2.2.
Accessibility, best practices and SEO at least 96 on every page.

| Page   | Mobile LCP (s) | Mobile TBT (ms) | CLS (mobile) | Mobile score | Desktop LCP (s) | Desktop score |
| ------ | -------------- | --------------- | ------------ | ------------ | --------------- | ------------- |
| home   | 3.13           | 102             | 0.001        | 88           | 1.46            | 95            |
| docs   | 3.15           | 441             | 0.011        | 77           | 0.72            | 99            |
| sheets | 3.13           | 1440            | 0.008        | 62           | 0.69            | 95            |
| slides | 3.14           | 176             | 0.008        | 86           | 0.74            | 99            |
| design | 3.16           | 155             | 0.018        | 87           | 0.75            | 99            |
| web    | 3.16           | 184             | 0.007        | 86           | 0.76            | 99            |
| movie  | 3.21           | 216             | 0.020        | 85           | 0.75            | 99            |
| pdf    | 3.15           | 164             | 0.005        | 86           | 0.70            | 100           |
| image  | 3.12           | 92              | 0.016        | 88           | 0.68            | 100           |
| svg    | 3.13           | 87              | 0.014        | 88           | 0.68            | 100           |
| code   | 3.11           | 103             | 0.005        | 88           | 0.68            | 100           |
| music  | 3.14           | 114             | 0.006        | 88           | 0.69            | 100           |
| audio  | 3.13           | 75              | 0.006        | 88           | 0.69            | 100           |

Every page misses the 2.5 s mobile target by the same 0.6–0.7 s, from one cause. TBT is 4–120×
lower than in batch37's loaded run, so machine load is not the cause. The mobile preset simulates
the network (150 ms RTT, 1.6 Mbit/s, 4× CPU): the observed LCP is 0.21 s, the simulated one 3.12
s. The LCP element on every page is Home's heading (`section#home-panel h1`); the simulated LCP
is the FCP (2.84 s) plus a 0.2–0.3 s render delay, TTFB about 0. Home's `index.html` has an empty
`#app`: nothing paints until `home-*.js` and its 27 modulepreloaded chunks (28 files, 174 KB gzip
as the preview serves them, 153 KB Brotli on the hosting) and four render-blocking style sheets
(23 KB) are fetched and the app has mounted. Brotli on the hosting saves only about 12 % of those
bytes. Fixed in the next section. Separate from LCP: Sheets' mobile TBT 1.44 s (score 62) and
Docs' 0.44 s (77) are the editors' own start-up work.

### Main-thread time of large file operations

`../tmp/main-thread-2b/ui-cost.mjs` (wall, main-thread task time, long tasks, longest task) and
`../tmp/b39/int/wall-time.mjs` (wall only) through the app's UI on the built preview, fresh browser
profile per run, 2 runs each, the files of 2026-11-29: the 10.7 MB 7-slide deck as .pptx and as
.glad, the 19.8 MB Rec2017_006 .docx. The .glad write, which neither script covers, by
`../tmp/perf-b38u/scripts/glad-save.mjs`, the same method: File › Save of the opened .glad deck to
the download. Load 0.9–2.0.

| Operation           | Wall (ui-cost) (s) | Wall (wall-time) (s) | Main-thread time (ms) | Long tasks sum (ms) | Longest (ms) |
| ------------------- | ------------------ | -------------------- | --------------------- | ------------------- | ------------ |
| .pptx open, 10.7 MB | 1.13 / 0.99        | 1.17 / 1.22          | 703 / 535             | 237 / 94            | 128 / 94     |
| .glad open, 10.7 MB | 0.51 / 0.48        | 1.00 / 1.17          | 385 / 355             | 60 / 58             | 60 / 58      |
| .glad write (Save)  | 0.30 / 0.32        | —                    | 87 / 86               | 0 / 0               | 0 / 0        |
| .docx save, 19.8 MB | 2.40 / 2.40        | 2.79 / 2.72          | 385 / 632             | 83 / 329            | 83 / 252     |

wall-time.mjs starts the clock without ui-cost's 1.5 s settle after the start page, so its open
times include more of the editor's own boot. On 2026-11-29 at load 12–15 (perf/main-thread-2b) the
.pptx open took 3.49 / 2.90 s wall and 1.91 / 1.54 s on the main thread, the .glad open 1.86 /
2.16 s wall, the .docx save 10.5 s wall. The longest task in these four operations is 252 ms.

`tools/measure-main-thread-ops.mjs` (the page-versus-worker split) needs the development server.
On the snapshot above its first `import()` of `glad-package.ts` got a 504 "Outdated Optimize Dep"
for `fflate` on every attempt, also after a restart. The cause was its page, /licenses: that site
page's first request starts a second Vite server on the same deps cache, which forces a
re-optimisation. Since 2026-12-11 that server keeps a deps cache of its own, the script imports
from an empty page of its own, and each import attempt has a browser context of its own with a
failed attempt printed with its module.

## Main-thread A/B, build 10 against b41b (2026-12-13)

Build 10 (917685adac, before any operation moved to a worker) against integration build b41b
(int/b41-stage, 105c48a104), both served by `vite preview`, interleaved, fresh browser profile per
run, one run at a time, the scripts of the section above. The files of 2026-11-29 were gone: the
.glad is the same 10.7 MB judo deck, the .pptx is exported from it by the CLI (7 slides), the
.docx is the same Rec2017_006; so compare the two builds here, not these numbers with earlier
sections. Load 9.5–11 for the .pptx and .glad opens, 0.7–1.5 for the rest. Raw output:
`../tmp/main-thread-ab/ab.log`.

Wall (s) / main-thread time (ms) / longest task (ms), ui-cost.mjs and glad-save.mjs:

| Operation           | Build 10                               | b41b                                 |
| ------------------- | -------------------------------------- | ------------------------------------ |
| .pptx open, 10.7 MB | 3.19 / 2,855 / 651; 1.90 / 1,646 / 625 | 6.25 / 4,064 / 674; 1.33 / 761 / 155 |
| .pptx open, 65 KB   | 0.99 / 512 / 160; 0.99 / 517 / 172     | 0.98 / 413 / 0; 0.91 / 368 / 51      |
| .docx save, 19.8 MB | 5.96 / 5,955 / 841; 5.80 / 5,811 / 810 | 3.70 / 937 / 433; 3.75 / 971 / 416   |
| .glad open, 10.7 MB | does not open (schema 6)               | 1.07 / 744 / 99; 1.27 / 891 / 102    |
| .glad write (Save)  | —                                      | 0.34 / 104 / 0; 0.35 / 97 / 0        |

wall-time.mjs (load about 1): .pptx open build 10 2.38 / 1.46 s, b41b 1.07 / 1.08 s; .docx save
build 10 2.43 / 2.47 s, b41b 2.98 / 4.84 s. The first .pptx run of each build was the first after
the previews started (cold disk and compile caches) at load 11; the second runs are the
comparison. The main thread does about half the work on a .pptx open and a sixth on a .docx save,
and no task over 0.5 s is left.

The wall-time.mjs .docx numbers above did not reproduce (perf/docx-first-save-1213, scripts and
logs in `../tmp/docx-first-save/`, the same files, built previews, fresh browser per run,
interleaved). wall-time.mjs itself, Save only, load 3.4–4.7: b41b 5.85 / 6.94 / 6.39 s, build
10 6.84 / 8.44 / 5.68 s; its full sequence once: b41b 6.57 s, build 10 7.86 s. First and second
Save in one tab (`save-ab.mjs`), the edit typed 0.5 s (quick) or 1.5 s after the streamed tail
landed (full) before Save:

| Start of the first Save | b41b first / second (s)               | Build 10 first / second (s)           |
| ----------------------- | ------------------------------------- | ------------------------------------- |
| quick, load 2.6–5.7     | 4.29 / 2.89; 4.28 / 2.99; 5.13 / 3.03 | 6.15 / 2.77; 6.25 / 2.69; 6.21 / 2.61 |
| full, load 1.6–2.3      | 3.61 / 2.60; 3.49 / 2.76; 3.77 / 2.60 | 5.91 / 4.77; 5.97 / 4.59; 5.94 / 5.77 |

A trace of the first Save (b41b) shows what the copy of the parsed document costs: 0.19 s
of serialization on the page and 0.07–0.24 s to read it in the worker, once per document. The
longest task of a first Save in both builds is the pagination's full pass after the first
edit (1.3–1.6 s, a style recalculation of 69,000 elements), which runs about 1.8 s after the
edit and so falls inside a Save pressed soon after it. The real regression was elsewhere:
the save worker runs one build at a time, and a Save pressed while the recovery copy was
being built (it starts about 3 s after typing stops) waited for that whole build first. With
the Save 6 s after typing, at load 6.5, b41b took 12.1 s (the Save's own build reached the
worker 5.7 s after the click) against build 10's 4.2 s. A Save now stops a recovery copy that
is being built (docs/spec/quality.md, Saves and opens off the page). Traced, the Save 4 s after
typing with the recovery copy in the worker at the click, load 2.6–4, first / second Save:
b41b 4.02 / 3.41 s and 4.21 / 3.56 s (the Save's build reached the worker 1.7 s after the
click), with the fix 2.71 / 2.74 s and 3.03 / 2.64 s (0.36 s after the click, a fresh worker
that is sent the document again).

## Heading in the HTML (perf/lcp-static-heading, 2026-12-10)

On build b38u, idle (load about 2), every page's mobile LCP was 3.11–3.21 s: the LCP element
is Home's heading, and the page painted nothing until the 28 initial scripts (about 200 KB
before the first paint) had loaded and mounted the app. Lighthouse's simulated LCP counts every
request that ended before the observed paint, and the scripts' High priority made them count as
render-blocking.

Fix (shell.md, Home › Heading first): on a phone the HTML holds an empty top bar and Home's
English heading and note, shown by the inline theme script only when the app will start in
English on Home with its heading; the app's first mount replaces them at the same place. The
app's module script and its preloads load with `fetchpriority="low"`, so the stylesheets come
first.

Measured on the built preview (`vite preview` on 4183, `lighthouse-pages.mjs --presets mobile
--runs 3 --lcp`, the tool from docs/release-prep), medians of three runs, load 1.4–3:

| Variant                         | home | docs | music |
| ------------------------------- | ---- | ---- | ----- |
| before                          | 3.14 | 3.16 | 3.21  |
| heading in the HTML only        | 2.56 | 2.59 | 2.72  |
| low-priority scripts only       | 3.13 | 3.17 | 3.27  |
| heading in the HTML + low prio. | 2.45 | 2.31 | 2.43  |

Then every page, A/B at the same load: the final build's `index.html` without the change (A)
and with it (B), page by page, load 1.9–3.7 (`../tmp/lcp-static/ab.sh`):

| Page   | Mobile LCP A → B (s) | B's three runs   | CLS A → B     | Score A → B |
| ------ | -------------------- | ---------------- | ------------- | ----------- |
| home   | 3.13 → 2.42          | 2.42, 2.11, 2.56 | 0.001 → 0.001 | 88 → 92     |
| docs   | 3.17 → **2.76**      | 2.59, 2.90, 2.76 | 0.011 → 0.011 | 75 → 81     |
| sheets | 3.14 → 2.30          | 2.41, 2.26, 2.30 | 0.008 → 0.008 | 62 → 70     |
| slides | 3.17 → 2.44          | 2.44, 2.77, 2.26 | 0.008 → 0.008 | 85 → 89     |
| design | 3.16 → **2.75**      | 2.96, 2.75, 2.26 | 0.018 → 0.018 | 84 → 90     |
| web    | 3.17 → 2.16          | 2.16, 2.01, 2.45 | 0.007 → 0.007 | 83 → 93     |
| movie  | 3.20 → 2.28          | 2.27, 2.88, 2.28 | 0.020 → 0.020 | 85 → 90     |
| pdf    | 3.17 → 2.30          | 2.30, 2.27, 2.57 | 0.005 → 0.005 | 84 → 91     |
| image  | 3.13 → 2.41          | 2.41, 2.41, 2.11 | 0.016 → 0.016 | 87 → 96     |
| svg    | 3.13 → 2.41          | 2.87, 2.11, 2.41 | 0.014 → 0.014 | 88 → 96     |
| code   | 3.14 → 2.11          | 2.11, 2.00, 2.26 | 0.005 → 0.005 | 86 → 96     |
| music  | 3.15 → 2.26          | 2.72, 2.26, 2.26 | 0.006 → 0.006 | 87 → 94     |
| audio  | 3.16 → **2.57**      | 2.30, 2.72, 2.57 | 0.006 → 0.006 | 88 → 96     |

Simulated FCP falls from 2.85 s to 1.06 s with both. The LCP left is a race in the observed
trace: in runs where the scripts finish before the heading paints (about 30 ms after the last
stylesheet, on an unthrottled local server) Lighthouse still counts their bytes, and LCP is
about 2.7–2.9 s; where they finish after it, about 2.1–2.3 s. Across the 39 runs of all 13
pages, LCP followed the script bytes finished before the paint (100 KB → 1.83 s, 150 KB →
about 2.3 s, 210 KB → about 2.9 s).

Tried and not taken: starting the app's scripts only after the first paint (the inline script
adds them from a `<template>`) gives 1.07–1.23 s on every run even at load 24, but makes the
app's start depend on the inline script and its CSP hash, delays the scripts by a round trip
on a slow network, and reports a CSP issue in Best practices (96). Dropped for good (decision 2026-12-31).

## Lighthouse LCP check, Alpha RC (2026-12-14)

Owner decision, 2026-12-14: for Alpha the target is a median mobile LCP of **3.0 s** per page
(was 2.5 s); starting the scripts after the first paint (about 1.1 s) was moved to Beta then, and
dropped on 2026-12-31. Reason: Lighthouse's simulated LCP counts the bytes of the initial scripts that end
before the observed paint (Heading in the HTML above), so it stays a race with the scripts (single
runs 2.0–3.3 s), while the real first paint is the real LCP: real FCP = real LCP at 34–108 ms.

Release candidate afc60092a0 (release/alpha-rc-1214), `vite preview` on 4306 and
`node tools/release-lcp-check.mjs --url … --max-load 10`, Lighthouse 13.5.0, Chrome 158.0.8127.88,
20 cores, three runs per page and preset. Not as idle as the tool's own gate (1.5): the 1-minute
load was 1.2–6.6 in pass 1 (4.63 before, 3.22 after) and 1.3–9.4 in pass 3. Pass 2 (five pages)
ran up to a load of 20 and is left out. Raw output and reports: `../tmp/quiet-measure-1214/`
(`lcp`, `lcp2`, `lcp3`). Pass 1, medians of three runs, and the median of all six mobile runs
(passes 1 and 3):

| Page   | Mobile LCP (s) | Six-run median (s) | Mobile TBT (ms) | CLS (mobile) | Mobile score | Desktop LCP (s) | Desktop score |
| ------ | -------------- | ------------------ | --------------- | ------------ | ------------ | --------------- | ------------- |
| home   | 2.16           | 2.17               | 1433            | 0.001        | 74           | 1.58            | 90            |
| docs   | 2.47           | 2.80               | 1630            | 0.008        | 70           | 0.83            | 90            |
| sheets | 2.73           | 2.45               | 2810            | 0.008        | 63           | 0.77            | 66            |
| slides | 2.76           | 2.79               | 1459            | 0.008        | 69           | 0.92            | 99            |
| design | 2.31           | 2.62               | 497             | 0.018        | 85           | 0.75            | 99            |
| web    | 2.62           | 2.77               | 520             | 0.007        | 84           | 0.81            | 100           |
| movie  | 2.90           | 2.66               | 475             | 0.020        | 83           | 0.81            | 99            |
| pdf    | 2.63           | 2.48               | 349             | 0.005        | 87           | 0.84            | 98            |
| image  | 2.87           | 2.63               | 409             | 0.006        | 86           | 0.73            | 100           |
| svg    | 2.87           | 2.87               | 584             | 0.014        | 80           | 0.71            | 100           |
| code   | 2.45           | 2.52               | 423             | 0.005        | 86           | 0.74            | 99            |
| music  | 2.69           | 2.65               | 1113            | 0.006        | 74           | 0.69            | 100           |
| audio  | 2.86           | 2.80               | 155             | 0.006        | 93           | 0.69            | 100           |

Every page is within 3.0 s on both medians (the largest is svg, 2.87 s), and desktop LCP is at
most 1.58 s in pass 1. Single mobile runs reach further: 3 of the 78 are over 3.0 s (design 3.31,
movie 3.14, slides 3.12); the target is the median. The mobile performance scores (63–93) follow
the TBT of the editors' own start-up work and stay report-only in Alpha. Best practices and SEO
are at least 96 on every page. Accessibility is at least 96 except **Home on desktop, 93** in all
three passes (`color-contrast` and `target-size`), being fixed on fix/home-a11y-1214. The check is still
to be repeated on the real hosting after the first deploy.

### Main-thread A/B, release candidate against build 10

The scripts of Main-thread A/B, build 10 against b41b, on the release candidate (afc60092a0, 4306) against build 10 (917685adac, 4307), interleaved one run at a time, fresh browser profile
per run, three runs each, load 2–4 (a run waits while the load is over 10). Build 10 gets the
same deck as a schema-4 .glad exported by itself, as it does not open the current one. Medians
of three: wall (ms) / main-thread time (ms) / longest task (ms); raw output
`../tmp/quiet-measure-1214/mt/ab.log`.

| Operation           | Build 10              | Release candidate | Wall |
| ------------------- | --------------------- | ----------------- | ---- |
| .pptx open, 10.7 MB | 1,368 / 1,096 / 426   | 1,065 / 614 / 110 | −22% |
| .glad open, 10.7 MB | 1,565 / 1,308 / 540   | 1,248 / 887 / 153 | −20% |
| .pptx open, 65 KB   | 1,033 / 545 / 181     | 934 / 403 / 55    | −10% |
| .docx save, 19.8 MB | 7,047 / 7,048 / 824   | 2,931 / 785 / 321 | −58% |
| .glad write (Save)  | 1,334 / 1,298 / 1,221 | 359 / 95 / 0      | −73% |

Firefox and WebKit are measured with the final all-browser round.

## Lighthouse LCP on the live site, dev.1 (2026-12-21)

The first measurement on the real hosting (gladoffice.com, Workers static assets), Lighthouse
13.5.0 with `tools/lighthouse-pages.mjs --presets mobile --runs 1 --lcp`, Chrome 158 headless,
fresh browser per run, each run started only at a 1-minute load under 4. Medians of three runs;
reports in `../tmp/lcp-1221/prod/`.

| Page                          | Mobile LCP (s) | Runs (s)         | FCP (s) | TBT (ms) | CLS   | LCP element                       |
| ----------------------------- | -------------- | ---------------- | ------- | -------- | ----- | --------------------------------- |
| `/`                           | **3.24**       | 2.97, 3.31, 3.24 | 1.47    | 1533     | 0.000 | Home's heading in the HTML        |
| `/new/doc` (302)              | **3.21**       | 3.59, 3.21, 3.11 | 1.58    | 2219     | 0.003 | Home's heading in the HTML        |
| `/#/new/doc`                  | **3.13**       | 2.70, 3.13, 3.17 | 1.41    | 3459     | 0.003 | Home's heading in the HTML        |
| `/styles` (307 to `/styles/`) | **6.16**       | 6.36, 5.56, 6.16 | 2.26    | 101      | 0.000 | a style card's picture            |
| `/styles/art-deco`            | **3.08**       | 2.36, 3.44, 3.08 | 2.39    | 39       | 0.001 | `p.top-also` (the top's keywords) |
| `/help`                       | 1.90           | 2.63, 1.90, 1.87 | 1.65    | 16       | 0.000 | the hero's `h1`                   |

Causes, from the reports' network records and `lcp-breakdown-insight`:

- **Home and the editors' first open** (`/`, `/#/new/doc`): the race of Heading in the HTML on
  the hosting's latencies. The heading paints once the four render-blocking style sheets are in
  (about 370-450 ms observed), and by then the 28 initial scripts are in too (220-240 KB), so the
  simulation charges them before the paint: 3.0-3.3 s, against 2.2 s on a local preview, whose
  requests take no server time. Putting the style sheets before the scripts in the HTML changed
  nothing measurable (live A/B through a routed document, six pairs). Only fewer first-open bytes
  would move it.
- **`/new/doc`**: the 302 costs about 0.1 s on the median (one hop of about 170 ms observed); the
  rest is Home's race. The redirect stays: the app is built with relative addresses
  (`base: './'`), so answering `/new/doc` with the page itself would need an HTML of its own.
- **`/styles`**: the 307 to `/styles/` (the canonical address every link uses) is one hop; the
  largest paint is a card picture with `loading="lazy"`, requested only after layout, about 2.7 s
  into the observed load, from the picture site. Fixed: a list page's first four cards load
  eagerly with `fetchpriority="high"` (styles-site.md, Browsing the styles).
- **`/styles/art-deco`**: in two of three runs the eager still life (116 KB from the picture site,
  below the first screen on a phone) finished before the first paint and was counted (3.44 and
  3.08 s against 2.36 s when it did not). Fixed: a style page's pictures load lazily.

Local A/B of the two style pages, the site before (A) and after (B), served by one small gzip
server (`../tmp/lcp-1221/ab/`), pictures and fonts from the live picture and font sites, runs
interleaved. The machine was busy (load 12-28), so these compare A with B and certify nothing:

| Page               | A runs (s)       | B runs (s) | Note                                                     |
| ------------------ | ---------------- | ---------- | -------------------------------------------------------- |
| `/styles/`         | 6.78, 4.28, 7.19 | 4.41, 3.71 | the card pictures now start with the page's style sheets |
| `/styles/art-deco` | 2.11, 1.96       | 2.32, 2.30 | the local server is too fast for the picture to race     |

Still over 3.0 s after these fixes, to confirm on the hosting after the next deploy: `/styles/`
(its picture comes from a second origin, so its connection and the four pictures' 115 KB follow
the page; the B runs' render delay was 0.6 s of a loaded CPU) and Home with the editors' first
open.

## Lighthouse LCP on the live site, dev.5 (2026-12-26)

`tools/release-lcp-check.mjs --url https://gladoffice.com --max-load 4`, three runs each, started at a
1-minute load under 2 with one Codex review beside it; reports in `../tmp/lcp-release-20261226-0725/`.

| Page   | Mobile LCP (s) | Runs (s)         | Desktop LCP (s) |
| ------ | -------------- | ---------------- | --------------- |
| home   | 2.17           | 1.45, 2.17, 3.13 | 5.25            |
| docs   | 2.47           | 2.47, 3.18, 2.22 | 0.92            |
| sheets | 2.59           | 2.90, 2.59, 1.95 | 0.97            |
| slides | 2.34           | 2.34, 2.30, 3.84 | 1.01            |
| design | 2.66           | 1.87, 2.66, 3.46 | 1.03            |
| web    | 2.30           | 2.16, 2.60, 2.30 | 1.07            |
| movie  | 2.76           | 2.77, 2.62, 2.76 | 1.07            |
| pdf    | **3.20**       | 3.76, 3.20, 3.08 | 0.86            |
| image  | 2.43           | 3.24, 2.43, 2.13 | 0.93            |
| svg    | 2.74           | 2.44, 3.32, 2.74 | 0.93            |
| code   | 2.43           | 2.62, 1.99, 2.43 | 0.96            |
| music  | 2.74           | 3.74, 2.74, 1.82 | 0.87            |
| audio  | **3.32**       | 3.36, 3.01, 3.32 | 0.97            |

- **PDF and Audio** are 0.2 to 0.3 s over the Alpha target. Their first screen is the same race of the
  heading against the initial scripts as Home's in dev.1; the runs of one page differ by up to 2 s.
- **Home on desktop** is a simulated figure: the largest element is a picture inside a template card
  below the fold's edge, painted 1.8 s into the observed load, while the heading paints at 0.5 to 0.6 s.
  The cards of that row fetch the templates' pictures at full size (3.3 MB in all, single ones up to
  364 KB for a box of 267 × 178 px).
  Since 2026-12-26 they fetch card pictures (architecture.md, Card pictures): on that day's cards at
  1440 px, 1,500 KB of pictures became 80 KB (11 files each), at one and two device pixels alike.
  Since 2027-01-01 the cards are drawn one after the other: all six had been drawn in one task, so
  the first card's picture was painted only after the fonts and pictures of the whole row. Both
  builds on one GitHub runner (run 53148081953, medians of five runs before and four after, whose
  fifth recorded no trace): LCP 3.39 → 3.08 s, TBT 143 → 74 ms, score 79 → 83; 15 fonts before the
  largest paint became 7 to 10 in three runs, and stayed 15 in one. On mobile the largest paint is
  the heading, which this does not touch. What remains is the strip itself: the shelf, the
  renderer, the template and only then the picture, about 1.8 MB in all. A score of 95 needs an
  LCP of about 1 s, so on a day with such a first card it takes a picture of the card made at build
  time instead of a live drawing.

## Lighthouse LCP of the style pages on the live site, dev.8 (2026-12-29)

`tools/lighthouse-pages.mjs --presets mobile --runs 3 --lcp`, started at a 1-minute load under 0.5. Medians:

| Page               | Mobile LCP (s) | On dev.1 | CLS   |
| ------------------ | -------------- | -------- | ----- |
| `/styles`          | **3.30**       | 6.16     | 0.000 |
| `/styles/art-deco` | 2.10           | 3.08     | 0.190 |

The style page's CLS was 0.04, 0.20 and 0.19 in its three runs (0.001 on dev.1). Two causes, found
on 2026-12-30:

- The style's own fonts (Lato and Limelight on Art Deco) arrive after the first paint. In the
  system's font the crumbs and the keywords took a line more each, so the name, the keywords and the
  preview jumped up by 30 to 53 px (0.17 in one step). The text now starts in a device font
  scaled to the style's fonts (styles-site.md, Each style page wears its own style).
- On a phone the preview bar grew to a second row when the page's script showed its buttons, in
  the runs that painted before the script ran (0.01 to 0.10). Their room is now kept from the start.

Measured by routing the change into the live pages of four styles (Art Deco, Vintage Circus, Lit Haiku,
Airline) in English, Chinese and Arabic: headless Chromium at 412 × 823, 1.6 Mbit/s, 150 ms, CPU
slowed 4 times, three runs each. CLS was 0.007 to 0.246 before and 0.004 to 0.011 after (Art Deco
in English 0.222 to 0.236, then 0.005 in each run). Not yet measured with Lighthouse on a deployed site.

Followed up on 2026-12-31 and 2027-01-01:

- **No commit brought the shift.** The site as built on 2026-12-21, before the changes to these pages,
  shifts by 0.209 to 0.239 in today's browser, and dev.8's page with each of those changes undone by
  0.19 to 0.26. The shift shows when the first paint comes before the style's fonts; why the runs
  of dev.1 did not show it is not known.
- **A third cause**, on other styles: the favourites star beside the name was shown by the page's
  script and took 56 px from the name, which then wrapped to one more line (by the fonts' widths
  232 of 1,134 names in English, 228 in French, 154 in German, on a phone). Its room is now kept too. Abomey
  appliqué: 0.256 on dev.8, 0.128 with the first two causes mended, 0.000 with all three.
- **Left as it is:** in the scaled device font about 2 % of the names still take another number of
  lines than in their own font (28 in English, 27 in French, 17 in German).
- **`/styles`**: its largest paint, a card picture, waits for the 307 to `/styles/`. Paired live runs
  at a load of 18 to 22, so for comparison only: `/styles` 3.38 s (3.38, 2.87, 3.67), `/styles/` 2.98 s (2.98,
  2.71, 3.08). The site's own links and the canonical address are `/styles/`; only a typed or outside
  `/styles` pays for the hop. The pictures already start with the page's style sheets.

Same throttling as above, medians of three runs, dev.8 against a build with the first two causes mended:

| Page (412 px)           | dev.8 | Built |
| ----------------------- | ----- | ----- |
| Art Deco, English       | 0.230 | 0.005 |
| Art Deco, Chinese       | 0.218 | 0.005 |
| Art Deco, Arabic        | 0.041 | 0.004 |
| Academic Art, English   | 0.048 | 0.009 |
| Academic Art, Arabic    | 0.150 | 0.010 |
| Abomey appliqué, Arabic | 0.006 | 0.001 |
