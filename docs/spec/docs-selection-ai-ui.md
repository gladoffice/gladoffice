<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs selection AI requests

This acceptance block closes missing direct interaction coverage for DOCS-241
and the popover portion of DOCS-242. The current implementation is the legacy
Ask AI surface; a later Svelte replacement must preserve these user behaviors.
The surrounding application still owns provider configuration and request
execution. These component tests perform no provider or network requests.

A focused nonempty document selection offers Ask AI, also one made before the
popover's module had loaded. Opening it preserves the
target range. Suggestions match text, images, charts or tables and fill the
instruction without submitting it. Send Now requests an immediate scoped run;
Add to Queue and non-composing Enter enqueue the trimmed instruction. Blank
instructions cannot be submitted. A full queue blocks adding another item but
still permits immediate requests and changes to existing queued items.

Clicking outside preserves a nonempty draft in the queue, while Escape and Close
discard it. Clicking an existing anchored request reopens its current instruction
and live excerpt; Update changes that item and Delete removes it. These UI
actions do not themselves rewrite document content or add document undo events.
Live language changes preserve the instruction and focused field. Closing or
disposing the surface releases its interaction listeners.

Acceptance criteria (test names):

- `Ask AI appears only for a focused nonempty selection and preserves its target on press`
- `Ask AI appears for a selection made before its module loaded`
- `Ask AI suggestions match the selected object and fill without submitting: %s`
- `Ask AI sends a trimmed immediate instruction without queueing or editing the document`
- `Ask AI queues through its button and Enter but ignores blank and composing submissions`
- `Ask AI keeps immediate requests available when the queue is full`
- `Ask AI outside presses queue a nonempty draft and ignore inside presses and blank drafts`
- `Ask AI Escape and Close discard drafts and release the inactive selection`
- `Ask AI reopens a mapped queued target and updates the existing instruction`
- `Ask AI deletes a queued instruction without sending or updating it`
- `Ask AI keeps queued updates available when the queue is full`
- `Ask AI preserves its instruction and focused field across all 21 live languages`
- `Ask AI disposal removes anchor, viewport and outside-press listeners`

These are UI interaction assertions around a real editor and real queue anchors.
They complement `ai-edit-queue.test.ts`, which already covers anchor mapping and
batch prompt generation. They do not establish provider output quality, model
switching, snapshot rollback, application-level AI visibility, or browser layout.
