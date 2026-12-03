<!-- SPDX-License-Identifier: Apache-2.0 -->

# Document properties: Info

Owner decision, 2026-11-25 (Alpha): File › Document properties… gets an **Info** section with
the document's title, author, subject, keywords, company, category and comments. They are
editable, written on save and read on open. Since 2026-12-03 Info is the common metadata
(Fields, below): Design, Website & App and Video show its fields; Docs, Sheets and Slides
decks show them and Office's subject, category and company. Inspect document's "Document properties"
row gets an **Edit…** button that opens this dialog. Nothing else: no new toolbar control, no
status-bar field, no feature switch.

## Fields

Owner decision, 2026-12-03 (Alpha): Info is the **common metadata** every GladOffice format
carries (docs/format/README.md, Common metadata: `title`, `description`, `keywords`, `authors`,
`license`, `licenseText`, `source`, `language`) and three fields of Office's own (`subject`,
`category`, `company`). Every editor's dialog and every CLI read and op use these names.

| Field         | Word, Excel, PowerPoint (`docProps/`)                    | `.glad` (`document.json`) |
| ------------- | -------------------------------------------------------- | ------------------------- |
| `title`       | `core.xml` `dc:title`                                    | `info.title`              |
| `description` | `core.xml` `dc:description` (Office's "Comments")         | `info.description`        |
| `keywords`    | `core.xml` `cp:keywords`, joined with `"; "`             | `info.keywords`           |
| `authors`     | `core.xml` `dc:creator`, the names joined with `"; "`    | `info.authors`            |
| `license`     | none                                                     | `info.license`            |
| `licenseText` | none                                                     | `info.licenseText`        |
| `source`      | none                                                     | `info.source`             |
| `language`    | `core.xml` `dc:language`, the primary language           | `info.language`           |
| `subject`     | `core.xml` `dc:subject`                                  | `info.subject`            |
| `category`    | `core.xml` `cp:category`                                 | `info.category`           |
| `company`     | `app.xml` `Company`                                      | `info.company`            |

A string is plain text, kept as typed (no trimming); an empty value is no value. Reading an
Office file splits `dc:creator` at `;` into authors (role `author`) and `cp:keywords` at `;`
or `,`. A field Office cannot hold (license, license text, source, the roles, the further
languages) is kept by `.glad`, `.gladdoc` and `.gladsheet` and is not written into a docx,
xlsx or pptx. Last modified by, dates, revision, statistics and custom properties are not
part of Info and are never changed by it.

Older names (read, never written): `.glad` `info.author` (split at `;` into authors),
`info.keywords` as one string (split at `;` or `,`) and `info.comments` (description).

## Core (`@gladoffice/ooxml-repair/doc-info`)

`packages/ooxml-repair/src/doc-info.ts`, DOM-free:

- `DOC_INFO_FIELDS`, `type DocInfo` (`Metadata` and the optional strings `subject`,
  `category`, `company`; `doc-info-fields.ts`), `cleanDocInfo(info)`, `sameDocInfo(a, b)`.
- `readDocInfo(bytes | parts)`: the Info of a docx, xlsx or pptx (any variant), from the
  parts the package relationships name (`core-properties`, `extended-properties`); only
  `_rels/.rels` and those parts are unzipped. A package without them, or bytes that are not a
  package, read as `{}`.
- `writeDocInfo(bytes, kind, info)` (`doc-info-write.ts`, loaded on use): the package with
  exactly `info` as its Info. The same bytes come back when the package already holds it, so
  an unchanged document stays byte-identical. Otherwise only `core.xml` and `app.xml` change
  (an element's text is replaced, a missing element is added, an emptied field's element is
  removed); a missing part is added with its package relationship and content type. Every
  other part keeps its bytes, through the hidden-data package (`Pkg`) and the Office repair.

## Editors

- **Dialog.** The shared `DocumentPropertiesDialog` (`@gladoffice/ui`) with **Info** as the
  first section, before Fonts. Its rows are `DocInfoFields` (`@gladoffice/ui`), filled with
  the document's values, in this order:
  - **Title**, a text field.
  - **Authors**: one row per author, its name (a text field), its role (a list of the roles
    of Common metadata; a role this version does not name is listed as it is and kept) and
    **Remove**; **Add author** adds an empty row. A row without a name is not stored.
  - **Description**, a text area of three lines (Office's "Comments").
  - **Keywords**, one text field: what is typed is split at `;` or `,`, and the keywords
    show joined with `"; "`.
  - **Language**, one text field of BCP 47 tags separated by commas or spaces, the primary
    first; they show joined with `", "`.
  - **License**, a text field for an SPDX expression; **License text**, a text area;
    **Source**, a text field.
  - For Docs, Sheets and Slides decks: **Subject**, **Category** and **Company**.

  A language tag or a license that is not well formed shows an error under its field
  (`role="alert"`), and OK keeps that field's value as the dialog opened with it. OK stores
  the section when a value changed; Cancel and Escape store nothing. The field labels of
  Title, Keywords, Subject, Category and Company are the host's own; every other word (the
  new labels, the roles, Add author, Remove and the errors) is one shared dictionary,
  `packages/ui/src/doc-info-strings/` (English first; Dot translates the others). The fields
  are in the dialog's chunk, never in a first open.
- **Docs** (docx and variants, `.gladdoc`): Info is read from the opened file
  (`parsed.internal.originalBytes`). A change is stored in the session (`docInfo`, beside
  `fontEmbedding`): the document is unsaved, and it is not an undo step (as the font embedding
  setting, font-embedding.md 1). The save writes it after the Office repair and before font
  embedding; `.gladdoc` carries `docProps/` through its codec (Company included).
- **Sheets** (xlsx and variants, `.gladsheet`): File › **Document properties…**
  (`data-command="file.document-properties"`, the last row, after Print…) opens a dialog
  (`dialog.document-properties`) with the Info section only. Info is read from the
  workbook as opened; a change is kept by the bridge, marks the workbook unsaved (not an undo
  step) and is written by every package save after the Office repair. `.gladsheet` keeps
  `app.xml`'s `Company`, `Manager` and `HyperlinkBase` (the values a person types) as its
  `parts/docProps/app.xml`; the rest of `app.xml` stays derived and is not stored.
- **Slides** (pptx): a deck opened from PowerPoint reads its Info into the document (`info`);
  every PowerPoint save or export writes the document's `info` (nothing when it has none).
- **Design, Website & App, Video, and decks kept as `.glad`:** `info` in `document.json`.
  The artboard's dialog shows the common fields for every kind and Office's three for a
  deck. An OK that changes Info is one undo step and marks the document unsaved.
- **`.glad` schema.** `info` is a field of `document.json` (docs/format/glad.md, Info),
  written only when one of its fields is not empty, with only the new fields; it makes the
  file minor 1 when it has a field or shape minor 0 lacked. It is read through
  `readMetadata` (`@gladoffice/gladformat/metadata`), tolerantly: a malformed `info` (not an
  object) is dropped, a value of the wrong shape or empty is dropped, a string is cut at its
  limit. Minor 0's `author`, `keywords` as one string and `comments` are moved into
  `authors`, `keywords` and `description` (`glad-info.ts`).
- **Exports.** A deck's PowerPoint export writes `core.xml` (Fields, above); a video's MP4
  export (WebCodecs) writes `©nam`, `©ART`, `©wrt`, `desc` and `cprt` (docs/format/README.md,
  In other formats; `packages/artboard/src/export/video/tags.ts`). Acceptance: `a video’s
  Info becomes its MP4 tags` (`tags.test.ts`).
- **Inspect document.** In the shell's dialog (office-hidden-data.md, Editors), the "Document
  properties" row has **Edit…** (`data-command="dialog.hidden-data.edit-properties"`): it
  closes Inspect document and asks the tab's editor to open File › Document properties
  (`ShellToEditor` `document-properties`, `EditorHandle.documentProperties()`), Info first.

## CLI and MCP

- `docs read`, `sheet read`, `slides read` and `design read` (and their MCP tools) give
  `detail.info`, the document's Info (fields with a value only).
- One op per domain, `setDocumentInfo {title?, description?, keywords?, authors?, license?,
licenseText?, source?, language?, subject?, category?, company?}` (`docs apply`, `sheet
  apply`, `slides apply`, `design apply`): the fields given are set (an empty string or list
  removes one), the others stay; the older `author` and `comments` are refused with the new
  name. `design read` gives an older file's Info migrated. A CLI op, not one the
  app's agent calls: it changes the file's properties, not the document's content.

## Acceptance

Core (`packages/ooxml-repair/tests/doc-info.test.ts`):

- `reads the Info of a docx, an xlsx and a pptx`
- `a package without properties reads as empty`
- `writing the Info a package holds returns the same bytes`
- `a changed field rewrites only core.xml or app.xml`
- `an emptied field removes its element`
- `a package without core.xml or app.xml gets them with relationships and content types`
- `values with markup characters are escaped and read back`
- `the written package passes the Office schema check`

Editors:

- `Info is the first section and shows the document's values` (Docs, artboard)
- `OK stores a changed Info and marks the document unsaved; Cancel stores nothing` (Docs, Sheets, artboard)
- `Design shows the common fields, Slides also Office's three` (artboard)
- `authors are added, given a role and removed` (`packages/ui/tests/doc-info-fields.test.ts`)
- `keywords split at ; or , and language at commas or spaces`
  (`packages/ui/tests/doc-info-fields.test.ts`)
- `a malformed language or license shows an error and keeps the value it opened with`
  (`packages/ui/tests/doc-info-fields.test.ts`)
- `File lists Document properties and opens the Info dialog` (Sheets)
- `a save writes the chosen Info and leaves an unchanged file as it was` (Docs, Sheets)
- `a deck's Info is read from PowerPoint and written back` (`packages/pptx-artboard`)
- `a .glad with info writes it and reads it back` (`packages/artboard`)
- `a .glad with an empty info writes none` (`packages/artboard`)
- `a .glad of minor 0 has its author, keywords and comments moved` (`packages/artboard`)
- `info with a field minor 0 lacked makes the file minor 1` (`packages/artboard`)
- `a workbook's company survives the gladsheet round trip` (`packages/gladsheet`)
- `Edit… opens Document properties in the tab` (`apps/web/tests/components/hidden-data-dialog.test.ts`)

CLI (`packages/cli/tests/doc-info.test.ts`): `read reports the Info of docx, xlsx, pptx and
.glad`, `setDocumentInfo writes the Info and leaves the other fields`, `a .gladdoc and a .gladsheet keep the Info setDocumentInfo writes`.

E2E (`e2e/web/document-info.spec.ts`, Chromium): `Docs keeps edited Info through save and
reopen`, `Sheets keeps edited Info through save and reopen`, `Slides keeps edited Info through
save and reopen`, `Inspect document's Edit opens Document properties`.
