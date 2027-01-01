<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice file formats

GladOffice saves Word, Excel, PowerPoint, PDF and other standard files as they are. Designs,
music, audio projects and sound effects have formats of their own, because no standard format
holds what they keep. Word documents, Excel workbooks and layered pictures have one more each,
for keeping them in git. This folder describes them, so that other programs and AI agents can
read and write them.

| Format                       | Extension    | Media type                               | Made by                                         | Description |
| ---------------------------- | ------------ | ---------------------------------------- | ----------------------------------------------- | ----------- |
| GladOffice design            | `.glad`      | `application/vnd.gladoffice.design+zip`  | Design, Presentation, Website & App, Video      | [glad.md](glad.md) |
| GladOffice music score       | `.gladmusic` | `application/vnd.gladoffice.music+json`  | Music & Scores                                  | [gladmusic.md](gladmusic.md) |
| GladOffice document          | `.gladdoc`   | `application/vnd.gladoffice.document+zip` | Docs (Save as), the command line               | [gladdoc.md](gladdoc.md) |
| GladOffice spreadsheet       | `.gladsheet` | `application/vnd.gladoffice.spreadsheet+zip` | Sheets (Save as), the command line          | [gladsheet.md](gladsheet.md) |
| GladOffice audio project     | `.gladaudio` | `application/vnd.gladoffice.audio+zip`   | Audio (Save as), the command line               | [gladaudio.md](gladaudio.md) |
| GladOffice sound             | `.gladsound` | `application/vnd.gladoffice.sound+json`  | Audio (a sound effect as layers), the command line | [gladsound.md](gladsound.md) |
| GladOffice picture           | `.gladimage` | `application/vnd.gladoffice.image+zip`   | Image (Save as), the command line               | [gladimage.md](../spec/gladimage.md) |

- A **`.glad`** file is a ZIP package, or a folder with the same entries: a stored
  `mimetype` entry first, the document's own fields and its page order as JSON in
  `document.json`, each page as JSON in `pages/<name>.json`, and its pictures, sound,
  video, 3D models and music scores once each under `media/`. One file holds a whole
  design, deck, website, set of app screens or video.
- A **`.gladmusic`** file is UTF-8 JSON: a small envelope for the song's structure, with
  one object per bar holding each track's notes, the chord symbols and the accompaniment
  patterns as compact text strings.
- A **`.gladdoc`** file is a Word document as text that git can diff and merge: a ZIP
  package, or a folder with the same entries, in which every paragraph is a line (a long one
  a line per sentence) with an id, every comment, note, style, list and picture is a file of
  its own, and what the text cannot say is kept as verbatim OOXML. It decodes to the same
  `.docx`.
- A **`.gladsheet`** file is an Excel workbook as text that git can diff and merge: a ZIP
  package, or a folder with the same entries, in which every non-empty cell is a line under a
  row block with an id, every cell format and every sheet is a file of its own, and what the
  text does not model is kept as verbatim OOXML. Small layout marks let a check name the rows
  and formulas to review after a merge. It decodes to the same `.xlsx`.
- A **`.gladaudio`** file is a multitrack sound project: a ZIP package, or a folder with the
  same entries, of a stored `mimetype`, the tracks, clips and labels as JSON in
  `project.json`, and every sound a clip plays once under `media/`, kept as the bytes it was
  imported as. A clip is a slice of a sound at a place on the timeline, so an edit changes a
  line of JSON and never re-encodes a sound.
- A **`.gladsound`** file is UTF-8 JSON: a sound effect as a short list of layers (tones, noise,
  bells, hits) with their pitch, envelope and repeats, which the synthesizer renders the same
  way every time.
- A **`.gladimage`** file is a layered picture: a ZIP package, or a folder with the same entries,
  with the stack of layers as JSON in `image.json` and one PNG for each layer and mask under
  `media/`. Its page is part of the specification.

The **SVG Vector editor** saves an ordinary `.svg` that every browser shows and plays,
not a format of its own. It adds its project model (layers, keyframes, bones) as JSON in a
`<metadata><gladoffice:svg xmlns:gladoffice="https://gladoffice.com/ns/svg/1">`
element right after the root's start tag. The JSON starts with `"format": "glad-svg"`,
`"schema": 1` and, above 0, `"minor"`; its optional `info` is the common metadata (Common
metadata, below), which the markup also carries as
Dublin Core RDF in a second `<metadata>`, the form Inkscape reads, and an imported plain SVG's
Dublin Core is read into `info` (the model wins when both are there; only the values read
leave the kept markup, the rest of its `<metadata>` stays, another language's alternative
included, docs/spec/svg-editor.md, Info). A higher major opens the drawing from its markup
alone, read-only, with the shell's newer-file notice: the model is not read, so its first
Save is a Save As and the newer model (bones, keyframes) is never written over. A higher
minor opens from its model, read-only, ignoring the fields it does not know; when even that
model cannot be read, the markup opens alone, read-only, as for a higher major. At its own
minor or a lower one the reader warns about unknown fields and ignores them: the one exception to the strict
rule below, because a drawing whose model is refused would open as its plain markup and
lose its animation. Pre-Alpha
drawings with version 1 and no `format` read as schema 1. The file is laid out for git:
one element per line, the JSON a field or an item per line in a fixed key order, the same bytes for the
same drawing. When the markup and the model disagree, the editor opens the model and offers
the markup instead ([docs/spec/svg-editor.md](../spec/svg-editor.md), File format). Its
Optimized SVG export drops the model and is a plain SVG.

## Common metadata

Every GladOffice format carries the same optional metadata, defined once here. Each format page says where its block lives; the block may
hold fields of its own beside these (a design's `subject`, a sound's `album`), which that page
defines. Every field is optional, and an absent field and an empty one say the same:
a writer leaves empty fields out. No format stores a created, modified or saved time (a save
of an unchanged document gives the same bytes, and git keeps the history; PDF exports too:
`every pdf-lib PDF GladOffice writes is created without the export time`); a date that is
content, such as a sound's recording `date` or a website post's `date`, stays where its format
puts it.

| Field         | Value                                                                                  |
| ------------- | -------------------------------------------------------------------------------------- |
| `title`       | a string, the work's title                                                             |
| `description` | a string, what the work is about                                                       |
| `keywords`    | a list of strings, in order                                                            |
| `authors`     | a list of `{name, role?}`, in order (below)                                            |
| `license`     | an [SPDX license expression](https://spdx.org/licenses/) (`"CC-BY-4.0"`, `"MIT OR Apache-2.0"`, `"LicenseRef-Own"`) |
| `licenseText` | a string: the terms in words, or their URL, when no SPDX expression says them          |
| `source`      | a string: where the work comes from (a URL, a book, an archive's reference)            |
| `language`    | **always a list** of BCP 47 tags (`["en"]`, `["zh-Hans", "en"]`); the first is the primary language |

- **Strings.** `licenseText` and `description` are at most 65,536 characters, every other
  string at most 4,096; a list has at most 100 items, and an empty item is not one. A
  string with a character XML cannot hold (a control character other than tab, line feed
  and carriage return, or a lone surrogate) is malformed. A tolerant reader cuts a string
  over its limit at a whole character, never between the halves of a surrogate pair.
- **`license`** is checked as SPDX syntax only: identifiers (letters, digits, `.`, `-`, `+`,
  `:`) joined by `AND`, `OR`, `WITH` (upper case only) and parentheses. GladOffice ships no list of
  identifiers, so a well-formed identifier it does not know is kept.
- **`language`** tags are checked as BCP 47 syntax (language, script, region, variants, extensions,
  private use, in this order: `en-GB`, `zh-Hant-TW`, not `en-USA`), never against a registry.
- **`authors`.** `name` is a non-empty string. `role` says what the person did; absent means
  `author`, and a writer leaves `author` out:

  | Role          | Who                                              |
  | ------------- | ------------------------------------------------ |
  | `author`      | wrote or made the work (the default)             |
  | `composer`    | wrote the music                                  |
  | `lyricist`    | wrote the words of a song                        |
  | `arranger`    | arranged the music                               |
  | `artist`      | performs or recorded it; drew or painted it      |
  | `editor`      | edited it                                        |
  | `translator`  | translated it                                    |
  | `illustrator` | made its pictures                                |

  `role` is a name from a growing list (Names from a growing list, below): a role a reader
  does not know is kept verbatim and written back, and counts as `author` wherever roles
  choose a tag (below). An author has no other key: a strict format refuses one, except in
  a file of a newer minor, which ignores it (a malformed `name` or `role` is still refused).
  A name may hold `;`; a target that joins names into one string reads it back as two
  authors, so only the GladOffice formats keep it.
- **No older fields.** The fields these replace (`.glad` `info.author` and `info.comments`,
  `.gladmusic` `meta.composer`, `.gladaudio` `meta.artist` and `meta.comment`) are not read:
  nothing was released with them. The block is part of each format's current version, with no minor of its own.

The block is laid out like the rest of its file (a field or an item a line where the format
lays JSON out for git) in the order of the table above, so the same metadata always gives
the same bytes.

### In other formats

Export writes the metadata into the target's own fields, and import reads them back into
the block. A field the target cannot hold is not written. A target with one text for the rights
gives back `license` when the text is an SPDX expression, else `licenseText`; a single word of
letters only (`Proprietary`) is an expression by its syntax too, so it is `licenseText` unless it is
an identifier in common use (`MIT`, `ISC`, `Zlib`…).

| Target                                   | Mapping |
| ---------------------------------------- | ------- |
| Word, Excel, PowerPoint (`docProps/core.xml`) | `dc:title` ← `title`; `dc:creator` ← every author's name, joined with `"; "`; `cp:keywords` ← `keywords` joined with `"; "`; `dc:description` ← `description`; `dc:language` ← the primary language. A `.glad`'s `subject` and `category` go to `dc:subject` and `cp:category`, its `company` to `app.xml`'s `Company`. Import splits `dc:creator` at `;` into authors (role `author`) and `cp:keywords` at `;` or `,` |
| MusicXML (`<identification>`, `<work>`)  | `<work-title>` ← `title`; one `<creator type="ROLE">` an author, in order (`author` written as `type="author"`); `<rights>` ← `license`, else `licenseText`; `<source>` ← `source`; `<miscellaneous-field name="description">` ← `description`. Import reads a creator without `type` as `author` and `poet` as `lyricist` |
| ID3v2.4 (MP3)                            | `TIT2` ← `title`; `TPE1` ← the `artist` names, else every author's; `TCOM` ← the `composer` names; `TEXT` ← the `lyricist` names; `COMM` ← `description`; `TCOP` ← `license`, else `licenseText` |
| MP4 (M4A, MP4 video), not written yet    | `©nam` ← `title`; `©ART` ← as `TPE1`; `©wrt` ← as `TCOM`; `desc` ← `description`; `cprt` ← as `TCOP` |
| Vorbis comments (FLAC, Ogg)              | `TITLE`, `ARTIST` (as `TPE1`), `COMPOSER`, `LYRICIST`, `DESCRIPTION`, `LICENSE` (as `TCOP`), `LANGUAGE` (each tag) |
| WAV `LIST INFO`                          | `INAM` ← `title`; `IART` ← as `TPE1`; `ICMT` ← `description`; `IKEY` ← `keywords` joined with `"; "`; `ICOP` ← as `TCOP` |
| SVG (`<metadata>`)                       | an RDF `cc:Work` with Dublin Core: `dc:title`, `dc:description`, `dc:subject` (a `rdf:Bag` of the keywords), `dc:creator` (an `rdf:Seq` of names), `dc:rights` (`license`, else `licenseText`), `dc:source`, `dc:language` (one each); read from an `rdf:Alt`, the `x-default` item, else the first; the form Inkscape reads and writes |

A list joined into one tag is joined with `"; "`, and a name list on import is split at `;`.
Import gives each name the role its tag names: `artist` from `TPE1`, `©ART`, `ARTIST` and
`IART`; `composer` from `TCOM`, `©wrt` and `COMPOSER`; `lyricist` from `TEXT` and `LYRICIST`;
MusicXML's `type`; and `author` from `dc:creator` and everything else. A name that two tags
give is one author, with the first of its roles in the order composer, lyricist, artist,
author (the artist tag falls back to every author's name, so a composer appears there too).

The shared reader is `@gladoffice/gladformat/metadata` (`readMetadata`, `cleanMetadata`,
the joins and splits above and `METADATA_JSON_SCHEMA`); each format calls it, so the rules
above are one code path.

## Status: compatible from Alpha on

From Alpha on, changes are additive and compatible; a newer minor opens read-only. A file a released GladOffice writes opens in every later version of
the same major, and a later version's file of the same major opens read-only in an earlier
one (Versions and extensions, below). Before Alpha the formats changed without
compatibility, and GladOffice's own templates and data were converted.

## Versions and extensions

Each format names its kind in `format` (`"glad"`, `"gladmusic"`, `"gladdoc"`, `"gladsheet"`,
`"gladaudio"`, `"gladsound"`, `"gladimage"`; the SVG editor's model `"glad-svg"`) and carries its version as a **major**
number, `schema`, and an optional **minor**
number, `minor` (absent means 0; a writer may leave out 0): in `.glad`'s `document.json`,
in a `.gladmusic` or `.gladsound` file, in `.gladdoc`'s `document.json`, in `.gladsheet`'s
`workbook.json`, in `.gladaudio`'s `project.json` and in `.gladimage`'s `image.json`. The rule
below is the same for all of them but two. `.gladsound` keeps an unknown field, writes it back
and names it ([gladsound.md](gladsound.md), Versions, and what a reader does not know), and so
opens a newer minor to edit. `.gladimage` ignores an unknown field, and a save keeps it
([gladimage.md](../spec/gladimage.md), Reading).

The other five formats are **strict**:

- A field the format does not define is refused, and the error names its path, so a
  misspelt or invented field never goes unnoticed and is never lost on the next save. In
  `.glad` the strict levels are the document, a page, an element and an `app` object; an
  object nested in a field (an animation, a transition, a caption cue) keeps a key it does
  not define and writes it back, and `gladoffice design check` warns about it
  (`unknown_field`; [glad.md](glad.md), Unknown keys inside a field). `.gladdoc` and
  `.gladsheet` are strict in their JSON and in their text grammars, `.gladmusic` at every
  level, `.gladaudio` at every level of `project.json`.
- The one place for data of your own is an **`extensions`** object: in `.glad` on the
  document, on a page and on an element; in `.gladmusic` on the envelope, on a track and
  on a section; in `.gladdoc` in `document.json`; in `.gladsheet` in `workbook.json`; in
  `.gladaudio` on the project, a source, a track, a clip and a label. GladOffice keeps what is inside it
  verbatim, writes it back when it saves, and never interprets it. Name your keys so they will not clash with another program's
  (a reverse domain name, such as `"com.example.planner"`, is a good choice).

### Names from a growing list

Some fields name one entry of a list that GladOffice keeps adding to. A value a reader does
not know there is **kept, not refused**: the reader keeps it
verbatim, writes it back when it saves, and degrades only what it shows, the way it keeps an
element of a type it does not know. Such a value is a name: a letter or digit, then up to 99
letters, digits, `.`, `_`, `:` or `-`; anything else in these fields is dropped as malformed.

| Field                                                                 | An unknown name                         |
| --------------------------------------------------------------------- | --------------------------------------- |
| `.glad` element `role`, `section`, `deco`, `ornamentKind`; page `role` | counts as none (no role, band or mark)  |
| `.glad` text `placeholder`, a layout placeholder's `role`              | an ordinary text box                    |
| `.glad` `animation.effect` / `animations[].effect`                     | the element appears without motion      |
| `.glad` `easing` (effects, fly-through stops)                                | linear                                  |
| `.glad` page or link `transition.effect`                               | a fade                                  |
| `.glad` `camera.move`                                                  | the page holds still                    |
| `.glad` an effect's `sound`, a page's `transitionSound` (a built-in id) | silent                                  |
| `.glad` shape `shapeId`, picture `mask`                                | a rectangle                             |
| `.glad` a fly-through's `kind` (the whole fly-through kept as written), a strip item's `role`   | not drawn; no op edits it, removing works |
| `.gladmusic` a track's `instrument.preset` (its `params` kept as written) | plays as the nearest preset for a removed one, else its role's preset, else the piano |
| `.gladaudio` a source's `origin`                                       | counts as `import`                      |
| `.gladaudio` a track's `colour`                                        | draws in the default colour             |
| `.gladaudio` a fade's `curve`                                          | linear                                  |

A page's `layout`, a master's `layout` and a strip or road fly-through's `theme` already take any
string. Every other word with a fixed meaning (an alignment, a trigger, a fit, a
document's `kind`) stays closed: a new one is a version change, below.

How the version changes:

- A change an older reader could only misread (a field whose meaning changes, a new required
  field, a new kind of item an older reader cannot skip) raises the **major** number.
- A change that only adds optional fields, which an older reader may skip without
  misdrawing what it does show, raises the **minor** number.
- A new `.glad` element type that carries a static `poster` is a minor change too: an older
  reader shows the poster and keeps the element (docs/format/glad.md, Element types added
  later).
- From Beta on, every new field raises the minor, a new key of an object nested in a field
  included (a caption cue's, an animation's), even where the reader of this version would
  keep it: the minor is how an older reader knows that a file holds what it cannot show.

How a writer writes the version: it writes the **lowest minor the file actually uses**, the
highest minor of the fields and element types the document has, not the minor of the
writer. A file a later version saves without using anything that version added has the
minor an earlier reader knows, and opens there editable. GladOffice leaves `minor` out (or
writes `0`) for a file that uses nothing added after minor 0.

How a reader treats a version:

- **A higher major** than its own: the file is refused as a whole with one error every
  reader gives, `newer_format` with the file's `format`, its major (`fileSchema`) and the
  reader's (`appSchema`) (`NewerFormatError`, `@gladoffice/platform/newer-format`). Its
  English sentence is "This design was made with a newer GladOffice (file schema N; this
  version reads M). Update GladOffice to open it." (`design`, `document`, `workbook`, `song`,
  `audio project`, `drawing` or `3D scene`); the command line's error code is `newer_format`. The app shows
  one notice in the user's language, "This file was made with a newer version of
  GladOffice. Update GladOffice to open it.", with **Get the latest GladOffice**, a link to the
  app's Download & storage dialog (`#/install`; in the desktop app Updates & storage, where
  its updater checks for and installs the new version; docs/spec/shell.md, A file of a newer
  version). The SVG editor's model and the 3D scene's extras are the exception: a file whose
  model a newer major wrote still opens, as its plain drawing or geometry, read-only with
  the same notice (below, and docs/spec/scene3d.md).
- **The same major and a higher minor:** the file opens. The reader ignores the fields it
  does not know (instead of refusing them), says that the file was made by a newer
  GladOffice, and keeps the document **read-only until Save As**: it never writes onto that
  file, so the newer data in it is never silently dropped. A copy saved with Save As is a
  file of the reader's own version.
- **The same major and the same or a lower minor:** a field the reader does not know is an
  error, as above.
- **A lower major:** refused; nothing was released before the current majors, so no reader
  converts an older one.

The current versions are `.glad` schema 6 (minor 1; [glad.md](glad.md), Versions and extensions), `.gladmusic` schema 2 (minor 2; [gladmusic.md](gladmusic.md), Versions and extensions), `.gladdoc`
schema 1, `.gladsheet` schema 1, `.gladaudio` schema 1 (minor 4; [gladaudio.md](gladaudio.md), Versions and extensions), `.gladsound` schema 1,
`.gladimage` schema 1 and the SVG editor's model `glad-svg` schema 1 (minor 4). The [changelog](CHANGELOG.md) says what each version added.

### Files inside files

A `.glad` may hold files of other formats under `media/`: a video's music score as a
`.gladmusic` file, a 3D model as a GLB (with the 3D scene's extras). A `.gladaudio` may hold
`.gladmusic` and `.gladsound` files the same way. To the `.glad` they are
opaque bytes, named by their hash and kept verbatim: a reader of any version keeps and
writes them back as they are, and a newer version of the inner format never raises the
`.glad`'s own version. Whatever edits or renders such a file reads it with the inner
format's own reader and rule: a score of a newer version (a higher minor or major) is
read-only there with the newer-file notice. Its clip keeps playing the audio the file holds,
and the score is never edited or rendered again by the older version; the `.glad` around it
opens as usual.

## What these descriptions are

Each page says what a valid file is, field by field, with a minimal example, a worked
example and how to check a file. Where a page and the code disagree, the code is right
and the page is a bug. The pages are kept honest by tests that read every example in
them through GladOffice's own readers. The behaviour behind each field is specified in
[docs/spec/](../spec/README.md), which the pages link to.

The `.glad` and `.gladdoc` pages link to the JSON Schema GladOffice publishes for
`document.json`, the `.gladsheet` page to the one for `workbook.json` and the `.gladaudio`
page to the one for `project.json`, the `.gladsound` page to the one for the file; each is generated from the reader's own tables. The `.gladmusic` page links to the JSON Schema of its
envelope; the strings inside follow the grammar the page gives. Each schema is published at
`gladoffice.com/schema/<name>.json` (the current version) and pinned at
`gladoffice.com/schema/<name>-<major>.<minor>.json` (`glad-6.1.json`, `gladmusic-2.2.json`,
`gladdoc-1.0.json`, `gladsheet-1.0.json`, `gladaudio-1.4.json`, `gladsound-1.0.json`). `glad-6.0.json` stays at its
address with the schema of 6.1, which only adds fields.

For an AI agent that makes files for a person to open, the shorter guide
[gladoffice.com/agents.md](https://gladoffice.com/agents.md) (`apps/web/public/agents.md`)
is the place to start; the GladOffice command line and MCP server
([packages/cli/README.md](../../packages/cli/README.md)) read and edit all of these
formats with the same code as the app.

## Licence

These descriptions, their examples and the schemas they link to are under the Apache
License 2.0, like the rest of GladOffice's code (`SPDX-License-Identifier: Apache-2.0`).
Apache-2.0 rather than a public domain dedication such as CC0, because the repository keeps
one licence for the code and documentation it writes (AGENTS.md, Licences) and Apache-2.0
already lets anyone copy, change and use the descriptions, in free or commercial software.
Its conditions apply to copies of the text itself, which keep the licence and the copyright
notices and mark what was changed; a program that reads or writes these formats copies
none of it.
