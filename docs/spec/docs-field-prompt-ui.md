<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs field and prompt dialogs in Svelte

The Edit Field dialog and generic prompt use Svelte 5 behind temporary React mount
adapters preserving the existing named exports and callback signatures. They reuse
the shared modal for focus trapping, Escape, backdrop dismissal and focus restoration.
All 21 languages update without replacing input elements or losing a draft, focus
or text selection. They add no assets, runtime requests or new translation keys.

Edit Field retains the original free-form instruction editor. It accepts all field
names, format switches and unknown imported instructions, trims only outer whitespace,
disables spelling correction and rejects an empty instruction. When the code changes, the
host recomputes the result with `fieldValue` and applies `setFieldInstr`, preserving other
marks, unsupported cached results and undo. Insert's Date/Time/Page/NumPages/FileName
choices and result formatting remain owned by the Insert controls and core; the
original Edit Field dialog has no category, format picker or separate preview.
Saved-file coverage checks arbitrary instructions directly in `word/document.xml`:
the engine deliberately retains unsupported fields through passthrough XML rather
than exposing them as `Run.instrField`. The saved begin/separate/end field markers,
exact instruction (including internal whitespace), cached result and bold formatting
must remain intact. Undo and redo restore both the instruction and cached result.

Field hosts supply the editor used by their callback, live `canEdit` permission and
a stable `documentKey` for the opened document. The dialog captures the editor,
selection, document, instruction and active-editor identity at opening. Confirmation
must not edit another selection, editor, document or field after any of those change,
or edit a read-only/destroyed editor. A supplied active subeditor is supported only
when the host callback uses that same editor. Omitted editor/key props preserve the
legacy standalone callback contract. Field changes form one undo step, isolated from
typing before opening and after confirmation.
Closing returns focus to the captured editor even when its context-menu opener has
been removed; a host can override this with `returnFocus`.

The generic prompt preserves single-line and four-row multiline input, initial text,
placeholder, trimming and `allowEmpty` (used to clear a watermark). It focuses and
selects the initial value. Single-line Enter confirms; multiline Enter adds a line
break, and Ctrl+Enter or Meta+Enter confirms. Composition keystrokes do not confirm
or dismiss. Confirmation invokes `onSubmit` only for changed text, then `onClose`
exactly once. An unchanged field keeps its cached result and an unchanged note
keeps its formatting. Cancel, Escape, backdrop dismissal and disposal never submit
a draft. A title, placeholder or language update keeps the current value and selection.

Prompt hosts supply live `canSubmit` and a stable `documentKey` when their callback
changes a document. Watermark, index and note owners retain their existing callbacks
and validation; document or target changes must update those guard props. A generic
prompt has no editor context and does not infer target validity on behalf of its
caller. A new prompt session requires a new mount.

Acceptance criteria:

- `Svelte field dialog preserves arbitrary instructions and rejects empty codes`
- `Svelte field confirmation preserves cached results, marks and isolated undo`
- `Svelte field dialog rejects stale targets and late permission changes`
- `Svelte field dialog restores editor focus after its context-menu opener disappears`
- `Svelte prompt preserves initial selection, trimming and optional empty values`
- `Svelte prompt retains single-line and multiline keyboard confirmation`
- `Svelte prompts ignore composition`
- `Svelte prompts reject stale document permissions`
- `Svelte field and prompt dialogs preserve drafts and focus in all 21 languages`
- `Svelte prompts cancel once, restore focus and release retained callbacks`
- `Docs field editing preserves instructions, results and undo in saved files`
- `Docs note prompts keep multiline drafts and cancel without inserting notes`
