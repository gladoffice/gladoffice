<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs: reference-manager citations

Owner decision, 2026-11-26 (Alpha): Word documents whose citations come from a reference
manager's Word plugin open, look right, can be edited and save back without breaking the
plugin's data. GladOffice does not run the plugins: it does not insert or refresh their
citations or bibliography and does not read their libraries. Beta adds BibTeX, RIS and CSL
import and CSL styles. Word's own citations (`CITATION` fields and the `b:Sources` part)
are a separate feature (docs-references-ui.md).

## The fields

Each plugin keeps a citation, and its bibliography, as a Word complex field: begin
character, field code, separate character, the result Word shows, end character. The field
code is the plugin's data; the result is formatted text the plugin wrote.

| Plugin   | Citation                                                                                             | Bibliography                                   | Other data                             |
| -------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------- |
| Zotero   | `ADDIN ZOTERO_ITEM CSL_CITATION {json}`                                                              | `ADDIN ZOTERO_BIBL {json} CSL_BIBLIOGRAPHY`    | `ZOTERO_PREF_n` in docProps/custom.xml |
| EndNote  | `ADDIN EN.CITE`, its record in a nested `ADDIN EN.CITE.DATA` field (base64 in `w:fldData`) or inline | `ADDIN EN.REFLIST`                             | `_ENREF_n` bookmarks and links         |
| Mendeley | `ADDIN CSL_CITATION {json}`                                                                          | `ADDIN Mendeley Bibliography CSL_BIBLIOGRAPHY` | custom properties                      |
| Citavi   | `ADDIN CitaviPlaceholder{base64}`                                                                    | `ADDIN CITAVI…`                                |                                        |

Papers (`ADDIN PAPERS2_…`) and RefWorks (`ADDIN RW.CITE…`) fields are recognised the same
way. A long code is often split over many `w:instrText` runs; the bibliography's result
usually spans paragraphs. The engine's pattern is `PLUGIN_CITATION_FIELD_RE`
(`packages/docx-engine/src/glad/citation-fields.ts`).

## What GladOffice does

- **Open.** A citation shows its cached result as ordinary text in its paragraph, with
  the field hover shading; a bibliography shows its paragraphs. The paragraph stays
  editable: its other text, the citation's and the bibliography's. That holds whatever the
  plugin, however many runs the code is split over, and with nested code fields. A
  citation in a table cell shows the same way; one in a footnote or endnote shows as the
  note's text.
- **Notes.** A note is edited as text (docs-references-ui.md); its save patches the text
  of the note's own paragraphs, so a citation's code in the note stays as it was. That
  holds when the edit adds, removes or splits paragraphs too: the new paragraph texts are
  matched to the old ones in order, a paragraph whose text is unchanged keeps its XML, a
  changed one is patched in place (its fields and formatting stay), and only a paragraph
  with no old counterpart is written as plain text. The note's first paragraph (the one
  with the note's number mark) is always the old first paragraph, patched.
- **Save, nothing edited.** The parts keep their bytes, as for any unedited block
  (docs-source-roundtrip.md).
- **Save after an edit.** A regenerated paragraph writes each citation's code exactly as
  it was read: the runs from the begin character through the separate character,
  `w:fldData`, nested fields and the split of `w:instrText` included (`Run.fldCodeXml`; the
  editor's `instrField` mark carries it as `code`). Only the result is written from the
  editor's text. Links in the result (EndNote's `_ENREF_n`) and the bookmarks they point
  to are kept. docProps/custom.xml (`ZOTERO_PREF_n` and the others) is never rewritten.
- **Typing inside a citation** keeps the field and changes only its result, as in Word.
  The plugin writes its own result again on its next refresh, so such an edit is
  temporary; the plugin's data does not change. Typing at a citation's edge gives plain
  text outside the field. Deleting the whole result removes the field, as deleting a
  selected field does in Word. A citation copied and pasted inside the editor keeps its
  code (the plugins treat it as a second citation of the same source).
- **An empty result** (a blank line inside a bibliography) shows as one space, so the
  field keeps a place in the text; it is saved as one space once its paragraph is edited.
- **`.gladdoc`.** A citation's code is part of its paragraph's canonical XML and goes
  there and back unchanged (gladdoc.md). The XML reader applies the XML end-of-line rule:
  a literal CR LF in the source is a line feed, as for every XML reader, so the base64
  in `w:fldData` that Word writes with CR LF line ends comes back as the same text.
- **CLI and MCP.** `docs read --fields` lists every citation with its instruction and
  result; `docs apply` edits keep every code, as in the app. `docs check` reports
  `plugin_citations` (info) once for a document with plugin citations: how many and from
  which plugins, and that the plugin refreshes them in Word.

A paragraph whose citation code cannot be read (a field whose separate character is
missing) stays a protected block that keeps its bytes, as any field paragraph GladOffice
cannot edit. A bibliography that spans paragraphs is one editable field only when each of
its paragraphs is a plain text paragraph; when one of them also holds a picture, a text
box, an object, an equation or a section break (EndNote's list ending at the start of the
next caption), the paragraphs with its begin and end stay protected and keep their bytes,
and the entries between them are ordinary editable paragraphs inside the field's result.

## Acceptance

- `apps/docs/tests/citation-fields.test.ts` (fixture: `citationFixtureDocx()` in
  `tools/corpus/citation-fields.mjs`, with a Zotero citation and bibliography, an EndNote
  citation with `EN.CITE.DATA` and its `EN.REFLIST`, a citation split over 60
  `w:instrText` runs and two `ZOTERO_PREF_n` properties):
  - `every citation opens as editable text showing its cached result`
  - `a save without edits keeps every field code, result and plugin property`
  - `typing beside a citation in its paragraph keeps every field code`
  - `typing inside a citation keeps its field code and changes only its result`
  - `a citation without a separate character stays a protected block`
  - `a bibliography ending in a paragraph with a picture saves unchanged`
  - `an EndNote citation keeps its link to the reference list`
  - `a citation copied and pasted inside the editor keeps its code` (copied through the
    editor's clipboard serializer and pasted with `pasteHTML` and the app's paste cleanup)
  - `Mendeley and Citavi citations open as their result and keep every code through edits` (the same
    fixture with `citationFixtureDocx({ allPlugins: true })`: a Mendeley citation and bibliography,
    a Citavi citation and Mendeley's document properties added)
- `packages/docx-engine/tests/citation-notes.test.ts`: `editing the text of a note with a citation keeps its field code`,
  `adding a paragraph to a note keeps its citations byte for byte`,
  `deleting a paragraph of a note keeps its citations byte for byte`,
  `splitting a note paragraph after a citation keeps the citation`
- `packages/cli/tests/docs-citations.test.ts`: `a note whose paragraph count changes keeps its citations through docx and .gladdoc`
- `packages/gladformat/tests/gladformat.test.ts`: `a literal CR LF in text and attributes reads as XML end-of-line handling says`
- `packages/cli/tests/docs-citations.test.ts`:
  - `docs read lists plugin citations and docs apply keeps their codes`
  - `docs check reports plugin citations once`
- E2E, `e2e/web/docs-citations.spec.ts` (Chromium first; the fixture with all four plugins):
  `Zotero, EndNote, Mendeley and Citavi citations open, stay editable and save back with their codes`:
  the results show as text without a field code; a save with no edit gives the same bytes; typing
  beside every citation and inside the Zotero (also the split one), Mendeley and Citavi results
  keeps every field code and plugin property and changes only the typed results; the saved file
  reopens with the typed text. `a citation copied and pasted inside Docs keeps its code`: keyboard
  Copy of the Zotero citation's line and Paste at the end of another paragraph; the save has one
  more field with the Zotero citation's code and result.
- Opt-in sweep over real files: `citation corpus keeps every plugin field`
  (`packages/cli/tests/citation-corpus.test.ts`, run with `CORPUS_DIRS`): for each file
  with a citation, (a) every result is shown, (b) an unedited save, (c) the `.gladdoc`
  round trip and `docs read`/`docs apply`, (d) typing beside a citation and (e) typing
  inside one keep every code, result and plugin property, the edited result aside.
