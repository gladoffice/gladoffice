<!-- SPDX-License-Identifier: Apache-2.0 -->

# `.gladdoc`: the git-friendly Docs format

Owner decision, 2026-11-24 (Alpha): Docs gains `.gladdoc`, a native format that git can diff
and merge, as a **Save as type**. The CLI and the MCP server read, write and convert it.
Plain git, **no merge driver**. The design and the measurements come from the proof of
concept (`tmp/gladdoc-poc/DESIGN.md`, `RESULTS.md`, outside the repository); the public
reference for readers and writers is [docs/format/gladdoc.md](../format/gladdoc.md).

## What it is

- A **lossless projection of a Word package**, not a second document model. Docs stays
  OOXML-native ([editors/document.md](editors/document.md)); `.gladdoc` is a **codec at the
  package boundary**: open = `.gladdoc` → docx bytes in memory → the editor as today;
  save = the editor's docx bytes → `.gladdoc`.
- Text where the codec can say it (one block per line, a long paragraph one sentence per
  line, an 8-hex block id at the left, inline markup), verbatim OOXML in `raw/` where it
  cannot. Every paragraph is written as text only after the writer has read it back and found
  the same paragraph; otherwise it is a `raw` block (verify or fall back).
- Independent entities are files of their own: one per comment, footnote, endnote, style,
  list definition, raw fragment and medium (`media/<sha256-16>.<ext>`, the `.glad` rule).
- No document-global counters and no timestamps of the save are stored: `numId`,
  `abstractNumId`, comment and note ids, relationship ids, `docPr` ids, revision and bookmark
  ids and picture names are regenerated on export; `docProps` modified time, last modified by,
  revision and statistics, `rsid*`, `w14:textId` and `proofErr` are dropped (the declared
  normalisations, format page).
- XML is read as every XML reader reads it (`@gladoffice/gladformat`): a literal CR LF or
  lone CR is a line feed and a literal tab or line feed in an attribute value is a space, so
  what Word wrote with CR LF line ends (the base64 of an EndNote citation's `w:fldData`)
  comes back as the text Word reads, not with an added CR
  (`a literal CR LF in text and attributes reads as XML end-of-line handling says`).

## Conventions shared with `.glad`

The `.gladdoc` container follows the conventions decided for `.glad` (2026-11-24):

- **Pretty, deterministic text.** Same document, same bytes: fixed order, two-space JSON with
  sorted keys where order is not content, LF, no BOM, ZIP entries dated 1980-01-01.
- **Stable random ids, no global counters.** A new block, list instance or comment gets a
  fresh id that does not depend on what else exists; an imported one is derived from content
  and position, so two people importing the same docx get the same ids.
- **Strict fields plus `extensions`.** `document.json` refuses an unknown field with its path
  and a newer `schema`; `extensions` (reverse-domain keys) is kept verbatim.
- **One forward-compatibility rule** (owner decision, 2026-11-25, shared with `.gladsheet`,
  `.gladmusic` and the SVG editor,
  [../format/README.md](../format/README.md), Versions and extensions; `readVersion` in
  `@gladoffice/gladformat`): `"schema": <major>` and an optional `"minor": <n>`. A higher major is
  refused; the same major with a higher minor opens with the envelope fields it does not know
  ignored and is **read-only until Save As** (the editor says "made by a newer GladOffice", the
  CLI never writes over it); an unknown field at the reader's own minor or lower stays an
  error. A minor adds only fields of `document.json` (and of its `parts` entries) and new
  entries; a change to the `.gdt` text or to what a field means is a new major. GladOffice
  publishes minor 0 and writes `"minor": 0`.
- **ZIP and an identical unpacked folder form.** The folder holds exactly the entries of the
  ZIP, `mimetype` included. Reading either gives the same entries; writing a folder writes only
  changed files and removes entries the new document no longer has (never dot-files such as
  `.git`). A folder is read within its ZIP form's limits (count, a file's size, the total,
  checked on disk before any file is read, and again on the bytes read), and a write never
  goes through a link inside the folder (CLI: acceptance `never writes through a folder of the
package that is a link out of it`, `reads a folder only within the ZIP form limits`,
  `counts files against the limits it is given, not a fixed ceiling`). The CLI reads each
  file through one descriptor that follows no link at its name and checks, once the file is
  open and again before each write or removal, that its folder is still inside the package
  (acceptances `a folder swapped for a link after the walk is never read through`, `a folder
swapped for a link after the checks is never written through`). A folder it creates is
  checked for links before it is made and again after (`a folder made a link after the read
never gets folders made through it`). Only a regular file is opened, without waiting (a
  FIFO put in a file's place is refused, `a file swapped for a FIFO is refused without
waiting for a writer`; the package sniffer too, `a package file swapped for a FIFO is
sniffed without waiting for a writer`; the Office sniffer reads all it needs through the one
  handle it opened, `an Office file swapped for a FIFO after its first bytes is read on, never
opened again`; `design unpack` probes its destination's `mimetype` the same way, `unpack
probes a destination whose mimetype is a FIFO without waiting for a writer`), and a file whose size changes while it is read is
  refused, never cut (`a file that grows while it is read is refused, never cut`). Folders
  count toward the parts limit as files do (`folders count toward the parts limit`).
- **The CLI's folder write** (retro review rounds 3 and 4, 2026-12-03) plans, then writes:
  - **Root.** The folder's real path is resolved once at the start and checked against
    `GLADOFFICE_ALLOWED_ROOTS`; the folder is made at that path, never the one given, and its
    real path read again must be the same (`a package folder whose parent becomes a link
before the folder is made is not written`). Every read, write and removal goes under it;
    before each the real path of its folder must still be inside it, else the save stops (`a
package root swapped for a link after the start is never written through`); what is left is
    under Known limits below.
  - **Ownership.** GladOffice owns only what the folder's previous manifest of the incoming
    kind makes its own, read by that codec's real reader. Each codec's rule takes the package's
    entries and gives the set of paths its manifest makes its own, or null when its reader
    rejects the manifest: `gladdocListedEntries` (a
    `.gladdoc`'s `mimetype`, `document.json`, `rels.txt`, only what the decoder reads of each
    part: a text or xml part's file, an xml part's entities, a set part's folder, never a
    set part's `file` (`owns only what the decoder reads of a part: a set part its folder, never
a file field`), the raw
    fragments its blocks name and the media its text names), `gladsheetListedEntries` (what
    the workbook reader reads: `mimetype`, `workbook.json`, `names.txt`, `media.txt` and its
    media, each sheet and the cache of a sheet that is there, the styles and the layout
    marks) and, for `.glad`, the entries its reader reads (the pages it lists, the media its
    document names). The verbatim parts under `parts/` (both codecs) and a `.gladsheet`'s
    styles are owned as the reader reads them: no manifest lists them, and the encoder writes
    them back (a previous save's styles carry over). A `.gladdoc` save never owns
    `workbook.json`, nor a `.gladsheet` save `document.json`. Without a manifest its reader
    reads (a `workbook.json` of `{}`, another package's mimetype) nothing is owned and nothing
    is removed (`without a previous manifest nothing is removed`, `a workbook.json its reader
refuses owns nothing: the save is refused, nothing removed`). Every entry the encoder writes
    is owned by its manifest (`owns every entry the encoder writes`, both codecs, every repo
    sample). A file the manifest does not make its own is never removed (`a file the previous
manifest does not list is never removed`, `a .gladdoc save removes only what its manifest
references, never another manifest`, `a .gladsheet save never removes a cache of a sheet
that is not there, nor document.json`, `unpack keeps a file the previous design does not list
(notes.txt beside a .glad)`), and one at an incoming path is refused with "save under
    another name", even with the same bytes (`a file the previous manifest does not list is
refused at an incoming path even with the same bytes`).
  - **A save run again.** A save leaves nothing of its own in the folder. A save that stopped
    (a removal failed) leaves files the folder's manifest may not own, so running it again is
    refused with "save under another name" (`a save run again after one that stopped is
refused over what it wrote, and leaves no marker`, `unpack run again after a save that stopped
is refused: save under another name`).
  - **Plan.** Before anything is written it refuses, with "save under another name": a save
    that needs a file to become a folder or a folder a file (`a file that becomes a folder is
refused, nothing written`, `a folder where a file now goes is refused, nothing written or
removed`, `a file that replaces a folder holding dot-files is refused, nothing written`), a
    case-only or normalisation-only rename of an existing name, file or folder (`a case-only
or normalisation-only rename of an existing name is refused`, `a folder renamed only in
letter case is refused`), and a name that folds equal to a different existing name.
    Folding is NFKC, then upper case, then lower case (`ſ` folds to `s`), in both writers;
    two entries that fold equal are refused too (`entries
that differ only in letter case are refused`). A name with an empty, `.`, `..` or dot part,
    a `\`, a `:`, a drive or UNC prefix, or a part over 255 UTF-8 bytes is refused (`an entry
name past 255 bytes a part is refused before anything is written`, `a name with a colon, a
drive or a UNC prefix is refused before anything is written`), as is a file and a folder of
    one name (`entries where one is a file and a folder at once are refused`). The folder as
    it will be must open again: its entries, folders and kept entries within the count, and
    every part as written (its kept CRLF line ends included) within the byte limits (`a save
the folder could not be read back from is refused before anything is written`, `a part past
the byte limits, its kept line ends counted, is refused before anything is written`).
  - **Write.** `mimetype` first, the manifest last, then the removals once every write has
    succeeded (`writes mimetype first and the manifest last, removals after`). A temporary
    file's name is short, so a 255-byte name is written (`a name of 255 bytes is written: the
temporary file name stays short`). A missing folder is made one at a time, never
    recursively: each is looked at with lstat before and after, and the folder it was made in
    must still be where it was (`a package folder whose parent becomes a link before the folder
is made is not written`, which also leaves nothing outside). Right before each write the path
    holds nothing or the very file the plan read: same device, inode, size and modification
    time (`a file made at an incoming path after the plan is never written over`, `a package
file another editor replaced after the plan is never written over`). Each removal is an owned entry that is still a regular
    file when it is removed (`a manifest entry that is no longer a regular file is not
removed`), never recursive; a folder goes only when it is left empty (`a folder that gained
an entry after the listing is left, not removed`, `a folder holding a link is never removed,
nor the link`).
  - **Known limits: a folder changed by another program during the save.** The checks above
    narrow the moments another program can change the folder, but do not close them: Node has
    no `openat`, so between the last check and a write, removal or folder creation the path
    is named again, and a file saved in that moment can be overwritten, a folder swapped for a
    link written through. The save is not transactional either: one that stops leaves the
    folder part written. Only save a package folder while nothing else is changing it.

  A folder is a package only when its `mimetype` is a
  regular file (not a link) of at most 256 bytes naming the media type (acceptance `detects a
package folder only by a small regular mimetype file`).

|              |                                                                            |
| ------------ | -------------------------------------------------------------------------- |
| Extension    | `.gladdoc` (a ZIP file, or a folder conventionally named `<name>.gladdoc`) |
| Media type   | `application/vnd.gladoffice.document+zip` (the `mimetype` entry)           |
| `kind` entry | none: a `.gladdoc` has one kind, and `mimetype` identifies it              |
| Version      | `"schema": 1`, `"minor": 1` in `document.json` (`"format": "gladdoc"`)     |

The media type follows `.glad`'s `application/vnd.gladoffice.design+zip`; the proof of
concept's `…doc+zip` is not used.

## Package `@gladoffice/gladdoc`

`packages/gladdoc`, Apache-2.0, a core package (no browser globals, no UI; `check:core-env`),
ported from the proof of concept. It reads and writes OOXML itself and calls no engine
function. ZIP through `fflate` with the limits of `@gladoffice/zip-gate` for untrusted input.

- `docxToGladdoc(docx: Uint8Array, options?: { previous?: GladdocFiles; wrap?: boolean; name?: string; info?: Metadata }): GladdocFiles`
  — `previous` is the document the file held before this save; blocks that survive keep their
  ids (alignment by exact lines, then similarity, in order). `info` is the document's Info as
  the editor or the CLI holds it; without it the previous version's `info` gives the values
  Word cannot hold (Info, below).
- `readGladdocInfo(files: GladdocFiles): DocInfo` — the document's Info
  (docs/spec/document-info.md): `info` over the values `parts/docProps/core.xml` still holds,
  and Word's subject, category and company. Throws as the reader does on a bad `document.json`.
- `gladdocToDocx(files: GladdocFiles): Uint8Array` — a valid docx; counters allocated here.
- `packGladdoc(files): Uint8Array` / `unpackGladdoc(zip): GladdocFiles` — the ZIP form
  (`mimetype` first and stored, other entries sorted, media in compressed formats stored).
- `isGladdocZip(bytes)` — the stored `mimetype` entry, read from the local header. With
  `GLADDOC_MIMETYPE` it is also the light subpath `@gladoffice/gladdoc/sniff`, which does not
  load the codec (for the shell's and the CLI's file sniffing).
- `checkGladdoc(files): GladdocIssue[]` — strict fields, schema, conflict markers (with file
  and line), duplicate ids, missing `raw/` and `media/` entries, media hashes, and a `newer-minor`
  warning; when the structure is sound it also decodes the file (`decodeChecked`), so what only
  decoding finds (a namespace prefix nothing declares, a relationship type nobody defined) is an
  error here too and **a file that checks decodes**. `hasNewerMinor(files)` says whether the file
  is of a newer minor (read-only).
- `gladdocSchema(id)` (`schema.ts`, from the tables in `fields.ts`) — the JSON Schema of
  `document.json`, published at `gladoffice.com/schema/gladdoc.json` and `gladdoc-1.0.json`
  (`apps/web/config/site-meta.ts`, with `.glad`'s; Site metadata in architecture.md). It describes
  the fields of the reader's minor.
- `GladdocFiles` is a `Map<string, Uint8Array>` keyed by the entry path.

Errors are typed (`GladdocError` with a `code`, the path and line, and the bare `detail`);
the shell and the CLI word them. Every function is synchronous (SHA-256 through
`@gladoffice/platform/sha256`). The package also exports `GLADDOC_MIMETYPE`, `GLADDOC_SCHEMA`
and `GLADDOC_MINOR`.

**Namespaces on decoding** (2026-11-25, from the format review: a hand-written file whose root
declared only `xmlns:w` but had a link decoded to `r:id="@hyperlink!…"` with no `r:` namespace and
no relationship, and Word and LibreOffice could not open it while `gladdoc check` said it was
fine). The decoder declares, on the root of each part, every prefix its markup uses and nothing
declares, from `KNOWN_NAMESPACES` (the prefixes Word writes, in `known.ts`, listed in
docs/format/gladdoc.md, Namespaces), before it allocates the relationships; a link then gets
its `r:id` and its relationship. A prefix the table does not know is an error that names it
(`xml`, path `document.json`), found by `checkGladdoc` as well as by `gladdocToDocx`. Text
entries read as LF whatever their line ends (a checkout may have converted them).

**The name is not the file's** (2026-11-25): `document.json`'s `name` is a label for programs
that have one (`docxToGladdoc`'s `name` option, carried from the previous version). The CLI no
longer derives it from the file or folder name, so renaming a file or folder changes no byte.

**Info** (owner decision, 2026-12-03, Alpha; part of 1.0, as nothing was released). `document.json`'s `info` is the common
metadata (docs/format/README.md, Common metadata; docs/format/gladdoc.md, Info), read with
`readMetadata` from `@gladoffice/gladformat/metadata` (a malformed value refused with its
path, an unknown key too at the reader's own minor) and written with `cleanMetadata`. The
encoder lifts `dc:title`, `dc:creator`, `cp:keywords`, `dc:description` and `dc:language` out of
`docProps/core.xml` into it, each only when `info` gives back exactly its text, so the metadata
lives in one place; the decoder writes them back first in `core.xml` (a declared
normalisation) and creates the part when there is none. What Word cannot hold (roles, license,
license text, source, further languages) comes from `keepRicherMetadata(flat, rich)`, `rich`
being the `info` option or else the previous version's `info`. A value that cannot be lifted
exactly stays in `core.xml` and is read from there. The lifting and
writing back is `@gladoffice/ooxml-repair/doc-info-lift`, shared with `.gladsheet`. No created or
modified time is stored.

**Line ends in git** (2026-11-25). The writer writes LF. The format page's Git section gives the
`.gitattributes` that keeps the text files LF on every machine and leaves binaries alone:

```gitattributes
**/*.gladdoc/** text=auto eol=lf
```

A checkout that converted them to CRLF anyway reads, checks and decodes as the LF folder does,
and `writePackageFolder` does not rewrite a file for that alone (Package folders).

## Docs editor

- **Open.** A `.gladdoc` file (ZIP) opens in Docs through `kindRegistry` (extension, media
  type). The editor decodes it to docx bytes and opens those; the tab's format is `gladdoc`.
  The codec is a lazy module: it loads only when a `.gladdoc` is opened or saved, and no
  first-open budget changes (`node tools/check-web-build.mjs`).
- **A file of a newer minor** (2026-11-25; the shared rule above) opens: the editor shows the
  notice "This document was made by a newer GladOffice. It opens read-only: use Save As to keep a
  copy." (`appDocsGladdocNewer`) and tells the shell (`EditorContext.onSaveAsFirst`, the frame
  message `save-as-first`, shell.md), which makes the tab's first Save a Save As, as it does for
  a file that was rebuilt on import. The Save As writes a copy at minor 0 with the ids
  carried, edited or not (Docs re-encodes the document instead of copying the opened bytes, as
  it does for a clean file of its own minor); what the reader ignored is not in it. The file
  itself is never written.
- **Save.** A tab whose format is `gladdoc` saves `.gladdoc`: the editor's docx bytes are
  encoded with the bytes it opened (or last saved) as `previous`, so an edit changes only the
  lines it touched and no ids.
- **Info.** On open the editor reads the file's Info with `readGladdocInfo` and offers it to
  File › Document properties (`openedGitFileInfo()`, `apps/docs/src/web/git-file-info.ts`), so
  the dialog shows the roles, license, source and every language; a save passes the Info chosen
  in the session as the encoder's `info`, so they survive editing. Save As `.gladdoc` from
  another format (a docx tab) passes it the same way (`apps/docs/src/web/capture-as.ts`), so
  the Info chosen there (Document properties or the agent's `setDocumentInfo`) is kept whole.
  The opened Info is one value per Docs mount because Docs runs as an island, one tab per
  iframe (`kindBuild.docs.mount`; the font embedding host, Document properties and the
  page bridge rely on the same rule). Acceptance: `Docs runs as an island: its
editor-wide state is one per tab` (`apps/web/tests/shell-registry.test.ts`).
- **Save As.** Save as type lists "GladOffice document (.gladdoc)" always. It is a
  full-fidelity format: after the Save As the tab reopens on the saved file
  ([docs-format-entry.md](docs-format-entry.md)).
- **Folder form.** Where the platform can write a folder (the desktop app, and Chromium with
  the File System Access API), Save as type also lists "GladOffice document folder
  (.gladdoc)"; the folder is picked with the directory picker, and a later Save writes only
  changed files. A folder opens by dropping it on the window, from the desktop app's File ›
  Open folder…, and from Recent files once opened. Other browsers list only the ZIP form and never
  offer folders. The folder IO is shared with the `.glad` folder form
  (`@gladoffice/platform`, package folders: `readPackageFolder`, `writePackageFolder` over a
  small directory interface implemented for the File System Access API, Tauri and Node).
- **Folder form, in detail** (2026-11-24). Docs lists `gladdoc_folder` ("GladOffice
  document folder (.gladdoc)", `SaveFormat.folder`) beside `gladdoc`; the editor encodes
  both the same way and the shell leaves a `folder` format out of Save as type where
  `platform.files.canSaveFolders()` is false (Firefox, Safari, the mobile app). The shell
  passes `SaveOptions.folder`; the platform picks a folder with the directory picker
  (`showDirectoryPicker`, or the desktop app's `pick_folder`) and writes the package
  there only when that folder already holds a package of the same media type, or is empty
  and named `*.gladdoc`; any other folder gets a subfolder `<name>.gladdoc` (refused when
  that exists and is neither empty nor such a package), so a save never removes a file it did not write. The tab's handle is
  then the folder's: a later Save writes only the entries whose bytes changed and removes
  the entries the document no longer has, never a dot-file or dot-folder (`.git`). The
  editor never sees a folder: the platform packs the folder's entries into the ZIP form
  when it opens one (`mimetype` first and stored, the rest sorted) and unpacks the bytes it
  is given when it saves one. A dropped folder (`DataTransferItem.getAsFileSystemHandle`)
  opens when its stored `mimetype` names a package GladOffice opens; any other folder is
  "not a GladOffice document folder". Recent files keep the folder's handle like a file's.
  **A file opened from a folder remembers it** (2026-11-25, every package with a folder form:
  `.gladdoc`, `.glad`, `.gladsheet`): the platform marks it `form: 'folder'`
  (`OfficeFile.form`) whenever it reads or writes a directory handle (Open folder…, a dropped
  folder, the desktop app's folder dialog, Recent files, which keep the mark with the stored
  copy, and a Save or Save As into a folder), and drops the mark when it writes a file.
  Save as type then starts on the folder type of the tab's format (`currentTabFormat`: the
  type whose extension matches and whose `folder` matches the file's form), and a plain
  Save writes the folder again. Acceptance: `a folder opened again is marked as a folder and
a file save drops the mark` (`packages/platform/tests/platform-folders.test.ts`), `Save As
starts on the folder type for a file opened from a folder`
  (`apps/web/tests/save-intent.test.ts`), the reopen steps of `e2e/web/glad-folder.spec.ts`.
  The desktop app's Open dialog picks files only; the desktop app has File › **Open
  folder…** for a folder (owner decision, 2026-11-24; [shell.md](shell.md), New and Open
  with), which browsers never list. The folder code (`package-folder.ts` with its ZIP
  library, and the desktop app's folder handle, `tauri-folder.ts`) loads only when a folder
  is picked, opened, saved or read back from Recent files: no editor's first open holds it
  (`the package-folder code is in no first open`, tools/check-web-build).
- **Macros** (coordinator decision, 2026-11-25; [conversions.md](conversions.md), 11). A
  `.gladdoc` made from a `.docm` or `.dotm` keeps the VBA project as raw parts (`parts/`,
  never run, never rewritten) and the macro-enabled main content type in
  `parts/[Content_Types].xml`, so it decodes to the macro-enabled package again. Docs sees
  the macros when it opens such a file (as for a `.docm`): Save writes the `.gladdoc` with
  them, Save As `.docm` writes them back, and Save As `.docx` (or any other type without
  macros) drops them with the `macros` notice. The CLI converts it to `docm` with the macros
  and to `docx` and the docx targets without them (`detail.macros_removed`); a `.gladdoc`
  without macros is refused as `docm`.
- **Home and Help.** The Docs card's opens and saves lists and the format bubbles come
  from the registry and show `.gladdoc`; Help has `formats/gladdoc` (structure of
  `formats/glad.json`), with its "Technical specification" link to
  `/docs/file-formats/gladdoc` (docs-site.md).

## Package folders (`@gladoffice/platform/package-folder`)

Shared by `.gladdoc` and `.glad` (any ZIP whose first entry is a stored `mimetype`):

- `PackageDirectory`: `list()` (names and whether each is a file or a folder), `read(name)`,
  `write(name, bytes)`, `remove(name)` (a file, or a folder with what it holds) and
  `directory(name, create?)`. Implementations: `fsaDirectory(handle)` (File System Access
  API), the desktop app's path directory (`tauri.ts`, native commands confined to granted
  folders), and Node's in the CLI.
- `readPackageFolder(dir): Promise<Map<string, Uint8Array>>`: every file below the folder by
  its `/` path, dot-files and dot-folders skipped.
- `writePackageFolder(dir, files): Promise<{ written: string[]; removed: string[] }>`:
  writes the entries whose bytes differ from what is there, then removes files (and
  folders left empty) that are not entries, never a dot-file or dot-folder. **Line ends**
  (2026-11-25, `keepLineEnds`; the CLI's folder writer uses it too): a text entry (`.gdt`,
  `.gst`, `.json`, `.txt`, `.xml`, `.rels`, `.tsv`, `mimetype`) that a checkout gave CRLF line
  ends and that differs from the new bytes only in them is not written; one that does change is
  written with CRLF again, so a save shows the lines it changed and never rewrites every line.
- `packPackage(files)` / `unpackPackage(bytes)`: the ZIP form of the entries
  (`mimetype` first and stored) and back, within the platform's ZIP limits.
- `packageMimetype(files)`: the media type the `mimetype` entry names.

## Engine

`docx-engine` keeps a paragraph's `w14:paraId` when it regenerates the paragraph's XML
(an edited paragraph), as long as the id is unique, and gives every body paragraph without
one a new id, declaring `w14` on the part when it did not
([agent-editors.md](agent-editors.md#docs-block-ids-owner-decision-2026-11-24)).
Minimal upstream edit with the `Modified by GladOffice.` header line. The codec's id
alignment stays as the second safety.

## CLI and MCP

- `gladoffice convert in.docx out.gladdoc` (ZIP), `--folder` or an output path ending in `/`
  for the folder form; `gladoffice convert in.gladdoc out.docx` (file or folder). The output's
  name is never written into the file (`name` above).
- **A file of a newer minor is read-only for the CLI** (2026-11-25): `gladdoc check` and
  `docs check` print the `newer-minor` warning (exit 0), `info` says `read_only: true`, `docs
read` and every conversion out of it work, and every write over it (`docs apply` in place,
  `convert … --force` onto it, the MCP tools the same) is refused with the code `output_exists`
  and "write a copy with --out <path> (Save As), or update GladOffice"; `--out` another path
  writes the copy at minor 0.
- `docs read` / `docs apply` and the MCP tools `docs_read`, `docs_apply`, `docs_check` and
  `convert` accept a `.gladdoc` file or folder; `docs apply` writes back in the same form,
  carrying ids. On a `.gladdoc`, `docs read`'s `detail.info` is `readGladdocInfo` (roles,
  license, every language), and `setDocumentInfo` patches that Info, which the save keeps as
  `info`; a conversion from a `.gladdoc` to another `.gladdoc` keeps it as well.
- `gladoffice gladdoc check <path>` runs `checkGladdoc` and names each issue with its file and
  line; any issue exits non-zero. `docs check` (the MCP `docs_check`) on a `.gladdoc` reports
  those issues first, as errors, and the docx checks once there are none.
- `convert <in> <out>` (two paths, no `--to`) takes the target from the output's extension;
  `--to gladdoc --out <path>` says the same. A `.gladdoc` input converts to every target of a
  docx, through its decoded docx. An existing `.gladdoc` output (with `--force`) gives its ids to
  the blocks that survive. Folders are written with only the changed files (the CLI's
  `package-folder.ts`, until the shared platform folder IO exists).
- `gladoffice info` (the MCP `info`) on a `.gladdoc` file or folder (under any name, by its
  mimetype) gives its form, kind (`document`), name, entry count, the body's block count and
  block types as for a docx, the block ids in its `.gdt` files, its media (count and bytes),
  and whether it verifies (`checkGladdoc` finds no error; the errors are counted and
  `gladdoc check` named). A file that does not verify is still described, without the block
  counts of its decoded docx.
- The docs guide says what `.gladdoc` is for (a document kept in git) and how to merge
  (plain git; a conflict is resolved in the `.gdt` lines, then `gladdoc check`).

## Acceptance

Unit (`packages/gladdoc/tests`):
`every repo sample docx round-trips with equal normalised parts`,
`the Docs engine parses the round-tripped docx to the same model`,
`encoding is deterministic: the same docx gives the same bytes`,
`a one-word edit changes one line and no ids`,
`the ZIP and the folder form hold the same entries`,
`an unknown field in document.json is refused with its path`,
`a newer schema is refused`,
`a minor newer than the reader's opens with unknown fields ignored, read-only`,
`an unknown field at the reader's own minor stays an error, and a newer schema is refused`,
`a file with conflict markers is refused with the file and line`,
`the inline codec under 4,000 random paragraphs is exact or raw, never wrong`, and the Info
tests (`tests/info.test.ts`): `info round-trips every field and the docx holds what Word can`,
`a docx's core.xml metadata is lifted into info and written back`, `a value info cannot give
back exactly stays in core.xml`, `a docx without metadata has no info`, `a bad or unknown info field is
refused with its path`, `the previous version's or the given info keeps what Word cannot hold`,
`a decoded file without core.xml gets one with its relationship and content type`, and the
corpus regressions (`tests/regressions.test.ts`). In `packages/cli/tests/gladdoc-merge.test.ts`, because
the edits go through the CLI's real Docs engine save path:
`git merge of two branches merges cleanly in at least the scenarios the proof of concept merged, and every clean merge reopens valid`
(13 scenarios and 2 genuine conflicts in a temporary repository, the real codec, skipped
without `git`), `a one-word edit through the Docs engine changes one line and no ids`.
The Word corpus sweep is a tool, `packages/gladdoc/tools/word-corpus.ts`: `the Word corpus
round-trips` (the external corpus at `../fixtures-local/office-corpus/` beside the main checkout,
its `MANIFEST.tsv`; nothing when it is absent; a table per feature flag; too slow for the unit
run, so a fix it leads to gets a small synthetic test in `tests/regressions.test.ts`).

Namespaces (`packages/gladdoc/tests/regressions.test.ts`, with the format review's hand-written
file): `a root that declares only w gets r, and the hyperlink its relationship`, `every prefix
the part uses is declared, from the table the reader knows`, `a prefix with no known namespace
is an error that names it, for check and for decoding`, `a prefix the root declares itself is
left as it is`.

Schema (`packages/gladdoc/tests/schema.test.ts`, with Ajv): `the .gladdoc JSON Schema accepts
the envelopes the writer makes and the minimal one`, `rejects what the reader refuses`, `a field
of a newer minor is the one thing the schema rejects and the reader opens`; the published files
`are published as the current schema and one pinned to its version, each with its own address`
(`apps/web/tests/site-meta.test.ts`).

Format page (`packages/gladdoc/tests/format-doc.test.ts`, as `.gladmusic`'s page is tested
in its package): `docs/format/gladdoc.md`'s examples open with the real reader and its tables
(including the namespace prefixes) match the code.

Docs and shell: `a .gladdoc opens in Docs`, `Save As .gladdoc reopens the tab on the saved
file`, `saving a .gladdoc carries the ids of the opened file`, `the .gladdoc codec is not in
any first-open chunk`, `a .gladdoc folder opens and saves only changed files` (platform
package-folder tests with an in-memory directory), `a folder save never writes into a
folder that is not a package`, `a misnamed .gladdoc opens in Docs by its mimetype`, `a text file
given CRLF line ends by a checkout is left as it is, and one that changes keeps them`
(`packages/platform/tests/package-folder.test.ts`), `a .gladdoc of a newer minor opens read-only
with a notice`, `an unedited .gladdoc of a newer minor saves as a copy of this minor`, `a
.gladdoc of this minor asks for no Save As` and `Save As .gladdoc from a docx keeps the Info
chosen in the session` (`apps/docs/tests/native-web-entry.test.ts`),
`an editor that reports save-as-first makes the first Save a Save As`, `a tab reopened after a
cross-format Save As ignores save-as-first` (`apps/web/tests/workspace-save-as.test.ts`) and `an
editor frame sends save-as-first to the shell` (`apps/web/tests/editor-runtime-save-as-first.test.ts`).

CLI: `the name is never taken from the file or folder name: renaming changes no byte`, `a
gladdoc of a newer minor opens read-only: check warns, info says so, no write goes over it`, `a
folder a checkout gave CRLF line ends is read, left alone by a save that changes nothing, and
keeps them`, `convert docx to gladdoc and back`, `convert to a gladdoc folder`, `docs read and apply
accept a gladdoc file and folder`, `gladdoc check names a conflict marker`, `info describes a
gladdoc file and folder`, `info says a gladdoc with a conflict marker does not verify`, `a
.gladdoc and a .gladsheet keep the Info setDocumentInfo writes` (`packages/cli/tests/doc-info.test.ts`).

Engine: `an edited paragraph keeps its w14:paraId`.

Macros: `a docm round-trips through .gladdoc with its VBA project and its macro-enabled type`
(`packages/gladdoc/tests/macros.test.ts`); `a gladdoc with macros converts to docm with them
and to docx without them` (`packages/cli/tests/macros.test.ts`).
