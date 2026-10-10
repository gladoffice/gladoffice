<!-- SPDX-License-Identifier: Apache-2.0 -->

# Workspace agent sessions and output host

Each editor mount receives a fresh shell identity and one RPC client. Direct and
iframe mounts share the same endpoint contract. Agent readiness belongs to that
identity; old or foreign replies cannot attach a session. The provider vault's
key-free generation is authoritative even when availability remains true. The
boolean UI gate never invents epochs. Sessions load lazily, retain per-tab history,
stop on deactivation and settle before editor disposal. Opening and launching the
composer do not send provider requests. Claude owns the production visual dock.

The shell injects the exact public AgentHostPort in direct and iframe contexts.
Output publication is authorized only inside the source session's accepted run
and currently executing operation. It rechecks run, source stamp, provider epoch,
and shell-observed source mutations after asynchronous inspection. The final
inspected manifest must still advertise the exact executing output tool under
the accepted policy revision; unchanged bytes do not preserve revoked permission. The final
workspace adoption is synchronous: one freshly identified, dirty, background tab
owns copied output bytes. Its output stamp is a shell-owned adoption revision,
not an editor content revision. Publication neither activates a different source
nor saves, exports, downloads, updates recents, or writes recovery. Output tabs
remain memory-only until an explicit user save; this also excludes them from
session persistence and automatic recovery. Manual openNew behavior is unchanged.
A duplicate operation returns the same receipt; changed retry payloads reject.

Output undo has an optimistic prepareOutputUndo followed by undoOutputs. A
reservation is a checked plan, not a lock. Commit rechecks every target before
synchronously removing any: all must remain open, unsaved, unmodified, and in the
same mount. A saved, saving, edited, remounted or independently closed target is a
conflict, with every other tab preserved. Undo requires no provider. Replayed
commit requests return the established result. Mixed source/output undo is
available only to an adapter that implements a source transaction on top of the
strong reservation below (Sheets does, see `sheets-agent.md`); every other adapter
must refuse it before any mutation.

Host messages use the already-owned MessagePort, never global message handlers.
They are scoped by session and request identity, validate data shapes, copy bytes
without transferring buffers, bound memory, sanitize failures and mark lost
mutation acknowledgements indeterminate. Neither credentials nor file platform
capabilities cross this boundary.

Acceptance names:

- `workspace mounts mint identities and attach only matching ready sessions`
- `workspace forwards authoritative epochs independently from UI availability`
- `workspace stops the previous tab and settles cancellation before disposal`
- `workspace late direct mounts cannot revive a closed tab`
- `host publishes one copied unsaved output and reconciles exact retries`
- `host rejects publication after cancellation source mutation or provider replacement`
- `host output undo preserves edited saved remounted and independently closed targets`
- `host output undo preflights all targets before removing any and replays one commit`
- `workspace output adoption never saves exports recents or recovery`
- `iframe host transport validates identity and retains indeterminate lost acknowledgements`
- `workspace sessions get their own trusted attachment registry`

Focused mock-provider and actual workspace lifecycle tests establish these shell
boundaries. They do not establish actual PDF/Docs operations, production visual
mounting, full browser acceptance or provider CORS.

## Iframe discard and remaining transaction boundary

Shell-observed generations alone cannot prove an iframe is unchanged: its dirty
message may still be in flight. A single iframe output therefore receives a
session-bound guarded discard. The editor runtime checks its own dirty/save
counter immediately before disposal and acknowledges the outcome. The shell
removes that tab only after an acknowledged discard. A lost acknowledgement stays
indeterminate; its exact request ID is retained and replayed while the frame and
its response ledger remain alive. Beginning a user save invalidates the guard,
including while a picker or serialization is pending.

A collection of direct or not-yet-mounted targets can be synchronously checked
and discarded in one shell turn. A multi-output transaction containing an
iframe requires each remote editor to expose the real mutation reservation below.
The host acquires every lock, checks all targets again and removes all shell tabs
synchronously; unsupported editors fail before any target is removed. Concrete
editor adoption remains separately verified. Mixed source/output coordination uses
the strong reservation below together with the source editor's own transaction.

## Reserved output removal

A remote output may opt into a real editor-owned mutation reservation through
`EditorHandle.reserveAgentOutput`. Success means pending mutations are quiescent
and all document mutation, replacement and save authorities are blocked until
release or disposal. An inert UI or dirty counter does not satisfy this contract.
Editors without this capability retain single-frame guarded discard and refuse
multi-frame removal before changing anything.

The editors that can host AI outputs implement it, each with its own existing
mutation authority and an `inert` editor root while held (input waits visibly):

- **Sheets** (CSV/xlsx outputs open here by default): the private Univer command
  and journal gate with an empty mutation list plus the source hold that refuses
  save, recovery, close-save, loading and replacement (`sheets-agent.md`).
- **Code & Text** (direct mount): a CodeMirror compartment with read-only,
  non-editable state and a transaction filter dropping document changes; save
  refuses (`apps/code/src/output-reservation.ts`).
- **Docs**: a ProseMirror plugin filtering every transaction that carries a step;
  save and recovery capture refuse (`apps/docs/src/renderer/ai/output-reservation.ts`).
  Controller stores changed by dialog setters outside editor transactions are
  covered by the inert root only.
- **PDF**: the document mutation gate over document, history, editor-session and
  save authorities (`pdf-agent-*.md`).

Each acquires only when quiescent (no load, save, capture or other holder in
flight) and unedited: the editor's own dirty state refuses even when its dirty
message has not reached the shell. Release is idempotent; disposal releases.

Acceptance (real editor locks): `strong multi-output undo locks real mounted
editors and removes every output in one shell turn`; `strong multi-output undo
refuses an edited mounted output and releases the other editor`; Code `Code output
reservation blocks edits and saves until release`; Docs `Docs browser entry output
reservation blocks edits, saves and recovery until release`. Chromium E2E
(`e2e/web/agent-output-undo.spec.ts`): `Undo run restores the sheet and closes an
opened CSV output`; `Undo run refuses after the user edited the opened output`.

The shell acquires reservations in stable output order, rechecks every target,
then removes all tabs synchronously in one shell turn. It never discards one
remote editor before learning whether another participant can prepare. A failed
prepare releases every acquired lock. Transport timeout sends an idempotent abort
using the same reservation identity; a late acquisition must immediately release.
User save/close during preparation invalidates the plan before any removal.
Successful remote reservations stay held until the shell has removed all targets;
there is no remote mutation acknowledgement to lose during the atomic shell commit.

Acceptance additions:

- `reserved multi-frame output undo removes all targets in one shell turn`
- `failed remote prepare releases earlier locks and preserves every output`
- `reservation abort before a late acquisition releases the eventual lock`
- `reservation blocks mutations while another frame is preparing`
- `reserved output replay never acquires or releases a different reservation`

Multi-target removal requires the shell's explicit atomic batch authority. It
validates all target identities, replaces the tab list once, then performs
per-target cleanup. A thrown teardown callback cannot leave only the earlier
tabs removed or change an established receipt to unchanged. Lock-release failures
are contained per participant so every other lock still receives release; retained
editor locks remain available to exact release/disposal retries. Reply-send failures
retain their ledger and never produce detached unhandled promise rejections.

## Strong reservation for mixed undo

An optional `reserveOutputUndo` operation returns a reservation explicitly marked
`locked: true`. Unlike optimistic preparation, it holds both source/target shell
command barriers and every mounted output's editor mutation reservation. Initial
mounts of unopened outputs wait behind the barrier too. Save, close and remount
requests wait until commit or explicit `releaseOutputUndo`; they cannot revoke an
acknowledged strong reservation while a source inverse may already have committed.
Acquisition errors release all acquired resources without removing anything.

The source adapter must stage its inverse under its own real mutation reservation,
then record its source commit before observer notification and reconcile that
exact commit before asking the host to remove outputs. The host strong commit is
synchronous and replays one retained result. A source failure before commitment
must explicitly release outputs. An uncertain source commit must retain all locks
and reconcile; it cannot be treated as unchanged or release outputs optimistically.
No adapter gains mixed support merely because these host methods exist.

Receipts and reservations are memory-only. Whole-page termination loses the
entire unsaved workspace; this contract does not claim durable distributed
transactions across process crashes. In-session lost acknowledgements retain
exact identities and must reconcile before another inverse or release.

After strong commit, the source shell barrier remains held until the adapter has
recorded its complete receipt and released its private source lock. It then calls
`releaseOutputUndo` to finalize; `false` means outputs were already committed and
finalization succeeded. Exact finalization retries are idempotent. This avoids a
queued save/close resuming before the private source transaction is released.

Strong abort release awaits confirmed remote lock release. A thrown local release,
negative remote acknowledgement or lost release reply returns `indeterminate` and
retains only failed leases for exact retry. Failed preparation uses its original
request identity to reconcile cleanup rather than acquiring another transaction.

An abort while editor reservation acquisition is pending records the request but
does not acknowledge release yet. Only settlement of that acquisition and actual
successful cleanup can produce `released`. A failed or unknown late cleanup
remains `indeterminate` and keeps its exact retry identity.

An indeterminate acquisition returns a local-only cleanup lease to the shell.
The shell retains that lease and its command barrier in failed-preparation
reconciliation; callback-bearing cleanup data is stripped before any RPC result.
A prepare retry cleans the original participant and never reacquires another one.
If immediate cleanup confirms every lease released, an indeterminate acquisition
with that exact cleanup lease becomes terminal `aborted`, including the initial
result and all exact replays. An unknown acquisition without a cleanup capability
remains indeterminate; releasing other participants cannot resolve its outcome.
That uncertainty is retained separately from failed known-lease cleanup. Recovery
of a different lease, including on an exact prepare retry or disposal, must never
convert the unknown participant to a terminal abort or reacquire it.

Acceptance: `strong preparation caches terminal abort after immediate acquisition
cleanup`; `unknown acquisition without cleanup remains indeterminate`;
`unknown acquisition survives recovery of a separate known lease`.

During strong commitment, reentrant undo/release calls return indeterminate without
aborting or finalizing. The workspace records the durable host decision immediately
after its one tab-list assignment, before teardown callbacks. The committing guard
also covers output-lock cleanup; only the source adapter finalizes afterward.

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
- editor to shell `agent-track` (`sessionId`, `track`, `forced`): pushed after
  `agent-ready` and whenever the effective state changes, from
  `EditorHandle.agentTrack`; identical snapshots are not resent. The workspace
  mount creates its remote port before the session, so the dock's model has it.
- shell to editor `agent-track-set` (`sessionId`, `track`: `true`, `false` or
  `null` to follow the document again): the user's per-tab override. A document
  that forces tracking keeps it on.

Acceptance: `endpoint routes citation navigation and the track toggle to the
editor handle`, `the dock track toggle follows the document and overrides it per
tab; citations reach the editor`.

## Run attachments

`AgentHostPort.readAttachment` (`sessionId`, `requestId`, `runId`,
`operationId`, `attachmentId`, `accept`) gives an executing editor tool the bytes
of one file the user attached to that run. The shell host answers only while the
run is active under the current provider generation, the named operation is
executing, and the ID is in the run's `BeginRequest.attachmentIds`; the session
reads it from that run's own attachment capture. A name whose lower-case extension
is not in `accept` (at most 16 entries of 1 to 8 letters or digits) is refused
unread. The reply carries `name` and a copied `bytes` buffer (up to 64 MiB, within
the registry's per-file limits). The iframe RPC validates the exact shapes. Only
Sheets `merge_attached_workbooks` uses it.

Acceptance: `the host reads a run attachment only during an executing operation of
that run`; `host RPC carries run attachment reads and copies the bytes`; ai-web `a
run capture hands an executing tool the exact bytes of an accepted attachment
only`, `the session reads attachment files only for its active run`.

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
`workspace mount exposes a remote edit queue only when the editor announces one`,
`Docs browser entry exposes its batch edit queue and releases captured selections`,
`PDF agent releases a captured selection the shell no longer holds`.
