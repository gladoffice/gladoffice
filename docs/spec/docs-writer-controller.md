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

## Integration TODO (not implemented by this extraction)

The production `createDocsAgentMount` still supplies no writer. The existing shared
surface prepares `write_document` on a detached editor; it does not display the
legacy live document draft. Its injected-writer tests do not prove production
streaming or visible draft UI. Existing React `AiPanel.tsx` remains unchanged until
its replacement is mounted and accepted.

Claude's shell/iframe integration must bind the trusted configured transport and
live language to a per-session controller, supply the existing `getWriter` port
through a credential-free channel, and render safe draft/progress/Keep/Discard UI.
The UI must distinguish stopping a writer stream (partial choice, authority still
valid) from canceling the shared run (terminal, no Keep). Forget, New chat, tab
close, source replacement and permission/access loss must hard-cancel before
retiring the channel. Stale decisions carry a write/session identity and reject.
The guarded shared adapter, not a retained UI draft, decides final adoption.
Actual mounted streaming, draft visibility, keyboard focus, live locale/theme and
all shared-run cancellation paths remain production integration acceptance gates.
