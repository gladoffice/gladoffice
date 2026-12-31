<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice: handover

Updated 2026-10-11; section 1.1 added 2026-10-25, section 1.3 on 2026-12-19, sections 3.9 to 3.12 on 2026-12-31. Read this file, then `AGENTS.md`, `docs/spec/README.md` and
`TODO.md` (open work and owner decisions). This file holds what the code cannot tell
you: the state, the owner's decisions and the reasons behind the larger subsystems.

History lives in git, not here. The handover as it stood before this rewrite, with
the Codex/Dot verification receipts, cloud integration logs and runbooks, is in the
tag `archive/ledger-20261011` (`git show archive/ledger-20261011:docs/HANDOVER.md`);
the Codex/Dot prompts, reports and raw evidence are in the tag `archive/handoff`;
the React web app before the re-shell is the tag `legacy-web-v0`.

## 1. State

GladOffice is a static, serverless, account-free office suite that runs in the browser:
a Svelte 5 shell (`apps/web`) with Docs, Sheets, Slides, PDF, Design, Website & App and
Code & Text editors. Work lands on `next`; `main` is fast-forwarded to it after every
update. The repository has been public at <https://github.com/gladoffice/gladoffice> since
its first push on 2026-12-19, and the Alpha web app is live at <https://gladoffice.com>
(section 1.3). The table and the paragraph below it are the state of 2026-10-11.

| Phase | Scope                                                               | State                                                                          |
| ----- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 0–2   | Electron and cloud removal; Svelte shell; Code & Text               | Done                                                                           |
| 3     | The owner's PDF editor                                              | Done; all 28 parity items accepted in the browser on the production build      |
| 4–5   | Design and Website & App (design editor)                            | Done, including File menu, exports through the shell and the AI surface        |
| 6     | Docs: framework-free core (`packages/docs-core`) and Svelte UI      | Done; three-engine and 21-language milestone passed                            |
| 7     | Sheets: Svelte chrome around the React/Univer controller            | Done; React stays for the controller and grid overlays                         |
| 8     | New Slides on the artboard canvas, replacing GenOffice Slides       | Done; 137 of 139 parity rows, 2 dropped; compatibility mode deleted 2026-10-11 |
| 9     | Shared BYOK AI dock in every editor; CLI and MCP for outside agents | Done with a mocked provider; real provider keys and CORS are unrun             |
| 10    | Exports, PWA, Electron desktop, CI                                  | Exports and PWA done; desktop moving to Electron (Alpha update); CI never run  |

Last full verification (2026-10-11): `typecheck:all`, lint, `test:all`, the web build
(about 65 KiB Brotli initial JavaScript, budget 150 KiB) and the Chromium E2E suite
pass; the Docs milestone passed in Firefox and WebKit. The commit bodies on `next`
carry the numbers for each later change.

### 1.1 Where things stand (2026-10-25)

Context that `TODO.md` no longer spells out (its old detailed ledger is in the tag
`archive/ledger-20261025`):

- **Launch scope.** The first Alpha release is the web app and PWA (section 1.3 for the
  desktop order). Since 2026-10-11 it gained a
  Music editor (`apps/music`, `packages/music-core`, `packages/music-library`), slide
  sounds, a motion engine with auto-animate, responsive websites and apps, a Svelte PDF
  editor, the browser bridge and extension, a style engine (`packages/stylepick`) and
  about 8,700 templates.
- **Sites and deploy order.** Fonts (`font0`, then `font1`; `GLADOFFICE_FONTS_URL` lists them
  in that order), pictures (`img0`, `img1`, then `img2`, where new pictures go since
  2026-11-19; `GLADOFFICE_IMAGES_URL` lists them in that order), templates (`tmpl0`), then the main
  site with `GLADOFFICE_CONVERT_DIR` pointing at the converter package
  (`../convert-release-2026-11-13/convert` until it is
  a release asset). Details: `docs/spec/architecture.md` → Build and hosting.
- **Releasing.** The owner's runbook from the release commit to the published release is
  [`docs/RELEASE.md`](RELEASE.md): the release suites are started by hand, early, and the
  tag, the release and the deploy only look up their green run (`docs/testing/ci.md`).
- **First push.** Done on 2026-12-19, from a rewritten history (section 1.3); the plan,
  the owner decisions and the drop list are in the `TODO.md` item "First push".
- **Templates.** Dot, the outside producer, has about 1,120 templates left; the launch
  does not wait for them. Codex template bursts wait for the Codex quota. Handoff and
  import material lives outside the repository in `../dot-handoff-*`, `../dot-import`,
  `../b-plan` and `../tr-jobs`.
- **Music material outside the repository, never to be deleted in clean-ups:**
  reference recordings in `../samples/` (each folder has `SOURCE.txt`) and comparisons
  in `../music-library/` (`instrument-demos-v2`, `sfx-demos`, `voice-demos`, the
  classical jobs in `classical/top200` and `classical/top500`).
- **Mobile.** The Android build (merged, `docs/spec/mobile.md`) is about 81 MiB per ABI
  and passed the emulator checks; signing and store work wait until the Beta release.
- **Known limitations.** Cross-format Save As loses undo history and the AI
  conversation; videos and audio in designs are stored as data URLs, so files over about
  400 MB cannot be inserted; Linux WebKit has no HTML clipboard, no MediaStream and no
  offline navigation in Playwright; CPU-heavy unit tests can time out under high load.

### 1.2 Alpha integration (2026-11-14)

- `beta` was merged into `next` on 2026-11-14 and is retired: it stays as a historical ref and
  is never merged into again. All work, Beta features included, lands on `next` behind the
  build-time feature switches (`docs/spec/architecture.md` → Feature switches). A part not yet
  released is off by default; `node tools/check-web-build.mjs` proves an off part stays out of
  the build.
- Alpha settings: 3D off (`GLADOFFICE_FEATURE_3D` unset), SVG on, Video on with a "Preview"
  label on its Home card. The dev preview on port 4180 builds `next` with every switch on.

### 1.3 Public Alpha (2026-12-19)

- **Public repository.** <https://github.com/gladoffice/gladoffice> went public with its
  first push on 2026-12-19, from the rewritten history (internal names, authors and the
  own-code licence pass; `TODO.md`, "First push"). Commit ids before that rewrite do not
  match the public ones.
- **First release.** `v1.0.0-alpha.1` is the web app and PWA at <https://gladoffice.com>,
  with the style site, `/help` and `/docs`, and the `gladoffice` CLI and MCP server
  (`packages/cli`). Releasing: [`docs/RELEASE.md`](RELEASE.md).
- **Desktop order** (decisions 2026-12-14, 2026-12-23 and 2026-12-27; `TODO.md`, "Desktop release in the
  owner's order"): the web app first; the Linux desktop (`.deb` and AppImage) and the Windows
  installer, unsigned, as a test build next; then the macOS app, unsigned too. The
  browser extension is not in the stores yet.
- **After the push:** the first CI runs on GitHub (macOS and Windows included) and the
  other "after the first push" lines are in `TODO.md`.

## 2. Owner decisions

The full list is in `docs/spec/README.md` → "Decided by the user". The ones that
shape daily work:

- **Web first** (2026-10-10). The goal is the static web app. The desktop app follows it
  (§1.3) and keeps the same WebAssembly engines (§3.7).
- **Engines stay upstream.** GenOffice's format engines keep their paths and stay
  close to upstream so its updates merge (`UPSTREAM.md`; `AGENTS.md` lists them).
- **Svelte 5 everywhere.** React remains only in the Sheets controller (`App.tsx`), its grid overlays and the selection Ask, and in Univer's own UI.
- **Microsoft Office parity** (2026-10-10). Keep every feature; list what is not built
  as to-do; drop only what is impossible or pointless, with the reason. What may be
  trimmed is verification overhead: no dedicated test per feature, and full
  three-engine and 21-language runs only at milestones.
- **File formats at Office and LibreOffice parity** (2026-10-10), tiered (§3.6).
- **Network.** Nothing is fetched from third parties at runtime. Fonts, OCR data and
  the converter come from our own origin; templates from our own template site,
  `tmpl0.gladoffice.com` (2026-10-13, `docs/spec/architecture.md` → Templates). The only
  outgoing requests go to the user's own AI provider, after they configure a key and
  press Send.
- **Theme** has two states and the first visit follows the system. **21 languages**,
  switched live. Templates carry English, French and Chinese text.
- **Packaging:** web and PWA, the style site, the Help site and the developer docs as four
  Cloudflare static-assets Workers on path routes of gladoffice.com (`wrangler.toml`,
  `wrangler.styles.toml`, `wrangler.help.toml`, `wrangler.docs.toml`; owner decisions
  2026-11-13 and 2026-12-01, each under 100,000 files), templates on a
  Pages project (tmpl0.gladoffice.com, then tmpl1, tmpl2… when one fills its 20,000 files); later
  the Electron desktop app as an Alpha update (Alpha itself ships the web app only): NSIS and
  MSIX, dmg, deb and AppImage; rpm and Flatpak in Beta
  (docs/spec/desktop-electron.md).
- **Tooling:** Bun is the package manager (2026-10-11); Prettier stays, with caches (Biome
  cannot check Svelte templates or format Markdown yet). Lint is Oxlint for TypeScript and
  JavaScript and ESLint for the `.svelte` files; the plain `tsc` checks run on TypeScript 7 and
  svelte-check on TypeScript 6 (2026-11-26; docs/spec/quality.md, Type checking and lint).
- **Persisted formats and names are finalized before Alpha** (2026-11-27).
  Later changes preserve compatibility. The pre-Alpha stored-key migration is in
  `docs/spec/shell.md` under Stored settings keys.

## 3. Subsystems: what is not obvious from the code

### 3.1 Shell and editors

Editors run either as iframe islands (Docs, Sheets, PDF, Design, Slides) or mounted in
the page (Code & Text). Both speak the editor contract in `docs/spec/editors.md`
(`EditorHandle`, `EditorContext`). Every export goes through the shell
(`context.exportFile` → `platform.files.export`): editors never open save dialogs or
download on their own, and exports never enter the recent-files list. The shell owns
focus: an editor frame may not take focus back from the shell
(`apps/web/src/focus-guard.ts`), and editor shortcuts win over the shell's Ctrl/⌘K.

### 3.2 AI

One dock in the shell serves every editor (`packages/ai-web`, `packages/agent-core`,
contracts in `packages/platform`). Keys stay in memory unless the user chooses to
remember them, then in IndexedDB unencrypted (`SECURITY.md`), or in the system keychain
in the desktop app. AI edits go through
the editors' own undoable operations. The dock and the editors talk plain request
and response over the tab's MessagePort (`docs/spec/agent-rpc.md`): no replay,
receipts or reservations. One run is one undo group; "Undo run" works while the run
is the latest change, otherwise the user undoes in order with the editor's Undo.
AI output in another tab is just a new unsaved tab. Browser
tests use a mocked provider; real providers are unrun.

### 3.3 PDF

There are two mutation authorities: document byte operations (pages, forms,
annotations, decorations) and editor-session commands (selected text and images). Do
not add a third history. Saving rebuilds the document, which is why text and image
undo does not survive a save (owner decision pending, `TODO.md`). Signed sources
are saved incrementally so their signatures stay valid. AI edits use the same
operations and are ordinary history entries; "Undo run" undoes a run only while it
is the latest change (`docs/spec/pdf-agent.md`).

### 3.4 Docs

The route is `apps/docs/src/web/index.ts` → `mount.ts` → `BrowserDocs.svelte` →
`Docs.svelte`, over a framework-free controller and `packages/docs-core` (no React,
enforced by a test and an ESLint rule). Docs opens docx/docm/dotx/dotm and native
txt/md/html sessions; doc/odt/rtf go through the converter (§3.6). Cross-format
Save As asks for the type before serializing.

### 3.5 Slides

Slides saves onto the original `.pptx`: untouched slides, layouts, masters and theme
parts stay byte-identical. Objects it cannot edit yet are shown as pictures or
placeholders, saved unchanged, and listed in the import strip. The corpus sweep
(`CORPUS_DIRS`) imported the owner's 23 decks (776 slides) without error on
2026-10-11. Mapping rules are in `docs/spec/pptx-mapping.md`.

### 3.6 File formats and the LibreOffice converter

Tiers (spec: `docs/spec/architecture.md` → File formats):

1. Same family through the existing engines: docm/dotx/dotm, pptm/ppsx/potx,
   xlsm/xltx, txt/md/html in Docs, csv/tsv in Sheets.
2. A light converter: xls/xlsb/ods through calamine in the Sheets engine (values,
   formulas, date formats; styles are lost).
3. LibreOffice compiled to WebAssembly for doc, rtf, ppt and faithful ODF
   (`packages/office-convert`), downloaded only
   when such a file is opened. One module per application (Writer, Impress, Calc), each
   about 26 MB Brotli (quality 11) after trimming fonts, the icon theme, the gallery,
   most ICU data and the generated JS-to-UNO bindings (`tools/lo-wasm/`). The
   2026-10-15 build uses a C++ hidden-load/export entry, keeps the existing data and
   message port, and saves 0.77–0.86 MB per module. Earlier measurements (2026-10-10)
   on 33 Word files: every docx → doc → docx round trip kept paragraphs, tables and
   pictures; text matched exactly in 30.

Hosting (decided 2026-10-10): the modules are served from Cloudflare Pages as
content-hashed chunks under the 25 MiB file limit and reassembled in the browser. The
threaded build needs `SharedArrayBuffer`, so the whole site sends
`Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy:
require-corp` (`apps/web/public/_headers`). The modules are not built in CI (about 75
minutes and 4 GB each): build them on a build machine (`tools/lo-wasm/README.md`),
keep the packaged `convert/` folder as a release asset outside git (a public GitHub
Release asset, owner decision 2026-10-14; until the repository exists it lives in
`../convert-release-2026-11-13/convert` on the build
machine), and set `GLADOFFICE_CONVERT_DIR` for the deploy build. The 2026-10-14 package
is preserved as the comparison baseline. All 22 converter Chromium cases pass on
port 4241, including 20 fresh-tab workbook opens and comparisons of all OOXML parts
against that baseline (export timestamps and random chart axis IDs normalized).
Further data trimming was not worthwhile; code splitting was rejected because the
pinned Emscripten threaded loader fails on the first deferred call. Measurements
and reproduction commands are in `tools/lo-wasm/README.md`. Without
`GLADOFFICE_CONVERT_DIR` the build ships no converter and legacy formats say so.
The build cuts the package into gzip-packed pieces of at most 20 MiB under `dist/convert/`
(main site, the host's 25 MiB file limit), and the service worker keeps the files
a conversion used, and the OCR language data, across releases for offline use
(docs/spec/architecture.md, Deploying the converter and Heavy files on use).
Each module folder carries LibreOffice's licences,
`SOURCE.txt` and `patches/` (MPL-2.0).

GenOffice itself opened only xls/csv/tsv (desktop Sheets) and never doc, ppt, ODF
or rtf.

### 3.7 Desktop

The desktop app moves from Tauri to Electron (owner decision, 2026-12-10;
`docs/spec/desktop-electron.md`; the migration lands step by step on `feat/desktop-electron`,
and no Tauri desktop package ships). Electron runs the same `dist` from `app://gladoffice`;
the main process holds the window, dialogs, single instance, the IPC gate and the close
guard, and calls the Rust code through a napi-rs addon (`apps/desktop/native`); native
compute runs in a utility process. The mobile app stays on Tauri. Native file handles are wrapped to look like File
System Access handles, so in-place save is the same code. Measured 2026-10-10:
WebAssembly takes about 1.3–1.5 times as long as native code on pure computation,
which users only notice on full recalculation of very large sheets. Decision: keep the
WebAssembly engines on the desktop; the one planned exception is converting legacy
formats through a locally installed LibreOffice when there is one (on Linux only since
2026-12-23, native-compute.md, LibreOffice). Following that, the
native xlsx sidecar was deleted (owner decision, 2026-10-12): the Rust spreadsheet
engine in `apps/sheets/native/xlsx-engine` is now only a library compiled to WASM by
`packages/xlsx-wasm`, its `cargo test` suite runs with the Sheets tests, and the Sheets
engine tests load the WASM build.

The desktop app supports both AI modes (2026-10-17). Outside harnesses: the app is a
bridge endpoint itself (kind `desktop`: socket or named pipe plus manifest, NDJSON
sessions, the app's IPC to the page bridge; `docs/spec/browser-bridge.md` → Desktop
endpoint), so `gladoffice live …` and the MCP live tools work unchanged; harness saves
still go through the CLI. In-app AI: remembered settings in the system keychain,
provider requests sent by Rust (no CORS) (`docs/spec/ai.md` → Desktop). All app commands are checked by the main
process's IPC gate (`apps/desktop/electron/gate.ts`, `commands.ts`). The page's CSP allows no outside host: AI
and PDF timestamp requests are sent by the app (`docs/spec/desktop-network.md`).

The mobile app (2026-10-17, `docs/spec/mobile.md`) is the same crate and page for
Android (iOS is prepared, not built): the phone layout in the system WebView, the in-app
AI only (no bridge), keys encrypted with an Android Keystore key by a small Kotlin plugin
in `gen/android`, requests through the same `fetch_*` commands with Android's own
certificate checks. A capability per platform grants the mobile window only the keychain
and the requests; the desktop-only plugins are not compiled there. Files open through the
WebView's file input; saving on Android is still to do.

### 3.8 CLI and MCP

`packages/cli` is the npm package `gladoffice` (Node 22+, no Electron): read, edit and
check documents, plus an MCP server for outside agents. Sheets run in-process on the
same `xlsx-wasm` engine as the browser. Rendering commands that needed the desktop
app return `unsupported`.

### 3.9 Music

`packages/music-core` holds the score model, the op catalogue, the importers and the
synthesizer, with no DOM and no Web Audio, so the editor (`apps/music`), its agent and the
CLI edit and render the same way. Sound is made from data, never from samples: `models/` is
written by the analysis tools in `tools/analyze/` from public-domain or unrestricted
recordings, and is not edited by hand. A change to the engine changes how every library
piece sounds: `scripts/voice-render-check.ts` renders the library with the old and the new
engine and compares. A preset or a parameter is never just renamed: old files find
it through the alias tables in `preset-compat.ts`, a removed preset plays as its family's fallback, and
a removed parameter is kept in the file and has no effect.

The pieces are in `packages/music-library`, generated by its scripts. A full import undoes the
re-orchestration and the re-balance, so new pieces come in with `import.ts --add`. Printed
scores are never transcribed with AI; pieces come from digital encodings and scripts.
Specs: `docs/spec/music.md`, `docs/spec/music-library.md`.

### 3.10 Motion

There is one engine, `packages/artboard/src/animation`, for Slides, Design, Video and
exported sites. A page's effects compile into one timeline (`timeline.ts`); the browser
plays its keyframes with Web Animations, and the sampler (`sample.ts`) gives any moment of it
to video export and stills. An effect is therefore a pure function of time with seeded
randomness: a clock or `Math.random` inside one makes the film differ from the show.
Exports carry the timeline as JSON and the player serialised with `toString()`, so the
player's functions may refer only to what the export writes beside them. Static exports show the final
state, and every effect says what it does under reduced motion and in PowerPoint.
Auto-animate (`choreograph.ts`) picks effects from a template's style and roles. Morph
still tweens by itself, outside the timeline. Adding an effect:
`docs/spec/motion/build-foundation.md`, 9.6; the kinds of fly-through have their own spec,
`docs/spec/fly-through.md`.

### 3.11 Template site

Templates are not in the main build that is deployed (one without `GLADOFFICE_TEMPLATES_URL` writes
them to `dist/templates/`). `tmpl0.gladoffice.com` serves them, packed into 4,096
shards by a hash of the id, so a new template adds no file to a site that may hold 20,000;
`packages/templates/scripts/shards.mjs` is the only code that names a shard. It also serves the
translations, the search data, the music library and the video cards' clips; the pictures are on the
picture sites. Deploy it before the main site, whose catalogue names ids that must already
exist there, and never take a template away in the release that drops it from the catalogue:
open tabs and desktop installs still ask for it.

The sources live in `gladoffice/assets`, not here: `bun run assets:edit templates`, change,
`assets:save`, commit there, then `assets:pack --snapshot templates`. The files that
`assets:fetch` puts in a checkout are shared with its other checkouts, so nothing edits them in
place. Spec: `docs/spec/architecture.md`, Templates.

### 3.12 Browser bridge

The bridge lets the user's own AI tool work in the tab they have open. One API, the workspace
control the AI dock uses too, is forwarded over several hops with the same JSON messages: the CLI or MCP server,
a local socket, a relay the browser starts (`gladoffice bridge-host`), the extension
(`apps/extension`), its content script and the page. The desktop app is an endpoint itself and
needs neither relay nor extension. The hops hold no tools: a new tool goes into the workspace control
and appears everywhere. `packages/bridge-protocol` owns the messages; v1 may gain optional
fields, and anything else needs a new version, because the CLI, the extension and the page update
at different times. The user approves each client name once per page load; keys and settings never cross. The extension
is not in the stores yet (§1.3). Specs: `docs/spec/browser-bridge.md`,
`docs/spec/agent-connector.md`.

## 4. Environment and checks

Commands, ports and the E2E setup are in `AGENTS.md`; machine quirks are at the end of
`TODO.md`. Setup: Node ≥22.15 (Vite, Vitest and Playwright run on Node), Bun ≥1.4,
Rust stable with the wasm32 target and wasm-bindgen-cli 0.2.114 for
`bun run build:wasm`. `bun run build:web` runs Vite with an 8 GiB heap
(`GLADOFFICE_BUILD_HEAP_MB` changes it); wait for the process to exit (Vite's timing line
is not the end).

Before every merge into `next`:

```bash
bun install
bun run assets:fetch && bun run assets:status   # pictures and hosted fonts: fetched and packed
bun run typecheck:all
bun run test:all                 # long; rerun a timed-out file alone
bun run lint && bun run check:english-comments && bun run check:theme-colors && bun run check:duplicates
bun run check:binaries --base next   # no pictures or fonts outside their folders
bun run check:repo-growth --base next   # at most 3 MB more, packed
bun run check:picture-sites --base next   # new template picture names go to open sites
node tools/format-changed.mjs --check
bun run build:web && node tools/check-web-build.mjs
# then the relevant Chromium E2E against a preview on port 4174 (AGENTS.md)
```

Never weaken a test to make it pass. Keep commit bodies factual: what changed and
what was verified, with numbers. Record open work in `TODO.md`.
