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
  ids and picture names are regenerated on export, except a comment's integer id: agents name
  a comment by it (`replyComment`, `resolveComment`), so a comment keeps it (`xid`) when no
  other comment has the same one, and only the others are numbered anew (trial, 2026-12-11;
  `a round trip keeps comment ids that are unique`, `comments sharing an id get new ones`,
  `packages/gladdoc/tests/comment-ids.test.ts`); `docProps` modified time, last modified by,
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
  open, that its folder is still inside the package (acceptance `a folder swapped for a link
after the walk is never read through`). Only a regular file is opened, without waiting (a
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
    `GLADOFFICE_ALLOWED_ROOTS`; the folder is made at that path, never the one given, and
    every read, write and removal goes under it. Before anything is written, no folder on an
    entry's way and no entry is a link (`never writes through a folder of the package that is
a link out of it`); the folder is not checked again during the save (Known limits below).
  - **Ownership.** GladOffice owns only what the folder's previous manifest of the incoming
    kind makes its own, read by that codec's real reader. Each codec's rule takes the package's
    entries and gives the set of paths its manifest makes its own, or null when its reader
    rejects the manifest: `gladdocListedEntries` (a
    `.gladdoc`'s `mimetype`, `document.json`, `rels.txt`, only what the decoder reads of each
    part: a text or xml part's file, an xml part's entities, a set part's folder, never a
    set part's `file` (`owns only what the decoder reads of a part: a set part its folder, never
a file field`), the raw
    fragments its blocks name and the media its relationships name, by `referencesOf`), `gladsheetListedEntries` (what
    the workbook reader reads: `mimetype`, `workbook.json`, `names.txt`, `media.txt` and its
    media, each sheet and the cache of a sheet that is there, the styles and the layout
    marks) and, for `.glad`, the entries its reader reads (the pages it lists, the media its
    document names). The verbatim parts under `parts/` (both codecs) and a `.gladsheet`'s
    styles are owned as the reader reads them: no manifest lists them, and the encoder writes
    them back (a previous save's styles carry over). A `.gladdoc` save never owns
    `workbook.json`, nor a `.gladsheet` save `document.json`. Without a manifest its reader
    reads (a `workbook.json` of `{}`, another package's mimetype) nothing is owned and nothing
    is removed; a manifest that cannot be read at all fails the open or the save instead
    (`without a previous manifest nothing is removed`, `a workbook.json its reader
refuses owns nothing: the save is refused, nothing removed`). Every entry the encoder writes
    is owned by its manifest (`owns every entry the encoder writes`, both codecs, every repo
    sample). A file the manifest does not make its own is never removed (`a file the previous
manifest does not list is never removed`, `a .gladdoc save removes only what its manifest
references, never another manifest`, `a .gladsheet save never removes a cache of a sheet
that is not there, nor document.json`, `unpack keeps a file the previous design does not list
(notes.txt beside a .glad)`), and one at an incoming path is refused with "save under
    another name", even with the same bytes (`a file the previous manifest does not list is
refused at an incoming path even with the same bytes`): a later save could remove the
    user's copy.
  - **Named by its bytes: the one exception.** A medium (`media/<16 hex>.<ext>`) and a raw
    fragment (`raw/<16 hex>.xml`) are named by the hash of their bytes, so a file at such a
    path that already holds exactly the bytes to be written is a stopped save's (or the same
    picture): it counts as written. The bytes are compared, never taken from the name or the
    size; an empty file there (a browser makes a file before its bytes land) is written; any
    other bytes are someone's, and the save is refused (`a file named by the hash of its bytes
that holds them already counts as written; any other is refused`, both writers).
  - **A save run again.** A save that fails puts the folder back (Write, below), so running it
    again goes through. One that could not (the app quit, the grant was withdrawn) leaves files the folder's manifest may not own. Those named by their bytes stop no
    later save; one with another name (a new `text/footnotes.gdt`, a `.glad` page no
    `document.json` lists) is refused with "save under another name" when a save needs its
    path, and a sheet or page its reader finds unlisted refuses every save until it is gone. The
    app's notice names that file, not one of the package's own, and says to save under another
    name or to move it out of the folder; nothing removes it unasked (`a file an interrupted save
left is named, with what to do about it`, `packages/platform/tests/package-folder.test.ts`) (`a save run again after one that stopped without a note is refused over what it wrote`, `unpack run again after a save that stopped is refused: save under another name`).
    Before its first change a save with a new text, one to remove or more than one to change writes a note,
    `.gladoffice-save`, and removes it when it ends, also when it fails: a line for each text in
    the order they change, `<sha256> <path>` a new one, `<sha256>=<path>` a replaced one, and
    `<sha256>-<path>` with the bytes of one it removes; then the time, written anew each minute.
    For ten minutes from that time the save may still run (another window, the CLI), so its files
    refuse any other save as above, and the refusal says to wait ten minutes first (`is not told
from a running one for ten minutes: another save is refused, nothing touched`); after that a later save
    counts a file the note names as the package's own, only while it holds exactly those bytes
    (or none yet), so it is written over or removed as any owned file; one that someone put or
    changed there is theirs and refuses the save as above. The note also says which of them the
    manifest there does not list, so its reader can be asked without them: the new files as long
    as that save's manifest is not there, and after it the files it had still to remove (`a save
the computer went off in`, `at any step, twice even, with a page deleted, changed and new, never
blocks a later save`). A save looks at the note once more just before it writes its own, and is
    refused before it touches anything when it is no longer the one it planned with, for another
    took the same files over (`is taken over by one save only: a second that planned with it too is
refused, nothing touched`): the app says the folder was changed by another program, as for any
    file (`changed-on-disk`), the CLI ends with exit 2 and the reason `stale` (`a save refused because
another began in the folder meanwhile is stale, exit 2`). This is no lock, for a browser's folder
    offers no step that looks and writes at once: a save whose whole work falls between the other's
    look and its note is not seen, and the folder can end with a manifest that lists a file the
    other removed (Known limits, below). Not covered either: a save that stands
    still for over ten minutes (a computer asleep, two clocks apart) while another, on a second
    computer, takes its files over, and then goes on. The CLI's own test: `a save run again after
one that stopped goes through by its note, never over a changed file`. Two saves at once never
    leave a manifest whose new files are missing (`two saves at once, stopped at every step of both,
never leave a manifest whose new files are missing`); a file that was there before, which one of
    them removes while the other still lists it, can be missing (Known limits, below). An audio
    project's folder has its own writer and no note.
  - **Opened after a cut-off save** (decision 2026-12-26). A cut leaves the old manifest with new
    files it does not list and some or all texts replaced, or the new manifest with files still to
    remove. While the note is there the app and the CLI first leave out new files still empty
    from creation. If the reader refuses the rest, they leave out all the note marks new or to
    remove that the manifest does not list. So a new sheet written whole is shown, as a workbook has
    no list of its sheets, also after a second cut (`a sheet written whole by a cut-off save is
shown, stays shown through a second cut, and is never deleted`), and a new design page is not:
    its place is only in the manifest. Every file is whole, each the old one
    or the new one, so pages of two versions can stand side by side, and a file someone changed
    since is shown as they left it (`opens with every file whole, old or new, in the app and the
CLI, and a later save completes it`, `a page someone changed after the cut is shown as they left
it`, `packages/cli/tests/cut-save.test.ts`). The app says so in one notice (`openedCutOffSave`),
    the CLI in the warning `save_cut_off`: some pages or sheets may be missing or
    from before that save, so check the content, then save again (once the note is ten minutes old,
    above); once per command (`a command that reads the folder twice warns of the cut-off save
once`). A save that would remove or replace a new file which was written whole and not shown first
    keeps it in the folder's root as `unsaved-<8 hex of its sha256>-<name>`, which no reader takes
    for the package's and no save removes: so also when the window that wrote it saves again with
    the page changed, as a save cannot tell who saw it. A save still running in another window
    reads the same, as nothing tells the two apart; one that ends during the opening changes
    nothing in it, for each file is read once (`a save that ends while the folder is read leaves
the reader one manifest`). Reading writes and removes nothing. Without a note a page or sheet the manifest does not list is refused as before
    (`without its note a folder with a page the design does not list is refused as before`).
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
    succeeded (`writes mimetype first and the manifest last, removals after`), the media last of
    all. A text that cannot be removed fails the save as a failed write does, for a page or sheet
    the manifest no longer lists would refuse every later save (`a file that cannot be removed
leaves the folder as it was, and the save goes through later`). A save that
    cannot write every file (a full disk) leaves the folder as it was: the new files go first,
    then each file the save replaces is written once beside itself (`.gladoffice-save-<n>`, a
    dot-file no reader lists) and only once all of them are on disk is each replaced, its copy
    removed just before, so the disk already holds the room. A write that fails, at any of
    these steps (a full disk, a file another program holds), puts back what was replaced or
    removed and removes the new files, the copies and the folders the save made (`a save the disk cannot
hold leaves the folder as it was`, both writers; `a save that meets a file in use leaves the
folder as it was, and goes through once it is free`; the CLI's `a save that stops while it
replaces files leaves the folder as it was, and goes through later`). What is put
    back is read before the first write; a file that cannot be read stops the save there. The last
    change is put back first and the manifest last, so any one fault leaves a complete version, and
    two never a manifest whose texts are missing (`one fault at any step leaves a complete version`,
    `two faults at any steps leave no manifest whose texts are missing`). When a file cannot be
    put back, the error says so and the new files stay, for the new text may name them (`a stopped save that cannot
be undone keeps its new files, which the old ones may name`), also on a full disk or a missing drive
    (`a full disk that also stops the way back is said as a folder that may hold both versions`). Both writers share these steps
    (`@gladoffice/platform/folder-writes`). A temporary
    file's name is short, so a 255-byte name is written (`a name of 255 bytes is written: the
temporary file name stays short`). Each removal is an owned entry, never recursive; a
    medium that cannot be removed, or an emptied folder, stays and the save stands; a
    folder goes only when it is left empty (`a folder that gained an entry after the listing is
left, not removed`, `a folder holding a link is never removed, nor the link`).
  - **Known limits: a folder changed by another program during the save** (owner decision,
    2026-12-07: concurrent hostile processes are out of scope). The folder is checked when the
    save plans (a file the plan reads must still be the one listed: `a package file another
editor replaced after the plan is never written over`). Before the first write the CLI
    compares every file it read once more (agent-connector.md, A file changed since it was read),
    and a Save in the app the texts it is about to replace or remove (shell.md, A file changed on
    disk),
    not again before each write, removal or folder creation: a file another
    program saves meanwhile can be overwritten, a folder swapped for a link meanwhile written
    through. A save the app cannot finish or undo is not transactional either: one that stops
    while it writes (the app quit, the power went) or removes files leaves
    the folder part written, and may leave a `.gladoffice-save-<n>` copy, which no reader lists
    and the next save removes beside the package's own files, unless the note says that save may still run (`copies a save cut short
left are gone after the next save, but not while it may still run`, both writers). Only save a package folder while nothing else is changing it.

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
  error here too and **a file that checks decodes**. A comment, footnote or endnote reference
  whose file is gone (a merge kept the reference and took the note away) is a `dangling-ref`
  warning with the file and line of its reference atom (`⟦fn:id⟧`, never a line that only
  mentions the id), never an error: Word files carry orphan comment
  ranges, which a refusal would refuse too. `hasNewerMinor(files)` says whether the file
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
**/*.gladdoc/media/** binary
```

A medium (`media/<hash>.<ext>`) is its bytes whatever its extension; one a checkout gave CRLF
reads as its LF bytes only when those are the bytes its hash names (`lfEntries`). A checkout that converted them to CRLF anyway reads, checks and decodes as the LF folder does,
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
  full-fidelity format, so not an export format; a Save As in it from another format writes
  a copy and the tab keeps its own file, unless it has none yet ([shell.md](shell.md), Save
  as type; [docs-format-entry.md](docs-format-entry.md)).
- **Folder form.** Where the platform can write a folder (the desktop app, and Chromium with
  the File System Access API), Save as type also lists "GladOffice document folder
  (.gladdoc)"; the folder is picked with the directory picker, and a later Save writes only
  changed files. A folder opens by dropping it on the window, from the desktop app's File ›
  Open folder…, and from Recent files once opened. Other browsers list only the ZIP form and never
  offer folders. The folder IO is shared with the `.glad` folder form
  (`@gladoffice/platform`, package folders: `readPackageFolder`, `writePackageFolder` over a
  small directory interface implemented for the File System Access API, the desktop app and Node).
- **Folder form, in detail** (2026-11-24). Docs lists `gladdoc_folder` ("GladOffice
  document folder (.gladdoc)", `SaveFormat.folder`) beside `gladdoc`; the editor encodes
  both the same way and the shell leaves a `folder` format out of Save as type where
  `platform.files.canSaveFolders()` is false (Firefox, Safari, the mobile app). The shell
  passes `SaveOptions.folder`; the platform picks a folder with the directory picker
  (`showDirectoryPicker`, or the desktop app's `pick_folder`) and writes the package
  there only when that folder already holds a package of the same media type, or is empty
  and named `*.gladdoc`; any other folder gets a subfolder `<name>.gladdoc` (refused when
  that exists and is neither empty nor such a package), so a save never removes a file it did not write. When that
  subfolder holds such a package already, the shell asks "Report.gladdoc already exists in this
  folder. Replace it?", as a file picker does, and a no writes nothing (`a folder save asks before
writing into an existing package it was not given`, `packages/platform/tests/package-folder.test.ts`).
  The tab's handle is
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
  library, and the desktop app's folder handle, `desktop-folder.ts`) loads only when a folder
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

- `PackageDirectory`: `list(limit?)` (names and whether each is a file, a folder or
  `other`), `read(name, max?)`, `write(name, bytes)`, `remove(name)` and
  `directory(name, create?)`. Implementations: `fsaDirectory(handle)` (File System Access
  API), the desktop app's path directory (`desktop-folder.ts`, native commands confined to granted
  folders), and Node's in the CLI.
  - **`other`** is an entry the package code never reads, writes or removes: a symbolic
    link, a device or pipe, and (desktop) a name that is not UTF-8, listed by its lossy name
    so it is never silently missing (`a_link_or_a_name_that_is_not_utf8_is_listed_as_other`;
    `a folder holding a link or an unreadable name is never removed`).
  - **`limit`**: a package folder is listed with one, and the listing is refused past it
    while it is read (the desktop app's `list_dir` counts every entry, dot-entries, links and
    odd names too: `a_folder_with_more_entries_than_a_package_holds_is_refused_while_it_is_listed`);
    the folder picked for Save As is listed without one, as it is the user's folder, not a
    package (`a save as into a folder of many files lists it without the package limit`).
  - **`max`**: a read is refused past it on the file as opened, never on a size listed
    earlier (the desktop app's `read_file` opens without waiting (`O_NONBLOCK` on Unix), reads
    only a regular file and at most `max + 1` bytes:
    `a_read_past_its_limit_is_refused_on_the_opened_file`;
    `a_pipe_put_where_a_file_was_is_refused_without_waiting`; a browser checks the opened
    `File`).
  - **`remove(name, kind)` is never recursive** (retro review rounds 3 and 4, 2026-12-03):
    the entry is looked at again when it is removed, and removed only when it is still of
    `kind`: a regular file (never a link), or a folder only when it is empty; anything else is
    left as it is, without an error (`a_folder_that_is_not_empty_is_left_by_remove_path`;
    `an_entry_that_changed_kind_is_left_by_remove_path`). Nothing is ever renamed or moved.
- `readPackageFolder(dir): Promise<Map<string, Uint8Array>>`: every file below the folder by
  its `/` path, dot-files and dot-folders skipped, within the limits the ZIP form is read
  within (20,000 files, 1 GiB a file, 2 GiB in all): each file's size comes from the
  listing (the desktop app's `list_dir` gives it) or the unread `File` before the file is
  read, and a folder over a limit is refused with an `io-error` before it fills memory
  (retro review, 2026-12-02; acceptance `a folder over the package limits is refused before
its files are read`). Folders and `other` entries count toward the 20,000 too (an empty
  folder costs a listing), and every folder is listed within 20,064 entries, its dot-entries
  counted. A folder's `mimetype` file over 256 bytes names no package and is never read, on
  open and in Save As (`a folder whose mimetype file is huge is not a package and is never
read`).
- `writePackageFolder(dir, files, lineEnds?): Promise<{ written: string[]; removed: string[] }>`:
  **plan, then write**, under one **ownership** rule (retro review rounds 2 to 4,
  2026-12-03; the rule the `.gladaudio` folder save and the CLI's folder writer follow too).
  A save that is refused has written and removed nothing, and nothing is ever moved: a save
  the plan cannot make by writing files in place is refused with "save under another name".
  - **Ownership is what the previous package references, never a name pattern** (retro
    review round 5, 2026-12-03). GladOffice may write the entries of the package, but removes
    or writes over only what the folder's **previous package** lists, as the package's own
    format reads it: the folder's own `mimetype` must name the package being saved, and the
    format's `listedEntries({ names, read })` (the listing's names and a bounded reader; the
    format reads only its text entries) gives the set of paths the package references, read
    with its real reader (`gladdocListedEntries` in `@gladoffice/gladdoc`,
    `gladsheetListedEntries` in `@gladoffice/gladsheet`, `gladListedEntries` in the artboard's
    `export/glad-package`: the same functions the CLI's folder writer uses). Everything below
    `parts/`, and the `.gladsheet` styles its reader reads, stay owned (owner decision,
    2026-12-03). A manifest the reader refuses (`[]`, `{}`, the wrong
    `format`) lists nothing, and nothing is owned (`a folder without a manifest of this package
keeps every file`; `a manifest its reader refuses owns nothing`). A `.glad` medium the
    design does not use is not the package's (`a medium the design does not use is kept`).
    The shell owns the formats (retro-desktop review r6): one table in
    `apps/web/src/package-formats.ts`, media type to a lazy import of the codec's folder format
    (`gladdocFolderFormat`, `gladsheetFolderFormat`, the artboard's `gladFolderFormat`),
    handed to the platform at startup (`setPackageFormats`, from
    `@gladoffice/platform/package-formats`, which imports nothing at run time so the startup
    loads no folder check) as the four media types alone, each asking that table when a save
    needs it (`late-package-formats.ts`; quality.md, Budgets): `the shell's table, set at startup, loads none of the folder
checks`) and awaited by the writer at
    save; no editor frame registers anything (`a fresh session edits an existing folder and
saves it`). Without a format a save removes and writes over nothing (`without its format in
the table a save writes over nothing and removes nothing`). What a `.gladdoc`'s text
    references comes from one reader, `referencesOf` (`packages/gladdoc/src/refs.ts`), built on
    the decoder: the raw fragments its blocks name (`parseBlocks`, then `linesToItems`: a
    block's `x`, a run's `x`, an `⟦x:…⟧` atom) and the media its relationships name (a symbolic
    internal relationship attribute, `@image:media/…`, of an xml part, an entity or a raw
    fragment, and a `rels.txt` line; only an attribute whose prefix resolves, in scope, to the
    relationships namespace, whatever the prefix: a raw fragment in the declarations in effect
    where its block names it (its part's root, then a comment, footnote or endnote block's own,
    `containerAttrs`, the decoder's) over Word's own prefixes, as the decoder splices it, an
    entity in its xml part's root (`walkRels`; `a footnote that rebinds r: to relationships owns
its picture`); never a picture's `descr`, `title` or other text: `a picture
description that looks like a reference names no medium`; `a raw fragment names media only
through its relationship attributes`; `pictures under another relationships prefix are owned,
checked and exported`; `a fragment whose r: is bound to another namespace names no medium`).
    Ownership, the structure check's missing entries and the
    encoder's raw entries use only it; no source of the package scans text for `media/`,
    `raw/` or `x=` (retro-desktop review r7; `no source of the package scans text for media/,
raw/ or x= with a pattern`). A sentence that looks like a reference names nothing: it never
    owns a file and never refuses open or save (`a raw fragment is owned when a block names it
as the decoder reads it, never by prose`; `a sentence that looks like a raw reference never
refuses open or save`; `a path in a sentence never owns a medium, nor needs one`;
    `"Example x=0123456789abcdef" opens, edits and saves through the encoder`). A file the
    reader does not read is invisible to every path: the checkers look for conflict markers
    only in the files their reader reads (`a conflict-marker line in a note beside the package
never refuses it`; the `.gladsheet`'s too), and a folder opens as the entries its package
    owns, so an editor's unchanged Save never writes a note back (`a folder opens as the
entries its package owns: a note beside it is left out, and kept`; `a note beside the
package is never the editor’s: an unchanged save and the reopen work`). The `.glad` format
    runs the reader itself on the JSON, every check but the media hashes, so a manifest the
    reader refuses (its `format`, `schema` or a field) owns nothing (`a manifest is checked as
the reader checks it: format, schema and fields`); its `mimetype`, manifest and pages are
    held to its limits by their listed sizes (`assertWithin`, the platform's) before any is
    read (`pages over the limits by their listed sizes are refused before any is read`). What each reader reads (the rules its checker warns `unknown-entry` by) has
    one copy there too (`PACKAGE_ENTRY`, `GLAD_MEDIA`, `readerReads`): `.gladdoc`,
    `document.json`, `rels.txt`, `raw/<16 hex>.xml`, everything below `parts/` and `media/`,
    and each part `document.json` names (its `file`, the `.gdt` files of its `dir`, the `.xml`
    files of its `entities`); `.gladsheet`, `workbook.json`, `names.txt`, `media.txt`,
    `sheets/*.gst`, `styles/*.txt`, `cache/*.tsv` and everything below `marks/`, `parts/` and
    `media/`; `.glad`, `kind`, `document.json`, `pages/*.json` and the media its pages name
    (owner decision, 2026-12-03). A raw fragment and a sheet cache are read only when named
    (`CodecFormat.later`): the raw fragments the blocks name, the cache of a sheet that is
    there; a stale one is not there at all, never read, owned or scanned for conflicts
    (`a raw fragment no block names is never read, owned or scanned for conflicts`; `a cache of
a sheet that is not there is never read, owned or scanned for conflicts`). Before the format
    reads anything but its manifest, the text files its reader reads are held to the package's
    limits by their listed sizes; a medium, never read, is held to them only once it is the
    package's (`an unused medium of any listed size never refuses ownership: only what is read
is held to the limits`) (`PackageListing.size`: the listing's, else the file's
    metadata, never its bytes); over them, `listedEntries` throws `PackageOverLimits`: a save
    takes the folder as owning nothing, the check refuses it, and an open refuses it with the
    size error from the listing, never reading the folder whole (`the files its reader reads
are held to the total by their listed sizes before any is read`; `a folder over its limits by
the listed sizes is refused from the listing: only the manifest is read`). A file the previous package does not list is never removed
    and never written over (`a file the previous manifest does not list is kept, and never
written over`), nor made the package's when the save's bytes are the same (`a file the
previous package does not list is never adopted, even with the same bytes`, as the CLI), but
    for a file named by its bytes (Package folders, Named by its bytes). Removals happen only after every write has succeeded, each owned file by
    itself, looked at again as it goes (`remove(name, 'file')`), and then the folders that held
    them when they are left empty (`remove(name, 'directory')`): what appears after the
    listing is never removed (`a folder that gained an entry after the listing is left, not
removed`). On the desktop every folder between the package folder and the entry is looked
    at again (not followed) before each removal: a link there leaves the entry
    (`a removal below a folder that became a link is skipped`). A removal that fails for any
    reason but the entry being gone (a browser's `NotAllowedError`) fails the save: it is never
    reported saved (`a removal the browser refuses fails the save`).
    Known limits (owner decision, 2026-12-03): a package root swapped during a save for a link
    to another folder inside the same granted folder is followed, and a link out of the
    granted folder is refused by the desktop app's grants; in a browser, an empty folder a
    sync client replaces with a file between the save's look and its removal may be removed
    (File System Access removes by name); a file a sync client puts at a path the save creates
    (one neither listed before nor in the previous package), between the listing and the
    write, is written over.
  - **Names.** Every name the plan compares is folded the same way, on every system, in the
    platform and the CLI: Unicode NFKC, then upper case, then lower case (so `ſ` and `s`, or
    `K` and the Kelvin sign, fold alike: `names a case-folding volume takes for one are
one`). Refused before anything is written:
    two entries whose folded names are equal (`entries that differ only in letter case are
refused`); an entry whose folded name equals an existing name spelled differently (a change
    of letter case or of Unicode form, of a file or a folder: `a change of letter case or
Unicode form of an existing name is refused`); a file where a folder now goes or a folder
    where a file now goes (`a file that becomes a folder, or a folder that becomes a file, is
refused`).
    **Case twins** (owner decisions, 2026-12-03, retro-desktop reviews r11 and r12: the
    simplest rule, no reader involved): any two entries anywhere in the package folder, files
    or folders, whose names fold alike (two in one folder, or below two such folders; the
    destination of a CLI `convert` or `design unpack` too) refuse the open and the save:
    "two files differ only in letter case: A and B — rename one". It is found from the listing
    in one pass, before anything is read, so a size refusal from the listing is never preceded
    by a read of the manifest. Twins beside the package (`Notes/` and `notes/`, a backup's two
    spellings) refuse too: rare, and a clear refusal beats a silent loss (`case twins anywhere
in the folder refuse its open and save, before anything is read`; `a sheet twin inside the
reader’s space refuses the open, in either listing order`; `a page twin inside the reader’s
space refuses the open, in either listing order`; `an empty folder twin of a part folder refuses
the open, never drops the part`; `unrelated twins beside the package refuse the open from the
listing, nothing read`; `two files the manifest both names, differing only in letter case,
refuse the open`; the CLI's `case twins anywhere in the folder refuse the read and the save,
naming both` and `a convert into a folder holding case twins is refused, before its mimetype
exists`). Twins are full paths that fold alike; a name whose NFKC form holds `/` or `\` (such
    as U+FF0F) reads as a path separator and refuses the same way, "a name that reads as a path
    separator: A — rename it" (r13: `a name that reads as a path separator refuses open and
save, nothing removed`; the CLI's `a name that reads as a path separator refuses the read and
the convert, nothing removed`).
    **Folder contents** (owner decision, 2026-12-03, retro-desktop review r15: refuse the rare
    case clearly, never drop a file silently): a package folder holds only regular files and
    folders whose names are UTF-8 (dot-entries apart: kept, never entered). A link, a special
    file or a name GladOffice cannot read anywhere in it refuses the open and the save, nothing
    written or removed: "A is a link, a special file or has a name GladOffice can't read —
    move it out of the folder" (`a link, a special file or an unreadable name anywhere in the
folder refuses open and save`; the CLI's `a link anywhere in the folder refuses the read and the
save, nothing removed` and `a name that is not UTF-8 refuses the read and the save, nothing
removed`). The CLI reads names as bytes and decodes them strictly with the byte-order mark kept
    (`ignoreBOM`): a real U+FFFD in a UTF-8 name is a name like any other (`a part whose UTF-8
name holds a real U+FFFD is the package’s like any other`). A name that starts with U+FEFF, on
    disk or in a save, refuses the open and the save, "a name that starts with an invisible mark
    (U+FEFF): A — rename it": a ZIP reader decodes file names with the mark dropped, so
    `body.gdt` after U+FEFF and `body.gdt` would be one entry once packed (review r16: `a name that
starts with U+FEFF refuses open and save: a ZIP reader drops the mark`; the CLI's `a name that
starts with U+FEFF refuses the read and the save: a ZIP reader drops the mark`). The ZIP reader
    itself (`unzipCapped`) refuses two entries whose names decode alike, so a ZIP-to-folder save
    never keeps one entry's bytes under the other's name (review r17: `two entries whose names
decode alike (a leading U+FEFF dropped) are refused, never one kept`). A browser lists
    no entry whose name is not UTF-8 (Chromium leaves it out of a folder's listing), so there
    the rule cannot see one: a known limit. One function holds the rule for the
    app and the CLI, on open, save planning and a save's own names alike (`classifyListing`,
    reviews r14 and r15): an `other` is refused, then the separator and twin rules apply to the
    rest and to every name a save writes and the folders it needs (`a save whose own name reads
as a path separator is refused, nothing written`). With nothing but regular entries, open and
    save count the same entries. A save never leaves the folder over what its open lists (`a
save never leaves the folder over what its open lists`).
  - **Save As.** The folder of the name given is the one spelled exactly so; without one, the
    one folded match; several folded matches and no exact one are refused (`save as never
writes into a folder that differs only in letter case`; `save as picks the folder spelled
exactly`). A folder it makes is listed again before the save: one that is not empty and not
    such a package (a sync client made it meanwhile) is refused.
  - **Plan.** The destination is listed once, every folder within the package limits
    (dot-entries counted, kept and not entered). The entry set is checked: every name (no
    empty, `.`, `..` or dot-name part, no `\` or `:` (a Windows drive or stream), each part at
    most 255 UTF-8 bytes and the path
    at most 1,024: `an entry name that leaves the folder or names a dot-file is refused before
anything is written`), and no name both a file and a folder of others (`entries where one
is a file and a folder at once are refused`). The folder as it will be must open again:
    every folder within 20,064 entries, its dot-entries and `other` entries counted, at most
    20,000 visible entries, and within the limits the package is read again within
    (`FOLDER_LIMITS` in `@gladoffice/platform/package-entries`, one table for the platform and
    the CLI: a `.gladdoc` or `.gladsheet` opens as its ZIP form, 10,000 files, 256 MiB a file,
    512 MiB in all; a `.glad`, 20,000 files, 1 GiB a file, 2 GiB in all) on the bytes as they
    will be written, the owned files the save keeps counted by their listed sizes, each file
    and the total (`a save the reader could not open again is refused before anything is
written`; `the media a save keeps are held to the limits the package is read again within`).
    Only the package's own files count: a file beside it is never held to the limits, as its
    reader never reads it (2026-12-03). The previous package is found as its reader opens it:
    each text file the format reads is held to the limit by its listed size before it is read,
    and a package whose owned files are over the limits by their listed sizes owns nothing,
    its media unread (`a package over its reader limits by the listed sizes owns nothing, its
media unread`). The format's structural check reads the
    folder as the save leaves it: the manifest and the text entries its reader reads
    (`readerReads`), never a medium; a file the reader does not read is no reference source
    (the `.gladdoc` checker's media references, on open too: `a file the reader does not read
is no reference source of the check`). Only the hash error of a well-formed medium name is
    left to the reader; a malformed medium name refuses (`a malformed media name refuses the
folder: only an unread hash is skipped`). A folder it would refuse is refused with "save
    under another name" (`a kept file the reader would refuse, such as pages/notes.txt,
refuses the save`). The CLI's folder write runs the same check (`a note naming a removed
picture is kept, and the folder opens again`).
    An entry whose name is an `other`, or a folder holding a dot-entry or an `other` at any
    depth, is refused (`a file that replaces a folder holding dot-files is refused, nothing
written`).
  - **Write.** The new and changed files in order, `mimetype` first and the manifest last
    (`document.json`, `workbook.json`), then the removals (`the manifest is written after every
file and before any removal`). A file is compared with what is there only when the sizes
    are the same, and read no further than that size; otherwise it is written unread (`a huge
file the save replaces is never read`). No medium is ever read by a save: a
    `media/<16 hex>.<ext>` name is its bytes' hash, so the same name at the same listed size
    holds the same bytes and is neither read nor compared (`an unchanged medium is never read,
at the same length either: its name is its hash`); at another size it is written again,
    unread, which repairs a damaged one (`a medium of another size under its name is written
again, unread: a damaged one repaired`, the CLI's too); the format is given the listing's names and a bounded
    reader, and reads only the text it needs (the manifest, the pages, the index files: `a
save reads no medium, kept or replaced`). The CLI does the same with the same lazy
    `{ names, read }`: it keeps no old file in memory, reads one only when the format asks or a
    write over it compares, and only while it is still the file its listing found (`a save
never reads a medium it keeps or a file it does not own`). `convert --force` into a folder
    reads the previous document the same way (`readOwnedFolder`: only the files it owns), so
    an unreadable note beside it does not matter (`convert --force over a folder never reads a
file the document does not own`).
  - **Open and folder inputs** (2026-12-03). Opening a folder lists it first, then reads only
    what its package owns: the format reads the manifest and the text it needs, each file held
    to the package's limit by its listed size before it is read, then the owned files, held to
    the limits by their listed sizes, are read; a file beside the package is never read, so an
    unreadable or oversized one never fails the open (`an unreadable or oversized file beside
the package never fails its open, and is not read`; the platform's `openPackageFolder`). Every
    CLI folder input does the same (`readFolderInput`, over `readOwnedFolder`: `docs` and
    `sheet` read and apply, `info`, `convert` from a folder, `gladdoc check`, `gladsheet
check`, the `design` commands and `design pack`): `an unreadable or oversized file beside a
package folder never fails apply, info or check`; `an unreadable or oversized file beside a
.glad folder never fails its check, read or pack`. A folder its format reads no package in
    is read whole, for the reader to say why. The checks still warn `unknown-entry` about a
    file beside the package by its listed name alone, never reading it (`withUnreadNames`);
    never a medium, which a checker would hash (`a check never hashes an unused picture it did
not read`). The CLI lists a folder to at most 100,000 files and folders, a bound against a
    folder that never ends; only the package's own files and their folders count against its
    entry limit (`files beside the package never count against its entry limit`), and a save
    never leaves the folder over that bound, counted on the folder as it will be (`finalListing`:
    the listing less the removed files and the folders they leave empty, plus the written files
    and their new folders; `a save never leaves the folder over what a listing walks`; `a save
that leaves the folder exactly at what a listing walks is made, emptied folders taken off`). A
    folder the save leaves empty but cannot remove stays, named on stderr, and the save stands, for
    every file is saved by then (`a folder the save leaves empty but cannot remove stays, named, and the save stands`); a folder
    is removed only once it is seen empty, so one the save keeps is never tried, whatever its
    parent's permissions (`a folder the save keeps is never tried, whatever its parent’s
permissions`); each folder a removal touched is looked at once, deepest first, after all
    removals, and one it cannot list stays the same way (`an emptied folder the save cannot list stays, named, and the save stands`); a concurrent change stays a known limit.
    Every path counts a package's entries one way, its files and the folders that hold
    them (`entryCount`: `a previous package over its entry limit with its folders counted owns
nothing: nothing removed`). A previous
    package whose own files are over its limits by their listed sizes owns nothing: a save
    over it is refused and removes nothing (`a previous package over its limits by the listed
sizes owns nothing: refused, nothing removed`). The previous version a save carries ids from
    is read without its media, there by name only (`readOwnedFolder`'s `unreadMedia`), so
    `convert --force` never reads a picture it keeps (`convert --force never reads the previous
media: an unreadable picture is skipped at its size`).
  - **Open items** (retro-desktop review r8, hand-authored inputs; not fixed): a manifest that
    names a text part without a known extension (`text/body`) decodes, but ownership reads that
    part as no text, so its references are missed and the open can fail on a missing raw
    fragment; a set part with a `file` that names a present sidecar (`workbook.json`) passes
    the checker before ownership filters it out, then fails it after.
  - **Line ends** (2026-11-25; retro review round 3): a text entry (`.gdt`, `.gst`, `.json`,
    `.txt`, `.xml`, `.rels`, `.tsv`, `mimetype`) is written with the line ends it had when the
    folder was read (opened or last saved): `lineEnds`, the CRLF entries the platform recorded
    for the folder's handle, never found by reading the old file again (`a text file given
CRLF line ends by a checkout is left as it is, and one that changes keeps them`; `a shorter
text file keeps the CRLF line ends it was opened with`). The CRLF form is made in one buffer
    of its final size, checked against the limits before it is made, and a file already CRLF
    is kept as it is (`a CRLF entry over the limit is refused before it is made`). A folder whose read was not recorded
    (a handle restored after a restart) has its text entries read again, within the file
    limit. The CLI's folder writer compares with the old file (`keepLineEnds`).
- `packPackage(files)` / `unpackPackage(bytes)`: the ZIP form of the entries
  (`mimetype` first and stored, without a final newline a checkout gave it: acceptance `the
ZIP form of entries read from git keeps no final newline in mimetype`) and back, within the
  platform's ZIP limits.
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
  those issues first, as errors, and the docx checks once there are none; it runs the same
  check, a folder's stray files included, so the MCP needs no `gladdoc` tool.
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
corpus regressions (`tests/regressions.test.ts`). The codec review of 2026-12-15
(`tests/saves-reopen.test.ts`): `a paragraph with U+2028 and U+2029 is saved and reopens`, `a
document with more entries than a reader opens is not packed`, `a .txt medium with CRLF line
ends keeps its bytes and its hash`, `two style ids whose escaped names once met (С1 and B11)
both survive`, `two charts that embed the same workbook bytes each get their own copy back`, `a
picture no relationship names (a removed watermark) is not kept`, `a tracked move keeps each
range start paired with its end`, `a comment resolved with w15:done="true" stays resolved`. Its
leftovers (`tests/merge-identity.test.ts`, 2026-12-17): `two branches that each add an identical
note add two notes`, `a saved note keeps its id on the next save, and two importers still agree`,
`a footnote reference whose note is gone is a warning with its line`, `the warning's line is the
reference's, not an earlier line that mentions the id`, `a note whose text is edited keeps its
id`, `a note deleted and another added elsewhere do not share an id`, `a comment range whose
comment is gone is a warning`, `names each comment by its last paragraph after a round trip and a
save` (commentsIds.xml). `the true time of a comment` (2026-12-24): `stands on the comment, in no part
that two branches would both add`, `is passed over by a Word that does not know it, when an older reader
leaves it there`, `a file <without the ids, without the times, with a time of no comment> keeps the
parts it has`, `stays in Word's two parts, with the durable ids Word gave the
comments`. In `packages/cli/tests/gladdoc-merge.test.ts`, because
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

Docs and shell: `a .gladdoc opens in Docs`, `Save As .gladdoc writes a file that opens with
the edit`, `saving a .gladdoc carries the ids of the opened file`, `the .gladdoc codec is not in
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
