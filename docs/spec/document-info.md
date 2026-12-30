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

| Field         | Word, Excel, PowerPoint (`docProps/`)                 | `.glad` (`document.json`) |
| ------------- | ----------------------------------------------------- | ------------------------- |
| `title`       | `core.xml` `dc:title`                                 | `info.title`              |
| `description` | `core.xml` `dc:description` (Office's "Comments")     | `info.description`        |
| `keywords`    | `core.xml` `cp:keywords`, joined with `"; "`          | `info.keywords`           |
| `authors`     | `core.xml` `dc:creator`, the names joined with `"; "` | `info.authors`            |
| `license`     | none                                                  | `info.license`            |
| `licenseText` | none                                                  | `info.licenseText`        |
| `source`      | none                                                  | `info.source`             |
| `language`    | `core.xml` `dc:language`, the primary language        | `info.language`           |
| `subject`     | `core.xml` `dc:subject`                               | `info.subject`            |
| `category`    | `core.xml` `cp:category`                              | `info.category`           |
| `company`     | `app.xml` `Company`                                   | `info.company`            |

A string is plain text, kept as typed (no trimming); an empty value is no value, and the Info
dialog takes a value of spaces only as none. Reading an
Office file splits `dc:creator` at `;` into authors (role `author`) and `cp:keywords` at `;`
or `,`. A field Office cannot hold (license, license text, source, the roles, the further
languages) is kept by `.glad`, `.gladdoc` and `.gladsheet` and is not written into a docx,
xlsx or pptx. Last modified by, dates, revision, statistics and custom properties are not
part of Info and are never changed by it.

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
  removed); a missing part is added with its package relationship and content type. The
  thumbnail and `app.xml`'s lists of titles and links go, as on every changed save
  (office-hidden-data.md, Every changed save). Every other part keeps its bytes, through the hidden-data package (`Pkg`) and the Office repair.
  Characters XML cannot hold (`unwritable`) are dropped from every value, and a CR is written
  as `&#13;`, so a CR LF reads back as it was written.

## Editors

- **Dialog.** The shared `DocumentPropertiesDialog` (`@gladoffice/ui`) with **Info** as the
  first section, before Fonts. Its rows are `DocInfoFields` (`@gladoffice/ui`), filled with
  the document's values, in this order:
  - **Title**, a text field.
  - **Authors**: one row per author, its name (a text field), its role (a list of the roles
    of Common metadata; a role this version does not name is listed as it is and kept) and
    **Remove**; **Add author** adds an empty row. A row without a name is not stored.
  - **Description**, a text area of three lines (Office's "Comments").
  - **Keywords**, one text field: what is typed is split at `;` or `,`, their
    full-width forms (U+FF1B, U+FF0C) or the ideographic comma (U+3001), and the keywords
    show joined with `"; "`.
  - **Language**, one text field of BCP 47 tags separated by commas or spaces, the primary
    first; they show joined with `", "`.
  - **License**, a text field for an SPDX expression; **License text**, a text area;
    **Source**, a text field.
  - For Docs, Sheets and Slides decks: **Subject**, **Category** and **Company**.
  - The PDF editor's Properties shows the rows a PDF can hold (`basic`): title, authors without
    roles, description (the PDF's Subject), keywords and one language, beside the PDF's own
    Application. OK writes only the fields that were edited (`PDF properties dialog edits
authors and the language and leaves the rest as it was`).

  A language tag or a license that is not well formed shows an error under its field
  (`role="alert"`), and OK keeps that field's value as the dialog opened with it. The same
  holds for a value over the limits of Common metadata, which the strict readers refuse:
  a license, a keyword or a language tag over 4,096 characters, or more than 100 keywords
  or language tags. Every other text field takes no more than its limit (`maxlength`), and
  Add author is disabled at 100 authors. Characters XML cannot hold (text pasted from a PDF
  often has U+0002) are dropped from every text the rows give back (`writableText`). OK stores
  the section when a value changed; Cancel and Escape store nothing. The field labels of
  Title, Keywords, Subject, Category and Company are the host's own; every other word (the
  new labels, the roles, Add author, Remove and the errors) is one shared dictionary,
  `packages/ui/src/doc-info-strings/` (English first; Dot translates the others). The fields
  are in the dialog's chunk, never in a first open.

- **Docs** (docx and variants, `.gladdoc`): Info is read from the opened file
  (`parsed.internal.originalBytes`). A change is stored in the session (`docInfo`, beside
  `fontEmbedding`): the document is unsaved, and it is not an undo step (as the font embedding
  setting, font-embedding.md 1). The save writes it after the Office repair and before font
  embedding; `.gladdoc` carries `docProps/` through its codec (Company included). A save or a
  Save As to `.gladdoc` (from a docx tab too) passes the session's Info to the codec whole,
  with the fields Word cannot hold (gladdoc.md, Docs editor, Info). When "Remove author and
  organization metadata from this file on save" is on, every save and Save As writes and
  passes that Info without its authors and company (`infoToSave`), so the scrub, which runs
  first, stands; a Save As in another format then encodes the scrubbed document, never the
  unchanged file's own bytes (`removesPersonalInfo`).
  A new Word document has both `docProps/` parts from the start, as Word writes them: the times it
  was made and changed, and GladOffice as the application; no author, company or title.
- **Sheets** (xlsx and variants, `.gladsheet`): File › **Document properties…**
  (`data-command="file.document-properties"`, the last row, after Print…) opens a dialog
  (`dialog.document-properties`) with the Info section only. Info is read from the
  workbook as opened; a change is kept by the bridge, marks the workbook unsaved (not an undo
  step) and is written by every package save after the Office repair. `.gladsheet` keeps
  `app.xml`'s `Company`, `Manager` and `HyperlinkBase` (the values a person types) as its
  `parts/docProps/app.xml`; the rest of `app.xml` stays derived and is not stored.
- **Slides** (pptx): a deck opened from PowerPoint reads its Info into the document (`info`);
  every PowerPoint save or export writes the document's `info`. A write onto the file the
  deck was opened from (Save, and Export › PowerPoint of such a deck) clears the Info the deck
  no longer has; a new PowerPoint file gets nothing when it has none.
- **Design, Website & App, Video, and decks kept as `.glad`:** `info` in `document.json`.
  The artboard's dialog shows the common fields for every kind and Office's three for a
  deck. An OK that changes Info is one undo step and marks the document unsaved.
- **`.glad` schema.** `info` is a field of `document.json` (docs/format/glad.md, Info),
  written only when one of its fields is not empty. It is read through `readMetadata`
  (`@gladoffice/gladformat/metadata`; `glad-info.ts`), tolerantly: a malformed `info` (not an
  object) is dropped, a value of the wrong shape or empty and a key that is not a field are
  dropped, a string is cut at its limit at a whole character. Office's three follow the same
  rule: one with a character XML cannot hold is dropped.
- **Exports.** A deck's PowerPoint export writes `core.xml` (Fields, above); a design's SVG
  export writes Dublin Core RDF in `<metadata>` (`dublinCoreMarkup`,
  `@gladoffice/gladformat/metadata-dc`; acceptance: `an SVG export carries the Info as Dublin
Core`, `packages/artboard/src/export/svg.test.ts`); a video's MP4
  export (WebCodecs) writes `©nam`, `©ART`, `©wrt`, `desc` and `cprt` (docs/format/README.md,
  In other formats; `packages/artboard/src/export/video/tags.ts`). Acceptance: `a video’s
Info becomes its MP4 tags` (`tags.test.ts`).
- **Inspect document.** In the shell's dialog (office-hidden-data.md, Editors), the "Document
  properties" row has **Edit…** (`data-command="dialog.hidden-data.edit-properties"`): it
  closes Inspect document and asks the tab's editor to open File › Document properties
  (`ShellToEditor` `document-properties`, `EditorHandle.documentProperties()`), Info first.

## Agents (CLI, MCP and the app)

Owner rule, 2026-12-03: everything a user can do, the in-app agent can do. Info is read and
set the same way by the app's agents (the AI panel, and the live tab of `live_connect`:
agent-rpc.md, agent-connector.md) and by the CLI and MCP.

- **One op.** `setDocumentInfo {title?, description?, keywords?, authors?, license?,
licenseText?, source?, language?, …}` is defined once, `@gladoffice/gladformat/metadata-op`
  (`infoOpEntry`, `infoOpError`, `patchInfo`), and is an op of every domain's shared
  catalog, so `guide <domain>` and the in-app `guide` print the same entry. Docs and Sheets
  run it through `@gladoffice/ooxml-repair/doc-info-op` (Office's three fields, alone in its
  call, stored through the host's `DocInfoAccess`, as the dialog's OK), and take it under its
  other casing `set_document_info` as every other catalog does (`isInfoOp`; acceptance:
  `apply_ops takes set_document_info, the op under its other casing`, `propose_operations
takes set_document_info, the op under its other casing`). The fields given
  are set (an empty string or list removes one), the others stay; `author` and `comments`
  are refused with the field's name (`authors`, `description`), a field the domain does not
  take with the reason, a malformed value with its path (a domain's own string too: Office's
  `subject`, `category` and `company` with a character XML cannot hold); a refused op
  changes nothing. A
  domain takes the fields its file can hold: Office's three (`subject`, `category`,
  `company`) in Docs, Sheets, Slides and Design; the common metadata only in SVG; the PDF
  and image fields below.
- **Read.** Each domain's read gives the Info, fields with a value only: `detail.info` of
  `docs read`, `sheet read`, `slides read`, `design read`, `pdf read` and `image read`, and
  `info` of `svg read` (and their MCP tools); in the app, the read below.
- **In the app** the op goes through the same path as the dialog's OK, so it is saved,
  marked unsaved and undone exactly as the user's own change:

| Domain                                                 | In-app op                                                    | Path (as the dialog's OK)                                                               | Read in the app                       |
| ------------------------------------------------------ | ------------------------------------------------------------ | --------------------------------------------------------------------------------------- | ------------------------------------- |
| Docs                                                   | `apply_ops` op `setDocumentInfo`, alone in its call          | the session's `docInfo` choice: unsaved, not an undo step                               | `get_document_context`'s `Info:` line |
| Sheets                                                 | `propose_operations` op `setDocumentInfo`, alone in its call | the bridge's `docInfo.choose`: unsaved, not an undo step                                | `get_workbook_context`'s `Info:` line |
| Design, Website & App, Video, decks (`.glad` and pptx) | `design_apply` op `setDocumentInfo` (group `document`)       | the document's `info`, in the batch's one undo step; unsaved                            | `design_read`'s `info`                |
| SVG                                                    | `svg_apply` op `setDocumentInfo` (group `document`)          | the model's `info`, in the batch's one step of the editor's history; unsaved            | `svg_read`'s `info`                   |
| Image                                                  | `image_apply` op `setDocumentInfo` (group `document`)        | the picture's `info`, in the batch's one undo step; unsaved                             | `image_read`'s `Info:` line           |
| PDF                                                    | `pdf_metadata_set`                                           | `runDocumentOp('properties')`, as Properties' OK: one history entry, ModDate left as is | `pdf_metadata_read`                   |

Docs and Sheets keep Info out of the document's history (Editors, above), so a run that
set it is not undone by the run's Undo; the dialog shows the new values and the next save
writes them. A design, a drawing and a picture undo it with the run's other changes.

- **On the command line** `docs apply`, `sheet apply` and `slides apply` write the fields
  into the file they save (`withInfoPatch`, after the Office repair). A `.gladdoc` or
  `.gladsheet` target takes the Info as set through its codec's `info` option, the one writer
  the app's save uses too (docs/format/gladdoc.md and gladsheet.md, Info): keywords stay a
  list, and roles, license, licenseText, source and every language are kept. `detail.info`
  is the Info the written file holds; on a `.docx`, `.xlsx` or `.pptx` the fields of the op
  it does not keep as set (license, licenseText, source, roles, further languages, keywords
  with a comma) are named in the warning `info_not_kept`, with the format that keeps them as
  its suggestion. `slides apply` writes PowerPoint only: it refuses an `--out` ending in
  `.glad` (`invalid_argument`), and its suggestion is to open the deck in GladOffice Slides,
  save it as `.glad` and set the fields there (`design apply` on the `.glad`). `design apply`, `svg
apply` and `image apply` run the op on the document like any other; `pdf apply` runs it on
  the open PDF and leaves ModDate as it was (the same batch on the same file gives the same
  bytes).
- **PDF** (the PDF prefix, agent-editors.md: `pdf_metadata_set`, group `document`): the
  Info dictionary and the catalog's `/Lang`. `title` ↔ `Title`; `authors` ↔ `Author`, the
  names joined with `"; "` (read: split at `;`, role `author`); `description` ↔ `Subject`;
  `keywords` ↔ `Keywords` joined with `"; "` (read: split at `;` or `,`); `language` ↔
  `/Lang`, the primary language only (an emptied language writes an empty `/Lang`, which
  reads as none: PDFium cannot remove the key); and the PDF's own `creator` ↔ `Creator` (the
  Properties dialog's Creator). `license`, `licenseText` and `source` are refused: the PDF
  editor writes no XMP. `pdf_metadata_read` gives these fields and, read-only, `producer`,
  `creationDate` and `modDate`. They are read as a tolerant reader reads common metadata, so a
  `/Lang` that is no BCP 47 tag (`en_US`) is no language and an over-long string is cut
  (`the Info reads only what the common metadata accepts`).
- **Image** (`setDocumentInfo` in `image_apply`, group `document`): `title`, `description`,
  `authors`, `license`, `licenseText` and `source`, the fields a PNG holds; `keywords` and
  `language` are refused (no PNG keyword holds them). A PNG save writes them as `iTXt`
  chunks (UTF-8, after `IHDR`): `Title` ← `title`, `Author` ← the names joined with `"; "`,
  `Description` ← `description`, `Copyright` ← `license`, else `licenseText`, `Source` ←
  `source`. Opening a PNG reads them back (`tEXt` and `zTXt` as ISO-8859-1, `iTXt` as UTF-8; the last chunk of a
  keyword that holds a text, read from the end so an earlier one is never decoded; a
  compressed text inflated to at most 256 KiB and all of a picture's to 2 MiB together; once
  that is spent no compressed text is inflated at all, the rest left unread; `Author` split
  at `;`; `Copyright` is `license` when it is an SPDX expression, else `licenseText`). A save
  replaces only the chunks of a keyword whose text changed; the chunks of an unchanged one (a
  compressed or a localized variant included) keep their bytes and place, and so do those of
  a keyword left unread (the budget, a damaged chunk, a text that gives no value such as
  `Author=;`, which leaves an earlier chunk's text to be read) unless the save sets it: a
  text never shown is never taken as cleared. A save that encodes the pixels again (the
  editor's dirty Save, `image apply` with a pixel op, `convert` to PNG) takes **every** text chunk (`tEXt`,
  `zTXt`, `iTXt`, Info or not, such as `Software`) from the PNG the picture was opened from
  (a PNG by its bytes, whatever its type says; the CLI reads the source once per run, and
  every attempt of a best-effort retry and the encoder use those same bytes; its encoder
  requires them), byte for byte, after `IHDR`, and then sets the Info as above. The source must
  be accounted for byte by byte: from the signature to `IEND` nothing but whole chunks (each
  declared length inside the file, a four-letter type), and nothing after `IEND`; a short
  chunk, a missing `IEND` or trailing bytes refuse the save as "damaged PNG structure", and a
  whole text chunk whose CRC is wrong as "damaged PNG text", naming it (the editor says
  `pngTextDamaged`), so a new file is never broken by, and never silently drops, an old chunk. `image apply` rewrites only the text chunks (every
  other byte kept, an animated PNG too) when the input and the output are PNG, at least one
  `setDocumentInfo` applied, no pixel op applied and no `--colors` was given; anything else
  is encoded in the output's format. A `.gladimage` keeps it as `info` in its `image.json`
  (gladimage.md). The other
  formats save without Info (no metadata writer); the info stays with the open picture, and
  `image apply` refuses the op for any output but a PNG or a `.gladimage` (image-editor.md,
  Formats, Info).
- **Queued edits.** A Docs run from the edit queue changes only its captured targets, so it
  refuses `setDocumentInfo`; a run stopped before the Info is stored stores none (Docs and
  Sheets check the run again right before storing, after the Info has loaded).
- **Audio.** `audio apply` takes the same `setDocumentInfo` with `album` and `date` in place of Office's
  subject, category and company: it sets a `.gladaudio`'s `meta`, and on a sound file the
  tags of the file it writes (docs/format/gladaudio.md, The project's tags). It is an op of
  the Audio editor's own catalogue (`packages/audio-core/src/ops-meta.ts`), so the in-app AI
  and a live tab set the tags the same way, as an undoable edit (docs/spec/audio.md, AI).
  `audio read` gives them as `detail.meta`. Info is edited only in a WAV or a FLAC whose tags
  read with certainty; any other sound file says why (`detail.infoLocked`) and refuses the op,
  in the editor, a live tab, the CLI and MCP alike. Info reaches a sound file only when the
  whole file is written: a save that changed only Info encodes the WAV or FLAC again with its
  own encoding's writer, never rewriting tags in an existing file (owner decision,
  2026-12-07); into the file itself it writes all the Info asked for or refuses
  (docs/spec/audio.md, Tags; CLI and MCP).

## Acceptance

Core (`packages/ooxml-repair/tests/doc-info.test.ts`):

- `reads the Info of a docx, an xlsx and a pptx`
- `a package without properties reads as empty`
- `writing the Info a package holds returns the same bytes`
- `a changed field rewrites only core.xml or app.xml`
- `an emptied field removes its element`
- `a package without core.xml or app.xml gets them with relationships and content types`
- `values with markup characters are escaped and read back`
- `characters XML cannot hold are dropped, and a CR is written as a reference`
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
- `values over the metadata limits show an error and keep the value they opened with`
  (`packages/ui/tests/doc-info-fields.test.ts`)
- `characters XML cannot hold are dropped from every text it gives back`
  (`packages/ui/tests/doc-info-fields.test.ts`)
- `a title or author name of spaces only is none` (`packages/ui/tests/doc-info-fields.test.ts`)
- `File lists Document properties and opens the Info dialog` (Sheets)
- `a save writes the chosen Info and leaves an unchanged file as it was` (Docs)
- `with Remove personal information on, a save writes no author or company back` (Docs,
  `apps/docs/tests/doc-info-save.test.ts`)
- `reads workbook properties from the engine's checked parts` (Sheets: read, then written by a save)
- `a deck's Info is read from PowerPoint and written back` (`packages/pptx-artboard`)
- `an untouched over-limit keyword list does not block a save of another Info edit`
  (`packages/gladdoc`)
- `a save onto the file clears the Info a deck no longer has` (`packages/artboard`)
- `a .glad with info writes it and reads it back` (`packages/artboard`)
- `a .glad with an empty info writes none` (`packages/artboard`)
- `a malformed info is dropped` (`packages/artboard`)
- `Office's three: a value XML cannot hold is dropped, a long one cut at a whole character`
  (`packages/artboard`)
- `names that are not Info fields are dropped, and a file with info stays minor 0` (`packages/artboard`)
- `a workbook's company survives the gladsheet round trip` (`packages/gladsheet`)
- `Edit… opens Document properties in the tab` (`apps/web/tests/components/hidden-data-dialog.test.ts`)

CLI (`packages/cli/tests/doc-info.test.ts`): `read reports the Info of docx, xlsx, pptx and
.glad`, `setDocumentInfo writes the Info and leaves the other fields`, `a .gladdoc and a .gladsheet keep the Info setDocumentInfo writes`,
`docs and sheet apply write the Info of a .gladdoc and a .gladsheet as given`, `apply on a
.docx, an .xlsx and a .pptx reports what Office does not keep`,
`every domain's catalog lists the shared Info op`; `pdf apply sets the Info and pdf read
reports it` (`pdf-info.test.ts`), `image apply sets the Info and a PNG keeps it through
image read`, `a plain conversion encodes the output’s format, and a rejected pixel op
leaves an Info-only rewrite` (`image-info.test.ts`).

Agents:

- `older names and misspellings are refused with the field to use`, `a patch sets the
fields given, removes the emptied ones and keeps the others`
  (`packages/gladformat/tests/metadata-op.test.ts`)
- `the agent's setDocumentInfo stores the Info as the dialog does and the context shows it`
  (Docs: `apps/docs/tests/agent-doc-info.test.ts`, with `a queued edit cannot set the Info,
and a stopped run stores none`; Sheets:
  `apps/sheets/tests/agent-doc-info.test.ts`, with `a run stopped while the Info loads
stores nothing`)
- `setDocumentInfo is one undo step and design_read shows the Info`
  (`packages/artboard/src/agent/surface-ops.test.ts`)
- `svg_apply setDocumentInfo is one history step and svg_read shows it`
  (`apps/svg/src/agent/surface.test.ts`)
- `image_apply setDocumentInfo is one undo step and image_read shows it`, `a PNG save
carries the Info and opening it reads it back`, `a zTXt is read, and a save keeps the
chunks of the fields that did not change`, `a PNG whose Info is only in zTXt chunks opens
with it`, `a picture's compressed text inflates to a bounded total, the last text of each
keyword read`, `a text that gives the Info no value is never read as none, so an edit of
another field keeps it`, `a save that encodes the pixels again carries every whole text
chunk and refuses a damaged one`, `a re-encode refuses a source whose chunks do not account for
every byte up to IEND` (`packages/image-editor`); `convert passes the source bytes to the PNG
encoder, so a PNG’s text is kept` (`packages/cli/tests/image-info.test.ts`)
- `pdf_metadata_set writes the Info through Properties' path and pdf_metadata_read gives it`
  (`apps/pdf/tests/app/`)

E2E (`e2e/web/document-info.spec.ts`, Chromium): `Docs keeps edited Info through save and
reopen`, `Sheets keeps edited Info through save and reopen`, `Slides keeps edited Info through
save and reopen`, `Inspect document's Edit opens Document properties`.
