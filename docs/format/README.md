<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice file formats

GladOffice saves Word, Excel, PowerPoint, PDF and other standard files as they are. Two
kinds of document have formats of their own, because no standard format holds what they
keep, and Word documents and Excel workbooks have one more each, for keeping them in git. This folder describes them, so that other programs and AI agents can read and write
them.

| Format                       | Extension    | Media type                               | Made by                                         | Description |
| ---------------------------- | ------------ | ---------------------------------------- | ----------------------------------------------- | ----------- |
| GladOffice design            | `.glad`      | `application/vnd.gladoffice.design+zip`  | Design, Presentation, Website & App, Video      | [glad.md](glad.md) |
| GladOffice music score       | `.gladmusic` | `application/vnd.gladoffice.music+json`  | Music & Scores                                  | [gladmusic.md](gladmusic.md) |
| GladOffice document          | `.gladdoc`   | `application/vnd.gladoffice.document+zip` | Docs (Save as), the command line               | [gladdoc.md](gladdoc.md) |
| GladOffice spreadsheet       | `.gladsheet` | `application/vnd.gladoffice.spreadsheet+zip` | Sheets (Save as), the command line          | [gladsheet.md](gladsheet.md) |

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

The **SVG Vector editor** saves an ordinary `.svg` that every browser shows and plays,
not a format of its own. It adds its project model (layers, keyframes, bones) as JSON in a
`<metadata><gladoffice:svg xmlns:gladoffice="https://gladoffice.com/ns/svg/1">`
element right after the root's start tag. The JSON starts with `"format": "glad-svg"`,
`"schema": 1` and, above 0, `"minor"`. A higher major refuses to open the drawing.
A higher minor opens read-only and ignores unknown fields with the shell's newer-version
notice. At minor 0 the reader warns about unknown fields and ignores them. Pre-Alpha
drawings with version 1 and no `format` read as schema 1. The file is laid out for git:
one element per line, the JSON a field or an item per line in a fixed key order, the same bytes for the
same drawing. When the markup and the model disagree, the editor opens the model and offers
the markup instead ([docs/spec/svg-editor.md](../spec/svg-editor.md), File format). Its
Optimized SVG export drops the model and is a plain SVG.

## Status: compatible from Alpha on

From Alpha on, changes are additive and compatible; a newer minor opens read-only (owner
decision, 2026-11-27). A file a released GladOffice writes opens in every later version of
the same major, and a later version's file of the same major opens read-only in an earlier
one (Versions and extensions, below). Before Alpha the formats changed without
compatibility, and GladOffice's own templates and data were converted.

## Versions and extensions

Each format names its kind in `format` (`"glad"`, `"gladmusic"`, `"gladdoc"`, `"gladsheet"`;
the SVG editor's model `"glad-svg"`) and carries its version as a **major** number, `schema`,
and an optional **minor**
number, `minor` (absent means 0; a writer may leave out 0): in `.glad`'s `document.json`,
in a `.gladmusic` file, in `.gladdoc`'s `document.json` and in `.gladsheet`'s
`workbook.json`. The rule below is the same for all four formats (owner decision,
2026-11-25).

All four formats are **strict**:

- A field the format does not define is refused, and the error names its path, so a
  misspelt or invented field never goes unnoticed and is never lost on the next save.
- The one place for data of your own is an **`extensions`** object: in `.glad` on the
  document, on a page and on an element; in `.gladmusic` on the envelope, on a track and
  on a section; in `.gladdoc` in `document.json`; in `.gladsheet` in `workbook.json`. GladOffice keeps what is inside it
  verbatim, writes it back when it saves, and never interprets it. Name your keys so they will not clash with another program's
  (a reverse domain name, such as `"com.example.planner"`, is a good choice).

### Names from a growing list

Some fields name one entry of a list that GladOffice keeps adding to. A value a reader does
not know there is **kept, not refused** (owner decision, 2026-11-27): the reader keeps it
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

How a reader treats a version:

- **A higher major** than its own: the file is refused as a whole ("This design was made
  with a newer GladOffice (file schema N; this version reads M). Update GladOffice to open
  it." for a `.glad`).
- **The same major and a higher minor:** the file opens. The reader ignores the fields it
  does not know (instead of refusing them), says that the file was made by a newer
  GladOffice, and keeps the document **read-only until Save As**: it never writes onto that
  file, so the newer data in it is never silently dropped. A copy saved with Save As is a
  file of the reader's own version.
- **The same major and the same or a lower minor:** a field the reader does not know is an
  error, as above.
- **A lower major:** refused; nothing was released before the current majors, so no reader
  converts an older one.

The current versions are `.glad` schema 6 (minor 0), `.gladmusic` schema 2 (minor 1; [gladmusic.md](gladmusic.md), Versions and extensions), `.gladdoc`
schema 1 and `.gladsheet` schema 1.

## What these descriptions are

Each page says what a valid file is, field by field, with a minimal example, a worked
example and how to check a file. Where a page and the code disagree, the code is right
and the page is a bug. The pages are kept honest by tests that read every example in
them through GladOffice's own readers. The behaviour behind each field is specified in
[docs/spec/](../spec/README.md), which the pages link to.

The `.glad` and `.gladdoc` pages link to the JSON Schema GladOffice publishes for
`document.json`, and the `.gladsheet` page to the one for `workbook.json`; each is generated
from the reader's own tables. The `.gladmusic` page links to the JSON Schema of its
envelope; the strings inside follow the grammar the page gives. Each schema is published at
`gladoffice.com/schema/<name>.json` (the current version) and pinned at
`gladoffice.com/schema/<name>-<major>.<minor>.json` (`glad-6.0.json`, `gladmusic-2.1.json`,
`gladdoc-1.0.json`, `gladsheet-1.0.json`).

For an AI agent that makes files for a person to open, the shorter guide
[gladoffice.com/agents.md](https://gladoffice.com/agents.md) (`apps/web/public/agents.md`)
is the place to start; the GladOffice command line and MCP server
([packages/cli/README.md](../../packages/cli/README.md)) read, edit and check all four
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
