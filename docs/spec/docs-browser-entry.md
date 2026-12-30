<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs native browser entry

The production browser entry mounts the complete Svelte Docs root in the existing
isolated iframe. Its injected file host uses the shell's open, save and export
capabilities. The legacy React AI surfaces remain a separate optional boundary
until phase 9b. No React document root or ribbon is mounted by this entry.

Browser spelling uses the editable element's native spelling attribute. Opening
a document or enabling spelling never pauses selection observation, consumes the
user's keystrokes or injects native keystrokes. The first pointer selection remains
available to immediate ribbon commands. Enabling spelling retains an existing range,
leaves ordinary typing keydown and keypress uncancelled, and observes the next pointer
selection without waiting for a native spelling response. Spelling suggestions come
from the browser's own context menu (Shift+right-click).

A mouse press that also focuses the editor (the first click after the shell or
another frame had focus) places the caret where it was pressed, in every browser
and however long the button is held. Firefox reports that selection only when the
button is released, while the editor restores its previous selection shortly after
gaining focus; the editor reads the pressed selection before that restore. A
press inside the selected range, a modified press and a double click keep the
browser's own handling.

The browser moves its selection at once, and the editor reads it a moment later. A change of
the document in between (the pages laid out again) wrote the old caret back over it, in
Chromium and Firefox; such a change now takes the pressed place along (measured 2026-12-26:
a redraw without a change, or one later in the press, loses nothing):
`Docs change of the document before the press is read takes the press along`
(`packages/docs-core/tests/press-selection.test.ts`).

On a busy page a click and the keys after it wait together, and the browser runs the
keys before it reports the click's selection (`selectionchange`). In the body, text
boxes, headers and footers the editor therefore reads the browser's selection itself
when the mouse button is released and before a key, a paste, a cut or a copy is
handled, so the edit, a pasted format and the menu of Shift+F10 belong to the click. It
does not read during a composition, and a selected object or cell range stays selected.

- Unit (`packages/docs-core/tests/press-selection.test.ts`): `Docs <event> acts on the
selection the browser has, before any handler sees it`, `Docs key of an input method
leaves the selection to the composition`, `Docs key keeps a selected node, which the
browser shows as a range`
- E2E (`e2e/web/docs-busy-keys.spec.ts`): `Docs keys pressed after a click on a busy page
edit where the click was`, `Docs menu key pressed after a click on a busy page opens the menu
of the click`, `Docs format pasted after a click on a busy page goes where the click was`

Recovery captures never close an in-place edit. While a header, footer or text box,
or the text of a caption, contents line, nested table, equation or chart, is being edited in a
focused editor, the entry reports `gladofficeWeb.isEditing()` and
the runtime defers the recovery capture; the end of that edit dispatches
`gladoffice-edit-finished`, and the runtime asks the shell to capture again. Body text
edits are captured without waiting. What is typed in such a place is an edit from its first letter
(`countOpenText`, `active-editor.ts`): the tab is unsaved, a Save writes it and closing asks
(2026-12-30).

Child editor props follow the editor object identity. Document transactions still
refresh live formatting and history state, but do not recreate child subscriptions
or reset a captured paste, format-painter payload or picture dialog. The native
root must preserve the existing paste-options browser acceptance: reapplying the
captured clipboard format remains available and independently undoable.

Untouched DOCX files return their exact source bytes and metadata. Serialization
does not acknowledge persistence. The handle accepts `saved(file)` and the
iframe's `gladoffice-save-complete` event, adopts the matching captured snapshot,
updates the filename, and preserves content and undo history. Edits made during
persistence stay dirty. An acknowledged saved archive becomes the exact-byte
baseline for subsequent clean captures. Notifications from another document or
after disposal are ignored.

Save and Save As from the Docs UI (quick access, File menu, shortcuts) only ask the
shell to save (`DocsHost.requestSave`); the shell then captures the document once.
Docs does not build a DOCX of its own before asking, and starts no automatic save of
its own: the shell's recovery autosave covers that.

HTML export goes through `context.exportFile` or the platform export capability;
cancelled exports report cancellation and do not change the source identity or
recent documents. Live shell language and provider changes update existing
components without rebuilding the document. Disposal releases the controller,
observers, listeners and only the `__gladofficeDocs` automation hook owned by this mount.
Failed preferences or UI initialization releases the same resources before the
mount rejects. Language changes received during asynchronous initialization are
retained and applied before the first document surface becomes interactive.
Persistence notifications must match the current source identity as well as a
captured payload; a foreign file with identical bytes cannot rename this editor.
Capture and acknowledgement share a serial queue. A capture requested after a
persistence notification waits until the saved baseline has been adopted. Recovery
captures return current bytes without retaining a persistence receipt; only user
save captures can be acknowledged by the shell. Only the latest user save capture waits
for an acknowledgement: the shell runs one user save at a time, so a newer user
capture releases an earlier unacknowledged one (a cancelled or failed save) instead
of keeping its document snapshot until the next successful save. Byte buffers passed from another
frame or realm are accepted by type, while ordinary arrays and other views are rejected.

Markdown imports use the existing enriched-document session. The host keeps the
source file separate from its editing DOCX, returns source bytes on untouched
saves, and pairs captures with persistence receipts. Unsupported saves report
diagnostics without replacement bytes. The browser entry enables the native Markdown controls for Markdown sources
only, and those controls serialize semantic changes back to Markdown. Source/visual
routing follows its separate contract. Saving commits pending in-place edits before
capturing the source document and its receipt, as the DOCX save path does.

Errors the shell shows from this entry are in the user's language: a file name Docs
cannot open, a Word file with an encryption it cannot read (docs-encrypted-files.md), a save requested before the document has
loaded or after it closed, and a Save As type Docs cannot write. Each has a string key;
the message follows the language current when the error is raised.

Acceptance criteria:

- `Docs browser entry reports open and save failures in the user's language`
- `Docs browser Save asks the shell without serializing the document first`
- `Docs browser entry releases an unacknowledged capture when the next user save captures`
- `Docs browser spelling preserves immediate selection and keyboard input after enabling`
- `Docs first press into an unfocused editor keeps the caret at the press`
- `Docs press after a pending focus restore moves the selection to the press`
- `Docs press inside the selected range keeps the range for dragging`
- `Docs press keeps modified, repeated and secondary presses with the browser`
- `Docs press announces the selection the browser placed before a focus restore runs`
- `Docs recovery waits while a header, footer or text box is edited in place`
- `text still being typed in <a block shown by its fields, a nested table, an equation> is unsaved, puts
the recovery copy off and is in the saved file` (`apps/docs/tests/open-text.test.ts`)
- `keeps the header editor open while recovery waits for the edit to end`
- `Docs browser entry mounts the native Svelte root and preserves untouched bytes`
- `Docs browser entry adopts saved identity without resetting undo or cleaning later edits`
- `Docs browser entry handles iframe saved events and rejects foreign acknowledgements`
- `Docs browser entry exports through the shell and preserves cancellation`
- `Docs browser entry changes language and AI availability without replacing the document`
- `Docs browser entry releases its editor and legacy bridge on disposal`
- `Docs browser entry preserves Markdown source and saves semantic edits as Markdown`
- `Docs browser entry cleans up when theme settings initialization fails`
- `Docs browser entry cleans up when aiPanelPrefs settings initialization fails`
- `Docs browser entry retains language changes received while preferences are loading`
- `Docs background captures preserve pending user save receipts for docx`
- `Docs background captures preserve pending user save receipts for markdown`

- `Docs browser entry accepts byte buffers from another realm and rejects invalid payloads`

- `Docs browser entry wires Markdown tools to source-format saves`
