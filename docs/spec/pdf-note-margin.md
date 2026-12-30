<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF page comment margin (P05 / PDF-077)

## Authority and scope

The page margin is a second view of the current PDF annotations, not a pending
annotation overlay or a new history store. Root notes and their `/IRT` replies
come from `pageAnnotations`; stable `/NM` names identify targets across document
replacement and annotation-index shifts. Every commit uses `annotationActions`
and the existing document history. Local draft text is UI state only. Dates use
`fromPdfDate`. PDF content is never translated or recolored for the theme.

A margin thread is a comment: a Text note (even an empty one, so it can be typed
into), or any other annotation whose root carries text or has replies. Textless
stamps, check/cross marks (PDF-116), drawings and bare highlights stay off the
margin and reserve no margin space, as in the legacy note margin, which showed only
notes. The sidebar comments list still lists every annotation. In the list, on the page and in the
properties a selected annotation is known by its place and its name together, as other programs
leave the name out or give it twice (`a selected note is that note alone`,
`apps/pdf/tests/app/annotation-duplicate-names.test.ts`).
After an edit or an undo the selection finds its note by the object number in the file, and is empty
when that note is no longer on its page (`the selection stays on its note, named %j, when others go or
come back, and goes with its page`); a reply stands under the note its `/IRT` names (`a reply stands
under the note it answers, not under others of that name`).

`comment-threads.ts` groups existing records and resolves named targets; malformed
or orphaned reply chains remain readable without looping. Nameless imported
annotations are displayed and can be explicitly prepared through the existing
annotation authority before margin editing. The margin does not invent a temporary
PDF ID. Without the host preparation callback they remain safely readable.

## Typed host boundary

`CommentMarginProps` accepts a stable `documentKey`, `lang`, localized `labels`,
`threads`, page-local CSS-pixel `anchors`, `pageWidth`, `side`, `selectedName`,
`canEdit`, `onSelect`, `onMutate`, and optional `onHeightChange`. The Svelte stage mounts the
margin directly, without locale/zoom/revision keys. The stable key changes only when a different file/session is opened, never
on annotation history replacement, rotation, locale or Save As.

The host projects each thread root's rectangle using `rectToDevice`, including
CropBox and rotation. An anchor is the midpoint of the rectangle's outward-facing
edge. The geometry helper emits a card position and leader line in the same page
coordinate system. Constants reserve a 280 CSS-pixel card and 24-pixel gutter.
Single pages use the right margin; facing pages use the outward side. PageStage
reserves each row's reported margin height, and page/margin mount identity remains
stable when switching between single and facing layouts or virtualizing canvases.

A mutation request carries `documentKey`, persistent annotation name, page index,
and `update`, `reply`, or `remove`. Immediately before forwarding, the host checks
that the document/session and current annotation permissions still match, resolves
the name in current `pageAnnotations`, and forwards its current index through
`annotationActions`. Missing/ambiguous targets and stale documents return false.
The common document pipeline must also reject a switched document during any
asynchronous flush. Root owns this integration boundary.

## Layout and editing

Cards are keyboard reachable and have labeled edit/reply/delete controls. A card
selects the same target as the sidebar and annotation pin. Selecting a reply
highlights its containing thread. Selection updates do not steal textarea focus.
Margin pointer and keyboard handling prevents page drawing/panning/navigation
from consuming editor interaction; typing and IME keep native textarea semantics.

The active editor remains mounted under a stable thread key. It keeps draft,
caret, focus, and its offset from the annotation anchor across language, geometry,
thread refresh and sidebar selection changes. Other measured cards avoid it and
each other. When earlier cards cannot fit above an active editor, they move below
it rather than displacing it or overlapping it. Dense margins extend the row.
ResizeObserver reflows after label/content wrapping without recreating editors.

Only explicit Apply/Reply commits; Cancel or Escape discards that editor's draft.
Ctrl/Cmd+Enter submits unless IME composition is active. Failed/rejected writes
retain the draft and expose a localized error. Busy saves reject duplicate submits
without disabling the active textarea or stealing focus. A later draft typed while
a save is pending is not cleared by the older response. A document switch clears
old drafts and ignores late responses. Read-only transitions preserve drafts but
prevent commits. Removing a saved root/reply is the existing undoable operation.

## Acceptance criteria

- `PDF comment cards align with page pins and avoid overlap while the active draft stays anchored`
- `PDF comment threads reuse annotation names and preserve orphaned and nested replies`
- `PDF comment margin leaves textless marks and stamps out but keeps notes and markup comments`
- `PDF margin and sidebar edit the same saved thread with reply and delete undo`
- `PDF comment drafts and leader lines survive zoom, facing view and live language changes`
- `rejects a stale document and a missing or locked annotation before dispatch`
- `retains a failed edit and blocks duplicate save requests`
- `does not erase text typed after an older successful reply submission`
- `preserves draft, caret, focus and leader endpoints across live language, zoom, spread and sidebar changes`
- `keeps drafts on permission changes and does not submit during IME composition`

Focused helper/component/pipeline tests cover these contracts. The dedicated
browser test exercises the production margin and sidebar and reopens saved PDF
bytes. Browser/build acceptance is performed by the integration owner; unmounted
components are not a completed production feature.

## Imported identity and recursive deletion follow-up

Preparing an unnamed imported thread is an explicit undoable annotation action,
not a read-time PDF rewrite. `annotationActions.ensureName(pageIndex,index,guard)`
assigns missing `/NM` values only within the target's connected `/IRT` component,
using native linked-annotation indices to avoid ambiguous names. It returns the
target's persistent name. An already named target does not add history. The
margin's optional `onPrepareTarget({documentKey,pageIndex,index})` callback exposes
this action before opening an edit or reply; it rejects stale document/permissions,
and the draft then uses the new persistent thread key. Existing named IDs stay
unchanged. Adding a reply also ensures a persistent parent inside the same reply
operation. Removing a root or reply deletes all its descendants, following native
links with a visited set and descending index deletion; unrelated annotations with
duplicate names survive. Both changes reopen correctly and undo in one step.

- `PDF imported comment preparation assigns persistent IDs atomically and undo restores unnamed bytes`
- `names an imported parent when adding a reply, retaining the actual IRT reference`
- `removes all nested descendants without matching unrelated duplicate names`
- `terminates on cyclic imported IRT links and removes the connected descendants`
- `PDF annotation creation rechecks the supplied guard through asynchronous commit boundaries`

## Production mount

`CommentedPageStage` is the production wrapper that reads current annotations,
permissions, reading identity, page revisions and live locale, then supplies
`PageStage.pageComments` and outward `pageMargins`. PageView mounts the Svelte
margin independently of render-window activity and PDF editing overlays. Its
component identity stays stable across `PdfDocument` replacement, page rotation,
facing view and locale changes. Only a new source generation resets draft state.
The wrapper captures the native source at render time and supplies mutation-time
permission/document guards to both preparation and annotation mutations.
A page is loaded for its comments only when its annotation list names one that is not a
link, a form field or a popup window: loading parses the whole page, and doing it for every
page held the window for 13 s after each change to a 5,000-page document. Reading a page's
comments releases a PDFium page it had to load, so a long document does not keep every page
loaded. Computing thread anchors also releases pages
loaded only for coordinate conversion, including documents with comments on every
page, and retains pages already in use by the viewport. The margin geometry it
passes to `PageStage` keeps its identity until threads, facing view or measured
heights change; selection, zoom and locale changes do not relay out the rows.

- `PDF mounted page comments preserve drafts through real stage layout and document replacement`
- `PDF mounted page comments save through the current annotation pipeline and reject revoked permission`
- `PDF mounted margins reserve outward spread slots without dirtying document bytes`
- `PDF comment margins read every page without keeping its pages loaded`
- `a page with only links and fields is not loaded for its comments`
- `PDF comment anchors on every page release offscreen pages and preserve visible comments`
- `PDF comment margins keep their layout when an unrelated selection changes`
