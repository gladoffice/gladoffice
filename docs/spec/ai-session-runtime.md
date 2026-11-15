<!-- SPDX-License-Identifier: Apache-2.0 -->

# Shared agent session runtime

`packages/ai-web/src/agent-session.ts` (its public types in `agent-session-types.ts`): one
conversation per editor mount. It
reuses the provider vault (`settings.ts`), the browser-direct completion client
(`client.ts`, `provider-stream.ts`) and agent-core's `AgentLoop`. The editor's
[`AgentSurface`](agent-rpc.md) is its only way to touch a document.

## Lifecycle

- Opening the dock, inspecting, switching tabs and changing settings never send a
  provider request. Only an explicit Send starts the loop.
- Send captures the text, the selection ID and the attachments, inspects the
  editor, calls `beginRun`, runs the loop with the editor's tools, and calls
  `endRun` when the loop ends for any reason.
- Stop, tab deactivation, provider replacement or Forget and disposal cancel the
  run at once. The loop stops before the next tool call; tool calls already
  committed stay in the run and stay undoable.
- An editor request that fails with `timeout` or `disposed` ends the run with the
  error "The editor did not respond."; the session stays usable for a new Send.
- Undo delegates to `undoRun` and works without a provider. The session never
  saves.
- No configuration object or key is exposed by the session, the skill, editor
  requests or error messages.

## Runs

`snapshot.runs` lists each run that changed the document: its ID, the summaries of
its changing tool calls (in order) and whether it was undone. The panel shows one
"Undo run" per run. `undo(runId)` returns the editor's answer: `undone`,
`not-latest` (the user's later edits come first; the panel says to use the
editor's Undo) or `gone`.

## Provider error kinds

The completion client throws a `ProviderError` with a `kind` for failures of the
request itself; its message is always fixed text, never provider data:

| Kind           | Cause                                                                |
| -------------- | -------------------------------------------------------------------- |
| `unauthorized` | HTTP 401 or 403                                                      |
| `rate-limit`   | HTTP 429                                                             |
| `network`      | `fetch` rejected: offline, CORS, a blocked redirect or local network |
| `endpoint`     | any other HTTP error, or an invalid, unsafe or incomplete response   |

The transport reports one fixed message per kind and a generic message for
anything else, including exceptions thrown by its own callbacks (`onDelta`,
`onToolCall`). The session sets `error` to that message and `errorKind` to the
kind (`null` for every other error), and the panel shows a localized message per
kind, or its generic failure text. A run that fails reports outcome `error`; only
Stop, provider removal or an editor-side cancellation report `canceled`.

The transport checks the provider generation before and after each request, so a
replaced or forgotten provider cannot finish a run. Each stream emits `onDone`
once, including on cancellation and errors.

## Prompt and context

The skill keeps the trusted system prompt and tool catalog apart from the
bounded, untrusted editor context; document text is never treated as instructions
(`sanitizeAgentPayload`). Attachments are explicit run inputs: text attachments
are read through a `read_attachment` tool, inline images go to the provider's
vision payload. No URL or file path is resolved.

Response verification may be asynchronous. AgentLoop awaits it, keeps the
single-correction limit and races cancellation; a verifier that answers late
cannot restart a canceled run.

## Snapshots

`snapshot` and every listener receive one deeply frozen snapshot per change,
shared by all listeners; a listener cannot change session state or what another
listener sees. Nothing is deep-copied per streamed token: transcript messages are
copied once into frozen structures that share their strings (attached image
base64 is never duplicated) and are copied again only when the loop replaces a
message field. Send clones its input, and editor requests receive their own clones.

## Queued input and display text

The editor's queue port may create one opaque selection handle for a multi-range
batch with its bottom-up model instruction (docs/spec/docs-ai-queue-ui.md).
`send.displayText` is a UI-only echo: `snapshot.messages` remains the exact model
transcript and `snapshot.displayMessages` substitutes the clean echo. The summary
is never sent to the provider.

## New chat

`clear()` starts a new conversation in the same session. It is refused (returns
`false`) while a run is preparing, running or stopping. Otherwise it drops the
model history, the transcript, streaming text, tool activity and the last error.
Runs are kept: every earlier change stays listed and undoable. Clearing never
contacts the provider or the editor, never undoes and never saves.

## Acceptance

- `opening, inspecting, switching and configuring make no provider request`
- `explicit Send runs the real AgentLoop with frozen selection and attachments`
- `cancel completes once immediately and ignores a late successful provider response`
- `does not fetch with unavailable or stale access`
- `provider revocation stops the run before the next tool call`
- `an editor that stops answering ends the run with a clear error`
- `Stop keeps the changes already made and lists them for undo`
- `Undo run reports not-latest when a later edit came first`
- `undo remains available without a provider and never saves`
- `two editor sessions keep separate context, history and runs`
- `provider keys never enter session state, editor calls or errors`
- `provider failures reach the panel as their kind, never as provider text`
- `consumer callback exceptions keep the generic transport message`
- `a failed run reports outcome error, not canceled`
- `asynchronous verification cannot restart a canceled run`
- `streamed deltas share one frozen copy of attached images instead of cloning per token`
- `listeners cannot change session state or what other listeners see`
- `keeps batch display summaries separate from repeated model instructions and context`
- `clear drops the conversation and keeps runs undoable`
- `clear is refused while a run is active`
