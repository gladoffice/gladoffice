<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs shared agent adapter

This is a provisional phase 9b adapter, not the production panel mount or Docs 6b
acceptance. The shared platform AgentSurface is the only transport contract.
Existing Docs core schemas, tools, schema and ProseMirror transactions remain the
operation authority. No provider configuration, persistence, download or export
API is exposed to document tools.

## Context and lifecycle

Inspect captures a coherent document, external-store revision, policy and selection.
A captured selection is never replaced when composer focus collapses the live one.
Selections map only through the run's acknowledged transactions; a manual content
change invalidates the expected revision. Context/selection handles are bounded and
expire on source replacement, explicit release and disposal. Read operations use
the existing document directly and check freshness afterward.

Writes prepare on an isolated real Docs editor using the canonical core executor.
The adapter validates source, revision, access and permission before preparation,
after each asynchronous boundary and immediately before applying the resulting
steps through the live editor. Failed preparation changes nothing. Calls serialize;
Cancel, disposal and provider revocation close the gate synchronously. Settlement
retains effects committed before cancellation. Operation IDs are idempotent and a
differing replay rejects. A stale run cannot adopt a fresh stamp to bypass a manual
edit. Every provider activation requires a new access generation.

Long-form writing is advertised only with an injected Docs writer. The reusable
[writer controller](docs-writer-controller.md) supplies the framework-free
streaming, retry, partial-decision and lifecycle implementation; the production
mount injects it through the shell's credential-free writer channel. A
writer or attachment resolver that ignores cancellation cannot delay Stop forever
or commit late: its work is isolated, cancellation settles the call, and late
results are ignored. The prepared document installs as one transaction. The
production port also renders the live, history-free draft in the document; draft
transactions keep the journal but do not advance the body revision.

Picture insertion requires a trusted attachment resolver and a reference of the
form `attachment:ID` in the canonical picture URL field. The ID must be explicitly
attached to this run. Picture watermarks use the same rule. Model-provided data
URLs, arbitrary external URLs, hosted search/media and new-file tools cannot run.
The shared session separately preserves user image inputs to the configured model.

## External stores and history

The controller exposes `agentStores`, a port over its existing FileActionContext
and ReviewContext. Preparation uses copies of those stores and existing review,
header/footer, section, style and note helpers. No live setter, focus action or
save callback runs during preparation. In particular, the manual section-break
wrapper schedules saving, so the adapter reuses its pure PM/section operations
without that UI wrapper. Legacy UI remains unchanged.

External-store patches are real ProseMirror history steps, installed alongside
body steps in the same normal transaction. The history plugin outlives the panel
and provider so ordinary undo/redo remains available after adapter disposal.
Snapshots cover comments, notes, all header/footer variants and section links,
sections and dirty metadata, style definitions, complete watermark state, and the
other FileActionContext content stores. Only changed values are installed.

Receipts retain editor-local inverse material. Whole-run undo preflights every
receipt and stages every inverse before one history transaction is dispatched.
Mapped top-level body fragments retain untouched manual blocks; per-ID comments
and notes and per-key style/header maps retain unrelated later store entries.
Overlapping edits conflict without changing any body or store. Dirty metadata is
not cleared when an untouched sibling store still has manual changes. This is
conservative: unrelated edits inside one AI-touched block, within one existing
comment/note/style entry, or a modified section array can still conflict. It never
restores an entire old document snapshot over manual work.

## Selection queues

The editor-owned queue port uses existing queue anchors and canonical queue helpers.
Preparation returns one opaque batch selection ID, bottom-up execution instructions,
queue-order display text and live/orphan state. The captured authority consists of
the queued top-level block ranges. A tool changing a gap or document-wide external
store is rejected before installation. No queue entry is consumed by preparation.
On runtime acceptance only unchanged prepared entries are consumed, including
orphaned entries; edits/new entries made while acceptance was pending survive.
The capture is released after rejected Send or run settlement. Locate uses actual
anchors; refresh handles external controller queue/locale updates. Clear confirmation
belongs to the shared panel. The factory supplies this behavior but is not mounted.

## Acceptance tests

- `inspect reuses canonical catalog and keeps captured selection after focus moves`
- `body tools edit the real document once and retain canonical tool output`
- `invalid operations reject atomically and unsupported hosted tools cannot run`
- `source changes reject staged mutations` (also revision, policy, permission and stores)
- `cancel retains already committed receipts and provider removal still permits undo`
- `whole-run undo preserves unrelated later manual changes`
- `overlapping manual edits make whole-run undo atomic conflict`
- `sparse formatting undo preserves manual changes between touched blocks`
- `body tools preserve track changes and mapped edit queues`
- `async response verification cannot revive a canceled run`
- `Stop settles an uncooperative writer and its late result cannot edit`
- `picture tools resolve only explicit run attachments and never arbitrary URLs`
- `external store tools commit real controller state and one normal undo group`
- `whole-run undo restores body comments notes header sections styles and watermarks while retaining later manual work`
- `an external overlap conflicts atomically without undoing earlier body tools`
- `section break preparation never schedules the manual UI save route and serializes real section content`
- `real controller serialization retains AI comments notes headers and style definitions`
- `unrelated later notes and styles survive selective undo with dirty metadata intact`
- `normal external-store undo remains usable after adapter disposal`
- `batch capture resolves live anchors bottom-up and preserves queue-order echo without consuming`
- `the queue port publishes live and orphaned items and consumes only unchanged accepted entries`
- `the real shared loop applies canonical Docs tools and selectively undoes its whole run`
- `one shared batch run keeps ordered display text separate from canonical execution instructions`

Shared panel mount, queue/preset launch UI, trusted attachment/writer injection
and final browser acceptance remain integration gates. The native browser entry
now exposes the guarded document surface when given a shell session ID.
The adapter does not own locale/theme state and introduces no language dictionary.
Legacy AI controls remain until the replacement is mounted and verified.

## Browser adapter mount

The native browser entry exposes `EditorHandle.agent` only when the shell supplied
an explicit per-mount session ID. The availability UI boolean is never an access
generation or provider grant. While the controller is loading, inspection rejects
without presenting the initial empty editor as the opened file. Loading, read mode,
protection, source replacement and track-change policy remain live. Closing the
entry disposes the adapter synchronously before controller teardown starts.

The editor-local binding owns capture/launch and queue ports for later shared UI
integration. Launch is an explicit method, never an effect of mounting or provider
availability. Without an injected host, it cannot request shell UI. The browser
mount advertises `write_document` only when the shell supplied
`EditorContext.agentWriter`; image tools wait for a trusted attachment port.
This exposes the production document authority, not a mounted shared panel; legacy
surfaces remain intact until the shared UI and full queue/preset bridge are ready.

### Reentrant commit uncertainty

A synchronous editor transaction subscriber may mutate content, replace the source,
or throw after the view has accepted an edit or undo. The adapter marks the run
unreconciled before dispatch, checks editor/source/body/stores after both history
boundaries, and clears that marker only after recording the acknowledged effect.
While the marker is set, query, settlement and provider-revocation responses must
return `indeterminate`, never an authoritative empty or complete ledger. New runs
and receipt undo are blocked as well. This is deliberately conservative: ordinary
editor history may still be used, but the adapter cannot claim automatic recovery
of an interrupted commit and requires the source to be reopened in a new session.

The live document identity also guards the event journal. If an earlier subscriber
hides a manual commit or transaction order no longer connects to the observed body,
the adapter cancels active runs and expires saved inverse mappings. It never guesses
how to map selective undo across an unobserved change. Fresh context can start a new
run after this manual-event gap; an uncertain AI dispatch still requires a new session.
