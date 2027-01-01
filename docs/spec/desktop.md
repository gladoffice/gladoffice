<!-- SPDX-License-Identifier: Apache-2.0 -->

# Desktop app

The desktop app (`apps/desktop`, an Electron shell around the static web build, with the Rust
code behind a napi-rs addon) runs on **Linux, Windows and macOS**. The Alpha release ships
the web app only; the desktop app comes as an Alpha update (owner decision, 2026-12-10: Electron replaces Tauri; [desktop-electron.md](desktop-electron.md)
has the design, its processes, IPC gate and migration steps). It is the full variant:
everything a document needs to open, edit, convert and save works offline once the app is
installed. Related specs: [desktop-file-access.md](desktop-file-access.md),
[desktop-network.md](desktop-network.md), [desktop-atomic-save.md](desktop-atomic-save.md),
[desktop-verification.md](desktop-verification.md), [desktop-ci.md](desktop-ci.md),
[desktop-native-notices.md](desktop-native-notices.md), git folders (a folder's history in
git, Alpha) in [git-folder.md](git-folder.md), the shared core crate with the mobile
app (which stays on Tauri) in [mobile.md](mobile.md), and the connector sidecar in
[agent-connector.md](agent-connector.md#desktop-app).

## What the app carries

The app carries the web build (`dist/`, inside `app.asar`, served as `app://gladoffice/`)
made by `node scripts/app-web.mjs --desktop` (`apps/desktop/scripts/app-web.mjs`), the same
script the mobile app builds with:

| Part                                                                                                                               | Where it comes from                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| The shell, every editor and viewer, their WASM engines and PDF data                                                                | in the app                                                                    |
| The office converter (LibreOffice, `convert/`: Writer, Calc, Impress)                                                              | in the app; the build takes it from `GLADOFFICE_CONVERT_DIR`                  |
| OCR language data, all 21 languages (`pdf/tessdata/`)                                                                              | in the app                                                                    |
| Remove Background's model and the image editor's AI fill model, MI-GAN, and Smart Upscale & Enhance's, Real-ESRGAN (`cutout/`)     | in the app (AI fill only when the `inpaint` pack was there at build)          |
| The image editor's Colorize model (DDColor tiny, 135 MB) and Smart Denoise model (NAFNet, 59 MB)                                   | on first use, from `gladoffice.com/models/<sha>/`, checked, then kept         |
| The offline translation's engine and models (27 to 65 MB a pair of languages; [translate-offline.md](translate-offline.md), Files) | on first use, from `gladoffice.com/models/<sha>/`, checked, then kept         |
| Speech to text's Whisper models (base 70 MB, small 191 MB; [stt.md](stt.md), 3)                                                    | on first use, from `gladoffice.com/models/<sha>/`, checked, then kept         |
| Speech's model, its twelve voices and the G2P data (`tts/`)                                                                        | in the app (when the `tts` pack was there at build)                           |
| The onnxruntime-web runtime shared by those models and speech (`ort/`)                                                             | in the app                                                                    |
| Templates, their pictures, the image library                                                                                       | on use, from `tmpl0`, `img0`, `img1` and `img2.gladoffice.com`, as on the web |
| GladOffice fonts                                                                                                                   | on use, from `font0` and `font1.gladoffice.com`, as on the web                |

- **A release holds every pack** (decision 2026-12-23): after the app's web build,
  `desktop-release.yml` runs `node tools/check-web-build/packs.mjs dist`, the web release's pack
  check (architecture.md, Large files outside git), and packages nothing when a pinned pack is
  missing. No group is excepted: what the app does not carry (templates, pictures, fonts, 3D
  models, motion previews, scores, spelling dictionaries, Smart Denoise's model) is in its pinned
  offline list, which the same build writes, so a missing pack would leave it out of offline
  mode. Colorize has no pack yet. Tests: `the desktop release runs the deploy check on its own
build and stops at a missing pack` (`tools/tests/check-web-build-packs.test.mjs`), `the release
workflow builds Linux and Windows with electron-builder`
  (`apps/desktop/scripts/release-workflow.test.mjs`).
- **Bundled, not downloaded on first launch** (decided 2026-11-10 by size; speech and
  the AI fill model, added to the web build's heavy files on 2026-11-18 and 2026-11-20,
  come with the same build): the
  converter's packed pieces, the OCR data and Remove Background add about 175 MB to the
  embedded build and do not compress further in an installer; downloading them on first
  launch would need a second copy of the web build's loading and caching code for one
  saving in the installer. Measured sizes are in [Sizes](#sizes).
- **Two models on first use** (owner decision D4, 2026-12-10, for Colorize; Smart Denoise
  follows it; review, 2026-12-10). Each of the two (`APP_DOWNLOADS` in
  `@gladoffice/cutout/folder`) lives at a URL of its own content, `models/<SHA-256 of the
file, 16 hex>/`, in pieces of at most 20 MiB (`modelFiles` in
  `@gladoffice/heavy-files/files`); every web deploy writes it there, so the URL holds while the
  model is unchanged. The build's `cutout/<hash>/downloads.json` lists each piece's URL, size and
  SHA-256; the app carries that list (never the pieces: the app build,
  `GLADOFFICE_MODELS_URL`, `https://gladoffice.com/` unless the environment names another,
  writes no `models/`) and never reads a list from the site. The models worker fetches each
  piece from the site (`/models/*` answers with `Access-Control-Allow-Origin: *` and
  `Cross-Origin-Resource-Policy: cross-origin` for the isolated app page; the CSP's
  `connect-src` names the site), checks its size and SHA-256 before use (a mismatch fails with
  the failed line) and keeps it in Cache Storage (`gladoffice-models`), so the next session
  reads it from there and the first-use note, which checks that cache, shows only until then.
  The web app takes the same route from its own origin. The check whether a model is on the
  device is per file (`modelInApp` in `@gladoffice/cutout`): for these two the dialog shows the
  first-use note (the model alone; the runtime is in the app) and the download progress. The
  release checks that the site answers every URL an app build lists (`tools/check-app-models.mjs`,
  RELEASE.md, Desktop release). Acceptance: `the apps download the models they do not carry
from our own site` (`apps/desktop/scripts/app-web.test.mjs`), `a model downloaded on its own
sits at a URL of its content, each piece with its size and SHA-256`
  (`packages/heavy-files/tests/files.test.ts`), `a verified download checks each piece and keeps
it in Cache Storage for the next time` (`packages/heavy-files/tests/download.test.ts`), `in the
apps Colorize and Smart Denoise download their model from our site; the rest is in the app`
  (`packages/cutout/tests/client.test.ts`), `the desktop and mobile apps may fetch the models
they do not carry` (`apps/web/tests/static-headers.test.ts`), `the release check finds every
model piece the site does not answer at its size` (`tools/tests/check-app-models.test.mjs`),
  and, in the app itself under its CSP and cross-origin isolation, with a local stand-in for the
  site serving the pieces through the offline store, `smart denoise downloads its model from our
site in the app, checked and kept` (`e2e/desktop/denoise.spec.ts`).
- **The sites.** `app-web.mjs` sets `GLADOFFICE_TEMPLATES_URL`, `GLADOFFICE_IMAGES_URL`
  (`img0` to `img3` in order, as the deploy) and `GLADOFFICE_FONTS_URL` (`font0`, then
  `font1`) to our own sites unless
  the environment names others (a local test), so `dist` has no `templates/` and no
  `fonts/` folder. The build's `dist-tmpl`, `dist-img*` and `dist-font*` folders are not
  part of the app. The app's CSP is `BASE_CSP` with those sites added (`siteCsp`), sent on
  every `app://` response as the build's desktop headers (desktop-electron.md, Security
  model › Headers); the mobile app's Tauri configuration carries the same policy.
- **The content origin** ([architecture.md](architecture.md), Outside content; owner
  decision, 2026-11-24). The frames that show content the app did not write (e-mail
  bodies, previews, notebook outputs, embeds, Present, Run script preview, Preview
  original animation) load their page from a second scheme, `gladoffice-content`
  (`gladoffice-content://localhost`), an origin of its own. The pages and their headers come
  from the web build's `dist-usercontent/` (`desktop-headers.json`: each page's policy with
  its `sandbox`, isolation and CORP; the main process adds `frame-ancestors app://gladoffice`);
  the main process's `protocol.handle` serves them and nothing else, answering 404 for any
  other path (`apps/desktop/electron/serve.ts`; desktop-electron.md, Security model › Origins).
  The app's CSP frames that scheme (`frame-src` in `BASE_CSP`).
- **No service worker.** The desktop page registers none (`registerServiceWorker` returns
  for `app === 'desktop'`; the app scheme would need `allowServiceWorkers`, and every app
  file is on disk). A template, picture or font is then kept only in Chromium's HTTP cache
  (`<userData>/Cache`) until [Offline mode](#offline-mode) keeps it on disk.
- **The converter needs `SharedArrayBuffer`.** Every `app://` response carries
  `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy:
require-corp`, as `_headers` does on the web; the picture, template and font sites
  already send the CORS and CORP headers the web build needs under the same policy. The page
  is cross-origin isolated on every system (`crossOriginIsolated` is true, checked by the
  step 1 probe, desktop-electron.md), so `SharedArrayBuffer` and module workers work as on
  the web.
- **The converter package.** `GLADOFFICE_CONVERT_DIR` must be set for a desktop build: to
  the converter package (`convert/` with `manifest.json`), or to an empty value for a
  quick local build without it. Unset, the build stops, so a release never ships without
  the converter by accident. On the build machine the package is
  `../convert-release-2026-11-13/convert`; CI downloads it from the release asset pinned
  in `apps/desktop/converter.json` ([Release workflow](#release-workflow)).

## Offline mode

The desktop app can work with no network at all (owner decision, 2026-12-11, Alpha): every
file the app takes from our sites (`tmpl0`, `img0`–`img3`, `font0`, `font1` and
`gladoffice.com/models/`) is checked against a list pinned in the app and kept on disk.

- **The pinned list.** The desktop build (`node scripts/app-web.mjs --desktop`) writes
  `dist/desktop-offline.json` from the sites it built beside `dist` (`dist-tmpl`, `dist-img*`,
  `dist-font*`, each with the URL it is deployed at) and the models' `downloads.json`: every
  served file's URL but the spelling dictionaries' (desktop-electron.md, Linux dictionaries:
  Chromium keeps its own copy) and the font sites' zips (architecture.md, Stylesheets and
  downloads: a style prompt names them for other tools, and no code of the app fetches one),
  with its size and SHA-256 (`offlineList`, `apps/desktop/scripts/offline-list.mjs`).
  The list travels inside the app and is never read from a site. The asset packs are not the
  unit: the picture sites serve exactly their packs' files, but the font site adds each
  family's `font.css` and `.zip` and the template site serves built templates, translations
  and style data that no pack holds.
- **Kept on use, always.** In the main process the request guard sends every request for a
  pinned URL to the app's third scheme, `gladoffice-offline://<host>/<path>` (`offlineUrl`); its
  handler answers from `<userData>/offline/<sha256>` when the file is there, otherwise downloads
  it, checks its size and SHA-256 (a mismatch is discarded and fails the request), keeps it and
  answers. Answers carry the file's content type, `Access-Control-Allow-Origin: *`,
  `Cross-Origin-Resource-Policy: cross-origin` and byte ranges, as the sites do. The desktop CSP
  allows `gladoffice-offline:` wherever it names our sites. A URL the list does not name goes to
  the network as before. The editors' code does not change.
- **Download for offline use**, in Settings (desktop only), two choices with their sizes from the
  list: **Essentials** (everything but the large pictures in templates and the picture library: templates, translations, style data,
  the SVG library, music, search, 3D models, motion, fonts, the two on-use models, the drawings
  (SVG) in templates, pictures of at most 12 KB, which are as small as a thumbnail, and picture
  thumbnails; speech is in the app) and **Everything** (Essentials and every full-size picture).
  Thumbnails: the style pictures have theirs (architecture.md, Style pictures and thumbnails). The
  other large WebP pictures that templates use get one of at most 320 px a side from
  `node tools/offline-thumbs.mjs`, in `assets/img/offline-thumb/` of the picture pack, served as
  `thumb/<name>` by a picture site of their own, `img3`; a picture that only the picture library
  has gets none. They are 19,677 files and 228 MB more in Essentials (decision 2027-01-01). In a
  build that does not list the site (an earlier version, a local test), those pictures are
  missing offline until they were used once (`the offline thumbnails of img3 count in the sizes,
and a list without that site works as before`, `apps/desktop/electron/offline.test.ts`).
  Download shows progress and can be paused; downloading again resumes, as each kept file is
  skipped. Before it starts the app checks the free disk space against what is missing; a disk
  (or a user's quota) that fills up while it runs stops it with the same message instead of
  asking the sites for every file left. Files go
  one by one from the sites, six at a time, through a session of their own that reaches only the
  list's sites. A file that cannot be downloaded or does not match its pin is discarded and the
  count is shown. A stop says why in the page's own words (`settingsOfflineStopped`, and
  `settingsOfflineNoSpace` with the size missing); the main process answers codes
  (`no-space:<bytes>`), never text for the user. A page request for a file that a paused
  download was fetching downloads it again instead of failing.
  **Remove offline copy** deletes the kept files, only those named by their SHA-256 (64 hex
  digits), so nothing else in the folder goes (the switch stays); **Clear all data**
  ([Updates and storage](#updates-and-storage)) deletes them and turns the switch off.
- **Work fully offline (no network)**, a switch beside them, kept in
  `<userData>/offline/settings.json`: no request leaves the app (the guard cancels every http(s)
  and ws request that is not answered from disk), update checks included. Chromium's download of
  a spelling dictionary passes no request guard (seen with Electron 45.7.0, 2026-12-23), so while
  the switch is on its address names no site (`spellingNetwork`): a dictionary already in the
  profile still works, another waits for the network. A full-size picture
  that is not on disk is answered with its thumbnail when that is kept, scaled up by the page as
  any picture; otherwise the request fails and the editor shows its usual missing picture.
  The addon's own requests stop too (security review, 2026-12-11): the main process refuses
  `fetch_send` unless its URL is on this computer (a local model; desktop-network.md, Requests
  to this computer), and refuses `agent_start`, as a local agent's own traffic is outside the app. Both
  answer `offline`, and the AI panel says that Work fully offline is on (`problem_offline`,
  `acpProblem_offline`). A phone remote (phone-remote.md) and publishing a website
  (publish-site.md) are refused too. Turning the switch on
  stops the local agents and the phone remote already running. A local AI provider on this
  computer keeps working, as its requests go through `fetch_send`, not Chromium.
- **The start.** Only the switch (`settings.json`) is read before the window opens. The pinned
  list (about 80,000 URLs, 11 MB) is read without blocking, and a request for one of our sites
  that comes before it is read waits for it; the stale-file prune runs after the window opened, and
  every kept-file answer and download waits for it. Only files named by a SHA-256 count as
  kept, and a kept file whose size no longer matches its pin is dropped and fetched again
  when asked for. Every kept file's size is also checked one by one once the list is read, so
  one cut short (a crash, a full disk) counts as missing in Settings and Download takes it
  again. A changed byte that leaves the size alone is not looked for: Remove offline copy and a
  new download replace it.
- **The list off the main process.** A worker thread (`offline-worker.ts`, bundled as
  `out/offline-worker.cjs`) reads and parses the list, lists the offline folder, and hands the
  main process typed arrays alone (`offline-pins.ts`, transferred, not copied): the URLs sorted
  and back to back, each one's size, SHA-256 and tier, which files the folder keeps (one flag
  per content, so a file kept once serves every URL that has it) and the stale files' names.
  The main process finds a URL by binary search and makes no object or string per URL.
  Measured on the real list (81,522 URLs, 11 MB, headless Electron 45, 12th-gen i7 at load 15,
  2026-12-17): before, parsing and indexing held the main process for 0.9–1.1 s of CPU in one
  piece, and 1.6–1.8 s with every file kept; after, its longest busy stretch is 9–27 ms, and
  23–47 ms with every file kept. A list the worker
  cannot read counts as none: nothing is kept or pruned, and Remove offline copy has nothing to
  delete (only a development build runs without a list).
- **Downloads are streamed** to `<sha256>.part` and hashed on the way, never held in memory
  whole; the file is kept (renamed) only when its size and SHA-256 match.
- **A new version** pins a new list: files whose SHA-256 no longer appears are deleted at start
  (`staleFiles`), and the next download takes only what is missing.
- **Agents.** The desktop app has no agent connector yet ([Agent connector](#agent-connector),
  Beta), and offline mode is no editor op, so there is nothing for the CLI or MCP to offer; the
  connector exposes the offline status read-only when it comes.

Acceptance: (`apps/desktop/electron/offline.test.ts`) `a pinned URL maps to its file by content
and an unpinned one goes to the network`, `a tampered file is discarded and never kept` (as
long as its pin, so only the SHA-256 refuses it),
`Essentials leaves out only full-size pictures`, `a drawing and a picture as small as a thumbnail
are in Essentials themselves`, `a download skips kept files and stops when
paused`, `files no longer pinned are stale`, `without network a missing picture is answered
with its kept thumbnail`, `Remove offline copy deletes only files named by a SHA-256`, `a kept
file cut short is fetched again`, `a request for a file a paused download was fetching still
gets it`, `a download takes a kept file cut short again`, `a disk that fills up stops the
download and says how much is missing`, `the list is taken without blocking and the start waits
only for the switch`;
(`apps/desktop/electron/offline-pins.test.ts`) `a worker thread reads the list and the main
process gets only byte arrays`, `a list the worker cannot read is refused`, `every pinned URL
is found by binary search and no other`;
(`apps/desktop/electron/policy.test.ts`) `Work fully offline: no request leaves the app, update
checks included`; (`apps/desktop/electron/spell.test.ts`) `with no network a dictionary is asked
for at no site, by any session`; (`apps/web/tests/components/offline-settings.test.ts`) `a stopped download says why in the
page's words`, `each choice shows what is kept of its size and downloads its own tier`, `a
running download shows its progress and Pause, and no second download starts`, `the no-network
switch shows the kept state, is sent as it changes and stops downloads`, `Remove offline copy
shows only when files are kept, and asks the main process`; (`apps/desktop/electron/agent-guard.test.ts`) `with no network an
AI request is refused, except to this computer`, `with no network no local agent starts`;
(`apps/web` AI panel) `the offline refusals have their own problem text`;
(`apps/desktop/scripts/offline-list.test.mjs`) `the offline list pins
every served file of the sites and the models with size and SHA-256`; end to end
(`e2e/desktop/offline.spec.ts`) `after a download a font, a template picture and an SVG load
with the network switched off`, `started with the network switched off, the app asks no site for
anything, a spelling dictionary included`.

## Larger AI models

The desktop app offers, for some tools, a larger model than the one every build has (decision
2026-12-31). The web and mobile apps never do. Size budget of this shared part: 250 source lines
without tests and strings; it took about 320, a third of them the line's component.

- **The catalogue** is `LARGER_MODELS` (`@gladoffice/cutout/larger`): each model's files and the free
  memory below which it is neither offered nor run. Each runs on the app's own ONNX Runtime, on the
  processor (`onnx.keep` in the caps; Intel Macs and apps up to dev.9 lack it). The files are the
  `larger` pack, `packages/cutout/larger/` (not in git). Every web deploy serves them at
  `models/<sha>/larger/<name>` and every build lists their pieces in `downloads.json` like the other
  models downloaded on their own (What the app carries). A build without a file does not offer its
  model.
- **The offer.** The tool shows one line with the size, **Download** and **Not now**
  (`LargerModel.svelte`). Nothing is downloaded before Download is pressed. Not now is kept
  (`gladoffice.larger-model.<id>`) and hides the line for good; Settings › Offline use lists every model
  this computer can run or holds, with **Download** or **Remove**.
- **The download** comes from our own site, one piece of at most 20 MiB after another, with progress and
  Cancel. Each piece is checked against the size and SHA-256 in the app's own list and kept in Cache
  Storage (`gladoffice-models`), so a download that was cancelled or failed goes on from the last whole
  piece. Pieces of an earlier version are deleted first. A full disk is a failed download.
- **Not in Download for offline use.** The pinned list leaves out names under `larger/`, so Essentials and
  Everything do not grow and a larger model is kept once, in Cache Storage. Work fully offline
  refuses its download; a downloaded one runs offline.
- **This computer.** Free memory is asked of the compute process each time (`native_memory`, answered
  in GB without the addon; on macOS half of the installed memory, since its free figure leaves out
  what it can reclaim). No answer counts as none.
- **The choice.** `withLarger` runs the larger model when it is here and fits, else the standard one. A
  downloaded model that does not fit now, or that fails, leaves the work to the standard one; the
  user is told once a visit (a toast), and a failed one is not tried again in that visit.

No model is taken whose training data is for non-commercial research only (decision 2026-12-31). Every
larger picture model looked at is of that kind, so Smart Upscale & Enhance, Remove background and AI fill keep the
standard model.

Acceptance: (`packages/cutout/tests/larger.test.ts`) `a larger model is offered in the desktop app
only, with the app's own runtime and enough free memory`, `every model of the catalogue is offered from
a build that lists its files`, `a download checks and keeps each piece,
goes on where it stopped and drops an earlier version`, `a download the disk has no room for fails`,
`a removed model is offered again, and other models stay`, `the standard model does the work when the
larger one is absent, unfit or fails, and says so once`;
(`apps/desktop/electron/compute.test.ts`) `says how much memory is free, without the addon`; the offline list's test (Offline mode) leaves a larger model out.

## Video and sound

The app ships Electron's default build, whose Chromium decodes H.264 and AAC in `<video>`
and WebCodecs on every system and encodes H.264 itself, Linux included (step 1 probe,
desktop-electron.md, Video codecs). So an H.264 clip imports and plays everywhere, and MP4
export takes the same route as in Chrome (design-animation.md, Encoding): Chromium's
encoders through WebCodecs, with the bundled fdk-aac-free AAC path where Chromium has no
AAC encoder (Linux). No GStreamer, no install advice and no OpenH264 download: the Tauri
app's Linux media notices, its `.deb` Recommends, the AppImage's GStreamer plugins and
OpenH264 from Cisco were deleted in step 9 (desktop-electron.md, What gets deleted).

- **A clip's sound that cannot be decoded is named** in the export notice ("Some sounds
  could not be read and are left out: …"; video.md, 4), not dropped silently: a clip whose
  container has a sound track that the browser cannot decode is listed, a clip without
  sound is not. A clip's data URL with media type parameters (`data:video/mp4;codecs=avc1;…`,
  also a quoted list with a comma, `codecs="avc1,mp4a.40.2"`, and escaped quotes; RFC 2397,
  one parser for the app, `parseDataUrl` in `@gladoffice/platform/base64`, which `blobOf`
  and the sound decoders' `dataUrlBytes` use) is decoded in the page, never fetched (the app's Content-Security-Policy refuses a fetch of
  a `data:` URL; `blobOf`).

Acceptance: (`e2e/desktop/probe.spec.ts`) the probe's codec checks (desktop-electron.md,
Step 1 probe); `the note an MP4 that became WebM gets, on either route` (`encoder.test.ts`);
(`packages/platform/tests/base64.test.ts`) `parseDataUrl reads RFC 2397 with quoted values
and escapes`, `blobOf decodes a data URL with media type parameters, never fetching it`;
(`packages/artboard`) `a browser keeps its wording when MP4 falls back to WebM`,
`a size or frame rate the H.264 encoder refuses is not a missing H.264 encoder`,
`a video that could not be read says Could not import, not that it cannot be played`,
`names a clip whose sound track cannot be decoded, not a clip without sound`,
`a clip with media type parameters is read for its sound track`,
`an MP4 refused only at its size or frame rate says so, without install advice`,
`a picture track whose codec has no name is there, as unknown`, `the codecs and the sound
track are read without the length` (`media/probe.test.ts`); (`packages/viewer-video`)
`the recorder tells Opus sound when the part ends with the video`; (`apps/web/tests/convert-runner.test.ts`)
`an MP4 written as WebM is named .webm and keeps its notice`.

## Web-only features

The desktop app runs the same page as the web build and turns the web build's install and
offline machinery off at run time, on `platform.app === 'desktop'` (owner decision,
2026-11-10: runtime checks, no separate build). Audited 2026-11-10:

| Web feature                                                                                                   | In the desktop app                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Service worker, its "Update ready · Reload" and offline-cache notices                                         | not registered (`registerServiceWorker`)                                                                                                                                                               |
| Idle prefetch of editors, Home's prefetch of recent editors, an opened editor's likely parts                  | none: every file is on disk (`prefetch.ts`)                                                                                                                                                            |
| An opening editor's download progress ("Downloading … 40 %")                                                  | none (`downloadEditor` returns at once)                                                                                                                                                                |
| Install dialog, its palette entry, the Home install hint, the install prompt                                  | none (`watchInstall`, `installEntry`, `installHintVisible`); the top bar's Download & storage button and the palette offer **Updates & storage** instead ([Updates and storage](#updates-and-storage)) |
| Web app · full download and its resume                                                                        | never starts (`resumesFullDownload`)                                                                                                                                                                   |
| Safari's 7-day notice on recovery copies                                                                      | none (`copiesExpire`)                                                                                                                                                                                  |
| First-use download notices and progress: speech, Remove Background, AI fill, Smart Upscale & Enhance, PDF OCR | none: the files are on disk (`filesInApp`, `@gladoffice/heavy-files/in-app`); speech is `ready`, so the agent's `tts` op is never refused for a download                                               |

The Docs and Sheets editors' old `-webkit-app-region` rules (from an Electron frame) are
gone: the editors run in frames under the shell's bar, which alone drags the window
([Window frame](#window-frame)). Acceptance: `the desktop app shows none of the web-only
install and offline features` (`apps/web/tests/components/desktop-web-only.test.ts`);
for the heavy files' notices, the tests named in tts.md (6), editors/design-slide-tools.md
(Remove Background), image-editor.md (AI mode) and editors/pdf.md (OCR).

## Native integration

All of this already exists and is unchanged by the Alpha work:

- **Open and save** through the native dialogs, saving in place with atomic writes, and
  only on paths the user granted ([desktop-file-access.md](desktop-file-access.md),
  [desktop-atomic-save.md](desktop-atomic-save.md)); the dialogs start in a sensible
  folder ([Dialog start folder](#dialog-start-folder)).
- **Git folders** (Alpha, owner decision, 2026-12-01; [git-folder.md](git-folder.md)): a
  folder the user turns history on for is one git repository (gitoxide, in the app); saves
  there are versions (a package folder's as its files), and Version history reads the
  folder's history; Alpha never replaces a file for it. macOS shows the document folders as single documents (`mac.extendInfo` in `electron-builder.json`).
- **One instance.** A second launch hands its files to the running window
  (`app.requestSingleInstanceLock()` and `second-instance` in `electron/main.ts`) and exits. So the same-file lock (shell.md, Same file in
  several windows) is always granted here: a file already open switches to its tab.
- **Opening a file from the system.** Launch arguments (Linux, Windows: a double-click,
  Open with, or a path typed after `gladoffice`) and the macOS open event go through
  `openable_paths` / `openable_files` (`native/core/src/launch_files.rs`) and arrive as
  `open-files`, whether the app was running (the single instance's handler) or started for
  them (queued until the page asks, `get_launch_files`). Each entry is `{ path, folder }`:
  an existing file, or a document folder (a folder named `*.glad`, `*.gladdoc`,
  `*.gladsheet` or `*.gladaudio`, any case, holding a `mimetype` file as every folder form does, the path
  without a trailing separator), which is granted as a folder and opens as the package
  folder it is (gladdoc.md, Folder form), as from File › Open folder…. Any other folder
  (one so named without a `mimetype` file too), a missing path and an option (`-…`) are
  dropped. The page opens the entries one at a time, as dropped folders: one that cannot
  open says why and the others still open.
- **The Linux app id** is `com.gladoffice.GladOffice` (owner decision, 2026-12-15), reverse-DNS
  as Flatpak names apps, because GNOME 50.0 and 50.1 grant the global shortcuts portal's
  shortcuts (the quick bar's, below) only to such ids. It is the packaged app's `desktopName`
  (`scripts/package.mjs`, `LINUX_APP_ID`), so it names the installed desktop file
  (`/usr/share/applications/com.gladoffice.GladOffice.desktop`, and the AppImage's), its
  `StartupWMClass`, the window's Wayland `app_id` and X11 `WM_CLASS` (Electron derives both
  from `desktopName`), the MIME definitions (`com.gladoffice.GladOffice.xml`) and the file
  manager menus (below). The command and the icon stay `gladoffice`, the app's data folder
  `~/.config/GladOffice`, and macOS, Windows and the keychain keep `com.gladoffice.app`. No
  package with the earlier id (`gladoffice.desktop`) was released, so nothing migrates
  (default applications a user chose for that id on a development build are not carried over).
- **File associations** (format audit A7; owner answer 6 in git-folder.md) for every
  format the shell opens (`fileAssociations` in `apps/desktop/electron-builder.json`, which
  `scripts/package.mjs` turns into each system's form: Word, Excel, PowerPoint, OpenDocument,
  RTF, CSV/TSV, PDF, `.glad`, `.gladdoc`, `.gladsheet`, `.gladaudio`, Markdown, text,
  `.gladmusic`, MusicXML, MIDI, ABC), in two groups:
  - **GladOffice's own formats** (`.glad`, `.gladdoc`, `.gladsheet`, `.gladaudio`,
    `.gladmusic`) are GladOffice's: `rank: "Owner"`; the four package formats also name their
    exported types (`contentTypes`, which macOS reads in place of the extension), two each,
    declared in `mac.extendInfo`: the folder form (`com.gladoffice.glad`, `…gladdoc`,
    `…gladsheet`, `…gladaudio`, packages) and the ZIP form (`com.gladoffice.glad.zip`,
    `…gladdoc.zip`, `…gladsheet.zip`, `…gladaudio.zip`, conforming to `public.zip-archive` and `public.data`, same extension
    and MIME type), so on macOS a double-click opens either form. Their MIME types (each format's `mimetype` entry, or for `.gladmusic`
    `application/vnd.gladoffice.music+json`) are defined in
    `com.gladoffice.GladOffice.xml`, which the `.deb` installs (never electron-builder's own MIME file,
    which would redefine every associated type): the ZIP forms by their
    `mimetype` entry at offset 30 and their glob, `.gladmusic` by its glob as JSON.
  - **Every other format** registers GladOffice as a program that can open it, never in
    place of the program that has it: `rank: "Alternate"` on macOS; on Windows the NSIS
    installer's hook (`apps/desktop/windows/file-associations.nsh`, `nsis.include`: its
    `customInit`, `customInstall` and `customUnInstall` macros) puts back the extension's
    earlier default class that electron-builder's `APP_ASSOCIATE` replaced (or removes the default it wrote when there was
    none, so the machine-wide default, such as Office's, applies again) and lists
    GladOffice's class under the extension's `OpenWithProgids`. The class (ProgID) is the
    association's `name`, and every name says GladOffice (`Word document (GladOffice)`,
    `GladOffice text document`): the installer writes and on uninstall deletes the class key of that
    name, so a plain name such as `Markdown` could be another editor's class (retro review,
    2026-12-02). Before `APP_ASSOCIATE`, for every format GladOffice's own included, an
    earlier install (an update in place) that left GladOffice's class as the default gets
    the default it kept put back first, never GladOffice's own class, so the original
    default is the one kept again. Before `APP_UNASSOCIATE`, for every format GladOffice's
    own included, a default another program set after the install is kept as the one to put
    back (it never rolls back to the default at install time); a default the user set to
    GladOffice gives way to the one kept at install. Uninstalling removes GladOffice's
    `OpenWithProgids` entry, the kept `<class>_backup` value, an empty default or one naming
    GladOffice's removed class, and an `OpenWithProgids` key or extension key left empty, for
    the other formats and for GladOffice's own. Empty means no value and no subkey: NSIS's
    `DeleteRegKey /ifempty` looks at subkeys alone, and until 2026-12-23 it took other
    programs' defaults and Open with entries along (`GLADOFFICE_DELETE_EMPTY`). Linux has no rank: the desktop file
    lists every MIME type and the desktop environment keeps the user's defaults.
    `com.gladoffice.GladOffice.xml` holds GladOffice's own types, with one exception (owner
    decision, 2026-12-16): it also defines MusicXML's two registered types,
    `application/vnd.recordare.musicxml+xml` (`*.musicxml`, an XML file) and
    `application/vnd.recordare.musicxml` (`*.mxl`, a ZIP file), by glob and superclass only.
    Distributions' shared-MIME databases up to at least shared-mime-info 2.4 define neither, so
    without them a file manager knows no type for a score and never offers GladOffice in Open
    With. The definitions use the registered names a newer database would use, so they merge
    with its own; they set no default application, so GladOffice is only offered. The
    Store package declares every type (MSIX, below); Windows asks the user before it
    changes a default for a packaged app.

  The `.deb` installs them with the desktop file and the MIME definitions; the NSIS
  installer writes them to the user's registry (`perMachine: false`, no
  administrator rights). An AppImage registers nothing by itself: the system's AppImage
  integration tool, if any, does that. Windows and Linux have no bundles: a document
  folder opens from the app, or when its path is given on the command line.

## Quick bar and file manager menus

Owner decision, 2026-12-15 (Alpha; Beta is not acceptable): the desktop app has a **quick bar**
and entries in the file managers' menus, on Linux, Windows and macOS. Both convert with the
code Batch convert uses, the shared conversion table and its runner
([conversions.md](conversions.md), 10.1 and 10.3), so a file comes out as Batch convert, an
editor's Save As or Export would write it, in the formats `gladoffice convert` names by
category. The CLI and MCP already convert (`convert`; conversions.md, Batch convert in the CLI
and MCP): nothing new reaches them and the parity guard is unchanged. Nothing leaves the
computer.

### The quick bar

- **The window.** A small window (640 × 400 px, no frame, always on top, not in the taskbar),
  centred on the display under the pointer, that follows the app's theme and language (read
  again each time it shows). Keyboard first: the field has the focus; ↑ and ↓ move through
  the list, Enter runs the highlighted entry, Esc closes the bar (while a conversion runs, Esc
  cancels it first); an input method's Enter and Esc do neither (`Enter and Escape of an input
method run nothing and close nothing`). The field is a combobox over a listbox of options
  (`aria-activedescendant`); progress and results are announced in a polite live region.
- **Opening it.**
  - The **shortcut** (below), from anywhere while GladOffice runs; pressed again while the bar
    has the focus, it closes the bar, except while a conversion runs (`the shortcut pressed
again closes an idle bar`).
  - **`gladoffice --quickbar [file…]`**: the file manager menus, the Linux launcher's Quick bar
    action, or a system shortcut the user binds to it. If GladOffice is not running, it starts
    with the quick bar alone; the main window opens when an entry needs it (Open, a recent
    file), and closing the bar then quits the app. Files given within 2 s of the last ones are
    added to the list (Explorer starts the app once per selected file); later ones replace it.
    On Unix, the system follows folder links before resolving parent segments
    (`a quick bar launch follows a folder link before resolving ..`).
    A running conversion keeps its files; the bar shows the new list once it is done.
  - A file **dropped** on the bar or **pasted** into it (Ctrl/⌘V) is added the same way;
    **Choose files…** asks with the system's picker.
- **Entries**, ranked by the shared search ranking (`rank`, `@gladoffice/i18n/search-rank`;
  command-search.md, Ranking), at most 8. Each is found by its words in the interface language
  and by its extensions, so "pdf to docx" works in every language; JPG, WebP and AVIF from
  pictures also answer to compress, smaller and shrink.
  - **With files**: **Convert to {format}** for every target the listed files reach (Batch
    convert's One format for all: `targetsOf`; a file that cannot be written in it is skipped
    with its reason), the type's most useful target first (`startTarget`, conversions.md,
    10.2), named as Save as type names it; then **Open in GladOffice** and **Choose other
    files…**.
  - **Without files**: once something is typed, **{FROM} to {TO}…** for every format the table
    opens and each real target it reaches (pictures as one source: **Pictures to {TO}…**);
    choosing one asks for the files with the system's picker, filtered to that source, and
    converts them. Then the **recent files** (Home's list, newest first; the five newest with an
    empty field), which open in the main window, **Open a file…** and **Open GladOffice**.
- **Converting** runs in the quick bar's own page, one file after another, each through
  `convertFiles` (conversions.md, 10.3) with the editors' defaults (what a Save As with
  `agent: true` takes). The bar says "Converting {current} of {total}…" and offers Cancel.
- **Results.** Each converted file is written **beside its source**, named as Batch convert
  names it, never over another file (`report (2).pdf`, …). A folder that refuses the write
  (read-only, no permission) and a file without a path (pasted picture data) put it in the
  Downloads folder; a paste that mixes the two keeps the files with a path. A file that cannot
  be read or written is listed with its reason and the others go on. Each result is listed with **Open** (in the main window, as a launch file)
  and **Show in folder** (the system's file manager, the file selected); a file that could
  not be converted is listed with its reason, and the editors' notes as Batch convert lists
  them. The focus moves to the first Open.
- **What the page sees.** The main process keeps the paths of the files given to the bar and of
  the results it wrote; the bar's page knows their names and sizes, reads a given file's bytes
  and hands a result's bytes back through its own channel (desktop-electron.md, The quick bar
  window). It grants the main window nothing: Open hands the path over as a launch file does.

### The shortcut

- **Ctrl+Alt+Space** on Windows and Linux, **⌃⌥⌘Space** on macOS, **on** by default. Why
  these: Alt+Space opens the window menu on Windows and most Linux desktops (and PowerToys
  Run); Ctrl+Space and Ctrl+Shift+Space switch input methods (IBus, fcitx, the Windows IMEs)
  and complete code in editors; on macOS ⌘Space is Spotlight, ⌥⌘Space the Finder search
  window, ⌃Space and ⌃⌥Space switch input sources and ⌃⌘Space opens Emoji & Symbols.
  Ctrl+Alt+Space and ⌃⌥⌘Space are taken by none of the three systems or their input methods
  by default. Where Ctrl+Alt is AltGr and AltGr+Space types a character (a no-break space in a
  few layouts), the user changes the shortcut or turns it off.
- **Settings › Quick bar** (desktop app only): **Open the quick bar with a shortcut** (on or
  off), the shortcut, changed by pressing the new keys in its field (Ctrl, Alt or ⌘, Shift
  optional, with a letter, a digit, Space or F1–F12; Esc leaves it as it was), and **Reset**.
  When the system refuses the shortcut (another program holds it, or a Wayland desktop
  without the global shortcuts portal), the section says "Another program uses this shortcut,
  or the system does not allow it. Choose another one." The main process keeps the setting in
  `quickbar.json` in the app's data folder and registers it at start.
- **Wayland.** The main process turns on Chromium's `GlobalShortcutsPortal`, so GNOME 48 and
  later and KDE Plasma 6 ask the user once to allow the shortcut. Elsewhere on Wayland it
  cannot be registered (the setting says so); `gladoffice --quickbar` bound as a system
  shortcut works there. Wayland leaves keeping the bar on top and giving it the focus to the
  compositor. GNOME 50.0 and 50.1 refuse the portal's shortcuts for an app whose id is not
  reverse-DNS, so the Linux app id is `com.gladoffice.GladOffice` (The Linux app id, above).
- The shortcut lives as long as the app runs; starting GladOffice at sign-in or keeping it in
  the tray is not part of Alpha (TODO.md).

### File manager menus

Each entry starts `gladoffice --quickbar <file…>` (Convert) or `gladoffice <file…>` (Open).

- **The menus' words** are keys of the Settings dictionaries (`apps/web/src/settings/locales`,
  translated with the rest of the interface; zh-TW generated from zh): **Open with
  GladOffice** `quickbarMenuOpen`, **Convert with GladOffice…** `quickbarMenuConvert`, Nemo's
  tooltip `quickbarMenuConvertNote` and the launcher's **Quick bar** `settingsQuickBar`. The
  submenu's own name is the brand, **GladOffice**, in every language. `scripts/package.mjs`
  reads the 21 dictionaries when it builds a package (`MENU_LOCALES` names each language's
  system locales) and writes them into each system's form:
  - **Linux** (the service menu, the Nemo action and the launcher's desktop action): `Name=`
    (and Nemo's `Comment=`) in English, then `Name[<locale>]=` for each language whose word is
    not the English one; the desktop entry rule matches `ll_CC`, then `ll`, so `de` serves
    `de_AT`, `zh_CN` and `zh_SG` take Simplified Chinese, `zh_TW` and `zh_HK` Traditional,
    and `pt` (Brazilian, docs/spec/i18n.md) every Portuguese locale. Plasma, Nemo and the
    launchers pick the user's language when they show the menu.
  - **Windows** (NSIS installer): the installer writes the words of the user's display
    language at install time (`GetUserDefaultUILanguage`: the primary language, and the full
    id for Traditional Chinese, `0x0404`, `0x0C04`, `0x1404`), English for a language without
    a dictionary. `package.mjs` puts the words into a copy of `windows/file-associations.nsh`
    (the `GLADOFFICE_MENU_WORDS` macro, UTF-8 with a byte order mark) that the build includes.
    A user who changes the display language later sees the old words until the next install
    or update; a resource DLL with indirect `MUIVerb` strings (`@file,-id`) would follow the
    language live, and is not worth a native resource build for two menu entries.
  - A language whose dictionary still holds the English word gets the English word, so Dot's
    next package fills the menus without a code change.

| System                        | What the user sees on a file                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Where it comes from                                                                                                                                                                                                              |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows (NSIS installer)      | **GladOffice ›** with **Open with GladOffice** and **Convert with GladOffice…**; on Windows 11 under Show more options                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | the installer's registry hive (the user's or the machine's), `Software\Classes\SystemFileAssociations\.<ext>\shell\GladOffice` (`MUIVerb`, `SubCommands`, `shell\open`, `shell\convert`), removed on uninstall, not on an update |
| Windows (Store package)       | Open with only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | a packaged app's Explorer menu needs a COM handler (`desktop4:FileExplorerContextMenus`): later                                                                                                                                  |
| Linux, KDE Dolphin (`.deb`)   | **GladOffice ›** with **Convert with GladOffice…** and **Open with GladOffice**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `/usr/share/kio/servicemenus/com.gladoffice.GladOffice.desktop`, a service menu (`X-KDE-Submenu`)                                                                                                                                |
| Linux, Cinnamon Nemo (`.deb`) | **Convert with GladOffice…**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `/usr/share/nemo/actions/com.gladoffice.GladOffice.nemo_action`                                                                                                                                                                  |
| Linux, GNOME Files (Nautilus) | Open With › GladOffice; no Convert entry: Nautilus takes menu entries only from its Python extension package, not installed by default                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | the desktop file's MIME types                                                                                                                                                                                                    |
| Linux, Xfce Thunar            | Open With › GladOffice; Convert only as the user's own custom action (`gladoffice --quickbar %F`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | the desktop file's MIME types                                                                                                                                                                                                    |
| Linux, every desktop          | the launcher's right-click menu: **Quick bar**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | the desktop file's action (`Actions=quickbar`)                                                                                                                                                                                   |
| Linux AppImage                | the launcher's Quick bar once an AppImage integration tool (AppImageLauncher, Gear Lever) installs its desktop file; no file manager entries. The AppImage puts no `gladoffice` on the PATH, so its action runs `AppRun --quickbar`, as its main entry runs `AppRun %U` (`appImage.desktop` in `electron-builder.json`; electron-builder's AppImage target always appends `%U`, so that is its one field code and the app reads the `file:` URIs it brings: desktop-electron.md, Launches); whether a tool that rewrites the main entry's `AppRun` to the AppImage's path rewrites the action's too is still to be checked by hand (TODO.md) | the AppImage's desktop file (an AppImage installs no system files)                                                                                                                                                               |
| macOS                         | Open With › GladOffice; no Convert entry in Alpha                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | a Finder Quick Action needs an app extension or a Services provider (`NSServices` and a native `servicesProvider`), which Electron does not offer (below)                                                                        |

- **Which files.** Every format GladOffice is associated with (File associations, above) and
  every format the conversion table's picture, sound, video and e-book kinds open
  (`menuExtensions`, `scripts/package.mjs`): Windows and Nemo by extension, Dolphin by MIME type
  (the associations' types and `image/*`, `audio/*`, `video/*`, `application/epub+zip`).
  Code, text and data files not associated (`.js`, `.json`, …) get no entry.
- **macOS, once its signing exists**: an Action extension (`com.apple.services`, a few lines of
  Swift signed with the app) that runs `open -b com.gladoffice.app --args --quickbar <file>`,
  so Finder shows Quick Actions › Convert with GladOffice. Until then the shortcut and Open
  With are the ways in.

Acceptance (`apps/desktop/electron/quickbar.test.ts`): `a quick bar launch names only existing
files`, `files given within two seconds are added, later ones replace them`, `the shortcut is
on by default with a default that suits each system`, `a broken setting gives the default and
an invalid shortcut is never stored`, `a result never replaces a file and goes to Downloads when
its folder refuses it`, `the quick bar's calls are checked`, `answers only the bar's own web
contents, its top frame, at the app's origin`;
(`apps/web/tests/quickbar-entries.test.ts`) `with files the bar offers every target they reach,
the most useful first`, `pdf to docx finds the PDF to DOCX conversion in any language`,
`compress image finds the lossy picture targets`, `without a query the bar shows the five newest
recent files and Open a file`, `a pressed key combination becomes a shortcut only with Ctrl,
Alt or Command`; (`apps/web/tests/components/quickbar.test.ts`) `the quick bar converts its file
and lists the result with Open and Show in folder`, `Esc cancels a running conversion, then
closes the bar`; (`apps/desktop/scripts/file-associations.test.mjs`) `the Windows menu offers
Open and Convert for every menu format and the uninstall removes it`, `the Linux menus cover the
same formats and start the quick bar`, `the Linux menus carry each language's words, English
where a dictionary has none`, `the Windows menu words follow the user's display language,
English for one without a dictionary`, `every interface language has its system locales for the
menus`; (`apps/desktop/scripts/electron-builder.test.mjs`) `the
Linux app id is reverse-DNS and names the desktop file and the window class`, `the AppImage
launcher action runs the AppImage, which puts nothing on the PATH`, `each Linux desktop file has
one field code: the .deb takes paths, the AppImage URIs`, `the launcher's Quick bar action
carries each language's name`;
(`apps/desktop/scripts/verify-deb.test.mjs`) `deb inspection rejects a launcher not named by the
app id`, `deb inspection rejects a window class other than the app id`; (Electron E2E,
`e2e/desktop/quickbar.spec.ts`, headless) `a quick bar launch converts matrix.docx beside its
source and lists Open and Show in folder`, the same for `pic.png` (to WebP): the bar alone at
start, the result file beside the source, Show in folder naming it, Open bringing the main
window with its tab.

## Dialog start folder

Owner decision, 2026-12-03 (Alpha). The open and save dialogs (`pick_open_files`,
`pick_save_file`; [desktop-file-access.md](desktop-file-access.md)) start in a folder the
app chooses, not in whatever the system falls back to (on Linux GTK often the process's
working folder, which for an AppImage is a mount point). The first of these that exists:

1. **Save As of a document that already has a file**: that file's folder. The platform
   passes the file's path as `currentPath` (`files.path`; the desktop handle's path, known
   for a file picked or launched in this session and for a tab restored from the last one;
   a file reopened from Recent after a restart has none, so its Save As starts in the last
   folder: recalling its handle there would let other path checks reach a network share
   on opening). A Save As that writes a copy
   under an id of its own (another format of a picture, a sound or a song; an export
   format) names the tab's file with `startFrom`, so it starts beside it too. A document
   with no file, a plain Save that has to ask, an export and the open dialog pass none.
   The app looks at the page's path only when its text alone shows a local absolute path
   (Windows: `X:\…`; never a UNC path such as `\\server\share` or `//server`, a `\\?\` or
   `\\.\` device path or a drive-relative one; elsewhere `/…` but not `//…`) and it is a
   path the user already opened or saved with the app, granted exactly as written
   ([desktop-file-access.md](desktop-file-access.md)): asking whether a network path
   exists can contact its server before the dialog shows. Any other hint is skipped, with
   no file system call. A package folder the user opened counts as granted itself; a file
   inside it is no exact grant, so its Save As starts in the last folder. A drive letter
   mapped to a network share cannot be told from a local one by its text: such a path
   passes when the user opened or saved it there, and that is accepted (owner decision,
   2026-12-03): the hint is only used for a path the user already opened or saved, so the
   share was already contacted by the user's own action. The suggested file name reaches the
   dialog only as a plain name (no folder separator, not `.` or `..`); any other is
   dropped, since the dialogs look the name up beside the start folder.
2. **The last folder** the user saved into or opened from in this app. The app keeps it as
   `last-folder.json` (`{ "folder": "<path>" }`) in its config folder and replaces it after
   every dialog that picked something (the folder of the first file picked). A folder that
   no longer exists is skipped, and so is a missing or unreadable `last-folder.json`. The
   file is read only when the current file's folder failed (a roaming config folder can be
   slow).
3. **The system's Documents folder**; the home folder where the system has none. Each is
   looked up only when every folder before it failed (a Documents folder redirected to a
   network share can take long to resolve).

A folder whose name is not Unicode is skipped (the Linux dialog cannot start in it). On
macOS, whose save panel adds the suggested name to the start folder when the folder holds a
folder of that name, such a start is left to the system rather than one level too deep.
`last-folder.json` is readable by its user only (Unix mode 0600 from its creation).
When none of them exists the dialog is left to the system. A dialog that is cancelled
changes nothing, the app creates no folder for this (no `GladOffice` folder in Documents),
and the folder picker (`pick_folder`) starts this way only when the page names a document:
Version history › Keep history in a folder… passes the document's path (a file's, or a
document folder's) as `currentPath`, so the dialog starts in the folder that holds the
document ([git-folder.md](git-folder.md), Turning it on; the path counts when it, or the
folder holding it, was granted: a document folder saved into a picked folder), else in the last folder,
Documents or home, and a folder picked there does not become the last folder; without a path
(a document folder's Save As) the start is left to the system as before (desktop trial
build, 2026-12-09). The page's path is only a hint for
where the dialog starts: it grants nothing, and a relative one is ignored. The web app
and the mobile app are unchanged (a browser chooses its own start folder and takes no
`currentPath`; the mobile app has no native dialog). **Clear all data** deletes
`last-folder.json`, and reports an error when it cannot (one already gone counts as
deleted).

Acceptance. Native (`cargo test`, `native/core/src/start_folder.rs`):
`the_current_files_folder_comes_first`, `the_last_folder_comes_next`,
`a_folder_that_is_gone_is_skipped`, `a_relative_current_path_is_ignored`,
`documents_then_home_come_last`, `nothing_found_leaves_the_choice_to_the_system`,
`the_last_folder_is_kept_and_read_back`,
`a_missing_or_broken_last_folder_file_reads_as_none`,
`only_a_local_absolute_hint_is_looked_at`, `a_hint_that_is_not_granted_itself_is_dropped`,
`documents_and_home_are_looked_up_only_when_needed`,
`a_folder_whose_name_is_not_unicode_is_skipped`,
`a_save_panel_that_appends_the_name_never_starts_inside_a_folder_of_that_name`,
`the_last_folder_record_is_readable_by_this_user_only`,
`clearing_the_last_folder_reports_a_record_it_cannot_delete`. Platform
(`packages/platform/tests/desktop.test.ts`): `Save As of a document with a file asks the
native dialog to start in that file's folder`, `a copy's Save As starts in its source
file's folder`, `a new document's Save As and an export send no current path`, `a file
reopened from Recent after a restart sends no current path`, `the open
dialog sends no current path`. Shell: `a copy’s Save As asks the dialog to start beside the
tab’s own file` (`apps/web/tests/workspace-save-as.test.ts`). Native, also:
`only_a_plain_suggested_name_reaches_the_dialog`,
`a_document_folder_starts_in_the_folder_that_holds_it`
(`start_folder.rs`), `dialogs_start_in_the_folder_picked_from_until_all_data_is_cleared`
(`storage.rs`), `the folder dialog starts where the document is`
(`packages/platform/tests/desktop-git.test.ts`), `keeping history asks the folder dialog to
start at the document` (`apps/web/tests/workspace-git-folder.test.ts`), `holds_matches_an_exact_grant_or_a_granted_folder_itself`
(`granted_paths.rs`).

## Window frame

The shell's top bar, the tab row, is the window's title bar (owner decision,
2026-11-10; [shell.md](shell.md#header), The bar is the title bar):

- **Windows and Linux**: the window has no native frame (`electron/window-buttons.ts`:
  `frame: false` on Linux, `titleBarStyle: 'hidden'` on Windows). The bar drags the window through `app-region: drag` under
  `data-window-frame` (its empty parts; links, buttons, tabs and inputs are `no-drag` and
  stay controls), and Chromium maximises or restores it on a double-click there. On Linux its own
  Minimize, Maximize/Restore and Close window buttons call the commands `window_minimize`,
  `window_toggle_maximize` and `window_close` (which asks to close exactly as the system's
  button does; a close may wait for a git version still being made, git-folder.md, Saving),
  and the buttons follow the `window-maximized` event and `window_is_maximized`. The IPC
  gate allows these window commands to the app's own page only (desktop-electron.md, IPC
  gate).
- **Resizing without a frame** comes from Electron itself: a frameless window keeps the
  system's resize borders on Windows and resizes from its edges on Linux. No resize handles
  of our own.
- **macOS** keeps its traffic lights: the window uses `titleBarStyle: 'hidden'`, so the
  system's buttons sit over the 45 px bar (shell.md, Header › Height); the page leaves them
  room.
- **Restored state** never brings the native title bar back: `electron/window-state.ts`
  saves and restores size, position, maximised and full screen in `window-state.json`, only
  onto a visible display, never the frame.
- Real desktops (GNOME, KDE; Wayland, X11; Windows 10 and 11) are still to check with the
  Electron app (TODO.md).
- **Windows: the system draws the buttons** (Electron's `titleBarOverlay`; decision 6 in
  desktop-electron.md; done 2026-12-31). Windows 11 opens its snap layouts only over a button
  that answers `HTMAXBUTTON`, which one drawn in the page cannot. Budget: 60 lines without
  tests, no new string.
  - The page sees it as the installed web app's window controls overlay (shell.md, The bar is
    the title bar): the bar keeps clear of the buttons on whichever side they are, and draws
    its own only while there is no overlay. In a right-to-left Windows the buttons are at the
    left, whatever the page's language.
  - The buttons are 44 px high with no background of their own, so the bar's colour shows in
    every shade. Only their symbols are coloured, black or white, from the page's
    `theme-color`, which is the bar's colour. In a contrast theme they keep the system's
    colours.
  - They lie over everything in the page, so a modal dialog and the template preview start
    below them. In full screen Electron gives them no height.
  - Linux and macOS are as before.

Acceptance: in [Acceptance](#acceptance-test-names) below, and the shell's in
[shell.md](shell.md#header).

## Presenter window

Presenter View (editors/presentation.md, Presenter view) opens its window in the app as in a
browser: the Slides page opens an empty window and draws the notes, the timer, the slide and the
next one into it. `electron/presenter-window.ts` allows that one pop-up; until 2026-12-24 every
`window.open` was refused and the button did nothing.

- **Only that window**: an empty address (`about:blank`) with a name `gladoffice-presenter-<frame>`
  (each Slides frame's own; until 2026-12-31 the app knew only the name without the frame, so the
  window did not open), asked for in the main window, one at a time. Electron names the frame that opened a window only
  once it exists, so it is made hidden, and one that a frame of another origin opened (a previewed
  embed) is destroyed without being shown. Every other pop-up stays refused.
- **Its rights**: the main window's security settings and session (sandbox, context isolation, no
  Node, request guard, permission rules, downloads), and no preload: it has no
  `gladofficeDesktop`, and the IPC gate answers the main window only. The Slides page reaches its
  document because both are of the app's origin. It navigates nowhere, not even to the app's own
  pages. A link clicked in it opens in the system's browser by the main window's rule, one per
  click.
- **Its place**: with the system's own frame, in the top right corner of the main window's screen,
  1280 × 720 and at most 80% of the work area, so the slides behind it can still be clicked.
- **Two screens**: Electron fills the screen the window is on whatever screen a page names
  (45.7: `requestFullscreen({ screen })` is accepted and the screen ignored), so
  `window-management` stays refused and the main process does the placing. When the slides go full
  screen while the presenter window is open, the main window first moves to another screen (an
  external one first); it comes back to its place, maximised if it was, when they leave full
  screen, or when the presenter window closes if full screen never started. With its old screen
  unplugged meanwhile, it stays where it is, in its old size. An app closed during the show starts
  in the old place, not full screen. A presenter window opened while the slides are already full screen goes to another
  screen (the laptop's own first). A Wayland session lets no app place its windows: there the
  slides fill the screen the main window is on, and the user moves either window.
- **Its life**: it closes with the main window and when the page reloads or its process ends. It
  keeps no place of its own, asks nothing on closing, and never keeps the app running. Quitting
  (Cmd+Q) leaves it open until the main window closes, so Cancel in that window's question about
  unsaved changes goes on with the show.
- **Phone remote**: a button in it lets a phone on the same network drive the show
  ([phone-remote.md](phone-remote.md)).

Acceptance: `apps/desktop/electron/presenter-window.test.ts` (`only an empty window with the
presenter’s name may open`, `the name Slides gives its window is one the app opens`, `one at a time, and again once it is closed`, `it has the main
window’s security settings and no preload, and shows once its opener is known`, `a window an embed
opened under that name is closed, never shown`, `it goes nowhere, the app’s own pages included`,
`it closes with the main window`, `quitting leaves it to the main window, whose question may be
answered with Cancel`, `on one screen nothing moves, and the slides stay in reach beside
the presenter window`, `on two screens the slides go full screen on the external one, and the
window comes back after`, `opened while the slides are full screen, it takes the other screen`,
`full screen without a presenter window stays on its screen`, `closed during the show, the next
start opens where the window was, not full screen`, `its screen unplugged during the show, the
window stays in reach`, `full screen that never started: a second click stays there, and the show’s
end brings the window back`, `a presenter window closed over full screen slides moves nothing`); E2E
(`e2e/desktop/presenter.spec.ts`): `Presenter View opens its window in the app, and either side ends
or goes on as on the web`, `the presenter window reaches neither the app nor another page, and its
links open in the browser`, `on two screens the slides go full screen on the other one, and closing
the app closes both windows` (two screens as the main process is told of them). To check by hand:
two real monitors on Windows, macOS and Linux.

## Updates and storage

In the desktop app the top bar's Download & storage button and the command palette offer **Updates &
storage** (`appUpdatesStorage`; named "Updates and storage" until 2026-11-20, when the
browser's dialog became Download & storage) where a browser offers Install (owner
decision, 2026-11-10). The dialog
(`AppUpdatesDialog.svelte`, loaded on first open in place of the Install dialog) has no
comparison table:

- **Version**: "GladOffice {version}".
- **Check for updates**: a button and a status line: checking, up to date, failed, a new
  version with what this package does about it ([Updates](#updates)): **Download and
  install** (AppImage, Windows), **Download** (macOS, a `.deb` without our apt source), or "update
  it with your system's software updater" (a `.deb` with it); then downloading, and ready
  ("installs when you close GladOffice").
- **Updates**, three choices kept by the app (`updates.json` in its config folder):
  **Check and install automatically** (the default), **Check and tell me**, **Don't
  check**. For a `.deb` a note says that it never updates itself. For the Microsoft Store
  package the three choices are hidden and one line says "Updated automatically by the
  Microsoft Store" (`appUpdatesStore`); for a Flatpak one says that the system's software updater
  installs new versions.
- **Storage**: the Install dialog's section (`StorageSection.svelte`), measured and
  cleared by the app: "Used about {size}" is everything in the app's data, local data,
  cache and config folders (`app_storage`); **Clear cached templates, fonts, pictures and
  music (about {size})** clears Chromium's HTTP cache, where those live without a
  service worker (`clear_web_cache`: `session.defaultSession.clearCache()`; the size is the
  cache folder, `<userData>/Cache`);
  **Clear all data…** asks the same confirmation, then the page clears its storage and the
  app deletes an update waiting to install with the updater's cache folder,
  turns local agents off and stops them (their settings back to the defaults,
  docs/spec/ai-acp.md), deletes the keychain's entries (AI, Google Drive, Cloudflare, GitHub), the update setting and any downloaded installer,
  the granted paths, the dialogs' last folder ([Dialog start folder](#dialog-start-folder)),
  the spelling languages and added words (desktop-electron.md, Spelling in the documents editor)
  and every bit of Chromium's web data (`clear_app_data`, with `clearStorageData()`), and Home
  reloads.
- **How to uninstall**, for the running package: Windows, Settings › Apps › Installed apps
  › GladOffice › Uninstall; `.deb`, `sudo apt remove gladoffice`; `.rpm`, `sudo dnf remove
gladoffice`; Flatpak, `flatpak uninstall com.gladoffice.GladOffice`; AppImage, delete the
  file; macOS, move it to the Trash (a build of unknown kind shows the released packages'). The Windows uninstaller also deletes the
  updater's folder (`%LOCALAPPDATA%\gladoffice-updater`).

Acceptance (`apps/web/tests/components/app-updates-dialog.test.ts`): `Updates and
storage shows the version, the update setting and how to uninstall this package`, `a
Store install names Windows for uninstalling and the Store for updates`, `a
.deb install names apt for uninstalling and its system updater for updates`, `the update
setting and a check for updates go to the app, and an update found can be installed`,
`clearing cached files asks the app and says how much it freed`. Native (`cargo test`):
`measures_each_folder_once_and_the_http_cache_alone`,
`the_http_cache_is_the_webviews_own_folder`,
`clear_all_data_revokes_the_granted_paths_now_and_after_a_restart`.

## Updates

The app updates itself from the project's **GitHub Releases** through electron-updater in
the main process, with our own minisign check before anything installs (owner decisions,
2026-12-10). The design, the first-run question and the Ask me prompt are in
[desktop-electron.md](desktop-electron.md), Updates; in short:

- **Source**: the release's packages and electron-updater's feed files at
  `https://github.com/gladoffice/gladoffice/releases`, written by the release workflow
  ([Release workflow](#release-workflow)), from the newest release that carries this
  system's feed (a web-only release has none; desktop-electron.md, Updates › Which
  release). Every update package carries a minisign
  signature made with the updater key (a `.minisig` asset beside it); the addon checks the
  downloaded file against the public key compiled into it, and only a valid signature leads
  to the install. electron-updater's own SHA-512 check stays as a second check. The private
  key is a GitHub secret and never in the repository. `GLADOFFICE_UPDATE_URL` in the
  environment names a local feed for a test; the signature check is the same.
- **When**: never before the user has answered the first-run question; then ten seconds
  after start when the last check is a day old or more, then once an hour the app looks
  whether a day has passed (`check_due`, policy in `native/core/src/updates.rs`); never with
  **Don't check**. A check by the button works with any setting. The requests are the main
  process's, which the network guard lets through to GitHub's release hosts only
  ([desktop-network.md](desktop-network.md)).
- **What a new version leads to** (`action`, by the package the app was built as):

  | Package                    | Check and install automatically                                                                      | Ask me            |
  | -------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------- |
  | AppImage                   | downloads in the background, checks the signature and replaces the AppImage file when the app closes | the Ask me prompt |
  | Windows (NSIS)             | downloads the installer in the background, checks the signature, and installs it when the app closes | the Ask me prompt |
  | macOS (unsigned)           | a notice with **Download** (the release page in the browser)                                         | the same          |
  | `.deb` with our apt source | no check of its own: the system's software updater updates it                                        | the same          |
  | `.deb` without it          | a notice with **Download** (the release page in the browser)                                         | the same          |
  | Microsoft Store (MSIX)     | no check of its own: the Store updates it                                                            | the same          |
  | Flatpak                    | no check of its own: the system's software updater updates it                                        | the same          |

  A `.deb` never updates itself: apt owns its files. The `.rpm` (Beta) is treated as a
  `.deb` without our apt source until a dnf repository exists
  (`an_rpm_install_checks_by_itself_but_only_leads_to_the_release_page`).

- **Notices**: an automatic check shows a notice or the Ask me prompt only when it finds a
  version or a download is ready; one that finds nothing or fails stays quiet (the dialog
  shows it).

Acceptance: in [desktop-electron.md](desktop-electron.md), Updates › Ask me (native, page and
E2E); and (`cargo test`, `native/core/src/updates.rs`)
`the_appimage_and_windows_installer_update_themselves_only_when_set_to_install`,
`a_store_install_never_updates_itself_nor_checks_by_itself`,
`a_deb_install_never_updates_itself`, `checks_once_a_day_and_never_when_turned_off`,
`the_setting_defaults_to_installing_automatically_and_survives_a_restart`,
`compares_versions_as_semver`; (`apps/web/tests/desktop-updates.test.ts`)
`an update found is announced with what this package does about it`, `a check that finds
nothing or fails shows no notice, only a line in the dialog`.

## Apt repository

Like VS Code, the `.deb` offers GladOffice's own apt repository, so the system's software
updater keeps the app current (owner decision, 2026-11-10):

- **The question.** The package asks once through debconf, "Add the GladOffice repository
  for automatic updates?" (`gladoffice/add-repository`, boolean, default yes, priority
  high: a non-interactive install takes yes). A source file already there counts as yes
  without asking. electron-builder takes no debconf files, so `scripts/package.mjs` adds
  `apps/desktop/apt/{templates,config,postinst,postrm}` to the built `.deb`
  (`scripts/deb-apt-source.mjs`: unpack, add, pack again with xz, which every dpkg reads)
  and puts the rebuilt package's hash and size into electron-updater's `latest-linux.yml`.
  The package depends on `debconf (>= 0.5) | debconf-2.0`.
- **With yes**, `postinst configure` installs the public key the package carries
  (`/usr/share/gladoffice/gladoffice.gpg`, from `apps/desktop/apt/gladoffice.gpg`) as
  `/usr/share/keyrings/gladoffice.gpg` (again at every upgrade, so a new key reaches every
  install) and, unless the file exists, writes
  `/etc/apt/sources.list.d/gladoffice.list`:
  `deb [arch=amd64 signed-by=/usr/share/keyrings/gladoffice.gpg] https://apt.gladoffice.com stable main`.
  A file the user changed (commented out) is kept. With no, nothing is written; the app
  then tells of a new version with a download link ([Updates](#updates)).
- **Removing** keeps both files; `postrm purge` deletes them and forgets the debconf answer.
  The scripts honour `DPKG_ROOT`.
- **Checked 2026-11-11** in a throwaway Ubuntu 24.04 root (ubuntu-base under `bwrap` as a
  mapped root): a non-interactive install wrote the source line and the key and registered
  the template and config script; a reinstall kept a commented-out source; remove kept,
  purge deleted both and the debconf answer; a `false` answer preset with
  `debconf-set-selections` wrote nothing; and `apt-get update` against the repository
  `apt-repo.mjs` built (signed with the real apt key, served locally) verified `InRelease`
  and `apt-get download gladoffice` fetched the package with matching hashes.
- **The package version** (`scripts/deb-version.mjs`, owner decision 2026-11-17): the
  `.deb` and the repository's metadata use Debian's `~` for a pre-release, so
  `1.0.0-alpha.N` is packaged as `1.0.0~alpha.N` (likewise beta and rc) and apt ranks it
  below `1.0.0`; the app, the tag and the update feeds keep the semantic version.
  `deb-apt-source.mjs` sets it, `verify-deb.mjs` checks it, and `apt-repo.mjs` refuses a
  package whose version is not the tag's Debian form. Acceptance: `the produced .deb
versions rank alpha < beta < rc < 1.0.0 for dpkg` (tools/ci/tests/release-check.test.mjs).
- **The repository** (`scripts/apt-repo.mjs`, run by the release workflow): one suite,
  `stable`, component `main`, `amd64`, holding the newest version only:
  `dists/stable/Release`, `InRelease` and `Release.gpg` (signed with the apt key, an
  ed25519 OpenPGP key, `GladOffice packages <packages@gladoffice.com>`, fingerprint
  `43CC A919 DCAD 83F7 FA3F 37B0 7D37 911F 6046 EE4F`), `main/binary-amd64/Packages` and
  `Packages.gz`, the public key as `gladoffice.gpg` and `gladoffice.asc`, and a
  `_redirects` file that sends every name in `pool/main/g/gladoffice/` to
  the tag's GitHub release asset with a 302, because a Cloudflare Pages file may not exceed
  25 MiB; apt follows the redirect. The rule takes any name: apt asks for a pre-release's
  `~` as `%7e`, which Pages compares as sent but never keeps in a rule. Like every Pages site it
  has a `_headers` file that detaches `NEL` and `Report-To`
  ([architecture.md](architecture.md), Build and hosting). The output folder is `dist-apt`, hosted as its own
  Cloudflare Pages project at `apt.gladoffice.com` ([architecture.md](architecture.md#desktop-phase-10)).
- **By hand** (README): command-line users add the repository with

  ```sh
  curl -fsSL https://apt.gladoffice.com/gladoffice.gpg | sudo tee /usr/share/keyrings/gladoffice.gpg >/dev/null
  echo "deb [arch=amd64 signed-by=/usr/share/keyrings/gladoffice.gpg] https://apt.gladoffice.com stable main" | sudo tee /etc/apt/sources.list.d/gladoffice.list
  sudo apt update && sudo apt install gladoffice
  ```

  No install script (owner decision, 2026-11-10).

Acceptance (`node --test apps/desktop/scripts/apt.test.mjs`): `the .deb asks once through
debconf whether to add the signed apt repository, yes by default`, `the postinst adds the
source and key only with a yes, keeps a source file the user changed, and purge removes
them` (under `bwrap` with a stand-in debconf), `a release .deb gets the debconf question
and maintainer scripts`, `the apt repository lists the newest package with its hashes and
redirects the pool to the release asset`, `the pool redirects any name, as apt asks for
the ~ of a pre-release as %7e`, `latest.json lists the AppImage and the Windows
installer with their signatures at the tag`.

## Packages

Built with electron-builder (`node apps/desktop/scripts/package.mjs`, each system on its own;
desktop-electron.md, Packaging and signing):

| System  | Package                             | Built                                                                                                  |
| ------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Linux   | AppImage (x86_64)                   | `package.mjs --linux deb,AppImage` on Linux                                                            |
| Linux   | `.deb` (amd64)                      | the same run                                                                                           |
| Linux   | `.rpm` (x86_64)                     | `package.mjs --linux rpm` on Linux; not released yet ([below](#the-rpm))                               |
| Linux   | Flatpak (x86_64)                    | `flatpak.mjs` from a released `.deb`; not released yet ([below](#flatpak))                             |
| Windows | NSIS installer (x64)                | `package.mjs --win` on Windows                                                                         |
| Windows | MSIX (x64), for the Microsoft Store | the Windows run's app folder, packed by `makeappx` on Windows ([below](#microsoft-store-package-msix)) |
| macOS   | `.dmg` (arm64)                      | `package.mjs --mac --arch arm64` on macOS, unsigned ([below](#unsigned-macos-app))                     |
| macOS   | `.dmg` (x64)                        | `package.mjs --mac --arch x64` on an Intel Mac; not released yet                                       |

The Alpha update's Linux packages are the `.deb` and the AppImage only. The `.rpm` (a dnf
repository later; it updates by download until then) and a Flatpak (a self-hosted
bundle and repository on our own site; no Flathub, [below](#flatpak)) come in Beta.

The Linux packages carry no third-party code signature: the update packages carry the
updater's own minisign signature ([Updates](#updates)) and the apt repository is signed with
our apt key. The Windows installer is released unsigned as a test build until its signing is
set up (decision 2026-12-23, below); the MSIX is signed by Microsoft when the Store publishes
it. The macOS app is released unsigned as a test build too (decision 2026-12-27, below).
The release order (web, then Linux and Windows, then macOS) is in
[desktop-electron.md](desktop-electron.md).

### The .rpm

For Fedora and other rpm systems, built by `package.mjs --linux rpm` alone, never beside the
`.deb` and the AppImage, and made in CI only when asked for (docs/testing/ci.md, Desktop
suite, New packages). It holds the `.deb`'s files but our apt key, under the same paths.

- **Dependencies** are library names (`libgtk-3.so.0()(64bit)`), which every rpm system's
  packages provide, whatever each system calls them.
- **Version.** `1.0.0-alpha.1` is `1.0.0~alpha.1`, which rpm orders before 1.0.0.
- **Installing** is `sudo dnf install ./GladOffice-linux-x86_64.rpm`. The package has no OpenPGP
  signature: since version 6 `rpm -i` and `rpm -U` refuse it, while dnf takes a file the user
  names.
- **Updating.** rpm runs the old package's removal script after the new one's install step, and
  electron-builder's would take `/usr/bin/gladoffice` away; ours ends at once unless the last
  copy goes (`rpmAfterRemove`).
- **Removing** leaves nothing in `/opt/GladOffice` or `/usr/share/doc/gladoffice`: the package
  owns both folders.
- **Checks.** `verify-deb.mjs` inspects it as it does the `.deb`; `scripts/rpm-smoke.sh` installs
  it in a Fedora container, looks for libraries it does not ask for, starts the app
  (`launch-check.mjs`), updates it over itself and removes it.

Before it is released: a green run of its job, its name in `release-assets.json` and the Install
dialog, and its job in `desktop-release.yml`. The first run (52868812900, 2026-12-31) installed and
started the app in Fedora 45 and stopped only at the script's own `rpm -U`, which refused the
unsigned package; without the converter it is about 250 MiB.

Acceptance (`node --test apps/desktop/scripts/*.test.mjs`): `the .rpm installs what the .deb
does, without the apt key, and removes all of it`, `rpm inspection accepts the same files`,
`rpm inspection rejects a mismatched version`, `rpm inspection rejects a launcher of another
name` (the last three skip without `rpmbuild`).

### Flatpak

One package for every Linux system with Flatpak, from our own repository (decision 2026-12-11).
Built and tested only by the workflow `desktop-flatpak.yml`, started by hand; not released yet.

- **From the released `.deb`.** `scripts/flatpak.mjs build` puts the files of a tag's published
  `.deb` into a Flatpak on `org.freedesktop.Platform` with `org.electronjs.Electron2.BaseApp`
  (`refs` names both with their version). Nothing is compiled, so the Flatpak is the app the other
  systems got, and making it can neither hold up nor change the desktop release. The desktop file,
  the icon and the MIME definitions go under the app id, as Flatpak exports only those;
  `com.gladoffice.GladOffice.metainfo.xml` is what software centres show. The file manager menus
  stay out: Flatpak exports none.
- **What the sandbox lets through** (`PERMISSIONS`): network; Wayland, or X11 where there is no
  Wayland; sound; printers (`--socket=cups`), as `window.print()` opens GTK's own dialog, not the
  print portal; `--filesystem=host`, as a save writes beside the file and renames, and document
  folders, project folders, history in a folder and Recent need the real path, not the single file
  the file portal gives; `--device=all` for the graphics card, the camera and MIDI keyboards; the
  keychain (`org.freedesktop.secrets`) and "show in folder" (`org.freedesktop.FileManager1`).
  Never `org.freedesktop.Flatpak`, which would let the app start any program of the system.
- **What does not work inside it**: LibreOffice of the system (the app's own converter does the
  work), local agents installed outside the home folder, and the agent connector of the system's
  `gladoffice` command, which cannot see the app's socket.
- **Updates are Flatpak's**: the app makes no check of its own (`flatpak` in `package-type`,
  `Package::Flatpak`), and Updates & storage says that the system's software updater installs new
  versions. The bundle names the repository, so an app installed from it is updated too.
- **The repository** (`flatpak.mjs site`) is a static OSTree repository with the newest version
  only, signed with the apt key, for a Cloudflare Pages project of its own,
  `flatpak.gladoffice.com`. A Pages file may not exceed 25 MiB, so the few larger objects
  (Electron, `app.asar`) are assets of the tag's release, `flatpak-<hash>.filez`, which
  `_redirects` leads to. `gladoffice.flatpakref` installs the app, `gladoffice.flatpakrepo` adds
  the repository. The bundle is `gladoffice-linux-x86_64.flatpak`. No asset starts with
  `GladOffice-`: a later run of `desktop-release.yml` on the tag refuses such a file when it is
  not in the signed `SHA256SUMS`.
- **Checks.** `flatpak-smoke.sh` installs it from the repository, looks for libraries that neither
  the runtime nor the base has, starts the app (`launch-check.mjs --flatpak`) and removes it. Once
  signed, the repository must answer `flatpak update --appstream` with the published key.

**Flathub is not planned** (owner decision, 2026-12-31). Its rules (docs.flathub.org, For app authors ›
Requirements, read 2026-12-31) say that a manifest "must not contain AI-generated or AI-assisted
content", that AI agents must not open the submission, and that all AI-made code in the app is to be
disclosed. An open-source app must be built entirely from source without network, the store takes
only stable releases, and an app that has "only existed for a very short period of time" is
generally refused. The files here must not be sent there.

Acceptance (`apps/desktop/scripts/flatpak.test.mjs`): `the Flatpak holds the .deb's app under names
Flatpak exports, and says what it is`, `the desktop file's command is the Flatpak's and its icon the
app id`, `the metainfo file is valid AppStream and calls a pre-release a development one`, `the
sandbox lets no program of the system be started, and lets the app print`, `a file too large for the site is a release
asset, and the site leads to it`, `the Flatpak workflow takes the tag's checked .deb, starts by hand
and publishes nothing`; (`launch-check.test.mjs`) `a Flatpak's launcher gets its own arguments
first and keeps the session bus`; (`updates.rs`) `a_flatpak_never_updates_itself_nor_checks_by_itself`;
(`app-updates-dialog.test.ts`) `a Flatpak names flatpak for uninstalling and the system updater in
place of the choices`, `an .rpm install names dnf for uninstalling, and a new version leads to its
download`.

### Unsigned Windows installer

Windows SmartScreen warns about an unsigned installer it has not seen often: "Windows
protected your PC". To install: click **More info**, check that the app is GladOffice,
then **Run anyway**. The installer installs for the current user only and needs no
administrator rights. The Install dialog says this under its Windows button
(`installWindowsNote`; [shell.md](shell.md), Install).

Decision 2026-12-23: the desktop release may publish this installer unsigned, as a test build,
until signing is set up (it replaces the Windows half of the decision of 2026-12-14, "Windows
is released only once signed"). The app updates itself without Authenticode: electron-builder
writes a `publisherName` into `app-update.yml` only when it signs, and without one
electron-updater asks for no Windows signature; the updater's minisign check stays
([desktop-electron.md](desktop-electron.md), Our own signature check). So a later signed
release updates an unsigned install. A copy electron-builder signed takes only updates signed
under the same publisher name.

Windows signing (owner decision, 2026-11-25; not set up yet, TODO.md › Alpha): the app is
published as an MSIX through the Microsoft Store, which Microsoft signs at no cost, and the
installer downloaded outside the Store, electron-builder's NSIS `.exe` (there is no `.msi`),
is signed through SignPath Foundation (free for open source, from GitHub Actions). Its
publisher shows as "SignPath Foundation", and the attribution line SignPath requires goes into
README and NOTICE.md when it is set up. The note under the Windows button goes then.

### Unsigned macOS app

Decision 2026-12-27: the desktop release may publish the macOS `.dmg` without Developer ID
and notarization, as a test build (it replaces "macOS ships only signed" of 2026-12-14). It is
for Apple silicon and macOS 13 or later (what Electron 45 supports).

- **To open it** (macOS 15 and later): open the app once and close the warning, then System
  Settings › Privacy & Security › **Open Anyway**, and confirm. The Install dialog says
  so under its macOS button, as for Windows (`installMacNote`).
- **Signature.** Apple silicon runs no app without a signature, and macOS calls a downloaded app
  whose signature is broken "damaged", with no Open Anyway. The `.dmg`'s app is signed ad hoc by
  the fuses step (`resetAdHocDarwinSignature`), which runs after every file is in place; with no
  identity electron-builder signs nothing after it, so the hardened runtime and
  `mac/entitlements.plist` do not apply. Do not set `identity: "-"`: that signs ad hoc with the
  hardened runtime, whose library validation then refuses Electron's own framework. The
  release and the Desktop suite check the signature (`codesign --verify --deep --strict`) and
  start the app.
- **Updates.** electron-updater needs a signed app on macOS, so this one never installs an
  update: a new version leads to the release page, as for a `.deb` without our apt source. So
  there is no `latest-mac.yml` and no `.zip`; a release has a macOS version when it holds the
  `.dmg`, and that is what the app looks for.
- **Intel Macs** (not released yet): the same app built for x64, without ONNX Runtime, which has
  no build for them; its models run in WebAssembly ([native-compute.md](native-compute.md), ONNX
  Runtime). It looks for a release that holds its own `GladOffice-macos-x64.dmg`. Made in CI only
  when asked for (docs/testing/ci.md, Desktop suite, New packages). Acceptance: `only the Intel
macOS app goes without ONNX Runtime` (`electron-builder.test.mjs`).
- **Later**, with an Apple Developer account: Developer ID, notarization, the `.zip` and
  `latest-mac.yml`, and updates in the app (TODO.md, "macOS signing").

### Microsoft Store package (MSIX)

The Store build is the same app folder the NSIS installer carries (`gladoffice.exe`,
Electron's runtime, `resources/` with `app.asar`, the addon and the native libraries), in an
MSIX the Store signs. An unsigned MSIX cannot be
installed outside the Store, so it is **not** attached to the GitHub Release: the release
workflow keeps it as the workflow artifact `gladoffice-store-msix`, and the owner uploads it
to Partner Center ([Owner steps for the Microsoft Store](#owner-steps-for-the-microsoft-store)).

- **Layout**: `node apps/desktop/scripts/msix.mjs <win-unpacked dir> <layout dir>` copies
  the whole unpacked app electron-builder made and writes `Assets/Square44x44Logo.png`,
  `Assets/Square150x150Logo.png`, `Assets/StoreLogo.png` (from `apps/desktop/icons`, which
  `scripts/icons.mjs` makes with the other icons) and `AppxManifest.xml`.
  It runs anywhere.
- **Pack**: `makeappx pack /d <layout dir> /p GladOffice-windows-x64.msix /o`, the Windows
  SDK's packer on the Windows runner; it checks the manifest against Microsoft's schema.
  Linux has no packer: Microsoft's open-source `makemsix` would be a new tool and is not
  used. The release suite's Windows job also registers the layout in developer mode
  (`Add-AppxPackage -Register`), which checks the manifest the way an install does, and
  removes it again.
- **Identity** (`apps/desktop/store.json`): `identityName`, `publisher` and
  `publisherDisplayName` are the three values of Partner Center's Product identity page;
  they are not secret. While they are empty the package gets a check identity
  (`GladOffice.Check`, `CN=GladOffice Check`) and the build warns: Partner Center refuses
  such a package.
- **Version**: the Store wants four numbers, each up to 65535, the first not 0 and the last
  0, and ranks packages by them. `msixVersion` maps the semantic version
  `X.Y.Z[-pre]` to `X.Y.(Z × 1000 + rank).0`, where rank is `N` for `alpha.N`, `300 + N` for
  `beta.N`, `600 + N` for `rc.N` and 999 for a release (N from 1 to 299, Z up to 64): so
  1.0.0-alpha.1 is 1.0.1.0, 1.0.0-beta.2 is 1.0.302.0, 1.0.0 is 1.0.999.0 and 1.0.1 is
  1.0.1999.0. Any other version, such as a tester build's (`1.0.0-alpha.0.dev.N`), has no
  Store number: `msix.mjs` makes no package and warns, and the release goes on with the NSIS
  installer alone (decision 2026-12-23). The Desktop suite's `msix.mjs --check` packs such a
  version as 1.0.1.0 with the check identity.
- **Manifest**: `ProcessorArchitecture="x64"`; display name `productName`, description
  `shortDescription`; `TargetDeviceFamily` `Windows.Desktop`, `MinVersion` 10.0.17763.0,
  `MaxVersionTested` 10.0.26100.0. One application, `Id="GladOffice"`,
  `Executable="gladoffice.exe"`, `EntryPoint="Windows.FullTrustApplication"` (a full-trust
  desktop app, as the NSIS install). **Capabilities**: `runFullTrust` only (a restricted
  capability: Partner Center asks why, see the owner steps); a full-trust app needs no other
  capability for the network, files or the keychain. **Languages** (`Resources`): the 21
  interface languages, en-US first (`store.json` `languages`, kept equal to
  `@gladoffice/i18n`'s by a test); Partner Center offers a Store listing for each language the
  package names. **File associations**: one `uap:FileTypeAssociation` per entry of
  `fileAssociations` in `electron-builder.json`, with the same extensions, name and MIME type as the NSIS
  installer and the `.deb`; Windows passes the opened file on the command line, as for the
  NSIS install ([Native integration](#native-integration)).
- **At run time** the app knows it runs from a package (`GetCurrentPackageFullName`, in the addon), whatever
  package it was built as, and reports the package `store`: the Store updates it, so
  the app never downloads or runs an installer and makes no automatic check. Updates and
  storage shows "Updated automatically by the Microsoft Store" (`appUpdatesStore`) in place
  of the three update choices (owner decision, 2026-11-27); a check by the button shows
  "update it with your system's software updater" (the Store is that updater), and How to
  uninstall shows the Windows line.
- **AppData**: Windows redirects new folders a packaged app makes directly under
  `%LOCALAPPDATA%` into the package's private copy. The app's own settings and data work
  (it reads them back through the same redirection, and uninstalling removes them). The
  agent bridge's manifests (`%LOCALAPPDATA%\GladOffice\run`) land there too, so clients also
  look in every package's private copy (owner decision, 2026-11-27;
  [browser-bridge.md](browser-bridge.md), Hop B, The Microsoft Store package).

## Release assets

`apps/desktop/release-assets.json` is the one place that names the release assets. The
names carry no version, so `releases/download/<tag>/<name>` differs between releases only
in its tag, and `releases/latest/download/<name>` gives the newest desktop release's (only
a desktop release is marked latest; [Release workflow](#release-workflow)):

| Key              | Asset name                         |
| ---------------- | ---------------------------------- |
| `linux-appimage` | `GladOffice-linux-x86_64.AppImage` |
| `linux-deb`      | `GladOffice-linux-amd64.deb`       |
| `windows-setup`  | `GladOffice-windows-x64-setup.exe` |
| `macos-dmg`      | `GladOffice-macos-arm64.dmg`       |

electron-builder writes the packages under these names (`artifactName` in
`electron-builder.json`, kept equal to this file by a test); each update package and the
`.dmg` also get a `.minisig` signature, and electron-updater's feed files (`latest.yml`,
`latest-linux.yml`; none for macOS) are beside them on the release. `node scripts/release-assets.mjs <bundle dir> <out dir>` copies one build's packages to
these names; the Install dialog's `DESKTOP_DOWNLOADS` (`apps/web/src/install-offer.ts`)
links them from the release `apps/web/src/desktop-releases.json` names for each system
(shell.md, Install), and a test keeps both lists equal. The script fails when a kind has more than one file (a stale bundle) or no bundle
exists at all.
The Store's MSIX is not a release asset (nobody can install it unsigned); its name,
`GladOffice-windows-x64.msix`, is `asset` in `apps/desktop/store.json`
([Microsoft Store package](#microsoft-store-package-msix)).

### Verifying a download

Every release carries `SHA256SUMS` (the packages, and the feeds and `.minisig` files when
signed); a release built with the updater key also carries `SHA256SUMS.minisig` (signed with it, the key the app checks updates
with) and a GitHub build provenance attestation for each package (supply-chain audit,
2026-12-11). A user checks a download in the folder that holds it:

```bash
minisign -Vm SHA256SUMS -P RWSpLtj/OvPnSY3ouW8O4rpXPK96si55ScG8nNb6ZG+FBELukGGQ1KRN
sha256sum -c --ignore-missing SHA256SUMS
gh attestation verify GladOffice-linux-amd64.deb -R gladoffice/gladoffice \
  --signer-workflow gladoffice/gladoffice/.github/workflows/desktop-release.yml   # optional
```

The public key is `PUBLIC_KEY` in `native/core/src/updates.rs` (`release-assets.mjs
--app-key` prints it); minisign verifies the signature's trusted comment and prints it: compare the
`version:` it names with the release's tag, so an older signed `SHA256SUMS` is not taken for this one. On Windows, `Get-FileHash <file>` gives the SHA-256 to
compare with the file's line in `SHA256SUMS`.

## Homebrew

Decision 2026-12-31: Linux first, from the AppImage; macOS once its package is signed. The cask
is `apps/desktop/homebrew/gladoffice.rb`, a template that holds no version and no hash.
`node apps/desktop/scripts/homebrew-cask.mjs <version> <SHA256SUMS>` prints it filled in from a
published release, and refuses a release without the AppImage. The result goes by hand into
`Casks/gladoffice.rb` of the tap `gladoffice/homebrew-tap`, which GladTerm shares and its release
creates: never a second tap, and never a change to GladTerm's files there
([RELEASE.md](../RELEASE.md), Homebrew).

- `brew install --cask gladoffice/tap/gladoffice` moves the AppImage to
  `~/Applications/GladOffice.AppImage` and writes its menu entry with its file types.
- **Updates stay the app's.** `auto_updates true` says that the app updates itself; its rename
  replaces the file in `~/Applications` ([desktop-electron.md](desktop-electron.md), Updates).
  `brew upgrade` takes such a cask only when the installed app appears older or the user asks for
  it, and puts a published release in the same place. Not tried with Homebrew yet.
- `brew uninstall` leaves the user's data. `--zap`, which the user asks for by name, also moves
  `~/.config/GladOffice` (settings, recovery copies) and the updater's cache to the trash.

Acceptance (`apps/desktop/scripts/homebrew-cask.test.mjs`): `the Homebrew cask names the version,
the hash and the AppImage of the release`, `the Homebrew cask is for x86_64 Linux and leaves updates
to the app`, `the Homebrew cask's stanzas are in the order brew style asks for`, `a release without
the AppImage and a tag for a version are refused`.

## Release workflow

Release order (decisions 2026-12-14, 2026-12-23 and 2026-12-27): the web app goes live first and
waits for no desktop work, then the Linux desktop and the unsigned Windows installer, then the
unsigned macOS app. So a `v*` tag starts only
`release-web.yml`, whose release is never marked "latest" (`--latest=false`), and
`.github/workflows/desktop-release.yml` is run **by hand on a tag that already exists**
(`gh workflow run desktop-release.yml --ref v1.0.0-alpha.N -f systems=linux`). Its input
`systems` (`linux`, the default; `windows`; `linux,windows`; `macos`) picks the package jobs, and
the `updates` job signs and publishes what those built, so Linux releases alone and a later
run adds another system to the same release or a newer one; each system is published once
per tag (a fix is a new tag). `macos` is always a run of its own, in a concurrency group of
its own, so waiting for a Mac holds up no other system. A dispatch on a branch builds check packages,
Windows included, and publishes nothing. The run's
`plan` job turns `systems` into the matrix: a Linux job
(Ubuntu 22.04, so the AppImage and `.deb` run on older glibc), a Windows job or a macOS job
(whose web build a Linux job, `web`, makes, as GitHub's Mac has too little memory) download the converter package pinned in
`apps/desktop/converter.json` (tag, asset name, SHA-256), verify its hash, build the web
build with `GLADOFFICE_CONVERT_DIR` set, the addon and engine with `cargo build --release`,
and the packages with `scripts/package.mjs`, inspect the `.deb` (`verify-deb.mjs`), collect
the packages with `release-assets.mjs` and keep them as workflow artifacts; the package
jobs only read the repository. The `updates` job, the only one that writes to the release,
runs in the GitHub Environment `desktop-release` (the owner approves each run; it holds the
updater and apt keys) and one at a time across tags (concurrency group
`desktop-release-publish`). It attests the packages (`actions/attest-build-provenance`),
signs each update package and the `.dmg` with the updater key (`<asset>.minisig`; a tag run without the
key fails) and checks every signature with minisign and the feeds of the systems built
(`release-check.mjs --feeds <dir> --systems <systems>`: each feed names its own system's
update package, each with a `sha512`; for macOS the `.dmg` and its `.minisig`) before anything goes up; checks the version again
against GitHub's latest release, after the approval; creates the tag's GitHub Release with
`--latest=false` when the web release has not; refuses a system whose feed (macOS: the `.dmg`'s `.minisig`) is already on
the release, and fetches back another system's files an earlier run published only after
they match that run's `SHA256SUMS`, whose `.minisig` must verify against the app's public
key; uploads the packages, then their signatures, then the feeds, then `SHA256SUMS` and its
`.minisig` over every desktop asset the release now holds
([Verifying a download](#verifying-a-download)); and only then marks the release
**latest** (`gh release edit --latest`), unless GitHub's latest carries a system's feed
this release does not yet: so GitHub's latest release is always a desktop release with its
feeds up, and `releases/latest/download/<asset>` never loses Linux or Windows; macOS, which has
no feed, does not count, so a missing Mac build holds up no release. With Linux among the
systems it builds the signed apt repository into the workflow artifact
`gladoffice-apt-repository`. A failed package job stops the run's
publishing; run it again with the systems that passed. The `.deb` gets its debconf question (`deb-apt-source.mjs`,
through `package.mjs`) before `verify-deb.mjs`. The Windows job also
stages the Store layout from the unpacked app (`scripts/msix.mjs`), packs it with
`makeappx` and keeps it as the workflow artifact `gladoffice-store-msix` (not on the
release). The converter package is a build file, so it is a release of the build-file
repository `gladoffice/assets`, like the packs (the `"repo"` of `packs.json`, which both
release workflows read; owner decision, 2026-12-18). It is uploaded once by hand
(`gh release create <tag> --repo gladoffice/assets --latest=false`, then `gh release upload
<tag> <asset> --repo gladoffice/assets`: a release made by hand is otherwise marked latest); it
changes only when the converter does. On 2026-11-20 the pin moved from `convert-20261015.tar.gz` (tag `assets-20261015`) to
`convert-20261113.tar.gz` (tag `assets-20261113`, 108,602,949 B): the 2026-11-13 package the
web build carries, which also reads Pages, Numbers, Keynote, Visio and Publisher
([viewers.md](viewers.md), More formats). The tarball is that `convert/` folder packed as
`tar --sort=name --mtime='2026-11-13 00:00:00Z' --owner=0 --group=0 --numeric-owner -cf - convert | gzip -n -9`,
so packing the same folder again gives the same hash (repacked 2026-12-07 from
`../convert-release-2026-11-13/convert`: the same 108,602,949 B and SHA-256, so the pin
stands; the local copy is `../keep/assets-packs/release/assets-20261113/`, uploaded on push
day). The web release (`release-web.yml`) builds gladoffice.com with the same pinned package:
`the web release carries the desktop release's pinned office converter, checked against its
hash` (`tools/tests/release-web-workflow.test.mjs`). A tag is built only after the release gate (`release-gate.yml`: the commit passed the
push tier and the full suite) and is smoke-tested before it is attached: the tag matches the
app's version, the web build in the packages opens Home and a file of each family, the
installed `.deb` and the app in the `.dmg` pass `scripts/launch-check.mjs`, and the update feeds are checked
(`docs/testing/ci.md` › Release gate), and a desktop release also needs a green Desktop suite
run on the commit that built each system it publishes. The Desktop suite (`desktop-suite.yml`,
started by hand, apart from the web release suites so a desktop failure never holds up a web
release) builds every
desktop package as a check, without the converter (`GLADOFFICE_CONVERT_DIR` empty); on
Windows that includes the MSIX, whose layout is also registered in developer mode and removed.
After a system's first release, `apps/web/src/desktop-releases.json` gets that release's
tag, so the next web deploy's Install dialog offers it (shell.md, Install; RELEASE.md,
step 7).

## Sizes

The package budgets and their check (`apps/desktop/scripts/sizes.mjs`, run by
`package.mjs`) are in [desktop-electron.md](desktop-electron.md), Sizes and memory; they are
set from the first real package build in step 10. The web build the app carries, measured on
Linux, 2026-11-10 (`next` at `ebb9f55367`):

| What                                                        | Size                |
| ----------------------------------------------------------- | ------------------- |
| Web build (`dist`), of which:                               | 316 MB, 1,862 files |
| the converter (`convert/`, packed pieces)                   | 114 MB              |
| editors, engines and WASM (`assets/`)                       | 113 MB              |
| Remove Background (`cutout/`)                               | 45 MB               |
| OCR data (`pdf/tessdata/`)                                  | 26 MB               |
| Converter package release asset (`convert-20261113.tar.gz`) | 109 MB              |

Git folders' `gix` (2026-12-01, [git-folder.md](git-folder.md)) adds about 1.6 MB to the
native code: a release build of the same profile (`opt-level = "s"`, LTO, stripped) with the
git layer's calls is 1,914,560 B against 296,688 B without, on Linux. Its `excludes` feature
(git's ignore rules, 2026-12-23) adds 24,768 B.

Without the converter, OCR and Remove Background the packages would be about 170 MB
smaller; downloading them on first launch was rejected (What the app carries).
Speech (`tts/`, about 49 MB gzipped as served) and the AI fill model (14 MB) came after this
measurement and add about 63 MB to the embedded build when their packs are present; not
measured in a package yet. Smart Upscale & Enhance's model (2.4 MB, in git) came after it too.
Colorize's (135 MB) and Smart Denoise's (59 MB) models are not in the app (What the app
carries), so they add nothing.

## OpenH264 from Cisco

Deleted in step 9 (desktop-electron.md, Step 1 probe): Chromium in the Electron app encodes
H.264 on Linux itself, so the Tauri app's opt-in download of Cisco's binary (Settings ›
Video export, the `openh264_*` commands, the Tauri crate's `openh264/` module,
`apps/desktop/openh264/BINARY_LICENSE.txt`, the Licences page's OpenH264 section and the
privacy page's paragraph) is gone, and so is the AGENTS.md clause that allowed the request
to `ciscobinary.openh264.org`. Clear all data keeps showing what it could not clear ("Some
data could not be cleared: {reason}", `installClearAllFailed`).

Acceptance: `Clear all data says what it could not clear instead of failing silently`
(`apps/web/tests/components/storage-section.test.ts`).

## Agent connector

The sidecar, `--connector`/`--mcp` forwarding and Connect AI agents
([agent-connector.md](agent-connector.md#desktop-app)) are not needed for Alpha: the app
already serves the bridge endpoint, so an outside harness reaches the open app through
the connector installed by command (`npx gladoffice setup`, the Alpha path). The sidecar
needs the standalone connector build (Node single-executable application, about 100 MB
per target), which does not exist yet; it stays a Beta item.

## Acceptance (test names)

Scripts (`node --test apps/desktop/scripts/*.test.mjs`):
`the apps load templates, pictures and fonts from our own sites`,
`a local run may name other sites and gets a CSP for them`,
`the desktop build needs the converter package unless told to build without it`,
`the desktop and mobile apps build with the sites and allow only them in the CSP`,
`the app page is cross-origin isolated for the converter`,
`release asset names carry no version so the latest download links stay the same`,
`the Store package names every file type the installers open`,
`the Store package asks for full trust only and lists every interface language`,
`the Store package version ranks pre-releases below their release`,
`the Store package takes its identity from Partner Center or a check identity`,
`the Store layout holds the app, its logos and the manifest`,
`the release workflow packs the Store package on Windows and keeps it off the release`,
`a release whose version has no Store number goes on without the Store package`,
(`tools/ci/tests/release-check.test.mjs`) `a tester version is released on every system, though the Store has no number for it`,
`a build copies its packages, their signatures and the update feeds`,
`a feed naming another file, or no package at all, fails`,
`the release checksum file is signed with the updater key too`,
`a release publishes SHA256SUMS over its final assets, after the signing`,
`a release attests the build provenance of its packages`,
`the Install dialog's download links name exactly the release assets`,
`the Linux package is named gladoffice and its launcher shows GladOffice`,
`the installers and packages carry the owner's copyright line` (`© 2026 Tom Chen & GladOffice
contributors`; site-pages.md, Licences page),
`the release workflow builds Linux and Windows on release tags and uploads the named assets`,
`a release signs its update packages, publishes latest.json and builds the signed apt repository`
(both renamed for electron-builder's feeds in step 10); the packaging tests in
desktop-electron.md, Building the packages (step 8).
Window buttons (`apps/desktop/electron/window-buttons.test.ts`): `only Windows draws its own
window buttons over the bar`, `the Windows buttons follow the bar's colour, but not in a contrast
theme`.

Window (`apps/desktop/electron/window.test.ts`): `every close request waits for the page's
pending version`, `a remembered position is used only on a visible display`; the IPC gate's
window commands in desktop-electron.md, IPC calls.

File associations (format audit A7; `node --test
apps/desktop/scripts/file-associations.test.mjs`): `GladOffice owns its own formats and
names both forms macOS declares`, `every other format registers GladOffice only as
an alternate handler`, `GladOffice owns .gladaudio, both forms`, `the Windows installer hook
keeps the earlier default for every format GladOffice did not invent`, `another program whose
class has a plain name keeps its default and its class`, `updating and then uninstalling
leaves no own format pointing at a removed class`, `the Linux MIME definitions cover every
GladOffice format and MusicXML, nothing else`.

Native (`cargo test`, `native/core/src/launch_files.rs`):
`document_folders_given_at_launch_open_as_folders`,
`the_system_open_event_hands_over_document_folders_without_a_trailing_separator`,
`other_folders_stay_dropped_while_document_folders_pass`,
`launch_and_running_instance_deliveries_carry_the_folder_flag`.
Platform (`packages/platform/tests/desktop.test.ts`): `files and document folders the system
opens arrive as file and folder handles, at launch and while running`.

End to end: the Electron app's own Playwright project (`e2e/desktop/`, the step 1 probe and
the step 10 specs: desktop-electron.md, Tests) replaced the Tauri app's launch smoke test
(`scripts/smoke.mjs` through `tauri-driver` and `WebKitWebDriver`), deleted with the Tauri
project in step 9. It covers what that smoke test checked: the page is
cross-origin isolated, a new document opens in each editor, a second launch with a file
hands it to the running window, the window buttons, a `.docx` and a `.doc` given on the
command line open in Docs, and Updates and storage.

## Owner steps for updates (keys and secrets)

The keys were made on the build machine on 2026-11-10 and are not in git:
`../keep/desktop-updates/keys/` next to the checkout, where they stay. **One offline copy of
the whole folder** exists and is enough (decision 2026-12-23): a lost updater key means no
installed copy can ever update itself again; a lost apt key means every apt user must
fetch a new key by hand.

First make the GitHub Environment the `updates` job runs in: repository › Settings ›
Environments › New environment, named exactly `desktop-release`, with **Required
reviewers** the owner alone and **Prevent self-review** off, deployment branches and tags
limited to the tags `v*`. Then add the keys as that environment's secrets (Environment
secrets, not repository secrets, so no other job can read them):

| Secret of the Environment `desktop-release` | Value                                                      |
| ------------------------------------------- | ---------------------------------------------------------- |
| `DESKTOP_UPDATE_KEY`                        | the contents of `keys/updater.key`                         |
| `DESKTOP_UPDATE_KEY_PASSWORD`               | the contents of `keys/updater-key-password.txt`            |
| `APT_GPG_PRIVATE_KEY`                       | the contents of `keys/apt-key-private.asc` (no passphrase) |

The updater key is a minisign key (the one Tauri's updater used; its secrets were named
`TAURI_SIGNING_PRIVATE_KEY[_PASSWORD]` until 2026-12-14): the release workflow signs each
update package with it (`<asset>.minisig`) and `SHA256SUMS`. The public halves are in the repository: the updater key compiled into the
addon (`keys/updater.key.pub`; `PUBLIC_KEY` in `native/core/src/updates.rs`), the apt key in
`apps/desktop/apt/gladoffice.{gpg,asc}`. After a release: download the workflow artifact
`gladoffice-apt-repository` and deploy it to the Cloudflare Pages project for
`apt.gladoffice.com` (`wrangler pages deploy dist-apt --project-name gladoffice-apt --branch main`, a
project made once with the custom domain `apt.gladoffice.com`).

## Owner steps for the Microsoft Store

Everything else is in the repository; these steps need the owner's Microsoft account. Values
in the manifest are case-sensitive: paste them exactly.

1. **Developer account**: <https://storedeveloper.microsoft.com> › **Get started for free** ›
   **Individual developer** (free for individuals; a company account costs a one-time fee),
   then finish the identity check. The publisher display name chosen here is what the Store
   shows as the publisher.
2. **Reserve the name**: [Partner Center](https://partner.microsoft.com/dashboard) › **Apps
   and games** › **New product** › **MSIX or PWA app**, name `GladOffice`.
3. **Identity into the repository**: in the new product, **Product management** › **Product
   identity**, copy the three values into `apps/desktop/store.json` and commit:

   | Partner Center (Product identity)       | `apps/desktop/store.json` | Example form              |
   | --------------------------------------- | ------------------------- | ------------------------- |
   | Package/Identity/Name                   | `identityName`            | `12345TomChen.GladOffice` |
   | Package/Identity/Publisher              | `publisher`               | `CN=1A2B3C4D-…`           |
   | Package/Properties/PublisherDisplayName | `publisherDisplayName`    | the name from step 1      |

   Nothing goes into GitHub secrets: the Store signs the package, so there is no key or
   certificate to keep.

4. **Build**: run the desktop release with Windows on the release's tag, or on a branch at its
   commit to build without publishing (`gh workflow run desktop-release.yml --ref next -f
systems=windows`). When the run is done, download its workflow
   artifact `gladoffice-store-msix` (run page › Artifacts); it holds
   `GladOffice-windows-x64.msix`.
5. **First submission** (product › **Start your submission**):
   - **Pricing and availability**: Free; markets: all; visibility: public.
   - **Properties**: category Productivity, subcategory none; privacy policy URL
     `https://gladoffice.com/privacy`; website `https://gladoffice.com`; support contact the
     project's issue page or e-mail.
   - **Age ratings**: the questionnaire (no violence, no user-to-user content, no purchases);
     the result is usually "3+ / Everyone".
   - **Packages**: drop `GladOffice-windows-x64.msix`. Device families: Windows 10/11
     Desktop only. Partner Center checks that the identity matches step 3; it reports the
     restricted capability `runFullTrust`.
   - **Submission options** › **Restricted capabilities**, the reason for `runFullTrust`:
     "GladOffice is a desktop office suite (Win32, Electron) packaged with the
     Desktop Bridge. It runs as a full-trust desktop app to open and save the user's own
     documents in place anywhere on disk, register its file types, keep one window per user
     and read the user's AI key from Windows Credential Manager."
   - **Store listings**: one per language you fill in (the package offers all 21 interface
     languages; English is required, the rest optional). Per language: description (the
     download page's text), at least one screenshot (1366 × 768 or larger, PNG), the Store
     logos if asked (from `apps/desktop/scripts/app-icon.svg`), and the short description.
   - **Submit**. Certification takes from hours to a few days; the Store signs and publishes
     the package, and its page link (`https://apps.microsoft.com/detail/<Store ID>`, the Store
     ID is on Product identity) can go on the download page and README.
6. **Each later release**: product › **Update** (a new submission copied from the last),
   **Packages**: remove the old MSIX, upload the new one, submit. The version always grows
   with the app's ([Microsoft Store package](#microsoft-store-package-msix), Version), and
   installed copies update through the Store.
