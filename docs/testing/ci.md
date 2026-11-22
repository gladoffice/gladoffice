<!-- SPDX-License-Identifier: Apache-2.0 -->

# CI tiers

CI runs in three tiers (lead decision, 2026-11-17; `docs/spec/quality.md` › CI holds the
rules). The push tier is the merge gate and stays fast; everything slower runs in the full
tier, nightly; a release reruns nothing and instead checks that both tiers passed on its
commit. Locally, `bun run test:affected` stays the check before a commit.

| Tier         | Trigger                                                               | Workflows (jobs)                                                                                                                                                                                                      | What runs                                                                                                                                                                                                                                                                                                                                                                 | Target, estimate (4-vCPU runner)                                                                                    |
| ------------ | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Push         | every push to `main`, every pull request to `main`, by hand           | `ci.yml` (`checks`, `typecheck`, `test` ×4), `web.yml` (`build`, `e2e` ×16, `report`)                                                                                                                                 | formatting, licences (npm and Rust), every `check:*` guard (`check:coverage-map` among them), lint, `typecheck:all`, committed fixtures, dead code; the MP3 wrapper's Rust tests, `test:all`, the sheets compatibility gate; one sparse `build:web` and `check-web-build`; the `push` E2E set on Chromium, `e2e/web/ui-consistency.spec.ts` among it                      | ≤ 25 min; estimated 21-30 min, about 25: setup, build, one E2E shard and the report in a row (see Push tier budget) |
| Full         | nightly at 02:00 UTC, by hand, and by the release gate on a tag       | `full.yml` (`build`, `linux` ×24, `other-os` ×48, `report` ×3, `load-sensitive` ×9, `site-modes` ×3, `render-harness`, `visual-diff`, `ui-sweep`, `lighthouse`, `styles-site`, `os-build` ×2, `desktop` ×4, `notify`) | the `full` E2E set on Chromium, Firefox and WebKit on Linux, macOS and Windows, then the load-sensitive specs alone; the template-, picture- and font-site modes; flow-export, video-glyphs, video-look, video-strokes with the render harness; the visual diff; the UI sweep; Lighthouse; the style site; build and web unit tests on macOS and Windows; desktop bundles | none; about 1.5-3 h wall clock (the visual diff, about 1.5 h, and the 90-min E2E shards)                            |
| Release gate | a tag `v*` (`desktop-release.yml`); a future deploy workflow; by hand | `release-gate.yml` (`gate`), then `desktop-release.yml` (`package` ×2, `updates`)                                                                                                                                     | the push tier and the full tier passed on the commit (GitHub API; nothing rerun); then one build of the packages and a short smoke of that output                                                                                                                                                                                                                         | gate under 1 min; smoke ≤ 10 min (estimated 5-8) on top of the package build                                        |

## Push tier

`ci.yml` and `web.yml` together are the push tier; every job runs once, in parallel where it
can:

- `ci.yml` › `checks`: `bun run licenses`, `cargo deny check licenses` (spreadsheet engine),
  `format:check`, `check:theme-colors`, `check:core-env`, `check:file-size`,
  `check:duplicates`, `check:skill-version`, `check:binaries`, `check:english-comments`,
  `check:shortcut-notation`, `check:imports`, `check:layers`, `check:cycles`, `lint`, the committed docx fixtures
  against their generator, `check:dead-code`. The changed-file checks compare with the pull
  request's base (`HEAD^1` of its merge commit) or the push's `before`.
- `ci.yml` › `typecheck`: `typecheck:all`, in a job of its own as it is the longest check
  (one workspace after another).
- `ci.yml` › `test` ×4: `test:all` (every workspace, cutout and the web unit tests) split into
  four shards by `node tools/ci/test-shard.mjs <i>/4`, which reads test:all's commands from
  the root `package.json` and spreads them by their measured durations; shard 1 also runs the
  MP3 wrapper's `cargo test` and the sheets compatibility gate. The API contract tests
  (`packages/cli/tests/api-contract.test.ts`, `apps/web/tests/control-contract.test.ts`)
  run there and fail when the public API differs from `packages/cli/api/`; the classifier
  `node tools/api-diff.mjs` runs from `test:affected` (docs/spec/agent-connector.md, Contract
  snapshot).
- `web.yml` › `build`: one sparse `build:web` (`GLADOFFICE_SPARSE_BUILD=1`, the hosted fonts
  only) and `check-web-build`, uploaded with the sheets fixtures for the shards.
- `web.yml` › `e2e`: the `push` set (`e2e/web/ci-specs.ts`) on Chromium in sixteen shards
  against that build, served by `vite preview` on 4174; `report` merges the shards into one
  HTML and one JSON report (artifact `playwright-report-chromium`).

### Push tier budget

The push tier's wall clock is `web.yml`: setup, build, one E2E shard, the report, in a row.
`ci.yml` runs beside it in six jobs (`checks`, `typecheck`, `test` ×4) and ends earlier.

| Step                                                        | Local measure (20 threads)                          | Runner estimate |
| ----------------------------------------------------------- | --------------------------------------------------- | --------------- |
| setup with caches (Bun, WASM, cargo, fonts pack)            | install 21 s, fonts pack 7 s, sheets fixtures 0.5 s | 2-4 min         |
| sparse `build:web` and `check-web-build`                    | a full build 13 min at load 20-30 (vite 2 min)      | 11-15 min       |
| E2E shard: setup, Chromium from cache, the build, its tests | 82 min of push-set tests in all                     | 7-9 min         |
| report                                                      |                                                     | 1-2 min         |

`ci.yml` in parallel (each guard measured locally on 2026-11-17 at load 20-50, one at a time):

| Step                                                                                                                           | Local         | Runner estimate          |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------- | ------------------------ |
| the guards (licenses, format, theme, core-env, file-size, skill-version, binaries, english, imports, layers, cycles, fixtures) | 41 s in all   | about 1 min              |
| `check:duplicates`                                                                                                             | 148 s         | 3-4 min                  |
| `lint` with no cache / with a warm cache                                                                                       | 445 s / 34 s  | 1-10 min                 |
| `typecheck:all`                                                                                                                | 750 s         | 13-17 min                |
| `check:dead-code`                                                                                                              | 178 s         | 4-6 min                  |
| MP3 `cargo test`                                                                                                               | 15 s (built)  | 1-2 min                  |
| `test:all`, all cores (sum of vitest durations, 2026-11-14 logs)                                                               | 1,115-1,256 s | 4 shards, 12-16 min each |
| `test:all`, `VITEST_MAX_WORKERS=4`: its first 12 of 59 commands                                                                | 658 s         |                          |
| sheets compatibility gate                                                                                                      | 0.7 s         | under 1 min              |

How the E2E share was chosen: Playwright keeps a spec file in one shard (the config is not
`fullyParallel`), so a shard lasts at least as long as its longest file. The only complete
per-test timing of today's push set is the Firefox run of 2026-11-17 (`../tmp/xb-e2e-2/`,
1,632 tests, 198 min of test time, 16 local shards at load under 26); the Chromium runs of
2026-11-10 and 2026-11-14 took 3-5 h for 1,200-1,550 tests on a machine at load 40-60, so
the Firefox timing serves as the estimate for Chromium on a runner. The 37 files over one
minute (116 min, 728 tests; `editor-performance.spec.ts` from the Chromium run, as it skips
Firefox) moved to the full tier as `SLOW` in `e2e/web/ci-specs.ts`; 82 min and about 900
tests stay, about 5 min per shard in sixteen. A smaller cut (two minutes per file) would
have kept 106 min, about 7 min per shard; one at 45 s would keep 65 min. A spec file named
`*.nightly.spec.ts` stays out of the push set by its name (`NIGHTLY` in `ci-specs.ts`) and
runs in the full tier; acceptance: `*.nightly.spec.ts files run in the full tier only, never
on push` (`tools/tests/e2e-ci-specs.test.mjs`).

A free account runs 20 jobs at once. The push tier has 24 (`checks`, `typecheck`, four
`test`, `build`, sixteen `e2e`, `report`), but the `test` shards end about when the build
does, so at most a few E2E shards wait a minute or two. `test:all` cannot be one job: it took
about 20 minutes with every core of a 20-thread machine.

After the first runs on GitHub, re-measure: download `playwright-report-chromium` of a push
run and sum its JSON report by file:

```bash
node -e "const r=require('./report.json'),t={};const w=(s)=>{for(const p of s.specs??[])for(const x of p.tests)t[p.file]=(t[p.file]??0)+(x.results[0]?.duration??0);(s.suites??[]).forEach(w)};r.suites.forEach(w);for(const[f,ms]of Object.entries(t).sort((a,b)=>b[1]-a[1]))console.log((ms/6e4).toFixed(1),f)"
```

Then move files into or out of `SLOW` (a file split below a minute may come back) and set
`SHARDS` in `web.yml` (and its test) so a shard stays near five minutes of tests. The
nightly full tier still runs every `SLOW` file on three browsers, and the release gate
requires it green.

## Full tier

`full.yml`, nightly at 02:00 UTC and on demand (`workflow_dispatch`, with
`record-visual-baselines` to record new visual-diff baselines after an intended change):

- `build`: one build with every pack and `check-web-build`, shared as `web-dist-full` by the
  E2E shards, the render harness, the visual diff, the UI sweep and Lighthouse.
- `linux`: the `full` set (everything but the server and baseline specs) on Chromium,
  Firefox and WebKit, eight shards each; `other-os`: the same three browsers on macOS
  and Windows against the Linux build; `report`: one HTML report per system. The `full`
  set leaves out the load-sensitive specs (below).
- `load-sensitive`: after `linux` and `other-os` (even when a shard failed), each
  `LOAD_SENSITIVE` spec alone with `--workers=1`, one job per system and browser (nine), so
  nothing else shares its machine; its report is `playwright-report-load-sensitive-<system>-<browser>`.
- `site-modes`: the template-site, picture-site and font-site modes, each with its own build
  and servers (`docs/testing/e2e.md`).
- `render-harness`: `flow-export`, `video-glyphs`, `video-look` and `video-strokes` with the
  artboard render harness on 4400, on three browsers.
- `visual-diff`: `e2e/web/visual-diff.spec.ts` against the baselines of the last green run,
  kept in the Actions cache (`visual-baselines-<run id>`; the newest restores). A run without
  baselines, or started with `record-visual-baselines`, records them. The cache saves only
  when the job passes, so a changed look keeps failing until someone records it.
- `ui-sweep`: `bun run sweep:ui` (`e2e/sweep/`) against the build on 4174 with
  `GLADOFFICE_SWEEP_OUT=ui-sweep`; the folder (its `REPORT.md` and screenshots) is the
  artifact `ui-sweep`. A report, not a gate: it fails only when the sweep crashes
  ([`ui-sweep.md`](ui-sweep.md)).
- `lighthouse`: desktop performance and accessibility (`tools/check-web-performance.mjs`).
- `styles-site`: the style site's build and its E2E on three browsers.
- `os-build`: on macOS and Windows `test:web:unit`, `build:web` and `check-web-build`.
- `desktop`: the desktop script tests, the Linux preflight, `cargo test` of `src-tauri` and the
  bundles (Linux deb and AppImage, Windows nsis, macOS dmg for both architectures), without
  the converter; the `.deb` is inspected.
- `notify`: when any job fails, opens the issue "Full suite failing" (label `full-suite`) or
  comments on the open one with the commit and the run's link. It is the only job with
  `issues: write`; close the issue by hand when the suite is green again.

### Load-sensitive specs

A spec whose time budget fails when the machine is busy goes on `LOAD_SENSITIVE` in
`e2e/web/ci-specs.ts`, with the reason and the date, and is named in the `load-sensitive`
job of `full.yml`. The `full` set's shards leave it out; that job runs it alone after them.
The push tier is unchanged: such a spec is also `SLOW` (over a minute), so the push set
leaves it out anyway. The first one is `sheets-large-csv.spec.ts` (owner decision,
2026-11-18): the 40 MB CSV's save stops after 60 s without progress
(`apps/sheets/src/web/bridge.ts`), and Playwright's slow Firefox WebAssembly reaches that
under load. The limit, the timeouts and the browsers it runs in stay as they are; the spec
gets a quiet machine instead. Acceptance: `the full set leaves out the load-sensitive specs,
and a serial job runs each alone after the shards` (`tools/tests/e2e-ci-specs.test.mjs`).

Locally, run one alone, with nothing else building or testing on the machine (the E2E lock
keeps other runs out):

```bash
TMPDIR=~/.cache/gladoffice-e2e-tmp GLADOFFICE_TEST_URL=http://127.0.0.1:4174 flock ../tmp/e2e.lock \
  bunx playwright test -c e2e/web/playwright.config.ts e2e/web/sheets-large-csv.spec.ts \
  --project=firefox --workers=1
```

## Release gate

`tools/ci/release-gate.mjs` decides; `.github/workflows/release-gate.yml` is a reusable
workflow (`workflow_call`) that runs it on the caller's commit and ref with `actions: write`.

- **Pass** when, on that exact commit, `ci.yml` and `web.yml` each have a successful run
  that was not a pull request's (a pull request's run tested a merge commit), and `full.yml`
  has a successful run.
- **Fail** with one line per workflow otherwise: a run still going ("re-run the release when
  it passes"), a failed run (its link), no push run ("only commits pushed to main are
  released").
- **No full run on the commit:** the gate starts `full.yml` on the ref (when the ref points
  at the commit) and fails with
  `full suite not green on <sha>; started run <url>; re-run the release when it passes`.
- An API error exits 2. The token is `GITHUB_TOKEN` or `GH_TOKEN`, else `gh auth token`.

`desktop-release.yml` on a tag: `gate` (the reusable workflow), then `package` builds the
Linux and Windows packages once and smoke-tests that output before attaching it:

1. the tag names the release's one version (`node tools/ci/release-check.mjs <tag> --previous
<latest release>`: root, `apps/web` and `packages/cli` `package.json`, `tauri.conf.json`,
   `Cargo.toml`, the crate's `Cargo.lock` entry and `apps/desktop/package.json`, all
   `1.0.0-alpha.1` today), the updater sees it as newer than the latest published release, and apt sees the
   package's Debian form (`1.0.0~alpha.1`, `apps/desktop/scripts/deb-version.mjs`) as newer
   (semantic-version order: `1.0.0-alpha.1` < `1.0.0-alpha.2` < `1.0.0`), and no MSI is built
   from a pre-release without a numeric `bundle.windows.wix.version` (NSIS takes a
   pre-release; `verify-deb.mjs` then checks the `.deb`);
2. on Linux, the web build inside the packages, served by `vite preview` on 4174, opens Home
   and one file of each family (`node tools/smoke-deploy.mjs --main http://127.0.0.1:4174/
--only app-loads,files-open`);
3. on Linux, the installed `.deb` launches under Xvfb with openbox and passes
   `apps/desktop/scripts/smoke.mjs` (`tauri-driver`, cached, and `WebKitWebDriver`); the
   Windows installer has no driver on the runner and is checked by name and version only;
4. `updates` checks `latest.json` (`release-check.mjs <tag> --latest latest.json --assets
release-assets`: version, date, platforms, each URL a release asset of that tag, each
   signature its `.sig` file) before uploading it.

The desktop script tests and `cargo test` no longer run in the release: the full tier ran
them on the commit. A run by hand without a tag skips the gate and builds check packages.

A deploy workflow, when there is one, calls the same gate before it deploys:

```yaml
jobs:
  gate:
    uses: ./.github/workflows/release-gate.yml
    permissions:
      actions: write
      contents: read
  deploy:
    needs: gate
```

Before a deploy from this machine (`bun run deploy`), run the gate by hand (it is not part
of `tools/check-deploy.mjs`):

```bash
node tools/ci/release-gate.mjs --sha "$(git rev-parse HEAD)" --ref main
```

## Caches

| Cache                                           | Key                                                                                              | Where                       |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------- |
| Bun packages (`~/.bun/install/cache`)           | system + `bun.lock`                                                                              | `.github/actions/web-setup` |
| packs, all (5.8 GB) or fonts (0.4 GB)           | `packs.json`, one entry for every system                                                         | `.github/actions/web-setup` |
| Playwright browsers                             | system + Playwright version + browsers                                                           | `.github/actions/web-setup` |
| generated WASM (`packages/xlsx-wasm/generated`) | system + the engine's Rust sources and build script                                              | `.github/actions/wasm`      |
| `wasm-bindgen` 0.2.114 binary                   | system + version                                                                                 | `.github/actions/wasm`      |
| cargo registry and targets (rust-cache)         | one shared entry per system and lockfiles, saved from `main` by `ci.yml` › `test` and `os-build` | `.github/actions/wasm`      |
| ESLint (`node_modules/.cache/eslint`)           | `bun.lock` + eslint config + commit (newest restores)                                            | `ci.yml` › `checks`         |
| `tauri-driver` binary                           | system                                                                                           | `desktop-release.yml`       |
| visual-diff baselines                           | run id (newest restores)                                                                         | `full.yml` › `visual-diff`  |

A job whose WASM cache hits compiles no Rust for it; on a miss each job that needs the WASM
builds it once (a few minutes) and the next run hits. The packs take about 6.2 GB of the
repository's 10 GB; the cargo entries are one per system for that reason. When `packs.json`
changes the new entry restores from the old one (`restore-keys`) and the old is evicted as
the least recently used. If the cache runs short, cache only the fonts and download the
5.4 GB of pictures from the release in the jobs that need them.

## Running a tier locally

Workers never build; builds and E2E go through the shared locks with `--workers=1`, on port
4174, with `TMPDIR=~/.cache/gladoffice-e2e-tmp` (AGENTS.md › Commands).

```bash
# before every commit
bun run test:affected            # prints the checks and the E2E specs the change needs
bun run test:affected -- --run   # runs the unit checks

# the push tier's checks and unit tests (ci.yml)
FORMAT_BASE_REF=next bun run format:check
bun run licenses && bun run check:theme-colors && bun run check:core-env && bun run check:file-size \
  && bun run check:skill-version && bun run check:binaries && bun run check:english-comments \
  && bun run check:shortcut-notation && bun run check:imports && bun run check:layers && bun run check:cycles && bun run check:duplicates
bun run lint && bun run typecheck:all
bun run fixtures && git diff --exit-code -- fixtures/generated
NODE_OPTIONS=--max-old-space-size=8192 bun run check:dead-code
cargo test --locked --manifest-path tools/mp3-wasm/Cargo.toml
VITEST_MAX_WORKERS=4 bun run test:all   # or one CI shard: node tools/ci/test-shard.mjs 1/4
bun run --filter @gladoffice/sheets compat

# the push tier's build and E2E (web.yml); leads only build
flock ../tmp/build.lock env GLADOFFICE_SPARSE_BUILD=1 NODE_OPTIONS=--max-old-space-size=12288 bun run build:web
node tools/check-web-build.mjs
(cd apps/web && bunx vite preview --config vite.config.ts --port 4174 --strictPort &)
TMPDIR=~/.cache/gladoffice-e2e-tmp GLADOFFICE_E2E_SET=push GLADOFFICE_TEST_URL=http://127.0.0.1:4174 \
  flock ../tmp/e2e.lock bunx playwright test -c e2e/web/playwright.config.ts --project=chromium \
  --workers=1 --shard 1/16

# the full tier: the same with GLADOFFICE_E2E_SET=full and each --project; the load-sensitive
# specs alone (Full tier › Load-sensitive specs); the site modes and the render harness
# (docs/testing/e2e.md); the visual diff (its spec's header); the sweep:
GLADOFFICE_TEST_URL=http://127.0.0.1:4174 flock ../tmp/e2e.lock bun run sweep:ui

# the release checks run by hand before each release (docs/spec/quality.md, Release checks),
# on an idle machine against the production preview: Lighthouse and the accessibility scan
node tools/lighthouse-pages.mjs http://127.0.0.1:4174 --out ../tmp/lighthouse
GLADOFFICE_TEST_URL=http://127.0.0.1:4174 GLADOFFICE_A11Y_REPORT=../tmp/a11y/axe.jsonl \
  flock ../tmp/e2e.lock bun run check:a11y

# the release gate
node tools/ci/release-gate.mjs --sha "$(git rev-parse HEAD)" --ref main
node tools/ci/release-check.mjs v1.0.0-alpha.1
```

A branch that changes what the user sees is ready only after the click-through: every
changed control clicked in light and dark, at desktop and phone width, on a dev server, with
screenshots in the report (`../tmp/<job>/clickthrough/`); a finding that can be asserted gets
a test in `e2e/web/ui-consistency.spec.ts`, which the push tier runs.

Acceptance: `tools/tests/e2e-ci-specs.test.mjs`, `tools/ci/tests/release-gate.test.mjs`,
`tools/ci/tests/release-check.test.mjs`, `tools/ci/tests/test-shard.test.mjs`, `apps/desktop/scripts/ci.test.mjs` and
`apps/desktop/scripts/release-workflow.test.mjs` (`docs/spec/quality.md` › CI lists the test
names). The workflows pass `actionlint` 1.7.7 with ShellCheck 0.10.0.
