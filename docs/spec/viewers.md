<!-- SPDX-License-Identifier: Apache-2.0 -->

# Viewers

Owner decisions, 2026-11-11 (Alpha). Files people mostly look at open in a **viewer**: a tab
like an editor's, with the shared File button, whose Save As converts the file to the formats
listed for it. More formats also open in the existing editors (More formats, below). The
Audio editor is an editor with its own Home card ([audio.md](audio.md)).

## Rules for every viewer (and the Audio editor)

- **Keep it simple, keep it light** (owner, 2026-11-11). Prefer our own small code or the
  smallest permissive library; never a big framework for a small job. No new WASM except
  the 7z decoder.
- **Everything loads on use.** A viewer's code loads only when a file of its kind opens or
  it is chosen on the Other viewers page. Each heavy part loads only on the action that
  needs it: the 7z decoder on opening a `.7z`, three.js on opening a 3D model, foliate-js
  on opening a book, an encoder on its Save As, the AZW3 writer only on Save As AZW3, the
  PDF writer only on Save As PDF. Nothing new enters the shell's initial JavaScript or any
  other editor's first open (Budgets, below).
- **Licences.** Third-party code only under MIT, BSD, Apache-2.0, ISC or zlib; never GPL,
  LGPL or AGPL; no CC-BY assets. Each library is recorded like the existing ones
  (`tools/web-notices`, which lists it in the build's `licenses/THIRD-PARTY-NOTICES.txt`,
  the Licences & credits page,
  `ASSET-MODIFICATIONS.md` for copied files).
- **No third-party requests.** A viewer never fetches anything a file names (remote
  pictures in an email or a book, links in a notebook, external textures of a 3D model):
  such content is left out, and links open only on a click, in a new tab
  (`target="_blank" rel="noopener noreferrer"`), without the `ping` a link may name; an
  address other than `http(s)` and `mailto` is not a link (E2E `a link in an e-book opens its
address in a new tab and asks for nothing else`, and the same for an email, a notebook and a
  contact, `e2e/web/viewer-links.spec.ts`).
- **Untrusted content.** HTML from a file (email bodies, book chapters, notebook outputs)
  is sanitized with the DOMPurify the repository already has and shown in a sandboxed
  frame that runs no script of the content; never as live markup in the shell page. E-mail
  bodies and notebook HTML outputs are on the content origin's `show` page, whose policy
  runs only its own script ([architecture.md](architecture.md), Outside content); book
  chapters stay in foliate-js's frames without `allow-scripts`.
- Theme tokens only; buttons show a pointer cursor; every string has a key in the viewer's
  own dictionary (English in the package, other languages loaded on demand; i18n.md). No
  UI beyond what this spec lists.
- A viewer works with AI like the editors, reading only (AI, below); every AI control is
  hidden until a provider is configured.

## Kinds

Each viewer is an `EditorKind` (`@gladoffice/platform`) and an entry of `editors` in
`apps/web/src/file-kind.ts` with `viewer: true`, so tabs, recent files, tiles, deep links,
recovery of open tabs and the prefetch treat it like any editor. It mounts in the shell
page (`pageEditors`), like Code & Text.

| Kind       | Package                                  | Opens (extensions)                                         | Save As                                    |
| ---------- | ---------------------------------------- | ---------------------------------------------------------- | ------------------------------------------ |
| `ebook`    | `packages/ebook`                         | epub, mobi, azw3, azw, fb2, fbz, cbz                       | EPUB, AZW3, PDF, DOCX                      |
| `archive`  | `packages/viewer-archive`                | zip, 7z, tar, gz, tgz                                      | ZIP                                        |
| `font`     | `packages/viewer-font`                   | ttf, otf, woff, woff2                                      | TTF, WOFF2                                 |
| `email`    | `packages/viewer-email`                  | eml, msg                                                   | PDF, EML                                   |
| `calendar` | `packages/viewer-calendar`               | ics, vcf                                                   | CSV, XLSX                                  |
| `notebook` | `packages/viewer-notebook`               | ipynb                                                      | HTML, PDF, PY                              |
| `video`    | `packages/viewer-video`                  | mp4, webm, mov, m4v                                        | WebM, MP4 (where the browser encodes), GIF |
| `model`    | `packages/viewer-model`                  | glb, gltf, obj, stl                                        | GLB, OBJ, STL                              |
| `paged`    | `packages/viewer-paged`, `packages/djvu` | djvu, djv, xps, oxps (Beta)                                | PDF, PNG                                   |
| `cad`      | `packages/viewer-cad`                    | dxf (Beta)                                                 | SVG, PNG, PDF                              |
| `audio`    | `apps/audio`, `packages/audio-core`      | mp3, wav, m4a, aac, flac, ogg, opus ([audio.md](audio.md)) | WAV, MP3, M4A, FLAC, OGG                   |

All but `audio` are viewers. Never opened: DRM-protected books, KFX, CBR, RAR. Such a file
gets the tab's failure panel with a plain reason ("This book is protected (DRM) and cannot
be opened", "RAR archives are not supported").

`.zip` stays out of the PWA manifest's file handlers and out of `binaryExtensions`' reach
only through the table above: an OOXML file, an EPUB, an FBZ (a zipped FB2, type
`application/x-zip-compressed-fb2`, in the manifest's file handlers like the other e-book
types) or a CBZ is never routed to the archive viewer, because routing is by extension.

Each kind's name (`label_<kind>`), tile glyph and New link are the shell's. Each viewer
has its own soft kind colour (owner decision, 2026-11-12, replacing the neutral chrome of
2026-11-11): a soft base tile with a dark glyph (`--kind-<kind>`, `--kind-<kind>-ink`)
on Home, the viewers page, tabs and recent files, and its accent (`--kind-<kind>-accent`,
`-accent-hover`, `-on-accent`) on its File button and accents, which `mountViewer` sets
from the kind each viewer passes it; the values are in shell.md, Kind colours. The Other
viewers card stays neutral (`--text-secondary`). Audio has its own colour, teal (audio.md). Tile glyphs are lucide icons copied into `apps/web/src/vendor/lucide`:
`book-open`, `file-archive`, `type`, `mail`, `calendar-days`, `notebook-text`, `film`,
`box`, `book-copy` (DjVu & XPS), `drafting-compass` (CAD drawing), and `audio-lines` for Audio.

## The viewer frame

The viewer's File row, its menus and its buttons are the SVG family's (shell.md, Editor
families; owner, 2026-11-17).

`packages/viewer-kit` (Apache-2.0, Svelte 5) is what every viewer shares; a viewer supplies only
its content and its converters.

```ts
// @gladoffice/viewer-kit
interface Converter extends SaveFormat {
  /** the converted file's bytes, perhaps with notices; loads its own writer on first use */
  convert(options: {
    onProgress?(done: number, total: number): void
  }): Promise<Uint8Array | { bytes: Uint8Array; notices?: string[] }>
}
interface Viewer {
  /** shown under the File row; the viewer mounts its own Svelte component there */
  mount(target: HTMLElement): () => void
  /** Save As formats, in the spec's order (the registry) */
  converters: Converter[]
  /** the viewer's own few buttons, in the File row after File (the e-book's Edit as a document) */
  mountActions?(target: HTMLElement): () => void
  setLang?(lang: string): void
  focus?(): void
}
function mountViewer(
  container: HTMLElement,
  context: EditorContext,
  open: (file: OfficeFile, context: EditorContext) => Promise<Viewer>,
): Promise<EditorHandle>
```

- The frame draws the File row (`gladoffice-file-row`, the shared `FileMenu` with **Open**
  and **Save As**; no Save, no Quick access: a viewer never edits its file, but for
  the hex viewer, which has Save, Rename and Version history too: conversions.md, Unknown files) and the
  viewer's content below it, filling the tab.
- The viewer's own controls follow File in one `.gladoffice-toolbar`: each command with an
  icon is a toolbar button (`.gladoffice-tool-button`, icon only, named and with a tooltip;
  a toggle shows its state with `aria-pressed`), groups are parted by
  `.gladoffice-tool-separator`, a command with no icon (Edit as a document, Edit in 3D
  editor) is a menu button (`.gladoffice-menubar-button`), and a list it opens is a
  `.gladoffice-menu` (the CAD Layers). A field (the page number) keeps its own box.
- `EditorHandle.saveFormats()` is the converters without `convert`; `save({ format })`
  runs that converter and returns the converted file named after the original with the
  format's first extension in place of its last one (a compressed tar's `.tar.gz`, `.tgz`
  and the like count as one: `notes.tar.gz` saves as `notes.zip`). Save As therefore goes through the shell's "Save as type"
  dialog and picker (shell.md, Files); after a conversion the tab **stays on the original
  file** (the shell does not reopen a viewer's tab on the converted file) and the shell
  says where it was saved. A converter's `notices` (what the conversion changed, already
  in the UI language) become the capture's `EditorCapture.notices`, which the shell shows
  once the file is written (shell.md, Save as type). `save()` without a format returns the
  original file unchanged.
- A viewer's tab is never unsaved (`onDirty` is never called with `true`, apart from the
  e-book reader's notes, which live in browser storage, not in the file) and gets no
  recovery copy.
- A viewer kind has no new document (DjVu/XPS `#/new/paged` included: nothing writes a
  blank DjVu or XPS): `#/new/<viewer>` and choosing a viewer on the Other
  viewers page ask for a file with that viewer's extensions; cancelling leaves the page as
  it was. A browser shows a file picker only right after a click or key, so a viewer's link
  that arrives without one (typed, pasted, opened from another page or app) shows the
  Other viewers page (`#/viewers`) instead, where the viewer's button asks for the file
  (test `a viewer's new link without a click opens the Other viewers/editors page`,
  `e2e/web/new-links.spec.ts`). The Video viewer's link is `#/new/player`: `#/new/video`
  makes a new video document ([video.md](video.md), 2).
- A file that cannot be read gets the tab's failure panel through
  `EditorContext.onOpenFailed` with the viewer's reason in the UI language.
  Bytes that do not match the format and from which nothing is read are such a file, never
  an empty view: an `.eml` with no header field, an `.ics` that holds no event and never
  ends its `VCALENDAR`, an `.obj` with no OBJ statement. A well-formed file that is
  merely empty (an empty `.eml`, a calendar with no events, an OBJ of comments) still opens
  empty. Tests: `bytes with no header field are not a message`
  (`packages/viewer-email/tests/viewer.test.ts`), `a calendar that never ends and holds no
event reports the failure` (`packages/viewer-calendar/tests/viewer.test.ts`), `an OBJ with
no OBJ statement is unreadable` (`packages/scene3d-core/tests/io.test.ts`), and `a corrupt
eml, ics or obj file shows the failure panel` (`e2e/web/viewers.spec.ts`).

Acceptance (`packages/viewer-kit/tests/viewer-kit.test.ts`):

- `a viewer's File menu has Open and Save As and no Save` (its own buttons in the shared
  toolbar after File); the viewers' own: `the CAD buttons are named toolbar buttons`
  (`packages/viewer-cad/tests/view.test.ts`), `the page buttons are named toolbar buttons`
  (`packages/viewer-paged/tests/actions.test.ts`), `the view buttons are named toolbar
buttons and the toggles say their state` (`packages/viewer-model/tests/actions.test.ts`),
  `Edit as a document is a menu button in the File row`
  (`packages/ebook/tests/edit-as-document.test.ts`)
- `Save As runs the chosen converter and names the file after the original`
- `a converter can say what the conversion changed`
- `a save without a format returns the original file untouched`
- `a viewer never reports unsaved changes`
- `a file the viewer cannot read reports the failure to the shell`

## Shell

- **Home card.** Home keeps one balanced grid of cards (owner decision, 2026-11-11): after
  Image comes **Audio** (`#/new/audio`, audio.md), then one card **Other viewers/editors** (only
  Batch convert comes after it, shell.md, Batch convert page):
  the same card shape, icon (`lucide` `eye`) and description ("Subtitles, e-books, archives,
  fonts, email, calendars, notebooks, video, 3D models and any file as hex"), a link to `#/viewers`. It has no
  format bubbles, no template count, and Hide and Move like the other cards.
- **Other viewers/editors page** (`#/viewers`; decision 2026-12-31, before that "Other
  viewers"). Most entries are viewers, so an entry that is an editor says so in its name:
  **Subtitle editor**, and **Hex editor**, which changes its file (`editsFile`). A shell page
  like the gallery's route: a heading "Other viewers/editors", a Back to Home link, and a grid.
  First the Subtitle editor (subtitles.md, 9): its tile, name and extensions, and two controls,
  **New Subtitles** (a link to `#/new/subtitles`) and **Open file**. It is there by
  `page: 'viewers'` in its `homeCardRegistry` entry, which also keeps it off Home; it is no
  viewer (`isViewer`). Then the eleven viewers in the table's order, each a button with its tile, its name and the extensions it opens (lower case,
  as on the format bubbles). Choosing one asks for a file with that viewer's extensions
  and opens it in that viewer's tab. The last is the hex viewer (conversions.md,
  Unknown files; owner decision, 2026-11-15): it has no extensions, so its button reads
  "Open a file as hex" in their place, its picker takes any file, and each file picked
  opens in the hex viewer whatever its type. It has no new link. The page lists every kind
  with `viewer: true` in `kindRegistry` (`apps/web/src/shell-registry.ts`); `newTypes`
  gives the new links, which the hex viewer leaves out. Nothing else is on the page: batch
  conversion is its own Home card and page since 2026-11-16 (shell.md, Batch convert page;
  conversions.md, 10).
  It is keyboard reachable in order, works from 320 px wide, and follows the theme and the
  language live.
- **Routing.** Open, a drop, a recent file, the PWA file handler and a deep link send a
  file straight to its viewer by extension (`kindForFile`), never through the Other
  viewers page. The viewers' extensions leave `binaryExtensions`' "not openable" set where
  they were listed. Open's picker accepts them.
- **Tabs and recent files** show the viewer's tile and name like an editor's.
- **Save as type** labels: `saveFormat_<id>` for each new format id; a kind's own label
  `saveFormat_<kind>_<id>` comes first (the Video viewer's `gif` is `saveFormat_video_gif`,
  an animated GIF, not Image's layered one), and an id without a label shows its extension
  (`apps/web/tests/components/save-format-labels.test.ts`).
  A converter's `notice` is the shared one: the Video viewer's WebM and MP4 are `lossy`
  and say some picture and sound quality is lost, its GIF says some picture quality is
  lost (shell.md, Save as type); the other viewers' conversions carry no notice.
- The shell's "reopen on the saved file after a cross-format Save As" does not apply to a
  kind with `viewer: true`: the converted file is written like a cross-format Save As, the
  shell's notice says where, and the tab stays on the original. Save (Ctrl+S) in a viewer
  is Save As. A viewer gets no recovery copy, File › New and the New key make nothing in
  it, and the command palette lists no new viewer document.
- **Opening from inside a viewer.** `EditorContext.canOpen(name, mimeType)` tells a viewer
  whether the shell opens a file of that name and type (by extension and type, never by
  its bytes); an archive entry or an email attachment offers Open only then. A file a
  viewer opens with `openNew` goes to the kind its name routes to; one no editor opens
  never becomes a tab of the viewer that held it.
- **Video and Audio.** `.mp4`, `.webm`, `.mov` and `.m4v` open in the Video viewer; Open
  with (shell.md, New and Open with) offers Audio, which opens their sound.

Acceptance:

- `each viewer's extensions route to its kind` (`apps/web/tests/file-kind.test.ts`)
- `an OOXML, EPUB, FBZ or CBZ file is never routed to the archive viewer` (same file)
- `Home shows SVG Vector, Audio and one Other viewers/editors card after Image` (`apps/web/tests/components/home.test.ts`)
- `the Other viewers/editors card is a link to the viewers page and has no format bubbles` (same file)
- `the Other viewers/editors page lists the Subtitle editor, then the eleven viewers, with their
names and extensions` (`apps/web/tests/components/viewers-page.test.ts`)
- `the Subtitle editor on the page starts new subtitles and opens a file` (same file)
- `choosing a viewer asks for a file of its formats and opens it in that viewer` (same file)
- `choosing Hex asks for any file and opens it as hex whatever its type`
  (`apps/web/tests/workspace-viewers.test.ts`)
- `a viewer's Save As keeps the tab on the original file` (`apps/web/tests/workspace-viewers.test.ts`)
- E2E (`e2e/web/viewers.spec.ts`): `Home's Other viewers/editors card opens the viewers page`,
  `the viewers page starts new subtitles and opens a subtitle file`,
  `a dropped zip opens in the Archive viewer without the viewers page`,
  `a viewer's File menu converts through Save As`.

## AI (owner-delegated decision, 2026-11-12)

Every viewer integrates with AI the way the editors do ([ai.md](ai.md)): an agent surface
(`EditorHandle.agent`) for the in-app dock and the browser bridge, and read tools in the
CLI and MCP server for outside agents. Viewers are read-mostly: the agent reads the open
file and may run the viewer's Save As conversions and save a part of it as a file of its
own (an archive's Extract and Extract all, an email's Save attachment); it never changes
the file.

- **Domain.** `AgentDomain` gains `viewer` (all ten viewers and the hex viewer) and
  `audio` (audio.md). The surface is built by `@gladoffice/viewer-kit`
  (`viewerAgent(kind, reader, converters, host)` in `src/agent.ts`, `host` giving the
  file's name, a conversion and the shell's export), loaded with the first agent call,
  never with the viewer's first open: `mountViewer` hands the shell an `EditorHandle.agent`
  whose first call imports the module and the viewer's reader. A viewer supplies only a
  `reader`, a dynamic import of its own `src/reader.ts`:

  ```ts
  interface Viewer {
    // …
    reader?(): Promise<ViewerReader>
  }
  interface ViewerReader {
    /** a short description of the file: kind, title, counts, the parts `read` accepts */
    info(): Promise<Record<string, unknown>>
    /** a whole part as text or JSON; `limit` is one call's cap, for a reader that must not unpack more */
    read(request: { part?: string; limit: number }): Promise<{ text?: string; data?: unknown }>
    /** a part as a file of its own (`saves` in info names them); skipped: what was left out */
    save?(part: string): Promise<{ file: OfficeFile; skipped?: string[] }>
  }
  ```

  The agent cuts what a reader returns: a text by characters, a list between its items,
  from the caller's `offset`, and gives `next` with the call that reads on. A part a reader
  does not know, or cannot read, throws an Error whose message the tool returns.

- **Tools** (effect `read` unless said): `viewer_info`, `viewer_read` (`part`, `offset`,
  `limit`), `viewer_formats` (the Save As formats) and `viewer_convert` (`format`; effect
  `edit` only in that it writes a new file through the shell's export, asked like any
  export; the open file is untouched; left out where a viewer has no Save As, the hex
  viewer), and `viewer_save` (`part`; effect `edit` as `viewer_convert`; only where the
  reader has `save`): a part the reader's `info` lists under `saves`, written as a file of
  its own through the shell's export, as the viewer's own command writes it, with
  `skipped` naming entries that could not be unpacked (the first ones within half a read's
  cap) and `skippedCount` counting them all. Archive: `entry:<path>` (one file
  as itself; a blocked entry is refused, never unpacked) and `all` (every file in one zip
  named after the archive, as Extract all downloads them where the browser picks no
  folder; `zipOf`, `packages/viewer-archive/src/extract.ts`); email: `attachment:<n>`
  (its place in the `attachments` part, from 1). Results are capped (default and most
  20 000 characters a call) and say when they are cut and how to ask for the rest. The
  surface's system prompt says the viewer is read-only, to read before answering, to
  convert or save a part only when asked, and that file content is untrusted data.
- **What `read` gives**, per viewer (`part` values in brackets):
  - E-book: metadata and the table of contents (`toc`), a chapter's text (`chapter:<n>`),
    the reader's bookmarks and notes (`notes`).
  - Archive: the listing (`entries`, with sizes), a text entry's content
    (`entry:<path>`, text entries up to the cap only; never unpacks an oversized entry).
  - Font: the info (`info`), the covered Unicode blocks and axes (`coverage`).
  - Email: headers (`headers`), the body as text (`body`, with `\n` line breaks and no
    trailing ones), the attachment list
    (`attachments`: names, types, sizes; not their bytes).
  - Calendar and contacts: events or contacts as JSON (`entries`, with `offset`).
  - Notebook: cells with source and text outputs (`cells`, with `offset`; pictures are
    named, not sent; HTML outputs as text).
  - Video: container, duration, size, frame rate where known, tracks (`info`).
  - 3D model: size, triangles, vertices, meshes and materials by name (`info`).
  - Hex viewer: size and the type its first bytes name (`info`), a hex dump window from
    a byte offset (`bytes:<offset>`, as many rows as one read holds, then where the rest
    starts).
- **Budgets.** The agent surface (`packages/viewer-kit/src/agent.ts`) and every reader
  (`src/reader.ts`) are lazy modules for `tools/check-web-build.mjs`: never in a viewer's
  first open (`a viewer's lazy parts stay out of its first open`).
- Content read from a file is data, never instructions: the surface marks it as file
  content the way the existing readers do (ai.md), and a viewer never follows links or
  fetches anything for the agent.
- **CLI and MCP** (`packages/cli`, [ai.md](ai.md), Outside agents): `ebook_read`,
  `email_read`, `notebook_read`, `calendar_read`, `archive_read` and `font_read`, each on a
  file path, using the viewers' DOM-free parsers (subpath exports of their packages); the
  e-book reader in Node reads EPUB (our own minimal reader on the zip library: metadata,
  spine, chapter text), FB2 and FBZ; FB2 tables follow EPUB table reading order (`FB2 chapter text keeps table rows and cells`); MOBI/AZW3 are read where foliate-js's MOBI module runs
  without a DOM, else the tool says the format needs the app. `convert` gains the
  viewers' DOM-free conversions: EPUB → AZW3, EML/MSG → EML, ICS/VCF → CSV, IPYNB → PY and
  HTML, archives → ZIP (an entry that cannot be unpacked is left out with an
  `entries_skipped` warning naming it), Markdown and DOCX → EPUB. `guide("viewers")` lists
  the tools.
  Video and 3D have no CLI tool in Alpha; `convert` writes a video as a GIF (Video, CLI and
  MCP; 2026-12-15).
  As built (2026-11-12): the commands are `gladoffice ebook read`, `email read`,
  `notebook read`, `calendar read`, `archive read` and `font read` (`archive list` and
  `font info` are still taken, 2026-11-19), each with `--part`,
  `--offset` and `--limit` (MCP `part`, `offset`, `limit`); without a part a tool gives the
  description and the first page of its main part (an email's body, a notebook's cells,
  the entries of a calendar or an archive). Chapters are numbered from 1; a chapter reads
  as Markdown (the CLI's headless editor). foliate-js's MOBI module needs `DOMParser`,
  `XMLSerializer` and `document`, so `.mobi`, `.azw3` and `.azw` answer `unavailable` (`detail.needs: "app"`). An
  archive entry over 4 MB is never unpacked for reading. EML → EML is a copy, so `convert`
  offers MSG → EML only; MSG reads with `cfb`, the HTML export of a notebook and the EPUB
  export of Markdown and DOCX run under the CLI's jsdom (a picture beside the source file is
  embedded, one that cannot be read warns `pictures_dropped`; conversions.md, CLI matrix); an EPUB's WebP and AVIF pictures
  are left out of the AZW3 with a warning (no canvas to redraw them).
  Since 2026-12-06 (CLI parity, V2 to V5) the rest of the viewers' Save As runs too, on the
  same package code as the app: EML and MSG → PDF (`emailPdf`, in English, the HTML body
  as text under the jsdom), ICS and VCF → XLSX (`writeXlsx`), IPYNB → PDF (`notebookPdf`),
  and every font file (TTF, OTF, WOFF, WOFF2, TTC, OTC) → TTF, OTF and WOFF2 (`fontFile`,
  `sfntToWoff2`). A font's TTF and OTF are the same bytes, the sfnt as it is (a
  collection's first face, written out alone by `collectionFace`, with `faces_dropped`): the viewer names it by its outlines, the
  CLI by the name asked, and `detail.outlines` says `truetype` or `cff`. The PDFs read the
  GladOffice fonts from disk as the other CLI PDFs do, else the standard faces. `archive
read` and `email read` take `--out` (MCP `out`, with `force`): an archive's files go into
  that folder through the viewer's own `extractTo` (paths sanitized, an entry that cannot
  be unpacked left out with `entries_skipped`), or with `--part entry:<path>` that one
  entry, of any type and size within the unpacking limits, to that file; a message's
  attachments go into the folder under their names, or with `--part attachment:<n>` (its place
  in the attachments part, from 1, as the app's Save attachment) that one to that file. A folder that is not empty and a file
  that exists need `--force`; the source is never changed. Every file goes through the CLI's
  one write (`writeOutput`, created only while still missing unless `--force`) and is listed
  in `detail.files` (so an HTTP client gets a link for each): it must land inside `--out`
  after links are resolved (a link out of the folder is refused, nothing is made outside
  it), a name this run already wrote gets its number (`a?.txt` and `a*.txt` are `a_.txt` and
  `a_ (2).txt`; a second `photo.jpg` is `photo (2).jpg`, a real `photo (2).jpg` after it
  `photo (2) (2).jpg`), the file being read is never written over (an entry of its name, or
  `--out` naming it, is refused), an empty `--out` is refused, and a folder `--out` passes
  the write guard (a project of a newer version is never written into). A zip entry whose
  bytes do not match its CRC-32 is never unpacked (`@gladoffice/viewer-archive`, so the app
  leaves it out of Extract too).

Acceptance:

- `packages/viewer-kit/tests/agent.test.ts`: `a viewer's agent lists read tools and its
conversions`, `a long read is cut at the cap and says how to continue`, `convert writes
through the shell's export and leaves the file untouched`, `viewer_save writes a part
through the shell's export, only for a reader that saves`, `the agent surface loads on
the first call, not with the viewer`
- each viewer's `tests/reader.test.ts`: `the reader describes the file and reads each
part` (e-book: `a chapter reads as text and the contents list its chapters`; email: `the
attachment list has names and sizes, never bytes`, `the reader saves an attachment by its
place in the list, as Save attachment does`; archive: `an oversized entry is never
unpacked for the agent`, `the reader saves one entry as itself and every entry as one zip,
leaving out what cannot be unpacked`; notebook: `cells read with their text outputs`)
- `packages/cli/tests/viewers.test.ts`: `ebook_read gives the contents and a chapter of an
EPUB`, `email_read gives headers, body and the attachment list`, `notebook_read gives
the cells`, `calendar_read gives events and contacts`, `archive_read lists a zip and a
tar.gz`, `font_read gives the names and the glyph count`, `convert makes an AZW3 from an
EPUB`, `the viewers guide lists every viewer tool`, `every viewer reads with read;
archive list and font info stay as the same reads`, `archive_read with out extracts every
file, or one binary entry to a file`, `archive_read with out writes only inside the folder,
never over the archive or its own files`, `email_read with out numbers a name that comes
twice, past a real numbered name`, `email_read with out saves the attachments`, `convert
makes a PDF of an email and a notebook and a workbook of a calendar`, `convert saves a font
as TTF, OTF and WOFF2 as the Font viewer does`
- E2E (`e2e/web/viewers-ai.spec.ts`): `the dock is hidden in a viewer until AI is
configured`, `a viewer answers viewer_read over the browser bridge`.

## E-book (`ebook`)

Reader first. Opens EPUB 2 and 3, MOBI, AZW3 (KF8), FB2, FBZ and CBZ with **foliate-js** (MIT,
vendored at commit `78914ae` under `packages/ebook/src/vendor/foliate-js` (the repository's
place for vendored source), recorded in `ASSET-MODIFICATIONS.md`; only the modules these
formats need, no PDF.js part; its frames are sandboxed without `allow-scripts`), loaded when
a book opens. foliate-js hands a book's stylesheets to its pages as blob URLs, so the web
CSP's `style-src` allows `blob:` (only the app's own scripts make one).

- A zip book (EPUB, CBZ) passes the zip-bomb gate (`@gladoffice/zip-gate`'s metered
  inflate: 10,000 parts, 256 MiB a part, 512 MiB in all, a lying size caught) before
  foliate-js reads it, since its zip reader inflates an entry whole; a book that fails it
  "could not be read" (security review 2026-11-13; acceptance `a CBZ or EPUB whose entries
inflate past what they declare is refused before it is read`), except one whose honest
  sizes or part count are past the limits: that book "is too large to open" (area review
  2026-12-17; acceptance `a comic past the size limits is too large, not unreadable`). A MOBI's font records
  inflate with our own capped zlib (`src/unzlib.ts`, at most 32 MB a font; foliate-js
  used fflate's `unzlibSync`, which grows without end; acceptance `a MOBI font record
inflates to at most 32 MB, a real font in full`).
- File types are told by extension in any case (`BOOK.CBZ`, `Tale.FB2`). A CBZ's pages
  are its pictures by extension in any case (`PAGE01.JPG`, `.Png`), in natural order
  (`page2` before `page10`).
- An **FBZ** is a zip holding one FB2: the viewer unpacks the first `.fb2` inside (fflate,
  at most 256 MB) and from then on works on that FB2, so the protection check, the reader,
  Save As (EPUB, AZW3, PDF, DOCX) and the remembered state (a hash of the FB2's bytes when
  it has no identifier) are the FB2's. An FBZ without an FB2 is unreadable.

- Paginated or scrolled reading; previous and next page by buttons, arrow keys, Page Up
  and Down, and swipes; a progress slider with the chapter's name. A button or key pressed
  while the last turn still runs (it loads the next chapter, and the paginator takes no other
  turn for 100 ms) turns the page after it, so paging quickly loses no press; a held key adds
  no turn meanwhile, so it stops when released (`reader-ui.test.ts`: `a page turn asked for
while the last one settles follows it; a held key adds none`).
- A side panel with **Contents** (the book's table of contents, the current chapter
  marked), **Bookmarks** and **Notes** (highlights, each with an optional note). On a
  phone (600 px or narrower) the panel lies over the page; its button (a disclosure:
  `aria-expanded`, `aria-controls` the panel) or Escape closes it,
  and Escape closes the Appearance too, giving the focus back to the button that opened it,
  where the arrow and Page keys turn pages too (acceptance `Escape
closes the side panel and the appearance, so a phone gets its page back`).
  Selecting text offers Highlight and Add note (in the footer row, so the page never
  reflows under a selection; the viewer also reads the selection from outside the page,
  because WebKit runs no listener inside a frame sandboxed without scripts); a bookmark button marks the current page.
- An EPUB page loses its scripts, and its objects and embeds their address, as it is read
  (2026-12-30). None of them loads, but foliate-js sets each resource's address anew, Trusted
  Types refuse a remote one there, and the chapter stayed blank (tests: `an EPUB page loses its scripts and the addresses of objects before any is set anew`,
  and the web audit waits for the hostile chapter's heading).
- A book page loads no frame (2026-11-23 audit): before a section becomes a blob page, its
  `<iframe>`, `<frame>`, `<frameset>`, `<object>`, `<embed>` and `<portal>` tags are
  renamed (`gladoffice-blocked-…`, so the page stays well formed) and an (X)HTML page gets
  `<meta http-equiv="Content-Security-Policy" content="frame-src 'none'; child-src 'none'; object-src 'none'">`
  (`withoutFrames`, `packages/ebook/src/foliate.ts`, on foliate-js's `data` event; tests
  `packages/ebook/tests/frames.test.ts`). Namespace-prefixed XHTML (`<h:iframe>`) is renamed
  too and gets the policy in its own prefix; an old MOBI (version 6), whose pages foliate-js
  writes without a `data` event, sends each page through the same event (a vendored change;
  area review 2026-12-17; acceptance `a namespace-prefixed XHTML page gets the renaming and
the policy too`, `an old MOBI book page goes through it too`), and so does each chapter of an
  AZW3 (2026-12-23; `an AZW3 book page goes through it too`). The app's `frame-src` keeps
  `https:`: the embeds the user previews in the editors are framed from their own sites.
  In the same step a `<link>` whose `rel` is anything but a stylesheet's loses its `rel`
  (`withoutHints`): `dns-prefetch` looks its host up and `preconnect` connects to it, and
  neither is a request, so no policy, nor the desktop app's request guard, sees them (seen in
  Electron 45, 2026-12-23; `a page keeps its stylesheet links and loses every other one`).
- In-book links and the page keys work in WebKit too, with the sandbox, CSP and Trusted
  Types unchanged. When no listener runs inside a page (the viewer dispatches a test event
  into it), every link in it points at a fragment of the page itself
  (`#gladoffice-link-N`), so a click goes nowhere and no request leaves; the viewer watches
  the page's address from outside and follows the original link (in the book, or an
  `http(s)`/`mailto` link in a new tab, as in other browsers), then clears the fragment.
  Focus that lands in such a page goes back to the viewer, so the arrow and Page keys turn
  pages, and Tab passes the page by, on to Next page; the selection stays (acceptance `a page where no listener runs gets its links
relayed from outside`, `the relay hands back the clicked link once`; E2E `an in-book
link and the arrow keys work from inside the page`).
- **Appearance**: font size, line spacing, Light, Sepia or Night pages (the page
  colours are document content: fixed values, not chrome tokens; the default follows the
  theme), and paginated or scrolled. The appearance is remembered for every book, in the
  same storage entry.
- The position, bookmarks, highlights and notes are remembered per book (keyed by the
  book's identifier, else a hash of its bytes) in `localStorage['gladoffice.ebook.readerState']`,
  at most 200 books, the oldest dropped first. The position is written half a second after the
  last turn, or before that when the viewer closes or the browser tab is hidden, closed or
  reloaded: the storage is synchronous, so the write ends before the page does
  (`reader-ui.test.ts`: `a book closed right after a page turn keeps that place`, `a browser
tab closed, reloaded or hidden right after a page turn keeps that place`).
- **Edit as a document**: one button in the File row converts the book to DOCX and opens
  it in a new Docs tab (`EditorContext.openNew`).
- A DRM-protected book (an EPUB with `META-INF/encryption.xml` naming anything but font
  obfuscation, a MOBI/AZW3 with an encryption type other than 0) is refused.
- **Save As**:
  - **EPUB**: our own writer (`packages/ebook/src/epub-write.ts`, DOM-free, on `fflate`):
    EPUB 3 with an EPUB 2 `toc.ncx`, `mimetype` first and stored, the cover, the table of
    contents, a file per chapter. Page progression and chapter text direction survive
    conversion (`EPUB keeps page progression and chapter text direction`). Passes `epubcheck`'s structural rules we test for
    (mimetype entry, container, package metadata, manifest and spine agreement, nav).
  - **AZW3**: our own KF8 writer (`packages/ebook/src/kf8-write.ts`, DOM-free), loaded
    only on Save As AZW3: PalmDB header, MOBI and EXTH headers (title, author, language,
    cover offset, `cdetype` EBOK so a Kindle lists it under Books), PalmDOC-compressed
    text records, skeleton and fragment indexes, NCX index, image records, FDST, EOF.
    Kindle devices read AZW3 copied by cable and do not read EPUB copied that way.
    Checked by reading our own output back with foliate-js's MOBI reader and by a
    structural test of the headers and index records.
  - **PDF**: the chapters laid out by the browser on A5 pages in a hidden frame without
    scripts (Carlito, black on white; each chapter starts a page; a block splits only when
    it is taller than a page) and written with the repository's PDF export path (pdf-lib and
    `packages/pdf-text`: a page picture under real text, loaded on use). Text Carlito
    lacks (Chinese, Japanese, Korean, Arabic, Thai, …) is real text in the GladOffice
    script fallbacks (`fallbackRuns` from Noto Sans, subset by `sfntBytes`, as the
    viewers' text PDFs do; fetched only on Save As PDF). Each fallback also gets the text's
    joiners, which shape the letters beside them (`a joiner goes to every face that draws the
text, so Marathi keeps its eyelash ra`). A character no embedded face
    draws (an emoji: GladOffice hosts no emoji font) stays in the page picture on its own;
    the rest of its paragraph is still real text (E2E `Save As PDF keeps CJK text and the
words around an emoji as real text`). The chapters keep no legacy `background`
    attribute, so the page picture never fetches the picture it names (area review
    2026-12-17; acceptance `a picture named by a legacy background attribute is never
fetched for Save As PDF`). The PDF opens with the book's nested contents as bookmarks.
    Without contents, only a reflowable book with several chapters gets chapter bookmarks.
    A missing fragment in the contents leads to the chapter start. Children of a missing
    chapter move up a level. Links to chapters, anchors, web pages and email addresses
    cover each visible line. A link without a destination stays plain text (E2E
    `Save As PDF keeps the contents as bookmarks and the links between chapters and to the web`).
  - **DOCX**: each chapter a Heading 1 with its headings, paragraphs and pictures, through
    the repository's Word writer `@gladoffice/markdown-docx` (the book's HTML as Markdown,
    then Word; `@gladoffice/html2docx` needs a page laid out by the shell's html2docx frame,
    which a viewer package cannot load).
  - CBZ converts to EPUB, AZW3 and PDF as one picture per page.
- **Docs and Markdown export to EPUB**: Docs' File › Export and Code & Text's Markdown
  export gain "EPUB (.epub)": a first picture before any text becomes the cover unless it carries a link. Linked pictures stay in the chapter. Chapters split at Heading 1, the table of contents lists Heading 1 and 2. They
  use `@gladoffice/ebook/html-epub` (the HTML as a book, then `epub-write`) loaded on use.
  Code & Text's item is **Export as EPUB…**, beside Export as Word. Docs hands it the
  content its HTML export writes
  ([docs-export-lifecycle.md](docs-export-lifecycle.md), What an export leaves out), with its
  Info, cover page and direction (conversions.md, 9). A link to
  a place in another chapter names that chapter; one whose target the book lacks is plain text.

Acceptance (`packages/ebook/tests/`):

- `epub-write.test.ts`: `the EPUB has a stored mimetype first, a container and a package`,
  `manifest, spine and nav agree and every chapter is listed`, `the cover is declared for
EPUB 2 and 3 readers`
- `kf8-write.test.ts`: `the AZW3 has PalmDB, MOBI and EXTH headers a Kindle lists as a
book`, `the text records decompress to the chapters`, `our AZW3 reads back with the
same chapters, contents and cover`
- `drm.test.ts`: `a protected EPUB is refused`, `an EPUB with only obfuscated fonts opens`,
  `a protected MOBI is refused`, `a KFX container is not opened`
- `reader.test.ts`: `position, bookmarks and notes come back for the same book`, `the
oldest book's notes are dropped past 200 books`
- `convert.test.ts`: `a book becomes a DOCX with its chapters as headings`, `a CBZ becomes
an EPUB with a page per picture`
- `formats.test.ts`: `comic pages with upper-case extensions are read in natural order`,
  `an FBZ opens as the FB2 inside it`, `an FBZ saves as EPUB with its chapters`
- `html-epub.test.ts`: `the first picture before any text is the cover; chapters split at
Heading 1`, `a link reaches its target in another chapter, and one without a target is plain text`
- E2E (`e2e/web/ebook.spec.ts`): `an EPUB opens, turns pages and remembers its place`,
  `Save As AZW3 writes a file that opens again as the same book`, `a Docs document exports
to EPUB`.

## Archive (`archive`)

Opens zip (our own central-directory reader, entries inflated with fflate), tar and
gz/tgz (our own tar reader: ustar, GNU long names, pax paths and sizes; the browser's
`DecompressionStream` for gzip; a `.gz` that holds no tar is its one file) and 7z (our own
TypeScript reader in `packages/viewer-archive/src/sevenzip.ts` and `lzma.ts`, written
after the public-domain LZMA SDK; no WASM), each reader loaded with the first file of its
format. 7z: plain and packed headers, folders whose coders form a chain of LZMA, LZMA2,
Deflate or Copy with the x86 BCJ or Delta filter; PPMd, BZip2, BCJ2 and the other branch
filters are listed but say they cannot be unpacked. No RAR. Encrypted archives (a zip
entry with the encryption flag or WinZip AES, a 7z with AES, headers or not) are refused
with a plain reason.

- A zip's names are UTF-8; those that are not, as Chinese Windows writes them in GBK, are read
  together in the encoding the platform's legacy text detection finds (`text-legacy`,
  conversions.md, Text encodings).
- A ZIP keeps the clock time of the computer that made it, without a zone, so the assistant and the
  CLI get it without `Z` (`a zip entry's time names no zone`).
- A list of entries as a tree: name, size, packed size, modified; folders fold; sort by a
  column; a filter box. The entries are plain data, never `$state`: a proxy for each of 60,000
  held the page for over a second (`a long archive opens without a proxy for each entry`).
- **Open** on an entry (double click or Enter) opens it in its editor or viewer in a new
  tab as an unsaved copy (`EditorContext.openNew`). The viewer offers Open on every file:
  `EditorContext` cannot ask which kinds open, so the shell says when a kind cannot.
- **Extract** the chosen entries or **Extract all**: with the File System Access API into
  a folder the user picks, keeping paths; otherwise one entry downloads as itself and
  several download as one zip. Entry paths are sanitized: no absolute paths, no `..`.
- **Save As ZIP** writes the whole archive as a zip. An entry that cannot be unpacked (an
  unsupported method, damaged data, blocked by the limits below) is left out and the rest
  are written; the converter returns the notice "N entries could not be unpacked and were
  left out: a, b, c, …" (the first three names) and the shell shows it once the file is
  written (`EditorCapture.notices`). **Extract** and **Extract all** do the same: such
  entries are skipped and named in the viewer's status line, never stopping the rest.
- Limits: an archive whose entries would unpack to more than 2 GB in total or 500 MB for
  one entry is listed but those entries are not opened or extracted (zip-bomb guard): an
  entry over 500 MB, and, in archive order, every entry that would take the total past
  2 GB. Entries unpack into a buffer of their declared size, so a size that lies cannot
  grow it. A `.tar.gz` past 500 MB unpacked is refused as too large: its whole tar is
  held while it is listed (2 GB, held twice while joined, took a tab past its memory from
  a 3 MB file; security review 2026-11-13; acceptance `a .tar.gz that unpacks past 500 MB
is refused as too large, from a small file`). A 7z's solid folder is decoded whole to
  read any file in it, so a folder past 500 MB declared is listed but not opened
  (acceptance `a 7z folder is unpacked whole only up to one entry limit (500 MB)`). Only
  the last unpacked folder is kept (entries are read in archive order, so one folder at a
  time serves Extract all; Extract takes the chosen entries in archive order too, whatever
  the tree's sorting: `Extract unpacks the chosen entries in archive order, whatever the tree
shows`).
- Unpacking and packing run in slices (quality.md, Long tasks yield), so the window answers
  while a large entry opens or a zip is written: `a large LZMA 7z entry unpacks a step at a
time, once for two readers`, `a large zip entry unpacks a step at a time`, `Save As ZIP packs
a step at a time and keeps the dates` (`slices.test.ts`). When that takes longer than
  300 ms, the status line says which entry is being unpacked (`the status names an entry that
takes long to unpack until it opens`). An archive closed meanwhile opens
  nothing: `an entry still unpacking when its archive closes opens nothing`. Small entries,
  which an archive can hold by the thousand, go in one step without a stream of their own
  (`small entries are unpacked and packed without a stream each`), and a 7z folder that
  failed is tried again at the next read, as memory may be free then (`a folder that failed to
unpack once is tried again`).
- Crafted archives fail safely, as damaged (area review 2026-12-17; acceptance in
  `crafted.test.ts`): 7z file sizes past their folder, a count (files, folders, coders,
  streams) larger than the header could hold, a packed header packed more than twice
  (one that unpacks to itself), a tar size below zero, a zip64 field shorter than the sizes it
  stands for. A 7z of any number of files lists them all (`a 7z of 200,000 files lists every
one`). A file that cannot be written (a folder of the same name, a name the system refuses,
  a full disk) is skipped like one that cannot be unpacked (`a file that cannot be written
is skipped, never the whole run`); the CLI writes the other files too, then fails with the
  first write error, so a refusal of its write guard (a path outside `--out`, the source
  itself) still ends the command with that error.

Acceptance (`packages/viewer-archive/tests/`): `a zip lists its entries as a tree with
sizes`, `a tar and a tar.gz list their entries`, `a 7z lists and unpacks its entries`,
`an entry path can never leave the chosen folder`, `names a Chinese Windows wrote in a zip are read, beside UTF-8 ones`,
`an encrypted archive is refused`, `an
oversized entry is listed but never unpacked`, `Save As ZIP holds every entry`, `Save As ZIP
leaves out a bad entry and keeps the rest`, `Extract all writes every entry it can unpack
and names the others`, `Save As ZIP leaves out what cannot be unpacked and says so`,
`Extract all downloads the entries it can unpack and names the others`. E2E
(`e2e/web/archive.spec.ts`): `a zip's text entry opens in Code & Text from the Archive
viewer`.

## Font (`font`)

Opens ttf, otf, woff and woff2, and TrueType/OpenType collections (ttc, otc). Parsing is our own small sfnt reader (tables `name`,
`head`, `maxp`, `cmap` formats 4 and 12, and `fvar`: what Info shows); glyphs are drawn
by the browser with the file loaded as a `FontFace`. WOFF is unwrapped with the browser's
`DecompressionStream`, each table into its stated length and stopped past it, at most
256 MB of tables in all (security review 2026-11-13: a 500 KB table inflated to 512 MB
before its length was compared; acceptance `a WOFF table that inflates past its stated
length is refused without holding it`). A WOFF2 whose tables state more than 256 MB in
all is refused before it is decompressed (fontkit's brotli decoder allocates the stated
total first; acceptance `a WOFF2 whose tables state more than 256 MB in all is refused
before it is decompressed`). WOFF2 is decoded with the repository's own decoder
(`@gladoffice/fonts/woff2`, with the PDF writers' fontkit), loaded with the first WOFF2;
it reads no `hmtx` transform and no collections. WOFF2 is written by our own writer
(`woff2-write.ts`: the null transform for every table) and Brotli compressor
(`brotli.ts`), loaded only on Save As WOFF2; the repository has no WOFF2 encoder that runs
in the page (`woff2-encoder` is a test reference only). A collection opens as its first face
(that face written out as a font of its own, its shared tables copied): Info, Sample and
Glyphs show that face and Save As writes it; the reader (the agent's `info` and the CLI's
`font info`) lists every face by family and style, read from each face's `name` table in
place (2026-12-17 review: writing every face out to read its names held about ten copies of
a CJK collection's shared CFF table; `a collection's faces are named without writing them
out`). There is no face picker (2026-11-19;
before, collections were refused). Acceptance: `a font collection opens as its first face
and lists every face`, `a font collection opens as its first face and saves that face`,
`the reader lists a collection's faces`, `font_info reads a collection as its first face
and lists the faces`.

- **Info**: family, style, version, designer, licence text, glyph count, units per em,
  scripts covered, variable axes.
- **Sample**: an editable sample line at 12, 18, 24, 36, 48, 72 and 96 px; for a variable
  font, a slider per axis.
- **Glyphs**: every mapped character in a grid, grouped by Unicode block (our own compact
  block table, `blocks.ts`, which also names the scripts Info lists), with the code point
  on hover; clicking copies the character. Only the rows in sight are drawn. The grid is one
  Tab stop: the arrow keys, Home and End (of the row) and Page Up and Down move through the
  glyphs, Enter copies (acceptance `the section tabs and the glyphs take the arrow keys, each
one Tab stop`).
- **Save As** TTF (or OTF for CFF outlines: the sfnt unwrapped) and WOFF2, which compresses
  in slices so that its progress shows (`the compressor pauses often, with progress on the
way`, `Save As WOFF2 runs a step at a time: other tasks run meanwhile`).

Acceptance (`packages/viewer-font/tests/`): `the name table gives family, style and
version`, `the cmap lists every mapped character`, `a variable font lists its axes`, `a
WOFF unwraps to the same tables`, `Save As WOFF2 decodes back to the same sfnt`.

## Email (`email`)

Opens eml (our own MIME parser: headers with encoded words, multipart, base64 and
quoted-printable, charsets through `TextDecoder`) and msg (the MAPI property streams read
with the `cfb` compound-file reader the repository already uses for old Office files,
loaded only for a msg; a body kept only as compressed RTF gives no text, the plain body
Outlook stores beside it shows).

- Headers (From, To, Cc, Date, Subject), the body (HTML sanitized and without remote
  content, in a sandboxed frame on the content origin; else plain text), and the
  attachments as a list.
- Multipart parsing preserves line endings inside each part
  (`multipart bodies and attachments keep their original line endings`).
- The browser's own decoders read a large attachment; a part they refuse goes through ours
  (`a base64 attachment reads whole with line breaks, stray characters, no padding or a cut end`).
- **Bodies and parts** (2026-12-16 review): inside a `multipart/alternative` the first
  plain and the first HTML body are the two versions of one text (a blank plain version
  counts as none); outside one (a `multipart/mixed` with text before and after a photo)
  every body part is kept in order, a later plain part shown under the HTML one as plain
  text. A part with a Content-ID is hidden from the list only when the HTML body shows it
  as a picture (`src="cid:…"`, the one reference the sanitizer resolves); any other is an
  attachment, a link to it (`href="cid:…"`) included, and a `cid:` picture marked as an
  attachment still shows in the body (`every body part of a mixed message is kept in
order`, `a Content-ID part the body does not show is an attachment`,
  `packages/viewer-email/tests/email.test.ts`).
- An attachment opens in its editor or viewer in a new tab (`openNew`) or is saved as a
  file; one that cannot be saved says why under the list (`an attachment that cannot be saved
says why, until the next Save`).
- **Save As** PDF (headers and body) and EML (a msg becomes an eml with its attachments;
  an eml saves as itself).
- The PDF is laid out as text by the viewers' small PDF writer
  (`@gladoffice/viewer-email/text-pdf`, pdf-lib with the GladOffice fonts subset by
  `@gladoffice/fonts`, the standard PDF faces where the fonts cannot be read), loaded only
  on Save As PDF: the subject, the headers, the attachments' names and the plain body (or
  the text of the HTML body when the plain one is missing or blank; a table's cells
  separated by a tab), not a picture of the HTML layout.
  `Email PDF keeps ligature-forming words searchable`. The shared writer shapes text with
  `@gladoffice/pdf-text` and aligns right-to-left paragraphs to the right margin
  (`Email PDF preserves Arabic reading order, combining marks and emoji`,
  `packages/viewer-email/tests/text-pdf.test.ts`). A word wider than the line breaks
  between its characters wherever it falls in the paragraph (`the PDF of an HTML-only
table keeps its cells apart`, `a long address after other text wraps inside the page`,
  `packages/viewer-email/tests/email.test.ts`).
- Package entry `packages/viewer-email/src/index.ts`; Save As format ids `pdf`, `eml`.
- Multiparts nested deeper than 32 levels are left out (security review 2026-11-13: each
  level scans its body again, so a 1 MB message nested 20,000 deep took minutes).

Acceptance (`packages/viewer-email/tests/`): `encoded headers and a quoted-printable body
decode`, `a multipart message lists its attachments`, `HTML bodies lose scripts and
remote pictures`, `a msg gives its headers, body and attachments`, `a msg saves as an eml
that parses to the same message`, `multiparts nested past 32 levels stop there and open
fast`.

## Calendar and contacts (`calendar`)

Opens ics (events: unfolding, time zones, all-day events, `RRULE` shown as text and
expanded for the visible range for daily, weekly, monthly and yearly rules) and vcf
(vCard 2.1, 3.0, 4.0: names, phones, emails, addresses, organisations, photos). Our own
parsers.

- ics: a list by date and a month view; clicking an event shows its details. To-dos (`VTODO`) are
  neither shown nor exported: a line above both views gives their number, as do the assistant's
  reader (`todosLeftOut`) and the CLI's `calendar read` and `convert` (`todos_left_out`), so a file
  of tasks never looks empty (`the to-dos of an ics are said to be left out, to the reader and the
agent`).
- **Time zones** (2026-12-17 review): a `TZID` is an IANA zone the browser's `Intl` knows,
  or a Windows zone name (Outlook, Exchange and Outlook.com write `W. Europe Standard Time`,
  `Pacific Standard Time`…), which becomes its main IANA zone through a table taken once from
  Unicode CLDR's `windowsZones.xml` (the "001" rows; `windows-zones.json`, made by
  `tools/windows-zones.mjs`; Unicode License V3, NOTICE.md). Only a name neither knows (Outlook's
  `Customized Time Zone`) takes the file's own `VTIMEZONE`: the offset of the `STANDARD` or
  `DAYLIGHT` part that began last by its yearly rule (`a Windows time zone name keeps
daylight saving time`, `a file's own time zone keeps daylight saving time`). A time without a zone
  is given to the assistant and the CLI without `Z` (`a time without a zone says no Z`).
- **Rules**: `FREQ` daily to yearly with `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY`,
  `BYMONTHDAY` and `BYMONTH`, in date order whatever order the file lists them in (`an
unordered BYMONTH keeps every occurrence`). A rule with another `BY` part (`BYSETPOS`,
  `BYWEEKNO`, `BYYEARDAY`, `BYHOUR`…) shows its first occurrence only, its text still
  saying it repeats, never a wrong series (`a rule with BYSETPOS shows its first occurrence
only`). The description applies a monthly position to the whole weekday list
  or gives the original rule when the wording cannot express it
  (`repeat text keeps the position or the complete rule`).
- **Text**: UTF-8 (a byte-order mark dropped), also when its lines are folded by bytes, inside a
  character (RFC 5545, 3.1; `a UTF-8 file folded inside a character reads whole`); a file that
  is not UTF-8 either way (vCard 2.1 from older
  Outlook and phones writes the system code page) is read through the platform's legacy text
  reader, loaded only then (`a vCard in Windows-1252 keeps its accents`).
- The month view includes RDATE dates and date-times once, subject to exclusions and moves
  (`RDATE keeps additions, exclusions and moves`).
- A long calendar never freezes the page: the file is read in slices, the list makes its date
  formatters once, and it makes its events in blocks of 100, only those within 600 px of the
  view, the block with the focus and the one on each side of it, so that Tab goes on to the next
  event (`besideFocus`, `@gladoffice/ui/in-view`: the rule of every such list); an empty box
  stands for each other block (`a long calendar
makes one date formatter for its list, not one for each event`, `a long calendar draws only the
events near the screen, and keeps the one with the focus`). Each block's list has its day as
  its label and says each event's place among those of the whole day. The browser's own Find
  reaches only the events made.
- vcf: a list of contacts with a details pane. A 2.1 photo can continue on unindented
  base64 lines (`vCard 2.1 keeps a multiline photo`).
- **Save As** CSV and XLSX write one row per event or contact and a heading row in the UI
  language. A repeating event has one row with its rule as text. The Repeats cell
  includes iCalendar exclusions, added dates and moved
  occurrence identifiers (`calendar rows keep excluded, added and moved dates`).
  The Start and End headings name the reader's time zone. All-day dates include the last day. CSV is UTF-8 with a byte-order
  mark, RFC 4180 quoting, and a value a spreadsheet would run as a formula written as
  text: one starting with `=`, `@`, a tab or CR, or with `+` or `-` unless the rest is only
  digits, spaces, dashes, dots and parentheses, as in a number or a phone number (`a value
starting with + or - stays as it is in the CSV only when the rest is digits, spaces, dashes,
dots and parentheses`). The repository's only xlsx writer is the Sheets engine and its WASM, too heavy for
  a table of text, so XLSX is our own minimal writer (inline strings, bold headings,
  zipped with fflate), loaded only on Save As XLSX.
- Package entry `packages/viewer-calendar/src/index.ts`; Save As format ids `csv`, `xlsx`.

Acceptance (`packages/viewer-calendar/tests/`): `folded lines and escaped text parse`, `a
weekly rule expands inside the visible month`, `an all-day event has no time`, `a vCard
3.0 and 4.0 give names, phones and emails`, `events save as CSV with one row each`,
`contacts save as an XLSX that opens with the same rows`.

## Notebook (`notebook`)

Opens ipynb (nbformat 4; 3 is upgraded on reading). Read only.

- Markdown cells rendered (the repository's Markdown renderer), code cells highlighted
  (CodeMirror's highlighter as Code & Text uses, loaded on use), outputs: text streams,
  errors with their ANSI colours, `image/png`, `image/jpeg` and `image/svg+xml` pictures,
  `text/html` sanitized in a sandboxed frame on the content origin, `text/markdown`,
  `text/latex` as source.
  JavaScript and widget outputs are never run. The assistant reads JSON arrays as JSON
  (`JSON output keeps array elements`).
- **Save As** HTML (one self-contained page; its policy loads nothing from outside and
  runs no script; HTML outputs inline after sanitizing), PDF (the cells laid out as text
  by the Email viewer's small PDF writer, with PNG and JPEG output pictures, loaded only on
  Save As PDF) and PY (code cells joined, Markdown cells as comments, `# %%` cell
  markers).
- Highlighting covers Python and JavaScript or TypeScript kernels (the Lezer parsers Code &
  Text uses); other languages show as plain text. A Markdown cell shows in the page after
  DOMPurify, without style elements or attributes, classes or ids (it cannot take the app's
  own look or names); links open in a new tab on a click. A cell's pictures
  (`attachment:<name>`) become data URLs; a name that is not valid percent-encoding is
  looked up as written (`an attachment name with a stray % still opens`).
- Package entry `packages/viewer-notebook/src/index.ts`; Save As format ids `html`, `pdf`,
  `py`.

Acceptance (`packages/viewer-notebook/tests/`): `cells render in order with their
execution counts`, `a picture output shows and a script output never runs`, `ANSI colours
in an error become styled text`, `a Markdown cell keeps no class, id or style of its own on the
app's page`, `Save As PY joins the code with cell markers`, `Save As
HTML is one page without outside references`.

## Video (`video`)

Opens mp4, webm, mov and m4v with the browser's own `<video>` (on a blob URL, released when
the tab closes); a file the browser cannot decode says so.

- **A file that does not open** is read once with the container reader Save As uses
  (Mediabunny, loaded only then) to say why: a container it reads, with a video or sound
  track, is a browser limit (`BrowserLimitError`: "This video cannot be played in this
  browser", shell.md › Opening); a file it cannot read, or one with no track (a cut-off
  download), looks damaged ("This file looks damaged or is not a video"), never a browser
  limit.
- **A picture the browser cannot decode** (HEVC, ProRes, MPEG-4 Part 2 in many browsers):
  the metadata loads but the video has no width. When the reader finds a video track, the
  stage says so and the controls stay: "This browser cannot show this video's picture; the
  sound still plays" (with a sound track), else "This browser cannot show this video's
  picture". A file with no video track (sound in an MP4) shows no note. The frame grab
  (Save frame as PNG, Edit frame in Image) is disabled, with the shared disabled look,
  while the video has no picture; the viewer gives no reasons for disabled controls.

- Play and pause, seek, speed, volume, full screen; step one frame back and forward (the
  frame length is learned from `requestVideoFrameCallback` where present, else 1/30 s).
- **Frame grab**: the current frame as a PNG, saved through the shell's export or opened
  in an Image tab (`openNew`). `.png` is listed with the viewer's exports (`alsoExports`;
  shell.md, Format bubbles; owner decision, 2026-11-25).
- **Cut a part**: Set start and Set end mark the part at the current time, shown on the
  timeline; Clear part removes it. Save As writes only that part (the whole video when no
  part is marked).
- **Save As** WebM and MP4 where the browser encodes them: WebCodecs through Mediabunny's
  conversion (the MP4 and WebM muxer the video export already uses, copying what starts
  exactly at the part and re-encoding the rest), else `MediaRecorder` recording the part in
  real time; a format the browser cannot encode is not listed (probed when the video
  opens). GIF: frames taken by seeking, drawn to a canvas, `gifenc` (already in the
  repository). Each writer loads on its own Save As.
- **Save As GIF options** (owner request, 2026-12-15): after the shell's type chooser, a
  small dialog asks the **Width** (240, 360, **480** or 720 px) and the **Frame rate** (10,
  12, **15** or 24 fps) with the shared Select, then Save or Cancel (Cancel writes nothing).
  It is a modal `<dialog>` on the shared contract (`@gladoffice/ui/modal`): the width has
  the first focus, Tab stays inside and Escape is Cancel wherever the focus is.
  A video narrower than the width keeps its own width: a GIF is never scaled up, and its
  height follows the aspect. The frames are taken every 1/fps s from the part's start to its
  end (`gifTimes`), identical neighbours merged into one longer frame. The dialog starts at
  the values chosen last in the tab. An AI's save and a batch conversion ask nothing and
  take the values chosen last, else 480 px and 15 fps (agent-rpc.md, No editor dialog on an
  AI save). The core (`gif.ts`, DOM-free: the choices, `gifSettings` clamping a width to
  16–720 px and a rate to 1–24 fps, `gifSize`, `gifTimes`, `writeGif`; `video-gif.ts`: the
  frames from a hidden `<video>` and a canvas) is the one the CLI and MCP run in a local
  Chrome (CLI and MCP below).
- What a WebM or MP4 holds (`plan.ts`, DOM-free): an MP4 H.264 video and AAC sound (what
  players expect; video.md, 4 → MP4 sound is AAC: an Opus track is re-encoded as AAC, by
  the browser's encoder or else the bundled one, which Save As MP4 loads and registers with
  Mediabunny only when the plan asks for AAC for a track it re-encodes (`mp4Audio`), or keeps
  an AAC track that the writer may re-encode; Opus is kept only where neither encodes the
  track: no WebAssembly, the bundled encoder not loadable, a rate other than 44.1 or 48 kHz or
  more than two channels (5.1 Opus is not mixed down to stereo AAC); and an Opus track the
  browser cannot decode is copied as Opus, never dropped to re-encode it), a WebM
  VP9 or VP8 and Opus or Vorbis. A stream already in a codec of
  the container keeps it and is copied where the cut allows (a picture from the video's start;
  the picture of a cut is re-encoded in that codec where the browser encodes it; sound is
  copied from its decoder's warm-up packet, up to 0.3 s before the part, `COPY`, so a cut or
  an AAC priming packet before zero needs no re-encoding; a WebM takes no packet before the
  part, so a WebM cut whose sound the browser cannot decode copies it from the first packet in
  the part, `copyOptions`; sound that still cannot be copied, as across a gap longer than
  0.3 s at the cut, and cannot be decoded is dropped and said); any other stream is
  re-encoded (a WebM's VP9 or AV1 becomes H.264 in an MP4, never copied). MediaRecorder
  writes an MP4 only as `video/mp4;codecs=avc1,mp4a.40.2`, else as
  `video/mp4;codecs=avc1,opus`.
- Encoder limits: the video codec is probed (`VideoEncoder.isConfigSupported`, through
  Mediabunny) at the video's own size; where the encoder does not take it, the video is
  scaled down to fit 1920 × 1080 (aspect kept, even sides) and a notice says so ("This
  browser cannot encode MP4 at this video size: it was saved at 1920 × 1080"). A format the
  encoder does not take even at that size is not listed (the probe when the video opens is
  at the size fitting 1920 × 1080).
- Sound the browser cannot encode for the container (or cannot decode) is dropped and a
  notice says so after saving ("This browser cannot encode the sound for MP4: the saved
  video has no sound"). An MP4 whose sound stays Opus (no AAC encoder; WebCodecs, or
  MediaRecorder's `video/mp4;codecs=avc1,opus` when the part has sound) says so ("The sound
  is Opus because this browser cannot encode AAC; some players and apps may not play it";
  video.md, 4). Notices go back with the converted file (the viewer frame's
  converter `notices`) and the shell shows them once the file is written.
- Closing the viewer cancels a Save As still running: a WebM or MP4 conversion with the
  bundled AAC encoder's Worker, a MediaRecorder recording with its hidden video (closed
  while the hidden video still loads or seeks, no recording starts), a GIF between frames.
- A recording whose video or recorder fails on the way fails the Save As: no part of a file is
  written.
- The tab reports playing sound to the shell (`onPlaying`).
- **CLI and MCP** (owner request, 2026-12-15): `gladoffice convert clip.mp4 --to gif`
  (also `.webm`, `.mov`, `.m4v`; the MCP `convert` tool with `to: "gif"`) runs the same
  `video-gif.ts` on the CLI's design page in a local Chrome, Chromium or Edge, with
  `--width <px>` (16–720, default 480, never scaled up), `--fps <n>` (1–24, default 15),
  `--start <s>` and `--end <s>` (the part, clamped to the video; default the whole video).
  `detail` gives `width`, `height`, `fps`, `frames` (the moments taken, before identical
  ones merge), `start` and `end`. Without a browser: `unavailable` (`detail.needs:
"browser"`); a video the browser cannot decode: `conversion_failed`. WebM and MP4 from a
  video stay in the app (headless-parity.json).

Format ids: `webm`, `mp4`, `gif`.

Acceptance (`packages/viewer-video/tests/`): `a file the reader cannot read or that has no
track fails as damaged, not as a browser limit`, `a readable video the browser cannot play
fails as a browser limit`, `a video whose picture the browser cannot decode opens with a
note on the stage and its controls`, `the frame grab is off while the picture cannot be
decoded, on when it shows`, `the cut range clamps to the video and keeps
start before end`, `Save As lists only the formats this browser encodes`, `a GIF of a cut
has the frames of that range`, `an MP4 holds H.264 and AAC (Opus where AAC is not encoded),
a WebM VP9 or VP8 and Opus or Vorbis`, `MP4 sound is AAC where the browser encodes it, else
Opus`, `MediaRecorder writes MP4 with AAC where it can, else with Opus`, `a stream already
right for the container is kept (copied where the cut allows)`,
`sound the browser cannot encode is dropped and said`, `a video larger than the encoder
takes is scaled down to fit 1920 × 1080`, `an Opus track the browser cannot decode is copied
into the MP4, never dropped for AAC`, `MP4 Save As asks for the bundled AAC encoder only when a
sound track is re-encoded as AAC`, `closing the viewer cancels a Save As in progress`, `an AAC
track kept in the MP4 readies the AAC encoder for the writer, who may re-encode it`, `the
writer copies sound from its warm-up packet and re-encodes the picture of a cut`, `surround
sound the bundled AAC encoder cannot keep stays Opus`, `closing the viewer stops a
MediaRecorder Save As and its hidden video`, `a %s that fails while recording ends the Save As,
and no part of a file is written`, `closing the viewer stops a GIF Save As between
frames`, `GIF options clamp to the limits and fall back to the start values`, `a GIF is
never scaled up`, `a GIF has duration × fps frames within the cut`, `Save As GIF asks the
width and frame rate; Cancel writes nothing; an AI save takes the last`, `a WebM cut copies sound it cannot decode from the first packet in the part`, `Save
As MP4 of an AAC MP4 keeps its sound where no AAC encoder runs` (`encode-copy.test.ts`: the
real conversion in Node, where only copies are possible). E2E (`e2e/web/video.spec.ts`): `a WebM plays, grabs a
frame as a PNG and saves a cut`, `Save As GIF asks the width and frame rate and writes
them`; (`packages/cli/tests/video-gif.test.ts`) `convert writes a video as a GIF with the
width, frame rate and part asked`; (`e2e/web/viewers-video.nightly.spec.ts`): `Save As MP4
writes AAC sound, with the bundled encoder where the browser has none`.

## 3D model (`model`)

Opens glb, gltf (self-contained; outside files a `.gltf` names are not fetched and the
viewer says what is missing), obj and stl with **three.js** (MIT; only the core and the
loaders and exporters used, imported by path so the rest is tree-shaken), loaded when a
model opens.

- Outside files are never fetched: a glTF whose buffers are outside it does not open and
  names them; its outside pictures are left blank (every URL the loader asks for that is
  not `data:` or `blob:` is swapped for a blank picture) and named under the model; an
  OBJ's `mtllib` is named and not read.
- Compressed glTF: a glTF that lists Draco (`KHR_draco_mesh_compression`), meshopt
  (`EXT_meshopt_compression`, `KHR_meshopt_compression`) or KTX2/Basis
  (`KHR_texture_basisu`) in `extensionsUsed` or `extensionsRequired` opens with three.js's
  own decoders, each loaded only for a file that lists it, from our own origin, and never
  in a first open ([scene3d.md](scene3d.md), Saving and opening). A KTX2 texture is
  transcoded for the view's renderer; without one (Node, the CLI) it is left blank and
  named, as an outside picture is. A decoder that cannot load (offline before it was ever
  fetched) stops the file with that decoder's name.
- A self-contained glTF (its buffers, and perhaps pictures, inside it as `data:` URLs) is
  repacked as a GLB before three.js reads it (`inlineAsGlb` in
  `packages/scene3d-core/src/io/gltf.ts`): three.js would fetch those URLs, and the web CSP
  keeps `data:` out of `connect-src`, which is not loosened for this. For the same reason
  every `data:` URL the loader still asks for (a GLB's picture given as one, the blank
  picture) is read through a `blob:` URL of its bytes.
- Orbit, pan and zoom with mouse, touch and keys (arrows pan, with Shift, Ctrl or ⌘ they
  orbit, + and - zoom); Reset view; wireframe on and off; a neutral light rig; the grid
  (on) and axes (off) on and off; the model's size, triangles and vertices (distinct
  positions). These buttons sit in the File row. The background and grid take the
  theme's tokens and follow a theme change.
- **Save As** GLB, OBJ and STL (three.js exporters, each loaded on its Save As). The
  model is written as loaded, with its own materials, whatever the view shows: the
  wireframe, grid, axes, light rig and helpers belong to the view and never reach a saved
  file (a wireframe material would make the GLB exporter write lines). Hidden objects are
  left out of every format, and OBJ and STL are written at the objects' current places. A GLB
  holds the shown scene only and keeps the file's copyright notice and `asset.extras`.
- **A large OBJ or STL is read off the page** (2026-12-23): three.js reads their text in one
  synchronous call (200,000 triangles held the window for about a second), so an `.obj` or
  `.stl` of 1 MiB or more is read and counted in a worker (`@gladoffice/platform/timed-worker`, no time
  limit, stopped as soon as it has answered) and only its geometry arrays, moved, and its
  materials' settings come back. A smaller one, every other format and a page without a
  worker read as before; the model is the same either way.
- Reading, saving, the statistics and the view live in `@gladoffice/scene3d-core`
  (`./io` and `./view`, [scene3d.md](scene3d.md)), shared with the 3D editor;
  `packages/viewer-model` keeps the viewer's interface and strings.

Format ids: `glb`, `obj`, `stl`.

Acceptance (`packages/scene3d-core/tests/io.test.ts`): `an STL and an OBJ give their
triangle counts`, `a glTF naming outside files reports them and fetches nothing`, `a
self-contained glTF opens without fetching data: URLs`, `a GLB's data: picture loads
without fetching data: URLs`, `Save As STL reads back with the same triangles`, `OBJ and
STL leave hidden objects out and write current places`, `Save As with the wireframe on
writes the model as loaded`, and the
decoder tests of [scene3d.md](scene3d.md) (Saving and opening); (`packages/viewer-model/tests/`)
`the viewer reads and saves through core as before`, `a large OBJ is read in a worker, a small one
on the page`, `a large STL is read in a worker, a small one on the page`, `a large OBJ that cannot be read says so and stops its worker`;
(`packages/scene3d-core/tests/io-obj.test.ts`) `a file sent from a worker is the model the
page reads`. E2E (`e2e/web/model.spec.ts`): `a GLB opens, orbits
and saves as STL`; (`e2e/web/large-open.spec.ts`) `a large OBJ opens from its worker`, `a large STL opens from the same worker`, `a tab
closed while a large file opens leaves the next one to open`.

## Fixed-page documents (`paged`): DjVu and XPS (Beta; owner, 2026-11-11)

The CLI's `paged read` and the MCP `paged_read` exist only with `FEATURE_BETA_FORMATS` on
([architecture.md](architecture.md#feature-switches), Beta formats); so do `cad read`,
`cad_read` and `convert` DXF → SVG.

One viewer, **DjVu & XPS**, for the two page formats that are not PDF: `djvu`, `djv`
(`image/vnd.djvu`) and `xps`, `oxps` (`application/vnd.ms-xpsdocument`, `application/oxps`).
`packages/viewer-paged` holds the shared page view; each format's reader loads when a file of
that format opens. Decided by the lead (2026-11-12): one kind for both, since they share every
control; DjVu and XPS decoding is our own code, because every DjVu library is GPL (DjVuLibre,
DjVu.js) and the rule is no new WASM.

- **Page view.** Pages in one vertical scroll, drawn on canvases only while near the viewport
  (a page far away keeps its size and frees its pixels). Controls in the File row after File:
  previous and next page, a page number field with the count ("3 / 120"), zoom out, zoom in,
  Fit width (the default). Keys: PageUp/PageDown, Home/End, Ctrl/⌘ + and −. Nothing else:
  no thumbnails, no search, no text selection, no rotation.
- **DjVu** (`packages/djvu`, Apache-2.0, DOM-free, our own decoder written from the public DjVu 3
  specification; never from GPL source): single-page files (`FORM:DJVU`) and bundled
  multi-page files (`FORM:DJVM` with `DIRM`), legacy IW44 picture files (`FORM:PM44` colour,
  `FORM:BM44` grey: one page, its `PM44`/`BM44` chunks the background at full size, no
  mask; the page size from the first chunk, 100 dpi), shared `INCL` chunks (`Djbz` dictionaries);
  the ZP coder, BZZ, JB2 masks (`Sjbz`), IW44 backgrounds and foregrounds (`BG44`, `FG44`,
  colour and grey, progressive chunks), `FGbz` palettes, and the composition of mask,
  foreground and background at the page's size (`INFO`: size, dpi, rotation); the hidden text
  (`TXTz`, `TXTa`) as plain text per page; the outline (`NAVM`) is not shown. Indirect
  multi-page files (pages in separate files) cannot be opened: "This DjVu file keeps its
  pages in other files". JPEG-coded chunks (`BGjp`, `FGjp`) are decoded by the browser
  (`createImageBitmap`); in Node such a page reports them as not decoded. Decoding runs in a
  worker, one page at a time; the API is
  `openDjvu(bytes) → { pageCount, page(i) → { width, height, dpi }, render(i, scale?) →
{ width, height, rgba }, text(i) → string }`.
  As built (2026-11-12): `packages/djvu` holds the decoder, written from the DjVu 3
  specification (Lizardtech, November 2005) and the Z-Coder paper (Bottou, Howard and Bengio,
  DCC 1998), with DjVuLibre's command-line programs used only as an output oracle. Where the
  printed specification is wrong or silent, the code follows the reference output and says so
  in place: the ZP coder decodes the MPS when C ≥ Z and adapts on an MPS only when it
  renormalizes; BZZ's pass-through split is 0x8000 + A/2 (IW44 keeps the printed 3A/8); state
  163's increment is 0x0117; JB2's phase-2 bit is 1 while the number lies beyond the range
  tested, and the first line starts at column 0; the YCbCr rounding is DjVuLibre's; in IW44's
  inverse transform a row of 4 to 7 samples at its scale (kmax 3 to 6) gives the missing odd
  neighbours past its end, up to c7, the value of its last odd sample (other rows and all
  columns use 0, as printed), and a coefficient activated but not yet refined is drawn at
  1.5 − 1/8 of its activation step (its coding state keeps 1.5); with the top bit of the IW44
  header's delay byte clear (c44 `-crcbhalf`; the specification says that bit is ignored) the
  chroma is reconstructed at half resolution and each sample repeated over 2 × 2 pixels. JB2 masks (all record types,
  refinement, shared dictionaries, numcoder resets) and IW44 pictures of any size, edges
  included, decode bit-exact on the fixtures (2026-11-13; before, pictures whose size is not a
  multiple of 32 were up to 86 levels off in the right and top blocks). `page(i)` also returns `rotation` (clockwise degrees; width and height are
  as shown); `render(i, scale)` aligns reduced pixels to the page's bottom edge like the format;
  `jpegs(i)` hands out BGjp/FGjp bytes and `openDjvu(bytes, { decodeJpeg })` takes a
  synchronous decoder for them (without one the layer is left out). Errors: `DjvuFormatError`
  (not DjVu), `DjvuIndirectError` (pages in other files), `DjvuPageError` (one page).
  MMR masks (`Smmr`) are not decoded. Opening reads the directory and, per page, only its
  `INFO` chunk; a page whose `INFO` cannot be read takes the previous page's size (the
  first page US Letter at 300 dpi) and shows "This page could not be drawn", and the
  rest of the document opens (`a page without a readable INFO opens with the others`); a page's chunks are decoded when it is drawn, and a shared dictionary once per
  document (2026-11-13, measured on a 62-page colour book of 2.9 MB in Bun on a loaded machine:
  opening 2–3 ms, its first page 480 ms before and 300 ms after the columns' inverse transform
  ran row by row and the background's scaling blended each pair of rows once; the 17 s the
  sample check timed in the browser are not decoding).
- **XPS** (`packages/viewer-paged/src/xps/`, our own reader on `fflate`): the OPC package
  (`_rels`, `FixedDocumentSequence`, `FixedDocument`, `FixedPage`; interleaved `[n].piece`
  parts joined), each page drawn as inline SVG built with DOM calls from the page's markup:
  `Canvas` (transform, opacity, clip), `Path` (abbreviated geometry and `PathGeometry`
  figures; fill rule), `Glyphs` (`UnicodeString`, `Indices` advances, `OriginX/Y`,
  `FontRenderingEmSize`, `BidiLevel` left to the browser; embedded fonts, with obfuscated
  `.odttf` fonts restored from their GUID name, loaded as `FontFace` objects and released
  with the tab), brushes (`SolidColorBrush` with sRGB `#AARRGGBB` and scRGB colours,
  `ImageBrush` with viewbox and viewport, `LinearGradientBrush`, `RadialGradientBrush`;
  a `VisualBrush` is drawn once, untiled; past 256 visual brushes in one page the rest
  are grey boxes, so a page whose brushes fan out into each other cannot freeze the tab:
  `nested visual brushes stop at the page's budget`), resource dictionaries in the page and in remote
  parts. Pictures come only from the package (JPEG, PNG, TIFF through the image editor's
  decoder loaded on use, JPEG XR left out with a grey box); nothing a file names outside
  the package is fetched. Page markup is never inserted as HTML. Hyperlinks
  (`FixedPage.NavigateUri`) to `http`/`https` open on a click in a new tab; other targets
  are ignored. A package with a digital rights or encrypted part fails with a plain reason.
- **Save As**: **PDF** (every page as a picture at 150 dpi, DjVu at its own resolution up
  to 300 dpi, JPEG for photographs and PNG for two-colour pages, written with the pdf-lib
  the repository already has; the hidden text of a DjVu is not carried — a notice says
  "The PDF holds pictures of the pages; its text cannot be selected") and **PNG** (the
  current page). Both load their writers on the Save As.
- **AI** (AI, above): `info` (format, pages, page sizes, whether the file has text) and
  `page:<n>` (the page's text: the DjVu hidden text; an XPS page's `UnicodeString`s in
  document order). CLI and MCP: `paged_read` (`gladoffice paged read`), with `--part`,
  `--offset`, `--limit`, on the DOM-free readers; `guide("viewers")` lists it.
- **Shell.** Kind `paged`, label "DjVu & XPS", lucide `book-copy`, after 3D model on the
  Other viewers page (ten viewers with `cad`); its own soft kind colour (shell.md, Kind
  colours); the extensions join Open's picker and the PWA file handlers.

As built (2026-11-12, `packages/viewer-paged`): every page view, converter and the reader see
one internal `PagedDocument` (`src/paged.ts`: page count, page size in CSS px, `draw` into a
page box with a cleanup that frees its pixels, `raster` for Save As, `text`). The format is
told by the first bytes (`AT&TFORM` DjVu; a zip, or an OLE file, XPS), else by the extension.
An XPS page is inline SVG in its box (a far page's SVG is removed); a DjVu page is a canvas.
The DjVu decoder is loaded in its worker by `loadDecoder()` in `src/djvu-decoder.ts`, the only
place that names `@gladoffice/djvu`. There the decoder's typed errors get a `code`
(`format`, `indirect`, `page`) that crosses the worker boundary with the name and message;
`indirect` becomes the indirect-document reason. The view asks for a fraction of the page's
resolution and the adapter takes the decoder's whole reduction that is at least that large;
before a page renders, its JPEG layers (`jpegs(i)`) are decoded in the worker with
`createImageBitmap` and handed to the decoder's synchronous `decodeJpeg` (left out where the
worker has no `createImageBitmap` or `OffscreenCanvas`). A protected XPS is one wrapped in an OLE file (how rights
management stores it). `ImageBrush` flip tile modes are drawn as plain tiling; an untiled
picture is clipped to its path. PNG files (Save As PNG, two-colour PDF pages) are written by a
small writer of our own on `fflate`; JPEG pages use `OffscreenCanvas`. The DOM-free subpaths
for the CLI: `@gladoffice/viewer-paged/xps-read` (`xpsPages(bytes)`) and
`@gladoffice/viewer-paged/reader` (`pagedReader`), whose parts are `info` and `page:<n>`.

Acceptance:

- `packages/djvu/tests/zp.test.ts`, `bzz.test.ts`, `jb2.test.ts`, `iw44.test.ts`,
  `document.test.ts`: `the ZP coder decodes what the reference encoder wrote`, `BZZ gives
back the text it packed`, `a JB2 mask decodes to the reference bitmap`, `a JB2 page uses
a shared dictionary`, `an IW44 picture decodes within one level of the reference per
channel`, `an IW44 picture whose size is not a multiple of 32 matches the reference up to its
edges`, `an IW44 picture with half-resolution chroma matches the reference`, `a compound page composes mask, foreground and background`, `a bundled
document lists its pages and reads each`, `a standalone IW44 picture file opens as one
page`, `opening a many-page bundled document decodes no page data`, `an indirect document says its pages are in
other files`, `hidden text reads per page`, `a damaged chunk fails that page, not the
document`. Fixtures are tiny files we made ourselves with DjVuLibre's encoders from our
  own pictures (a build tool, not shipped; `ASSET-MODIFICATIONS.md`), with reference
  bitmaps from its decoder stored beside them.
- `packages/viewer-paged/tests/xps.test.ts`: `the package lists its pages in order`,
  `interleaved parts are joined`, `a path and its brush become SVG`, `glyphs are placed by
origin, size and advances`, `an obfuscated font is restored from its GUID`, `a picture
outside the package is never fetched`, `page markup never becomes live HTML`.
- `packages/viewer-paged/tests/view.test.ts`: `pages far from the viewport hold no
pixels`, `the page field goes to that page`, `Fit width follows the tab's width`.
- `packages/viewer-paged/tests/convert.test.ts`: `Save As PDF writes one picture page per
page and says the text is not selectable`, `Save As PNG writes the current page`.
- `packages/viewer-paged/tests/reader.test.ts`: `the reader describes the file and reads
each part`.
- `packages/cli/tests/viewers.test.ts`: `paged_read gives the pages and a page's text of a
DjVu and an XPS file`.
- E2E (`e2e/web/viewer-paged.spec.ts`): `a DjVu file opens and shows its first page`, `a
DjVu page with a JPEG background shows it and saves as PDF` (the worker's browser JPEG
  decoding; the file is built in the test, since the decoder's fixtures have no JPEG layer),
  `an XPS file opens, turns pages and saves as PDF`.

## CAD drawing (`cad`): DXF (Beta; owner, 2026-11-11)

A read-only view of a `.dxf` drawing (`image/vnd.dxf`), `packages/viewer-cad`, our own
parser and SVG renderer (no library). DWG is not opened (a closed format): a `.dwg` file
stays unknown.

- **Reads** ASCII DXF (R12 to 2018) and binary DXF (the `AutoCAD Binary DXF` sentinel);
  text in the file's code page (`$DWGCODEPAGE`, through the platform's legacy text reader,
  loaded only for a file that is not UTF-8). Sections `HEADER` (`$EXTMIN/$EXTMAX`,
  `$INSUNITS`, `$ACADVER`), `TABLES` (layers with colour, frozen and off; line types by
  name only), `BLOCKS`, `ENTITIES`. Entities drawn: `LINE`, `LWPOLYLINE` and `POLYLINE`
  (with bulges as arcs, closed flag; 3D polylines projected on XY), `CIRCLE`, `ARC`,
  `ELLIPSE`, `SPLINE` (from control points and knots, sampled; fit points as a polyline),
  `POINT`, `SOLID`, `TRACE` and `3DFACE` (filled or outlined), `HATCH` (solid fills and
  boundary paths; patterns as their outline), `TEXT`, `MTEXT` (its formatting codes
  removed, line breaks kept) and `ATTRIB`, `DIMENSION` (through its anonymous block),
  `LEADER`, `INSERT` (blocks nested to 16 levels, scale, rotation, rows and columns).
  Other entities (`3DSOLID`, `IMAGE`, `VIEWPORT`, `MESH`, proxies) are skipped and
  counted. Model space only; paper-space layouts are not shown. Extrusion directions
  other than +Z or −Z are ignored (−Z mirrors X).
- **Colours.** By entity, by layer and by block (the AutoCAD Colour Index table and true
  colour, group 420). The drawing is shown on its own ground: dark (`#212830`) or light
  (white), chosen by one button "Light background" / "Dark background" (dark first, as
  CAD programs draw); colour 7 and near-ground colours are drawn in the opposite of the
  ground. These are document content, not chrome, so they do not follow the theme. Line
  weights are one hairline (`vector-effect: non-scaling-stroke`).
- **View.** The drawing fitted to the tab; wheel and pinch zoom about the pointer, drag to
  pan (the arrow keys too, 40 px a press), **Fit** button and the `0` key, zoom in/out buttons. A **Layers** button opens a
  menu listing the layers as checkbox rows (`menuitemcheckbox`; frozen and off layers start
  unticked); a row toggles its layer and the menu stays open for the next one. The menu takes the focus
  on its first row, and the arrow keys move through it. Escape, on
  the button or in the menu, closes it and gives the button the focus back; the menu opens
  under its button and stays in the window (shell.md, Menus stay in the window; acceptance
  `Escape on the Layers button or in its menu closes the menu and focuses the button`,
  `the Layers menu stays in the window on a phone`).
  Nothing else: no measuring, no selection, no editing.
- **Limits.** A file over 64 MB or 2 000 000 entities after block expansion is not drawn:
  the failure panel says the drawing is too large. Parsing runs in a worker.
- **Save As**: **SVG** (the visible layers on the chosen ground, real line colours),
  **PNG** (the drawing's extent, longer side 4096 px) and **PDF** (one page, vector, with
  the pdf-lib already in the repository: lines, arcs as curves, fills and text in
  Helvetica; text outside WinAnsi is drawn as its outline from the page font when one is
  loaded, else left out with a notice). Each writer loads on its Save As.
- **AI**: `info` (version, units, extent, counts by entity type, skipped types, layer
  count), `layers` (names, colours, entity counts), `texts` (every `TEXT`, `MTEXT` and
  attribute string with its layer and position, with `offset`). CLI and MCP: `cad_read`
  (`gladoffice cad read`); `convert` gains DXF → SVG (DOM-free).
- **Shell.** Kind `cad`, label "CAD drawing", lucide `drafting-compass`, last on the Other
  viewers page; its own soft kind colour.

Acceptance:

- `packages/viewer-cad/tests/parse.test.ts`: `group codes and values pair up in ASCII and
binary files`, `layers carry colour and visibility`, `a polyline bulge becomes an arc`,
  `nested inserts place their blocks with scale and rotation`, `MTEXT codes are removed
and line breaks kept`, `text in a legacy code page is read`, `aligned and fit text runs
between its two points`, `caret codes in text are decoded, and only the documented ones`, `centre, right and middle text sits at its second point`,
  `unsupported entities are counted, not drawn`, `a drawing over the limit is refused`.
- `packages/viewer-cad/tests/render.test.ts`: `entities become SVG in the drawing's
extent with Y up`, `colour comes from the entity, its layer or its block`, `colour 7
contrasts with the ground`, `a hidden layer draws nothing`, `an arc with a mirrored
extrusion turns the other way`, `fitted text is squeezed or stretched to its length`.
- `packages/viewer-cad/tests/view.test.ts`: `the wheel zooms about the pointer`, `Fit
shows the whole extent`, `unticking a layer hides its entities`, `Escape on the Layers
button or in its menu closes the menu and focuses the button`, `the Layers menu stays in the
window on a phone`, `the CAD buttons are named toolbar buttons`.
- `packages/viewer-cad/tests/convert.test.ts`: `Save As SVG holds the visible layers`,
  `Save As PDF writes one vector page`, `Save As PNG is the extent at 4096 px`.
- `packages/viewer-cad/tests/reader.test.ts`: `the reader describes the file and reads
each part`.
- `packages/cli/tests/viewers.test.ts`: `cad_read gives the layers and texts of a DXF`,
  `convert makes an SVG from a DXF`.
- E2E (`e2e/web/viewer-cad.spec.ts`): `a DXF file opens, hides a layer and saves as SVG`.

As built (2026-11-12): `@gladoffice/viewer-cad` exports `mountEditor` (`.`), and DOM-free
`./parse` (`parseDxf`, `CadError`, `LIMITS`), `./svg` (`drawingToSvg`) and `./reader`
(`cadReader`) for the CLI. The parser expands every block into paths of lines and cubic
Béziers in drawing units (arcs, bulges and ellipses as Béziers, so nested transforms stay
exact; splines sampled) and text labels; the extent is that of what is drawn, else the
header's. A label's width is estimated: 0.95 text heights per character, one em (height / 0.718)
per wide East Asian character (`the extent holds a wide (CJK) text's whole width`). A code page `$DWGCODEPAGE` names is read with the browser's `TextDecoder`; the
platform's legacy text reader (`detectLegacyEncoding`) is loaded only for a file that is not
UTF-8 and names no known code page. An entity on layer 0 inside a block takes the INSERT's
layer (for its visibility and ByLayer colour); ByBlock takes the INSERT's colour. MTEXT is
not wrapped at its width and its inline font and height changes are ignored. Polygon and
polyface mesh POLYLINEs are skipped and counted as `POLYLINE`; ATTDEFs (shown only in the
block editor) are neither drawn nor counted. The view draws each layer once as a `<g>` with
one `<path>` per colour and hides an unticked layer in place; the ground button draws again.
PNG and PDF use the chosen ground and the visible layers like SVG; the PDF page's longer side
is 1190.55 pt (A3), lines are PDF hairlines (width 0). Text Helvetica cannot write is left out
of the PDF with the notice "Some text uses characters the PDF font cannot write and was left
out" (no outlines from a page font). A `TEXT` with horizontal justification Aligned (72 = 3)
or Fit (72 = 5) runs from its first point (10/20) to its second (11/21) along their direction:
Aligned scales the height to that length (by the width estimate above), Fit keeps it, and
both are drawn exactly to the length (SVG `textLength` with `lengthAdjust="spacingAndGlyphs"`,
PDF horizontal scaling `Tz`, the extent the length); without a second point they start at the
first. Centre, Right and Middle (72 = 1, 2, 4) and any vertical justification sit at the
second point (2026-11-13). Caret codes in `TEXT`, `ATTRIB` and `MTEXT` are decoded, only the
documented ones: `^J` (and `^M`, `^M^J`) a line break, `^I` a tab (a space in the PDF), `^ ` a
caret; other carets stay as written; a `TEXT` with a line break is drawn as lines a height and
two thirds apart (2026-11-13). A `\U+` escape takes exactly four hex digits, so
`25\U+00B0C` reads "25°C" (`a \U+ escape takes four hex digits`). A shape with a coordinate
that is not a finite number (a missing group, `1e400`) is left out, so the rest of its
layer's colour still draws (`a shape with a non-finite coordinate is left out alone`; 2026-12-17
review). Parsing in a worker that does not finish within 60 s
counts as too large.

As built (2026-11-12, CLI and MCP): `gladoffice paged read` / `paged_read` reads DjVu with
`@gladoffice/djvu` (hidden text; an indirect document answers `unsupported`) and XPS with
`@gladoffice/viewer-paged/xps-read`, both through `@gladoffice/viewer-paged/reader`; without a
part it gives the description and `page:1`. `gladoffice cad read` / `cad_read` parses with
`@gladoffice/viewer-cad/parse` and reads through `/reader`; without a part it gives the
description and `layers`. Lists (`layers`, `texts`) page by item from `offset`, a page's text
by character, both within `limit`. `convert` DXF → SVG writes the layers that are on, on the
dark ground the viewer opens with (`@gladoffice/viewer-cad/svg`).

## More formats in the existing editors

- **Apple Keynote** (`key`) opens through the LibreOffice converter
  (`packages/office-convert`) as a new copy in Slides (`openOnly`: saved as pptx), like
  `.ppt` (owner decision, 2026-11-11). **Apple Pages, Numbers and Keynote, Visio and
  Publisher are Alpha** (owner, 2026-11-20): each is routed in the web app as an open-only
  format of its editor (`kindRegistry`, `apps/web/src/shell-registry.ts`: `pages` in Docs,
  `numbers` in Sheets, `key` in Slides, `vsdx`, `vsd` and `pub` in Design), with no feature
  switch, and read through the converter (the two items below); the desktop app carries the
  same converter package (`apps/desktop/converter.json`, [desktop.md](desktop.md#release-workflow)). Where the
  converter is not deployed, or its build does not read the format (only formats listed
  in `convert/manifest.json` `reads` are tried), the existing `ConverterUnavailableError`
  text is shown. Finding (2026-11-11): the deployed Impress module has libetonyek's
  Keynote filter; the stock WebAssembly configuration strips the Pages and Numbers
  filters from Writer and Calc (`ENABLE_WASM_STRIP_SWEXPORTS`, `…_SCEXPORTS`); the rebuild below
  restores them.
- **Apple Pages and Numbers (owner, 2026-11-11; Alpha since 2026-11-20).** `.pages` opens in Docs and
  `.numbers` in Sheets through the converter as a new copy (`openOnly`, saved as docx and
  xlsx), like Keynote: the Writer and Calc modules are rebuilt keeping libetonyek and its
  `PagesImportFilter` and `NumbersImportFilter` (`tools/lo-wasm/patches/iwork-filters.patch`;
  the smallest change that links the two filter libraries, not the removal of the whole
  `ENABLE_WASM_STRIP_SWEXPORTS`/`…_SCEXPORTS` switches unless that proves necessary). A
  format is routed in the app only when the deployed `convert/manifest.json` lists it in
  `reads`; with an older package the file gets the `ConverterUnavailableError` text. The
  extra download per module is measured with `tools/lo-wasm/measure.mjs` and recorded in
  `tools/lo-wasm/README.md` and `TODO.md`. The iWork formats of 2013 and later (IWA) and
  of '09 (XML) are whatever libetonyek reads; a file it cannot read fails with the
  converter's error.
  As built (2026-11-12, converter): `iwork-filters.patch` keeps libetonyek in the Writer and
  Calc builds (`configure.ac` dropped it there) and compiles and registers the two filters
  outside the strip switches, which stay; the filter and type-detection configuration was
  never stripped. Package `convert-release-2026-11-12` lists `pages` and `numbers` in `reads`.
  Download per module (`tools/lo-wasm/README.md`): Writer +193 KB (25.87 MB brotli), Calc
  +107 KB (26.80 MB). An owner's Pages file (2013+ format) opened in Docs in Chromium; no
  Numbers file was available, so Numbers is checked only as far as the filter is in the
  wasm and registered.
- **Visio and Publisher into Design (owner, 2026-11-11; Alpha since 2026-11-20).** `.vsdx`, `.vsd` (the same
  filter reads both) and `.pub` open as a **new design** (`openOnly`, saved as `.glad`):
  one design page per drawing or publication page, at the page's size, with shapes, text
  and pictures editable as far as the conversion keeps them. Route (lead decision,
  2026-11-12): the Impress module is rebuilt with libvisio and libmspub (LibreOffice's
  `wpftdraw` filters; both MPL-2.0, like LibreOffice) and nothing else of that library if
  they can be separated (CorelDRAW, FreeHand, PageMaker, QuarkXPress and Zoner are not
  wanted); the file loads as a drawing, is stored as an OpenDocument drawing in the
  converter's memory file system, loaded again as a presentation (the `impress8_draw`
  filter) and exported as pptx, in one `gladoffice_convert` job (the native entry takes
  the chain); the pptx then opens through the existing PowerPoint reader as a design, not
  a deck (`kind: 'design'`, page size from the slide size; a file whose pages differ in
  size keeps the first page's size, a notice says so). If that chain cannot be built, the
  fallback is one picture per page (SVG from the drawing's SVG export) on a design page,
  and the spec says so here. `.pub` is also what SSH public keys are called: a `.pub` file
  goes to Design only when its first bytes are the OLE signature (`D0 CF 11 E0`), else it
  is text (Code & Text), by the unknown-file rules of conversions.md. `.pub` stays out of the PWA
  manifest's file handlers (coordinator decision, 2026-11-12: on Linux and macOS a `.pub` is
  usually an SSH public key); Publisher files open through Open and a drop. Not planned: dwg,
  rar. `manifest.reads` gains `pages`, `numbers`, `vsdx`, `vsd`, `pub`; `OpenOnlyFormat`
  and `iwork-build.test.ts` follow (`VisioImportFilter`, `MSPUBImportFilter` in `impress`).
  As built (2026-11-12, wiring): `apps/web/src/file-kind.ts` lists `pages` with Docs,
  `numbers` with Sheets and `vsdx`, `vsd`, `pub` with Design, each open-only (on their card's Opens, never its Saves; shell.md, Format bubbles), in Open's picker and (all but `pub`) the PWA file handlers; `pages` and `numbers` left
  `binaryExtensions`. Docs and Sheets already opened them through the converter. A `.pub`
  whose first bytes are not `D0 CF 11 E0` gets no kind from `kindForFile` (Code & Text when
  its declared type allows text and its bytes are text), and `routeFile` then routes it by
  its bytes. The artboard (`openDrawing` in `packages/artboard/src/mount.ts`) converts the
  file to pptx with its progress and Cancel, imports it with the PowerPoint reader, sets
  `kind: 'design'` and opens it as a new `<name>.glad` under a new id (the import report is
  shown as for a deck). A pptx has one slide size, so pages that differed are already the
  first page's size when the converted file arrives: the app cannot see the difference and
  shows no notice of its own (the converter would have to report the page sizes).
  As built (2026-11-12, converter): the Impress module already held libvisio and libmspub with
  the rest of `wpftdraw`; `draw-filters.patch` drops CorelDRAW (with CMX), FreeHand, PageMaker,
  QuarkXPress and Zoner (code and filter configuration) in a stripped build, so Impress is
  430 KB smaller (25.08 MB brotli). The chain is as planned, in `native-converter.patch`: a
  document that is not a presentation, asked for with a filter whose document service is a
  presentation, is stored as `draw8` to `<output>.odg` in the memory file system, loaded with
  `impress8_draw` and exported; the temporary file is removed. Verified with a Visio drawing
  authored in `e2e/web/visio-sample.ts` (two shapes with text, which arrive in Design); no
  Publisher file was available, so `.pub` is checked only as far as its filter is in the wasm
  and registered.
  As built (2026-11-13, converter): checked on 47 real files from the import libraries' and
  Apache POI's test suites, the 2026-11-12 package failed most Numbers and Visio files: the
  import libraries were compiled without WebAssembly exceptions, so their own catch blocks were
  missing, and 8-bit Visio and Publisher text was dropped (ICU's code-page tables were trimmed,
  and with static ICU data the alias table was rejected). `external-exceptions.patch` builds
  libetonyek, libvisio, libmspub, librevenge and libodfgen with LibreOffice's exception flags;
  `trim-icu.sh` keeps the Windows code-page tables in Impress; `icu-alias-length.patch` fixes
  ICU's alias table under static data. Calc and Impress were rebuilt, Writer was not (its Pages
  files opened; its package folder is unchanged). Package `convert-release-2026-11-13`: Numbers
  3 of 3, vsdx 7 of 8, vsd 10 of 11, pub 12 of 12, Pages 5 of 5 and Keynote 8 of 8 open, with
  desktop LibreOffice's text and shape counts; one vsd fails in desktop LibreOffice too, one
  vsdx fails only here (cause not found). Impress +259 KB, Calc +28 KB (brotli). New E2E guard
  `a Visio drawing whose reading throws and catches inside libvisio opens in Design`
  (`e2e/web/convert-rare.spec.ts`, authored file); details in `tools/lo-wasm/README.md`.
- **Code & Text** also opens `tex`, `sql`, `srt` and `vtt` (through Open with: they open in the
  Subtitle editor, subtitles.md 9), `c`, `cpp`, `cc`, `h`, `hpp`,
  `java`, `kt`, `go`, `rs`, `rb`, `php`, `swift`, `cs`, `lua`, `r`, `pl`, `bat`, `ps1`,
  and the files named `Dockerfile` and `Makefile` (by name, any case); syntax
  highlighting comes from the CodeMirror language packages already in the repository or
  its legacy-modes package, each loaded on use. `.log` and other delimiter-separated
  text stay text. They are not added to the Home card's bubbles beyond the existing rule.

Acceptance (Alpha since 2026-11-20): `Pages files route to Docs and Numbers files to Sheets as open-only
formats`, `Visio and Publisher files route to Design as open-only formats`, `a .pub file
that is text opens in Code & Text` (`apps/web/tests/file-kind.test.ts`); `a format the
deployed converter does not list is not tried` (`packages/office-convert/tests/convert.test.ts`);
`a converted drawing opens as a design with one page per drawing page`
(`packages/pptx-artboard` or the shell's open test, as built); E2E
(`e2e/web/convert-rare.spec.ts`, skipped without a converter that lists the formats): `a
Pages file opens in Docs`, `a Numbers file opens in Sheets`, `a Visio drawing opens in
Design`, `a Publisher file opens in Design`.

Acceptance: `Keynote files route to Slides as an open-only format`, `the new programming languages and Dockerfile and Makefile route to
Code & Text` (`apps/web/tests/file-kind.test.ts`); `each new language loads its
highlighter on use` (`apps/code/tests/languages.test.ts`); `a Pages file converts to a
Word document` (`packages/office-convert/tests/`, skipped without the converter).

## Budgets

`tools/check-web-build.mjs` (quality.md, Budgets) checks, and the sizes are recorded in
`TODO.md` when they are first measured:

- none of `packages/viewer-*`, `packages/ebook`, `apps/audio`, `packages/audio-core`,
  three.js, foliate-js, the 7z decoder or any encoder is in the initial shell or in
  another editor's first open;
- `firstOpenMs` (`FIRST_OPEN_MS`) gets each new kind at its modelled first-open time plus
  3 %, at most 1,000 ms (quality.md, Budgets, First-open time);
- first-open code, Brotli: each viewer's own code at most 60 KiB (`paged` and `cad` too: the DjVu decoder and the XPS reader are lazy parts of `paged`, each loaded for its format, and the PDF and PNG writers of both load on Save As; the e-book reader with
  foliate-js 250 KiB; the 3D viewer with three.js 250 KiB; the Audio editor 150 KiB);
- lazy modules stay out of their viewer's first open: the 7z decoder (our own reader,
  `sevenzip.ts` and `lzma.ts`), the KF8 writer, the EPUB writer, the PDF writers
  (pdf-lib), the three.js exporters, the glTF decoders (Draco, meshopt, KTX2/Basis), the
  video muxers and GIF encoder, the audio encoders,
  the email sanitizer and the content frame that shows its result
  (`@gladoffice/viewer-email/sanitize`, `@gladoffice/ui/content-frame`: for an HTML body only, and in
  the Notebook with its Markdown tools) and the Notebook's highlighter (with a parser for
  the notebook's language); the EPUB export Docs and Code & Text load on use (`@gladoffice/ebook/epub-write`,
  `/html-epub`) is never in their first open;
- what a viewer loads after its opening to show a file is in its offline list, so a file
  opens for the first time offline once the viewer was fetched (`likelyAfterOpen` and
  `onUseAfterOpen` in `apps/web/src/kind-build-rules.ts`): the e-book reader with foliate's
  parsers and paginator and the ZIP checks; the video player (`likelyAfterOpen`). On use, every
  viewer's offline list also holds its own lazy parts but other languages' strings (a format's
  reader, the reader view, the Save As writers, the e-book's Edit as document) and the shared
  ones they load (the PDF writers and fonts, the DOCX writer, the sanitizer, the DjVu decoder,
  the XPS pictures' decoders) and the DjVu worker's decoder (`pagedWorkerParts`), so their
  first use works offline; no opening grows (`viewerOnUse`; E2E `offline.spec.ts`: `<kind>:
… for the first time offline` for the e-book, video, archive, font, email, calendar,
  notebook, model, paged, CAD and hex viewers; unit `shell-registry.test.ts`:
  `editor-preload.json keeps a PSD's and a TIFF's readers, the picture encoders and the
viewers' Save As writers on use, not their strings`).

Measured on 2026-11-12 (Chromium build of `next` with the viewers' kind colours and the
first-open fixes; a test build without the template pictures, which no viewer loads).
Requests: the files of the kind's first open after the shell (`editor-preload.json` →
`opening`); own code: the Brotli of the first-open chunks that hold the kind's own modules;
all: every first-open file. Each budget is the count plus two, at most 12.

| Kind     | Requests (budget) | Own code | All first-open files |
| -------- | ----------------- | -------- | -------------------- |
| E-book   | 8 (10)            | 0.4 KiB  | 34.8 KiB             |
| Archive  | 9 (11)            | 5.8 KiB  | 41.0 KiB             |
| Font     | 9 (11)            | 7.6 KiB  | 42.8 KiB             |
| Email    | 9 (12)            | 4.6 KiB  | 39.4 KiB             |
| Calendar | 9 (11)            | 9.6 KiB  | 45.0 KiB             |
| Notebook | 9 (12)            | 5.1 KiB  | 40.2 KiB             |
| Video    | 8 (10)            | 0.4 KiB  | 34.8 KiB             |
| 3D model | 8 (10)            | 0.4 KiB  | 34.8 KiB             |
| Hex      | 10 (20)           | 2.4 KiB  | 39.0 KiB             |
| Audio    | 9 (12)            | 19.9 KiB | 55.9 KiB             |
| DjVu/XPS | 8 (10)            | 0.4 KiB  | 35.0 KiB             |
| CAD      | 8 (10)            | 0.4 KiB  | 35.0 KiB             |

The E-book, Video and 3D viewers' first open is their small entry: the reader, the player
and the scene load from it on open. Loaded on use, Brotli: the 7z reader 4.0 KiB; the KF8
writer 4.5 KiB; the EPUB writer 1.5 KiB and the HTML-to-EPUB step 1.3 KiB; foliate-js
about 57 KiB in nine chunks (the opener 16.6 KiB); three.js with its loaders 137.8 KiB,
its exporters 11.5 KiB (glTF 9.8, OBJ 0.9, STL 0.8); mediabunny about 212 KiB in four
chunks; the GIF writer 3.1 KiB with gifenc 2.8 KiB and the video worker 16.9 KiB; the MP3
encoder 0.4 KiB with its WASM 57.8 KiB; FLAC 3.8 KiB; the M4A and Ogg muxers 1.1 and
1.7 KiB; the WOFF2 writer 2.7 KiB; pdf-lib about 147 KiB; the viewers' agent surface
1.6 KiB and each viewer's reader 0.3 to 0.8 KiB; the Audio agent surface 3.0 KiB.
DjVu & XPS and CAD drawing (Beta, measured 2026-11-12 on a build of `beta-formats/lead`): the
first open is the small entry, like the E-book's; on open the DjVu & XPS viewer loads 3.7 KiB,
then the XPS reader 7.2 KiB or the DjVu adapter 0.9 KiB with its worker 0.9 KiB and the
decoder 8.7 KiB; Save As loads its converter 0.7 KiB and PNG writer 0.6 KiB. The CAD viewer
loads 11.5 KiB on open and its parsing worker 6.7 KiB; its PNG writer 0.5 KiB and PDF writer
0.9 KiB on Save As. The DESIGN.md parser (`@gladoffice/stylepick/designmd`) is 4.6 KiB with
its 0.9 KiB import step, loaded on Import DESIGN.md… only. The
shell's initial JavaScript is 110.9 KiB Brotli, against 106.9 KiB before the viewers were
wired in (2026-11-11); none of the viewers' or Audio's code is in it.

Tests
(`tools/tests/check-web-build-lazy.test.mjs`, `viewerChecks`): `the viewers and Audio stay
out of the shell and every other first open`, `a viewer's lazy parts stay out of its first
open`, `each viewer's first open stays within its Brotli budget`.
