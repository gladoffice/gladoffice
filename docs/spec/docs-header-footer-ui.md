<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs header, footer and note UI

The contextual header/footer ribbon, continuous-flow edge strips, and footnote/endnote
lists use Svelte. The temporary React adapters retain their public exports. The
framework-free header/footer renderer and subeditor remain responsible for rich
document content; page fields, tables, drawings and note numbering are not flattened.
Edge strips retain their textbox overflow class even before anchor coordinates are
available.

The ribbon retains both strip menus, all six page-number positions, current-position
PAGE and NUMPAGES fields, number formatting/removal, DATE/TIME, navigation, section
linking, first/even variants, and both distances. Distances retain exact twips and the
0–31680 bounds. A live permission change disables every editing command while keeping
Close available. Existing locale keys cover all 21 languages. Pressing Enter in a
distance field commits its value and may blur only that originating input. If
committing synchronously returns focus to the active header/footer subeditor,
that editor retains focus, its draft and the contextual ribbon.

An editing session belongs to a stable document/section/variant owner token. A normal
subeditor exit commits changed rich content; permission loss, owner replacement and
component disposal discard unfinished edits. Language, label and ordinary value-prop
updates preserve the current editor, selection and draft. A consumed edit-request
nonce does not reopen a discarded editor. The root passes stable memoized owner tokens
(for example memoized Symbols) to the edge strips and `canEdit` to the ribbon and note
lists; adapters default to legacy permissions.

Note actions retain the existing hover affordance. The browser note scenario
scrolls to and hovers the note row, verifies that its Edit/Delete buttons are
visible, and activates them through their accessible names. Editing a note must
preserve its body reference and body text in the saved DOCX; deleting the note
must remove both the saved note and its reference while preserving body text.

Acceptance criteria (test names):

- `dispatches every header/footer menu action and closes its owned menu`
- `retains navigation, section flags and first-section link restrictions`
- `guards editing commands after permission loss and keeps Close available`
- `keeps distance drafts and focus across all 21 languages and clamps commits`
- `keeps the header subeditor open when a distance commit refocuses it synchronously`
- `keeps the footer subeditor open when a distance commit refocuses it synchronously`
- `closes an open header/footer menu with Escape`
- `renders rich strip content through the shared DOM renderer without React`
- `renders page fields, tables, drawings and geometry exactly as the shared renderer`
- `edits rich content with the active core subeditor and commits once on exit`
- `preserves the editor, selection and draft across all 21 live languages`
- `keeps the subeditor active while a ribbon control owns focus`
- `discards drafts on permission loss, ownership change and disposal`
- `does not reopen a discarded session for an already consumed edit request`
- `hands the active session to the next strip before announcing its handle`
- `commits a shared save event once and removes its listener on disposal`
- `commits Escape once and ignores Escape during composition`
- `updates header/footer bridge callbacks and disposes its owned editor without committing a stale draft`
- `preserves public tool and note exports with live permission updates`
- `keeps footnote numbering in full-list order and honors supplied numbering`
- `retains endnote anchors, roman marks and unmarked empty notes`
- `preserves keyed note focus and text across all 21 live languages`
- `guards note edits and deletion after permission loss or note removal`
- Browser: `edits a header, inserts page fields and switches to the footer`
- Browser: `retains header variants, distances and first-section link restrictions`
- Browser: `edits and deletes footnotes through the Svelte note list`
- Browser: `inserts Date and Time into the active header and saves without changing the body`

Focused unit tests cover component behavior and the existing core suites retain
field/section/table geometry coverage. Browser tests run through the integrated Docs
root, with the existing rich document and print tests covering export invariance.

## General field insertion target

The general Insert Field action resolves the currently active subeditor at invocation,
falling back to the owning main editor. A live permission getter must allow the edit;
both the owner and chosen target must be alive and editable, and the target must support
the `instrField` mark. The shared field insertion helper preserves the instruction and
cached result, clears the stored field mark, and returns whether document content changed.
A denied or unsupported active target never redirects the write into the body. The
active-editor registry already removes disposed subeditors before target resolution.

Acceptance criteria (test names):

- `inserts a body field with its instruction and cached result and supports undo`
- `inserts into the actual active header/footer editor without changing body content or history`
- `evaluates live permission for every field insertion`
- `rejects a read-only owner even when its active header/footer is editable`
- `rejects a read-only active target without falling back to the body`
- `rejects a destroyed owner before accessing its editor state`
- `rejects an unsupported main or active schema without mutation: main`
- `rejects an unsupported main or active schema without mutation: active`
- `returns false when the editor rejects the field transaction`
