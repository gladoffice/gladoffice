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

- A **`.glad`** file is a ZIP package: a stored `mimetype` entry first, the document as
  JSON in `document.json`, and its pictures, sound, video, 3D models and music scores once
  each under `media/`. One file holds a whole design, deck, website, set of app screens or
  video.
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
`<metadata><gladoffice:svg xmlns:gladoffice="https://gladoffice.com/ns/svg/1" version="1">`
element right after the root's start tag. The file is laid out for git: one element per
line, the JSON a field or an item per line in a fixed key order, the same bytes for the
same drawing. When the markup and the model disagree, the editor opens the model and offers
the markup instead ([docs/spec/svg-editor.md](../spec/svg-editor.md), File format). Its
Optimized SVG export drops the model and is a plain SVG.

## Status: preview

These are **preview** descriptions. The formats may change before GladOffice 1.0, and no
backward compatibility is promised until 1.0: a file written today may need converting,
or may not open, in a later preview.

## Versions and extensions

Each format carries one version number: `schema` in `.glad`'s `document.json`,
`schema` in a `.gladmusic` file, `schema` in `.gladdoc`'s `document.json` and `schema` in
`.gladsheet`'s `workbook.json`.

All four formats are **strict**:

- A field the format does not define is refused, and the error names its path, so a
  misspelt or invented field never goes unnoticed and is never lost on the next save.
- The one place for data of your own is an **`extensions`** object: in `.glad` on the
  document, on a page and on an element; in `.gladmusic` on the envelope, on a track and
  on a section; in `.gladdoc` in `document.json`; in `.gladsheet` in `workbook.json`. GladOffice keeps what is inside it
  verbatim, writes it back when it saves, and never interprets it. Name your keys so they will not clash with another program's
  (a reverse domain name, such as `"com.example.planner"`, is a good choice).
- A new field of the format always comes with a new `schema` number; it never appears in
  a file of the current one.

- A reader **refuses a file whose version is newer** than the one it reads, so a file is
  never opened by an older program and saved back with what that program does not know
  dropped. GladOffice says "This design was made with a newer GladOffice (file schema N;
  this version reads 5). Update GladOffice to open it." for a `.glad`, and "made by a newer
  GladOffice (file schema N; this version reads 2)" for a `.gladmusic`. A `.gladmusic` of
  the same `schema` and a higher `minor` opens read-only until Save As, with what this
  version does not know ignored ([gladmusic.md](gladmusic.md), Versions and extensions).
- A later version that adds meaning raises the number.
- The current versions are `.glad` schema 4, `.gladmusic` schema 2, `.gladdoc` schema 1
  and `.gladsheet` schema 1. GladOffice reads no older version of any of them: nothing was released before
  them.

## What these descriptions are

Each page says what a valid file is, field by field, with a minimal example, a worked
example and how to check a file. Where a page and the code disagree, the code is right
and the page is a bug. The pages are kept honest by tests that read every example in
them through GladOffice's own readers. The behaviour behind each field is specified in
[docs/spec/](../spec/README.md), which the pages link to.

The `.glad` page links to the JSON Schema GladOffice publishes for `document.json`, which
is generated from the reader's own tables. The `.gladmusic` page links to the JSON Schema
of its envelope; the strings inside follow the grammar the page gives.

For an AI agent that makes files for a person to open, the shorter guide
[gladoffice.com/agents.md](https://gladoffice.com/agents.md) (`apps/web/public/agents.md`)
is the place to start; the GladOffice command line and MCP server
([packages/cli/README.md](../../packages/cli/README.md)) read, edit and check all four
formats with the same code as the app.

## Licence

These descriptions, their examples and the schemas they link to are under the Apache-2.0 licence,
like the rest of GladOffice (`SPDX-License-Identifier: Apache-2.0`). Apache-2.0 rather than a public
domain dedication such as CC0, because the repository keeps one licence for everything it
writes (AGENTS.md, Licences) and Apache-2.0 already lets anyone copy, change and use the
descriptions, in free or commercial software. Its one condition applies to copies of the
text itself, which keep the copyright and licence notice; a program that reads or writes
these formats copies none of it.
