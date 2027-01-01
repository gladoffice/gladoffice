<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs paragraph direction control acceptance

DOCS-071's Home Paragraph controls retain their existing translated accessible
names and Screen Tip labels after the Svelte migration. A mixed-direction
selection exposes both controls even with English chrome. Activating either
control sets every selected paragraph to its requested direction, preserves its
text and selection, and can be undone in one step back to the original document.

Acceptance criterion:

- `Svelte direction buttons expose translated labels and tips and apply undoable LTR and RTL`

`apps/docs/tests/direction.test.ts` mounts the production Svelte Paragraph group
with a real editor, following the existing Paragraph component harness. It checks
the rendered DOM and resulting editor state. The retired React Ribbon source is
not an assertion target; no production UI or translation changes are needed.

## Runs by script

Word orders a run without `w:rtl` as one left-to-right item, in a `w:bidi` paragraph too
(`paraContentSpec` in `packages/docs-core/src/editor/extensions/block-attrs.ts`), so a paragraph
with `w:bidi` alone shows a Hebrew or Arabic sentence with a Latin word in the wrong order. New
text is therefore marked as Word marks it while it is typed:

- `runSides` (`packages/docx-engine/src/glad/run-sides.ts`) is the one rule. Letters go by their
  script; spaces, signs and digits between two pieces of the other side go with them, and else
  with the paragraph; a pair of brackets goes as a whole; a number on a Latin word (`iPhone 15`,
  `5kg`) goes with the word. A paragraph without a right-to-left letter has no `w:rtl`.
- `AutoDirectionExtension` (`packages/docs-core/src/editor/direction.ts`) applies it to every
  piece of text put into the body, a header, a footer or a text box: typed, pasted, or written
  by the assistant, `create_docx` and `docs_apply`. It is part of the edit, for Undo and for
  Track Changes. A header or footer written as plain text (`applyHfText`) and a note
  (`noteEntryXml`) take the same rule where their runs are made.
- A block put in as a whole that begins with a right-to-left letter gets `w:bidi`.
- The runs of an opened file stay as they are. Only new text, and the spaces and signs beside
  it up to the next letter, are marked, also in a run with `<w:rtl w:val="0"/>`, as the mark
  says where the page shows them. A field beside it keeps its result:
  `a field beside typed text keeps its result as it was`. Text typed inside a result marks the
  whole of it, as it stays one run: `text typed inside a field is marked with its whole result`.
- A right-to-left run reads the complex-script half of a format (`w:bCs`, `w:iCs`, `w:szCs`), so
  the headings of a new document are bold in both halves.
- Documents kept as Markdown or plain text hold no runs, so nothing is marked in them. Saved as
  Word (`withSides`), each paragraph gets the direction the page shows. A plain text line follows
  its first strong letter. Right-to-left paragraphs get `w:bidi` and runs are marked as in
  a Markdown file the CLI or Code & Text converts (`packages/markdown-docx/src/docx.ts`). Only text
  is cut at a change of side; a field or an equation goes whole into one run:
  `an equation in right-to-left text is written once`.
- Text typed in a caption or a line of a table of contents, which the page shows by its field, is
  marked where it is written (`packages/docx-engine/src/glad/field-text.ts`).

The rule rests on UAX #9, on `w:rtl` in ISO/IEC 29500-1, 17.3.2.30, and on the Word probe of
2026-09-16 noted at `paraContentSpec`. Not proven in Word: that it cuts the runs at the same
spaces and signs when the same sentence is typed there. Only the order on the line is meant to be
the same.

Acceptance (`packages/docs-core/tests/run-sides.test.ts`, `packages/docx-engine/tests/run-sides.test.ts`):

- `typed right-to-left text is marked by script and opens again as it was typed`
- `is marked in a list item, a heading and a table cell, and the next paragraph too`
- `goes back in one Undo with the typing`
- `an assistant block and a pasted one are marked, and w:bidi is written`
- `an opened file's runs stay as they are but where text is typed`
- `new text is left alone while an input method composes, and marked after it`
- `a header typed in and one a tool wrote are marked and written`
- `a new note is written with its direction and its right-to-left runs`
- `plain text saved as Word reopens with the direction of each line`
- `right-to-left text of a Markdown file is saved as Word with its direction, and the file holds none`
  (`apps/docs/tests/markdown-files.test.ts`)
- `right-to-left text gets its direction in the Word document, each run by its script`
  (`packages/markdown-docx/tests/markdown-docx.test.ts`)
- `right-to-left text typed in a caption or a line of a table of contents is marked`
  (`packages/docx-engine/tests/glad/field-text-sides.test.ts`)

A table inserted from the ribbon in a right-to-left paragraph is a right-to-left table
(`w:bidiVisual`), drawn and saved: `a table inserted in a right-to-left paragraph has its first
column at the right` (`apps/docs/tests/table-trailing-paragraph.test.ts`). So is one the assistant or
the CLI writes after such a paragraph or table, including after saving and reopening:
`a table after a right-to-left paragraph begins at the right`
(`packages/docs-core/tests/run-sides.test.ts`). At the very start of the document the block that
stood there says: `a table that replaces a right-to-left paragraph at the start begins at the right`.
A drag on a column border of such a table moves the border under the pointer:
`a right-to-left table takes the border under the pointer, not the one beyond the cell`.
Its left edge follows the pointer and the right edge stays; a new table width ends AutoFit Window:
`the outer border of a right-to-left table moves its left edge, and the new width stays`. A nested
table is no target: `a nested table’s border drags no column of the outer table`.
Insert Left and Insert Right put the new column at the side seen on the page:
`left and right are the sides seen on the page, in a right-to-left table too`.
A table that is rewritten keeps its own side. Table Properties changes the side of an existing
table (docs-table-tabs-ui.md).
