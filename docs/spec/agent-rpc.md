<!-- SPDX-License-Identifier: Apache-2.0 -->

# Agent surface and RPC

One AI dock in the shell serves every editor. The dock asks the editor's agent
surface for context, the tool catalog and tool execution; the editor answers. That
is the whole protocol: plain request and response over the tab's existing
MessagePort (decided by the owner, 2026-10-11).

Same-origin frames do not lose messages, and a frame that dies takes its session
with it, so there is no replay, no receipts, no reconciliation and no ledger. A
request that gets no answer in time, or a frame that goes away, ends the run with a
clear error.

## The surface

`packages/platform/src/agent.ts` holds the type-only contract.
`EditorHandle.agent` is optional; an editor without it shows "not available in
this editor yet" in the dock.

```ts
interface AgentSurface {
  inspect(request: { selectionId?: string }): Promise<Reply<AgentContext>>
  beginRun(request: {
    runId: string
    selectionId?: string
    attachmentIds: string[]
  }): Promise<Reply<null>>
  execute(request: { runId: string; call: AgentToolCall }): Promise<Reply<ToolExecution>>
  endRun(request: { runId: string }): Promise<Reply<null>>
  undoRun(request: { runId: string }): Promise<Reply<'undone' | 'not-latest' | 'gone'>>
  verifyResponse?(request: {
    runId: string
    text: string
    executed: ExecutedToolCall[]
  }): Promise<Reply<string | null>>
}
interface AgentContext {
  manifest: { domain: AgentDomain; tools: AgentToolDef[]; systemPrompt: string }
  document: string // bounded, untrusted document data
  selection: { id: string; summary: string } | null
}
```

- **Inspect** returns the trusted system prompt and tools, bounded document text
  and the selection. Without `selectionId` it captures the live selection; with one
  it returns that captured selection (a captured selection survives the composer
  taking focus) or fails `stale` once it is released or the source was replaced.
- **A run** is one Send. `beginRun` refuses (`busy`) while another run is active.
  `execute` runs one tool; the editor validates the tool name against its current
  catalog and the input against its schema, and checks its own permissions
  (`forbidden` when read-only). Calls are serialized. `endRun` ends the run; Stop
  calls it too. Tool calls committed before Stop stay part of the run.
- **Undo.** One AI run is one undo group in the editor's own history. `undoRun`
  undoes that group if it is still the latest change in the editor (`undone`);
  otherwise it changes nothing and answers `not-latest`, and the user undoes in order
  with the editor's own Undo (their later edits first, then the AI step). A run with
  no changes, an unknown run, or a run whose source was replaced answers `gone`.
  Selective undo of an AI run under later user edits is not offered.
- **Errors** are `Reply` failures with a code (`invalid`, `unsupported`,
  `forbidden`, `stale`, `busy`, `timeout`, `disposed`) and a short message the
  editor wrote. A thrown exception never crosses: the surface helper and the RPC
  server answer a fixed generic message instead.
- **Output in another tab.** A tool that derives a new document (Sheets' CSV copy,
  PDF extracts) opens it with the ordinary `EditorContext.openNew(file, { background:
true })`: a new, unsaved tab behind the one whose dock holds the conversation. Each
  tab is undone or closed on its own; there is no cross-tab undo. Acceptance: `an AI
output opens in the background, a user copy in front`.
- **Saving** stays a user action. No tool saves, exports or downloads.

## Images in tool results

A tool result may carry pictures besides its text: `ToolExecution.images` and
`AgentToolResult.images` are lists of `AgentImage` (`{ base64, mime }`, raw base64
without a `data:` prefix). Each editor's `render` tool uses them
([agent-editors.md](agent-editors.md#render)); any other tool may too.

- **Bounds** (`packages/agent-core/src/images.ts`, `boundToolImages`): PNG, JPEG or
  WebP only; valid base64; at most 4 images per result, 4 MiB of base64 per image
  (under Anthropic's 5 MB per-image limit) and 8 MiB per result. Anything else is left
  out and the output says how many were. `createAgentSurface` applies the bounds before
  a reply leaves the editor, and the loop applies them again before history.
- **Size.** Renders default to a long side of at most 1,568 px (the size Anthropic
  uses without downscaling; OpenAI and Gemini tile it), PNG, or JPEG when PNG is over
  the per-image budget. A `scale` input (0.25 to 2) multiplies that size.
- **History.** The conversation keeps the 8 newest tool pictures; an older one is
  replaced by a note telling the model to render again. In the compaction budget a
  picture counts 8 KiB (its token cost, not its base64 length), so pictures do not
  fold the conversation early. Stale-output squashing and
  the compaction summary request drop tool pictures. Pictures live only in the
  in-memory conversation: nothing stores a transcript, and the activity rows the dock
  shows carry the text only.
- **RPC.** Pictures travel as base64 strings in the ordinary reply. An `execute`
  reply over 12 MiB (`MAX_REPLY_BYTES`: 8 MiB of pictures plus bounded text) is
  refused with `invalid` on both ends; other replies keep their own bounds.

`createAgentSurface(host)` (`@gladoffice/platform/agent-surface`) implements the
contract around a small editor host: selection capture, one active run,
serialized calls, catalog check, error sanitizing and run bookkeeping. The host
supplies the prompt, the tools (given the run's captured selection, so an editor
can offer a narrower catalog for a selection), document text, selection, tool
execution and `undoRun`. Every editor uses it: Code & Text, the artboard editors,
Docs, Sheets and PDF ([pdf-agent.md](pdf-agent.md)).

## RPC

`createAgentRpcClient({ sessionId, send, timeoutMs })` returns a surface proxy
plus `receive(message)`, `extend()` and `dispose()`.
`createAgentRpcServer({ sessionId, surface, send })` returns `receive` and
`dispose`. Both multiplex the tab's existing port; neither installs a global
listener.

- Request `{ type: 'agent-request', sessionId, requestId, method, args }`, reply
  `{ type: 'agent-response', sessionId, requestId, reply }`. The request ID only
  pairs a reply with its request. Messages for another session, unknown methods,
  arguments that are not plain JSON objects, request arguments over 1 MiB and
  `execute` replies over 12 MiB are ignored or answered `invalid`.
- A request without a reply fails with `timeout` after 30 seconds. A Docs
  `write_document` call streams for longer: while the writer reports activity the
  workspace calls `extend()`, which restarts the deadline of the pending requests.
- `dispose()` fails every pending request with `disposed`; a reply after that is
  ignored. The shell disposes the client when the tab closes or its frame is
  replaced, which ends a running session.
- Keys, provider settings and file platform capabilities never cross. Tool
  arguments are JSON data, validated again by the editor.

## Runtime plumbing

The shell mints an `agentSessionId` per editor mount and passes it in the iframe
initializer and `EditorContext.agentSessionId`; without it the editor exposes no
surface. After mounting, the editor runtime sends
`{ type: 'agent-ready', sessionId, available }`, where `available` means the
handle has a surface (not that a provider is configured). `setAi(available)` only
shows or hides the editor's own AI controls. The endpoint is disposed before the
editor is destroyed. A mount that resolves after its tab closed is destroyed
without announcing a surface.

`EditorContext.agentHost` carries what the editor may ask of the shell:
`requestAgent` (open the dock with a captured selection, a preset or a typed
instruction) and `readAttachment` (bytes of a file the user attached to the
running run; see [workspace-agent-host.md](workspace-agent-host.md)).

## Docs writer channel

`EditorContext.agentWriter` is the credential-free port for the Docs long-form
writer. It travels over the same tab port as the agent RPC with its own
`agent-writer-request`/`agent-writer-event` envelopes; see
[the writer controller](docs-writer-controller.md#production-integration).

## Acceptance

- `agent RPC round-trips context, tool calls and run undo`
- `agent RPC ignores foreign sessions and rejects malformed requests`
- `agent RPC answers a thrown editor error with a generic message`
- `agent RPC times out a request the editor never answers`
- `agent RPC extend keeps a long tool call alive and still times out after activity stops`
- `agent RPC disposal fails pending requests and ignores late replies`
- `agent RPC carries tool images and refuses a tool reply over the reply limit`
- `agent surface bounds the images a tool returns`
- `a tool result carries its images to the next request`
- `tool images are bounded: unknown formats, bad base64 and oversize images are left out`
- `the model is told when images of a result were left out`
- `the conversation keeps only the newest images`
- `real-size render pictures do not fill the compaction budget`
- `the compaction summary request carries no tool images`
- `agent surface keeps a captured selection after focus moves`
- `agent surface refuses a second run and tools outside the catalog`
- `agent surface keeps editor error messages and hides thrown ones`
- `agent surface undoes a run only while it is the latest change`
- `agent surface offers the host's catalog for the captured selection`
- `editor runtime forwards AI availability and disposes its agent endpoint first`
