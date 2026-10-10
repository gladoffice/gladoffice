<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF decoration groups

P14 selects and removes applied GladOffice watermarks and header/footer groups.
One insertion call assigns one random group identity to every inserted vector
object, across its selected pages. Identity uses an explicit versioned PDFium
object mark, persisted before content generation. Unmarked imported objects are
never guessed from their text, color, size or position.

Acceptance:

- `PDF saved GladOffice decoration identity survives reopen and cannot match unmarked body text`
- `PDF applied watermark and header-footer groups can be selected and removed after later edits`
- `PDF decoration removal undo restores only the removed group and preserves unrelated content`
- `PDF decoration marks preserve searchable CJK vector output and image watermarks`
- `PDF decoration hit regions follow offset crop boxes, rotation and zoom`
- `PDF decoration selection rechecks permission and cancels stale or disposed work`

Removal visits current marked page objects and regenerates only changed pages.
It creates one existing document-history entry, retaining unrelated later edits,
other groups, annotations and editable forms. Undo/redo use the existing byte
history. A nonexistent group, stale document, canceled request or denied modify
permission cannot create a history entry.

The selection overlay is Svelte, uses live language and token-based chrome, and
has controlled selected-group state supplied by the host. It selects a whole
group from any member's visible bounds, provides an explicit Remove action and
supports Delete/Backspace and Escape without intercepting IME input. Per-object
regions avoid treating blank space between a header and footer as a hit target.
The root owner mounts it on eligible nonediting PageViews and owns shared selection.
No bitmap preview replaces the existing document content.

The selection-only `useDecorationSelectionStore` shares `selectedId` and `select`
between visible pages. Opening a new source or closing it clears selection;
same-source replacement and Save As preserve it. It stores no PDF bytes, pending
edits or history. The host clears the selected ID after successful removal.

Existing Watermark and Header/Footer dialogs call the guarded action facade,
capture the opening document, prevent duplicate submission and abort on Cancel,
disposal or a source-generation change. Failed operations keep their drafts.

## Host mount contract

Import `DecorationSelection.svelte` and `DecorationSelectionProps` from the
PDF-local `web-svelte` directory. Props are `documentKey`, live `lang`,
`regions: DecorationRegion[]`, `zoom`, controlled `selectedId`, live `canRemove`,
`onSelect(groupId | null)` and `onRemove(groupId, signal): Promise<boolean>`.

Use `readPageDecorationRegions(document, pageIndex)` after a relevant page or
document revision. Its bounds are top-left display-PDF points, including crop and
rotation. Use actual CSS width divided by displayed PDF width for `zoom`.
Mount on eligible nonediting hand-mode pages without intercepting text selection,
form controls or the editor overlay. Region buttons are limited to the decoration
members' visible bounds.

The host's `onRemove` captures the document and calls
`decorationActions.remove(id, { document, signal, canApply: liveModifyCheck })`.
Clear shared selection after success if the same group is still selected.
`canRemove` reflects current permission, excluding the action's own busy state.
The wrapper replacement produced by a successful removal changes documentKey;
the host clears selection rather than treating that replacement as a new source.

No new translation keys are needed. Existing watermark, header/footer, Remove
and Close labels are reused with live language switching.

Legacy reference: GenOffice `renderer/stamps.ts` rasterized unsaved stamps, and
`renderer/App.tsx` selected their whole preview set. This implementation reuses
GladOffice's existing vector/CJK insertion and persistent object marks instead; no
legacy code is copied.
