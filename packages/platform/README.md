<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice browser platform

`@gladoffice/platform` is the browser-only operating-system boundary. Importing it opens no database, makes no network request, requests no permission, and loads no editor or WASM engine. Production code uses native browser APIs; no runtime dependencies, Electron, filesystem paths, `Buffer`, Node built-ins or remote services are required.

Many subpaths load on their own, without the root; the ones that matter are described below, and `package.json` lists them all.

## Editor integration

Import `platform`, `EditorContext`, `EditorHandle`, `OfficeFile` and `EditorKind` from the package root. Editors export `mountEditor(container, context)`. Keep editor IDs stable across serialization, notify `context.onDirty`, and return serialized bytes from `EditorHandle.save()`; the shell decides when to persist or download them. Exports (a PNG, a PDF, a copy in another format) go through `context.exportFile`, which the shell always provides; editors never call `platform.files.export` themselves. Do not pretend that an unsupported desktop capability succeeded. Use `UnsupportedCapabilityError` for explicit errors and remove or disable irrelevant UI.

Use opaque `OfficeFile.id` values everywhere that desktop code used a path. `files.get(id)` reads the browser's imported/saved snapshot, not whatever a physical file has become in another application. Reopening through the picker reads fresh disk content. The platform never decodes or repacks document bytes. This preserves unchanged ZIP containers, unknown OOXML parts, compression choices, and binary contents exactly; edited engine serialization is the editor's responsibility.

`files.open({ accept: ['.docx', '.xlsx'], multiple: true })` uses native handles when available, otherwise a file input. Cancellation returns `[]`. `files.fromFile(file)` supports drag/drop. The same native handle reuses its browser ID; different files with identical names remain separate.

`files.save(file, { saveAs: true })` prompts for a new destination when supported. Ordinary Save reuses a handle, including handles restored from IndexedDB. Save errors and denied permissions reject. Save-picker cancellation rejects `PlatformCancelledError`; use `isPlatformCancellation` to avoid an alarming error banner for a user cancellation. Neither cancellation nor failed native writes trigger a surprise fallback download.

A browser without File System Access starts a download. The returned `OfficeFile` alone does not prove persistence on disk. Inspect `files.lastSaveResult(id)`:

- `method: 'file-system'`: the writable stream was closed successfully.
- `method: 'download'`: the browser was asked to download the bytes. Show “Download started,” never “Saved in place.”
- `persistedLocally: true`: the IndexedDB transaction committed.

If the external write/download completes but updating IndexedDB fails, Save rejects `SavePersistenceError`, which carries `result` with `persistedLocally: false`. Report both outcomes accurately. Recovery remains intact if the failed transaction rolled back. Do not mark the document as fully saved solely because an external write was attempted. When storage is full and the file was written through its handle, the older snapshot is dropped and the write tried once more; if it still does not fit, only the handle is kept, and `files.get(id)` reads the file itself where that needs no permission prompt.

## Persistence and recovery

IndexedDB is the baseline for files, handles, settings and independent autosaves. It is supported by the target browser families and avoids requiring OPFS. There is no in-memory fallback that would falsely promise recovery. All successful writes wait for transaction completion. Quota, unavailable storage, cloning errors, aborted transactions and blocked schema upgrades remain visible.

Autosave never writes to the user's physical document and never overwrites the last saved/imported snapshot. Use `autosave.put`, `get`, `list` and `remove`. New unsaved documents are included in `autosave.list()` so recovery is not limited to recent files. A completed save removes a matching recovery copy atomically, while newer recovery bytes written during that save are retained. Save calls for a single ID are serialized; a failed save does not block later retries. Incoming byte arrays are copied at the boundary, so an engine that goes on changing its buffer does not change stored data; one of more than 4 MiB is not (the copy would hold the page), so leave its bytes unchanged after you hand it over.

Browser storage is origin-local, quota-limited and can be evicted or cleared. Private browsing may prevent persistence. On the web, the first write that stores the user's data (a setting, a recent file, a recovery copy) asks the browser once per tab to keep it (`navigator.storage.persist()`, through `keepWhenStored` and `persistentStorageRequest` in `./mobile`; docs/spec/mobile.md, Keep local copies); a browser may still refuse, and a granted request does not stop the user clearing the data. A user-visible storage error means the app must keep the editor open and offer Save As/download. These local copies are convenience recovery, not a backup guarantee. No API keys are stored by this package automatically; AI code must apply the user's explicit key-storage choice.

`./css-loads` (`cssLoads`) says whether CSS text would fetch something (`url()`, `image-set()`,
`@import`, however escaped). The Code & Text preview's inert HTML and the Mermaid check in
`@gladoffice/markdown-docx/diagrams` use it (docs/spec/editors/code-text.md, Remote content).

`./font-loads` (`onFontsLoaded`) calls back each time the page's fonts have finished loading, in
every browser; listen through it, never to `loadingdone`, which WebKit does not fire
(docs/spec/fonts.md, Late fonts).

`./fetch-live` (`fetchLive`) is `fetch` that gives up once the server has sent nothing for 15 s;
the font files an export reads come through it (docs/spec/fonts.md, Late fonts).

`./region` (`writtenDate`, `writtenDateParts`) is every date a document or an export shows: in the
document's language, else the Region's, Gregorian, with Latin digits (docs/spec/shell.md, Region).
`./wall-time` (`wallTime`, `wordNow`, `wordDate`) is for times a file keeps without their zone:
Word's `w:date`, a ZIP entry's date (docs/spec/docs-review-ui.md, docs/spec/viewers.md).

`./text-direction` (`firstStrongDir`, `rtlParagraphs`, `RTL_CHAR`) is which letters are written right to left, for
every editor and engine (docs/spec/docs-direction-controls-ui.md, Runs by script).

`./json-lines` (`formatJsonLines`) writes JSON laid out for git's line diffs: keys in a fixed
order, a small object on one line, a larger one a field per line, chosen lists always an item
per line. The SVG editor's saved file uses it (docs/spec/svg-editor.md, Git-friendly layout).

`./shared-strings` (`packStrings`, `unpackStrings`) sends a document to or from a worker with each
long string, such as a picture's data URL, written once however many places use it
(docs/spec/quality.md, Media in memory).

`./newer-format` (`NewerFormatError`, `newerFormatOf`, `NewerFormat`) is the one error every
GladOffice format reader throws for a file of a newer major version (`code: 'newer_format'`,
`format`, `fileSchema`, `appSchema`; docs/format/README.md, Versions and extensions). The shell
finds it behind an editor's own error (`cause`) and across a worker or a frame (its fields
are plain data; `./timed-worker` carries an error's plain fields back) and words it once
(docs/spec/shell.md, A file of a newer version). An editor that opens such a file read-only
from what it reads of it calls `EditorContext.onNewerFormat`.

`./catalog-name` (`CATALOG_NAME`, `isCatalogName`) is what a format reader keeps from a list
that grows (a role, an effect, an instrument) when it does not know the value
(docs/format/README.md, Names from a growing list): `.glad` and `.gladmusic` use it.

`./author-model` (`modelOf`) is an author without its effort (`Claude Fable 5.2 medium` →
`Claude Fable 5.2`): the template gallery's Made with filter and the music library's Author
filter list each model once (docs/spec/author-names.md).

`./file-stem` (`firstSaveStem`) makes a still-untitled document's first page title into
the name its first save suggests and its exports take: the shell and the artboard both use it
(docs/spec/shell.md, First save suggests the first page's title).

Small preferences in localStorage go through `./local-pref` (`readLocalPref`,
`writeLocalPref`, `removeLocalPref`; `localPrefs`, the same as a storage, for code that takes
one): blocked storage reads as unset and a write it refuses lasts for the visit, never an error
(`bun run check:storage-access`). The viewer's Motion setting is `./motion-level` (`motionLevel`,
`markMotionLevel`, `followMotionLevel`): apart from `./local-pref`, which every opening loads,
so Audio's first open does not carry it (apps/web/config/shared-helpers.ts, platformBasics).

An editor that plays sound reports it through `./playback` (`playbackReporter`): a change of
playing, paused or length at once, the moving position at most 4 times a second, so the
shell's tab shows a speaker, a progress line and a popover; the tab's commands arrive through
`EditorHandle.playback` (docs/spec/shell.md, Playback control on the tab).

An editor whose opening needs only the errors or the text decoding imports them from `./errors`,
`./browser-limit` (`BrowserLimitError`, `EditorNotReadyError` and their tests by name) or
`./text` rather than the package root, so its first open does not load the root's chunk (the
viewers, the image and SVG editors; apps/web/config/shared-helpers.ts, platformBasics). The
root re-exports them all.

`./library-search-tools` holds the definitions alone of the editor agents' shared library
searches, `picture_search` (`pictureSearchTool(then)`) and `svg_asset_search`
(`SVG_ASSET_SEARCH_TOOL`): data that a catalog lists in its first open, while the searches
load on the first call (docs/spec/agent-editors.md, Library pictures and SVG assets in Docs and
PDF).

## Publishing and cloud files

What a page says to the parts that publish a website or keep a file in a cloud account; the
requests themselves are `@gladoffice/cloud-storage`. `./publish-site` and `./sign-in`: the Publish
dialog's and the content manager's way to the desktop app's main process (docs/spec/publish-site.md,
docs/spec/publish-sign-in.md), with `./github-place`, `./github-token`, `./known-sites`,
`./site-place`, `./site-handle`, `./site-worker` and `./web-file-type` for what is kept and shown of a
published site (docs/spec/site-content.md). `./cloud-build`, `./cloud-file` and `./cloud-handle`: a
Drive file as a file handle (docs/spec/cloud-storage.md; not switched on).

## Accessibility

`./accessibility` and `./contrast`: what the accessibility checkers of the editors and the CLI share
(docs/spec/document-accessibility.md).

## Conversions and format categories

`./conversions` reads the generated conversion table (docs/spec/conversions.md, 10.1).
`./format-categories` says which category a file format is in, the categories' order, other
spellings (`canonical`) and a conversion map's boxes (`mapGroups`); the Help site and
Batch convert's formats map share it (10.8).

## Package folders

`@gladoffice/platform/package-folder` (docs/spec/gladdoc.md, Package folders): a ZIP package
whose first entry is a stored `mimetype` (`.gladdoc`, `.glad`) as the files of a folder.
`readPackageFolder(dir)` and `writePackageFolder(dir, files)` (only changed entries written
in place, only what the previous manifest lists removed, dot-files never touched; a save that
would move an entry is refused) over `PackageDirectory`;
`fsaDirectory(handle)` adapts a File System Access directory handle, and the desktop app's
`showDirectoryPicker` (`desktop-folder.ts`) gives one over native commands confined to the picked
folder. `packPackage` / `unpackPackage` are the ZIP form; `prepareSaveFolder` chooses where a
folder Save As writes without ever writing into an unrelated folder. The platform's
`files.save(file, { saveAs: true, folder: true })` and `files.openHandles([directoryHandle])`
use them, so editors only ever see the ZIP bytes; `files.canSaveFolders()` says whether
folders can be written here. `@gladoffice/platform/package-entries` holds the one copy of the
entries each package's reader reads (`PACKAGE_ENTRY`, `GLAD_MEDIA`, `readerReads`: the gladdoc,
gladsheet and `.glad` checkers' `unknown-entry` rule), the limits each package is read again
within (`FOLDER_LIMITS`), and the shape of a package format a folder save asks what the
previous package references and whether the folder as it leaves it opens (`PackageFormat`,
`checkedFormat`). `@gladoffice/platform/package-formats` holds the table of those formats
(`setPackageFormats`, `packageFormat`); it imports nothing at run time, because the shell hands
it one table of lazy imports at startup (`apps/web/src/package-formats.ts`), and without a
format a save removes and writes over nothing.

## Animated images

`./animated-image` writes APNG and animated WebP from the browser's PNG or still WebP of
each frame, chunk by chunk: `writeApng(frames: { png, delay }[], plays)` and
`writeAnimatedWebp(frames: { webp, delay }[], width, height, plays)`, delays in ms and
`plays` 0 for forever. The artboard's video export and the image editor's animation
share it; each loads it only when it writes one.

## PNG

`./png` writes PNG: `crc32`, `pngChunk`, `pngHeader`, `pngRows`, `concat` and `encodePng`
(RGBA, 8 bits, no filter, fflate's zlib, optional pHYs). The fixed-page viewers and the picture
editor's indexed PNG use it. The APNG writer keeps its own small copy because it loads without
fflate, and so does the PDF editor's PNG: it is in that editor's first open and uses
CompressionStream.

`./png16` reads and writes PNG of 16 bits a channel a row at a time (`readPng16`, `writePng16`),
as no browser does; the picture editor keeps a 16-bit file's depth with it
(docs/spec/image-editor.md, 16 bits a channel).

## Batches on several cores

`./map-limited`: `mapLimited(items, limit, run, signal?)` runs at most `limit` at once and
gives the results in the items' order; `batchLimit()` is how many files a batch processes at
once (half the cores, 1 to 4, within the memory). Batch convert, Batch images, the picture
format workers and the build's compressed sizes use it (docs/spec/native-compute.md,
Multi-core batch). Plain JavaScript with its types beside it (`map-limited.d.mts`), as the
build's config loads it in Node; no DOM. Tests: `tests/map-limited.test.ts`.

## PDFium

`./pdfium` is the one PDFium (`@embedpdf/pdfium`) of a page, worker or process:
`configurePdfium({ wasmUrl | wasmBinary, thisProgram? })` before first use, then
`getPdfium()`; `pdfiumSource()` hands a worker the same source. The PDF editor's engine
(`@gladoffice/pdf/pdfium` re-exports it), the image editor's PDF pages, SVG Vector's import
worker and the CLI load it here, so the WebAssembly is fetched once.

## Search in any language

`./search-lexicon`: the shell provides the template search lexicon once
(`provideSearchLexicon`), and a library view asks for a query's positions, its words with
their English concepts (`queryPositions`, `watchQueryPositions` for an effect); nothing loads
before a query has words, and without a provider a query has none (docs/spec/libraries.md, 9).
Imports nothing.

## Desktop app

`src/desktop.ts` (its public parts exported from the package root) is the page's one way to
the desktop app (docs/spec/desktop-electron.md, Page transport): Electron's
`window.gladofficeDesktop` (from the preload, in the page's own or its top window) or, for
the mobile app, Tauri's IPC. `invoke(command, args?, body?)` sends raw bytes as the body,
`listen(event, listener)` hands over the payload, and native compute goes on the compute port
(`native-compute.ts`). `isDesktopApp`, `desktopPickers`, `desktopKeychain`,
`desktopPlatformOptions`, `desktopFrameOptions`, `desktopAgentHost`
(`./desktop-agent-host`) and `desktopGitFolder` (`desktop-git.ts`) build on it;
`./desktop-window` says which transport the window has. `./phone-remote` starts, feeds and stops
the desktop app's phone remote for a slide show (docs/spec/phone-remote.md).

`./agent-attachment` is the one copy every editor's agent uses for a file the user
attached to a message (docs/spec/workspace-agent-host.md, Run attachments):
`runAttachmentId` resolves `attachment:<index>` or `attachment:<id>`, `readRunAttachment`
reads it through `AgentHostPort.readAttachment` within a tool's extensions, and
`attachmentPicture` checks a picture by its signature (PNG, JPEG or WebP, never SVG),
decodes it and returns its bytes as a data URL with its size.

## Dialogs

Dialog methods return the browser's actual confirm decision and complete only after alert dismissal.

## Testing

From this package run `bun run test` and `bun run typecheck`. Unit tests cover exact binary bytes, sliced buffers, repeated opens, cancellation, native permission denial, interrupted writes, Save As retargeting, handles after reload, explicit download outcomes, quota failures, serialization ordering, autosave races, transaction rollback, structured-clone isolation and unavailable IndexedDB. Real-browser tests are under `tests/browser` and run with `bun run test:browser`; the test fixture is local-only and never imported by production.
