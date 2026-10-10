<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs queued AI edits acceptance

This covers the inherited panel queue card in DOCS-242. The existing AI panel
remains a temporary React boundary; these component tests do not establish a
Svelte panel migration, full-root wiring, browser layout or provider behavior.

Tests reuse the AI action fixture with the actual panel, editor, anchor plugin,
agent loop and browser AI bridge. The harness owns queue state and connects the
panel's existing callbacks to the same anchor helpers used by the host. Only
provider completion and settings storage are mocked; any fetch fails.

Clicking a live row locates its current anchored passage after document edits.
Editing an instruction commits a trimmed nonempty value on Enter or blur,
preserves the anchor and respects the existing input limit. Escape and blank
input keep the prior instruction. Removing a row drops only its queue item and
anchor. Clear first asks for confirmation; Cancel keeps every item, and confirming
removes all items and anchors without changing document content or undo history.

Batch Send resolves current anchors and block indexes at activation, includes
only live passages in bottom-up order, and sends one user instruction for the
batch. The usual document and current-selection context may follow that explicit
instruction; the batch's target list and chat echo stay tied to the queued
passages. Its chat echo follows queue order without a separate selection quote.
Orphaned rows show their captured label,
cannot be located and do not enter the request. All consumed entries and anchors
are removed together, including orphaned entries; adding annotations or discarding
them never changes document content. A queue with no live anchors cannot send.
While another run is active, editing, removing, clearing and sending the queue
remain disabled.

Acceptance criteria:

- `Docs AI queue Locate follows the current document anchor`
- `Docs AI queue instruction editing preserves the anchor`
- `Docs AI queue Discard removes only the selected row and anchor`
- `Docs AI queue Clear confirms before removing every row and anchor`
- `Docs AI queue batch Send resolves live targets and sends one ordered request`
- `Docs AI queue orphaned rows cannot locate or send`
- `Docs AI queue mutations stay disabled during a provider run`
