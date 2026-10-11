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

Acceptance:

- `Docs paste ignores inline equation markup carried by pasted HTML`
- `Docs Markdown paste ignores inline equation markup carried by inline HTML`
- `Docs inline equations render their MathML from the OMML, not a stored markup string`
- `Docs paste never takes a protected block payload from pasted HTML`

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
