<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF reading controls and generated outline

Reading controls use the PDF-local Svelte bridge and explicit current props.
They affect viewing preferences only; document bytes, print rendering and undo
history retain their existing authorities.

## Sidebar and display

The sidebar keeps the existing panel contents and gains a focusable vertical
separator. Pointer drag and arrow keys resize it; Home and End choose its bounds.
Escape or pointer cancellation restores the drag's starting width. Bounds are
120–320 CSS pixels, with a maximum of 40% of the viewport; on a very narrow
viewport the maximum also lowers the minimum. Persisted values and storage errors
are handled defensively. A frame that has no layout width yet (an editor frame
mounted while hidden or before layout) is not a viewport: it neither clamps nor
overwrites the stored width, which is applied once the frame has a width. Closing
the panel removes its pointer listeners.

Below 640px, the Bookmarks toolbar wraps its existing six actions inside the
resized sidebar instead of clipping the rightmost controls at 128px width.
Disabled/enabled states, native button focus, authored bookmarks and generated
outline behavior remain unchanged. Desktop keeps the existing single-row toolbar.

Night display inverts and hue-rotates the page canvas independently of the shell
theme. It does not modify PDF objects, export pixels, print pixels or form data.
The ribbon has a separate collapse control, and clicking the active tab toggles
its body. The body stays mounted while collapsed so command state survives;
choosing another tab expands it, including the Edit commands.

On narrow screens the tabs that do not fit go into the strip's "…" menu
(docs/spec/editors/pdf.md, PDF ribbon and adding pages); every tab keeps its complete
label and stays reachable by pointer and keyboard. File, provider-gated agent
controls and the collapse toggle remain outside that strip, so tab overflow cannot
clip their menus or remove the exit controls. The command band collapses groups
into group menus before it scrolls sideways; it never scrolls vertically. Document
canvas panning remains independent.

No tab adds page-level horizontal scroll. Off-screen helpers inside the command
band, such as the visually hidden native colour input of a colour button, are
positioned inside their own control, so the band's scroller contains them instead
of widening the frame. At 390x844 and 320x640, in light and dark and in LTR and
RTL, every tab and top-level command is visible or inside a horizontal scroller
that keyboard focus and `scrollIntoView` bring on screen; the desktop layout is
unchanged.

- `PDF sidebar resize is keyboard accessible, clamped and restored after reopen`
- `PDF sidebar pointer cancellation restores width and releases its capture`
- `PDF sidebar keeps the stored width while its frame has no layout width`
- `PDF narrow bookmark toolbar retains every action without changing the outline`
- `PDF Comments panel shows whole dates at its default width, of comments and replies`
- `PDF night display leaves saved bytes and printed page pixels unchanged`
- `PDF active-tab click collapses and restores the ribbon without losing its command state`
- `PDF ribbon isolates its tabs from File and collapse controls`
- `PDF phone tabs and command groups remain reachable before and after resize`
- `PDF phone ribbon keeps every tab and top-level control reachable without page scroll`
- `pdf fits a phone and its File menu opens inside the window`

## Narrow properties layout

Below 640px, Properties sits below the sidebar/document row instead of taking
240px from its width. It occupies at most 40% of the workspace height; its header
stays visible and its body scrolls vertically. A native button using the existing
Close/Properties labels collapses it to its header and reopens it. The same button
retains focus; Escape within the narrow panel also collapses it and returns focus
to that button, after nested controls have had their own chance to handle Escape.
No document selection, object geometry or persisted sidebar preference changes.

The body remains mounted while collapsed, preserving field state. At desktop
width the existing 240px right-hand layout and visible body return regardless of
the temporary phone collapse state. The left sidebar's existing resize/close
controls remain available. At 320x568 and the 390x400 keyboard-height proxy, the
stage must retain nonzero width and height, and every panel field and dismissal
control must remain reachable. Browser touchscreen taps count as emulated touch,
not physical-device or browser-generated gesture-cancellation acceptance.

- `PDF narrow properties collapse preserves focus and viewing preferences`
- `PDF phone Properties touch dismissal preserves the document viewport`

## Narrow Find controls

Below 640px, Find wraps inside the remaining document-column width, including
when the resized sidebar and Properties are open. Its input occupies a complete
row; result count, Previous/Next, both options and Close remain reachable without
horizontal clipping. Long option labels wrap inside their row. The bar is capped
at half the document-column height and scrolls vertically when needed, leaving
a nonzero document stage even on short viewports. At desktop widths
the existing single-row layout and input width return. Search, debounce, option
state, Enter/Shift+Enter navigation, initial focus and Escape dismissal retain
their existing behavior. This changes neither document geometry nor saved data.

- `PDF Find wraps narrow controls and preserves keyboard search navigation`
- `PDF phone Find and status controls remain usable with long labels`

## Facing pages and navigation

Facing mode pairs pages from the first page: 1+2, 3+4, with an unpaired last page.
One shared row layout supplies fit calculations, virtualization, page positions,
scroll requests, zoom anchors and reading persistence. Displayed PDFium page
dimensions already include rotation. Each page retains its own coordinate space
for links, forms, text, image and rectangle tools.

Only the pages up to one screen above and below have a frame in the page (`PDF stage has frames only
for the pages near the screen, and lets their pictures go`, `tests/app/pdf-stage-layout.test.ts`); a
page with comments keeps its frame, as its margin gives the row its height and may hold a reply being
written. The page that holds the focus keeps its frame and its boxes too, wherever the scroll or the zoom
goes, so typing in a text or a form field goes on; and after a change of zoom the frames are those
of the new place from the start (`PDF page being typed on stays when the zoom or the scroll takes it
away`, same file; `typing far down a long PDF goes on after Ctrl and the wheel change the zoom`,
`e2e/web/pdf-edit.spec.ts`).

Left and Right step whole rows. Up and Down step rows in the thumbnails and
scroll otherwise. Space, Page Up/Down and Home/End scroll the viewport or edges.
The router yields to editable fields, composition, dialogs, menus and edit-mode
keys; Space on a focused button retains its activation behavior. Leaving an
unchanged page-number input does not navigate or reset fractional scroll. A changed
valid page number and explicit Enter still navigate to the requested page.

Current-page tracking measures the displayed page papers within each row, not the
extra height reserved for a comment margin. A short page with a taller comment
thread must not steal the current-page indicator after navigation to a later page
when the browser clamps the requested scroll to the end. Manual scrolling still
selects the nearest paper row, including first/last pages and zoom/viewport changes.
Facing rows continue to preserve the explicitly selected partner. Full row heights
remain authoritative for layout, fitting and saved reading offsets.

Reading state is keyed by shell OfficeFile identity, never filename or a
transient PDFium handle. It stores row-first page, fractional row offset, zoom
and fit mode in bounded, sanitized local storage. Restore waits for real viewport
geometry. A saved custom zoom must win over the new frame's default fit-width
mode: layout effects from the initial render cannot overwrite restored preferences
or leave the fractional scroll restore pending. Save and byte replacement retain
the current position; deleted pages
clamp it. Save As copies the position to the adopted identity. Disposal flushes
the last position before releasing subscriptions. If the shell has already hidden
or detached the iframe, zero-size geometry and its reset scrollTop must not
replace the last captured visible position.

- `PDF current-page tracking ignores tall comment margins after clamped navigation`
- `PDF facing view shares mixed-size row geometry with fit and page coordinates`
- `PDF keyboard navigation respects form, editor, dialog and button ownership`
- `PDF reading state survives save, clamps deleted pages and tolerates corrupt or full storage`
- `PDF reading storage bounds file identities and flushes the latest capture on disposal`
- `PDF Save As reading restore preserves custom zoom and fractional scroll from fresh frame defaults`

## Edit-mode keys and text commands

In edit mode the editor's own keys are Undo (Ctrl+Z), Redo (Ctrl+Y, Ctrl+Shift+Z),
Save (Ctrl+S), Duplicate (Ctrl+D), Select all (Ctrl+A), Merge (Ctrl+M), Delete and
Escape. Ctrl+F opens the same Find bar as outside edit mode. The PDF editor has no
shortcut overlay and no find-next key of its own, so Ctrl+G, F3, F1 and ? stay the
browser's: edit mode does not claim them. Any save the user starts (Ctrl+S, the shell's
Save, quick access) first ends the text edit in progress, as a click elsewhere would,
so the saved file has the wrap that ending the edit applies. A background save leaves
the caret where it is.

The caret keeps its place in the text each time the box is drawn anew, on every line: right after
a line is broken for its width the box shows plain text until the page is read again, and a line
end counts as one character there too. Where a wrap makes two spaces one line end the caret stays at
its letter (`keeps the caret at its letter where a wrap makes spaces one line end`, `round-trips
every offset through the line ends of plain text`, `apps/pdf/tests/app/text/overlayPainter.test.ts`;
`pdf words replaced across a line end stay in the paragraph`, `e2e/web/pdf-edit.spec.ts`).

A word an input method is still composing is no edit until it ends, but it is not lost: it
lands as it stands when its page is unloaded and before the document is
serialised (a save, a recovery copy, a document operation; `commitComposition`). After a
background save the input method goes on in the same box, and the finished word is the next
edit. Tests: `PDF text overlay keeps a word still being composed when its page unloads` and
`… when the document is saved` (`apps/pdf/tests/app/edit-overlays.test.ts`), `a word an input
method still composes is kept when its page scrolls away` (`e2e/web/pdf-edit.spec.ts`).

Wrap decides what a line does that grows as it is typed: off (the default), it widens to the
right; on, it is broken again within the box. An edit that takes out a line end of a paragraph
(words replaced across it, Delete at the end of a line) joins two lines the document had
broken, so with Wrap off as well they are broken again within the width the paragraph had, in
the same undo step, when they would be wider. Only a line that is too wide is broken. The words
with no room go before those of the next line when the document had broken the paragraph there for
its width only and the next line's first word still fits after them; else they get a line of their
own and the lines below move down. So words run on line by line, and the first line that has room
for them is the last one changed; every other line keeps its objects. Every line keeps its own
left edge, as lines are centred, indented or hanging in a list: what is broken off a joined line
goes to the edge its words had before, what is broken off another line to that line's. A justified
line that takes words in or gives them away is not stretched again: its words keep their gaps, and
the new gap is one space wide. Undo brings back the page's own objects in their order. Tests (`apps/pdf/tests/app/cov-edit-text-overlay.test.ts`): `Wrap: off breaks lines that
an edit joined within the paragraph's width, while typing` and `… when the edit ends`, `Wrap: off
leaves an edited run that outgrew its box as it is`; `…: a joined line too wide is broken, its
rest at the edge its words had, the others stay` for centred lines, a first line indented and a
hanging list, `words with no room run on, and the first line that takes them is the last one
changed`, `lines nobody edited keep their objects and places`, `a line end taken out gives the old
lines back`, `before a hard line end the rest gets a line of its own`, `justified lines lose no
letter and keep their gaps`, `Undo of a wrap brings back the same objects in the same order`
(`apps/pdf/tests/engine/text/joined-line-edges.test.ts`); `pdf words replaced across
a line end stay in the paragraph` (`e2e/web/pdf-edit.spec.ts`).

**Text read into boxes** (`LineGrouper.ts`). Objects on one line are one text when no more than a
space is between them. A space is read where the ink of two objects stands more than 0.2 em apart
and the pen moved at least 0.1 em from the end of the first to the start of the second, the limit
of Poppler and PDF.js too: a typed text is one object a letter, and the ink of a `1`, an `l` or a period ends far
before its width. The letter spacing that the file sets (`Tc`) is taken off the pen's way first, so digits set
wide, an object each, are one number (2027-01-02). PDFium has no call for it: a letter is written twice into the object
on a second copy of the page, and what it takes beyond its advance is the spacing (`letterSpacing.ts`). The copy is
loaded only for a gap that the letters within the two objects do not already show to be wider than their spacing.
So a digit typed after such a text stays with it too. Left: letters that an edit places one by one have no `Tc` of their
own. Slanted and turned text goes by its ink alone. Which objects are one line goes by the ink too, so
that table cells stay apart; farther off, an object still belongs to the line when the pen moved from the last letter by
no more than one space (0.35 em; spaces drawn at the end of a cell do not count): a typed space is no object in the
file, only this way of the pen. So a word typed after a `1` in a title of 24 pt and more stays in it. A rule or the side of
a box in such a wide gap keeps the two apart (a grid drawn as one path is not seen).
Left: large titles in a monospaced font, whose space is wider (0.6 em), and with wide letter spacing. Tests
(`apps/pdf/tests/engine/text/typed-digits.test.ts`): `narrow letters typed in … stay one word` in six
fonts, `digits an object each and … read …`, `a 1 typed after a letter-spaced number stays in it`, `a cell that ends in a space stays apart from the next cell`, `a word typed after a 1 in a large … title stays in
it`, `large cells with a space drawn in the first stay apart`, `large cells with … between them stay
apart`, `a slanted text keeps its space after a 1`, `a space drawn after a 1 in a large heading is not read twice`, `digits typed beside … stay with it` for
Chinese and Hebrew. Compared on 2,125 real PDFs (6,073 pages, 2027-01-01): 356 pages read otherwise, none
with other letters or another number of boxes; 1,990 words that Poppler does not have are gone, and 68 that
it has.

Which line ends the document made for its width only is decided once, when the page is read
(`lineWords.ts`, `softStart` of a line): the first word of the next line (character, in Chinese and
Japanese) had no room there, measured from the places of the letters against the right edge of the
paragraph. In doubt a line end is meant as it is: in a paragraph narrower than 12 em, beside a gap
of more than 2.5 em (two cells) or leader dots, before a list mark, after a hyphen, and in
right-to-left text. An edit carries the marks along; a line end typed with Enter is always meant.
Tests (`apps/pdf/tests/engine/text/soft-line-ends.test.ts`): `a line whose next word had no room ends
softly`, `cells, list items, contents lines and hyphenated ends are hard`.

Lines that an edit joins or breaks (Delete at a line end, words replaced across it, Enter) keep
their bold and coloured words: the page's own text objects move to the line they are in now
(`lineObjects.ts`). An object that is broken in two is cut, not typed again (`splitObject.ts`):
PDFium loads the page once more for a copy of it, and its redaction takes the letters of the other
half out of each copy, so both keep their codes, kerning, font and colour, also letters that no
font at hand could write. The cut counts only when the halves have exactly the letters of the
object, each at its place; else, as within a glyph that draws two letters, the object stays whole
and the break is refused with the message that the edit was not applied: no letter is lost that
nobody deleted. Undo puts back the same objects at the same places. Tests: `an object cut in two
keeps its codes, kerning, font and colour`, `an object cut twice, moved and undone is the page's own
object again`, `an object that cannot be cut exactly stays whole, and Enter in it is refused with
nothing to undo`, `Enter cuts an object also when PDFium leaves a gradient of the page out
of the content it writes` (`apps/pdf/tests/engine/text/joined-line-styles.test.ts`), `Enter in a Hebrew line
keeps every letter` (`apps/pdf/tests/engine/text/undrawable-letters.test.ts`).

An edit of a text counts as done only when the page then has the text asked for: whichever way it is made, the
objects it wrote are read back by their fonts' own maps, and together with the objects that stayed they must have
the letters of the new text. Anything else puts the same objects back where they were, and the edit is refused with
the message that it was not applied (`EditTextCommand.apply`, 2027-01-01). It holds for a letter no font at hand can
write, and for the letters that stay when their object is written anew, as in Hebrew and Arabic words whose own font
reads from the right: one Backspace took the whole phrase off the page. Undo of every edit puts back the page's own
objects too, also in turned text. Tests: `a letter deleted in a Hebrew word of … takes no other letter with it`,
`a letter that the page would not have afterwards refuses the edit: …` (the same file).

A letter that the line already has can always be typed again: when neither the font of the text round it nor a
font at hand has the letter, it is written in the font it stands in on that line, with that font's width, and read
back like any other (`lineFonts.ts`, 2027-01-01). Only a font with its program in the file is taken. Tests: `a letter
the line has in a font of the file is typed again in that font, with its width`
(`apps/pdf/tests/engine/text/undrawable-letters.test.ts`), `letters the line already has stay when a font cannot be
had` (`apps/pdf/tests/app/typing-while-font-loads.test.ts`).

A letter typed at the end of a line stands where the pen is after the one before it: a full-width
comma, stop or bracket takes its whole square, not only its ink (`a full-width stop typed into a line
takes its whole square, not only its ink`, `apps/pdf/tests/engine/cjk.test.ts`).

Letters typed in the place of others stand where the same line, written by the maker of the file, would
have them (2027-01-01, `apps/pdf/tests/engine/text/typed-places.test.ts`):

- The width of a letter is measured on the page along its line. The box PDFium gives round a turned letter is upright: an
  upright side text gave its line height as the width of the same letters in a heading (`in a heading beside text …` and
  `in a line …`, turned left, right and by 30°).
- It is measured at the size the letter has on the page, also in a form XObject that draws its text smaller, as the
  PDFs of some web services do: their words were squeezed over one another (`in text that a scaled form holds`).
- In a line with letter spacing, which InDesign and Acrobat give most text, every letter of a word counts with
  its spacing, and a line whose first word was deleted still begins where it began
  (`in the middle and at the start of a line spaced by …`).
- The end of a line is the end of its last letter as drawn: the letters of a justified line stand further apart than
  their widths add up to, and a word typed there touched the last one (`at the end of a justified line`). Letters
  drawn as one glyph, as of a Hindi syllable, end where its ink does (`after a syllable that is one glyph`).
- Near 45° the box of a letter does not tell its width, so nothing is measured there: the way to the next letter would
  bring the spacing of a watermark into other lines (`in a heading beside a spaced watermark turned by 45°`).

Typing never stops for a font. A letter the text's font lacks may have to wait for its font
(fonts.md, PDF editor); whatever is typed, pasted, composed or deleted in the text box meanwhile
goes into the box at once and into the document in the same order, once the font is there. The
box does not go back to the document's text before that, also when it is left and entered again.
Undo, Redo, Duplicate, Merge and every key outside the box wait, as they would act on a text
that is not in the document yet. When the font cannot be had, only the letters that no font at
hand can draw are taken out; every other letter typed goes into the document, and the message names
those left out (2026-12-25). What was to take the place of text is refused whole, with the message
that the edit was not applied, so that the text is not lost for a part of the new one. Either way
the box shows the text the document has again.
A box always shows its run's text, with what was typed in it while that waits; this holds
for a box that first appears or scrolls back into view meanwhile too, so the next letter never
replaces the line. Tests (`apps/pdf/tests/app/typing-while-font-loads.test.ts`): `every letter
typed, pasted or deleted while a font loads is in the text, in order`, `a box that appears while a
font loads has its line, and a letter typed is added to it`, `a box scrolled away and back while
its text waits for a font shows what was typed`, `a box left and entered again …`, `two boxes
typed in by turns …`, `letters typed in the middle keep the caret, and Undo waits for them`, `a
word composed while a font loads …`, `a word an input method composes while the font arrives goes
on`, `another document opened while a font loads has its own text only`, `a font that cannot be
had: the message says so as the box goes back to the text of the document`, `a font that cannot be
had takes out only the letters that need it`, `a font that cannot be had: what would take the place
of text is not put in, and the text stays`, `letters the line already has stay when a font
cannot be had`, `a box left before the font fails …`; `letters typed while a fallback font loads
are all saved` (`e2e/web/pdf-cjk.spec.ts`).

These letters, copy, cut and paste, and the viewer's H (hand) and V (Select) follow the keyboard
layout (quality.md, Shortcut letters). With Alt they are no shortcut: AltGr types letters.

- `PDF H and V choose the hand and Select on any layout and with Caps Lock, not with Alt or Shift`
- `edit-mode letters work on a layout without Latin letters, and AltGr still types its letter`

Page Up, Page Down, Home, End and Ctrl+Home/End move through the document in edit mode
just as they do outside it (the viewer's page keys; the editor has none of its own).
While the caret is in a text run they stay with the text.

Change case: UPPERCASE and lowercase convert every letter; Title Case capitalises each
word and lowercases the rest of it; Sentence case lowercases the text and capitalises
the first letter of each sentence, like the Docs editor. One choice is one undo step
for the whole selection.

- `edit mode leaves Ctrl+G, F3, F1 and ? to the browser and Ctrl+F opens the Find bar`
- `Sentence case rewrites every selected run in one undo step and saves the text`
- `a user save ends the text edit in progress before the bytes are taken`
- `Page Down and Ctrl+End move to the next and the last page in edit mode`
- `Page Down with the caret in a text run stays with the text in edit mode`

## Long documents: page thumbnails

A page thumbnail holds a live render only while it is within 300 CSS pixels of
the visible part of the Pages panel. When it scrolls farther away its pending
render is cancelled and its canvas is released back to an empty, correctly sized
placeholder; scrolling back renders it again through the shared render queue.
The panel's height, order, selection, drag and context-menu behaviour do not
change. Before this, every thumbnail passed kept its bitmap: 186 live canvases
(61 MB) after 75 screens of a 320-page document at 2x; now 6 (2 MB).

Offscreen thumbnails reserve space at their page aspect ratio. Reopening the
result of an edit does not queue or cancel work for thumbnails already offscreen.

The panel makes its thumbnails in blocks of 50 pages: those within 600 pixels of the view,
the current page's, that of a page being dragged, and the one with the focus with the one on
each side of it (`besideFocus`, `@gladoffice/ui/in-view`), so that Tab goes on to the next page.
An empty box as high as its thumbnails stands for each other block.

- `a long document makes only the thumbnails near the view, the current page and the one with the focus`
- `Tab goes on from the thumbnail with the focus after the Pages panel was scrolled away`
  (`e2e/web/long-lists.spec.ts`)

- `PDF rotation updates the page shape without restarting offscreen thumbnails`
- `PDF thumbnail releases its render when it leaves the viewport and renders again on return`
- `PDF page thumbnails keep live renders near the viewport on a 320-page document`

## Pages panel context menu

Right-clicking a thumbnail acts on the selected pages when that thumbnail is one of
them, else on that page alone; Insert before/after are relative to it. Right-clicking
empty panel space acts like the ribbon: on the selected pages, else the current page,
with Insert before/after relative to the current page. Duplicate with no pages does
nothing and adds no undo entry.

- `PDF Pages panel menu on empty space rotates, duplicates and deletes the selection or current page`
- `PDF Pages panel menu on empty space inserts relative to the current page`
- `PDF page duplicate with no pages leaves the document and history unchanged`

## Canceled stage pointer gestures

A `pointercancel` abandons the stage's active rectangle or hand-pan gesture. It
clears the rectangle preview and panning state without treating cancellation as
release: canceled Link/Sign gestures must not open dialogs, and canceled area
redaction gestures must not mark content. Later move/up events from the canceled
gesture do nothing. A fresh gesture still works, and ordinary `pointerup` retains
its existing rectangle conversion, visible/invisible signature and pan behavior.
This does not change document mutation authorities or global touch-scroll policy.

- `PDF stage pointer cancellation abandons rectangle tools without committing`
- `PDF stage pointer cancellation does not open an invisible signature dialog`
- `PDF stage pointer cancellation ends hand panning and permits a fresh gesture`

`apps/pdf/tests/app/pdf-stage-pointer-cancel.test.ts` uses real DOM PointerEvent
instances against the mounted production stage, real PDFium page geometry and
the existing stores. Canvas worker painting is stubbed; the test is not a browser
or actual-device touch acceptance result.

Dragging an edited text run (its frame or Ctrl+drag) listens on the window for the
rest of the gesture. A `pointercancel` ends that drag without moving or selecting
the run, and unmounting the run mid-drag removes its window listeners.

- `PDF text drag ends on pointer cancel without moving the run`
- `PDF text drag listeners are removed when the run unmounts mid-drag`

## Heading navigation

Embedded bookmarks retain their existing editing controls and take precedence.
When absent, a bounded PDFium text/geometry scan generates a read-only heading
tree. The adapted legacy algorithm weights body size by text length, groups
wrapped headings, rejects repeated headers and ambiguous size distributions,
and uses size tiers for nesting. It navigates to the heading baseline without
writing bookmarks or dirtying the file. Page/text revisions invalidate the
result; canceled, disposed or replaced document scans cannot publish later.
Each expand/collapse toggle is named `view.subheadings` (the heading title names only
its navigation button), and the tree indents on the logical start side, so it
mirrors in right-to-left languages.

- `PDF generated outline groups wrapped headings into nested size tiers`
- `PDF heading outline ignores repeated headers and ambiguous size distributions`
- `PDF heading outline toggles have their own name and indent on the logical start side`
- `PDF bookmark fallback navigates to heading geometry without changing document bytes`
- `PDF embedded bookmarks win and stale heading scans cannot replace a new outline`

## Geometry and persistence contract (P03/P04)

Rows reserve 24 CSS pixels around the stage and 16 between pages/rows. A margin
slot, when supplied, belongs to its page and participates in row fitting and total
width. Absolute page wrappers remain exactly the rendered page width; overlays
never receive spread-space coordinates. Navigation fractions refer to displayed
page height; saved fractions refer to the row height. A selected second page stays
selected while its row is visible.

Reading records use a versioned LRU list (100 file IDs, 64 KiB maximum), ignore
malformed values, and never store filenames or document content. Captures update
an in-memory record immediately and debounce storage by 250 ms. Explicit flush
and stage disposal persist the latest record, including before a Save As copy.
The host must provide a stable readingKey from OfficeFile.id; no key means no
persistence. Before adopting Save As, copyReadingPosition(oldId, newId) copies
the latest captured state. The host flushes before document teardown.

Heading scans process at most 200 pages, 1,000,000 characters in total, 20,000
characters per page and 10,000 lines, yielding between pages. Generated nodes are
limited to 500. Cancellation is checked before reading and after every yield;
partial scans are bounded suggestions and do not alter embedded bookmarks.
