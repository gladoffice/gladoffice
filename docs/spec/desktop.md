<!-- SPDX-License-Identifier: Apache-2.0 -->

# Desktop app

The desktop app (`apps/desktop`, a Tauri 2 shell around the static web build) ships with
the Alpha release for **Linux and Windows**; macOS moves to the Beta release (owner
decision, 2026-11-10; the app had been on hold since 2026-10-10). It is the full variant:
everything a document needs to open, edit, convert and save works offline once the app is
installed. Related specs: [desktop-file-access.md](desktop-file-access.md),
[desktop-network.md](desktop-network.md), [desktop-atomic-save.md](desktop-atomic-save.md),
[desktop-verification.md](desktop-verification.md), [desktop-ci.md](desktop-ci.md),
[desktop-native-notices.md](desktop-native-notices.md), git folders (a folder's history in
git, Alpha) in [git-folder.md](git-folder.md), the shared crate with the mobile
app in [mobile.md](mobile.md), and the connector sidecar in
[agent-connector.md](agent-connector.md#desktop-app).

## What the app carries

The app embeds the web build (`dist/`, Tauri's `frontendDist`) made by
`node scripts/app-web.mjs --desktop` (`apps/desktop/scripts/app-web.mjs`, the
`beforeBuildCommand`), the same script the mobile app builds with:

| Part                                                                                                                           | Where it comes from                                                           |
| ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| The shell, every editor and viewer, their WASM engines and PDF data                                                            | in the app                                                                    |
| The office converter (LibreOffice, `convert/`: Writer, Calc, Impress)                                                          | in the app; the build takes it from `GLADOFFICE_CONVERT_DIR`                  |
| OCR language data, all 21 languages (`pdf/tessdata/`)                                                                          | in the app                                                                    |
| Remove Background's model and the image editor's AI fill model, MI-GAN, and Smart Upscale & Enhance's, Real-ESRGAN (`cutout/`) | in the app (AI fill only when the `inpaint` pack was there at build)          |
| The image editor's Colorize model (DDColor tiny, 135 MB) and Smart Denoise model (NAFNet, 59 MB)                               | on first use, from `gladoffice.com/models/<sha>/`, checked, then kept         |
| Speech's model, its twelve voices and the G2P data (`tts/`)                                                                    | in the app (when the `tts` pack was there at build)                           |
| The onnxruntime-web runtime shared by those models and speech (`ort/`)                                                         | in the app                                                                    |
| Templates, their pictures, the image library                                                                                   | on use, from `tmpl0`, `img0`, `img1` and `img2.gladoffice.com`, as on the web |
| GladOffice fonts                                                                                                               | on use, from `font0` and `font1.gladoffice.com`, as on the web                |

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
model piece the site does not answer at its size` (`tools/tests/check-app-models.test.mjs`).
- **The sites.** `app-web.mjs` sets `GLADOFFICE_TEMPLATES_URL`, `GLADOFFICE_IMAGES_URL`
  (`img0`, `img1`, then `img2`, as the deploy) and `GLADOFFICE_FONTS_URL` (`font0`, then
  `font1`) to our own sites unless
  the environment names others (a local test), so `dist` has no `templates/` and no
  `fonts/` folder. The build's `dist-tmpl`, `dist-img*` and `dist-font*` folders are not
  part of the app. The CSP in `tauri.conf.json` is `BASE_CSP` with those sites added
  (`siteCsp`), and the mobile configurations inherit it.
- **The content origin** ([architecture.md](architecture.md), Outside content; owner
  decision, 2026-11-24). The frames that show content the app did not write (e-mail
  bodies, previews, notebook outputs, embeds, Present, Run script preview, Preview
  original animation) load their page from a second custom scheme, `gladoffice-content`
  (`gladoffice-content://localhost`; `http://gladoffice-content.localhost` on Windows and
  Android), an origin of its own. The pages and their headers come from the web build's
  `dist-usercontent/` (`desktop-headers.json`: each page's policy with its `sandbox`,
  isolation and CORP, without `frame-ancestors`); `build.rs` builds them into the binary
  and `src-tauri/src/usercontent.rs` serves them, and nothing else (`only the pages are
served and nothing outside them`, run by the release suite's `cargo test` and `cargo
clippy`). The app's CSP frames that scheme (`frame-src` in `BASE_CSP`).
- **No service worker.** The desktop page registers none (`registerServiceWorker` returns
  for `app === 'desktop'`): Linux's webview serves the app under a custom scheme, where
  workers do not run. A template, picture or font is then kept only in the webview's HTTP
  cache, so the first use of each needs the network; documents that use only system
  fonts and no library pictures work fully offline. A disk cache in the app's data
  directory is a Beta follow-up (TODO.md).
- **The converter needs `SharedArrayBuffer`.** The app answers every page with
  `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy:
require-corp` (`app.security.headers`), as `_headers` does on the web; the picture,
  template and font sites already send the CORS and CORP headers the web build needs
  under the same policy. Windows' WebView2 (`http://tauri.localhost`) then isolates the
  page, as Tauri documents for these headers (not yet checked on Windows: TODO.md).
  Linux's WebKitGTK does not: it delivers the headers and treats `tauri://localhost`
  as a secure context, but never makes its custom scheme cross-origin isolated (measured
  2026-11-10, WebKitGTK 2.52). So the app sets JavaScriptCore's
  `JSC_useSharedArrayBuffer=1` in its environment before the webview starts
  (`LINUX_WEBVIEW_ENV` in `src-tauri/src/linux_webview.rs`, with the video sink setting of
  [Linux media](#linux-media)), and the converter asks for shared memory,
  not for isolation (`sharedMemory` in `packages/office-convert`). The cost: without
  isolation a page that shares the web process could time memory reads with
  `SharedArrayBuffer`; the app loads only its own files and our sites, and third-party
  frames only for an embed the user added and previews.
- **The converter package.** `GLADOFFICE_CONVERT_DIR` must be set for a desktop build: to
  the converter package (`convert/` with `manifest.json`), or to an empty value for a
  quick local build without it. Unset, the build stops, so a release never ships without
  the converter by accident. On the build machine the package is
  `../convert-release-2026-11-13/convert`; CI downloads it from the release asset pinned
  in `apps/desktop/converter.json` ([Release workflow](#release-workflow)).

## Linux media

On Linux the webview (WebKitGTK) encodes and decodes video and sound through the system's
GStreamer; no encoder is bundled (design-animation.md, Encoding). Owner decision, 2026-12-02:
stay on Tauri and close the gaps with packaging, notices and fallbacks.

**Evidence** (real-engine probe, 2026-12-02, `../tmp/webkitgtk-probe/RESULTS.md`): Ubuntu
26.04, libwebkit2gtk-4.1-0 2.52.6 (what Tauri 2 / wry 0.57 links), GStreamer 1.28.2, Intel
Iris Xe with no VA-API driver.

| GStreamer packages                                               | H.264 encode | AAC encode                          | H.264 decode | the app's MP4 export                                                   |
| ---------------------------------------------------------------- | ------------ | ----------------------------------- | ------------ | ---------------------------------------------------------------------- |
| stock desktop: plugins-base, -good (+ -extra via gnome-snapshot) | no           | no                                  | no           | WebM (VP9 + Opus); an H.264 clip cannot be imported, its sound is lost |
| + gstreamer1.0-plugins-bad                                       | openh264enc  | voaacenc                            | openh264dec  | MP4, H.264 + AAC                                                       |
| + gstreamer1.0-libav only                                        | no           | no (WebKit never picks `avenc_aac`) | avdec_h264   | WebM                                                                   |
| + bad, ugly, libav                                               | x264enc      | voaacenc                            | avdec_h264   | MP4, H.264 + AAC                                                       |

libwebkit2gtk-4.1-0 depends on plugins-base and -good only; plugins-bad, -ugly and -libav
are Suggests (Recommends of ubuntu-restricted-addons, the installer's "third-party
software" box). AV1 is no fallback: stock Ubuntu has no AV1 element at all, libaom's
`av1enc` (plugins-bad) encodes at about 1/8 of H.264's speed, and WebKitGTK 2.52.6 neither
decodes AV1 with WebCodecs nor plays its own AV1 MP4. `VideoEncoder.isConfigSupported`
answered right on its first call with every package set (the `canPlayType` wake-up of
2026-11-13 is no longer needed there and stays, harmless). `OffscreenCanvas.convertToBlob`
asked for `image/webp` returns a PNG. Drawing a `<video>` decoded by `avdec_h264` or
`vp8dec` to a canvas (and `new VideoFrame(video)`) gives transparent black: in the app, clip
posters and timeline thumbnails came out solid black.

What the app does:

- **The .deb recommends `gstreamer1.0-plugins-bad`** (`bundle.linux.deb.recommends` in
  `tauri.conf.json`). A Recommends, not a Depends: apt installs it by default, yet a user
  who declines it (or a minimal system that installs no Recommends) still gets an app that
  opens documents and exports WebM. The H.264 and AAC elements it brings (openh264, vo-aacenc)
  are what the app needs; plugins-ugly and libav are not required. No RPM is built; were
  one added, Tauri's `bundle.linux.rpm.recommends` takes the Fedora names below.
- **The webview's environment** sets `WEBKIT_GST_DMABUF_SINK_DISABLED=1` next to
  `JSC_useSharedArrayBuffer=1`, before the webview starts and only when the user has not set
  it (`LINUX_WEBVIEW_ENV`, `src-tauri/src/linux_webview.rs`): without the DMA-buffer video
  sink `drawImage(video)` draws the picture (poster mean RGB sum 381 instead of 0). The MP4
  export decodes clips with WebCodecs and is unaffected.
- **Notices name the install command, only where it helps.** In the Linux desktop app only
  (the desktop app, its shell or an editor frame, whose `linux_distro` command answers
  `linux: true`: `linuxMediaHelp` in `@gladoffice/platform/desktop-media`; a browser, the
  Windows and macOS apps and an app too old for the command get nothing), a video export
  whose notice comes from an encoder that plugins-bad brings (WebCodecs has no H.264 encoder,
  so an MP4 became WebM: the `no-h264` note, set only when H.264 is refused at 1280 × 720 and
  30 fps too, so a size or frame rate the installed encoder does not take gets no advice,
  `noH264Encoder`; refused only at the export's size or frame rate, the note is `mp4-size`
  and the notice says "This browser cannot write MP4 at this size and frame rate, so the
  video was saved as WebM; a lower resolution or frame rate may give MP4." without advice,
  on the WebCodecs and the MediaRecorder route alike (`mp4FallbackNote`; MediaRecorder's
  WebM with no H.264 at all gets neither note);
  or no AAC encoder, so an MP4's sound is Opus)
  says "GladOffice cannot write MP4 on this computer yet" where a browser says "This browser
  cannot write MP4", and ends with "To add MP4 (H.264 and AAC), run `<command>` in a
  terminal, then restart GladOffice." with a **Copy command** button on the toast. The same
  notice, without the button, goes with the file that Batch convert writes (the workspace
  control's `exportAs` returns it in `notices`, the runner's result keeps it in the file's
  `notes`, and the Convert page lists each note once under Notes, conversions.md 10.3;
  owner decision, 2026-12-04), and a video
  that fell back to WebM is named `.webm` there (the dialog and Batch convert build the
  notice with one function, `exportNotice`; `export-formats.test.ts`: `Batch convert's video
notice carries the install advice the Export dialog shows`). The Video viewer's Save As MP4
  whose sound stays Opus adds the same advice to its Opus-sound notice, as the dialog decides
  (only where the advice brings AAC, never in an AppImage; the dialog's two sentences, copied
  with their translations into the viewer's dictionary as `installAdvice` and
  `installAdviceGeneric`; `plan.test.ts`: `the Opus-sound notice carries the install advice
where it brings AAC`; `encode-recorder.test.ts`: `Save As MP4 with Opus sound names the
install advice, and a failed lookup keeps the file`). The shell shows it once the file is written, without the button, and
  Batch convert lists it under Notes (owner decision, 2026-12-10). A video
  without sound, a clip shown as its poster and a sound left out can have other causes and
  get no advice. A video file that cannot be played is refused with "Could not add
  `<name>`: GladOffice cannot play its video on this computer yet." and the same advice when
  its container names an H.264 picture (`avc`; `probeCodecs`, nothing decoded, its length
  not computed); AV1, HEVC, ProRes and the rest, with AAC sound or not (the install does not
  make their picture playable), get "…GladOffice cannot play its video on this computer."
  without advice (a browser: "…this browser cannot play its video."). A file that could not be read
  at all (`mediaFromFile` rejects) says "Could not import `<name>`" with the error's details
  (`importMedia`, `packages/artboard/src/components/import-media.ts`). The command follows
  os-release's `ID` and `ID_LIKE`, read by the app's `linux_distro` command
  (`src-tauri/src/linux_webview.rs`, which also answers `VARIANT_ID`, whether
  `/run/ostree-booted` exists and whether `$APPIMAGE` is set):

  | family (`ID`/`ID_LIKE`)           | command                                                                   | checked                                                                                                                                                                                                                                                               |
  | --------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | debian, ubuntu (Mint, Pop!_OS, …) | `sudo apt install gstreamer1.0-plugins-bad`                               | measured                                                                                                                                                                                                                                                              |
  | fedora                            | `sudo dnf install gstreamer1-plugins-bad-free gstreamer1-plugin-openh264` | package lists only: openh264enc/dec come from Fedora's Cisco openh264 repository (enabled by default); Fedora ships no voaacenc, and whether WebKit takes bad-free's `fdkaacenc` for AAC is unverified (RPM Fusion's `gstreamer1-plugins-bad-freeworld` has voaacenc) |
  | arch                              | `sudo pacman -S gst-plugins-bad`                                          | package lists only                                                                                                                                                                                                                                                    |
  | anything else, openSUSE included  | "install your distribution's GStreamer "bad" plugins"                     | openSUSE: no command known to install cleanly (Tumbleweed's separate `gstreamer-plugin-openh264` wants another libopenh264 ABI than its openh264 repository has, and plugins-bad obsoletes it; Codex review, 2026-12-03)                                              |

  The generic advice, without a command or Copy button, also goes to: RHEL, CentOS and their
  rebuilds (`ID_LIKE` names fedora, but their repositories differ); an image-based Fedora
  (`VARIANT_ID` silverblue, kinoite, sericea or onyx, or `/run/ostree-booted`) and SteamOS
  (`ID=steamos`), which install no packages the usual way. An AppImage gets no install
  advice at all (below). On Fedora and the systems that name it in `ID`/`ID_LIKE` (its image-
  based variants, RHEL and its rebuilds) the advice promises no
  AAC: its packages bring no voaacenc, so the advice says "To add H.264 video, run
  `<command>` in a terminal, then restart GladOffice." (or the generic "To add H.264 video,
  install your distribution's GStreamer "bad" plugins…"), and the Opus-sound notice gets no
  advice (it would send the user round in a loop).

- **A clip's sound that cannot be decoded is named** in the export notice ("Some sounds
  could not be read and are left out: …"; video.md, 4), not dropped silently: a clip whose
  container has a sound track that the browser cannot decode is listed, a clip without
  sound is not. A clip's data URL with media type parameters (`data:video/mp4;codecs=avc1;…`,
  also a quoted list with a comma, `codecs="avc1,mp4a.40.2"`, and escaped quotes; RFC 2397,
  one parser for the app, `parseDataUrl` in `@gladoffice/platform/base64`, which `blobOf`
  and the sound decoders' `dataUrlBytes` use) is decoded in the page, never fetched (the app's Content-Security-Policy refuses a fetch of
  a `data:` URL; `blobOf`).

- **The AppImage carries its own GStreamer plugins, base and good only** (decision,
  2026-12-09). Without plugins it found none at all: its bundled `libgstreamer` looks for
  plugins next to itself, so on a stock Ubuntu 26.04 video export said "This browser cannot
  export video" (trial build, 2026-12-09). Pointing it at the system's plugins was rejected:
  the system's plugins are built against the system's GStreamer, not the AppImage's. Tauri's
  `bundleMediaFramework` copies every plugin of the folder `GSTREAMER_PLUGINS_DIR` names and
  points the AppImage's GStreamer at its own copies; the build fills that folder with the
  plugins whose source is `gstreamer`, `gst-plugins-base` or `gst-plugins-good`
  (`scripts/appimage-gst.mjs stage`, which reads each plugin's own source name), never
  `gst-plugins-bad`, `gst-plugins-ugly`, `gst-libav` or another source. The AppImage
  therefore writes WebM (VP9 + Opus) on every system, and MP4 only through OpenH264 from
  Cisco (below), whatever the system has installed; installing the distribution's bad
  plugins changes nothing for it, so its notices never advise it (decision, 2026-12-09;
  `MediaHelp.appimage`): an MP4 that became WebM says "GladOffice cannot write MP4 on this
  computer yet, so the video was saved as WebM." and "Turn on “OpenH264 Video Codec
  provided by Cisco Systems, Inc.” in Settings › Video export to write MP4." (where the
  switch is off), with no command and no Copy command; an MP4 with Opus sound gets no
  advice. Nor can it play an H.264 picture or AAC sound in a clip (no decoder in base or
  good; OpenH264 here only encodes): such a clip is refused with "…GladOffice cannot play
  its video on this computer." without advice, or loses its sound. Acceptance:
  `an AppImage is pointed to OpenH264, never to the distribution's plugins`
  (`export-formats.test.ts`), `an AppImage refuses an H.264 clip without install advice`
  (`codec-help.test.ts`), `an AppImage gets no install advice` (`desktop-media.test.ts`).
  **Their licences travel with them**: linuxdeploy copies the copyright files of the
  libraries it deploys, not of the plugins, so `stage` (at `.cache/gst-plugins`, which
  `tauri.conf.json` maps) also copies, for each plugin, its Debian package's
  `/usr/share/doc/<package>/copyright` (libgstreamer1.0-0, gstreamer1.0-plugins-base and
  -good, and the split packages built from them: gstreamer1.0-x, -gl, -alsa, -gtk3) to
  `doc/<package>/copyright`, with `doc/plugins.txt` naming each plugin's package; the
  AppImage carries that folder as `usr/share/doc/gladoffice/gstreamer/`. Acceptance: `every
bundled plugin carries its package's copyright file` (`appimage-gst.test.mjs`).
  After the build
  `scripts/appimage-gst.mjs verify` lists the AppDir's plugins and fails on any other source,
  on a plugin whose package or copyright file is missing from that folder,
  and when one the WebM export needs is missing (`coreelements`, `app`, `vpx`, `opus`,
  `matroska`). The release workflow and the release suite both stage and verify, and install
  `gstreamer1.0-plugins-base` and `-good` by name; a local AppImage build runs the same two
  steps around `tauri build` (Packages). A copyright file's references to `/usr/share/common-licenses/…`
  travel as `common-licenses/` beside it, and `verify` fails on one that is missing.

Acceptance: (`apps/desktop/src-tauri`, `cargo test`) `the_linux_webview_gets_shared_memory_and_a_drawable_video_sink`,
`reads_the_distribution_ids_from_os_release`, `reads_the_variant_of_an_image_based_fedora`,
`the_page_gets_the_fields_in_camel_case`; (`apps/desktop/scripts/release-assets.test.mjs`)
`the .deb recommends GStreamer's bad plugins for MP4 and H.264 clips`;
(`apps/desktop/scripts/appimage-gst.test.mjs`) `a plugin's source is read from its own
file`, `the AppImage stages and keeps only GStreamer's own, base and good plugins`;
(`apps/desktop/scripts/release-workflow.test.mjs`) `the AppImage bundles its staged
GStreamer plugins and the build verifies them`;
(`packages/platform/tests/desktop-media.test.ts`) `names the install command for the
distribution family`, `RHEL, CentOS, image-based Fedora and SteamOS get the generic advice`,
`an AppImage gets no install advice`, `Fedora gets no AAC promise`,
`openSUSE gets the generic advice: no command known to install cleanly`,
`parseDataUrl reads RFC 2397 with quoted values and escapes`, `the note an MP4 that became
WebM gets, on either route` (`encoder.test.ts`),
`helps only in the Linux desktop app, told by the app`, `gives the generic advice for an
unknown distribution`; (`packages/platform/tests/base64.test.ts`) `blobOf decodes a data
URL with media type parameters, never fetching it`; (`packages/artboard`)
`the Linux desktop app names the command that installs MP4 when MP4 falls back to WebM`,
`a browser keeps its wording when MP4 falls back to WebM`, `advice follows only notes that
missing codecs cause`, `Fedora gets no AAC advice for Opus sound, but keeps the H.264 advice`,
`advice that brings no AAC names H.264 only`,
`a size or frame rate the H.264 encoder refuses is not a missing H.264 encoder`,
`the Linux desktop app adds the install command for an H.264 clip, with Copy command`,
`reads the codecs from the file itself and Copy command copies the command`,
`an AAC sound does not bring the advice when the picture is another codec`,
`AV1, HEVC, ProRes and unreadable containers get no install advice`, `a video that could not
be read says Could not import, not that it cannot be played`,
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
  folder's history; Alpha never replaces a file for it. macOS shows the document folders as single documents (`src-tauri/Info.plist`).
- **One instance.** A second launch hands its files to the running window
  (`tauri-plugin-single-instance`) and exits. So the same-file lock (shell.md, Same file in
  several windows) is always granted here: a file already open switches to its tab.
- **Opening a file from the system.** Launch arguments (Linux, Windows: a double-click,
  Open with, or a path typed after `gladoffice`) and the macOS open event go through
  `openable_paths` / `openable_files` (`src-tauri/src/launch_files.rs`) and arrive as
  `open-files`, whether the app was running (the single instance's handler) or started for
  them (queued until the page asks, `get_launch_files`). Each entry is `{ path, folder }`:
  an existing file, or a document folder (a folder named `*.glad`, `*.gladdoc`,
  `*.gladsheet` or `*.gladaudio`, any case, holding a `mimetype` file as every folder form does, the path
  without a trailing separator), which is granted as a folder and opens as the package
  folder it is (gladdoc.md, Folder form), as from File › Open folder…. Any other folder
  (one so named without a `mimetype` file too), a missing path and an option (`-…`) are
  dropped. The page opens the entries one at a time, as dropped folders: one that cannot
  open says why and the others still open.
- **File associations** (format audit A7; owner answer 6 in git-folder.md) for every
  format the shell opens (`bundle.fileAssociations`: Word, Excel, PowerPoint, OpenDocument,
  RTF, CSV/TSV, PDF, `.glad`, `.gladdoc`, `.gladsheet`, `.gladaudio`, Markdown, text,
  `.gladmusic`, MusicXML, MIDI, ABC), in two groups:
  - **GladOffice's own formats** (`.glad`, `.gladdoc`, `.gladsheet`, `.gladaudio`,
    `.gladmusic`) are GladOffice's: `rank: "Owner"`; the four package formats also name their
    exported types (`contentTypes`, which macOS reads in place of the extension), two each,
    declared in `src-tauri/Info.plist`: the folder form (`com.gladoffice.glad`, `…gladdoc`,
    `…gladsheet`, `…gladaudio`, packages) and the ZIP form (`com.gladoffice.glad.zip`,
    `…gladdoc.zip`, `…gladsheet.zip`, `…gladaudio.zip`, conforming to `public.zip-archive` and `public.data`, same extension
    and MIME type), so on macOS a double-click opens either form. Their MIME types (each format's `mimetype` entry, or for `.gladmusic`
    `application/vnd.gladoffice.music+json`) are defined in
    `src-tauri/resources/gladoffice.xml`, which the `.deb` installs: the ZIP forms by their
    `mimetype` entry at offset 30 and their glob, `.gladmusic` by its glob as JSON.
  - **Every other format** registers GladOffice as a program that can open it, never in
    place of the program that has it: `rank: "Alternate"` on macOS; on Windows the NSIS
    installer's hook (`src-tauri/windows/file-associations.nsh`,
    `bundle.windows.nsis.installerHooks`) puts back the extension's earlier default class
    that Tauri's `APP_ASSOCIATE` replaced (or removes the default it wrote when there was
    none, so the machine-wide default, such as Office's, applies again) and lists
    GladOffice's class under the extension's `OpenWithProgids`. The class (ProgID) is the
    association's `name`, and every name says GladOffice (`Word document (GladOffice)`,
    `GladOffice text document`): Tauri writes and on uninstall deletes the class key of that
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
    the other formats and for GladOffice's own. Linux has no rank: the desktop file
    lists every MIME type and the desktop environment keeps the user's defaults. The
    Store package declares every type (MSIX, below); Windows asks the user before it
    changes a default for a packaged app.

  The `.deb` installs them with the desktop file and the MIME definitions; the NSIS
  installer writes them to the user's registry (`installMode: currentUser`, no
  administrator rights). An AppImage registers nothing by itself: the system's AppImage
  integration tool, if any, does that. Windows and Linux have no bundles: a document
  folder opens from the app, or when its path is given on the command line.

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
   no longer exists is skipped, and so is a missing or unreadable `last-folder.json`.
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

Acceptance. Native (`cargo test`, `src-tauri/src/start_folder.rs`):
`the_current_files_folder_comes_first`, `the_last_folder_comes_next`,
`a_folder_that_is_gone_is_skipped`, `a_relative_current_path_is_ignored`,
`documents_then_home_come_last`, `nothing_found_leaves_the_choice_to_the_system`,
`the_last_folder_is_kept_and_read_back`,
`a_missing_or_broken_last_folder_file_reads_as_none`,
`only_a_local_absolute_hint_is_looked_at`,
`documents_and_home_are_looked_up_only_when_needed`,
`a_folder_whose_name_is_not_unicode_is_skipped`,
`a_save_panel_that_appends_the_name_never_starts_inside_a_folder_of_that_name`,
`the_last_folder_record_is_readable_by_this_user_only`,
`clearing_the_last_folder_reports_a_record_it_cannot_delete`. Platform
(`packages/platform/tests/tauri.test.ts`): `Save As of a document with a file asks the
native dialog to start in that file's folder`, `a copy's Save As starts in its source
file's folder`, `a new document's Save As and an export send no current path`, `the open
dialog sends no current path`. Shell: `a copy’s Save As asks the dialog to start beside the
tab’s own file` (`apps/web/tests/workspace-save-as.test.ts`). Native, also:
`only_a_plain_suggested_name_reaches_the_dialog`,
`a_document_folder_starts_in_the_folder_that_holds_it`
(`start_folder.rs`), `the folder dialog starts where the document is`
(`packages/platform/tests/tauri-git.test.ts`), `keeping history asks the folder dialog to
start at the document` (`apps/web/tests/workspace-git-folder.test.ts`), `holds_matches_an_exact_grant_or_a_granted_folder_itself`
(`granted_paths.rs`).

## Window frame

The shell's top bar, the tab row, is the window's title bar (owner decision,
2026-11-10; [shell.md](shell.md#header), The bar is the title bar):

- **Windows and Linux**: the window has no native decorations (`decorations: false` in
  `tauri.conf.json`). The bar drags the window through Tauri's `data-tauri-drag-region`
  (`"deep"`: its empty parts; links, buttons, tabs and inputs stay controls) and maximises
  or restores on a double-click (`internal_toggle_maximize`); its own Minimize,
  Maximize/Restore and Close window buttons call the window plugin's `minimize`,
  `toggle_maximize` and `close` (which asks to close exactly as the system's button
  does; a close may wait for a git version still being made, git-folder.md, Saving), and
  the buttons follow `is_maximized` after every resize. The capability grants
  only these (`core:window:allow-minimize`, `allow-toggle-maximize`, `allow-close`,
  `allow-start-dragging`, `allow-internal-toggle-maximize`; the getters are in
  `core:default`).
- **Resizing without a frame** comes from Tauri itself: on Windows its runtime keeps the
  system's resize borders around an undecorated window (and its shadow, `shadow`
  defaults to on); on Linux it starts a resize drag (`gdk_window_begin_resize_drag`)
  from a press within 5 px of an edge or corner of the webview (`undecorated_resizing.rs`
  in `tauri-runtime-wry`). No resize handles of our own.
- **macOS** (Beta) keeps its traffic lights: `tauri.macos.conf.json` gives the same
  window `decorations: true`, `titleBarStyle: "Overlay"`, `hiddenTitle: true` and
  `trafficLightPosition` centred on the 45 px bar (shell.md, Header › Height); the page leaves them room.
- **Restored state** never brings the native title bar back: the window-state plugin
  saves and restores size, position, maximised, visible and full screen, not decorations
  (`window_state_flags`).
- **Checked under Xvfb with openbox (X11), 2026-11-10**: the buttons maximise, restore and
  minimise; a drag on the empty tab row moves the window; a press 2 px inside the
  bottom-right corner resizes it. A double-click on the empty row maximised in one run of
  two: the first press already hands the pointer to the window manager for the move
  (`start_dragging`), which may keep the second. Real desktops (GNOME, KDE; Wayland, X11;
  Windows 10 and 11) are still to check (TODO.md).
- **Windows 11 snap layouts** (the flyout on hovering Maximize) need the system to
  hit-test the button as `HTMAXBUTTON`, which a button drawn in the webview cannot answer
  without a native child window over it; Tauri 2.12 offers no such hook. Win+Z and
  dragging to a screen edge still snap. Left for Beta (TODO.md).

Acceptance: in [Acceptance](#acceptance-test-names) below, and the shell's in
[shell.md](shell.md#header).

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
  install** (AppImage, Windows), **Download** (a `.deb` without our apt source), or "update
  it with your system's software updater" (a `.deb` with it); then downloading, and ready
  ("installs the next time you start GladOffice").
- **Updates**, three choices kept by the app (`updates.json` in its config folder):
  **Check and install automatically** (the default), **Check and tell me**, **Don't
  check**. For a `.deb` a note says that it never updates itself. For the Microsoft Store
  package the three choices are hidden and one line says "Updated automatically by the
  Microsoft Store" (`appUpdatesStore`).
- **Storage**: the Install dialog's section (`StorageSection.svelte`), measured and
  cleared by the app: "Used about {size}" is everything in the app's data, local data,
  cache and config folders (`app_storage`); **Clear cached templates, fonts, pictures and
  music (about {size})** clears the webview's HTTP cache, where those live without a
  service worker (`clear_web_cache`: WebKitGTK's website data manager, WebView2's
  profile; the size is the cache folder, `WebKitCache` or `EBWebView/Default/Cache`);
  **Clear all data…** asks the same confirmation, then the page clears its storage and the
  app turns local agents off and stops them (their settings back to the defaults,
  docs/spec/ai-acp.md), deletes the keychain's AI entry, the update setting and any downloaded installer,
  the granted paths, the dialogs' last folder ([Dialog start folder](#dialog-start-folder))
  and every bit of the webview's data (`clear_app_data`), and Home
  reloads.
- **How to uninstall**, for the running package: Windows, Settings › Apps › Installed apps
  › GladOffice › Uninstall; `.deb`, `sudo apt remove gladoffice`; AppImage, delete the
  file (all three for a build of unknown kind).

Acceptance (`apps/web/tests/components/app-updates-dialog.test.ts`): `Updates and
storage shows the version, the update setting and how to uninstall this package`, `a
Store install names Windows for uninstalling and the Store for updates`, `a
.deb install names apt for uninstalling and its system updater for updates`, `the update
setting and a check for updates go to the app, and an update found can be installed`,
`clearing cached files asks the app and says how much it freed`. Native (`cargo test`):
`measures_each_folder_once_and_the_http_cache_alone`,
`the_http_cache_is_the_webviews_own_folder`.

## Updates

The app updates itself with Tauri's updater plugin (owner decision, 2026-11-10):

- **Source**: `https://github.com/gladoffice/gladoffice/releases/latest/download/latest.json`
  (`plugins.updater.endpoints`), written by the release workflow
  ([Release workflow](#release-workflow)). Every package it names is signed with the
  updater key (minisign); the app checks the signature against the public key in
  `plugins.updater.pubkey` before installing anything. The private key is a GitHub secret
  and never in the repository. `GLADOFFICE_UPDATE_URL` in the environment names another
  `latest.json` for a local test; the signature check is the same.
- **When**: ten seconds after start when the last check is a day old or more, then once an
  hour the app looks whether a day has passed (`check_due`); never with **Don't check**. A
  check by the button works with any setting. The requests are the app's own (Rust), not
  the webview's, so the CSP is unchanged ([desktop-network.md](desktop-network.md)).
- **What a new version leads to** (`action`, by the package the bundler wrote into the
  binary, `bundle_type()`):

  | Package                    | Check and install automatically                                                                                     | Check and tell me                      |
  | -------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
  | AppImage                   | downloads in the background and replaces the AppImage file; the new version runs from the next start                | a notice with **Download and install** |
  | Windows                    | downloads the installer in the background; the next start runs it (passive, `/P /UPDATE /R`), which reopens the app | a notice with **Download and install** |
  | `.deb` with our apt source | a notice: update with the system's software updater                                                                 | the same                               |
  | `.deb` without it          | a notice with **Download** (the release's `.deb` in the browser)                                                    | the same                               |
  | Microsoft Store (MSIX)     | no automatic check: the Store updates it; a check by the button: update with the system's software updater          | the same                               |

  A `.deb` never updates itself: apt owns its files. A waiting Windows installer is taken
  off the list before it runs, so a failed install does not repeat at every start, and is
  deleted when the app is already that version.

- **Notices**: an automatic check shows a notice only when it finds a version or a download
  is ready; one that finds nothing or fails stays quiet (the dialog shows it).
- **Checked 2026-11-11** (Linux, Xvfb): a 0.1.0 AppImage built to allow a local `http`
  endpoint, started with `GLADOFFICE_UPDATE_URL` naming a local `latest.json` for a signed
  0.1.1 AppImage, replaced its own file with 0.1.1 about 12 s after start, and the replaced
  file started; with the old AppImage's signature in place of the new one's the app logged
  "The signature verification failed" and left its file unchanged. The Windows installer
  was cross-built with its signature; its update at the next start is not yet run on
  Windows (TODO.md).

Acceptance (`cargo test`): `the_appimage_and_windows_installer_update_themselves_only_when_set_to_install`,
`a_store_install_never_updates_itself_nor_checks_by_itself`,
`a_deb_install_never_updates_itself`, `checks_once_a_day_and_never_when_turned_off`,
`the_setting_defaults_to_installing_automatically_and_survives_a_restart`,
`a_downloaded_installer_runs_once_and_only_when_newer`,
`an_update_waiting_for_the_next_start_is_not_downloaded_again`, `compares_versions_as_semver`,
`the_updater_checks_our_release_with_our_public_key`; (`apps/web/tests/desktop-updates.test.ts`)
`an update found is announced with what this package does about it`, `a check that finds
nothing or fails shows no notice, only a line in the dialog`.

## Apt repository

Like VS Code, the `.deb` offers GladOffice's own apt repository, so the system's software
updater keeps the app current (owner decision, 2026-11-10):

- **The question.** The package asks once through debconf, "Add the GladOffice repository
  for automatic updates?" (`gladoffice/add-repository`, boolean, default yes, priority
  high: a non-interactive install takes yes). A source file already there counts as yes
  without asking. Tauri's bundler takes no debconf files, so the release workflow adds
  `apps/desktop/apt/{templates,config,postinst,postrm}` to the built `.deb`
  (`scripts/deb-apt-source.mjs`: unpack, add, pack again with xz, which every dpkg reads).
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
  below `1.0.0`; the app, the tag and `latest.json` keep the semantic version.
  `deb-apt-source.mjs` sets it, `verify-deb.mjs` checks it, and `apt-repo.mjs` refuses a
  package whose version is not the tag's Debian form. Acceptance: `the produced .deb
versions rank alpha < beta < rc < 1.0.0 for dpkg` (tools/ci/tests/release-check.test.mjs).
- **The repository** (`scripts/apt-repo.mjs`, run by the release workflow): one suite,
  `stable`, component `main`, `amd64`, holding the newest version only:
  `dists/stable/Release`, `InRelease` and `Release.gpg` (signed with the apt key, an
  ed25519 OpenPGP key, `GladOffice packages <packages@gladoffice.com>`, fingerprint
  `43CC A919 DCAD 83F7 FA3F 37B0 7D37 911F 6046 EE4F`), `main/binary-amd64/Packages` and
  `Packages.gz`, the public key as `gladoffice.gpg` and `gladoffice.asc`, and a
  `_redirects` file that sends `pool/main/g/gladoffice/gladoffice_<version>_amd64.deb` to
  the tag's GitHub release asset with a 302, because a Cloudflare Pages file may not exceed
  25 MiB; apt follows the redirect. The output folder is `dist-apt`, hosted as its own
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
redirects the pool to the release asset`, `latest.json lists the AppImage and the Windows
installer with their signatures at the tag`.

## Packages

| System  | Package                             | Built                                                                                                                                 |
| ------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Linux   | AppImage (x86_64)                   | `bunx tauri build --bundles deb,appimage` on Linux, after `appimage-gst.mjs stage` and with `GSTREAMER_PLUGINS_DIR` set (Linux media) |
| Linux   | `.deb` (amd64)                      | the same run                                                                                                                          |
| Windows | NSIS installer (x64)                | on Windows, or cross-built on Linux (below)                                                                                           |
| Windows | MSIX (x64), for the Microsoft Store | the NSIS run's `gladoffice.exe`, packed by `makeappx` on Windows ([below](#microsoft-store-package-msix))                             |
| macOS   | `.dmg`                              | Beta; CI keeps building it as a check, not released                                                                                   |

All packages are unsigned for Alpha (no code signing); the update packages carry the
updater's own signature ([Updates](#updates)). The MSIX is signed by Microsoft when the
Store publishes it.

### Unsigned Windows installer

Windows SmartScreen warns about an unsigned installer it has not seen often: "Windows
protected your PC". To install: click **More info**, check that the app is GladOffice,
then **Run anyway**. The installer installs for the current user only and needs no
administrator rights. The download page and README say this next to the Windows link.
Windows signing (owner decision, 2026-11-25; not set up yet, TODO.md › Alpha): the app is
published as an MSIX through the Microsoft Store, which Microsoft signs at no cost, and the
exe and msi downloaded outside the Store are signed through SignPath Foundation (free for
open source, from GitHub Actions). Their publisher shows as "SignPath Foundation", and the
attribution line SignPath requires goes into README and NOTICE when it is set up. Until then
the installer stays unsigned as above.

### Microsoft Store package (MSIX)

The Store build is the same `gladoffice.exe` the NSIS installer carries (one binary with the
embedded web build; Tauri links the C runtime statically and WebView2's loader too, so the
package needs nothing else), in an MSIX the Store signs. An unsigned MSIX cannot be
installed outside the Store, so it is **not** attached to the GitHub Release: the release
workflow keeps it as the workflow artifact `gladoffice-store-msix`, and the owner uploads it
to Partner Center ([Owner steps for the Microsoft Store](#owner-steps-for-the-microsoft-store)).

- **Layout**: `node apps/desktop/scripts/msix.mjs <gladoffice.exe> <layout dir>` writes
  `gladoffice.exe`, `Assets/Square44x44Logo.png`, `Assets/Square150x150Logo.png`,
  `Assets/StoreLogo.png` (from `src-tauri/icons`, which `scripts/icons.mjs` makes with the
  other icons) and `AppxManifest.xml`. It runs anywhere (also on Linux from a cross-built
  exe).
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
  1.0.1999.0. Any other version fails the build and the release check
  (`tools/ci/release-check.mjs`) before anything is built.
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
  `bundle.fileAssociations`, with the same extensions, name and MIME type as the NSIS
  installer and the `.deb`; Windows passes the opened file on the command line, as for the
  NSIS install ([Native integration](#native-integration)).
- **At run time** the app knows it runs from a package (`GetCurrentPackageFullName`), whatever
  bundle type the binary carries, and reports the package `store`: the Store updates it, so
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

### Cross-building the Windows installer on Linux

Tauri's experimental Windows cross build works with `cargo-xwin` (which downloads the
MSVC CRT and Windows SDK headers at build time), clang/lld 21 and NSIS:

```sh
cargo install cargo-xwin --locked
rustup target add x86_64-pc-windows-msvc
# clang-cl, lld-link and llvm-rc on PATH; makensis on PATH with NSISDIR set
cd apps/desktop
GLADOFFICE_CONVERT_DIR=<converter package> bunx tauri build --runner cargo-xwin \
  --target x86_64-pc-windows-msvc --bundles nsis
```

Without system packages the tools can be unpacked from their `.deb`s
(`apt-get download clang-21 lld-21 libclang-common-21-dev nsis nsis-common`,
`dpkg-deb -x`), with `PATH` including `<root>/usr/lib/llvm-21/bin` and `<root>/usr/bin`.
Tauri does not pass `NSISDIR` on to `makensis`, so an unpacked NSIS needs a `makensis`
wrapper first on `PATH` that sets `NSISDIR=<root>/usr/share/nsis`. To reuse a `dist`
already built with the converter, add `--config '{"build":{"beforeBuildCommand":""}}'`.
Result (2026-11-10): the cross build works and gives an unsigned
`GladOffice_0.1.0_x64-setup.exe` of 198 MiB; it has not been run on Windows yet (TODO.md).
The release workflow builds on a Windows runner; the cross build is for checking a change
locally.

## Release assets

`apps/desktop/release-assets.json` is the one place that names the release assets. The
names carry no version, so
`https://github.com/gladoffice/gladoffice/releases/latest/download/<name>` always gives
the newest:

| Key              | Asset name                         |
| ---------------- | ---------------------------------- |
| `linux-appimage` | `GladOffice-linux-x86_64.AppImage` |
| `linux-deb`      | `GladOffice-linux-amd64.deb`       |
| `windows-setup`  | `GladOffice-windows-x64-setup.exe` |

`node scripts/release-assets.mjs <bundle dir> <out dir>` copies one build's bundles to
these names; the Install dialog's `DESKTOP_DOWNLOADS` (`apps/web/src/install-offer.ts`)
links them, and a test keeps both lists equal. The script fails when a kind has more than one file (a stale bundle) or no bundle
exists at all.
The Store's MSIX is not a release asset (nobody can install it unsigned); its name,
`GladOffice-windows-x64.msix`, is `asset` in `apps/desktop/store.json`
([Microsoft Store package](#microsoft-store-package-msix)).

## Release workflow

`.github/workflows/desktop-release.yml` runs on tags `v*` (and by hand): a Linux job
(Ubuntu 22.04, so the AppImage and `.deb` run on older glibc) and a Windows job download
the converter package pinned in `apps/desktop/converter.json` (tag, asset name, SHA-256),
verify its hash, build with `GLADOFFICE_CONVERT_DIR` set, inspect the `.deb`
(`verify-deb.mjs`), rename the bundles with `release-assets.mjs` and attach them to the
tag's GitHub Release. No code signing; with the updater key the AppImage and the
installer also get their updater signatures (`*.sig`, `createUpdaterArtifacts` turned on
by `--config` only then, so a pull request build needs no key), and an `updates` job
writes `latest.json` (`scripts/latest-json.mjs`) to the release and builds the signed
apt repository into the workflow artifact `gladoffice-apt-repository`. The `.deb` gets its
debconf question (`deb-apt-source.mjs`) before `verify-deb.mjs`. The Windows job also
stages the Store layout from the built `gladoffice.exe` (`scripts/msix.mjs`), packs it with
`makeappx` and keeps it as the workflow artifact `gladoffice-store-msix` (not on the
release). The converter package is uploaded once by hand
to that release (`gh release upload <tag> <asset>`); it changes only when the converter
does. On 2026-11-20 the pin moved from `convert-20261015.tar.gz` (tag `assets-20261015`) to
`convert-20261113.tar.gz` (tag `assets-20261113`, 108,602,949 B): the 2026-11-13 package the
web build carries, which also reads Pages, Numbers, Keynote, Visio and Publisher
([viewers.md](viewers.md), More formats). The tarball is that `convert/` folder packed as
`tar --sort=name --mtime='2026-11-13 00:00:00Z' --owner=0 --group=0 --numeric-owner -cf - convert | gzip -n -9`,
so packing the same folder again gives the same hash. A tag is built only after the release gate (`release-gate.yml`: the commit passed the
push tier and the full suite) and is smoke-tested before it is attached: the tag matches the
app's version, the web build in the packages opens Home and a file of each family, the
installed `.deb` passes `scripts/smoke.mjs` under Xvfb, and `latest.json` is checked
(`docs/testing/ci.md` › Release gate). The release suites (`release-suite.yml`, started by hand) build every
desktop package as a check, without the converter (`GLADOFFICE_CONVERT_DIR` empty); on
Windows that includes the MSIX, whose layout is also registered in developer mode and removed.

## Sizes

Measured on Linux, 2026-11-10 (`next` at `ebb9f55367` plus this work):

| What                                                        | Size                |
| ----------------------------------------------------------- | ------------------- |
| Embedded web build (`dist`), of which:                      | 316 MB, 1,862 files |
| the converter (`convert/`, packed pieces)                   | 114 MB              |
| editors, engines and WASM (`assets/`)                       | 113 MB              |
| Remove Background (`cutout/`)                               | 45 MB               |
| OCR data (`pdf/tessdata/`)                                  | 26 MB               |
| App binary with the embedded build (Linux; Windows `.exe`)  | 212 MB; 210 MB      |
| `.deb`                                                      | 198 MiB             |
| AppImage (also carries WebKitGTK and its libraries)         | 280 MiB             |
| NSIS installer                                              | 198 MiB             |
| Converter package release asset (`convert-20261113.tar.gz`) | 109 MB              |

The AppImage's own GStreamer plugins (Linux media; trial builds on Ubuntu 26.04,
2026-12-09) add 12,865,536 B (about 12.3 MiB): 371,014,136 B without them, 383,879,672 B with
the 109 core, base and good plugins (13 MB in `usr/lib/gstreamer-1.0`) and the libraries they
link; their copyright files and licence texts add 36,864 B more (383,916,536 B).

Git folders' `gix` (2026-12-01, [git-folder.md](git-folder.md)) adds about 1.6 MB to the app
binary: a release build of the same profile (`opt-level = "s"`, LTO, stripped) with the git
layer's calls is 1,914,560 B against 296,688 B without, on Linux.

Without the converter, OCR and Remove Background the packages would be about 170 MB
smaller; downloading them on first launch was rejected (What the app carries).
Speech (`tts/`, about 49 MB gzipped as served) and the AI fill model (14 MB) came after this
measurement and add about 63 MB to the embedded build when their packs are present; not
measured in a package yet. Smart Upscale & Enhance's model (2.4 MB, in git) came after it too.
Colorize's (135 MB) and Smart Denoise's (59 MB) models are not in the app (What the app
carries), so they add nothing.

## OpenH264 from Cisco

Owner decision, 2026-12-02 (Alpha). On Linux the webview writes H.264 only when the
system's GStreamer has an H.264 encoder (`gstreamer1.0-plugins-bad` or `-ugly`); without
one an MP4 export becomes WebM (design-animation.md, Encoding; the 2026-12-02 WebKitGTK
probe, `../tmp/webkitgtk-probe/RESULTS.md`). The .deb recommends plugins-bad, but an
AppImage, a minimal system or a user who declined the Recommends still lacks it. An
opt-in switch lets the app download **Cisco's OpenH264 binary from Cisco** at run time and
encode H.264 with it in the app's own Rust code, with no system package and no root.

**The licence** (`BINARY_LICENSE.txt` v1.0, kept verbatim as
`apps/desktop/openh264/BINARY_LICENSE.txt`). Cisco's AVC patent licence covers the binary
only under four conditions; how the app meets each:

| Condition                                                                                      | How                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Cisco's binary, downloaded separately to the user's device, never combined first            | The app downloads Cisco's own file from `ciscobinary.openh264.org` to the user's app data. No installer, package, pack, release asset, CI cache or repository ever holds it; the app never builds or patches it. |
| 2. The user can enable, disable and re-enable it                                               | The Settings switch (below), off by default. Off deletes the file; on again downloads it again.                                                                                                                  |
| 3. Where the user controls it, the text "OpenH264 Video Codec provided by Cisco Systems, Inc." | The switch's label is exactly that text, never translated (`OPENH264_CREDIT` in `@gladoffice/platform/desktop-openh264`).                                                                                        |
| 4. The licence text and this condition where licensing information is shown                    | The Licences page has an OpenH264 section linking the full text, served as `licenses/OPENH264-BINARY-LICENSE.txt` (`apps/web/config/licenses-output.ts`); the Settings section links it.                         |

The patent notice limits the licence to personal use and uses that earn no money; the
Settings hint says so in one sentence, and an export the user makes for pay needs the
WebView's H.264 (the system's GStreamer) or their own licence. The app tells no one that
the codec was turned on.

**Platforms.** Linux only, x86_64 and aarch64 (`linux64` and `linux-arm64` binaries).
Windows' WebView2 encodes H.264 with Media Foundation and macOS's WKWebView (Beta) with
VideoToolbox, so their MP4 never needs it, and the switch is not shown there (an N edition
of Windows without the Media Feature Pack lacks H.264 and gets WebM with the notice;
revisited if users report it). The mobile apps do not offer it.

**The switch.** Settings → **Video export**, a section of its own in the desktop app on
Linux, after Motion and before Back up (`SettingsOpenH264.svelte` in `apps/web`):

- a checkbox labelled "OpenH264 Video Codec provided by Cisco Systems, Inc.", off by default;
- under it the hint "Lets GladOffice export MP4 (H.264) on this computer when the system has
  no H.264 encoder. Turning it on downloads the codec from Cisco (about 0.6 MB); turning it
  off deletes it. Cisco's licence covers personal use and uses that earn no money." with a
  **Licence** link to the Licences page's OpenH264 section (in the desktop app a page opens
  no window of its own, so a plain click asks the app, `openh264_licence`, to open
  `https://gladoffice.com/<lang>/licenses#openh264` in the system's browser; nothing else
  can be opened that way);
- turning it on first asks, in the shell's confirmation dialog (`askConfirm`, the shared
  dialog frame; owner decision, 2026-12-03): title "Download OpenH264 from Cisco?", text
  "GladOffice will connect to ciscobinary.openh264.org and download Cisco's H.264 encoder
  (about 0.6 MB) to export MP4. Nothing is sent except the app's name and version.", buttons
  **Download** (primary) and **Cancel**. Cancel (or closing the dialog) leaves the switch
  off and makes no request. There is no system-wide install and no detection of a system
  OpenH264 (owner, 2026-12-03). Try again and the download after an update that pins a new
  version do not ask again: the switch is still on;
- a status line (`aria-live`): "Downloading from Cisco…", "Ready · version 2.7.0", or "Could
  not download or load it: {reason}" with **Try again**. While it downloads the checkbox is
  disabled.

**Turning it on** (`openh264_enable`): the app writes its consent mark (`on`) in
`<app local data>/openh264/`, downloads the pinned file for its architecture over HTTPS
(`https://ciscobinary.openh264.org/libopenh264-2.7.0-linux64.8.so.bz2`; reqwest with
rustls, HTTPS only, no redirect, 60 s, at most 4 MiB, User-Agent `GladOffice/<version>`, no
other data), checks the SHA-256 (the `sha2` crate, 0.10.9, already in the Linux graph
through keyring; owner decision, 2026-12-02) of the `.bz2` against the pin before anything reads it,
unpacks it with the system's libbz2 (loaded at run time like the codec; every Linux desktop
has `libbz2.so.1.0` or `libbz2.so.1`), checks the unpacked library's size and SHA-256
against the pin (Cisco's own published `.signed.sha256.txt` value), writes it, then loads it (`dlopen`, `RTLD_NOW | RTLD_LOCAL`) and checks that
`WelsGetCodecVersionEx` reports the pinned version. A file that fails any check is deleted
and never loaded. The library is loaded from the very bytes that passed the check: they go
into a sealed in-memory file (`memfd_create`, sealed against writes, `dlopen` of
`/proc/self/fd/N`), never from the path, which another program could replace in between.
The folder is the app's own: its files (`on`, `failed`, `libopenh264-*.so`) are read and
written with ordinary file calls, and other local programs are outside the threat model
(owner decision, 2026-12-07). The library is read only when it is a regular file of the
pinned size, so a larger file is never read; a file that fails its hash at the next load
(a write cut short, say) is deleted and downloaded again. A successful install forgets the
failure note. An empty answer from Cisco (a 204, an empty 200) is a failure. Installs run one
at a time; a download that finishes after the switch was turned off installs nothing; a
success forgets any failure, and a failure is kept only while no good file is installed, so
an older failure never undoes a newer success. **Turning it off** (`openh264_disable`) ends
an encoding session, unloads the library and deletes the app's own files and the folder;
Updates and storage → Clear app data does the same (consent and file deleted) and reports a
file it could not delete instead of claiming success; the switch then shows off. The
status (`openh264_status`, and `openH264On` built on it) is a pure read: it loads, deletes and
writes nothing; checking and loading the file is a refresh's work, under the one lock with
every other change (on, refresh, off, Clear app data, install), and an install checks the
consent just before it writes. When the failure note itself cannot be written the failure is kept in memory, so that run
retries nothing by itself. Clear all data shows what it could not clear ("Some data could
not be cleared: {reason}", `installClearAllFailed`). **Try again** repeats the action that
failed: after a failed turning off it turns off again, never on. Only the
user's own action (turning it on, Try again: `openh264_enable`) writes the consent mark: the
download an export or Settings starts by itself after an update (`openh264_refresh`) runs
only where the mark is on disk and no failure stands, and never makes it, so it cannot undo
a turning off or Clear app data.

**Pins and updates.** The pins live in `apps/desktop/src-tauri/src/openh264/mod.rs`
(`PINS`): per architecture the file name, the `.bz2`'s SHA-256 (measured when pinned), the
library's SHA-256 (Cisco's published value, which matched) and its size. Pinned 2026-12-02:

| Architecture | File                                     | `.bz2` SHA-256                                                     | Library SHA-256 (Cisco)                                            | Size      |
| ------------ | ---------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ | --------- |
| x86_64       | `libopenh264-2.7.0-linux64.8.so.bz2`     | `44ad0dd2c5af2bac84d26f89f2eb4e268708b8739323d15d33837f7221ce4980` | `1522f873a482923c5ec018a4415e1866898197528828c50f90fd300c94620df3` | 1,701,040 |
| aarch64      | `libopenh264-2.7.0-linux-arm64.8.so.bz2` | `74c7a1d02003d80daf2b4bc7bbb02f73e5548debd4c158b495e1f83d80ebd136` | `9ac664b0154fd0868491c2a904397b8a05779874c0603b8b1f16ad15de1ffd82` | 1,505,912 |

Cisco's "signed" checksum files are plain text (no signature to verify), so the pin is the
trust anchor: a new version is pinned by hand in a release (download, compare with Cisco's
published SHA-256, record both hashes here and in `PINS`), never fetched as "latest". Each
start of an encoding session checks the file on disk against the pin before loading it.
When an app update pins a newer version, the file on disk no longer matches: the switch
stays on (the user's consent stands), the status reads as not ready, and the next MP4
export that needs it or the next opening of Settings downloads the pinned version, as on
turning it on. The ABI of soname 8 is what the FFI declares; a pin with another soname needs
the FFI checked against that version's headers.

**Failures.** Offline, a refused or timed-out request, a hash mismatch, a missing libbz2 or
a library that does not load leave the switch on with the status line naming the reason
and **Try again**; nothing is retried by itself, also after a restart (the reason of a failed
download or load is kept as `failed` in the folder until Try again or turning it off). An export then writes WebM as before and
its notice adds "OpenH264 from Cisco could not be downloaded or loaded, so it was not
used; see Settings › Video export." When the switch is off and MP4 fell back to WebM, the
Linux desktop app's notice adds "Or turn on “OpenH264 Video Codec provided by Cisco
Systems, Inc.” in Settings › Video export to write MP4."

**The encode path.** WebKitGTK's WebCodecs cannot use a library the app downloads, so the
frames go to native code:

- **Order** (`chooseEncoder`, `packages/artboard/src/export/video/encoder.ts`): for MP4,
  WebCodecs H.264 → OpenH264 (switch on and loaded; `openh264` in `EncoderEnv`) → WebM
  (VP9, AV1, VP8) with the fallback notice → MediaRecorder. WebM and GIF never use it.
  It needs no `VideoEncoder` (the frames reach it as I420 bytes), so it is offered also
  where the webview has none (also in Batch conversion, the AI's export and the SVG editor's
  headless export, which ask `openH264On` from `@gladoffice/platform/desktop-openh264`;
  Batch only for an editor's MP4 export, never a video file's Save As, whose viewer uses the
  webview's encoders); it
  is offered only for a size OpenH264 2.7.0 encodes (even sides from 16 to 4096 px, at most
  36,864 macroblocks: `openH264Fits`), else the export writes WebM as without it. The SVG
  editor's MP4 export takes it the same way (`nativeH264`, `useOpenH264` from
  `@gladoffice/artboard/video-encoder`) and says "Encoded with {credit}" in its notice
  (`export.video.openh264`).
- **Mediabunny's custom encoder.** The export keeps its pipeline: frames are drawn, turned
  into limited-range BT.709 I420 (`i420.ts`) and handed to Mediabunny's `VideoSampleSource`
  for codec `avc`. For an OpenH264 export the page registers a `CustomVideoEncoder`
  (`openh264.ts`, Mediabunny's `registerEncoder`; it answers `supports` only while that
  export runs, and only for Mediabunny's bitrate candidate, so the export's quality setting
  is the encoder's bitrate, and only for a config carrying the export's content hint
  `gladoffice-openh264`, so another export's capability probe, which Mediabunny caches, is
  never answered by it), which sends each sample's I420 bytes to the app and hands Mediabunny the
  Annex B access unit it gets back; Mediabunny takes SPS and PPS from the first key frame
  for the `avcC` box and writes length-prefixed samples, the `colr` box from the
  sample's colour space, and the sound track as for every MP4.
- **The wire** (`@gladoffice/platform/desktop-openh264`): `openh264_start` with the size,
  frame rate and bitrate answers a session id; `openh264_encode` takes the frame as the raw
  invoke body (no JSON: about 1.4 MB at 720p, 3.1 MB at 1080p) with `session`, `key` and
  `timestamp` headers and answers raw bytes, a flag byte (1 = key frame) and the access unit
  (empty when the encoder skipped the frame); `openh264_finish` ends the session. Tauri's
  raw IPC needs no shared memory; one frame is in flight at a time, so memory stays at two
  frames.
- **The encoder** (`src-tauri/src/openh264/ffi.rs`): `WelsCreateSVCEncoder`, `Initialize`
  with `SEncParamBase` (camera video, real time: OpenH264 2.7.0 refuses the non-real-time
  usage, found in the 2026-12-03 real run; with frame skipping off no frame is dropped; bitrate mode at the export quality's
  bitrate; the frame rate), frame skipping off, trace level quiet, I420 input; Mediabunny's
  key frame requests (one a second) become `ForceIntraFrame(true, -1)` (2.x's
  `bIDR, iLayerId`; -1 is every layer). OpenH264 writes
  Constrained Baseline with CAVLC: larger files than WebCodecs' High profile at the same
  quality. The commands run on Tauri's async runtime, never the main thread; a session
  holds one encoder, and every pointer the library returns is read within its call.
- **Where it runs.** On the page (the editor's frame), not in the export worker: a worker
  has no IPC. The page draws and converts each frame and yields to the editor every 30
  frames, as the WebKit fallback on the page already does.
- **Cancel.** Cancelling the export cancels Mediabunny's output, which closes the custom
  encoder (`openh264_finish`). A Cancel while the export waits for a download from Cisco
  ends the wait at once. One export encodes at a time: a second one is refused with
  "Another video export is using OpenH264. Try again when it has finished." while the
  first one's session has encoded in the last 30 s; a session idle longer (a page that
  went away) gives way to the next.
- **Sound.** As for any MP4 (video.md, 4): AAC where the WebView encodes it, else Opus;
  the AAC-LC encoder in WebAssembly being built (`../tmp/aac-wasm/`) will plug in the same
  way, as a Mediabunny custom audio encoder.
- **Notice.** An export written by OpenH264 says "Encoded with OpenH264 Video Codec
  provided by Cisco Systems, Inc." in its notice.
- **Speed** (the real run, 2026-12-03, x86_64 build machine at load about 50-65): the
  download from Cisco (628,667 bytes) took 0.9-2.5 s; OpenH264 encoded 1280 × 720 frames
  at 22-28 fps (150 frames in 5.3 s), well ahead of the page drawing them (about 4 fps at
  720p in the WebKitGTK probe), so the encoder adds little to an export's time.
- **The real run** (2026-12-03, headless): the Rust path of `openh264_enable` downloaded
  the pinned x86_64 file from Cisco, both hashes and the size matched, the library loaded
  and reported 2.7.0; 150 frames went through `H264::encode`; the app's own custom encoder
  (`encoderClass`) and Mediabunny wrote the MP4, which `tools/verify-mp4.mjs` passed (H.264
  Constrained Baseline yuv420p, 1280 × 720, 30 fps, 5.000 s, full decode, seeks, no black or
  frozen stretch); turning it off deleted the folder. The Settings switch, the confirmation
  dialog (Cancel makes no request) and Download → "Ready · version 2.7.0" were seen in the
  debug app; a full export through the app's window was not run (no headless display on the
  build machine).

**Network.** This is the one request to a site that is not ours or the user's AI provider
(architecture.md, No third-party requests at runtime: owner-approved exception), made only
after the user turns the switch on, and only for the pinned file (desktop-network.md).

Acceptance (test names). Rust (`cargo test`, `src/openh264/`; the hash and libbz2 checks on Linux):
`unpacks_with_the_system_libbz2_to_exactly_the_pinned_size`, `a_download_is_installed_only_when_both_hashes_and_the_size_match`,
`a_file_that_fails_a_check_is_deleted_and_never_loaded`,
`turning_it_off_deletes_the_folder_and_turning_it_on_again_downloads_again`,
`only_linux_x86_64_and_aarch64_are_offered`,
`the_pinned_urls_are_cisco_https_and_name_the_pinned_version`,
`the_encoder_is_set_up_for_i420_without_frame_skipping_or_logging`,
`a_key_frame_request_forces_an_idr`, `the_access_unit_joins_every_layer_s_nal_units`,
`a_skipped_frame_answers_no_bytes`, `a_frame_of_the_wrong_size_is_refused`,
`finishing_destroys_the_encoder`, `a_library_is_loaded_from_sealed_memory_not_from_its_path`,
`the_library_is_loaded_from_the_bytes_that_passed_the_check`,
`a_file_far_larger_than_the_pin_is_refused_without_reading_it`,
`turning_it_off_during_a_download_wins`, `clear_app_data_turns_it_off_and_deletes_the_codec`,
`a_second_export_is_refused_while_the_first_one_encodes`,
`a_failed_download_is_remembered_and_not_retried_by_itself_after_a_restart`,
`the_licence_link_opens_only_the_sites_licences_page`,
`the_bytes_to_load_are_sealed_against_any_change`, `an_older_failure_never_overrides_a_newer_success`,
`an_empty_answer_from_cisco_is_a_failure`, `the_exports_refresh_never_gives_consent`,
`clear_app_data_reports_files_it_could_not_delete`,
`a_library_that_fails_to_load_is_remembered_across_a_restart`, `the_status_read_changes_nothing`,
`an_install_writes_only_where_the_consent_is`,
`a_failure_the_note_cannot_keep_still_stops_automatic_retries_in_this_run`.
Platform (`packages/platform/tests/desktop-openh264.test.ts`): `offers OpenH264 only in the
desktop app`, `sends a frame as the raw body and reads the key flag and the access unit`,
`opens the Licences page's OpenH264 section through the app (the webview opens no window)`,
`an export's refresh is its own command, which never gives consent`, `tells whether the
switch is on (and not failed) without downloading anything`, `the credit is Cisco's exact text`.
Artboard (`packages/artboard`): `MP4 uses OpenH264 only when WebCodecs cannot write H.264`,
`WebM never uses OpenH264`, `an OpenH264 export runs on the page and names Cisco in the
notice`, `the custom encoder hands Mediabunny Annex B packets with the decoder config
first`, `the notice offers the switch when MP4 fell back and OpenH264 is off`, `the notice
says OpenH264 could not be used when it is on but failed`, `takes the bitrate candidate, so
the quality setting reaches the encoder`, `MP4 uses a ready OpenH264 where the browser has
no VideoEncoder`, `a size OpenH264 cannot encode is left to WebM`, `Cancel does not wait for
a download from Cisco`, `another export's capability probe never sees the encoder, so no
answer is cached wrong`.
SVG editor (`apps/svg/src/io/video-export.test.ts`): `an MP4 takes the desktop app's
OpenH264 as the slides' export does, and gives it back`.
Shell (`apps/web`): `Settings shows the OpenH264 switch only in the Linux desktop app`,
`turning the switch on first asks to download from Cisco; Cancel makes no request`,
`turning the switch on downloads and shows the version; off deletes`, `the Licence link
opens the Licences page through the app`, `a first turning on that fails shows the reason
and Try again`, `the Licences page links Cisco's licence text`, `an MP4 target is converted
without a VideoEncoder where the desktop app's OpenH264 is on` (`tests/convert-runner.test.ts`),
`Try again after a turning off that failed turns it off again, never on`, `Clear all data
says what it could not clear instead of failing silently` (`tests/components/storage-section.test.ts`).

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
(`tools/ci/tests/release-check.test.mjs`) `a version the Store package cannot carry is refused before anything is built`,
`a build copies each bundle it made to its release asset name`,
`a stale second bundle or no bundle at all fails instead of picking one`,
`the Install dialog's download links name exactly the release assets`,
`the Linux package is named gladoffice and its launcher shows GladOffice`,
`the installers and packages carry the owner's copyright line` (`© 2026 Tom Chen & GladOffice
contributors`; site-pages.md, Licences page),
`the release workflow builds Linux and Windows on release tags and uploads the named assets`,
`a release signs its update packages, publishes latest.json and builds the signed apt repository`,
`the Linux and Windows window has no native title bar and macOS keeps its traffic lights over
the tab row`, `the window may minimize, maximize, close and be dragged from the page and
nothing more`.

File associations (format audit A7; `node --test
apps/desktop/scripts/file-associations.test.mjs`): `GladOffice owns its own formats and
names both forms macOS declares`, `every other format registers GladOffice only as
an alternate handler`, `GladOffice owns .gladaudio, both forms`, `the Windows installer hook
keeps the earlier default for every format GladOffice did not invent`, `another program whose
class has a plain name keeps its default and its class`, `updating and then uninstalling
leaves no own format pointing at a removed class`, `the Linux MIME definitions cover every
GladOffice format the desktop file names`.

Native (`cargo test`): `the_linux_webview_gets_shared_memory_for_the_converter`,
`the_restored_window_state_never_brings_the_title_bar_back`;
`launch_files.rs`: `document_folders_given_at_launch_open_as_folders`,
`the_system_open_event_hands_over_document_folders_without_a_trailing_separator`,
`other_folders_stay_dropped_while_document_folders_pass`,
`launch_and_running_instance_deliveries_carry_the_folder_flag`.
Platform (`packages/platform/tests/tauri.test.ts`): `files and document folders the system
opens arrive as file and folder handles, at launch and while running`.
Converter (`packages/office-convert/tests/convert.test.ts`): `runs where shared memory
exists without cross-origin isolation, as in the Linux desktop app`.

Launch smoke test (`apps/desktop/scripts/smoke.mjs`, Linux, under `Xvfb`, through
`tauri-driver` and `WebKitWebDriver`): the built app starts and the page has
`SharedArrayBuffer`; a new document opens in each of the seven editors (Docs, Sheets,
Slides, PDF, Design, Code, Music); a second launch with a file hands it to the running
window and exits; the window has no native title bar and the tab row's buttons maximize,
restore and minimize it (this needs a window manager on the display, such as `openbox`,
unpacked like the others, and `GDK_BACKEND=x11`: unset, GTK opens the window on the
desktop's own Wayland session, `$XDG_RUNTIME_DIR/wayland-0`, even without `WAYLAND_DISPLAY`); a `.docx` and a `.doc` given on the command line open in Docs, the `.doc`
through the bundled converter with its text on the page; About offers **Updates and storage**,
which shows the app's version, the storage it measured and the update setting, and
clearing the cached files reports what was freed (13 checks, 2026-11-11). `SMOKE_SCREENSHOT=<file.png>`
keeps the window on a failure. tauri-driver listens on port 4350 unless `--port` names another
(`the smoke test uses port 4350 unless --port names another`,
`scripts/release-workflow.test.mjs`); the release workflow passes the app alone. Neither tool is a dependency of the repository:
`cargo install tauri-driver --locked`, and `WebKitWebDriver` from the distribution
(`webkitgtk-webdriver` on Ubuntu; without root, `apt-get download` and `dpkg-deb -x`, as
`Xvfb` from `xvfb`). Passed 2026-11-10 on Ubuntu 26.04 (WebKitGTK 2.52.6), 11 checks (12
with the window frame, under Xvfb, openbox and `GDK_BACKEND=x11`),
against the release binary. Against the AppImage the first nine pass; the relaunch checks
cannot run there, because closing a driver session stops only the AppImage's runtime and
leaves the app running, so the next launch hands its file to that orphan (one instance).

## Owner steps for updates (keys and secrets)

The keys were made on the build machine on 2026-11-10 and are not in git:
`../keep/desktop-updates/keys/` next to the checkout. **Back up the whole
folder offline (two copies) before the first release**: a lost updater key means no
installed copy can ever update itself again; a lost apt key means every apt user must
fetch a new key by hand.

| GitHub secret (repository › Settings › Secrets and variables › Actions) | Value                                                      |
| ----------------------------------------------------------------------- | ---------------------------------------------------------- |
| `TAURI_SIGNING_PRIVATE_KEY`                                             | the contents of `keys/updater.key`                         |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`                                    | the contents of `keys/updater-key-password.txt`            |
| `APT_GPG_PRIVATE_KEY`                                                   | the contents of `keys/apt-key-private.asc` (no passphrase) |

The public halves are in the repository: the updater key in `tauri.conf.json`
(`plugins.updater.pubkey`, also `keys/updater.key.pub`), the apt key in
`apps/desktop/apt/gladoffice.{gpg,asc}`. After a release: download the workflow artifact
`gladoffice-apt-repository` and deploy it to the Cloudflare Pages project for
`apt.gladoffice.com` (`wrangler pages deploy dist-apt --project-name gladoffice-apt`, a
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

4. **Build**: tag the release as usual. When the Desktop release run is done, download its
   workflow artifact `gladoffice-store-msix` (run page › Artifacts); it holds
   `GladOffice-windows-x64.msix`. Without a release, run the workflow by hand
   (`gh workflow run desktop-release.yml --ref next`) for a package to upload.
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
     "GladOffice is a desktop office suite (Win32, Tauri with WebView2) packaged with the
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
