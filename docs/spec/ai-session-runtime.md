<!-- SPDX-License-Identifier: Apache-2.0 -->

# Shared agent session runtime

This provisional 9b runtime implements the approved shared agent contract without
claiming production panel or editor integration. It reuses the existing provider
vault, browser-direct completion client and AgentLoop. The platform AgentSurface
is the only editor authority; runtime snapshots never restore document state.

## Lifecycle and trust boundaries

A session belongs to one shell-minted editor mount. Inspection captures the
editor-owned selection and document stamp without contacting a provider. Only an
explicit `send` starts AgentLoop. Each send captures provider generation, context,
selection and explicitly supplied attachment IDs/images. No configuration object
or key is exposed by the session, skill, editor RPC or diagnostic messages.

Provider setting intent and Forget invalidate the previous access generation
synchronously, before persistence awaits. A failed remembered replacement can
restore the previous usable configuration only under another generation. Initial
hydration and successful remembered activation each advance generation as well;
same-generation false-to-true access replay is rejected by the editor. A key-free
hydration origin allows the first explicit Send to finish loading settings without
mistaking initial availability for provider replacement. Aborted requests cannot
become current again. Opening settings, loading context, changing
providers and switching tabs never send a provider request.

The existing nonstreaming completion client is adapted to AgentTransport. Each
stream emits `onDone` once, including cancellation and errors, and ignores late
completion callbacks. Provider generations are checked before and after each
request. Provider errors are summarized without reflecting thrown data.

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
Stop, revocation or an editor-side cancellation report `canceled`. The editor
ledger still receives `canceled` for a failed run, since its edits stopped early.

The skill freezes trusted prompt/catalog separately from bounded, untrusted
editor context. It mints operation IDs outside model data, advances its expected
stamp only from acknowledged source receipts, and never adopts a fresh stamp to
bypass a stale edit. Attachments remain explicit run inputs; no arbitrary URL or
filesystem resolver is added.

Stop, tab deactivation, provider replacement and disposal cancel streaming at
once. A canceled AgentLoop tool event does not prove that an editor was unchanged.
The session awaits the authoritative end-run receipt ledger before reporting a
settled outcome. A lost or indeterminate acknowledgement remains indeterminate
until queryRun reconciles it; another run is blocked meanwhile. Undo delegates to
the editor surface and remains available after Forget; the session never saves.

Response verification may be asynchronous. AgentLoop awaits it, retains the
single-correction limit and races cancellation. Delayed verification cannot
restart canceled or reset runs. Composed skills retain synchronous return values
when every verifier called before the result is synchronous.

## Snapshots

`snapshot` and every listener receive one deeply frozen snapshot per change,
shared by all listeners; a listener cannot change session state or what another
listener sees. Nothing is deep-copied per streamed token: transcript messages are
copied once into frozen structures that share their strings (attached image
base64 is never duplicated) and are copied again only when the loop replaces a
message field. Data still crosses trust boundaries as copies: Send clones its
input, and editor requests receive their own clones.

## Acceptance test names

- `settings intent invalidates access before persistence settles`
- `failed remembered replacement restores access under a new generation`
- `transport completes exactly once on success, failure and cancellation`
- `transport rejects stale access before and after provider completion`
- `opening, inspecting, switching and configuring make no provider request`
- `explicit Send runs the real AgentLoop with frozen selection and attachments`
- `cancel reconciles an already committed edit from the authoritative ledger`
- `an indeterminate run blocks Send until reconciliation succeeds`
- `provider revocation cancels tools before storage settles`
- `two editor sessions retain isolated context, history and receipts`
- `undo remains available without a provider and never saves`
- `asynchronous verification cannot restart a canceled or reset run`
- `provider keys never enter session state, editor calls or errors`
- `provider failures reach the panel as their kind, never as provider text`
- `consumer callback exceptions keep the generic transport message`
- `a failed run reports outcome error, not canceled`
- `streamed deltas share one frozen copy of attached images instead of cloning per token`
- `listeners cannot change session state or what other listeners see`

These tests use mock provider responses and local contract fixtures. Real editor
mutation/undo tests, the production dock, browser acceptance, and paid-provider
CORS remain independent integration gates.

## Acknowledgement and mounting details

The observable `running` state means beginRun was accepted. `send` returns an
`accepted` boolean so a UI can retain drafts rejected during preparation. A
synchronous Stop during that notification prevents even the first provider call.
The session hydrates remembered access on open without contacting a provider.

A lost begin response is reconciled with endRun before another run can start.
A lost undo response retains its exact request ID, target and expected stamp;
reconciliation replays that idempotent request through the endpoint. queryRun
alone cannot establish undo completion. Disposal waits for an explicit undo that
has already started rather than reporting it settled early.

The shell must create one session per editor mount and call deactivate on tab
switch/source replacement and dispose on close. This module does not mount the
production dock or add editor selection/attachment resolver capabilities. Text
and image attachments are frozen at Send; attachment bytes other than inline
images remain behind a separately injected trusted editor resolver. The buffered
completion client does not supply incremental provider streaming, even though the
panel and loop retain a compatible delta interface.

## Queued input presentation and attachment discovery

The trusted editor/UI queue port may create one opaque selection handle for a
multi-range batch and supply the matching bottom-up model instruction. Runtime
accepts only that editor-captured handle; model-supplied range IDs never create
selection authority. The queue owner retains editability, anchor/orphan policy,
queue-order summary and acceptance-based consumption.

`send.displayText` is an optional UI-only user echo. `snapshot.messages` remains
the exact model transcript; `snapshot.displayMessages` substitutes clean user
echoes while retaining image metadata. The runtime retains the original model
history privately when starting subsequent loops. Per-message associations keep
repeated identical model instructions with different queue summaries distinct;
the summary is never substituted into a provider request. The projection follows
the loop's bounded history rather than creating a second model conversation.

Explicit attachment IDs and optional names are included as untrusted context so
the model can address a trusted read_attachment resolver. Only inline images are
passed directly through the provider vision payload. No URL/path lookup is added.

Additional acceptance names:

- `runs and undoes through the direct endpoint after Forget without additional provider calls`
- `priority Stop reaches a prepared editor mutation over MessagePort and prevents commit`
- `cached lost undo acknowledgement reconciles one editor undo with the exact request ID`
- `pending timed-out undo is reconciled without starting another mutation`
- `an invoked begin with a lost reply is settled through the real endpoint`
- `keeps batch display summaries separate from repeated model instructions and context`
- `reports cancellation from the authoritative end ledger even without a local Stop`
- `coalesces concurrent reconciliation so a late duplicate cannot overwrite a newer run`

## New chat

`clear()` starts a new conversation in the same session. It is refused (returns
`false`, changes nothing) while a run is preparing, running or stopping, while an
undo or reconciliation is pending, and while a run or undo outcome is
indeterminate: the caller stops the run first and an uncertain state must be
reconciled. Otherwise it synchronously drops the model history, the transcript and
its display projection, streaming text, tool activity, the last error and the stored
editor context (a prepared `contextId` can no longer be sent), and invalidates
in-flight inspections. Receipts and undone receipt IDs are kept: every earlier
change stays listed and undoable through `undo`, exactly as after Forget. Clearing
never contacts the provider or the editor, never undoes and never saves. A later
Send starts a fresh model history.

- `clear drops the conversation and keeps receipts undoable`
- `clear is refused while a run or an uncertain outcome is pending`
