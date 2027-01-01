<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs source-format entry points

This work remains provisional while production 6b acceptance is environment-blocked.
Filename extensions select docx/docm/dotx/dotm, txt, md/markdown or html/htm,
case-insensitively. MIME metadata follows the extension. Conflicting OOXML main
content types are rejected. Opening checks only `[Content_Types].xml` and, when it has
no `Override` for `/word/document.xml`, `_rels/.rels` (each read verifies the whole
archive). Both are UTF-8 with or without a byte-order mark. The main part is
`/word/document.xml` when it has an `Override`, else the `officeDocument` relationship's
target (`/word/document.xml` without one; `.` and `..` resolve against the package root),
typed by its `Override`, else by the `Default` for its extension. A type of another
family (or of a workbook) is a mismatch; a generic `application/xml` or no type is
accepted. A manifest that does not parse to a well-formed `Types` root is an invalid
package. Known limit: Save as type into another Word family still needs the `Override`
for `/word/document.xml`, so such a package (which opens) refuses a template or
macro-enabled save with `appDocsInvalidPackage`; Save as `.docx` and the other formats
work. The editor
parses the body once, in its parse worker. The editor mounts at once and is usable
(menus, Preferences) while the body parses. Until the initial file has settled it
offers nothing to save: a save or capture answers "not ready"
(`EditorNotReadyError`, which the shell words in the user's language), and nothing
marks the tab dirty. A body that cannot be read (or a document too large to open) is
an open failure, with the message `appDocsInvalidPackage` (or `appDocTooLargeBlocks`).
Code that did not arrive while the file opens is not the file's fault: the failure keeps
the browser's own message, which the shell turns into its connection text (quality.md)
(`code that does not arrive while a file opens fails the open with the browser's own
message, before the mount returns` and `… after the mount returns`,
`apps/docs/tests/open-code-missing.test.ts`).
A failure before the mount returns rejects the mount; a later one releases the editor
and reports the message through `EditorContext.onOpenFailed`. Either way the shell
shows the tab's failure panel (shell.md, Opening). The editor never falls back to a
blank document bound to the file, so nothing can save over the original. Format,
package and converter errors reach the shell in the UI language. Macros are opaque preserved parts, never executed.
Templates retain their identity on open/save/recovery. Explicit copies get new IDs.
Clean saves are exact; edited archives use the existing engine and retain macro
payloads, relationships, main content types and unrelated parts.

Save As offers a "Save as type" choice, as Word does (shell.md, Files). The editor
lists its formats (`EditorHandle.saveFormats`): docx, docm, dotx and dotm always;
doc, odt and rtf only while the converter can write them; txt, md and html. The
shell asks for the type before serialization and passes it in the capture request
(`save({ format })`); Docs encodes in that format and names the file with its
extension. Choosing the current format is the same-format Save As above.

- OOXML to OOXML rewrites the main content type. Macros are kept, as data, only by
  docm and dotm; saving a document with macros as docx or dotx removes the VBA parts
  and their relationships, and the chooser says so before saving (Word's warning).
  A package without document relationships has no VBA project and converts as is.
  The converter and text types (doc, odt, rtf, txt, md, html) drop the macros too: their
  own notice is followed by the macros caution (`SaveFormat.macros`; conversions.md, 11).
  `.gladdoc` keeps them ([gladdoc.md](gladdoc.md), Macros).
- txt, md and html are lossy: the chooser says so before saving, and the details
  (unsupported marks, nodes, merged cells, images) appear as format conversion notes
  after saving, each loss once and in plain words, never as a code (`format-notes.ts`;
  `conversion notes tell each loss once, in plain words`, `apps/docs/tests/format-notes.test.ts`).
  Unlike a same-format text session, a cross-format conversion never
  refuses: what a format cannot hold is dropped or reduced to its text, never
  silently. Every picture with its bytes in the document (a `data:` image) is kept as a
  Markdown image, and so as an `<img>` in html: block pictures, pictures inline in a line
  of text and pictures in table cells (until 2026-11-12 the inline and cell pictures were
  dropped as unsupported nodes). Markdown reuses the native session exporter; html is that Markdown as a
  standalone semantic page; txt is the text of each block (table cells separated by
  tabs), UTF-8, without tracked deletions.
- doc, odt and rtf go through the converter from the current DOCX.
- gladdoc (always listed, full fidelity) is encoded from the current DOCX by the
  `@gladoffice/gladdoc` codec, loaded on demand ([gladdoc.md](gladdoc.md)).

Capture requests without a format, and every background capture, use the current
source format. A save acknowledgement whose extension is not the session's format is
ignored, so encoded bytes are never relabeled.

**A lossy Save As writes a copy** (owner decision, 2026-11-13; [shell.md](shell.md),
Save as type). txt, md and html cannot hold the whole document, so from a document in
another format they are export formats (`SaveFormat.export`): Save As in one writes the
copy, and the tab keeps its file, name, format, unsaved state, undo history and AI
conversation, with headers, comments and everything else the text format dropped; a
later Save writes the tab's own format. A never-saved document stays unsaved and
untitled. A file opened as Markdown, text or HTML still saves in place on Save, and
its own format is not an export format. Acceptance
(`apps/docs/tests/docs-save-as.test.ts`): `the text types are copies unless they are
the document's own format`; browser (`e2e/web/docs-save-as-formats.spec.ts`): `a docx
with a header and a comment saved as Markdown keeps its tab, header and comment`.

The full-fidelity formats (docx, docm, dotx, dotm, and doc, odt and rtf through the
converter, which keep headers, comments, notes and tables) also write a copy, and the
tab keeps its own file (owner decision, 2026-12-05; shell.md, Save as type). Only a tab
with no file of its own yet (a new document, one from a template) switches: after a
successful Save As in one the shell reopens the tab on the saved file in the same
place: the tab now edits the new file, shows exactly what that format holds, and later
saves write that format. Undo history and the tab's AI conversation do not survive this
reopen (a same-format Save As keeps both). If the document changed while saving, the
tab is not reopened and its next save asks where.

A cross-format Save As reports its format conversion notes (macros removed, lossy text
formats, converter warnings) as shell notices, since a reopen would close the editor's
own status line. The capture carries them: `EditorCapture.notices` holds
the notes, already in the user's language, for the shell to show as a notice once
the file is written. Same-format captures and recovery captures carry none.

Markdown reuses its existing native session and shared converter. Plain text uses
the same guarded session with literal paragraphs, preserving UTF-8/UTF-16, BOM,
line endings, empty lines and Markdown-looking punctuation. Unrepresentable edits
fail with diagnostics and no replacement bytes. HTML reuses shared HTML/Markdown
conversion for its semantic subset, with explicit normalization and styling/media
warnings. Input is parsed inertly; scripts and remote resources never execute or
load. Clean HTML remains exact. Edited output is standalone semantic HTML, not a
pixel-faithful page reproduction. Unsupported content must never disappear silently.

The page's title, language and direction, its body's `id`, its anchors (`id`, `<a name>`) and its pictures'
`width` and `height` have no place in Markdown. They are kept beside the document and put back
on save. The blocks of the page as opened and as saved are aligned in order: equal words pair,
and between two pairs the blocks left over pair one to one when they are as many. An anchor goes
to the partner of its block (the next block, for the anchor of a section or one between
paragraphs), a size to a partner with the same address. An anchor whose block has no partner is
named in the save's notes (`html-anchor-removed`), never moved elsewhere. Subscripts, superscripts and the terms of a definition list
become plain text; the notes name them as the page opens.

A page opened in the editor shows what the page hides too: an edited page saved in place would
lose it otherwise. Only a hidden editor that converts the file (`EditorContext.conversion`; Batch
convert, conversions.md 10.3) leaves out what the page's own markup hides, with no note, as the
source file keeps it: an element with `display: none` in its `style`, one with `hidden` (unless its
`style` gives it another `display`, or it is `until-found`, which a browser reveals to a search),
`<template>` and `<noscript>`. The page's style sheets are not read: what only a class hides stays,
and an inline `display: none` that a style sheet overrides with `!important` is left out. A `body`
hidden whole keeps its words: it waits for a script.

Capturing bytes does not acknowledge saving. Matching exact-byte receipts adopt a
baseline; cancellation leaves it alone, later edits remain dirty. Superseded opens,
source changes, disposal and aborted conversion cannot publish output. Recovery
retains the source extension. Source/visual editor choice remains shell-owned;
Code & Text remains available and is not silently displaced.

The doc/odt/rtf consumer requires an injected converter, cancellation signal and
explicit diagnostics. Without it these formats fail explicitly. Import validates
DOCX; export validates the requested family. No second LibreOffice or RTF engine
is created. The production converter is the `@gladoffice/office-convert` package
(`canConvert`, `available`, `convert(bytes, from, to, { signal, onProgress })`,
`ConverterUnavailableError` with reason `not-deployed` or `not-isolated`); both reasons
show the same unavailable message, while a `ConvertRefusedError` (not downloaded yet, or a
password on the file) says its own reason (architecture.md, The converter). Save as type offers doc, odt and rtf only when
`available('docx', format)` resolved true at mount (module deployed, page cross-origin
isolated, runner set); until the modules are hosted it is false. The editor reports itself mounted (when the shell reads the list) only after that probe has answered, or after 5 s at most, so a slow manifest read never leaves the formats out. While converting, the editor shows the phase (downloading the
converter with its percentage, starting it, converting) with a Cancel button; both
follow a live language switch, also while a file is still opening. Cancelling,
closing the tab or replacing the document discards a late result. While a
file opens, the editor tells the shell (`EditorContext.onOpeningProgress`) so the
shell's loading screen does not cover that progress and its Cancel (shell.md,
Opening); a cancelled opening leaves the tab's failure panel with "The document
conversion was cancelled." and Try again. Each
progress report also restarts the shell's capture timeout, so a slow first download
of the converter never fails a save while it is still moving. An unavailable converter
shows "This format needs the document converter, which is not available in this
build." in the user's language: on open in the tab's failure panel, on save as the
save failure. Runtime, deployment, fidelity corpus and licensing of the converter
remain with its package.

**OpenDocument text.** Word has no hidden sections or paragraphs, and LibreOffice writes theirs
to `.docx` as text to read. The converter package therefore turns the text of a section that is
hidden (`text:display="none"`, or a condition that held when the file was saved) and of a hidden
paragraph into hidden text before it converts an `.odt`, in the body as in headers and footers,
for every caller: Docs does not show it, and a save writes hidden text back. What the author hid
never shows: a picture, shape, box, comment or tracked deletion there cannot be hidden in Word,
so it is left out of the converted copy and named (`odt-hidden-object-left-out`); the first Save
is a Save As, so the opened file keeps it. The section itself goes and is named
(`odt-hidden-section`): the notes say that content was simplified, never that hidden text may
show. If the file cannot be checked, they do say so (`odt-hidden-text-may-show`).

What else the way through Word loses is named too, by its own name or, without one, by its
kind (never by its words, which may be hidden ones), in the format notes
the editor shows as the file opens: section conditions, variables, conditional text,
placeholders, reference marks, scripts, the source of a bibliography entry, table formulas and
linked frames (`ConvertResult.notes`, codes `odt-*`). A file with such a loss is not saved over
at once: its first Save is a Save As with the converter caution, which Save as type shows for a
doc, odt or rtf file's own type as for the others. An AI's save asks only where.

Acceptance criteria:

- `Docs formats resolve source extensions and MIME types without guessing unknown files`
- `Docs OOXML families preserve main content types and macro parts after editing`
- `Docs formats reject mismatched OOXML main content types`
- `Docs formats validate a Word family from its content types without parsing the body`
- `Docs formats accept a byte-order mark and a main part named only by the package relationships`
- `Docs formats type a main part without an Override by the Default for its extension`
- `Docs formats refuse a content-types part that is not a Types manifest`
- `Docs formats read only the content types when the main part has its usual Override`
- `a Word file whose body cannot be read shows the open failure and never saves over the original`
- `late body failure becomes the shell failure panel and never saves`
- `a Word file whose body fails while opening shows Try again and never saves` (E2E)
- `Docs saves a package without document relationships as a template`
- `Docs text sessions preserve literal text, encoding, empty lines and edited reopen`
- `Docs text sessions refuse unrepresentable edits without replacement bytes`
- `Docs HTML sessions preserve clean bytes and report semantic conversion limits`
- `Docs HTML sessions keep what the page hides through an edit and its save`
- `a conversion of an HTML page leaves out what the page hides`
- `Docs browser entry leaves out what an HTML page hides only for a conversion`
- `Docs HTML sessions keep the title, language, anchors and picture sizes of an edited page`
- `Docs HTML anchors stay with their block when blocks before them go or its words change`
- `Docs HTML anchors of a list item, a wrapper and a picture stay on their own`
- `Docs browser entry preserves source-format identity through save and copies`
- `Docs legacy converter consumer refuses unavailable, invalid and aborted output`
- `Docs legacy converter consumer retains diagnostics and guards source identity`
- `Docs save formats list OOXML, text and converter formats with their notices`
- `Docs encodes OOXML targets by content type and drops macros only for docx and dotx`
- `Docs save formats add the macros caution to the converter and text types of a document with macros`
- `Docs encodes txt, md and html targets from a rich document without refusing`
- `Docs browser entry saves in a chosen format and ignores a relabeled acknowledgement`
- `Docs Save As in another format returns its conversion notes with the capture`
- `Docs office converter adapter maps directions, progress and cancellation`
- `Docs office converter adapter reports an unavailable converter in the user's language`
- `Docs browser entry shows converter progress and cancels an opening conversion`
- `Docs converter progress follows a live language switch while a file opens`
- `Docs browser entry tells the shell while an opening conversion shows its progress`
- `Docs office converter adapter is ready once it knows which formats it writes`
- `Docs browser entry lists its save formats only once the converter has answered`
- `Docs browser entry reports conversion progress to the saving shell`
- `Docs browser entry reports an unavailable converter when opening odt, rtf and doc`
- `the text of a hidden section and of a hidden paragraph stays hidden`
- `a hidden section and paragraph of a header stay hidden and are named`
- `a hidden paragraph in a frame or a note hides only itself`
- `what cannot be hidden is left out and named, never shown`
- `lists the visible words of a heading, and none whose words are all hidden`
- `what a conversion cannot carry is named`
- `a first Save whose own type goes through the converter says so before it asks where`
- `an .odt with a hidden section keeps its text hidden through an edit and a save` (E2E)

## Shell format routing

The shared registry routes docm, dotx, dotm, doc, odt and rtf extensions and their
standard MIME types (including `text/rtf`) to Docs alongside docx. The file picker,
the PWA file handlers and the desktop associations include them. Plain text,
Markdown and HTML keep the existing Code default; Markdown offers Docs as the
explicit visual choice, and a Docs tab whose Save As produced a txt, md or html file
stays a Docs tab (also after a reload). Save As lists doc, odt and rtf only while the
converter can write them. Apple Pages (`pages`) opens through the converter as a new docx
copy and is never written ([viewers.md](viewers.md), More formats).

Saving an already-serialized Word family, doc, odt or rtf file to a picked name with
another extension is rejected before createWritable. A Save As with a chosen format
restricts the picker to that format's extensions and rejects any other picked
extension before writing. Renaming bytes is not format conversion. Matching
extensions are case-insensitive.

Desktop launch argument filtering and declared file associations include all Docs
formats. Native routing tests verify upper-case extensions and existing files;
installing associations on each operating system remains platform QA.

Acceptance (shell and platform):

- `Save As with a chosen format restricts the picker and rejects another extension before writing`
- `the save format chooser preselects the current format by extension`
- `asks for a type only on Save As with more than one format`
- `a cross-format Save As writes a copy and the tab keeps its own file`
- `a never-saved document's cross-format Save As reopens the tab on the saved file`
- `doc, odt and rtf open in Docs`

Unit: `Docs Save As Markdown and Web Page keep pictures inline in a line and in table cells`
(`apps/docs/tests/docs-save-as.test.ts`). Browser (`e2e/web/docs-picture-exports.spec.ts`):
`Docs Save As Markdown keeps every picture and opens with all of them`, `Docs Save As Web
Page keeps every picture and opens with all of them`.

Browser acceptance (`e2e/web/docs-save-as-formats.spec.ts`):

- `docx saves as md, txt and html with the right content and keeps its tab`
- `a docx with a header and a comment saved as Markdown keeps its tab, header and comment`
- `docx saves as dotx with the template content type and keeps its tab`
- `the Save as type chooser cancels cleanly and names what a format loses`
- `rtf and odt show the unavailable converter message cleanly` (only where the converter
  is not available; with it, the chooser test also expects doc, odt and rtf)

Browser acceptance with the converter (`e2e/web/docs-converter.spec.ts`, only on a build
made with `GLADOFFICE_CONVERT_DIR`; Chromium, Firefox and WebKit):

- `Save as type lists doc, odt and rtf when the converter is present` (with the
  converter's manifest answering 2 s late)
- `docx saves as doc through the converter and the copy opens with its text`, and the same
  for odt and rtf: the saved bytes are an OLE file, an ODF zip whose `mimetype` is
  `application/vnd.oasis.opendocument.text`, or start with `{\rtf`; the tab keeps its
  docx and a fresh open of the copy shows the text
- `a doc file opens, edits and saves as doc`, and the same for odt: Save keeps the
  file's format and the saved file holds the original text and the edit
- `a doc file edited and saved reopens with its text`, and the same for odt
- `opening through the converter shows its progress and cancels to a tab that retries`:
  the progress is in front of the user (in the dark theme too), Cancel leaves the
  failure panel, and Try again opens the file

The converter carries one text font (Liberation Sans Regular) besides OpenSymbol. With
OpenSymbol alone it became LibreOffice's default font, and a document exported to Word 97
a second time (doc → docx → doc) had its text font marked as a symbol font: converted
back, the text arrived as `w:sym` characters, shown as empty paragraphs.
`a doc file edited and saved reopens with its text` covers it.
