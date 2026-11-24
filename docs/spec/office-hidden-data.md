<!-- SPDX-License-Identifier: Apache-2.0 -->

# Inspect and remove hidden data (Word, Excel, PowerPoint files)

Owner decision, 2026-11-24 (Alpha): Docs, Sheets and Slides can list the hidden data and
personal information a docx, xlsx or pptx file carries and remove what the user picks, like
Office's Document Inspector and the PDF editor's Remove metadata. One File-menu item and one
dialog per editor, the CLI and the MCP server; nothing else. No feature switch.

## Core

`@gladoffice/ooxml-repair/hidden-data` (`packages/ooxml-repair/src/hidden-data/`), DOM-free,
loaded on use only (never in an editor's first open):

- `inspectHiddenData(bytes, kind)` (`kind`: `docx`, `xlsx` or `pptx`; the macro and template
  variants count as their kind) returns the categories found, each with a count and short
  items (a property's name and value, a sheet's name, a slide's number). A category with
  nothing in it is left out; a file that is not a readable package has none.
- `removeHiddenData(bytes, kind, categories)` returns the package without the chosen
  categories. Minimal changes: every part it does not need to change keeps its content
  byte for byte and the entries keep their order and times (as every save, architecture.md,
  Office compatibility on save). A part only it made unreachable (a removed slide's picture,
  a comments part) is removed; `[Content_Types].xml` and the relationships follow, and the
  result goes through the Office repair (`repairPackage`). The same bytes come back when
  nothing was chosen or found.
- `HIDDEN_DATA_DEFAULTS`: the categories ticked by default (only those that change nothing
  the reader sees): `properties`, `personal-info`, `picture-metadata`.

## Categories

| Id                    | Kinds            | What is found                                                                                                                                                                                              | Remove                                                                                                                                                                                                                                               |
| --------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `properties`          | all              | `docProps/core.xml` author, last modified by, title, subject, keywords, description, category, status, last printed; `app.xml` company, manager, hyperlink base; custom properties (`docProps/custom.xml`) | Those elements are dropped (dates and revision stay); the custom properties part goes                                                                                                                                                                |
| `comments`            | all              | Word comments (with replies), Excel notes and threaded comments, PowerPoint comments (classic and modern)                                                                                                  | The comment parts, their people/author lists, Word's comment ranges and reference runs, Excel's note shapes (the VML part when it held only notes) and PowerPoint's comment references                                                               |
| `revisions`           | docx             | Tracked changes: insertions, deletions, moves, formatting changes, row changes                                                                                                                             | **Accepted**, never dropped: insertions and moves-to stay, deletions and moves-from go, format changes keep the new format, a deleted paragraph mark joins its paragraph to the next, a deleted row goes                                             |
| `hidden-text`         | docx             | Runs with direct hidden formatting (`w:vanish`)                                                                                                                                                            | Deleted (unticked by default); a paragraph left empty whose mark is hidden joins the next                                                                                                                                                            |
| `hidden-sheets`       | xlsx             | Hidden and very hidden sheets                                                                                                                                                                              | Deleted (unticked by default) with what only they used; references to them in formulas and defined names become `#REF!`, their defined names go, the active tab follows, `app.xml`'s sheet list goes, the calculation chain goes (Excel rebuilds it) |
| `hidden-rows-columns` | xlsx             | Hidden rows and columns that hold cells with content                                                                                                                                                       | Their cells are emptied (styles kept), rows and columns stay hidden in place, so no other reference shifts (unticked by default); formulas that used them change on the next calculation                                                             |
| `hidden-slides`       | pptx             | Slides marked hidden (`show="0"`)                                                                                                                                                                          | Deleted (unticked by default) with their notes and what only they used; links to them, custom shows and sections drop them; `app.xml`'s title list goes                                                                                              |
| `notes`               | pptx             | Speaker notes                                                                                                                                                                                              | The notes pages (the notes master stays)                                                                                                                                                                                                             |
| `custom-xml`          | all              | Custom XML parts (`customXml/`)                                                                                                                                                                            | The parts and their relationships; content controls bound to them keep their text                                                                                                                                                                    |
| `picture-metadata`    | all              | JPEG pictures with Exif (GPS flagged), XMP, IPTC or comments                                                                                                                                               | Those segments are cut without re-encoding the picture; an Exif orientation other than upright is kept as a minimal Exif holding only it                                                                                                             |
| `personal-info`       | docx             | Document variables (`w:docVars`), the attached template's path, author names on the comments and tracked changes that stay                                                                                 | Variables and the template path go, the names become `Author`, and `w:removePersonalInformation` is set so Word keeps them out on its own saves                                                                                                      |
| `external-links`      | all              | Relationships to other files that are not hyperlinks: Excel's linked workbooks, linked pictures and objects, Word's linked template                                                                        | Excel: links broken (formulas into a linked workbook become their last values, its defined names go). Word and PowerPoint: the relationship goes with the attribute naming it (a linked picture keeps its embedded copy)                             |
| `macros`              | docm, xlsm, pptm | The VBA project (`vbaProject.bin`, its data and signatures)                                                                                                                                                | The VBA parts; the file keeps its macro-enabled type                                                                                                                                                                                                 |

Not covered (listed for a later change): hidden text from a style, PNG text chunks, ActiveX
controls, ribbon customizations, invisible objects on slides, off-slide content, Excel's
hidden names and PivotTable caches, fields such as `INCLUDEPICTURE` that name a path in
their code.

## Editors

- **Where:** the File menu of Docs, Sheets and Slides (a deck opened from or saved as
  PowerPoint) has **Inspect document…** (`data-command="file.inspect-document"`). It opens
  the dialog on the bytes the next save would write.
- **Dialog:** a list of the categories found, each with its count and items and a checkbox
  (ticked by `HIDDEN_DATA_DEFAULTS`); a short warning under the categories that delete
  content; **Remove** and **Cancel**. With nothing found it says so and has only Close.
- **Result:** the editor takes the cleaned bytes. Where its model can, as one undoable step;
  otherwise it reloads the document from them with a notice that undo history was reset.
  The tab is then unsaved (the user saves as usual).
- **Lazy:** the core and the dialog load on use only (`onUseAfterOpen`); no editor's
  first-open budget grows (`node tools/check-web-build.mjs`).

## CLI and MCP

- `gladoffice inspect <file> [--json]`: the categories found (`detail.categories`: `id`,
  `count`, `items`, `default`), read-only. MCP `inspect`.
- `gladoffice clean <file> --remove <ids|defaults|all> [--out <file>] [--force]`: writes the
  file without those categories (in place, or `--out`), through the CLI's checked writer;
  `detail.removed` lists what was removed and `detail.not_found` what was asked for but not
  there. An unknown id is a usage error naming the valid ones. MCP `clean`.
- The MCP server's instructions and the agent skill (`skills/gladoffice/SKILL.md`)
  tell an agent to run `inspect` before a file is shared and `clean` with the user's choice.

## Acceptance

`packages/ooxml-repair/tests/hidden-data.test.ts`: `inspect lists every category of a docx`,
`inspect lists every category of an xlsx`, `inspect lists every category of a pptx`,
`a clean file has no categories`, `removing each category leaves the others`,
`tracked changes are accepted, not dropped`, `hidden sheets are deleted with their references`,
`hidden slides are deleted with their notes and links`,
`picture metadata is cut without re-encoding`, `untouched parts keep their bytes`,
`nothing chosen returns the same bytes`, `the result passes the Office schema check`.

`packages/cli/tests/hidden-data.test.ts`: `inspect reports the categories as JSON`,
`clean writes a file without the chosen categories that reopens`, `clean refuses an unknown
category`.

E2E (`e2e/web/office-hidden-data.spec.ts`, Chromium): `Docs inspects and removes hidden
data`, `Sheets inspects and removes hidden data`, `Slides inspects and removes hidden data`.
