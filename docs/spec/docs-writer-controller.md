<!-- SPDX-License-Identifier: Apache-2.0 -->

# Reusable Docs long-form writer

`createDocWriterController` in `packages/docs-core/src/ai/doc-writer-controller.ts`
extracts the long-form request/lifecycle behavior from the retained React panel.
It implements the existing `AiDocWriter` interface without React, provider
configuration, editor globals, persistence or file APIs. It reuses `streamText`,
`buildDocWriterRequest`, `extractFragment`, `countFragmentBlocks` and the existing
200,000-character cap. Canonical `executeTool` and `DraftLanding` still own draft
rendering, restricted HTML parsing, final document edits and undo.

## Trusted boundary

One controller belongs to one document/chat session. Its trusted `getTransport`
callback returns an already-authorized transport only when `write` is explicitly
invoked. Construction, subscription and state inspection never request a provider.
The transport and language directive are captured once per write, including its
single retry after an empty result. There is no retry after partial output.
Missing configuration and already-aborted requests fail without a request.

Transport objects and provider configuration must stay in the trusted shell.
Only bounded fragment data, progress counts and typed lifecycle/decision messages
may cross a future editor channel, tied to that channel's existing document,
session and access generations. This factory is not an RPC transport and does not
authorize serializing configuration or credentials. Raw provider error text is
never exposed through its snapshots or result errors, since it may contain keys.
The controller cannot authorize final edits: the shared surface must retain its
source, revision, permission and access checks before adoption.

## State and settlement

The snapshot is idle, writing, partial, or disposed. Writing and partial snapshots
contain the cumulative extracted HTML, rough block count and controller-local
monotonic write ID. Partial state adds a safe reason (`error`, `stopped`, or
`max_tokens`), never an arbitrary provider diagnostic. Subscribers receive the
current immutable snapshot immediately and subsequent updates until unsubscribed.
Listener/progress exceptions cannot leave a run pending or corrupt other listeners.
The UI may throttle its own rendering; no controller-owned UI timer is required.

Complete output resolves immediately. An empty result retries at most once and
then fails. A nonempty interrupted stream remains pending until the user chooses
Keep or Discard using the matching write ID. Keep returns the existing truncated
result; Discard returns failure. Stale or duplicate decisions cannot affect a
later write. A second concurrent write is rejected without interrupting the first.

`stop()` cancels only the provider stream. If content arrived, it offers the
partial decision while the editor run still has authority; an empty stopped stream
fails without retry. External AbortSignal cancellation, `abandon()` (New chat,
Forget, source/policy invalidation), and `dispose()` are hard cancellation. They
discard pending output and settle an open decision without waiting for a provider
that ignores cancellation. No late callback, complete result, or Keep revives
that run. Abandon permits a new write; Dispose is permanent. Cleanup is idempotent
and removes signal listeners. Tabs/controllers keep all state separate.

## Acceptance test names

- `construction and inspection never request a provider`
- `writes one tool-less request with cumulative extracted progress and captured language`
- `empty output retries once with the same captured transport and prompt`
- `partial output waits for a matching keep or discard decision without retry`
- `Stop retains partial output but external cancellation discards it`
- `abandon and disposal reject late results and stale decisions`
- `overlapping writes are rejected and separate controllers stay isolated`
- `raw provider diagnostics never enter writer snapshots or results`
- `listener failures and transport startup failures still settle safely`
- `the real writer renders a history-free draft and keeps it as one undoable edit`
- `discard and authority cancellation remove the real draft without changing content`
- `kept partial content preserves unrelated manual edits and track-change behavior`

## Production integration

The trusted shell owns one writer host per tab agent session
(`apps/web/src/agent-writer-host.ts`, loaded lazily with the session). It owns
the controller, the configured direct-provider transport from `@gladoffice/ai-web`
and the shell's live language, captured per write as a by-language directive
(`packages/docs-core/src/ai/lang-directive.ts`); the editor frame never selects
the language, provider or model. Only the pure request helpers
(`doc-writer-request.ts`) are imported by the shell, never the editor schema.

A write is accepted only for the shell session's currently running run ID while
the provider is available; its access generation is captured. The host
hard-cancels (abandons) the write when that run stops, is replaced or finishes,
when the provider generation changes or is forgotten, on deactivation and New
chat, and disposes it on tab close before the RPC client/server retire. A second
write while one is active is rejected without affecting the first.

### Channel

Messages use the tab's existing MessagePort, scoped by the mount session ID and
an editor-minted write request ID. Editor to shell: `write` (run ID and the
bounded plan/title/context only), `stop`, `decide` (controller write ID plus
keep) and `cancel`. Shell to editor: `update` (writing or partial snapshot:
write ID, cumulative fragment, block count, safe partial reason), `decided`
(accepted boolean) and `result` (ok, fragment, truncated, safe fixed error).
Fragments are at most 200,000 characters; progress is coalesced to one
snapshot per 100 ms while partial and result flush immediately. Unknown fields,
foreign sessions and malformed shapes are ignored or rejected. Provider
configuration, keys, transport objects and raw provider errors never cross;
result errors are replaced by fixed text unless they are one of the
controller's own safe messages. A decision for another request or write ID, or
a repeated decision, is answered `accepted: false` and cannot affect a later
write. The editor client settles a write locally as canceled as soon as its
signal aborts (it sends `cancel` but never waits for the shell), and settles
every pending write and decision when the channel is disposed; late shell
events are ignored.

### Docs adapter and UI

`EditorContext.agentWriter` carries the client port. `createDocsAgentMount`
passes a `getWriter` built from it, so `write_document` appears in the
production manifest only when the shell supplied a writer port and the document
is editable. The surface hands the port the tool input; the port renders a
history-free `DraftLanding` in the live document at the same position the
canonical tool computes, feeds the same snapshots to the canonical detached
preparation, and removes the live draft before the result returns (and at once
on cancellation). Draft transactions do not advance the adapter's body revision
but are kept in its step journal; any manual edit during the draft still makes
the run stale. The guarded shared surface then installs the prepared result as
one undoable transaction. A policy-revision change while writing cancels it.

The Docs frame shows a status card while writing (`aiWritingDocument` with a
Stop button) and, for partial output, the existing Keep/Discard card
(`aiPartialTitle`, `aiPartialBody`, `aiPartialAdopt`, `aiPartialDiscard`).
Stop stops only the writer stream and keeps the run's authority, so Keep can
still adopt. Canceling the shared run, Forget, New chat, tab close, source
replacement and permission loss are terminal: the card disappears, no Keep is
offered and late output is ignored. The card is hidden with every other AI
surface until a provider is configured.

Acceptance (apps/web): `writer host streams one authorized write with captured
language and coalesced progress`, `writer host rejects writes outside the running
session run`, `Stop offers the partial and Keep returns it as truncated`, `writer
host hard-cancels on <run stop, run replaced, access change, Forget, abandon,
dispose>`, `writer host rejects stale and duplicate decisions`, `writer channel
messages never carry provider configuration or raw diagnostics`, `writer client
settles locally on abort and ignores late shell events`, `workspace routes writer
messages and disposes the host before the channel`, `editor runtime injects the
writer port, routes its events and settles it on disposal`.

Acceptance (Docs, real editor): `the production mount advertises write_document
only with a writer port`, `a mounted write streams a visible live draft and
installs one undoable edit`, `Stop then Keep adopts the partial through the
guarded surface`, `Stop then Discard leaves the document unchanged`, `canceling
the run mid-stream removes the draft without late application: <endRun, session
stop, read only, dispose>`, `a manual edit during the draft makes Keep stale
instead of adopting`, `the writer card renders progress Stop and Keep Discard in
the live language`, `Docs browser entry advertises write_document and shows the
live draft card with a shell writer port`.

Browser acceptance (`e2e/web/docs-writer.spec.ts`, Chromium, an in-page mocked
streaming provider that holds each response open until the test releases it):
`a dock request streams a visible draft and one Undo removes the written text`,
`Stop with partial output then Keep keeps the written text`, `Stop with partial
output then Discard leaves the document unchanged`, `closing the tab mid-stream
applies nothing later`.
