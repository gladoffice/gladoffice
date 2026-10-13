<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs native clipboard acceptance

The native Svelte entry preserves the browser's trusted clipboard pipeline.
Copying a formatted document selection with the platform Copy shortcut and pasting
with the platform Paste shortcut retains supported formatting. Paste as plain
text inserts only text into an unformatted target. Each paste is undoable without
altering the copied source. Saving and reopening retains the resulting content.

Acceptance: `Docs native clipboard shortcuts paste formatted and plain text with undo`.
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
(`packages/docs-core/src/editor/math-clipboard.ts`).

Acceptance:

- `Docs paste ignores inline equation markup carried by pasted HTML`
- `Docs Markdown paste ignores inline equation markup carried by inline HTML`
- `Docs inline equations render their MathML from the OMML, not a stored markup string`
- `Docs paste never takes a protected block payload from pasted HTML`
- `Docs copy and paste within GladOffice keeps inline equations`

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
(table cell `colspan`/`rowspan`: whole numbers from 1 to 1000).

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

Pasted content never adds a third-party request or foreign CSS to the page. A pasted
inline picture keeps only a `data:` image (or a picture of the open document) from
its `src`; a remote address leaves no picture. Colours reach inline styles only as
six hex digits (an OOXML highlight also by its name): run colour, highlight, shading,
outline, glow and border; paragraph shading and border lines; table fill, cell fill,
cell text colour, cell and table border lines; list marker colour. This holds for
clipboard payloads (`data-para`, `data-doc-style`, which drop non-hex colours on
parse) and for values from an opened document. Font names become the body of a quoted
CSS string without quotes, backslashes, separators or control characters.
Paragraph and table cell alignment reach styles only as CSS `text-align` keywords.

Acceptance:

- `Docs paste keeps a remote inline picture out of the page`
- `Docs paste keeps colours from clipboard payloads as hex values`
- `Docs renders colours from an opened document only as hex values`

Numbering fonts from an opened DOCX use the same CSS font-name sanitization as
text fonts. Character border spacing from clipboard payloads accepts finite
numbers only. Pasted inline pictures embed their image bytes and dimensions into
the DOCX, including pictures between text inside table cells; their original
clipboard XML is never accepted.

Acceptance:

- `Docs numbering fonts from an opened DOCX cannot inject CSS declarations`
- `Docs pasted character border spacing cannot inject CSS declarations`
- `Docs pasted inline pictures survive saving and reopening between text`
- `Docs pasted inline pictures survive saving and reopening inside a table cell`
