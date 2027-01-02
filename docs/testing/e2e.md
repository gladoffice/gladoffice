<!-- SPDX-License-Identifier: Apache-2.0 -->

# E2E and build modes

The common commands and the E2E basics (a preview on port 4174, never the user's 4173) are in
[`AGENTS.md`](../../AGENTS.md) › Commands. This page holds the rest: the site modes, sparse
builds, CI shards, the render harness and this Linux box's own settings. Builds and E2E runs go
through the shared locks (AGENTS.md › The easiest pitfalls). What CI runs in each tier, and how
to run a tier locally, is in [`ci.md`](ci.md).

## Site modes, sparse builds, CI and the render harness

- The template-site mode (`docs/spec/architecture.md` → Templates) needs its own
  build and a second server on port 4175:

  ```bash
  GLADOFFICE_TEMPLATES_URL=http://127.0.0.1:4175/ bun run build:web
  node tools/serve-static.mjs dist-tmpl 4175 &
  GLADOFFICE_TEST_TEMPLATES_URL=http://127.0.0.1:4175/ GLADOFFICE_TEST_URL=http://127.0.0.1:4174 \
    bunx playwright test -c e2e/web/playwright.config.ts e2e/web/template-site.spec.ts
  ```

- The font-site mode (`docs/spec/architecture.md` → Fonts site) works the same way,
  with one server per font site the family slugs use (site 0 up to `NEW_FONT_SITE` in
  `packages/fonts/src/sites.mjs`; two now, on ports 4176 and 4186; a build that lists fewer
  fails):

  ```bash
  GLADOFFICE_FONTS_URL=http://127.0.0.1:4176/,http://127.0.0.1:4186/ bun run build:web
  node tools/serve-static.mjs dist-font 4176 &
  node tools/serve-static.mjs dist-font1 4186 &
  GLADOFFICE_TEST_FONTS_URL=http://127.0.0.1:4176/ GLADOFFICE_TEST_URL=http://127.0.0.1:4174 \
    bunx playwright test -c e2e/web/playwright.config.ts e2e/web/font-site.spec.ts
  ```

- The picture-site mode (`docs/spec/architecture.md` → Pictures site) works the same
  way, with one picture site per site the picture names use (site 0 up to `NEW_PICTURE_SITE`
  in `packages/templates/scripts/picture-sites.mjs`; three now, on ports 4177, 4178 and 4188;
  the build refuses a picture whose site is not listed); set it together with the template
  site, as a deploy does:

  ```bash
  GLADOFFICE_TEMPLATES_URL=http://127.0.0.1:4175/ \
    GLADOFFICE_IMAGES_URL=http://127.0.0.1:4177/,http://127.0.0.1:4178/,http://127.0.0.1:4188/ bun run build:web
  node tools/serve-static.mjs dist-tmpl 4175 &
  node tools/serve-static.mjs dist-img 4177 &
  node tools/serve-static.mjs dist-img1 4178 &
  node tools/serve-static.mjs dist-img2 4188 &
  GLADOFFICE_TEST_TEMPLATES_URL=http://127.0.0.1:4175/ \
    GLADOFFICE_TEST_IMAGES_URL=http://127.0.0.1:4177/,http://127.0.0.1:4178/,http://127.0.0.1:4188/ \
    GLADOFFICE_TEST_URL=http://127.0.0.1:4174 \
    bunx playwright test -c e2e/web/playwright.config.ts e2e/web/template-site.spec.ts
  ```

- The style site and the Help site have their own configs in `e2e/styles-site/`. The style
  site's tests run on a production or a `--local-assets` build, but a full one: `--no-render`
  leaves out the live previews that `preview.spec.ts` and the style page's notes test open.
  No test there waits for a live site: every spec takes `test` from
  `e2e/styles-site/guard.ts`, never from `@playwright/test`
  (`tools/tests/e2e-ci-specs.test.mjs` refuses it). It answers our picture and font sites empty
  and refuses every other site in every context, those from `browser.newContext()` included. A
  test that needs a real picture or font serves it with its own `page.route` from `dist-img`,
  `dist-font` or a small fixture. A spec in `e2e/web` that opens the style site beside the app
  takes the same `test`. A test that holds a script back opens its page with
  `waitUntil: 'commit'`, because WebKit's `load` waits for the script. The Help tests need the
  `--local-assets` Help build, because "a Help page makes no request to another origin"
  allows only the page's own origin and the production build loads its fonts from font0.
  Never point `GLADOFFICE_HELP_TEST_URL` at a production build (the :4179 preview):

  ```bash
  flock ../tmp/build.lock bun run build:styles-site
  flock ../tmp/e2e.lock bunx playwright test -c e2e/styles-site/playwright.config.ts --project=chromium --workers=1
  GLADOFFICE_HELP_ALLOW_MISSING=1 flock ../tmp/build.lock node apps/styles-site/scripts/build-help.mjs --local-assets
  flock ../tmp/e2e.lock bunx playwright test -c e2e/styles-site/help.config.ts --project=chromium --workers=1
  ```

- `bun run assets:fetch` hard-links the pictures, fonts and model files of a worktree to one
  read-only store in the machine's pack cache (`~/.cache/gladoffice/packs/extracted/`), so a
  worktree costs no disk; the files are shared, so never edit them in place (`--copy` copies
  instead; `tools/packs/README.md`). The same holds for the template data and the music library:
  `bun run assets:edit <group>` makes writable copies.

- A sparse worktree (template pictures under `packages/templates/assets/img/` and `src/`
  not checked out) builds with `GLADOFFICE_SPARSE_BUILD=1 bun run build:web`; the build is
  marked sparse, `check-web-build` skips only the template-picture checks, and `build:site`
  refuses it. Never set it for a deploy; `bun run deploy` refuses a sparse dist/. The only CI job
  that sets it is the per-push E2E build in `.github/workflows/web.yml`
  (`docs/spec/quality.md` → CI).

- CI runs E2E sharded ([`ci.md`](ci.md)): Chromium in sixteen shards on every push to `main`
  and on pull requests (a sparse build, without the specs listed in `e2e/web/ci-specs.ts`,
  the slow ones among them); all three browsers on Linux and macOS and two on Windows, the
  site modes, the render harness and the visual diff in the release suite (full), started by hand before a release. To repeat a push shard locally:
  `GLADOFFICE_E2E_SET=push GLADOFFICE_TEST_URL=http://127.0.0.1:4174 bunx playwright test -c e2e/web/playwright.config.ts --project=chromium --workers=1 --shard 1/16`.

- `e2e/web/flow-export*`, `e2e/web/video-glyphs.spec.ts`, `e2e/web/video-look.spec.ts` and `e2e/web/video-strokes.spec.ts` need the artboard render
  harness (`packages/artboard/dev/render.html`) at `GLADOFFICE_RENDER_URL`:

  ```bash
  (cd packages/artboard && bunx vite --config dev/vite.config.ts --port 4400 --strictPort --host 127.0.0.1 &)
  GLADOFFICE_RENDER_URL=http://127.0.0.1:4400/ GLADOFFICE_TEST_URL=http://127.0.0.1:4174 \
    bunx playwright test -c e2e/web/playwright.config.ts e2e/web/flow-export.spec.ts
  ```

- `tools/docs-fidelity/` measures how faithfully the Docs editor shows real Word files against
  LibreOffice (page count, per-page similarity, word positions), over the office corpus, and
  reports by feature flag. It needs a running build (the :4179 preview, or a preview on :4174)
  and is run by hand, not in CI: `node tools/docs-fidelity/run.mjs --sample 500 --seed 1 --out s500`
  ([`README`](../../tools/docs-fidelity/README.md)).
- `tools/sheets-fidelity/` measures how faithfully the Sheets editor (Univer with the editor's own
  patches, or with `--engine ironcalc` the CLI's engine) reads and shows real Excel files, with no
  browser: every formula recomputed against the value Excel cached in the file (and the engine's
  gaps ranked by function), the text the grid shows against
  LibreOffice's CSV export, and the load errors, over the office corpus, reported by feature
  flag. It needs the xlsx wasm build (`packages/xlsx-wasm/generated/`) and `soffice`, and is run
  by hand, not in CI: `node tools/sheets-fidelity/run.mjs --sample 500 --seed 1 --out s500`
  ([`README`](../../tools/sheets-fidelity/README.md)).

## Ports

Several E2E lanes run at once, each with its own preview port `P` (`GLADOFFICE_TEST_URL`,
4174 without it) and its content server on `P + 10` (a page loads outside content from its
own port + 10). A spec that runs a server of its own takes a port from its lane, never a fixed
one, so two lanes never meet on it (`EADDRINUSE`): `lanePort(offset)` in `e2e/web/helpers.ts`
gives `P + offset`. Offsets step by 20, as each such server's page also counts on `+ 10`:

| Spec                                 | Default port       | Override                     |
| ------------------------------------ | ------------------ | ---------------------------- |
| `e2e/web/stale-chunk.spec.ts`        | `P + 20`           | `GLADOFFICE_TEST_STALE_PORT` |
| `e2e/web/bad-networks.spec.ts`       | `P + 40`           | `GLADOFFICE_TEST_NET_PORT`   |
| `e2e/web/offline-saves*.spec.ts`     | `P + 40`           | `GLADOFFICE_TEST_NET_PORT`   |
| `e2e/web/font-css.spec.ts`           | `P + 60`, `P + 80` | none                         |
| `e2e/web/video-model3d-html.spec.ts` | `P + 60`           | none                         |

With a lane on 4704 the first serves on 4724 and the next two on 4744. Lanes stay at least 100 apart (4174,
…, 4704), which uses up their offsets: a new spec with a server of its own shares one of these
(a lane runs one worker, so one spec at a time) and joins the table.
The template, picture and font sites keep the ports their build was made for.

## Product code in a spec's Node process

A spec may call product code in Node (`imagesToPdf`, `saveDocx`). Playwright compiles what a
spec imports statically to CommonJS and what an `import()` loads to an ES module, but remembered
each file under its name alone: once any spec of the run had compiled a file statically, an
`import()` of it, or of a module that needs it, got the CommonJS code and failed ("exports is not
defined in ES module scope", "does not provide an export named …"). It showed only in runs of
many spec files. `patches/playwright@1.62.1.patch` makes it remember the two forms apart, so a
product module may load its parts lazily without a word in the specs; carry the patch over when
Playwright is updated (`tools/tests/dependency-upgrades.test.mjs` fails until then).

## Timing in tests

A test that compares elapsed time with a fixed limit tests the machine as much as the code:
on this box, shared with builds and other runs, a template-gallery scroll step took 618 ms at
load 19 against a 400 ms limit, nine instrument voices went over their real-time budget at
load 17, and editors took over the 30 s expect default to open and opened at once alone
(2026-12-14). So every time a test measures is one of these (owner decision, 2026-12-14):

- **A wait**, for something that will happen: a generous `timeout` (an editor's open in
  `editor()`, `e2e/web/helpers.ts`, waits up to 120 s), never a short one standing in for a
  budget. A slow machine only makes the test slower. A notice that closes by itself is such
  a hidden limit: Sheets' 20 s notices closed before WebKit at load 30 reached them, so
  `keepNotices` (`e2e/web/sheets-helpers.ts`) keeps them until the test reads them. A test
  that opens an editor more than once calls `test.slow()`: in WebKit at load 30-40 one open
  takes 30-60 s, so four opens outran the 180 s test time.
  In unit tests a `vi.waitFor` without a limit of its own waits up to 10 s, not Vitest's 1 s
  (`packages/ui/tests/patient-waits.ts`, a setup file of every suite that waits for a render).
- **A count or a ratio within the run**, when it says what the time was meant to say: the
  elements a scroll step adds, the canvas mutations while the editor should be idle, layouts
  and requests and bytes, the long tasks or frames of one run against another of the same
  run (the engine's frames against the browser's own animation, a cached pass against the
  first). These are checked on every run, except a share of frames that the load still moves
  (frames lost to Motion's effects against the idle page: 10 of 43 fps were left at load 19),
  which is a budget.
- **A hang guard**: a limit far above what a busy machine takes (ten times or more), against
  an endless or quadratic run that takes seconds to hours; a comment with the words "hang
  guard" on the line or the three before it says so and gives the two times.
- **A budget**: a genuine timing target (a click answered within 100 ms, a voice rendered
  faster than real time). It goes through `expectBudget(expect, label, value, limit)` from
  `tools/testing/perf-gate.mjs`, in E2E specs and unit tests alike, which always prints the
  measure and checks it only in CI (a runner does one job) or when the machine's 1-minute load
  is at most `GLADOFFICE_PERF_MAX_LOAD` (default a quarter of the cores, at least 2);
  `GLADOFFICE_PERF=1` checks it at any load. A run with a slowed CPU
  (`GLADOFFICE_E2E_CPU_THROTTLE`) only prints it. A budget measured over several runs takes the
  median (`median`, the same module) or the best of them; a first open or a first use is
  measured once, so its limit has a wider margin (several times what an idle machine takes,
  written beside it). A test whose point is a budget carries the `@perf` tag
  (`{ tag: '@perf' }`), so the budgets can be run on their own on an idle machine:
  `--grep @perf`.

`bun run check:timing-asserts` (`tools/check-timing-asserts.mjs`, in CI and
`test:affected`) refuses any other `expect(<time>).toBeLessThan(…)` (and a node:test
`assert(<time> < …)`, or `expect(<time> < …).toBe(true)`), on one line or several, in the tests outside the upstream engines: a time is `performance.now()`
or `Date.now()` minus something, a name given one in the same file, or a bare name such as
`ms` or `openMs`. Acceptance (`tools/tests/check-timing-asserts.test.mjs`): `an elapsed time
compared with a fixed upper limit is refused`, `an assertion over several lines, or of a
comparison, is refused too`, `a hang guard, a ratio, a lower limit, a budget
or a media time is fine`, `only test files outside the upstream engines are read`, `a budget is
checked in CI or on an idle machine, and only printed otherwise`.

It also refuses `(await x.boundingBox())!` inside `expect.poll(…)`: an element drawn anew has no
box for a moment, and a poll whose function throws fails at once instead of trying again. Return
`?.width ?? NaN`, or false or null without a box. A box a helper function reads is not seen
(`a box taken as given inside expect.poll is refused`).

### Slow CPU

A CI runner is several times slower than this box when it is idle, so a new spec that passes
here can still race there. Before a new spec merges, run it under a slowed CPU, many times
(decision, 2026-12-21):

```bash
GLADOFFICE_E2E_CPU_THROTTLE=4 GLADOFFICE_TEST_URL=http://127.0.0.1:4174 \
  bunx playwright test -c e2e/web/playwright.config.ts e2e/web/<new>.spec.ts \
  --project=chromium --repeat-each 20 --workers=1
```

`GLADOFFICE_E2E_CPU_THROTTLE=<rate>` (a number ≥ 1) sends `Emulation.setCPUThrottlingRate` to
every Chromium page the run opens: the fixture's pages, popups, pages of contexts a spec makes with
`browser.newContext()`, and out-of-process frames (`e2e/web/cpu-throttle.ts`, installed by
`playwright.config.ts`). Same-site frames, which the editors' frames are, share their page's
process and so its rate; Playwright's headless Chromium keeps cross-site frames there too.
A dedicated worker kept full speed (measured 2026-12-21), and so does the preview server; Firefox
and WebKit ignore the variable and say so once per worker. A page or frame whose rate cannot be
set fails the test, so no pass at full speed counts. Without the variable nothing changes.
`e2e/web/cpu-throttle.spec.ts` checks that the rate reaches each kind of page; it runs only with
the variable set: `the CPU throttle reaches pages, popups, new contexts and out-of-process frames`.

Twenty runs of a test take 10 to 25 minutes here, so more than a few tests go to GitHub's
Linux runners: `.github/workflows/e2e-throttle.yml`, started by hand on the pushed branch.

```bash
gh workflow run e2e-throttle.yml --ref <branch> \
  -f tests='docs-compare.spec.ts; narrow.spec.ts PDF phone ribbon keeps every tab'
```

- `tests`: entries separated by `;` or new lines, each a spec file, alone for all its tests or
  followed by a regular expression of the title (its `describe` titles included). An entry that
  matches nothing fails the run before the build.
- `rate` (4), `repeats` (20) and `shards` (15): Playwright spreads the repeats over the shards.
  The account runs 20 Linux jobs at once, whatever workflow they are of, so start it when a
  release suite's Linux jobs are through, or with fewer shards. It is in no concurrency group.
- `os` (`ubuntu-latest`, `macos-latest`, `windows-latest`) and `browser` (`chromium`, `firefox`,
  `webkit`): with `-f os=macos-latest -f browser=webkit -f shards=1` the listed tests run in
  WebKit on a Mac, at the runner's own speed (only Chromium is slowed): the way to check a fix for
  Safari without a whole macOS shard. The account runs 5 macOS jobs at once.
- `build-run`: the id of a run that kept a build (`web-dist-full`: a release suite or an earlier
  slow-CPU run, at most 2 days old) saves building the branch again, when only tests changed
  since. The summary names the tests' commit and the build's.

The run's summary has a row for each test: passes, timeouts, failures and runs that never
happened. It is green only when every test passed all its runs; there is no retry. It also lists
each runner's speed, from `node tools/ci/e2e-throttle.mjs speed` (the best time of a fixed loop):
37 and 43 ms on 2026-12-22, against 335 ms on this machine, whose cores heat had slowed to
400 MHz of 4,700. So a runner at 4 is no stand-in for 4 on this machine while it is hot. Any
failure is a finding. Tests: `tools/tests/e2e-throttle.test.mjs`.

A spec that fails only when throttled waits for time somewhere: a test waits for state (a
locator, `expect.poll`, an event, a response), never for time (`waitForTimeout`, a fixed sleep,
a short `timeout` standing in for "it should be done by now").

## Large files

Run `e2e/web/big-files-measure.spec.ts` by hand on one Ubuntu Chromium runner.

```bash
gh workflow run e2e-throttle.yml --ref <branch> -f tests=big-files-measure.spec.ts -f rate=1 -f repeats=5 -f shards=1
```

Each run prints one JSON line with wall time and longest main-thread task for a 350 MB
save with a matching recovery copy, reopening and comparing a folder, saving an edited
50 MB PDF and preparing its print images at 150 dpi. Report the median and worst of the
five runs for each measure, keeping `<50 ms` where no long task registered. The 100 ms
save target is advisory on a shared runner.

## Copy prompt with a real AI tool

`e2e/web/ai-copy-prompt-harness.spec.ts` checks the copy-prompt provider end to end
([ai-copy-prompt.md](../spec/ai-copy-prompt.md)): headless Chromium with the development
extension and the checkout's `gladoffice bridge-host` (an endpoint folder of its own, never
the user's), Slides' Check spelling on a misspelt heading, the copied prompt run by
`claude -p` with only `gladoffice mcp` (`--strict-mcp-config`, `--setting-sources ""`, no
session saved), the page's Allow pressed, the heading fixed, and Undo bringing the typo back.
It calls a paid model, so CI skips it; run it by hand on Linux or macOS with Claude Code
signed in (about 40 s; `GLADOFFICE_HARNESS_MODEL` picks another model than `sonnet`,
`GLADOFFICE_HARNESS_RESULT` writes the prompt, the reply and the text before and after to a
JSON file):

```bash
GLADOFFICE_HARNESS_CHECK=1 GLADOFFICE_TEST_URL=http://127.0.0.1:4174 \
  bunx playwright test -c e2e/web/playwright.config.ts --project=chromium --workers=1 \
  ai-copy-prompt-harness
```

## Firefox under Playwright

- Playwright's Firefox (1.62, Firefox build 1538) loses a new page's first navigation to a page
  served with `Cross-Origin-Opener-Policy: same-origin` and no COEP, as the Help and style
  sites are: Firefox switches process for it, loads the page and fires `load`, but `page.goto`
  never hears of the navigation (`page.url()` stays `about:blank`, `waitUntil: 'commit'` hangs
  too) and times out. A standalone repro (a Node server, a new context per round) hung 26 to
  61 of 120 rounds with COOP alone, none with COOP and COEP (what the app sends) and none
  without COOP (2026-12-20). The Firefox projects of both configs in `e2e/styles-site/` (Help
  and style site) turn Firefox's COOP handling off
  (`browser.tabs.remote.useCrossOriginOpenerPolicy`); no test there checks COOP, and
  `apps/styles-site/tests/site-headers.test.ts` checks the headers.

- Headless Firefox's clipboard holds text and HTML only: `clipboard.write` of a PNG resolves,
  and the read and the paste event then hold nothing. Firefox with a window keeps it: the Image
  editor's Ctrl+C, Ctrl+X and Ctrl+V were pressed in one on a virtual display (2026-12-24). A
  test that copies a picture calls `carryPictures` (`e2e/web/helpers/clipboard.ts`).

- Playwright's Firefox keeps WebAssembly at its baseline compiler (its debugger is attached;
  turning the baseline compiler off leaves "no WebAssembly compiler available"), so long WASM
  jobs run 5 to 10 times slower than in a plain Firefox. The MP3 encoder takes about 2 s
  per second of audio there against 0.25 s in a plain Firefox of the same build (2026-11-16),
  so a spec that encodes minutes of audio skips Firefox; Chromium and WebKit cover it.
- Firefox on Linux plays sound only through a PulseAudio server (Playwright's Firefox 1538 has
  no other output, and `media.cubeb.force_mock_context` does not give it one). On a machine
  with no sound server, as GitHub's Linux runners, an `AudioContext` stays `suspended` with its
  clock at 0 and `resume()` never settles, and a media element never starts: Music's Play never
  turns into Pause or never moves the cursor, and a design's voice clip never shows Stop
  (`music.spec.ts`, `music-playback.spec.ts`, `linked-tabs.spec.ts`; release suite, 2026-12-21).
  Chromium and WebKit play to a fake output there. The web setup action starts PulseAudio with a
  silent null sink on every Linux job whose browsers include Firefox
  (`.github/actions/web-setup/action.yml`, `tools/tests/e2e-ci-specs.test.mjs`). To reproduce
  it here, run Playwright with no sound server reachable (an empty `XDG_RUNTIME_DIR`, no
  `PULSE_SERVER`), or set `media.cubeb.force_null_context`. GitHub's Windows runners have no
  sound device: the same specs hung there, and two whose stand-in microphone is an
  `AudioContext` (`halfway.spec.ts`, `video-audio.spec.ts`; release suite, 2026-12-30). The
  action installs a virtual device there (VB-CABLE, through `LABSN/sound-ci-helpers`).
- A spec whose WASM work has a no-progress limit, such as the 40 MB CSV's 60 s save
  (`sheets-large-csv.spec.ts`), can trip it when the machine is busy. It is load-sensitive:
  CI runs it alone after the shards, and locally it runs alone too
  ([`ci.md`](ci.md), Load-sensitive specs).
- Firefox draws WebGL only through the system's GL (Mesa); Chromium brings its own
  SwiftShader. Without a GPU, headless Firefox needs `webgl.force-enabled` (set in
  `playwright.config.ts`), Mesa (`libgl1-mesa-dri`, `libegl-mesa0`) and a display: with no
  render node and no `DISPLAY`, every WebGL context fails
  (`FEATURE_FAILURE_WEBGL_EXHAUSTED_DRIVERS`) and no 3D model is drawn, in the app or in an
  exported page. GitHub's runners have neither a GPU nor a display, so the CI setup
  installs Mesa's EGL and starts Xvfb (`.github/actions/web-setup`); Firefox stays headless
  and draws on llvmpipe. To reproduce the runner here, hide the GPU and the display:
  `env -u DISPLAY -u XDG_SESSION_TYPE WAYLAND_DISPLAY=gladoffice-e2e-none DBUS_SESSION_BUS_ADDRESS=unix:path=/nonexistent bwrap --dev-bind / / --tmpfs /dev/dri bunx playwright test …`
  (without a `WAYLAND_DISPLAY`, GTK takes `wayland-0`, the real desktop);
  with `DISPLAY` pointing at an Xvfb, it draws as on the runner after the setup.
- Full screen resizes headless Firefox's window to its own screen, 1366 × 768 (its
  `MOZ_HEADLESS_WIDTH` and `MOZ_HEADLESS_HEIGHT`), whatever the test's viewport, while
  Playwright's screenshots keep the viewport's size and `screen` reports the viewport. The
  Firefox projects (`e2e/web` and `e2e/styles-site`) set `full-screen-api.ignore-widgets`, so
  full screen fills the viewport, as in headless Chromium; without it a page presented at
  1440 × 900 was laid out at 1366 × 768 and measured wrong (`web-present.spec.ts`, model
  fly-through stops), and the style site's full-screen preview took 1366 px on a 390 px phone
  (`e2e/styles-site/preview.spec.ts`).
- `context.setOffline(true)` does not reach a service worker's own requests in Playwright's
  Firefox (it marks the page's browsing context offline, and a service worker has none): a
  request the service worker passes on still succeeds, while `navigator.onLine` says false
  (2026-12-12, Playwright 1.62; Chromium and WebKit fail it as a browser offline does). A
  spec that needs such a request to fail offline blocks service workers in Firefox
  (`test.use({ serviceWorkers })` by `browserName`, as `tts-download.spec.ts`). A spec that
  checks the service worker's offline copy cannot do that, so it goes offline through
  `goOffline` (`e2e/web/helpers.ts`), with the service worker in control: it probes a build
  file the service worker does not hold, and where that still loads in Firefox the spec stops
  after its online half with a `limitation` annotation instead of passing without the offline
  copy (in Chromium the probe loading fails the test).
- `page.route` sees no request of a page the app's service worker controls in Playwright's
  WebKit: a mocked AI provider request went to the real provider (2026-12-14). Every spec
  that mocks the provider has `test.use({ serviceWorkers: 'block' })`, which
  `tools/tests/e2e-ci-specs.test.mjs` checks.
- Shift+F10 and the Menu key reach the page as keydowns only in Playwright's Firefox and
  WebKit: they make no `contextmenu` event from them, which a plain Firefox and Playwright's
  Chromium do (2026-12-14, Playwright 1.62, Firefox 153; WebKit 26.5, 2026-12-21: Playwright
  sends its keys to WebKit past GTK's key bindings, where WebKitGTK makes the keyboard
  `contextmenu`). A spec that opens a menu from the browser's keyboard `contextmenu` skips
  Firefox and WebKit (`docs-context-menu.spec.ts`); menus that read the keys themselves (Home's
  style cards, the tabs) still run there.
- The app asks for persistent storage after the first save (`persistentStorageRequest`,
  [mobile.md](../spec/mobile.md), Keep local copies). Headless Firefox keeps that permission
  prompt open, unseen, over the top left of the viewport (about x < 1000, y < 40 at 1440 px),
  and the prompt takes the pointer there: the page gets a mouse exit with no related target,
  so a hover menu in that area closes 250 ms after it opens. In a right-to-left language the
  bar's language button sits there, and `image-editor-blend-labels.spec.ts` timed out
  waiting for the language menu after Arabic (2026-12-15, Playwright 1.62, Firefox 153). The
  Firefox project answers the prompt by preference (`dom.storageManager.prompt.testing`,
  `playwright.config.ts`); a spec that sets its own `launchOptions` replaces that and must
  add the two preferences if it hovers there.
- Ctrl+wheel zooms the page in Playwright's Firefox, and Firefox keeps that zoom per site for
  every context of the browser, so the next test's window opened at 90 % (`devicePixelRatio`
  0.8955, 1429 CSS px wide in a 1280 px viewport): a click aimed at a button beyond 1280 px
  reached nothing and the test hung (`present-wheel.spec.ts`, whose first test checks that
  Ctrl+wheel does not page the show; 2026-12-21, Playwright 1.62, Firefox 153). The Firefox
  project turns site-specific zoom off (`browser.zoom.siteSpecific`, `playwright.config.ts`).
- The app's scripts load at low priority after the static first paint (shell.md, Home ›
  Heading first), and Firefox mounts the app late enough for a step right after `page.goto`
  to find only that HTML. The shared helpers (`openFile`, `dropFile`, the bar-menu helpers)
  wait for `appMounted` first; a spec that checks the shell without them does the same.

## WebKit under Playwright

- In a context with `javaScriptEnabled: false`, a click whose stability check starts while
  the target still moves by a CSS transition can never end in Playwright's WebKit: the check
  finds the element moving, retries, and is still waiting when the test times out
  (2026-12-21, Playwright 1.62, WebKit 26.5 on GitHub's Linux runner: the style page's
  language menu, `e2e/styles-site/styles-site.spec.ts`). A person, who clicks what has
  appeared, is not affected. A no-JS test that opens the top bar's language menu waits for
  its entrance with `waitForLanguageMenu` (`e2e/web/bar-menu-helpers.ts`) before it clicks a
  language.
- Each of these was seen on a bare page too (2027-01-02, Playwright 1.62, WebKit 26.5 on Linux;
  Safari not tried):
  - Text whose `shape-outside` alone changes keeps its old lines. Code that measures it changes
    the float's size as well (`packages/docs-core/src/pagination-lines/col-wraps.ts`).
  - After Home, the first Down in text shifted with `position: relative` skips a line.
  - What a page writes to IndexedDB on `visibilitychange` or `pagehide` is lost when the page
    is reloaded, with `commit()` too.
  - The clipboard keeps the `text/plain` of a copy and drops its `text/html`.
  - An `ImageBitmap` of 3 megapixels or more draws black in a worker that it is transferred to.
    `WEBKIT_SKIA_ENABLE_CPU_RENDERING=1` draws it right.

## Another machine's fonts through `FONTCONFIG_FILE`

Firefox's content sandbox does not let pages read font files in a folder under `/home`: every
letter is then drawn as a box with its character code, 1 em wide, and what a test measures of
text means nothing (`svg-text-edit-position.spec.ts` was 9 to 21 px off, 2027-01-01). Set
`MOZ_DISABLE_CONTENT_SANDBOX=1` for such a run, against our own build only. Chromium reads
these fonts as it is.

## Chromium and Firefox on macOS

First run in full on 2026-12-31 (check-dev10):

- Playwright's desktop devices carry a Windows user agent on every host, while
  `navigator.platform` and `ControlOrMeta` are the Mac's. Chromium then showed and took Ctrl
  keys where the tests pressed ⌘. `e2e/web/playwright.config.ts` gives both browsers a Mac's
  user agent there.
- The grid of Sheets takes ⌘ for Ctrl, so a test presses `ControlOrMeta+End`; ⌃Space alone
  stays Control.
- Shift+F10 opens no context menu, and End only scrolls a text field (WebKit on macOS, below).
- Firefox sets East Asian characters of the system font about 1.02 em apart. A test that needs
  full lines leaves room for that; it never counts on 1 em to the pixel.
- Runs of one line can have font boxes of different heights, a space's taller than a
  character's. Code that looks for a line's first text takes the first in the document, not the
  highest box.

## WebKit on macOS

The release suite runs WebKit on GitHub's macOS runner (`release-suite.yml`, macos-shards). It
behaves as Safari does, unlike Playwright's WebKit on Linux:

- Tab moves only between text fields and lists, as in Safari with its default settings;
  Option+Tab also stops on buttons and links. A test that walks the focus with Tab presses
  `tabKey(page)` (`e2e/web/helpers/keyboard.ts`), which is Alt+Tab there and Tab elsewhere.
- A click focuses no button and no link: the focus moves to the nearest ancestor that takes
  it (an editor's root with a `tabindex`), else to nothing (`focusout` with no
  `relatedTarget`). The app must not close a menu on either (shell.md, Language menu;
  audio.md, the Effects menu), and a
  key pressed after a click on a toolbar button reaches the body, not the button (the Sheets
  chrome's chords, `chrome-key-route.ts`). A dialog opened by a click therefore has no
  opener to give the focus back to; a test that checks that hand-back opens the dialog from
  the keyboard (`docs-view.spec.ts`, Word Count).
- A right-click selects the word under the pointer before the `contextmenu` event; an editor
  that captures its selection in that event reads the browser's selection first (Docs).
- The runner is slow: a 500 ms wait took 1.35 s. A test that checks an exported page's own
  effects at a moment holds the page's Web Animations from their start (an init script that
  pauses what `Element.prototype.animate` returns) and shows them at a set `currentTime`
  (`motion-b1b.spec.ts`), never after a fixed wait.
- Tab from a dialog's last text field skips its buttons and leaves the editor's frame; the
  shared modal brings such a focus back to the dialog's other end (`dialog-tab.ts`).
- The editors' shortcuts are ⌘ ones: a test presses `ControlOrMeta+z`, not `Control+z`,
  unless it checks a key that is Control on the Mac too.
- Home and End only scroll a text field; ⌘← and ⌘→ go to the line's ends and ⌘↑ and ⌘↓ to
  the text's, and Shift+Home and Shift+End select to the text's ends. A test that moves the
  caret presses `caretKey('Home')`, `caretKey('Control+End')`… (`e2e/web/helpers/keyboard.ts`).
- The canvas cannot encode WebP (`toBlob` and `toDataURL` give PNG): a test makes WebP
  bytes with our own writer and asks `browserWritesWebp(page)` (`e2e/web/helpers/webp.ts`)
  whether saving WebP is offered. Shortcut labels are in Mac notation (⌘, ⌥); a test builds
  the expected label with `platformShortcuts` from `@gladoffice/i18n`, as the app does.
- `navigator.storage.getDirectory()` exists, but in Playwright's throwaway context every
  write to the origin private file system fails with `UnknownError`; a test that needs a
  stand-in file handle probes a write and skips (`code-diff.spec.ts`).
- `decodeAudioData` keeps an MP3's encoder delay and padding; a test that compares an MP3's
  decoded length applies the app's `mp3Trim` (`music.spec.ts`).
- `Intl.DisplayNames` uses the system's names: `zh-Hans` is "Chinese, Simplified", not
  "Simplified Chinese". A test that checks a language name the browser gives reads it from
  the same API.
- A middle click on a link opened no new page in 3 minutes (2026-12-21; Playwright's own
  suite checks new pages only from Shift and Ctrl/⌘ clicks); `settings.spec.ts` uses a ⌘
  click there, which the same setting gives back to the browser.
- With JavaScript off, a click that waited for a popping menu row to stand still never
  returned; the no-JavaScript navigation test turns motion off (the pop itself is
  `topbar-motion.spec.ts`).
- The runners are few and slow: how many the suite asks for, and the shards' time limits, are
  in [`ci.md`](ci.md).

## Chromium service-worker crash

- Chrome Headless Shell 151.0.7922.34 (Playwright 1.62's revision 1234) can crash with
  `SEGV_MAPERR 0000000001b0` when a context closes while the app's service worker is still
  installing; the next test then fails at `browser.newContext` within about 10 ms. Chrome
  looks up a service worker version that is already gone and does not check it
  (`ServiceWorkerDevToolsAgentHost`, fixed upstream in Chromium change 8582503; Playwright
  issue 43374). The lookup comes from the trace's network recorder, which runs when a trace
  keeps snapshots. A test that loads the app and ends within a second, such as one that
  skips because the build has no converter, triggers it: 14 of 120 such tests crashed the
  browser, and none did with `--trace off` or without snapshots (2026-12-12). It is not
  memory: the browser's processes peaked at 1.2 GB during the matrix's MP4 and PowerPoint
  exports, with 31 GB free.
- Workaround: the Chromium project traces without snapshots (`playwright.config.ts`), and the
  converter specs ask `converterManifest(request)` before they load the app, so they skip
  without starting the service worker. Drop `snapshots: false` once Playwright's Chromium
  includes the fix: run the two first Docs cases of `conversion-matrix.spec.ts` against the
  old order (load the app, then skip) with `--repeat-each 30` and the default trace, and
  expect no crash. Keep the skips before loading the app; they save the load.

## This Linux box

- WebKit on this Linux box needs
  `LD_LIBRARY_PATH=~/.local/share/gladoffice-sysdeps/root/usr/lib/x86_64-linux-gnu`.
- The OOXML schema checks in the pptx tests (`tools/ooxml-validate`) skip silently without
  `xmllint`. On this Linux box run them with
  `PATH=~/.local/share/gladoffice-sysdeps/root/usr/bin:$PATH` and the same `LD_LIBRARY_PATH`.
