<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF page agent operation preparation

This is the PDF-155 page-operation slice of [P15](pdf-parity-plan.md#p15--ai-panel-selection-actions-presets-and-tools-phase-9b-owner-a).
It supplies browser-safe schemas, typed normalized operations and preflight safety
checks. It is **not** a mounted agent, provider runtime, mutation executor or
CLI/MCP integration. The shared phase 9b contract must land before those adapters.

## Source audit and integration boundaries

At page-worker commit `89f3ea7`, `packages/platform/src/types.ts` has `setAi` but no
`EditorHandle.agent`. `packages/agent-core` already defines `AgentToolDef`,
`AgentToolCall` and `ToolExecution`; its general argument validator does not enforce
unknown properties, array length/uniqueness or full nested object constraints.
The new local catalog uses the existing tool-definition shape without creating a
package dependency or changing a shared contract. An eventual adapter must retain
the PDF validator after the common loop's checks.

`packages/cli/src/formats/pdf.ts` and `commands/pdf.ts` currently offer reading and
conversion, not a PDF mutation catalog. `guide` and MCP have no PDF edit domain.
These definitions therefore propose the new common page catalog; they do not
claim parity with an existing outside-agent implementation. The coordinator owns
the shared contract and the final shared-package location.

| Tool                     | Inputs                                       | Current authority                             | Effect / permission         |
| ------------------------ | -------------------------------------------- | --------------------------------------------- | --------------------------- |
| `pdf_pages_list`         | Explicit `pages`                             | `PdfDocument.pageInfo` / document-store pages | Read / copy                 |
| `pdf_pages_rotate`       | `pages`, nonzero `quarterTurns` from -3 to 3 | `pageActions.rotate`                          | Source mutation / modify    |
| `pdf_pages_delete`       | `pages`, retaining at least one page         | `pageActions.delete`                          | Source mutation / modify    |
| `pdf_pages_insert_blank` | `beforePage`, `count`, `paper`               | `pageActions.insertBlank`                     | Source mutation / modify    |
| `pdf_pages_duplicate`    | `pages`                                      | `pageActions.duplicate`                       | Source mutation / modify    |
| `pdf_pages_reorder`      | Full `order` permutation                     | `pageActions.reorder`                         | Source mutation / modify    |
| `pdf_pages_reverse`      | Empty object                                 | `pageActions.reverse`                         | Source mutation / modify    |
| `pdf_pages_resize`       | `paper`                                      | `pageActions.scaleToPaper`                    | Source mutation / modify    |
| `pdf_pages_nup`          | `perSheet`, `direction`, `separator`         | `pageActions.nup`                             | New unsaved document / copy |
| `pdf_pages_split_grid`   | `count` in 2, 4, 9                           | `pageActions.splitGrid`                       | New unsaved document / copy |

Page numbers are **one-based** at the agent boundary and converted once to
zero-based indices by `preparePdfPageOperation`. Pages are required and never
silently read from the live selection. Inserting before `pageCount + 1` appends.
Page lists are nonempty, unique, bounded by the captured page count, and limited
to 1,000 entries per call. Duplication follows the manual action: source order,
inserted after the last selected page. Reordering requires every current page
exactly once. Blank insertion is limited to 100 pages per call. Paper dimensions
are finite PDF points, greater than zero and at most 14,400. N-up accepts every
integer 2 through 16, with the manual horizontal/vertical order and separator.
All fields are explicit; unknown properties are rejected, including nested paper
properties. There is no path, URL, file picker, save or download argument.

Extraction and range splitting are intentionally absent: their current actions
call `saveAs`. Combine/insert-from-file need an explicit attachment contract first.
N-up and grid output must become new unsaved tabs and never replace the source or
save. They must stay unadvertised unless the shared host can return a tab/output
receipt. `openNew` currently returns only success, not such a receipt.

## Safety contract

The local `PdfPageAgentScope` is a preflight proposal, not a replacement RPC type.
It captures the editor/tab identity, logical source generation, document revision,
all page revisions, provider generation and run ID. Capture copies the page
revision array; later caller mutation cannot retarget it. The live host supplies
document presence/loading/disposal, configured-provider status, effective copy and
modify permissions (including owner unlock), and the unsaved-output capability.
There is deliberately no busy flag in permission state: an operation's own busy
state is not a permission revocation. The executor must separately serialize work.

Check at dispatch, after every asynchronous preparation, and at the existing
`assertCurrent` pre-installation boundary. An aborted run, removed/replaced
provider, foreign tab/run/source, changed document/page revision, closed/loading
document or newly denied permission must reject without history, bytes or output.
Rebase the captured scope only after an acknowledged successful tool receipt;
never silently refresh a queued call against changed selection or document state.

`runDocumentOp` / `runBytesOp` already protect source generation and support
`assertCurrent`. Rotate/delete/insert/duplicate still need an optional caller guard
threaded through their manual facade before an agent executor can use them.
`sourceGeneration` alone is insufficient because replacements and Save As retain
it; same-source revision checks also cover text-editor page changes.

One manual page mutation already creates an undo snapshot. The current history
store has no run IDs, mutation receipts or selective undo. **Do not implement whole
run undo by restoring an old snapshot over later manual edits.** Phase 9b must
agree transaction receipts and a safe conflict result or rebase strategy first.
New-tab undo must also acknowledge and preserve edits made in that output tab.
Provider keys must never appear in any scope, arguments, result or error.

## Acceptance in this preparation

- `PDF page catalog declares only read, source-edit and unsaved-output tools`
- `PDF page arguments reject missing, unknown, malformed and nonfinite values`
- `PDF page numbers normalize once without reading the live selection`
- `PDF page deletion retains a page and reorder requires a full permutation`
- `PDF page preparation neither mutates caller input nor shares mutable arrays`
- `PDF page scope capture does not follow later revision-array changes`
- `PDF page safety rejects cancellation, provider changes and stale document scopes`
- `PDF page safety rechecks effective permissions and unsaved-output capability`

These are pure tests, not P15 production acceptance. Remaining integration must
use a fake provider with the real shared agent loop, real guarded page actions,
saved/reopened output and exact history assertions. Verify Stop/Forget/dispose,
two-tab isolation, pending text edits, per-tool undo, whole-run undo with later
manual edits, and zero calls to save/Save As/download. No real key is needed.

### Mounted output authority

The PDF web mount forwards its host-supplied AgentHostPort to the session surface.
Acceptance: a mounted PDF advertises new-document page tools only when the shell
provides acknowledged output publication and undo capabilities. Legacy mounts
without that port retain source-document tools only.

### Mounted output reservations

A live PDF mount exposes the real editor mutation reservation. It holds a lease
through save serialization, marks its container inert while reserved, and owns
only the exact reservation tokens it acquired. Stale mount disposal cannot
release a newer editor reservation. Acquisition while a save/open/edit is active
fails without changing the source. Releasing the token restores ordinary editing.
