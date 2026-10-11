<!-- SPDX-License-Identifier: Apache-2.0 -->

# Shared agent RPC and lifecycle boundary

Implements the transport portion of the approved
9b proposal (`handoff/dot/ai-shared-contract-proposal.md` in the tag `archive/handoff`). Editor adapters
remain responsible for live source/revision/permission validation, precommit
cancellation and authoritative receipts. A transport success is not a provider,
editor mutation or whole-run undo acceptance result.

`packages/platform/src/agent.ts` is the canonical type-only contract, reusing
agent-core tool shapes. `AgentSurface` is optional on EditorHandle. The optional
EditorContext.agentHost carries only explicit panel launch and acknowledged
unsaved output publication; it does not change manual openNew or expose saving.

`createAgentRpcClient({sessionId,send,timeoutMs?})` returns a surface proxy plus
`receive(unknown):boolean` and `dispose()`. The server has the same receive/dispose
shape and takes `{sessionId,surface:()=>AgentSurface|undefined,send}`. They coexist
with existing port handlers rather than taking ownership of onmessage. The direct
wrapper uses the same boundary over a local channel.

Wire requests/replies carry a fixed method name, request ID and mount session ID.
Every method has a validated argument/reply shape. Unknown fields at authority
boundaries are rejected. Tool arguments remain JSON data, validated further by the
editor catalog; credentials/configuration are not wire fields. Payloads are bounded
to one MiB with at most 32 levels of JSON nesting. Errors use generic transport
messages, never raw thrown exception text. No network or file I/O occurs here.

Begin/execute/undo serialize per endpoint. Access updates and canceled endRun are
priority controls. Inspect/query/verification are nonmutating calls; finishing a
run waits for queued mutations. Access begins unavailable; monotonically increasing
generations invalidate queued work, and stale access updates cannot restore it.
Every activation advances generation; same-generation false-to-true restoration
is rejected, including after hydration or a delayed persistence result.
Undo/query/cancel remain possible without a provider. The endpoint adds transport
gates but cannot replace each editor's final live permission/source assertion.

Replayed execution operation IDs return the same receipt without another commit,
even when the transport request ID changes. Different arguments under the same
operation ID reject. Undo uses its request ID for idempotency. Remembered mutation
requests are bounded and never evicted into permission to replay; capacity failure
rejects new mutation work while query/cancel/reconciliation remain available.

Disposal invalidates the endpoint and revokes access before editor destruction.
An unacknowledged mutation at timeout/disposal is indeterminate, not proof of no
change. Already completed receipts must be reconciled through the editor ledger.
Late/foreign/duplicate responses cannot resolve another mount's request.
Run creation, finish/cancel and access changes also need acknowledged settlement.
A thrown or malformed result after invoking those methods is indeterminate, even
though creating a run is not itself a document mutation. Pre-dispatch validation,
stale-scope and permission failures remain definitive. Lost undo acknowledgements
reconcile by replaying the exact UndoRequest ID/target/expected stamp; queryRun's
ordinary receipt list does not prove an undo finished.

Acceptance:

- `agent RPC roundtrips canonical context, tools and authoritative receipts`
- `agent RPC rejects malformed, foreign and oversized authority envelopes`
- `agent RPC serializes mutations but cancel and access revocation bypass the queue`
- `agent RPC replays an operation exactly once and rejects changed retry arguments`
- `agent RPC cancellation retains a receipt committed before acknowledgement`
- `agent RPC rejects queued work after access or run revocation`
- `agent RPC keeps query and undo available after provider removal`
- `agent RPC timeouts and disposal do not claim an unacknowledged mutation was unchanged`
- `agent RPC ignores late and foreign replies and sanitizes thrown errors`
- `direct agent surfaces use the same RPC guards without a provider request`
- `editor runtime forwards live AI availability and disposes its agent endpoint first`

The protocol/runtime integration registers the endpoint only for a shell-supplied
agent session ID, and announces whether the mounted handle exposes the surface.
Existing unmodified hosts remain compatible and simply have no agent endpoint.
The coordinator owns workspace/direct-mount glue; Claude owns production panel
mounting. These tests do not mark production 6b or shared panel acceptance passed.

## Runtime and host plumbing

The iframe initializer accepts optional `agentSessionId`; the owning shell mints
one per mount and never substitutes a model argument, document name or reused tab
ID. The same ID reaches `EditorContext.agentSessionId` unchanged. Missing IDs leave
the adapter disabled. An initialized endpoint emits
`{type:'agent-ready',sessionId,available:boolean}` after mounting. Availability here
means the handle exposes an agent surface, not that a provider is configured.

The coordinator's workspace glue must:

1. Keep a `createAgentRpcClient` per mounted session, send its requests through the
   existing dedicated tab port, and route `agent-response` to that client's
   `receive`. Ignore another session's ready announcement and dispose the proxy
   when its mount closes. Direct mounts use `createDirectAgentSurface` and supply
   the same session ID in EditorContext.
2. Supply the configured-provider access epoch through `surface.setAccess` before
   beginning a run. Existing `ai` messages only set UI availability and forward to
   `EditorHandle.setAi`; the runtime does not invent epochs from a boolean.
   Activation, hydration and persistence completion use a new authoritative
   generation; old generations and same-generation restoration cannot authorize.
3. Inject the approved optional `EditorContext.agentHost`. Its launch requests
   contain captured selection/preset IDs, never tool authority. Its output method
   validates the captured source/access/run, publishes an unsaved tab exactly once
   by operation ID, and returns the installed output's authoritative receipt.
   The iframe host bridge for this port is a separate integration task. Until it
   exists, new-document tools must not be advertised; manual `openNew` is unchanged.
4. Preserve receipts across cancellation and settle/reconcile unknown outcomes.
   Dispose the agent endpoint before destroying its editor. A mount that resolves
   after disposal is destroyed without announcing an agent surface or resuming
   AI availability. Editor adapters must also revoke their own local work during
   handle disposal, including mounts which complete after the endpoint closed.

`apps/web/src/agent-endpoint.ts` supplies the production helper used by
`editor-runtime.ts`. Its lifecycle tests exercise delayed mount, live availability,
missing surfaces, foreign sessions, late disposal and revocation-before-destruction.
They do not mount the shell, call a provider or accept the production panel.

## Reconciliation of inner undo acknowledgements

An adapter may expose a local-only `reconcileUndo` capability. It accepts only an
already-recorded exact undo request and may query/replay that request's retained
commit identity. It must not initiate a new inverse. The RPC endpoint invokes it
only after the same undo envelope previously settled as indeterminate; concurrent
replays share one pending reconciliation. Successful cached results remain cached,
and adapters without the capability are never asked to execute undo twice.
Malformed, thrown or foreign-stamp reconciliation replies remain indeterminate.

## Docs writer channel

`EditorContext.agentWriter` is an optional, credential-free port for the Docs
long-form writer. It travels over the same owned tab port as the agent RPC but
uses its own `agent-writer-request`/`agent-writer-event` envelopes, scoped by
mount session and write request ID. The shell decides authority from its own
running session; the editor only proposes a write for its current run ID. See
[the writer controller](docs-writer-controller.md#production-integration).

A Docs `write_document` call stays unacknowledged for the whole stream and any
open Keep/Discard choice. The shell writer host therefore reports liveness for
its active write, and the workspace calls the client's local
`extend(match)` for exactly that run's pending `write_document` execute. This
restarts only that acknowledgement deadline (30 seconds by default); it never
settles or replays a request, and the normal deadline resumes as soon as the
write ends. Acceptance: `agent RPC extends only matching pending
acknowledgements and still times out after liveness stops`, `writer host keeps
the pending write call alive only while a write is active`, `writer liveness
extends only the pending write_document acknowledgement`.
