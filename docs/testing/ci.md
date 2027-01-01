<!-- SPDX-License-Identifier: Apache-2.0 -->

# CI tiers

CI has a push tier and three release suites (owner decision, 2026-11-22, replacing the
nightly full tier of 2026-11-17; `docs/spec/quality.md` › CI holds the rules). The push tier
is the merge gate and stays fast. Everything slower runs in a release suite, started by hand
only, early, before a release: no test runs on a schedule (the weekly advisory scan only
reports; Supply chain, below), and no tag, release or deploy
starts a suite. The release gate then only looks up the recorded green run and reruns
nothing: trigger early, the gate reuses the recorded result. The owner's runbook, from the
release commit to the published release, is [`docs/RELEASE.md`](../RELEASE.md). Locally,
`bun run test:affected` stays the check before a commit.

| Tier                  | Trigger                                                                                                            | Workflows (jobs)                                                                                                                                                                                                                                                       | What runs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Estimate (GitHub Free: 20 jobs at once, 5 on macOS)                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Push                  | every push to `main`, every pull request to `main`, by hand                                                        | `ci.yml` (`checks`, `typecheck`, `cli-native`, `test` ×4), `web.yml` (`build`, `e2e` ×16, `e2e-quarantine`, `report`)                                                                                                                                                  | formatting, licences (npm and Rust), every `check:*` guard (`check:coverage-map` among them), lint, `typecheck:all`, committed fixtures, dead code; the CLI's Linux x64 native addon and its native tests; the MP3 wrapper's Rust tests, `test:all`, the sheets compatibility gate; one sparse `build:web` and `check-web-build`; the `push` E2E set on Chromium, `e2e/web/ui-consistency.spec.ts` among it                                                                                                                                                                                  | ≤ 25 min; estimated 21-30 min, about 25: setup, build, one E2E shard and the report in a row (see Push tier budget) |
| Release suite (full)  | by hand only, before a formal release (Beta, 1.0.0, every later minor or major), or an Alpha; an evening before    | `full.yml` → `release-suite.yml` level `full` (`build`, `start-macos`, `linux` ×24, `windows-shards` ×16, `report` ×2, `load-sensitive` ×5, `site-modes` ×3, `render-harness`, `visual-diff`, `ui-sweep`, `lighthouse`, `a11y`, `sites`, `os-build-windows`, `notify`) | the `full` E2E set on Chromium, Firefox and WebKit on Linux, on Chromium and Firefox on Windows, then the load-sensitive specs alone on each; the template-, picture- (img0-img2) and font-site modes; the render harness; the visual diff; the UI sweep; Lighthouse on Home and every editor's first open (mobile and desktop, four categories, median of three runs; accessibility, best practices and SEO ≥ 95; Alpha: performance report-only; Beta: restore ≥ 95); the axe-core scan; the style and the Help sites, with Lighthouse on their pages; build and web unit tests on Windows | about 3-5 h (estimate: never run without its Macs)                                                                  |
| Release suite (lite)  | by hand only, before an Alpha (`vX.Y.0-alpha.N`), a patch (`vX.Y.Z`, Z > 0) or a tester build                      | `release-lite.yml` → `release-suite.yml` level `lite` (`build`, `start-macos`, `linux` ×24, `windows-shards` ×8, `report` ×2, `load-sensitive` ×3, `site-modes` ×3, `render-harness`, `visual-diff`, `sites`, `os-build-windows`, `notify`)                            | the `full` set on three browsers on Linux, Chromium on Windows; the load-sensitive specs on Linux; the site modes; the render harness; the visual diff; the style and Help sites (no Lighthouse); os-build. No UI sweep, app Lighthouse or axe-core scan                                                                                                                                                                                                                                                                                                                                     | about 1 h 45 min with every runner free, 2 h 30 min beside other runs (Release suite times)                         |
| Release suite (macOS) | started by a full or lite run once its build is done; blocks nothing                                               | `release-macos.yml` → `release-suite.yml` level `macos-full` or `macos-lite` (`macos-shards` ×24 or ×8, `report`, `load-sensitive` ×3 in full, `os-build-macos`, `notify`)                                                                                             | the macOS half of that suite on its build: WebKit (lite) or three browsers (full), the build and web unit tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | hours, three Macs at a time                                                                                         |
| Release suite (sites) | by hand only, after site-only changes (Help text, style pages)                                                     | `release-sites.yml` → `release-suite.yml` level `sites` (`sites`, `notify`)                                                                                                                                                                                            | `build:styles-site`, the Help and docs builds, their E2E on Chromium, Firefox and WebKit (Linux), Lighthouse on their pages (median of three runs; its accessibility category is axe-core's rules)                                                                                                                                                                                                                                                                                                                                                                                           | about 30-60 min                                                                                                     |
| Desktop suite         | by hand only, before a desktop release, with the systems it will publish                                           | `desktop-suite.yml` (`plan`, `desktop` per system, `notify`)                                                                                                                                                                                                           | the desktop script, native and Electron unit tests, the packages from electron-builder (check builds without the converter), the `electron` E2E project on Linux, the smoke and OS checks on Windows and macOS, the Windows installer and MSIX                                                                                                                                                                                                                                                                                                                                               | about 1-2 h per system, in parallel                                                                                 |
| Release gate          | a tag `v*` (`release-web.yml`); `desktop-release.yml` by hand on a tag; `bun run deploy` and `deploy:app`; by hand | `release-gate.yml` (`gate`), then `desktop-release.yml` (`plan`, `package` per system, `updates`) and `release-web.yml` (`cli-native` ×6, `build`, `provenance`, `cli-provenance`, `on-main`, `deploy`, `publish`, `npm`)                                              | the push tier passed on the commit and a release-suite record covers it, and for a desktop release a green Desktop suite run on the commit with its systems (GitHub API; nothing started or rerun); then one build of the packages and a short smoke of that output                                                                                                                                                                                                                                                                                                                          | gate under 1 min; smoke ≤ 10 min (estimated 5-8) on top of the package build                                        |

The lite estimate is calculated from a run (Release suite times, below); the full, macOS and
Desktop ones are guesses until a run measures them.

## Test matrix by system

Owner decision, 2026-12-10 (`docs/spec/desktop-electron.md` › Tests). A **smoke** is: each
editor opens, edits, saves and exports once, plus the OS-integration items.

- **Desktop (Electron).** The full desktop E2E runs on Linux only. Electron is Chromium, so
  the web Chromium E2E already covers the UI and the editors; the `electron` project
  (`e2e/desktop/`) adds only desktop-specific specs: file read and write, grants, atomic
  save, system dialogs, a real file drop, updates and the first-run question, native compute
  (GPU included), the close guard, open-with and launch files, single instance, H.264 and
  AAC. Windows and macOS run a short smoke plus OS-integration checks in CI: start, open and
  save, system dialogs, drop, Ctrl and ⌘ shortcuts, IME, system fonts, codecs, GPU, update,
  install and uninstall.
- **Web.** The full E2E runs on Linux in Chromium, Firefox and Playwright's WebKit (per
  change Chromium only; all three before a release, as now). macOS CI runs a smoke in real
  Safari (the only real Safari); Windows CI runs a smoke in Chrome or Edge for OS
  integration (fonts, file pickers, Ctrl shortcuts, IME, GPU).

The desktop half is in the Desktop suite's `desktop` job: the `electron` project on Linux
under Xvfb, the Windows and macOS smoke, the packages from electron-builder (migration step
10, `docs/spec/desktop-electron.md` › Migration); it does not run on push. The web half
still differs from this plan in two places: `macos-shards` and `windows-shards` run the full E2E set on three
browsers on macOS and on Chromium and Firefox on Windows (full), and WebKit on macOS and
Chromium on Windows (lite),
where the plan has a smoke in real Safari and in Chrome or Edge; and Playwright's WebKit on
macOS is no longer the Safari stand-in.

## Push tier

`ci.yml` and `web.yml` together are the push tier; every job runs once, in parallel where it
can:

- `ci.yml` › `checks`: `bun run licenses`, `check:new-deps`, `cargo deny check licenses` (every shipped Rust graph),
  `format:check`, `check:theme-colors`, `check:core-env`, `check:file-size`,
  `check:duplicates`, `check:native-controls`, `check:storage-access`, `check:replacements`, `check:composing`, `check:locale-calls`, `check:timing-asserts`, `check:sheets-style-writes`, `check:licence-headers`, `check:asset-sources`, `check:author-names`, `check:upstream`, `check:skill-version`, `check:versions` (every file of the release-check's version table agrees with the root `package.json`), `check:binaries`, `check:repo-growth`, `check:picture-sites`, `check:english-comments`,
  `check:home-paths`, `check:shortcut-notation`, `check:imports`, `check:layers`, `check:cycles`, `check:worker-imports`, `lint` (Oxlint for
  TypeScript and JavaScript, then ESLint for every `.svelte` file), the committed docx fixtures
  against their generator, `check:dead-code`. The changed-file checks compare with the pull
  request's base (`HEAD^1` of its merge commit), else with the last push whose `ci.yml` run was
  green (`tools/ci/last-green-push.sh`; also the headless-parity guard's base): against the
  previous push, a file broken in a red push would pass unseen in the next. With no green push
  before the commit, or one that a rewrite took out of `main`, it warns and takes `HEAD^1`. Locally
  `format:check` measures from the merge base with `next`.
- `ci.yml` › `typecheck`: `typecheck:all`, in a job of its own as it is the longest check
  (one workspace after another): the plain `tsc` checks on TypeScript 7 (`tools/tsgo.mjs`),
  svelte-check and the two `.mjs` tool checks on TypeScript 6. `bun run typecheck:fast`
  (svelte-check on the experimental tsgo API) is for local use only and is not in CI.
- `ci.yml` › `cli-native`: `cli-native.yml` for `linux-x64` alone (docs/spec/native-compute.md,
  The command line): on `ubuntu-22.04` it builds the CLI's addon
  (`cargo build --release --locked -p gladoffice-cli-native`, with NASM), loads it, runs
  `packages/cli/tests/native-addon.test.ts` and `native-parity.test.ts` with
  `GLADOFFICE_NATIVE_ADDON` naming it, writes its notices and packs its platform package
  (`packages/cli/scripts/native-packages.mjs`; artifact `gladoffice-cli-linux-x64`, 7 days),
  so the native path cannot rot. Beside the other jobs; the addon's targets are cached per
  `Cargo.lock`, so a push recompiles only GladOffice's crates. Measured 2026-12-21 at `-j 4`
  (four of a 20-thread i7-12700H's threads, load 2–3): the release build 2 min 47 s from
  nothing, 23 s with the dependencies built (the full LTO's single link is small: the addon
  is 3.5 MB); a thin-LTO, 16-unit profile saved only 10 s and 3 s, so the push tier builds
  the release profile it ships. The native tests took 2 min 44 s (AVIF 88 s, Trace image
  37 s, MP3 2 s, the rest the CLI's build). Estimated on GitHub's 4-vCPU runner, about 1.5×
  slower a thread: 10–12 minutes with the cache (setup 3–4, build 1, tests 4–5, notices
  and pack 1), 15–17 without, well inside the `test` shards' time, so it adds nothing to the
  push tier's wall time.
- `ci.yml` › `test` ×4: `test:all` (every workspace, cutout and the web unit tests) split into
  four shards by `node tools/ci/test-shard.mjs <i>/4`, which reads test:all's commands from
  the root `package.json` and spreads them by their measured durations; a root script that is
  itself an `&&` chain (`test:web:unit`) counts as its parts, each a command of its own. The
  lists miss nothing (`tools/ci/tests/test-shard.test.mjs`: `every workspace with tests or a
typecheck is in test:all or typecheck:all`, `every test file of the tools is in a root script`;
  `node --test` says nothing about a path that is not there when it is given others). A
  command that prints nothing for 10 minutes (passing ones are never silent for a minute) fails: the runner lists
  its processes, a vitest worker named by its test file where the package sets that up
  (`packages/artboard/tests/name-worker.ts`), prints the JavaScript stack of the busiest Node
  process among them (paused through its inspector, which SIGUSR1 opens: a worker in a busy
  loop runs no timer or signal handler of its own), and kills them, so a hung run costs 10
  minutes and names its file and line instead of using up the job's timeout. In artboard that
  setup file also ends a worker still alive two minutes after its file's tests, naming the
  file, so vitest fails that file at once. On GitHub's runner a vitest command whose failures
  all name test files runs those files once more, each in its own project; when they pass,
  the command passes and each file is listed as flaky (a warning annotation and the shard's
  summary) to be fixed. A failure that names no test file (an unhandled error, a quiet
  command, a step that is not vitest) is never run again (owner decision, 2026-12-20: a busy
  runner made a different test or two fail in every burn-in round). A passed retry stands for
  the whole command, so in every command vitest is the last step: a step after it would count
  as passed without having run (`in every command of test:all vitest is the last step`,
  `tools/ci/tests/test-shard.test.mjs`). Some tests skip themselves where a program is
  missing, so `.github/actions/test-tools` installs xmllint, poppler (the PDF typing tests)
  and ffmpeg (the video and sound checks) here and in the release suites' Linux shards, and
  fails the job when one is not there. Shard 1 also runs the MP3 wrapper's `cargo test` and
  the sheets compatibility gate. The API contract tests
  (`packages/cli/tests/api-contract.test.ts`, `apps/web/tests/control-contract.test.ts`) run there and fail when the public API differs from `packages/cli/api/`; the classifier
  `node tools/api-diff.mjs` runs from `test:affected` (docs/spec/agent-connector.md, Contract
  snapshot).
- `web.yml` › `build`: one sparse `build:web` (`GLADOFFICE_SPARSE_BUILD=1`; of the packs only
  the hosted fonts, the model and SVG asset libraries, which the 3D model and fly-through
  layer specs draw, the maps' data, the template data, the music library and the PDF editor's
  files, and the AI fill's model, with a step that fails when the build lacks it)
  and `check-web-build`, uploaded with the content site
  (`dist-usercontent/`, which the preview needs to start), the sheets fixtures, the hosted-font
  lists, the model library's files, the maps' data (`video-map.spec.ts` skips without it), the
  SVG asset library's index (the asset specs count the library from it), the PDF editor's fonts, the templates' search words, the few templates
  and the one piece the specs open, and the generated WASM for the shards (the specs that run
  the real CLI build its bundle from the checkout, and the shards fetch no packs and build no
  WASM); `web-dist-full` below holds the same folders. The Chromium shards (on Windows none)
  take web-setup's `cli`: Rust 1.94.0 and `cargo fetch --locked` of the two WASM crates,
  since the CLI bundle's `THIRD-PARTY-LICENSES.txt` reads their locked sources.
- `web.yml` › `e2e`: the `push` set (`e2e/web/ci-specs.ts`) on Chromium in sixteen shards
  against that build, served by `vite preview` on 4174. Every job waits for the servers it
  starts with `tools/ci/wait-for-url.sh`, which fails the step with the server's log when one
  never answers, so no test runs against nothing (`tools/tests/e2e-ci-specs.test.mjs`: `every
shared web build carries the content site and the CLI build inputs, and a server the tests
wait for fails the step when it never answers`); `report` merges the shards into one
  HTML and one JSON report (artifact `playwright-report-chromium`).

### Push tier budget

The push tier's wall clock is `web.yml`: setup, build, one E2E shard, the report, in a row.
`ci.yml` runs beside it in eight jobs (`checks`, `typecheck`, `cli-native`'s `plan` and
`addon`, `test` ×4) and ends earlier.

| Step                                                        | Local measure (20 threads)                          | Runner estimate |
| ----------------------------------------------------------- | --------------------------------------------------- | --------------- |
| setup with caches (Bun, WASM, cargo), fonts pack            | install 21 s, fonts pack 7 s, sheets fixtures 0.5 s | 2-4 min         |
| sparse `build:web` and `check-web-build`                    | a full build 13 min at load 20-30 (vite 2 min)      | 11-15 min       |
| E2E shard: setup, Chromium from cache, the build, its tests | 82 min of push-set tests in all                     | 7-9 min         |
| report                                                      |                                                     | 1-2 min         |

`ci.yml` in parallel (each guard measured locally on 2026-11-17 at load 20-50, one at a time):

| Step                                                                                                                           | Local         | Runner estimate       |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------- | --------------------- |
| the guards (licenses, format, theme, core-env, file-size, skill-version, binaries, english, imports, layers, cycles, fixtures) | 41 s in all   | about 1 min           |
| `check:duplicates`                                                                                                             | 148 s         | 3-4 min               |
| `lint` (Oxlint 3-5 s, then ESLint on the `.svelte` files) with no cache / with a warm cache                                    | 140 s / 30 s  | 1-5 min               |
| `typecheck:all`                                                                                                                | 750 s         | 13-17 min             |
| `check:dead-code`                                                                                                              | 178 s         | 4-6 min               |
| MP3 `cargo test`                                                                                                               | 15 s (built)  | 1-2 min               |
| `test:all`, all cores (sum of vitest durations, 2026-11-14 logs)                                                               | 1,115-1,256 s | 4 shards, 23 min each |
| `test:all`, `VITEST_MAX_WORKERS=4`: its first 12 of 59 commands                                                                | 658 s         |                       |
| sheets compatibility gate                                                                                                      | 0.7 s         | under 1 min           |

`typecheck:all` after the move to TypeScript 7 for the plain `tsc` checks (2026-11-26, nice 10): the
45 plain checks took 229 s wall and 459 s CPU on TypeScript 7 against 1,091 s and 1,181 s on
TypeScript 6, one right after the other at load 20-45; on a quiet machine the research run
measured 32 s and 150 s against 289 s and 534 s (TypeScript 5.9: 278 s and 540 s). The
whole of `typecheck:all` took 1,006 s wall and 2,011 s CPU at load 10-13 (TypeScript 5.9.3 on the
same tip: 3,858 s and 3,544 s at load 24-60). The 30 svelte-check checks stay on TypeScript 6
and are most of what is left; `bun run typecheck:fast` runs them in 345 s (local only).

How the E2E share was chosen: Playwright keeps a spec file in one shard (the config is not
`fullyParallel`), so a shard lasts at least as long as its longest file. The only complete
per-test timing of today's push set is the Firefox run of 2026-11-17 (`../tmp/xb-e2e-2/`,
1,632 tests, 198 min of test time, 16 local shards at load under 26); the Chromium runs of
2026-11-10 and 2026-11-14 took 3-5 h for 1,200-1,550 tests on a machine at load 40-60, so
the Firefox timing serves as the estimate for Chromium on a runner. The 37 files over one
minute (116 min, 728 tests; `editor-performance.spec.ts` from the Chromium run, as it skips
Firefox) moved to the release suites as `SLOW` in `e2e/web/ci-specs.ts`; 82 min and about 900
tests stay, about 5 min per shard in sixteen. A smaller cut (two minutes per file) would
have kept 106 min, about 7 min per shard; one at 45 s would keep 65 min. A spec file named
`*.nightly.spec.ts` stays out of the push set by its name (`NIGHTLY` in `ci-specs.ts`) and
runs in the release suites; acceptance: `*.nightly.spec.ts files run in the release suites only,
never on push` (`tools/tests/e2e-ci-specs.test.mjs`).

A free account runs 20 jobs at once. The push tier has 26 (`checks`, `typecheck`, the two of
`cli-native`, four `test`, `build`, sixteen `e2e`, `report`), but the `test` shards end about when the build
does, so at most a few E2E shards wait a minute or two. `test:all` cannot be one job: it took
about 20 minutes with every core of a 20-thread machine.

After the first runs on GitHub, re-measure: download `playwright-report-chromium` of a push
run and sum its JSON report by file:

```bash
node -e "const r=require('./report.json'),t={};const w=(s)=>{for(const p of s.specs??[])for(const x of p.tests)t[p.file]=(t[p.file]??0)+(x.results[0]?.duration??0);(s.suites??[]).forEach(w)};r.suites.forEach(w);for(const[f,ms]of Object.entries(t).sort((a,b)=>b[1]-a[1]))console.log((ms/6e4).toFixed(1),f)"
```

Then move files into or out of `SLOW` (a file split below a minute may come back) and set
`SHARDS` in `web.yml` (and its test) so a shard stays near five minutes of tests. The
release suites still run every `SLOW` file on three browsers, and the release gate requires
one of them green.

Measured on GitHub on 2026-12-23 (runs 51391665462 and 51391665428): `checks` 11 min,
`typecheck` 7, `cli-native` 7, `build` 11, the `e2e` shards 2-16, `report` 1. The `test` shards
took 58, 15, 26 and 40: shard 1 lost 36 minutes to a test that printed a 1 MB line, which
GitHub's log took that long over (gone since), and the weights were an old local machine's;
with that run's own times each has 23 minutes of tests, about 27 in all.

### Quarantine

A test that fails only now and then on the runner may be quarantined (owner decision,
2026-12-20), but only once it is shown to work: its feature passes against production, and
its cause is not yet found. It goes into `e2e/web/quarantine.ts` with its spec, title,
reason, date, owner and `expires` (the date + 7 days). The push shards skip it; `web.yml`'s
`e2e-quarantine` job runs exactly the listed tests, allowed to fail, and its results join the
merged report. `tools/tests/e2e-ci-specs.test.mjs` (the push tier's unit tests) fails on an
expired entry or on more than five. A test that fails steadily is a real problem, never
quarantined.

## Release suites

One reusable workflow, `release-suite.yml` (`workflow_call`, input `level`), holds every
job; `full.yml`, `release-lite.yml` and `release-sites.yml` only call it with their level
(`workflow_dispatch`, nothing else). A job that a level leaves out is skipped by its own
`if:` or because `build` is. Start one from the Actions tab (Run workflow, branch `main`) or
with `gh workflow run full.yml --ref main` (`release-lite.yml`, `release-sites.yml`), when
`main` is at the release commit. Start it early, such as the evening before, so it runs
overnight: its green run is the record the release gate looks up later, and only a product
change after it needs a new run (Release gate, below).

### Build cadence

Owner decision, 2026-12-06:

- Alpha: about two builds a day, or when the owner asks for one; each build runs the
  affected suites, `check-web-build` and a targeted Chromium E2E run.
- Beta: one build a day, and a full all-browser E2E run once or twice a week, at night.
- Before any release: a full E2E run well ahead of the release, so failures are fixed before
  the release suites start.

### Release suite (full)

`full.yml`, `release-suite.yml` level `full`, with the input `record-visual-baselines` to
record new visual-diff baselines after an intended change:

- `build`: one build with every pack and `check-web-build`, shared as `web-dist-full` by the
  E2E shards, the render harness, the visual diff, the UI sweep, Lighthouse and the
  accessibility scan. The shards fetch no packs, so it carries every folder of the push
  tier's `web-dist` and the pack files the specs that set `push` leaves out read from disk:
  the template picture the image editor specs open and the style thumbnails
  `template-site.spec.ts` lists; not the 7 GB picture pack, whose served copies are in `dist/`
  (`tools/tests/e2e-ci-specs.test.mjs` checks the list). Like the deployed build it carries
  the pinned office converter (`.github/actions/office-converter`, which the releases use
  too): in these suites a converter spec fails instead of skipping when the build has none
  (`converterManifest`, `e2e/web/helpers.ts`). The push tier's build has none, so there those
  specs skip.
- `.github/actions/web-build` makes and keeps that build; `e2e-throttle.yml` (the slow-CPU runs
  started by hand, [`e2e.md`](e2e.md) › Slow CPU) and `campaign.yml` (long sessions and damaged
  files, started by hand, [`long-sessions.md`](long-sessions.md)) use it too.
- The jobs take that build through `.github/actions/web-dist`: a download can pass with files
  missing (`dist-usercontent/` on macOS and on Linux, 2026-12-21), so it checks every file the
  build job listed (`tools/ci/web-dist-files.mjs`), downloads once more, and fails by name when
  one is still missing.
- `linux`: the `full` set (excluding server, baseline and manual measurement specs) on Chromium,
  Firefox and WebKit, in 6, 8 and 10 shards (Release suite times, below);
  `windows-shards`: Chromium and Firefox on Windows against the Linux build (no WebKit: Safari does not exist there, and
  Playwright's Windows WebKit lacks parts of Safari, such as OffscreenCanvas; decision
  2026-12-30); `report`: one HTML report per system, and its failed and flaky
  tests by name in the run's summary (`tools/ci/failed-tests.mjs`). The `full` set leaves out
  the load-sensitive specs (below).
- `start-macos`: macOS never holds up a release (decision 2026-12-22). Its jobs are a run of
  their own, Release suite (macOS), started here with this run's build and commit: a failure
  there, a Mac GitHub does not give or a start that fails (a warning) neither turns the suite
  red nor delays it, and the release gate never asks for that run. Its failures are listed by
  test in its summary and in the issue "Release suite (macos-lite) failing" (or
  `macos-full`), with the jobs that got no Mac; each one becomes a `TODO.md` line. Start it by
  hand, within the two days the build is kept, with
  `gh workflow run release-macos.yml --ref main -f level=lite -f build-run=<run id> -f commit=<sha>`.
- macOS runners: the plan gives the account five at once, and GitHub gave three on
  2026-12-21. A job it leaves without a runner is cancelled, unrun ("The job was not acquired
  by Runner"; after 72 to 83 minutes that day, about 15 the next), so eight of the sixteen
  macOS shards of two runs never ran. The macOS run therefore asks for three at most:
  `macos-shards` has `max-parallel: 3`, and `load-sensitive` and `os-build-macos` come after
  it. A job still lost this way is run again with "Re-run failed jobs", on the same commit.
- `load-sensitive`: after the shards (even when one failed), each
  `LOAD_SENSITIVE` spec alone with `--workers=1`, one job per system and browser (five, and
  three in the macOS run), so
  nothing else shares its machine; its report is `playwright-report-load-sensitive-<system>-<browser>`.
- `site-modes`: the template-site, picture-site (img0, img1 and img2) and font-site (font0
  and font1) modes, each with its own build and servers (`docs/testing/e2e.md`); a build
  that lists fewer sites than the pictures' or families' names use fails.
- `render-harness`: `flow-export`, `video-glyphs`, `video-look` and `video-strokes` with the
  artboard render harness on 4400, on three browsers.
- `visual-diff`: `e2e/web/visual-diff.spec.ts` against the baselines of the last run
  whose visual diff passed, of this commit or one before it, on any branch, never a fork's, among
  the newest 20 (`tools/ci/last-artifact.sh`; the log names the run taken and those skipped): the artifact
  `visual-baselines`, kept for 90 days and renewed by every pass. Only a run started with
  `record-visual-baselines` records them; without any, or without one state's, the job fails.
  They are uploaded only when the job passes, so a changed look keeps failing until someone
  records it.
- `ui-sweep`: `bun run sweep:ui` (`e2e/sweep/`) against the build on 4174 with
  `GLADOFFICE_SWEEP_OUT=ui-sweep`; the folder (its `REPORT.md` and screenshots) is the
  artifact `ui-sweep`. A report, not a gate: it fails only when the sweep crashes
  ([`ui-sweep.md`](ui-sweep.md)). The overflow walk ([`overflow.md`](overflow.md)) is a report
  as well, in no suite: `overflow.yml`, by hand or by a push to `check/overflow-*`.
- `lighthouse`: the complete Lighthouse release check (`docs/spec/quality.md` › Release
  checks): `node tools/lighthouse-pages.mjs http://127.0.0.1:4174 --runs 3 --out lighthouse`
  with `--perf-report-only` on Home and every editor's first open that the default build
  ships (Home's create cards,
  `apps/web/src/shell-registry.ts`), mobile and desktop presets, performance,
  accessibility, best practices and SEO; each score is the median of three runs, each run in
  a fresh browser, and any gated median under 95 fails the job. Alpha: performance
  report-only (`--perf-report-only`: printed in the table, never fails the job); Beta:
  restore ≥ 95 by removing the flag here and in `sites` (owner, 2026-11-22). Then
  `tools/check-web-performance.mjs` checks Home's desktop report against the Budgets (no
  editor, engine, WASM or font request before first paint). The table is in the run's
  summary; the reports are the artifact `lighthouse`. A runner is a dedicated VM, but its
  CPU still varies between runs: when only performance fails and the code did not change
  what loads first, re-measure performance locally on an idle machine (Running a tier
  locally) and record the result in `docs/spec/quality.md`.
- `a11y`: the complete axe-core scan of the app, `bun run check:a11y`
  (`e2e/a11y/`, docs/spec/accessibility.md, Automated scan), against the build on 4174,
  with `GLADOFFICE_A11Y_REPORT`; the artifact `a11y` holds its findings. Then the small pages of
  the same build, `bun run check:a11y-sites --project=small` (accessibility.md, The sites).
- `sites`: with every pack, the style site (`build:styles-site`; its renders are kept as
  the artifact `suite-styles-renders`, 90 days and also when a later step fails, as 20,376
  renders from nothing take about 95 minutes; it starts from the newest one of any branch,
  else from the deploy's cache `styles-renders-`, and the deploy never takes the suite's. Until
  2026-12-23 they were a cache too: GitHub evicted it, and the deploy's, within hours. A render's key
  holds `RENDER_VERSION`, `apps/styles-site/scripts/preview-jobs.mjs`, raised by hand after a change of
  the renderer), the Help site
  (`build-help.mjs --local-assets`, `GLADOFFICE_HELP_ALLOW_MISSING=1`) and the developer docs
  (`build-docs.mjs`). Once all three are built every test runs, whichever fails before it: the
  style site's built-site tests
  (`apps/styles-site/tests/build.test.ts` with `GLADOFFICE_STYLES_SITE_BUILT=1`, which
  fails when no full build is there; a plain run without a build skips them), the first two
  sites' E2E on three browsers
  (`e2e/styles-site/playwright.config.ts` and `help.config.ts`), then the accessibility of a
  page of every type (`bun run check:a11y-sites`, accessibility.md, The sites) and
  Lighthouse on their pages (the style site's home and a style page, the Help home, an
  app page and a conversion page: median of three runs; the other page types and the docs:
  one run; 95 in each category; Alpha:
  performance report-only, `--perf-report-only`; Beta: restore ≥ 95). The small pages'
  Lighthouse is in the job `lighthouse`, which has their build. The sites read
  the app's data (file kinds, top bar, tokens, strings), so every level tests them.
- `os-build-windows`, and `os-build-macos` in the macOS run: `test:web:unit`, the connector's install scripts
  (`packages/cli/tests/install-scripts.test.ts`, in every PowerShell there), `build:web`
  and `check-web-build`. The build needs about 7 GB, all the memory GitHub's macOS runner
  has, so it swaps there.
- Time limits: a job that never finished on its runner, or used more than half of its limit,
  gets a deliberately wide one (300 minutes at most; GitHub stops a job at 360), lowered to
  about twice the measured time once it has passed. The per-test timeouts catch the hangs. A
  job at its limit counts as cancelled, so the uploads run on `always()` or
  `failure() || cancelled()`, and the shards, the render harness and the site round trips
  give Playwright a `--global-timeout` below the job's, so it still writes its report.
- `notify`: when any job fails, opens the issue "Release suite (full) failing" (label
  `release-suite-full`; the other levels have their own) or comments on the open one with the
  commit, the run's link, the failed jobs and the failed tests by name. It is the only job with `issues: write`; close the issue by
  hand when the suite is green again.

The desktop packages are not in the release suites but in the Desktop suite (below), so a
desktop failure never holds up a web release.

### Desktop suite

`desktop-suite.yml`, by hand only, with `main` at the commit a desktop release will tag:
`gh workflow run desktop-suite.yml --ref main -f systems=linux`. It is apart from the web
suites (the owner's release order, 2026-12-14). Its input `systems` (`linux,windows`,
the default; `linux`; `windows`; `macos`, always a run of its own, so that it holds up no other
system's release) picks the entries, and the run's
name carries them (`Desktop suite (linux)`), which the release gate reads back: a desktop
release needs a green run on its commit that built every system it publishes (Release gate,
below). A failed run opens or comments on the issue "Desktop suite failing" (label
`desktop-suite`). Jobs: `plan` turns `systems` into the matrix; for macOS `web` makes the app's
web build on Linux, as that build needs all the memory GitHub's macOS runner has; then

- `desktop`, one per system (Linux x64, Windows x64, macOS arm64): the desktop script tests
  (`node --test 'apps/desktop/scripts/*.test.mjs'`, Linux), `cargo test`, the addon's test
  and `cargo clippy --all-targets -- -D warnings` of `apps/desktop/native`, the Electron unit
  tests, then the packages as the release builds them, without the converter
  (`node node_modules/electron/install.js`, the staged ONNX Runtime, Tesseract and PDFium,
  `app-web.mjs --desktop`, `cargo build --release` of the addon and the engine for the
  entry's target, `package.mjs --out .cache/desktop-out <system> --cargo-target … --libraries
.cache/desktop-libraries`): Linux `.deb` (with its debconf question, then inspected by
  `verify-deb.mjs`) and AppImage, Windows NSIS and the Store's MSIX (registered in developer
  mode, then removed), macOS `.dmg` for Apple silicon (`--arch arm64`; unsigned;
  ONNX Runtime publishes no Intel macOS build). `release-assets.mjs` collects the assets
  and refuses a feed naming anything else. The job fetches every pack (`packs: all`), but an
  optional one that its release lacks is only skipped with a line, so a green suite does not
  prove a complete package; the release's own pack check does (docs/spec/desktop.md, What the
  app carries). Then the development build
  (`electron:build`, `electron:addon`) runs the `electron` E2E project on Linux under Xvfb
  (`GLADOFFICE_E2E_DISPLAY` set to Xvfb's display; Openbox runs in it, since a bare X server
  maximises no window), and on Windows and macOS the smoke and
  OS checks (`probe.spec.ts`: start, isolation and the module worker, codecs, the drop
  path, the window buttons, fonts and GPU; `mp4.spec.ts`: a deck and a video exported to MP4;
  `spell.spec.ts`: the spelling languages, on Windows only;
  `native.spec.ts`: the package's native libraries, docs/spec/native-compute.md, In the
  packaged app;
  the OS-integration specs join them as they are written; the step's log ends with the probe's
  record, which names the encoders the system has); on Windows the file commands' folder hold is tested on a FAT32 and an exFAT volume (a
  virtual disk) and a network share made for it, and the NSIS installer is installed silently
  and uninstalled, with the registry read in between: another program's `.docx` default
  stays, GladOffice is under Open with and has its own formats, the Convert entry is there, a
  `.gladmusic` file opened as a double-click opens it starts the app with that file, and the
  uninstall leaves other programs' defaults, one set after the install included; then
  `windows-installer.spec.ts` runs the installer over an open GladOffice, with unsaved work and
  without (docs/spec/desktop-electron.md, An installer over the open app). A packaged
  app quits on Playwright's debugging switches, so the specs drive the development build.
  The unsigned macOS app has its ad-hoc signature checked and is started once by `launch-check.mjs`, as `package.mjs` starts
  the Linux one. Start the macOS run by hand; no release and no other run waits for it:
  `gh workflow run desktop-suite.yml --ref main -f systems=macos`.
  A step of several commands names its shell (`bash`, or `pwsh` that starts with
  `$ErrorActionPreference = 'Stop'` and checks the exit codes that matter):
  Windows runs a step without one in PowerShell, which goes on past a failed command.
- **New packages.** The input `new-packages` (`none` by default) makes packages no release
  carries yet instead of the systems': `rpm` (inspected, then installed, started, updated and
  removed in a container of the current Fedora) and `macos-x64` (an Intel Mac starts the app in the
  `.dmg` and runs its native libraries). Such a run is named `Desktop suite (new packages …)`,
  which the release gate reads as no system, opens no issue, and shares no queue with the others,
  so it can neither block nor delay a release:
  `gh workflow run desktop-suite.yml --ref <branch> -f new-packages=rpm,macos-x64`.
  Acceptance: `a new package is built only when asked for, in a run no release counts or waits
for`.

- **Flatpak.** `desktop-flatpak.yml`, apart from the suite as it compiles nothing: it takes a
  released tag's `.deb`, makes the Flatpak, installs and starts it
  (`gh workflow run desktop-flatpak.yml --ref <branch> -f tag=<tag>`; docs/spec/desktop.md,
  Flatpak). No release waits for it or counts it.

  Acceptance in `apps/desktop/scripts/ci.test.mjs`: `desktop CI builds each system with
electron-builder, macOS on Apple silicon`, `desktop CI runs the electron E2E project
on Linux under Xvfb and the smoke elsewhere`, `desktop CI rejects native Clippy warnings on
all targets before packaging`, `the macOS job takes its web build from Linux and starts the
unsigned app`, `a desktop step with several commands names its shell, so a
failed one fails the step on Windows too`.

### Release suite (lite)

`release-lite.yml`, level `lite`: the jobs above with fewer systems and browsers, for a
patch or a tester build:

- `linux` as in full (three browsers, 24 shards); `windows-shards` on Chromium,
  eight shards; `load-sensitive` on Linux only (three jobs); `start-macos` as in full, its
  shards on WebKit only (Playwright's WebKit there is the closest to Safari);
- `site-modes`, `render-harness`, `visual-diff` (with `record-visual-baselines`), `sites`
  (without Lighthouse), `os-build-windows` and `notify` as in full;
- no `ui-sweep`, no app `lighthouse` and no `a11y`.

### Release suite (sites)

`release-sites.yml`, level `sites`: the `sites` job alone, with Lighthouse on the site pages
(its accessibility category runs axe-core's rules on them). Trigger it after changes inside
the sites' own paths (`sitesPaths` in `tools/ci/release-gate.config.json`:
`apps/styles-site/`, `e2e/styles-site/`, the three sites' Wrangler configs), such as Help
text or style pages: the gate then takes it for those changes on top of the last green full
or lite record. A product change outside those paths needs full or lite again.

### Release suite times

Playwright's `--shard` deals spec files out by their number of tests. `tools/ci/e2e-shard.mjs`
deals them out by the seconds each took per system and browser (`tools/ci/e2e-times.json`; a
file not in it counts 30 s, macOS counts as Linux), so every shard of a browser lasts about as
long, and the shards per browser are chosen so that the browsers' last about as long too.
GitHub starts waiting jobs in no fixed order (run 51378535232), so equal jobs are the only way
to keep a long one from being the last. After a change that moves the times, while the run's
reports exist (7 days):

```bash
node tools/ci/e2e-shard.mjs --measure <run id>   # rewrites tools/ci/e2e-times.json
```

Release suite (lite), runs 52195324061 and 52245186681 of 2026-12-28, in minutes a job. A whole
run took 185 minutes with other runs beside it (the 9.9 GB build is uploaded as one artifact):

| Job                                               | Minutes |
| ------------------------------------------------- | ------- |
| `build`, before every job that tests it           | 18      |
| `sites`, with the renders kept (120 from nothing) | 23-29   |
| `linux` Chromium, 6 shards                        | 29-56   |
| `linux` Firefox, 8 shards                         | 39-72   |
| `linux` WebKit, 10 shards                         | 30-61   |
| `windows-shards` Chromium, 8 shards               | 34-55   |
| `visual-diff`                                     | 38-41   |
| `render-harness`                                  | 36-51   |
| `os-build-windows`                                | 19-35   |
| `site-modes`                                      | 12-19   |
| `load-sensitive`, after the shards                | 4-16    |

The jobs after the build take about 1,240 minutes together: two waves on 20 runners, longer
beside other runs (the push tier, the Desktop suite and the web release build share the 20).

Acceptance (`tools/ci/tests/test-shard.test.mjs`): `the browser shards run every spec file of
their set once, also one without a measured time`, `the measured times are each file's last
attempts, a Windows path among them`.

### Load-sensitive specs

A spec whose time budget fails when the machine is busy goes on `LOAD_SENSITIVE` in
`e2e/web/ci-specs.ts`, with the reason and the date, and is named in the `load-sensitive`
job of `release-suite.yml`. The `full` set's shards leave it out; that job runs it alone
after them. These specs are also `SLOW` (over a minute), which keeps them out of the push
set. The **Sheets 40 MB CSV round trip (serial)** step runs only
`sheets-large-csv.spec.ts` with one worker, after the preview is ready. The round-trip
budget is 90 s (270 s under Playwright Firefox). When the machine is busy, Firefox's
WebAssembly can also hit the Sheets save's 60 s no-progress limit
(`apps/sheets/src/web/bridge.ts`). Acceptance: `the full set leaves out the load-sensitive specs,
and a serial job runs each alone after the shards` (`tools/tests/e2e-ci-specs.test.mjs`).

Locally, finish the parallel run with `GLADOFFICE_E2E_SET=full` first. With the same preview
still running, wait for other builds and tests on the machine to finish, then run the CSV
spec on its own with one browser and one worker:

```bash
TMPDIR=~/.cache/gladoffice-e2e-tmp GLADOFFICE_TEST_URL=http://127.0.0.1:4174 flock ../tmp/e2e.lock \
  env -u GLADOFFICE_E2E_SET bunx playwright test -c e2e/web/playwright.config.ts \
  e2e/web/sheets-large-csv.spec.ts --project=chromium --workers=1
```

## Release gate

Checks the gate does not run, done by hand before a formal release, are in
[docs/RELEASE.md](../RELEASE.md) › Release checks still done by hand (among them the
Lighthouse LCP check on an idle machine, 2026-11-26).

`tools/ci/release-gate.mjs` decides; `.github/workflows/release-gate.yml` is a reusable
workflow (`workflow_call`, optional inputs `tag` and `desktop-systems`, output `skipped`) that runs it on the
caller's commit with `actions: read`. The same command runs locally (it reads the token
from `gh auth token`) and as the first step of `bun run deploy` and `bun run deploy:app`:

```bash
node tools/ci/release-gate.mjs                 # HEAD, its v* tag if it has one
node tools/ci/release-gate.mjs v1.0.0-alpha.1  # a tag, branch or commit
node tools/ci/release-gate.mjs main --tag v1.0.1
```

It never starts a workflow. It passes when:

1. **Push tier:** on that exact commit `ci.yml` and `web.yml` each have a successful run of
   the push itself. A pull request's run tested a merge commit, and one started by hand may
   be of another branch; neither counts. A push run that failed or was cancelled is re-run
   from its page (Re-run jobs keeps it a push's run).
2. **Release-suite record**, by the tag (`--tag`; on GitHub the tag being released; else the
   strictest `v*` tag at the commit; none counts as formal):

   | Tag                                                            | Kind       | Record that counts   |
   | -------------------------------------------------------------- | ---------- | -------------------- |
   | `vX.Y.0`, `vX.Y.0-beta.N` (Beta, 1.0.0, 1.1.0, 2.0.0, …)       | formal     | Release suite (full) |
   | `vX.Y.0-alpha.N` (Alpha; owner decision, 2026-12-18)           | alpha      | full or lite         |
   | `vX.Y.Z` with Z > 0                                            | patch      | full or lite         |
   | any other pre-release (`v1.0.0-rc.1`, `v1.0.0-alpha.1.test.2`) | prerelease | full or lite         |
   | no version tag (a deploy of an untagged commit)                | formal     | Release suite (full) |

   The record is a green run on the commit itself, or on an ancestor when no product file
   changed between that run's commit and this one (`git diff` through the compare API). The
   newest green run is compared first, up to 20; an older one is not looked at once a newer
   ancestor has product changes. When every product change since the newest green full or
   lite record is a site file, a green Release suite (sites) run on a commit with no
   product change after it covers them. What counts as a product or a site file is
   `tools/ci/release-gate.config.json` (docs/RELEASE.md, What keeps a record valid): code,
   config, data, assets and tests under `apps/`, `packages/`, `e2e/`, `tools/`,
   `fixtures/`, `skills/` and `.github/` (not their Markdown, but the shipped Markdown of
   `packages/stylepick/ai/` and `skills/`), and the root's config files; documentation,
   `TODO.md` and notes never invalidate a record. A diff of 300 files or more counts as a
   product change.

3. **Desktop suite**, for a desktop release only (`--desktop linux,windows`; on GitHub
   `release-gate.yml`'s input `desktop-systems`, which `desktop-release.yml` sets from its
   `systems` and `release-web.yml` leaves empty): a green Desktop suite run on the commit
   itself whose name lists every system released (`Desktop suite (linux,windows)`
   covers a Linux release; `Desktop suite (windows)` does not). A web release never looks
   at it, so a desktop failure never holds up the web app. Acceptance
   (`tools/ci/tests/release-gate.test.mjs`): `a web release needs no desktop run: the
desktop packages are the Desktop suite, apart from the web suites (owner’s release
order, 2026-12-14)`, `a desktop release needs a green Desktop suite run on the commit
itself that built every system it publishes`.

It prints one line per check: `PASS` with the run's link, its commit and what changed
since; `FAIL` with what to do (`trigger Release suite (full) on <sha> (gh workflow run
full.yml --ref main, …)`, `run the gate again when it passes`, `fix it, then trigger …`);
it exits 0 when all pass, 1 when any fails, 2 on a usage or API error. On GitHub it also
writes the lines to the step summary.

**Owner's skip, for emergencies only:** `RELEASE_GATE_OWNER_SKIP=1` passes the
release-suite check without a record, and a desktop release's Desktop suite check without a
run (the push tier is still checked), with `WARNING release
suite skipped by owner: …`. It comes from the release's input, never from a commit message:
`desktop-release.yml` or `release-web.yml` run by hand on the tag with `skip-release-suite`
(their dispatch input, passed to `release-gate.yml` as `owner-skip`; a tag push never sets
it; what such a run builds is published only after the owner's approval in the Environment
`desktop-release` or `production`), or the variable set
by the owner for a local `bun run deploy`. The gate's output `skipped` is then `true`, and
`desktop-release.yml` warns and writes "Release suite skipped by owner (the
skip-release-suite input of this run)." into the release notes.

`desktop-release.yml` is never started by a tag (the release order, decisions 2026-12-23 and
2026-12-27: web first, then Linux and the unsigned Windows installer, then the unsigned macOS
app): the owner runs it by hand on a tag with the input `systems` (`linux`, the default;
`windows`; `linux,windows`; `macos`, always a run of its own). `plan` turns `systems` into the
package matrix; `gate` (the reusable workflow); for macOS `web` makes the web build on Linux;
then `package` builds the chosen systems' packages, Linux (`.deb`, AppImage),
Windows (NSIS, unsigned, and the Store's MSIX as a workflow artifact, none for a tester
version) or macOS (`.dmg`, Apple silicon, unsigned), once with electron-builder, as the Desktop suite's `desktop` job
does but with the converter, and smoke-tests that output; it only reads the repository and
keeps the packages as artifacts (the `.rpm` and a Flatpak are in no release yet):

1. the tag names the release's one version (`node tools/ci/release-check.mjs <tag> --previous
<latest release>`: root, `apps/web` and `packages/cli` `package.json`, `tauri.conf.json`,
   `Cargo.toml`, the crate's `Cargo.lock` entry and `apps/desktop/package.json`), the updater sees it as newer than the latest published release, and apt sees the
   package's Debian form (`1.0.0~alpha.1`, `apps/desktop/scripts/deb-version.mjs`) as newer
   (semantic-version order: `1.0.0-alpha.1` < `1.0.0-alpha.2` < `1.0.0`), and no MSI is built
   from a pre-release without a numeric `bundle.windows.wix.version` (NSIS takes a
   pre-release; `verify-deb.mjs` then checks the `.deb`);
2. on Linux, the web build inside the packages, served by `vite preview` on 4174, opens Home
   and one file of each family (`node tools/smoke-deploy.mjs --main http://127.0.0.1:4174/
--only app-loads,files-open`);
3. on Linux, the `.deb` installs with its debconf question at its default
   (`DEBIAN_FRONTEND=noninteractive`) and starts, with no display, until its page has stored
   the region the addon gave (`apps/desktop/scripts/launch-check.mjs /usr/bin/gladoffice`,
   desktop-electron.md, Launch check; a packaged app quits on
   Playwright's debugging switches, so the suite's `electron` project drives the development
   build), and the AppImage starts the same way; the Windows installer was installed and uninstalled by the suite; on
   macOS the app inside the `.dmg` has a whole signature (`codesign --verify`) and starts;
4. `updates`, the only job that writes to the release, runs in the Environment
   `desktop-release` (the owner approves it; the updater and apt keys are its secrets), one
   run at a time across tags (`desktop-release-publish`). Before anything goes up it signs
   the `.dmg` and each package electron-updater's feeds (`latest*.yml`) name with the updater key
   (minisign, on Ubuntu 24.04: `<asset>.minisig`, each checked against the key's public
   half; a run without the key fails), checks the feeds of the systems built
   (`release-check.mjs <tag> --feeds release-assets --systems <systems>`: version, date,
   each feed naming its own system's update package, each package a release asset present
   with its `sha512` and `.minisig`) and checks the version again against GitHub's latest
   release. Then, on the tag's release (created with `--latest=false` if the web release has
   not made it), it refuses a system whose feed (macOS: the `.dmg`'s `.minisig`) is already there, fetches back an earlier
   run's system only after its files match that run's signed `SHA256SUMS`, and uploads the
   packages, their signatures and the feeds last, so no app sees a feed before its
   package's signature. With Linux among the systems the apt repository is built from the
   `.deb` as before;
5. `updates` (`attestations`, `contents` and `id-token` write; it builds nothing) attests the
   packages with `actions/attest-build-provenance` before it signs anything, then writes
   `SHA256SUMS` over the release's desktop assets (an earlier run's system included) and
   `SHA256SUMS.minisig`, checked by minisign against the app's public key before both go up
   (supply-chain audit, 2026-12-11; spec/desktop.md, Verifying a download); last, with its
   feeds up, it marks the release latest (`gh release edit --latest`) unless GitHub's
   latest carries a system's feed this release lacks. A web release is created with
   `--latest=false`, so GitHub's latest release is always a desktop release with feeds.

The release suite runs the desktop script tests, `cargo test`, Clippy and the desktop E2E. A
run by hand without a tag skips the gate and builds check packages.

`release-web.yml` on a tag: `gate` (the same reusable workflow), then `build` makes the one web
build every deployed folder comes from, with every pack and the production addresses of
`docs/deploy-cloudflare.md` step 5 (`bun run build:site`), `check-deploy` (which runs
`check-web-build`), `node tools/release-manifest.mjs --out gladoffice-web-manifest.txt` and a
tarball of the deployed folders, both kept as the artifact `gladoffice-web` (90 days; the
build job only reads the repository; measured on run 50646559371, 2026-12-20: 2 h 7 min, a
tarball of 10.7 GB, and 53 GB of the runner's 145 GB disk free at its end, 19 of them from
its `Free disk space` step), and the CLI package twice: `gladoffice-cli.tgz` with the
six platform packages as exact `optionalDependencies`, `gladoffice-no-macos.tgz` with the four
Linux and Windows ones; beside it `cli-native` and `cli-native-macos` (`cli-native.yml`,
one job per platform of `packages/cli/native/platforms.json` on its own runner) build, test
and pack the six platform packages `@gladoffice/cli-<os>-<arch>`; `provenance` (`id-token`
and `attestations` write; it builds nothing) attests the manifest and the tarball with
`actions/attest-build-provenance`, and `cli-provenance` (the same permissions) the CLI
tarballs, apart, so that only `npm` waits for the platform builds; `cli-provenance-macos`
attests the two macOS packages, and no job waits for it;
`on-main`
fails a tag whose commit is not in `main`; `deploy` (Environment `production`: the owner's
approval and the Cloudflare secrets; one at a time; `contents` and `attestations` read only)
verifies the attestation and every file of that artifact, adds the hashed files of the last ten
releases and the previous release's `usercontent` pages to it, each checked against its release's
attested manifest ([docs/RELEASE.md](../RELEASE.md) › Files of earlier releases), deploys it with the pinned wrangler
to the Pages asset sites and the four Workers, and checks the live sites against the
manifest; `publish` (`contents` write), only after `deploy` succeeded, attaches the manifest,
the build's hashed files (`gladoffice-web-assets.tar.gz`) and its `licenses/THIRD-PARTY-NOTICES.txt` to the tag's release, so a release has a web manifest only once its build is live; `npm` (Environment `npm`, a second approval of the run; `id-token` write), only after `deploy` and `cli-provenance`, publishes the platform packages, then the CLI package `build` packed, all attested (all six if both macOS packages are attested when it runs, else the other four and the CLI package that names only those), with npm trusted publishing ([docs/RELEASE.md](../RELEASE.md) › The npm package). It reruns
none of the suites' checks. Format, tool, deploy and verification:
[docs/RELEASE.md](../RELEASE.md) › The web build's manifest and provenance; the one-time
setup of the environment: [docs/deploy-cloudflare.md](../deploy-cloudflare.md), step 4. A run
by hand without a tag builds and keeps the artifact and attests and deploys nothing.

`release-web.yml`'s `deploy` job is behind the gate through `provenance`. Any other deploy
workflow calls the same gate before it deploys:

```yaml
jobs:
  gate:
    uses: ./.github/workflows/release-gate.yml
  deploy:
    needs: gate
```

## Supply chain

How dependencies and tools reach CI and dev machines (audit of 2026-12-11; owner decisions,
2026-12-11):

- **Lockfiles, no install scripts.** CI installs with `bun install --frozen-lockfile
--ignore-scripts`. The root `package.json` sets `"trustedDependencies": []`, so a local
  `bun install` runs no dependency's install script either (Bun's built-in trust list no
  longer applies). Nothing needs one: the packages that have one are esbuild (its script
  only checks the platform binary, which the optional `@esbuild/*` package already
  provides), protobufjs (a version notice), tesseract.js (a funding message) and
  electron-winstaller (picks a 7-Zip binary for Squirrel installers; we build NSIS). Electron
  45 has no install script: `node node_modules/electron/install.js` downloads its binary,
  checked against the package's `checksums.json`, once on a dev machine and as a step in the
  desktop jobs (apps/desktop/README.md); `require('electron')` also downloads it when it is
  missing. The native addon is built by `bun run --filter @gladoffice/desktop
electron:addon`, never on install. The root package's own `postinstall` (zh-TW
  generation, the packs hint) is ours and still runs. A dependency that truly needs its
  script goes into the list with the reason in this section.
- **New dependencies.** `bun run check:new-deps` (`tools/check-new-deps.mjs`, in `ci.yml` ›
  `checks`; test `tools/tests/check-new-deps.test.mjs`) fails when a tracked `package.json`
  names a third-party package, in any of the four dependency fields, that
  `tools/dependency-allowlist.json` lacks or lists without a reason, and when the list keeps
  a package nothing names. An alias (`npm:other@1`) counts as the package it installs, a URL
  or a GitHub address as itself. Adding a dependency is a deliberate entry with the reason we need
  it, reviewed with the change. The list was seeded with the dependencies of 2026-12-11.
- **Wrangler** deploys with the Cloudflare token, so it is locked with its whole tree in
  `tools/deploy/bun.lock`, its own lockfile, and run as `bun run wrangler` or, in
  `release-web.yml`, from that install; never through `bunx`, which resolves its
  dependencies fresh (docs/spec/architecture.md, Build and hosting).
- **Advisories.** `advisories.yml` runs OSV-Scanner every Monday and by hand over every
  tracked `bun.lock` and `Cargo.lock`. It only reports, as the job summary and the artifact
  `osv-results`; a finding never fails it, and nothing waits on it. The scanner is a release
  binary pinned by version and SHA-256 in the workflow. A finding is fixed by a bump within
  semver (`cargo update -p <crate> --precise`; for a package deep in `bun.lock`, an exact
  entry in the root `overrides`, `name@major` where several majors are locked). One that
  cannot be reached from what we ship (a dev or build tool, a function or feature we never
  use, a target we do not build) goes into `osv-scanner.toml` with its reason and an
  `effectiveUntil` date; one that can be reached goes there only when no fix can be taken yet
  and a decision accepts its impact (css-what under svgo, 2026-12-21). Both scans pass it with
  `--config`, since the scanner looks for a config only beside each lockfile
  (`tools/tests/release-web-workflow.test.mjs`). `tools/web-notices/*-Cargo.lock` is a record
  of a third-party build, read for licence notices only, so its findings are only reported.
- **Dependabot** (`.github/dependabot.yml`) is configured for GitHub Actions only, with
  security updates only (no routine version pull requests); npm and Cargo advisories come from
  the OSV scan. GitHub's own setting still opens security pull requests for every lockfile (five
  at once on 2026-12-23, whose 135 jobs held up a release). Such a pull request runs `checks`
  and, in one `test` job, what `test:affected` names for its change; a Cargo one also
  `cli-native`; none runs `web.yml`. The push of its merge runs the whole push tier, or by hand
  before: `gh workflow run web.yml --ref <its branch>`. A change of `bun.lock` alone names very
  little, so before its merge start `gh workflow run ci.yml --ref <its branch>` too. Acceptance: `a pull request of
Dependabot's runs the checks its change needs, never the browser suite`
  (`tools/tests/e2e-ci-specs.test.mjs`).
- **Actions** are pinned by full commit SHA with a `# vX` comment
  (`tools/tests/release-web-workflow.test.mjs`, "every action is pinned by commit"), and every
  workflow defaults to `permissions: contents: read`; a job asks for more only where it
  writes.

## Caches

| Cache                                                                                 | Key                                                                                              | Where                       |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------- |
| Bun packages (`~/.bun/install/cache`)                                                 | system + `bun.lock`                                                                              | `.github/actions/web-setup` |
| Playwright browsers                                                                   | system + Playwright version + browsers                                                           | `.github/actions/web-setup` |
| generated WASM (`packages/xlsx-wasm/generated`, `packages/trace-wasm/generated`)      | system + the spreadsheet engine's and the image tracer's Rust sources and build scripts          | `.github/actions/wasm`      |
| `wasm-bindgen` 0.2.114 binary                                                         | system + version                                                                                 | `.github/actions/wasm`      |
| cargo registry and targets (rust-cache)                                               | one shared entry per system and lockfiles, saved from `main` by `ci.yml` › `test` and `os-build` | `.github/actions/wasm`      |
| the CLI addon's targets (`apps/desktop/native/target`), Linux x64 only (about 0.5 GB) | Rust target + toolchain + `apps/desktop/native/Cargo.lock`                                       | `cli-native.yml`            |
| ESLint (`node_modules/.cache/eslint`)                                                 | `bun.lock` + eslint config + commit (newest restores)                                            | `ci.yml` › `checks`         |

A job whose WASM cache hits compiles no Rust for it; on a miss each job that needs the WASM
builds it once (a few minutes) and the next run hits. The cargo entries are one
per system because GitHub keeps 10 GB for the repository and evicts the least recently used.

The packs (8.5 GB in all) are not cached: every job downloads them from the public
`gladoffice/assets` release. Fetching all of them took 1 to 3 minutes on Linux (run
50917840093, 2026-12-21), where restoring them took 30 to 60 s, and their entry was 7.8 GB of
the 10. `packs.mjs` tries a failed download three times and checks each pack's hash.

## Running a tier locally

Workers never build; builds and E2E go through the shared locks with `--workers=1`, on port
4174, with `TMPDIR=~/.cache/gladoffice-e2e-tmp` (AGENTS.md › Commands).

`test:affected` runs the unit tests and typechecks of every workspace a change touches and of
every workspace that depends on one of them, directly or through others, as their
`package.json` dependencies (all four fields) say: a change in `packages/docx-engine` runs
`packages/gladdoc`'s tests, which import it, and those of `apps/web`, which reaches it only
through other packages; a change in a workspace nothing depends on (`apps/extension`) runs
only its own. The coordinator's integration gate (each merge into an `int/bNN` branch) takes
its unit suites from the same plan,
`bun run test:affected -- --base <the int/bNN tip before the merge> --json`
(`commands`), never from a list of workspaces picked by hand: a hand-picked gate left out
`packages/gladdoc` on 2026-12-08 and its round-trip test stayed red
(`tools/tests/test-affected.test.mjs`: `a docx-engine change runs every workspace that depends on it, a leaf change only itself`).

A moved file counts at both its paths, and Markdown inside a workspace counts as code (prompt
guides are imported and tested), except a README or a CHANGELOG. When a root file or a patch in
`patches/` changed, a passing `--run` exits 0 and its last line says that the full suite,
`test:all` and `typecheck:all`, is still needed (`changedFiles names both paths of a moved file`,
`a prompt guide counts as code of its workspace, a README does not`,
`a changed dependency patch needs a full run`,
`a passing run with a changed root file succeeds and says the full suite is still needed`).

`test:affected` stays readable on a large diff: it runs only the tool tests the change
names, in `node --test` commands of at most 20 files each (never a glob, which would take
untracked files and the slow tool tests `test:web:unit` leaves out), and its report lists at
most 20 names per line and 20 checks (`--json` gives them all; `tools/tests/test-affected.test.mjs`:
`a large diff gives short commands and a summarised report`,
`changedFiles reads a diff past git's 1 MB default output`).

```bash
# before every commit
bun run test:affected            # prints the checks and the E2E specs the change needs
bun run test:affected -- --run   # runs the unit checks

# the push tier's checks and unit tests (ci.yml)
bun run format:check             # the files changed since the merge base with next, and the working tree's
bun run licenses && bun run check:theme-colors && bun run check:core-env && bun run check:file-size \
  && bun run check:skill-version && bun run check:versions && bun run check:binaries && bun run check:repo-growth && bun run check:picture-sites && bun run check:english-comments \
  && bun run check:shortcut-notation && bun run check:imports && bun run check:layers && bun run check:cycles && bun run check:worker-imports && bun run check:duplicates \
  && bun run check:native-controls && bun run check:storage-access && bun run check:replacements && bun run check:composing && bun run check:locale-calls && bun run check:timing-asserts \
  && bun run check:sheets-style-writes && bun run check:licence-headers && bun run check:asset-sources && bun run check:author-names && bun run check:upstream
bun run lint && bun run typecheck:all
bun run fixtures && git diff --exit-code -- fixtures/generated
NODE_OPTIONS=--max-old-space-size=8192 bun run check:dead-code
cargo test --locked --manifest-path tools/mp3-wasm/Cargo.toml
VITEST_MAX_WORKERS=4 bun run test:all   # or one CI shard: node tools/ci/test-shard.mjs 1/4
bun run --filter @gladoffice/sheets compat
# the CLI's native addon (ci.yml › cli-native; needs nasm): build, then the native tests against it
cargo build --release --locked --manifest-path apps/desktop/native/Cargo.toml -p gladoffice-cli-native
mkdir -p ../tmp/clinative && cp apps/desktop/native/target/release/libgladoffice_cli_native.so ../tmp/clinative/gladoffice.node
(cd packages/cli && GLADOFFICE_NATIVE_ADDON=$PWD/../../../tmp/clinative/gladoffice.node \
  bunx vitest run tests/native-addon.test.ts tests/native-parity.test.ts)
# local only (skipped in CI): Trace image's quality budgets on real pictures kept outside git
# (packages/trace-wasm/README.md › Tests)
(cd packages/trace-wasm && TRACE_FIXTURES=/path/to/trace-fixtures bunx vitest run tests/quality.test.ts)
(cd packages/trace-wasm && TRACE_TEXT=/path/to/text-logos bunx vitest run tests/text.test.ts)

# the push tier's build and E2E (web.yml); leads only build
flock ../tmp/build.lock env GLADOFFICE_SPARSE_BUILD=1 NODE_OPTIONS=--max-old-space-size=12288 bun run build:web
node tools/check-web-build.mjs
(cd apps/web && bunx vite preview --config vite.config.ts --port 4174 --strictPort &)
TMPDIR=~/.cache/gladoffice-e2e-tmp GLADOFFICE_E2E_SET=push GLADOFFICE_TEST_URL=http://127.0.0.1:4174 \
  flock ../tmp/e2e.lock bunx playwright test -c e2e/web/playwright.config.ts --project=chromium \
  --workers=1 --shard 1/16

# Release suite (full or lite): the same build without GLADOFFICE_SPARSE_BUILD, then
# GLADOFFICE_E2E_SET=full with each --project (lite: all three; the platforms' own engines
# run on GitHub only); after the shards, run the CSV spec on its own (Load-sensitive specs);
# the site modes and the render harness (docs/testing/e2e.md); the visual diff (its spec's
# header); the sweep (full only):
GLADOFFICE_TEST_URL=http://127.0.0.1:4174 flock ../tmp/e2e.lock bun run sweep:ui
# full only: Lighthouse on every page (on an idle machine: no build, test or benchmark
# running; this is also the fallback when CI's performance scores are noisy) and the
# axe-core scan
flock ../tmp/e2e.lock node tools/lighthouse-pages.mjs http://127.0.0.1:4174 --runs 3 --out ../tmp/lighthouse --perf-report-only
GLADOFFICE_TEST_URL=http://127.0.0.1:4174 flock ../tmp/e2e.lock bun run check:a11y
# the Desktop suite's job on Linux (headless: without GLADOFFICE_E2E_DISPLAY the specs run without
# any display; the libraries as the job stages them, or --without-libraries)
node --test 'apps/desktop/scripts/*.test.mjs'
node node_modules/electron/install.js
flock ../tmp/build.lock node apps/desktop/scripts/package.mjs --out ../tmp/desktop-out --linux deb,AppImage --libraries .cache/desktop-libraries
node apps/desktop/scripts/verify-deb.mjs ../tmp/desktop-out/GladOffice-linux-amd64.deb --native-licenses ../tmp/desktop-out/stage/resources/licenses
bun run --filter @gladoffice/desktop electron:build && bun run --filter @gladoffice/desktop electron:addon
flock ../tmp/e2e.lock bunx playwright test -c e2e/desktop/playwright.config.ts --project=electron

# Release suite (sites)
bun run build:styles-site && bunx playwright test -c e2e/styles-site/playwright.config.ts --workers=1
(cd apps/styles-site && GLADOFFICE_STYLES_SITE_BUILT=1 bunx vitest run tests/build.test.ts)
GLADOFFICE_HELP_ALLOW_MISSING=1 node apps/styles-site/scripts/build-help.mjs --local-assets
bunx playwright test -c e2e/styles-site/help.config.ts --workers=1
bun run build:docs-site

# the release gate (looks up the records on GitHub; starts nothing)
node tools/ci/release-gate.mjs                 # HEAD and its v* tag
node tools/ci/release-gate.mjs main --tag v1.0.1
node tools/ci/release-check.mjs v1.0.0-alpha.1
```

A branch that changes what the user sees is ready only after the click-through: every
changed control clicked in light and dark, at desktop and phone width, on a dev server, with
screenshots in the report (`../tmp/<job>/clickthrough/`); a finding that can be asserted gets
a test in `e2e/web/ui-consistency.spec.ts`, which the push tier runs.

A local run is not a record: the gate only counts runs on GitHub.

Acceptance: `tools/tests/e2e-ci-specs.test.mjs`, `tools/ci/tests/release-gate.test.mjs`,
`tools/tests/lighthouse-pages.test.mjs`, `tools/tests/release-lcp-check.test.mjs`, `tools/tests/check-deploy.test.mjs`,
`tools/ci/tests/release-check.test.mjs`, `tools/ci/tests/test-shard.test.mjs`, `apps/desktop/scripts/ci.test.mjs` and
`apps/desktop/scripts/release-workflow.test.mjs` (`docs/spec/quality.md` › CI lists the test
names). The workflows pass `actionlint` 1.7.7 with ShellCheck 0.10.0.
