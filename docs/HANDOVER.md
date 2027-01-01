<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice: handover

Updated 2027-01-01. Read this file, then `AGENTS.md`, `docs/spec/README.md` and
`TODO.md` (open work and owner decisions). This file holds what the code cannot tell
you: the state, the owner's decisions and the reasons behind the larger subsystems.

History lives in git, not here. What is older than the public history (the old ledgers, tags
`archive/*`, and the React web app before the re-shell, tag `legacy-web-v0`) is only in the old
private repository.

## 1. State

GladOffice is a static, serverless, account-free office suite: a Svelte 5 shell (`apps/web`)
with editors for documents, spreadsheets, presentations, PDF, designs, websites and apps,
videos, pictures, SVG drawings, code and text, music, sound and subtitles, and viewers for other
files. The same program is the web app and PWA at <https://gladoffice.com>, the desktop app for
Linux, Windows and macOS, and, for its cores, the `gladoffice` command line and MCP server.

Beyond editing files: a website is published to the user's own Cloudflare account or GitHub
repository, signed in or with a token (`docs/spec/publish-site.md`, `publish-sign-in.md`); it also exports as an
Astro or Hugo project. Website content edits the articles of such a website, or of one made elsewhere
from Markdown files on GitHub, and makes articles of Word, HTML and Markdown files (`site-content.md`).
The Tools page has Batch convert and seven small tools: calculator, QR code, time zones, timer, dates
and holidays, units and text (`tools.md`, `holidays.md`).
Docs, Slides, Sheets and PDF check accessibility, and Docs, Slides and Design write
tagged PDF (`document-accessibility.md`). A deck can be recorded as a talk (`editors/design-slide-tools.md`), a photo made to move as a Living Photo (`living-photo.md`), and the
desktop app offers larger AI models to download (`desktop.md`).

- **Repository.** Public at <https://github.com/gladoffice/gladoffice> since 2026-12-19, from a
  rewritten history: commit ids from before that do not match the public ones. Work lands on
  `next`; `main` is fast-forwarded to it after every update.
- **Releases.** `v1.0.0-alpha.1` is the first Alpha. Before it came the pre-alpha
  `v1.0.0-alpha.0` and its test builds `v1.0.0-alpha.0.dev.N`. Runbook:
  [`docs/RELEASE.md`](RELEASE.md). The release suites are started by hand, early; the tag, the
  release and the deploy only look up their green run (`docs/testing/ci.md`).
- **Desktop.** Linux (`.deb`, AppImage), Windows (installer) and macOS (Apple silicon `.dmg`).
  The Windows and macOS packages are not signed yet, so both systems warn, and the macOS app does
  not install updates itself. `.rpm`, Flatpak and an Intel macOS build can be made in CI and are
  in no release yet (`docs/spec/desktop.md`).
- **Browser extension.** Works from a build; not in the browser stores yet.
- **Mobile.** An Android build exists (`docs/spec/mobile.md`) and is not released; signing and
  store work wait until Beta.
- **Feature switches.** A part that is not released is off at build time
  (`docs/spec/architecture.md` → Feature switches), and `node tools/check-web-build.mjs` proves
  that it stays out of the build. The 3D editor is off.
- **Sites and deploy order.** Fonts (`font0`, `font1`), pictures (`img0`, `img1`, `img2`; new
  pictures go to `img2`; `img3` holds the desktop app's offline thumbnails), templates (`tmpl0`), the style site's pictures (`thumb0`,
  `preview0`), `usercontent`, then the four Workers on gladoffice.com. Details:
  `docs/deploy-cloudflare.md` and `docs/spec/architecture.md` → Build and hosting.
- **Kept outside the repository, never to be deleted in clean-ups:** reference recordings in
  `../samples/` (each folder has `SOURCE.txt`), comparisons and score sources in
  `../music-library/`, the converter package in `../convert-release-2026-11-13/`, and
  `../keep/`.
- **Known limitations.** Cross-format Save As loses undo history and the AI conversation; Docs
  breaks some pages elsewhere than Word; Linux WebKit has no HTML clipboard, no MediaStream and
  no offline navigation in Playwright; CPU-heavy unit tests can time out under high load.

## 2. Owner decisions

The full list is in `docs/spec/README.md` → "Decided by the user". The ones that
shape daily work:

- **Web first** (2026-10-10). The goal is the static web app. The desktop app follows it
  and keeps the same WebAssembly engines as its fallback (§3.7).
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
  `tmpl0.gladoffice.com` (2026-10-13, `docs/spec/architecture.md` → Templates). The other
  requests are the user's own: their AI provider, an embed they preview, a PDF timestamp server
  they name, and the desktop app's update check.
- **Theme** has two states and the first visit follows the system. **21 languages**,
  switched live. Most templates carry English, French, Spanish, Chinese, Japanese and Korean text.
- **Packaging:** web and PWA, the style site, the Help site and the developer docs as four
  Cloudflare static-assets Workers on path routes of gladoffice.com (`wrangler.toml`,
  `wrangler.styles.toml`, `wrangler.help.toml`, `wrangler.docs.toml`; owner decisions
  2026-11-13 and 2026-12-01, each under 100,000 files), templates on a
  Pages project (tmpl0.gladoffice.com, then tmpl1, tmpl2… when one fills its 20,000 files); the
  Electron desktop app: NSIS (and an MSIX for the Store), dmg, deb and AppImage; rpm and Flatpak
  later (docs/spec/desktop-electron.md).
- **Tooling:** Bun is the package manager (2026-10-11); Prettier stays, with caches (Biome
  cannot check Svelte templates or format Markdown yet). Lint is Oxlint for TypeScript and
  JavaScript and ESLint for the `.svelte` files; the plain `tsc` checks run on TypeScript 7 and
  svelte-check on TypeScript 6 (2026-11-26; docs/spec/quality.md, Type checking and lint).
- **Persisted formats and names are finalized before Alpha** (2026-11-27).
  Later changes preserve compatibility. The pre-Alpha stored-key migration is in
  `docs/spec/shell.md` under Stored settings keys.

## 3. Subsystems: what is not obvious from the code

### 3.1 Shell and editors

Editors run either as iframe islands (Docs, Sheets, PDF, Slides, and Design with Website & App
and Video) or mounted in the page (every other editor and all viewers;
`apps/web/src/page-editors.ts`). Both speak the editor contract in `docs/spec/editors.md`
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
tests use a mocked provider; a real one is tried by hand before a release. Three features ask the
provider outside a conversation: Translate document (`docs/spec/translate-document.md`), which can also
run on the device, Generate a picture and Generative fill (`docs/spec/generated-pictures.md`).

What runs on the device needs no provider: text recognition (`packages/ocr`), background removal,
fill, upscaling and denoising (`packages/cutout`), speech (`packages/tts`), speech to text
(`packages/stt`) and translation of whole documents (`packages/translate`). Their models are not
in git: packs pin them (`packs.json`), our own site serves them, and `packages/heavy-files` downloads and keeps them.

### 3.3 PDF

There are two mutation authorities: document byte operations (pages, forms,
annotations, decorations) and editor-session commands (selected text and images). Do
not add a third history. Signed sources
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

Hosting (decided 2026-10-10): the modules are served from our own site as
content-hashed chunks under the 25 MiB file limit and reassembled in the browser. The
threaded build needs `SharedArrayBuffer`, so the whole site sends
`Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy:
require-corp` (`apps/web/public/_headers`). The modules are not built in CI (about 75
minutes and 4 GB each): build them on a build machine (`tools/lo-wasm/README.md`),
keep the packaged `convert/` folder outside git, as a release asset of `gladoffice/assets` that
`apps/desktop/converter.json` pins, and set `GLADOFFICE_CONVERT_DIR` for a build that needs it
(`../convert-release-2026-11-13/convert` on the build machine). The 2026-10-14 package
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

The desktop app is an Electron app (owner decision, 2026-12-10;
`docs/spec/desktop-electron.md`); no Tauri desktop package ever shipped. Electron runs the same `dist` from `app://gladoffice`;
the main process holds the window, dialogs, single instance, the IPC gate and the close
guard, and calls the Rust code through a napi-rs addon (`apps/desktop/native`); native
compute runs in a utility process. The mobile app stays on Tauri. Native file handles are wrapped to look like File
System Access handles, so in-place save is the same code. Measured 2026-10-10:
WebAssembly takes about 1.3–1.5 times as long as native code on pure computation,
which users notice on the heavy jobs. So the app runs those natively and falls back to the
WebAssembly engines when the native one fails or is missing: AI models, text recognition, AVIF,
Trace image, MP3, the spreadsheet engine in a process of its own, and, on Linux and Windows, legacy formats
through an installed LibreOffice (`docs/spec/native-compute.md`). The Rust spreadsheet engine is
one crate, `apps/sheets/native/xlsx-engine`: `packages/xlsx-wasm` compiles it to WASM, and the
Sheets engine tests load that build.

The desktop app supports both AI modes (2026-10-17). Outside harnesses: the app is a
bridge endpoint itself (kind `desktop`: socket or named pipe plus manifest, NDJSON
sessions, the app's IPC to the page bridge; `docs/spec/browser-bridge.md` → Desktop
endpoint), so `gladoffice live …` and the MCP live tools work unchanged; harness saves
still go through the CLI. In-app AI: remembered settings in the system keychain,
provider requests sent by Rust (no CORS) (`docs/spec/ai.md` → Desktop). All app commands are checked by the main
process's IPC gate (`apps/desktop/electron/gate.ts`, `commands.ts`). The page's CSP allows no outside host: AI
and PDF timestamp requests are sent by the app (`docs/spec/desktop-network.md`). A phone on the
same network can drive a slide show: the app serves the phone's page itself
(`docs/spec/phone-remote.md`).

The mobile app (2026-10-17, `docs/spec/mobile.md`) is the same crate and page for
Android (iOS is prepared, not built): the phone layout in the system WebView, the in-app
AI only (no bridge), keys encrypted with an Android Keystore key by a small Kotlin plugin
in `gen/android`, requests through the same `fetch_*` commands with Android's own
certificate checks. A capability per platform grants the mobile window only the keychain,
the requests and the document picker; the desktop-only plugins are not compiled there. Files open
through the WebView's file input and are saved through Android's document picker.

### 3.8 CLI and MCP

`packages/cli` is the npm package `gladoffice` (Node 22.12 or newer, no Electron): read, create,
edit, check, convert and render documents, plus an MCP server for outside agents. It calls the
same cores as the editors; sheets run in-process on the same `xlsx-wasm` engine as the browser.
What needs a browser's layout uses a local Chrome or Chromium and says so when there is none.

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
is not in the stores yet (§1). Specs: `docs/spec/browser-bridge.md`,
`docs/spec/agent-connector.md`.

### 3.13 Our own file formats

`.glad` (Design, Slides, Website & App, Video), `.gladdoc`, `.gladsheet`, `.gladaudio`,
`.gladsound` and `.gladmusic` are described for other programs in `docs/format/`, with a changelog;
`.gladimage` in `docs/spec/gladimage.md`. The rules they share (`packages/gladformat`): text that git
can compare and one canonical way to write a document; unknown fields are refused, except under
`extensions` (and in `.gladsound`, which keeps them); unknown names from growing lists are kept; a
newer minor version opens read-only, and a newer major version is refused. After Alpha only compatible changes are allowed.

### 3.14 Open in GladOffice from other sites

A website can hand a file to `gladoffice.com/open` with `postMessage` and gets the edited file back
on Save; the file never leaves the browser and the user agrees first. Opening a file from an
address (`?url=`) is in the code and switched off. Spec: `docs/spec/open-api.md`; the guide for such
sites: `docs/developers/open-in-gladoffice.md`.

## 4. Environment and checks

Commands, ports and the E2E setup are in `AGENTS.md`; machine quirks are at the end of
`TODO.md`. Setup: Node ≥22.15 (Vite, Vitest and Playwright run on Node), Bun ≥1.4,
Rust stable with the wasm32 target and wasm-bindgen-cli 0.2.114 for
`bun run build:wasm`. `bun run build:web` runs Vite with a 12 GiB heap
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
