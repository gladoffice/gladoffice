<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs document runtime

The Svelte Docs root composes the existing document controls around one Tiptap editor.
A native rune controller owns document state and the existing file, numbering, review,
protection, pagination and section actions. It receives its host (`DocsHost`,
`apps/docs/src/web/host.ts`) explicitly; its import graph does not load React or a
global host registry.

The controller retains immutable document identities and publishes live state to the
ribbon and dialogs. Selection changes update the ribbon without replacing document
content. File-action contexts are current at the moment an action runs. The host retains
original bytes for untouched documents; serialization never marks a document saved.
The shell remains responsible for persistence and the initial dirty-state barrier.

The root keeps pagination preview directly beneath `.app` so print CSS continues to
select it. Headers, footers, notes, review, list and table controls use their existing
Svelte components and permission/ownership contracts. Delayed work must not mutate or
refocus a disposed editor. AI UI is supplied only by an explicit provider capability;
the existing operation and queue contracts remain available for phase 9b.

Acceptance tests:

- `Docs rune controller opens a blank document and serializes undoable edits`
- `Docs rune controller keeps file capabilities isolated between editors`
- `Docs rune controller does not hydrate a disposed editor after the boot settles`
- `Docs runtime import graph is free of React and releases its automation hook`
- `Docs supplied editor surface retains editor identity across mounting`
- `Docs Svelte root retains direct print preview and the complete migrated control surface`

Concurrent lifecycle acceptance:

- `Docs progressive opens finish independently in different editors`
- `Docs progressive cancellation only stops the owning editor`
- `Docs scoped replacement generations stay with their editor`

Progressive open (`packages/docs-core/src/phased-content.ts`): a document of more than
192 top-level blocks mounts its first 64 blocks at once, then appends the rest one chunk
per painted frame. Blocks become ProseMirror nodes only when their chunk is appended
(`pmDocSource`), not all before the first paint. A chunk is sized by time, not by
count: from the measured cost per block of the previous mount (conversion and append),
as many blocks as fit about 12 ms (`SLICE_BUDGET_MS`, shared with find's time-sliced
scan), never fewer than 8 or a thirty-second of what is mounted already, and never more than
512 (the browser's layout of the appended blocks runs after the measured task). An append
costs more the longer the document is, because numbering, notes and marks read it all again:
with a fixed smallest chunk the time to open grew with the square of the length.

- `streams a large document in chunks and lands the full content`
- `sizes each streamed chunk to the time budget`
- `appends at least a few blocks per chunk however slow a block is`
- `a long document that is dear to append to comes in fewer, larger chunks`
- `converts the tail chunk by chunk, not before the first paint`

While the tail streams, pagination paces whole-document passes and schedules a new pass
for tail appends once the mounted prefix has doubled since the preceding pass. Once the
stream has settled, the pass that is still due runs
at once instead of at the streaming pace: waiting for it left the last chunk unpaginated
for seconds, without its section width (`Rec2013_035`: the last two paragraphs wrapped at
the first section's width in about one open in three).

- `Docs pagination measures the whole document as soon as a streamed open settles`

Long documents. The streamed open lays out the first pages at once and the rest behind them, but each
pass still reads the whole mounted document. What a pass writes is kept to the pages that changed: the
headers, footers, floating header pictures and notes between two pages (`PageGapSpec.hfEls`, `notes`)
are functions, called only where the gap is drawn anew; a gap whose key stayed the same keeps its
elements. Page breaks do not depend on it.

- `a pass makes no header, footer or notes again for the pages that stay as they were`
  (`apps/docs/tests/pagination-controller.test.ts`)
- The place in the flow where a page starts is not in the key, because every page below an edit moves:
  it is written on the gap's element after each pass (`data-boundary-y`).
  `a page that only starts further down keeps the elements of its gap`
  (`apps/docs/tests/pagination-gaps.test.ts`)
- The number of pages of the document or of a section is in the key only where the header or footer
  shows it: one page more must not draw all the others' anew.
  `one more page: the headers "Page " of the others stay`
  (`apps/docs/tests/pagination-controller.test.ts`)

- Measuring makes no `Range` for a block that needs none. Chromium corrects every Range that still
  exists at every removal of an element, so a Range for each block made the writes behind the
  measuring take 2 s instead of 0.25 s, until the next garbage collection.
  `measuring a paragraph without a break makes no Range`
  (`apps/docs/tests/anchor-shift-measure.test.ts`)

An edit costs its own paragraph, not the document:

- No stylesheet rule may restyle every paragraph or text run when a block is inserted. In Chromium a
  `+` or `~` rule whose left side names tags only (`p + p`, `input:checked + span`) does that, whether
  it matches or not; a class, an id or an attribute on the left side prevents it.
  `no sibling rule restyles every paragraph or text run when a block is inserted`
  (`apps/docs/tests/insert-restyle.test.ts`)
- A rule with `[style…]` on an outer element and a tag name inside it restyles every such element in
  whatever writes an inline style, and each pass writes the page's height: a text box with turned text
  is therefore known by its class (`doc-textbox-turned`).
  `no rule on the inline style of a box restyles every paragraph when the page writes its own`
  (`apps/docs/tests/insert-restyle.test.ts`)
- Once a page holds a formula, Chromium loads a rule of its own for MathML
  (`mprescripts ~ :nth-child(2n+1)`), and from then on every inserted block restyles all its
  siblings if any `+` or `~` rule was tried on them. So the sibling rules for vertical text, page
  bands and pictures beside the text, whose right side is found in every document, begin with a mark
  (`data-vertical-text`, `data-page-bands`, `data-side-pictures` on `.page-wrap`) that each pass sets
  only where the document has such a block. Print Preview and the split pane, where nobody types, keep
  them by their own class. A document that does have one, and a formula, still pays.
  The left side of a sibling rule names its classes: `[class*=…]` is tried whenever a block with any
  class is removed, and restyled every paragraph at an undo.
  `no sibling rule looks into the class attribute: removing any block with a class would try it`
  `a sibling rule for a rare block is tried only in a document that has one`
  (`apps/docs/tests/insert-restyle.test.ts`), `the page says which rare blocks it holds, and no longer
once they are gone` (`apps/docs/tests/anchor-bands.test.ts`)
- Tab stops are measured again only in a paragraph whose text, box or attributes changed. New styles,
  another default tab stop, a font that arrived and another markup view measure them all again. Known
  limit: a change inside the paragraph that alters none of these (spaces narrowed to justify a line)
  leaves its tabs until the paragraph is edited.
  `typing measures the tabs of the edited paragraph only`, `a paragraph below the edit keeps its tabs
where they were`, `new styles, another markup view and another list number measure them again`
  (`apps/docs/tests/tab-stop-measure.test.ts`)

Measured 2027-01-01 in Chromium on the development machine, before and after these two. "Plain" has
5,000 paragraphs on 383 pages; "mixed" has 387 pages with 150 tables, 84 pictures, 300 footnotes,
headers and footers; "heavy" is a real file of 397 pages with 31,190 paragraphs, 661 tables and 354
pictures. The heavy file's "after" comes from the dev server, which is slower than a build.

| Until painted                     | Plain        | Mixed           | Heavy          |
| --------------------------------- | ------------ | --------------- | -------------- |
| First page shown, all laid out    | 1.0 s, 2.6 s | 1.5 s, 4 to 7 s | 10 s, 70 s     |
| Letter in the middle (median)     | 24 ms        | 32 ms           | 1.1 s → 0.26 s |
| Enter at the start                | 88 → 40 ms   | 165 → 80 ms     | 2.6 → 2.0 s    |
| The pass after Enter at the start | 199 → 146 ms | 435 → 397 ms    | 3.7 → 2.2 s    |
| Scrolling, one frame              | 17 ms        | 17 ms           | 28 ms          |
| Memory of the page's process      | 0.5 GB       | 0.7 GB          | 2.1 GB         |

Page breaks were compared before and after on the pagination corpus, and breaks and every tab's width
again after typing in it, in 23 files with many tabs and in the heavy file: all the same. The mixed file is no measure
for this: some of its breaks differ by about 20 pixels between two openings of the same build.

Not built, because ordinary long documents type and scroll smoothly without it: reading the document
in idle slices, and leaving the pages out of view undrawn.

Measured 2027-01-02, before and after the chunks that grow, the marks for rare blocks, the shorter keys
of the page gaps, the class for turned text and the Ranges left out. Processor time of the page's main
thread on the dev server; Enter and its undo near the start, medians. "Report" has 61 pages, with
pictures beside the text. The parser, which works outside the main thread, is not in these numbers.

|                       | Plain       | Mixed        | Report       | Heavy       |
| --------------------- | ----------- | ------------ | ------------ | ----------- |
| Opening               | 2.7 → 2.7 s | 7.0 → 5.0 s  | 3.1 → 2.6 s  | 72 → 24 s   |
| Opening, by the clock | 11 → 11 s   | 16 → 15 s    | 14 → 13 s    | 90 → 41 s   |
| Enter, until painted  | 38 → 39 ms  | 79 → 77 ms   | 31 → 31 ms   | 2.4 → 0.8 s |
| The passes after it   | 322 → 99 ms | 588 → 229 ms | 160 → 119 ms | 6.2 → 1.7 s |

The largest single piece left in the heavy file is its parser: the page waits 17 s or more for it. In
one trace 7 to 10 s of that were its 160 WMF and EMF pictures. A WMF is drawn at two pixels for each of
the file's own units: 3,712 × 1,088 pixels for the median one, shown at 77 × 23. A smaller scale
would change how every WMF looks (`wmfRasterOptions`), so it is not changed here. Converting each picture
only once, and keeping the pace of the passes when a font mounts the pagination anew, were tried and
taken back: no gain that could be measured. Limits for a design of idle slices, at most 250 lines:

- Slices may only read. Gaps, bands and strips are written in one go at the end, and an edit or a font
  that arrives in between throws the slices away; otherwise two halves come from different layouts.
- Blocks are read in their natural layout (`.measuring-natural`), which must never be painted, so each
  slice sets and clears it, at the cost of two layouts of the document.
- `content-visibility: auto` is no way to leave pages undrawn: its containment changes margins, floats
  and clipping, and a skipped block reports a remembered height, so page breaks could differ.
- Save, print, PDF, page numbers and the table of contents go on waiting for the whole layout
  (`data-layout-pending`, `waitForFullContent`).

Behind another tab or Home the document has no size (shell.md, Background tabs rest). Its zoom
is left alone there, and a pagination pass that falls due (a font that arrived, the rest of a
file, an edit by an agent) waits for the tab, which then lays the pages out once. So the tab
comes back at the same zoom and the same place. A chosen fit (Fit width, Text width, Fit
width & height) is fitted again when the window's size changed meanwhile. Known limit: WebKit
keeps the zoom but puts a frame's scrollers back to their top when the frame is shown again.

- `Docs pagination waits behind another tab and lays out what changed when the tab is back`
- `Docs keeps its zoom, pages and reading place while another tab or Home is in front`
  (`e2e/web/docs-view.spec.ts`, desktop and phone)

The first production Svelte mount remains in its existing isolated frame. Embedded
font adoption, font metrics, lazy-media lookup, sub-editor routing, note-number formats
and document CSS currently retain
frame-wide state; direct mounting of multiple Docs roots in one shell document must
wait for these shared layout resources to acquire document ownership. File loading,
serialization and progressive content nevertheless keep their own editor identity,
so one controller cannot supersede another controller's content or save queue.

After the shell confirms persistence, `adoptSavedFile` adopts the saved name, path
and identity only for a serialization issued by the current document; the caller
always passes that serialization's receipt (there is no byte matching). The exact
acknowledged document and metadata snapshot becomes the external dirty baseline;
a later edit stays dirty. Original parsed parts and accumulated section, style,
header/footer and other OOXML patches remain the serialization source. Clearing
those patches would lose saved changes unless the editor were destructively
rebased. Adoption therefore preserves both ProseMirror content and undo history.
Active header, footer and textbox drafts participate in the same saved snapshot
before blur commits them to the body or section model. A draft undo returns to the
clean baseline; the shell's dirty mark and recovery use that baseline.
Prepared initialization claims bootstrap ownership before awaiting work, so the
initial or blank document, settled after the current task, cannot replace an
imported document.

- `Docs saved adoption preserves undo and accumulated OOXML patches across repeated saves`
- `Docs saved adoption keeps edits made during persistence dirty`
- `Docs saved adoption rejects another document and disposed responses`

Prepared imports initialize the DOCX backing model and enriched ProseMirror document
as one loading operation. Metadata installation is excluded from history and the
initial dirty baseline is captured afterward. Markdown keeps its original source
and saved file identity in its host session, independently of that DOCX backing
archive. The controller rejects stale and disposed initialization results.
A DOCX opened at boot takes the same clean baseline once its content is complete,
so undoing back to the opened document reports it clean to the shell, what lies outside the
body (comments, notes, headers, page setup) compared by content.

- `Docs prepared import installs enriched content before its clean baseline`
- `Docs browser entry reports clean after undoing back to the opened DOCX`
- `Docs browser entry saves edits made while a DOCX is progressively opening`
- `Docs prepared import cannot replace a disposed controller`

Finishing a progressive open may adopt the live document as its clean baseline only
when no user changes were made during loading. Input into already loaded paragraphs
stays dirty and is included in the saved DOCX after the remaining paragraphs arrive.

While mounted, the controller publishes `window.__gladofficeDocs` (the live editor, its
status line and HTML export) for test automation; disposal removes only the hook
still owned by that controller. Everything else goes through its returned API.

Shortcuts belong to the document that holds the focus. With nothing focused they belong to
the document last pressed: Safari focuses no button on a click, so after a press on the
ribbon or on the preview's Export PDF, ⌘P reached the page's body and printed the frame
instead of opening the Print dialog (`docs-print.spec.ts` on macOS WebKit).

- `Docs Svelte root takes a shortcut pressed with nothing focused after a press on its chrome`
- `Docs Svelte root quick access undo and redo reflect the live history`
- `Docs Svelte root dispatches note comment date time and formatting mark shortcuts`
- `Docs Svelte root releases its editor and ignores keyboard events after disposal`
- `Docs Svelte root sends shortcuts only to the focused document host`
- `Docs native root preserves quick access history and saved document content`
- `Docs prepared import respects an invalidated host request before replacement`
- `Docs Svelte root opens the same document again from View New Tab`

A host serializing another file format can capture an opaque `DocumentSaveReceipt`
immediately before serialization, then pass it to `adoptSavedFile` after persistence.
The controller validates its own receipt and document identity rather than matching
DOCX bytes. The snapshot baseline and undo semantics are the same for every format.
A Markdown edit back to the opened text is a revision for the shell (the recovery copy
must take it), but the acknowledged save itself is not: once the saved text is the file's,
the tab is saved (shell.md, Save state).

- `Docs opaque save receipts acknowledge Markdown bytes and preserve later edits`
- `a Markdown undo back to the opened text reports a revision`
- `a Markdown file saved as Markdown leaves the tab saved`
- `Docs prepared import wins over the blank bootstrap`
- `Docs Svelte root refreshes comment availability and navigation after editor transactions`
- `Docs Svelte root enables insertion dialogs before a formatting dialog has opened`
- `Docs Svelte root scopes zoom wheel events to the owning document`
- `Docs saved baseline includes an uncommitted subeditor draft and its undo`
- `Docs saved while a subeditor draft holds edits: a later draft edit is dirty, its undo is clean`

Keyboard commands ignore composing events. Proofreading checks the live provider
capability and document edit permission before showing confirmation or creating an
AI preset, including retained callbacks invoked after read mode changes.

- `Docs root shortcuts preserve composing text and alignment`
- `Docs proofreading refuses read mode before confirmation or an AI preset`

Ctrl+Alt+F inserts a footnote and never also opens Find. DATE and TIME fields are
formatted in the document's language (`w:docDefaults` `w:val`), else the Region's, and in the picture
(`\@`) the field has. Where `w:eastAsia` is Chinese, Japanese or Korean and most letters of the
document are East Asian, that is its language: Word's Chinese files name `en-US` for the rest.
Update Fields leaves a picture with letters that are or may be codes of Word we do not know
(`ggge`, `EEEE`, the German `TT.MM.JJJJ`); any other letter is text (the T of `yyyy-MM-ddTHH:mm`). The assistant's and the
CLI's `updateFields` name the pictures left. It leaves CREATEDATE and SAVEDATE
as the file has them; today is neither of the last two. Errors the controller
throws (a save that raced an edit, an unready document) carry UI-language messages.

- `Ctrl+Alt+F inserts a footnote without opening Find`
- `DATE and TIME fields use the document's language, else the Region`,
  `a document mostly in East Asian letters writes its dates in its East Asian language`,
  `Update Fields keeps the date picture of a field`,
  `a date picture with letters we do not know keeps the stored result`,
  `a letter that is no code of a date picture is written as it is`,
  `CREATEDATE and SAVEDATE are not today`

Following an external hyperlink (Ctrl/Cmd+click, or Open Hyperlink) opens it in a new
browsing context without an opener or referrer, so the linked page cannot reach or
navigate the editor.

- `Docs external links open without an opener or referrer`

The HTML export does the same for its reader (owner decision, 2026-12-16): a link to an
`http:` or `https:` address gets `target="_blank" rel="noopener noreferrer"`, so it opens
in a new tab and the exported page stays; a bookmark (`#name`) and a `mailto:` link are
written as they are.

- `Docs HTML export opens an outside link in a new tab and keeps bookmarks in the page`

A link becomes navigable only through one allowlist (`safeLinkHref`): an internal
bookmark (`#name`) or an `http:`, `https:` or `mailto:` address, the same rule the
Markdown paste lane applies. Pasted HTML and AI output (inline HTML and formatting
operations) keep a link with any other target (`javascript:`, `file:`, `data:`,
relative paths) as plain text. An opened .docx keeps such a hyperlink and its
original target in the document model, so saving writes it back unchanged (relative
paths, `file:` addresses, UNC shares and bare `www.` addresses are ordinary in Word
documents; dropping them on save would lose data). Every rendering of the document
(editor, split view, Print Preview, HTML export, protected blocks) writes only an
allowed `href`: a refused link keeps the link look but has no `href`, so a click
does nothing. Open Hyperlink on such a link still follows only the targets it
accepts itself (http, https, bare `www.` as https, bookmarks). A pasted relationship
id is never reused; saving allocates its own. A picture carried in pasted Markdown
itself (`![chart](data:image/png;base64,…)`) keeps its address when it is a PNG, JPEG
or GIF, the formats the document saves; the link allowlist applies to links, not to
pictures (2026-12-16 review).

- `Docs link allowlist accepts http, https, mailto and bookmarks only`
- `Docs paste turns links with unsafe targets into plain text`
- `keeps a picture embedded in the Markdown` (`apps/docs/tests/markdown-paste-sanitize.test.ts`)
- `Docs AI output turns links with unsafe targets into plain text`
- `Docs import keeps hyperlinks with refused targets without a navigable href`
- `a link the allowlist refuses keeps its target on save and is not clickable`
- `Docs HTML export writes a link the allowlist refuses without an href`
- `Docs rendered HTML carries only safe link targets`
- `Docs paste never saves an unsafe hyperlink target or a pasted relationship id`

The split view and Print Preview render the editor's HTML outside the editor, so
they take the same link click rule: a click on a link never navigates the editor
frame, and Ctrl/Cmd+click opens it through Open Hyperlink (allowlisted targets, new
browsing context without an opener).

- `Docs split view links never navigate the editor frame`
- `Docs print preview links never navigate the editor frame`

Saving never lets a model value break out of its XML attribute. Paragraph
properties rebuilt from the model (drop cap, positioned frame, tab stops, text
direction, alignment) write enumerated values only from their OOXML value lists,
numbers as whole numbers, and every other string escaped; this holds for values that
arrive from a pasted clipboard payload and for a .docx whose own values carry quotes.

- `Docs save validates drop cap, frame, tab, text direction and alignment values`
- `Docs save keeps valid drop cap, frame and tab values`
- `Docs save keeps a document whose own frame values carry quotes well-formed`
- `Docs paste keeps typed clipboard payload values inside their XML attributes`

A malformed stored attribute never blocks Save: JSON attributes (paragraph borders,
tabs, drop cap, frame, content-control shell, a run's theme fonts) that do not parse
are dropped, and the rest of the document saves.

- `Docs save ignores malformed theme fonts on a run`

Colour values from an opened document reach inline styles and SVG markup only as six
hex digits. The engine checks each colour attribute where it parses it (`w:color`,
`w:fill`, border colours, DrawingML `a:srgbClr`, VML `fillcolor` and `strokecolor`):
six hex digits (a leading `#` tolerated) or, where OOXML allows it, `auto`; any
other value counts as absent. The renderers that build CSS or SVG from these values
(protected blocks such as text boxes, line shapes and charts; diagram shapes; page
borders; the original view of a tracked paragraph format change; horizontal rules;
the WordArt watermark) therefore see hex only. A horizontal rule restored from
pasted HTML (`data-inline-rule`), which does not pass through that parser, keeps its
colour only as six hex digits and its sizes only as finite numbers.

- `a document's colour values reach styles and SVG only as hex`
- `Docs engine reads colour attributes only as six hex digits or auto`
- `Docs text boxes, line shapes and charts draw document colours only as hex`
- `Docs diagram shapes draw document colours only as hex`
- `Docs page borders draw document colours only as hex`
- `Docs tracked paragraph format shows its original shading only as hex`
- `Docs horizontal rules draw document and pasted colours only as hex`

Text beside a square, tight or through wrapped picture never splits a word to fit the
gap: when a line's first word is wider than the space beside the picture, the line
moves down below the picture, as in Word. In `31-newsletter-layout.docx` the Leeds
picture leaves 63 pt in its 168 pt column, narrower than "Environmental", so Word
starts the text under the picture. The words of the paragraph that holds the picture
(and of the paragraph after a picture-only block) are therefore never broken.

- `a line whose first word does not fit beside a wrapped picture moves below it`

A wrapped picture at the start of a paragraph shortens the paragraph's first line when
the picture reaches into it, even when it sits a little below the paragraph top. In
`07-images-floating.docx` the tight-wrapped logo starts 4 pt down and Word sets the first
line beside it. (ProseMirror puts a caret separator image before a paragraph's leading
picture; Chromium then ignores a float with a `shape-outside` on the line it starts on,
so that separator is not displayed before a floated picture.)

- `a picture floated at the start of a paragraph wraps the first line beside it`

A top-and-bottom picture at the start of a paragraph starts at the paragraph top plus its
top wrap distance, as in Word: in `07-images-floating.docx` Word draws the chart 20.8 pt
below the top of the heading line above it (the caret separator is not displayed there
either; it had made a blank line and put the chart 40.5 pt down).

- `a top-and-bottom picture at the start of a paragraph sits where Word puts it`

Embedded charts use the Docs core SVG renderer in the editor and CLI. Pie data
labels with `c:dLblPos="outEnd"` stay outside every slice, regardless of whether
the text would fit inside. Non-negative clustered columns use automatic value-axis
headroom of 5% and a 1/2/5 step with at most ten intervals. In `30-charts.docx`,
Word renders the largest value, 58.2, on a 0–70 axis with ticks every 10; the chart
part contains neither an explicit maximum nor a major unit.

- `Docs opens 30-charts with every outEnd pie label outside its slice like Word`
- `Docs opens 30-charts with Word's automatic 0 to 70 column axis`
