<!-- SPDX-License-Identifier: Apache-2.0 -->

# Workspace agent sessions and host

Each editor mount receives a fresh shell session ID and one agent RPC client
([agent-rpc.md](agent-rpc.md)). Direct and iframe mounts use the same contract.
A session loads lazily once the editor announces `agent-ready` with a surface,
keeps its tab's history, stops on deactivation and is disposed before the editor.
Replies for another session are ignored. Opening and launching the composer do
not send provider requests.

The shell injects `EditorContext.agentHost` with two methods: `requestAgent`
(open the dock for an explicit editor action) and `readAttachment` (below). An AI
output in another tab is an ordinary `openNew`: a new, unsaved tab that is saved,
undone or closed on its own. There is no cross-tab undo and no output
reservation.

Each session also gets the dock's workspace tools (`dockWorkspace`, one control per
mount, loaded at the first Send; a failed load leaves the dock working in its own tab), and the mount exposes
the editor's history, navigation and exports (`control`) and whether the editor
announced a surface (`available`) to the workspace control
([agent-rpc.md](agent-rpc.md#workspace-control)).

Host messages use the tab's owned MessagePort, never global message handlers,
are scoped by session and request ID, validate their shapes and copy bytes
without transferring buffers. Neither credentials nor file platform capabilities
cross this boundary.

Acceptance names:

- `workspace mounts mint identities and expose real isolated sessions without provider requests`
- `workspace deactivates the old tab and disposes its session before its editor`
- `workspace late direct mounts cannot revive a closed tab`
- `workspace sessions get their own trusted attachment registry`

## Editor export lifetime

The iframe runtime scopes export requests and manual `openNew` callbacks to their
mount attempt. Disposing or replacing that attempt settles every pending export
as `false`, clears request ownership, and makes retained callbacks inert. Late
shell acknowledgements cannot revive closed work or satisfy another attempt.
Live picker cancellation remains `false`; acknowledged success remains `true`;
live failures still reject. The lifecycle bridge creates no save/dirty receipt and
does not claim cancellation of an external file write that was already dispatched.

Acceptance: `runtime disposal settles pending exports and rejects late output
requests`; `replacement mounts cannot consume old export acknowledgements`.

## Docs writer host

Each workspace agent mount also routes `agent-writer-request` messages to a
shell-owned writer host, loaded lazily together with the agent session. The host
is the only owner of the Docs writer controller, the configured provider
transport and the live shell language; see
[the writer controller](docs-writer-controller.md#production-integration) for the
message contract. Before the session exists every write is answered with a
fixed failure. `deactivate()` abandons an active write before stopping the
session; `dispose()` disposes the host synchronously before the session, RPC
server and client are retired. `abandonWriter()` is the hook for New chat and
other shell-side source invalidation. Writer messages contain no provider
configuration or credentials.

## Edit queue channel

An editor that owns a batch edit queue exposes it as `EditorHandle.agentQueue`
(the `AgentEditQueuePort` contract in `@gladoffice/platform`, re-exported by
`@gladoffice/ai-web` as `AgentPanelEditQueuePort`), and its endpoint announces it with
`queue: true` on `agent-ready`. The workspace mount then creates a shell-side remote
port before the session, so the dock's model is created with it. Messages use the
tab's existing MessagePort and are scoped by the mount session ID:

- shell to editor `agent-queue-request` (`requestId`, `action`: `locate`, `edit`,
  `remove`, `clear`, `prepare`, `consume`, `release`, with `id`, `instruction` or
  `batchId` as the action needs);
- editor to shell `agent-queue-event`: `snapshot` (pushed on subscription and
  whenever the rows change; identical snapshots are not resent) and `reply`
  (`requestId`, `ok`, and for `prepare` the prepared batch or none).

Both ends validate exact shapes and bounds (at most 64 rows and batch item IDs,
identifiers up to 256 characters, summaries and instructions up to 4,096, a
batch instruction or display text up to 100,000) and ignore foreign sessions and
unknown fields. No provider configuration, key or document bytes cross; the batch
carries only the editor's opaque selection handle and its model instruction.
A request without a reply within 30 seconds fails, and disposal fails every
pending request, so the panel's pending state cannot stick.

## Citation links and the track toggle

Two more message families share the tab's owned channel, scoped by the mount
session ID, validated for exact shapes and ignored after disposal:

- shell to editor `agent-navigate` (`sessionId`, `href` up to 512 characters):
  fire-and-forget; the endpoint calls `EditorHandle.navigateAgentLink`, and the
  editor follows only its own scheme (Docs `docnav://block/N` selects the block,
  Sheets `sheetnav://Sheet!A1` selects the range through Go To).
  The shell hands focus to the editor before sending navigation, so the frame's
  focus guard permits the cited selection to receive focus. Acceptance:
  `a citation in a Docs answer selects the cited paragraph; Copy reply copies it`.
- editor to shell `agent-track` (`sessionId`, `track`, `forced`): pushed after
  `agent-ready` and whenever the effective state changes, from
  `EditorHandle.agentTrack`; identical snapshots are not resent. An editor with a
  track state announces it with `track: true` on `agent-ready`, and the workspace
  mount creates its remote port then, before the session, so the dock's model has it
  even when the session loads before the first snapshot arrives.
- shell to editor `agent-track-set` (`sessionId`, `track`: `true`, `false` or
  `null` to follow the document again): the user's per-tab override. A document
  that forces tracking keeps it on.

Acceptance: `endpoint routes citation navigation and the track toggle to the
editor handle`, `the dock track toggle follows the document and overrides it per
tab` (Docs and ai-web), `workspace mount exposes a remote edit queue and track port
only when the editor announces them`.

## Run attachments

`AgentHostPort.readAttachment` (`requestId`, `sessionId`, `runId`, `attachmentId`,
`accept`) gives an executing editor tool the bytes of one file the user attached
to that run. The session answers only while that run is active and the ID is one
of the run's attachments; it reads it from that run's own attachment capture. A
name whose lower-case extension is not in `accept` (at most 16 entries of 1 to 8
letters or digits) is refused unread. The reply carries `name` and a copied
`bytes` buffer (up to 64 MiB, within the registry's per-file limits). Sheets
`merge_attached_workbooks` and the PDF attachment tools (`pdf_pages_insert_file`,
`pdf_signature_place`, [pdf-agent.md](pdf-agent.md)) use it, and so do the Docs
picture tools, the Audio agent's `join` and `addTrack`, the design editors'
`design_apply` ([agent-editors.md](agent-editors.md), The user's files), the Image
tab's `insertPicture` and the SVG editor's `addImage` (owner-approved 2026-11-30).

The model names a file as `attachment:<index>` (0-based, the attachment list's order)
or `attachment:<id>`. One helper resolves that reference and reads the file for every
editor (`@gladoffice/platform/agent-attachment`: `runAttachmentId`,
`readRunAttachment`); a reference to no file of the run, an unreadable file or a type
outside the tool's list is an error the model can act on. A picture placed from an
attachment goes through `attachmentPicture`: its bytes must be a PNG, JPEG or WebP
picture (by its signature, not its name) that the browser decodes, and the document
stores those bytes as a data URL. SVG and other markup are never taken from an
attachment as a picture (architecture.md, Outside content).

Acceptance: `host RPC carries run attachment reads and copies the bytes`; ai-web `a
run capture hands an executing tool the exact bytes of an accepted attachment
only`, `the session reads attachment files only for its active run`; platform
`an attachment reference names a run file by index or id`, `a run attachment is read
through the host and refused outside the tool's types`, `an attached picture must
decode as a PNG, JPEG or WebP picture`.

## Selection release

`agent-selection-release` (`sessionId`, `selectionId`) asks the editor to drop one
captured selection through `EditorHandle.releaseAgentSelection`. It is
fire-and-forget and idempotent; an unknown or already expired ID is ignored. The
host sends it for a launch it refuses (no configured provider, inactive mount) as
well as for the shell-side cases in docs/spec/shell.md (Released captures).
Docs and PDF implement it; editors without it bound their own capture maps.

Acceptance: `queue channel validates shapes and scopes requests by session`,
`queue snapshots are pushed live and not repeated`, `remote queue requests fail
on timeout and disposal`, `endpoint routes queue requests and selection release to
the editor handle`, `workspace releases the selection of a dropped launch`,
`Docs browser entry exposes its batch edit queue and releases captured selections`,
`PDF agent releases a captured selection the shell no longer holds`.
