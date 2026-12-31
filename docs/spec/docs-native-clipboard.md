<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs native clipboard acceptance

The native Svelte entry preserves the browser's trusted clipboard pipeline.
Copying a formatted document selection with the platform Copy shortcut and pasting
with the platform Paste shortcut retains supported formatting. Paste as plain
text inserts only text into an unformatted target. Even two quick pastes undo separately without
altering the copied source. Saving and reopening retains the resulting content.

Acceptance: `Docs native clipboard shortcuts paste formatted and plain text with undo`.
Unit test: `two quick pastes undo separately once the paste handler has loaded`.
The browser test uses actual keyboard Copy/Paste and observes trusted paste events;
it does not replace `navigator.clipboard` or synthesize a clipboard event. Existing
Paste Special tests separately control browser clipboard capability failures and
rich payload choices. The same native test runs in all three browser projects.

The native root keeps the Paste Options chip after an HTML Paste Special
transaction. Choosing Keep Text Only and then Keep Source Formatting reapplies
the captured clipboard payload without reading the clipboard again. Each change
has its own undo step: source formatting, plain text and the original document can
be restored in reverse order. Editor state updates must preserve the chip's
current paste session while the document's editor identity remains unchanged.

Acceptance: `Docs native Paste Special keeps paste options through text and source reapply with undo`.
This root test supplies clipboard payloads, mounts the real native document and
drives the Paste Special, Paste Options and Undo controls. It does not replace
paste or history commands.

Pasted HTML never supplies an inline equation's markup or OMML. A pasted
`span[data-inline-math]`, from the clipboard or from inline HTML in pasted Markdown,
keeps neither its `mathml` nor its `omml` attribute: the OMML saves verbatim into the
document XML, and the MathML would reach the page as live markup. An inline equation
always renders the MathML that the escaping OMML converter builds from its OMML, never
a stored markup string. Likewise a pasted `div[data-doc-protected]` never carries a
protected block's payload: only a copied picture rebuilds, from its image and size,
and the generated XML, revisions and document indexes keep their defaults.

An inline equation copied within GladOffice does come back, from GladOffice's own data
rather than the HTML: a copy tags each equation with a random token and keeps its
OMML, LaTeX and text in the tab's `sessionStorage` (shared by every editor frame of the
tab, written only by our code). A paste restores an equation only from a token of the
latest copy; any other token, or none, leaves it empty as above
(`packages/docs-core/src/editor/math-clipboard.ts`). A field (an `instrField` run: a
DATE, a Zotero or EndNote citation…) comes back the same way: its instruction, code and
other saved attributes are never read from pasted HTML, and a field copied within
GladOffice is restored from its token, so a pasted citation is a second citation of the
same source (docs-citation-fields.md). A field without a result, which is no text, comes back
by a token too (`data-marker-clip`); without a token of the latest copy it leaves nothing.

Acceptance:

- `Docs paste ignores inline equation markup carried by pasted HTML`
- `Docs Markdown paste ignores inline equation markup carried by inline HTML`
- `Docs inline equations render their MathML from the OMML, not a stored markup string`
- `Docs paste never takes a protected block payload from pasted HTML`
- `Docs copy and paste within GladOffice keeps inline equations`
- `a citation copied and pasted inside the editor keeps its code`
  (`apps/docs/tests/citation-fields.test.ts`)

**Own copies.** What a document cuts or copies comes back whole when it is pasted into the
same document: equations, text boxes, charts, tables of contents, tables with their widths
and borders, footnotes and endnotes, comments, bookmarks, fields, index entries, phonetic
guides, tracked changes. Accept All settles the changes in both copies of a nested table
on the page and in the saved file (`Accept All settles a pasted nested table on the page and after reopening`,
`apps/docs/tests/tracked-everywhere.test.ts`). The HTML still supplies none of it. The editor keeps the copied
slice in memory (`copies` in `math-clipboard.ts`, one per editor, never stored) and the
copied HTML carries only a random token, `data-docs-clip`. A paste puts the kept slice in
place of what the HTML parsed to when the token is the one of the editor's latest copy and
the text of both is the same. Any other token (forged, of an older copy, of the document
opened before, of another editor) gives nothing, and the HTML is read under the rules
above. A paste in another editor of the page, such as a header, leaves nothing to a later paste
in the body. Paste as plain text and Keep Text Only take the text only.

The HTML and plain text a copy gives to other programs leave out what is marked as deleted
(text, blocks and table rows) with its author; the kept slice still has it. A copy of deleted
text alone gives it as plain text. An insertion keeps its author's name in the HTML, from which
a paste in another document makes a tracked insertion.

A pasted block is a new block, with new revision ids. After a cut, notes, comments and
bookmarks keep their names, so a cut footnote or comment survives its paste. What the
document still holds when the paste arrives (after a copy, a second paste, or a cut that
Track Changes only marked) is not held twice; what the paste replaces is no longer held, unless
Track Changes keeps it:

- a footnote, endnote or comment (with its replies) is copied under a new id, as in Word; its
  body joins the list with its mark, and Undo and Redo take it out and back;
- a footnote, endnote or comment deleted since the copy is left out of the paste;
- a field (a cross-reference, a citation, a merge field…) is copied under a new id, so the copy
  beside the original stays a field of its own, and so does a piece cut out of a result
  (docs-source-roundtrip.md, Every field written once); what a drag drops likewise;
- a content control in a line of text, a check box too, is copied as a control of its own. One rule
  as a paste or drop lands (`withoutHeld`): a control it brings whose id, or binding when it has no
  id, also stands in what stays of the document loses both, wherever it lands; the original is
  not touched (Word keeps a copy bound and gives it a new id). So a control cut and pasted, or
  dragged, keeps them, and a part of one leaves them with the rest. Text deleted under Track Changes
  does not count as staying. The parts Enter makes of a control look bound until the save, which
  leaves the id and binding to the first with text (`writeDataBindings`). Controls the file itself
  holds twice stay as they are;
- text pasted into the control it was copied from is that control's text, and an item pasted
  inside its repeating section is one more item of it;
- a content control around a paragraph stays there, with its binding, when only the text is cut
  and pasted back or elsewhere. Cutting the paragraph itself takes the control along.
- a bookmark stays with the original. A bookmark
  whose paragraph is empty in the document, as its text alone was cut, is no original: the paste
  takes it off that line and keeps it around the pasted text, even within another paragraph.

A header, a footer, a copied note and a text box take the text of a control only. A comment over
several paragraphs is copied only with both its ends. A table pasted with the caret in another
table goes into that table's cells. The selection ends at the cell covering the bottom right corner,
even when it starts in a row above (`a pasted vertical merge at the bottom right stays selected and reopens merged`).
An opened table the document no longer holds when it is pasted
(a cut one) is the same table at a new place, so it keeps everything the file has in it, controls
around its cells' paragraphs and their ids included; not when it goes into another table or a list,
or comes out of a control over several blocks.

A protected block (equation, text box, chart, table of contents) remembers the opened block
it comes from (`copyOf`) and saves from that block's XML, with the changes made to it. When
the opened block is gone from the document, the pasted one takes its place, a chart's changed
data included. A pasted block stands outside a content control over several blocks, which
stays well formed around the blocks that stay. Moved instead (Alt+Shift+Up, a drag, the
`moveBlocks` op), a block stays in its control: every control, a nested one too, is saved from its
first block to its last in the order they now have, with what stands between them inside. Two
controls whose blocks were mixed are saved one inside the other. Pasted note marks are numbered
again in document order, which Track Changes does not record.

A copied chart names the original's data part while both show the same data. Once one of them
is changed, the save gives the copy a chart part, workbook, style and colours of its own
(`glad/chart-copy.ts` in the engine). Its pictures and a linked workbook stay shared.
Copying the relationships alone does not load the workbook editor.

Known limits:

- controls around whole paragraphs in the cells of a copied table stay with the original; the copy
  has their text;
- a copy made by dragging with Ctrl held shares the original's notes, comments and bookmarks;
- Enter under Track Changes inside a control around a whole paragraph saves it without its data
  binding; the text and the property's value are kept;
- under Track Changes, the text alone of a bound paragraph cut and pasted leaves the control, no
  longer bound, around the deleted text, and the property keeps its value;
- a pasted table is saved with its text, merged cells, column widths, borders (its cells', its own,
  or none where it has none) and column direction, but without its indent (`w:tblInd`): in a
  document of an older Word version the editor holds it shifted by the cell margin.

Acceptance (`packages/docs-core/tests/chart-copy.test.ts` for a copied chart's data,
`apps/docs/tests/own-copy-paste.test.ts` for the rest):

- `Docs cut and paste keeps a <kind>` for each kind above
- `Docs cut and paste keeps a bookmark when its text alone is cut`
- `Docs paste of cut text into other text takes its bookmark along, and Undo gives it back`
- `Docs paste of cut text back on its own line keeps its bookmark`
- `Docs cut and paste of a chart saves the data changed before and after`
- `Docs cut and paste of part of a paragraph keeps its footnote and renumbers`
- `Docs cut and paste of a picture between text keeps it`
- `Docs paste of a copied footnote makes a note of its own, and Undo takes it back`
- `Docs paste of commented text makes a comment of its own`
- `Docs cut and paste of a pasted copy keeps the note and comment changed in it`
- `Docs paste of a copied comment brings its replies, each under its own id`
- `Docs paste of one end of a commented range makes no comment`
- `Docs paste of one word leaves the content control with the original`
- `Docs cut and paste of a table keeps the content controls in its cells`
- `Docs cut table with content controls pasted into a cell of another keeps its text`
- `Docs paste of a copy of a line writes no content-control id twice`, and `of a table`
- `Docs paste of a copied control beside the original makes one of its own`
- `Docs Undo of a cut and paste of a line brings its content controls back`, and `of a table`
- `Docs paste of a copied text box or note writes no content-control id twice`
- `Docs paste in a header brings the text of a content control, not its id`
- `Docs paste of a copy inside a bound control writes its new text to what it is bound to`
- `Docs a copy of a bound control, or of a part of it, writes nothing to its property`
- `Docs a bound control cut and pasted keeps its id and binding, through Undo and Redo`
- `Docs cutting only the text of a bound paragraph leaves the binding on the original line`
- `Docs pasting cut text back into its empty paragraph keeps the binding`
- `Docs a copy of <a text box, a table> with a bound control in it is not bound`
- `Docs Enter in a bound control leaves its id and binding to the first part`
- `Docs Enter <inside, at the start of, at the end of> a bound paragraph keeps one id and binding`
- `Docs a copy dragged above a bound control leaves the id and binding with the original`
- `Docs <form> › <act> of the <part, whole>: the title is what the original shows, and Undo brings all back`
- `Docs a bound control cut, undone and pasted, or pasted twice, has one binding`
- `Docs a part of one of two bound controls pasted above both changes no title`
- `Docs <a table, a table with a bound paragraph, a bound paragraph> dragged with Ctrl writes one id and binding`
- `Docs the parts Enter makes of a bound control keep one id and binding when they are moved`
- `Docs Enter at <offset> of a bound paragraph without an id keeps one binding`
- `Docs a bound control moved under Track Changes keeps its id and binding at the new place`
- `Docs a copied control with a Word 2013 binding is not bound`
- `the save leaves an id and binding to the first control, and the file its own twins`
- `Docs paste of a control or table over itself keeps its ids`
- `Docs paste of a control over itself under Track Changes is no change`
- `Docs paste of a copied item makes an item of the same repeating section, or a section of its own`
- `Docs paste of a copied note under Track Changes marks no other note`
- `Docs paste of a copied table inside another table leaves that one whole`
- `Docs paste of a copied table with %s saves it as the original`
- `Docs paste of a copied %s is a field of its own`
- `Docs part of a %s cut and pasted takes no text between into it`
- `Docs a drag makes a field of its own (a copy: %s)`
- `Docs a whole field cut and pasted, and its Undo, keep its code, flags and revisions`
- `Docs paste of a copy leaves the bookmark and revision ids with the original`
- `Docs saves the text changed in a pasted copy of a text box, and leaves the original`
- `Docs keeps a control over several blocks well formed when a block is moved or copied`
- `Docs a paragraph moved above the first of its control saves well formed, and Undo puts it back`
- `saves well formed with each block in its control` (every order of the blocks, also with one
  deleted or changed) and `a protected block cut out of an inner control leaves its tags behind`
  (`apps/docs/tests/sdt-toc.test.ts`)
- `docs apply moves the last block of a content control above its first and keeps the control`
  (`packages/cli/tests/docx-move-control.test.ts`)
- `Docs paste restores nothing from a forged or stale token`
- `Docs paste takes nothing from a copy whose text was changed outside`
- `Docs paste in a header leaves no copy to a later paste in the body`
- `Docs copy leaves tracked deletions out of what other programs get`
- `Docs paste restores nothing from the document opened before`

A pasted horizontal rule (`span[data-inline-rule]`) keeps only its typed properties:
colour as six hex digits, thickness, width and alignment as positive numbers. Its
run XML is never read from the clipboard; the rule's VML `o:hr` rectangle is built
from those properties, so a crafted clipboard cannot put relationships, remote image
links or other run content into the saved `document.xml`. Our own copy of a rule
from an opened document therefore pastes the same rule in canonical form, not the
original bytes; the rule in the source document still saves byte for byte.

Acceptance: `Docs paste never carries raw XML from a pasted horizontal rule into the saved file`.

Pasted HTML fills no node or mark attribute by default. Tiptap would otherwise read
every attribute without its own parser from the HTML attribute of the same name, so
a pasted `rawrpr`, `sdtpr`, `beginxml`, `xml`, `sdtshell`, `rawtcpr` or `rawtrpr`
would save verbatim into the document XML, and identifiers (comment, revision and
relationship ids, style ids) or Markdown metadata would arrive unchecked. The editor
extension lists (main, text box, header/footer) make every attribute HTML-inert
centrally (`withHtmlInertAttributes`); a paste restores only what our own copy writes
through typed payloads (`data-para`, `data-doc-style`, a picture's image and size) and
the attributes listed in `HTML_PARSED_ATTRIBUTES`, whose parsers validate their input
(table cell `colspan`/`rowspan`: whole numbers from 1 to 1000; a cell's borders: below,
Word's tables).

Acceptance:

- `Docs paste fills no attribute from a same-named HTML attribute`
- `Docs paste reads table cell spans only as whole numbers`
- `Docs paste ignores raw ruby XML carried by pasted HTML`
- `Docs paste ignores inline picture XML and run properties carried by pasted HTML`
- `Docs paste ignores raw run properties carried by pasted HTML`
- `Docs paste ignores field instructions and content-control properties carried by pasted HTML`
- `Docs paste ignores revision, comment and style identifiers carried by pasted HTML`
- `Docs paste ignores paragraph frame, drop cap and tab attributes carried by pasted HTML`
- `Docs paste never saves a content-control shell carried by pasted HTML`
- `Docs paste never saves table cell or row properties carried by pasted HTML`
- `Docs paste ignores Markdown metadata carried by pasted HTML`

Pasted content never adds a third-party request or foreign CSS to the page, whatever
headers the host serves (the app's CSP is a second wall, not the first). A pasted
inline picture keeps only a `data:` image (or a picture of the open document) from
its `src`. A data image pasted from Markdown without dimensions saves at its natural size.
Colours reach inline styles only as
six hex digits (an OOXML highlight also by its name): run colour, highlight, shading,
outline, glow and border; paragraph shading and border lines; table fill, cell fill,
cell text colour, cell and table border lines; list marker colour. This holds for
clipboard payloads (`data-para`, `data-doc-style`, which drop non-hex colours on
parse) and for values from an opened document. Font names become the body of a quoted
CSS string without quotes, backslashes, separators or control characters.
Paragraph and table cell alignment reach styles only as CSS `text-align` keywords.

From another program's HTML a paste keeps, beside fonts and sizes: text colours, by name too;
the background of a span, as one of Word's sixteen highlight colours where it is one and as
shading where it is not (white is the page's own); superscript and subscript, also in text with
a size of its own; the centred, right or justified alignment of paragraphs, headings and list
items; the fill of table cells, which Excel gives by a class in its `<style>`; and inline code, as
text in its own font or Consolas, since a Word file has no inline code (`keeps colours by name, a highlight, and superscript in text
of its own size`, `keeps the alignment of paragraphs, headings and list items, and the fill of
cells`, `keeps the fill Excel gives a cell by its class, and takes nothing but a colour from it`,
`keeps superscript inside a sized span of a table cell`, `gives inline code a font of its own,
which the file keeps`, `apps/docs/tests/paste-web-html.test.ts`). An empty line of plain text is an empty
paragraph (`keeps the empty lines of plain text`, `apps/docs/tests/paste-text-marks.test.ts`).

Acceptance:

- `Docs paste keeps a remote inline picture out of the page`
- `a Markdown paste saves an embedded picture at its natural size`
- `Docs paste keeps colours from clipboard payloads as hex values`
- `Docs renders colours from an opened document only as hex values`

**Remote pictures.** A picture in pasted HTML, or in the HTML a Markdown paste
becomes, whose address is on another site (`http:`/`https:`, not this page's
origin) is never fetched: it becomes a link to that address, named by the picture's
alternative text or, without one, by its file name (`@gladoffice/ui/pasted-html`,
`linkRemotePictures`). A decorative picture (`alt=""`) goes. A picture already inside
a link becomes that link's text. `data:`, `blob:`, same-origin and relative pictures
are left to the parse rules above. When a paste turned pictures into links, a notice
says "Pictures from other sites were pasted as links." Finding (2026-10-15): the
document itself never loaded them (clipboard HTML is parsed in an inert document and
only the schema's attributes reach the page), but they vanished without a word.

**Pictures copied on their own.** A block picture that is cut or copied goes to the clipboard as
its bitmap, for other programs, and as our own HTML, for Docs. Pasted in the same document it is
an own copy, whole. Another document takes from the HTML its size, wrapping, place, crop, turn,
mirroring and alternative text or decorative mark (`copiedPlaceAndLook`, only numbers and known
words, as they go into the saved XML), an SVG picture its SVG and a 3D picture its model. Its
recolouring, outline, wrap distances and the outline of a tight wrap stay behind there: the save
writes none for a new picture, whose text goes round its box. The bitmap goes out as a PNG, the
only one browsers take; the HTML has the picture's own file. A table cell, a header, a footer or a text box holds no block picture and takes it in the
line of text with its alternative text, whole at the same scale when it was cropped, as one from
Word, and in a cell no wider than the cell. Where a browser gives the page only the bitmap, that
is what is pasted, as before (2026-12-30).

Acceptance (`apps/docs/tests/copied-picture.test.ts`):

- `Docs cut of a picture on its own keeps all of it in its document`, and `copy`
- `Docs paste of a picture into another document at "<text>" keeps its size, place, crop, turn and text`
- `Docs paste of a picture at %s and %s puts it there`
- `Docs paste takes no unknown alignment or wrapping from a page`
- `Docs native image clipboard gives a JPEG to the browser as a PNG` (`web-image-io.test.ts`)
- `Docs paste of a decorative picture into another document keeps it decorative`
- `Docs paste of a copied picture into a table cell puts it whole in the line, no wider than the cell`
- `Docs paste of a copied picture into a header puts it in the line`
- `Docs paste takes only numbers and known words from the values of a picture`
- `a new picture is saved at its place of the Position gallery`

**Word's pictures.** The HTML Word copies names each picture by a temporary file of its own
(`file:`), which no page can read and none is asked for. Their bytes are in the RTF Word puts
beside the HTML, which a browser gives to a paste by the keyboard (`text/rtf` of the paste
event). `packages/docs-core/src/editor/paste-word.ts` takes them from there: PNG and JPEG,
matched to the HTML's pictures by their order, in the line of text and in table cells, at the
size the HTML gives, with its alternative text. A picture cropped in Word pastes whole, at
the same scale. Paste Options and the Paste Special field keep them. Header, footer and text
box editors take them the same way, with resize handles and Image Format available immediately.
Replacing a copy changes only that copy, even in a table with a text box. A text box and
its VML twin share the drawing. Headers and footers keep the picture when it floats,
including on first and even pages and inside a text box.

What cannot be had, on the web or in the desktop app:

- the file behind a `file:` address itself;
- the pictures when the browser gives no RTF, which is always so for the Paste buttons (the
  asynchronous clipboard has no RTF);
- a picture the RTF holds only as a metafile (EMF, WMF: some charts and drawings);
- all of them when the RTF and the HTML show different numbers of pictures, for example with
  several pictures in one drawing, and any one whose size in the RTF is not the HTML's (over 2 px
  and 3 % apart): a wrong picture is worse than a missing one;
- the pictures of footnotes, endnotes and comments, which the two hold in different places;
- pictures pasted into a text box, header or footer before the code that reads pastes has loaded.

HTML of nothing but one such picture then pastes the bitmap that is on the clipboard, on an
empty line too. Every other paste leaves the picture out, keeps the text, and says: "Some images
are missing: the clipboard did not hold them for this page. Paste with the keyboard, copy each
image on its own, or open the original file." When pictures also became links, the same notice
says both. Keep Text Only says nothing.

**Word's tables.** A pasted table cell keeps its borders from its inline style (`border`,
`border-top`…, and Word's `mso-border-alt`, which holds the real width): single, double,
dotted, dashed or none, ¼ to 12 pt (1 px is ½ pt), a colour as six hex digits. A pasted table has
lines of its own only where its HTML asks for them (`border="1"` without a `border` in its style), it
comes from Markdown, or it had lines in another GladOffice window: Word's thin grid, on the page and in the file. Any other, such as Excel's cells
without borders, has none in either (2026-12-30).

**Word's lists.** Word writes a list item as a paragraph with the list's name and level
(`mso-list:l0 level2 lfo1`) and its number or bullet as text. The paste makes a list item of it, at
its level, without that text; a list keeps its number where it does not start at 1 or follows
another list of the same paste (`withWordLists`, 2026-12-30). A heading keeps its number as text.

**Word's content controls.** Word's HTML names a control by an element of its own
(`<w:Sdt Title SdtTag Text ShowingPlcHdr>`), in a table cell or in other text. The paste makes a
new control from it around the same text, with its title, its tag, whether it holds plain text
only and whether it shows its placeholder; a control inside another stays inside it. A control
without title and tag round what Word generated, such as a table of contents, is not made. No XML
and no id is read from the clipboard, and what kind of list, date or checkbox it was is not kept.

Acceptance (`apps/docs/tests/paste-word.test.ts`, `paste-word-picture.test.ts`):

- `a picture copied from Word pastes on a line with "<text>"`
- `text and pictures from Word paste on a line with "<text>"`
- `Paste Options keeps the pictures of a Word paste for the next choice`
- `a picture in a table copied from Word stays in its cell`
- `lists copied from Word paste as lists, with their levels and numbers`
- `replacing a copied picture in a table with a text box changes only the copy`
- `a picture pasted into a header stays when set in front of text`
- `a footer text box keeps a pasted picture with square wrapping`
- `pictures pasted from Word keep their alternative text in paragraphs and cells`
- `a picture pasted from Word into a header can be resized immediately`
- `a picture cropped in Word pastes whole, not squeezed into the cropped size`
- `pictures the clipboard does not hold are named: <case>`
- `a footnote’s picture never takes the place of one in the text`
- `a picture whose size in the RTF is another one is left out and named`
- `a floating picture has the size of its shape`
- `missing pictures and linked ones are both named`
- `a header names the pictures a Word paste leaves out`
- `a text box saves the pictures of a Word paste and reopens them in place`
- `a header takes the pictures of a Word paste from its RTF`
- `Keep Text Only names no missing pictures`
- `text between Word pictures survives beside a picture from another site`
- `a table copied from Word keeps the borders of its cells`
- `a table with no lines is saved as the page shows it`, and the three cases beside it
- `a table copied from Word keeps the content controls in its cells`
- `Word’s content controls: <case>`
- E2E (`e2e/web/docs-clipboard.spec.ts`): `Docs paste from Word keeps its pictures and cell
borders`, `Docs a header takes the picture of a paste from Word`

**Paste buttons.** Paste in the ribbon and in the right-click menu read the clipboard, which a
browser may refuse (the desktop app allows it for that click: desktop-electron.md,
Permissions). They then say which keys paste, as those
need no permission (`apps/docs/tests/paste-word-picture.test.ts`: `the ribbon’s Paste names the
paste keys when the clipboard may not be read`). A ribbon paste or Paste Special tracks one
place through the read and picture decoding. It leaves a newer selection in place and has
its own Undo step (`ribbon paste undoes separately from typing at its target`,
`typing elsewhere during picture decoding keeps the new caret`). In a header, footer or text box,
the ribbon pastes a bitmap inline like Ctrl+V (`ribbon Paste puts a bitmap in the text box`).

**Text fields.** A table cell inside a nested table, a chart's title and labels, a
table of contents' title and page numbers, a field's text and other cells edited in
place are `contenteditable` fields outside the editor's own paste handling; the
browser's own paste would put the clipboard's HTML, remote pictures and styles
included, into the live page (Chromium loaded them on the dev server, 2026-10-15).
They take the clipboard's plain text only, as Slides, Design and PDF text already do.

Acceptance:

- Unit (`packages/ui/tests/pasted-html.test.ts`): `a remote picture becomes a link
named by its alternative text`, `a remote picture without alternative text is named
by its file name and a decorative one goes`, `inline, same-origin and relative
pictures stay for the parse rules`, `a remote picture inside a link becomes its
text`, `HTML without remote pictures comes back unchanged`, `style imports are
removed`, `an at-rule spelled with escapes empties its style`, `a text field takes
only the clipboard's plain text`.
- Unit (`packages/docs-core/tests/paste-css-injection.test.ts`): `Docs text fields
take pasted text only`, `AI content with a remote picture adds no picture` (AI
  content has no pictures at all).
- E2E (`e2e/web/paste-privacy.spec.ts`, on the dev server, which sends no security
  headers; a local server on another port counts requests and connections; real
  keyboard pastes; where the browser's clipboard keeps only plain text, Playwright's
  Linux WebKit, the cases of the browser's own paste skip and the others paste an
  event carrying the HTML): `pasting HTML into a document requests nothing from another origin`,
  `pasting Markdown into a document requests nothing from another origin`,
  `pasting into a document's text field requests nothing from another origin`,
  `pasting HTML into a sheet requests nothing from another origin`,
  `pasting HTML into a sheet's text box requests nothing from another origin`,
  `pasting HTML into a slide requests nothing from another origin`.

Loading: the code that reads a paste (`apps/docs/src/renderer/paste-html.ts`, chunk `docs-text`)
is out of Docs' first open and is run while the page is idle after it, so only a paste in the
first seconds waits for it. A paste that waits, for that code or for what it awaits (Markdown read
in its worker, a picture's size), is one thing: what its clipboard event held, and one place that
follows every change of the document. It lands there: before text typed since, after a paste made
before it, as one Undo step, without moving a caret that has moved on, and also when the document
became read-only since. Undo before it lands undoes the last edit. From the paste event on the
document counts as unsaved, and everything that writes it (Save, Save As, autosave, the recovery
copy, export, print) waits for it in `waitForFullContent`, for at most 5 seconds in all (`HOLD_LIMIT_MS`): then the
text goes in and is written, a picture still on its way is named as missing, and one that arrives
later lands and is a change. When the code cannot load, the plain
text goes in, and a notice says what is left out: the missing images, or the formatting. HTML
dropped from another window in those seconds is read by ProseMirror alone. Unit:
`apps/docs/tests/paste-queue.test.ts`; E2E: `Docs paste at once, save at once: the file holds the
paste`.

Numbering fonts from an opened DOCX use the same CSS font-name sanitization as
text fonts. Character border spacing from clipboard payloads accepts finite
numbers only. Pasted inline pictures carry their bytes, dimensions and alternative text into
the DOCX, including pictures between text inside table cells; their original
clipboard XML is never accepted. Test: `an inline picture copied between Docs files keeps its alternative text`.

Acceptance:

- `Docs numbering fonts from an opened DOCX cannot inject CSS declarations`
- `Docs pasted character border spacing cannot inject CSS declarations`
- `Docs pasted inline pictures survive saving and reopening between text`
- `Docs pasted inline pictures survive saving and reopening inside a table cell`
