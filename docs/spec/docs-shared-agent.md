<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs shared agent adapter

This is a provisional phase 9b adapter, not the production panel mount or Docs 6b
acceptance. The shared platform AgentSurface is the only transport contract.
Existing Docs core schemas, tools, schema and ProseMirror transactions remain the
operation authority. No provider configuration, persistence, download or export
API is exposed to document tools.

## Context and lifecycle

Inspect captures the document context, the policy and the selection. A captured
selection is never replaced when composer focus collapses the live one; it maps
through every later change of the document (the run's own edits extend it over text
inserted at its edges, the user's typing never does) and expires on source
replacement, explicit release and disposal. Read operations use the live document.
Node selections keep their exact block boundaries while mapping, so editing another
paragraph cannot turn a captured picture into a text cursor. The platform's retained
captures and active run are the selection lifetime authority: releasing temporary
captures or finishing other runs never stops mapping a still-valid selection.
Ordinary Send passes the selection ID returned by inspection into the run, even when
the caller supplied no explicit selection ID. Later clicks cannot retarget tools.

Writes prepare on an isolated real Docs editor using the canonical core executor,
then install the resulting steps on the live editor in one transaction. Failed
preparation changes nothing. Calls serialize. The adapter checks that the source is
the same and the document editable before preparation and again before installing;
a source replaced or a manual edit meanwhile fails the call with `stale` and changes
nothing. Stop aborts the call in
preparation; edits installed earlier stay in the run.

Long-form writing is advertised only with an injected Docs writer. The reusable
[writer controller](docs-writer-controller.md) supplies the framework-free
streaming, retry, partial-decision and lifecycle implementation; the production
mount injects it through the shell's credential-free writer channel. A
writer or attachment resolver that ignores cancellation cannot delay Stop forever
or commit late: its work is isolated, cancellation settles the call, and late
results are ignored. The prepared document installs as one transaction. The
production port also renders the live, history-free draft in the document.

Picture insertion requires a trusted attachment resolver and a reference of the
form `attachment:ID` in the canonical picture URL field. The ID must be explicitly
attached to this run. Picture watermarks use the same rule. Model-provided data
URLs, arbitrary external URLs and hosted search/media cannot run.
The shared session separately preserves user image inputs to the configured model.

Docs core defines no hosted tools. `web_search`, `image_search`, `analyze_media`
and `generate_image`, their host capabilities, the old desktop skill wrappers
(`docs-skill`, `files-skill`) and their dictionary strings were deleted on
2026-10-12. The agent prompt names only tools in `AGENT_TOOLS` and the adapter's
own `create_document`.

## New documents

`create_document {title, content}` creates a new Word document from `content` (the
same restricted HTML as `insert_content`: headings, paragraphs, lists, tables, code
blocks, quotes, inline emphasis and links) and opens it with
`EditorContext.openNew(file, { background: true })` as a new, unsaved
`<title>.docx` tab behind the current one, as Sheets' CSV output does
(`agent-rpc.md`, Output in another tab). The HTML becomes a docx through the same
HTML import as `.html` files and HTML `w:altChunk` parts (`docs-alt-chunks.md`); no
resource is fetched. The current document is unchanged: the call is not an edit,
needs no editable document, and is not part of the run's undo. The output tab is
undone or closed on its own. The tool is advertised only when the mount has
`openNew`. Empty content, a missing title or content the import cannot convert is a tool error (`isError`) and opens nothing.

## Render

`render {pages?, scale?}` draws one-based pages of the pagination preview with the
PDF export's page-picture pipeline (`sheetPictures` in `web/pdf-export/render.ts`),
text included. A closed preview opens for the render and closes again; the mount
passes the preview switch as `DocsAgentOptions.pagePreview`. See
[agent-editors.md](agent-editors.md#render).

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
other FileActionContext content stores. Only changed values are installed. A store
value or comment/note/style entry the user changed after the patch keeps the user's
version when the patch is undone or redone; the undo itself never fails. Transactions
without a store step never snapshot the stores.

One run is one undo group. The first edit of a run starts a new ProseMirror
history event; later edits of the same run join it, as long as the history and
document are still where the run's previous edit left them (a manual edit in
between starts a new event). Ending the run closes the group. "Undo run" runs the
editor's normal undo while the run's group is still the latest event; after a later
manual edit it answers `not-latest`. Comments, notes, headers, sections, styles and
watermarks are in the same history steps, so they undo together with the body.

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
- `create_document opens the content as a new unsaved docx tab`
- `create_document is not offered without openNew`
- `the Docs agent prompt names only catalog tools`
- `a replaced source rejects staged mutations`
- `Stop keeps edits already installed in the run`
- `a run is one undo group and Undo run reverts it`
- `Undo run answers not-latest after a later manual edit`
- `body tools preserve track changes and mapped edit queues`
- `a manual edit while a tool prepares refuses the call`
- `a captured selection follows manual edits made before and between tool calls`
- `a captured image remains the AI deletion target after another paragraph changes`
- `an unreleased selection keeps mapping while temporary captures are released`
- `an active selection keeps mapping after its capture is released or evicted`
- `tools act on the selection captured at context build, not on a mid-run click elsewhere`
- `the shared session maps its original selection through AI edits despite later clicks`
- `a manual comment edit after an AI run keeps it and still lets older edits undo`
- `ordinary typing never snapshots the external stores`
- `Stop settles an uncooperative writer and its late result cannot edit`
- `picture tools resolve only explicit run attachments and never arbitrary URLs`
- `external store tools commit real controller state and one normal undo group`
- `section break preparation never schedules the manual UI save route and serializes real section content`
- `real controller serialization retains AI comments notes headers and style definitions`
- `normal external-store undo remains usable after adapter disposal`
- `batch capture resolves live anchors bottom-up and preserves queue-order echo without consuming`
- `the queue port publishes live and orphaned items and consumes only unchanged accepted entries`
- `the real shared loop applies canonical Docs tools and undoes its whole run`
- `one shared batch run keeps ordered display text separate from canonical execution instructions`

Shared panel mount, queue/preset launch UI, trusted attachment/writer injection
and final browser acceptance remain integration gates. The native browser entry
now exposes the guarded document surface when given a shell session ID.
The adapter does not own locale/theme state and introduces no language dictionary.
Legacy AI controls remain until the replacement is mounted and verified.

## Browser adapter mount

The native browser entry exposes `EditorHandle.agent` only when the shell supplied
an explicit per-mount session ID. The availability UI boolean is not a provider
grant. While the controller is loading, inspection rejects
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
