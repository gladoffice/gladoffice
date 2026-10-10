<!-- SPDX-License-Identifier: Apache-2.0 -->

# Shared agent panel runtime UI

This 9b implementation adds a new Svelte panel in `packages/ai-web`. The shell
mounts it in its agent dock (docs/spec/shell.md, Agent dock); it does not replace
any editor's own legacy AI component. Production 6b acceptance remains a separate gate. The accepted shared agent contract
and `ai.md` govern execution; this panel is a view of `AgentSession`, never a second
agent loop, provider vault, document history, file saver or exporter.

## Session and mount ports

The shell creates one `AgentSession` and `createAgentPanelModel(session, options)`
per mounted source. It injects the model into `AgentPanel.svelte`, supplies current
`lang`, complete translated `strings`, `theme`, optional presets, `onClose`, and an
explicitly incremented `focusRequest` when opening or focusing the composer. The
panel subscribes to snapshots and unsubscribes when switched or unmounted. The
shell remains responsible for `model.deactivate()` on tab switch (it invalidates pending batch preparation and calls `session.deactivate()`) and
`session.dispose()` plus `model.dispose()` when that source closes. A new source
uses a new pair, so drafts, selection handles, attachments and receipts never
migrate by active-tab identity. The panel never disposes a background session just
because its dock is hidden.

Editor selection/preset requests must capture an editor-owned selection ID before
moving focus. `model.enqueue({ id, selectionId, summary, prompt? })` preserves that
handle. `model.selectQueued(id)` chooses its original target; moving the editor's
live selection cannot retarget it. A preset only fills the draft. Both queued
selection and preset compose actions require a later explicit Send, unless the
shell separately handles an already-authorized `send-preset` action by invoking
`model.send()` directly. Merely rendering, changing provider settings, inspecting
context, queueing, changing locale/theme or switching the active model does not
send. The component never interprets a new prop as permission to Send.

The optional `prepareAttachments(files)` port is a trusted, local, user-file
resolver returning `AgentSessionAttachment` records. It must register non-image
bytes with the editor's trusted resolver and provide image data through the
existing `AgentImage` shape. The panel accepts picker and clipboard files only
through that port, retains returned IDs/names/images, and sends the exact selected
references to `session.send`. It never fetches a model-supplied URL or path. Delayed
attachment preparation after model disposal is ignored. Removing a chip changes
only the unsent draft, not an already accepted run's captured attachments.

## Composer, activity and history

Draft and queue state belong to the UI model. Runtime messages, streaming text,
tools, statuses and receipts are read from the real session. Send is guarded
against duplicate clicks and keeps a rejected draft intact; it clears only the
accepted draft and its attachment/selection references. A subsequent draft typed
while the accepted run streams is retained. The last accepted request can be
restored into the composer without starting a request.

Enter sends, Shift+Enter inserts a newline, and IME/composition Enter never sends.
Escape in the composer stops an active run; while idle it closes the panel. Stop
remains `stopping` until the runtime's authoritative cancellation/receipt
settlement completes. Indeterminate execution exposes explicit reconciliation and
does not claim that no change occurred. The panel displays tool activity,
plain-text tool output, escaped assistant messages and receipt summaries. It
never renders model HTML, remote images or automatic links. Streaming follows the
transcript end while the user is already at the end; a manual scroll away is
preserved. Tool-call-only assistant turns do not create empty transcript bubbles.

Receipts, including canceled-but-committed effects, remain visible and undoable
through `session.undo`, without the panel restoring snapshots. Per-tool and
whole-run actions show acknowledged success, conflict, expired and indeterminate
outcomes. Undo is blocked while the runtime is active/indeterminate or another
undo is pending. Tail-only receipts disclose their limitation. Removing a provider
hides new AI composer/actions but preserves existing transcript and local undo;
no new AI control appears without configured access.

## Language, theme and focus

All UI labels use the new English source/schema in `agent-panel-strings.ts`.
Translation authoring and linguistic review remain assigned to Sol 6.1 high.
The caller swaps complete dictionaries and `lang` together; this implementation
must not claim all 21 translations are delivered until those files exist. Tests
use synthetic English-prefixed strings to verify live updates mechanically.
Arabic/Hebrew use the shared `htmlDir` helper. The narrow layout uses logical CSS
properties, wrapping controls and bounded scroll regions. Colors use existing
chrome tokens, never document content colors or literal color values.

Live locale/theme/snapshot updates preserve the textarea node, draft and focus.
Focus is requested only by a caller action or choosing a queued target, with a
late-focus guard. Closing returns focus to a connected previous element only if
focus was still in the panel. The nonmodal panel does not trap Tab or steal focus
from another control during asynchronous updates. The production shell still
must connect its editor focus guard and dock positioning.

## Acceptance test names and evidence levels

- `mount, context, queue, preset, locale and theme changes never send`
- `explicit Send forwards the captured selection and local image attachments`
- `rejected Send retains the draft and duplicate Send starts one request`
- `streaming updates preserve the next draft and do not duplicate transcript text`
- `Stop stays pending until authoritative settlement and retains committed receipts`
- `provider removal hides new AI actions but keeps receipt Undo available`
- `per-tool and whole-run Undo display conflicts without dropping receipts`
- `switching session models isolates drafts, queues, messages and attachments`
- `Enter sends, Shift+Enter and composition do not, and Escape stops`
- `live locale and theme preserve focus and use RTL direction`
- `late attachment preparation after disposal does not populate another session`
- `panel text escapes model content and never starts resource requests`
- `real mocked AgentSession sends only after explicit UI submission`

Client-compiled Svelte/jsdom interaction tests exercise events and reactive DOM;
server rendering or compile-only tests cannot establish those behaviors. Real
browser narrow/RTL geometry, focus with an editor iframe, active-tab shell
integration, production build and full language matrices are separate required
checks. No unrun browser gate or production mount is implied by isolated tests.

### New chat and released selections

`createAgentPanelModel` accepts an optional trusted `releaseSelection(selectionId)`
port. The model calls it when the user removes a captured selection chip, and on
`newChat()` for every chip still queued. A selection consumed by an accepted Send is
not released, since "Use last prompt" can restore it.

`model.newChat()` invalidates pending batch preparation, stops an active run and
waits for its settlement, then calls `session.clear()`; once that succeeds it
forgets the last request and drops and releases the selection chips. The unsent draft and its attachments are kept,
and the editor-owned batch queue is untouched. It returns `false` and keeps the
conversation when the session refuses to clear (an indeterminate outcome). The host
abandons any editor-side long write before calling it. The New chat control is the
host's (the shell dock footer); the panel adds no label for it.

- `newChat stops the run, releases queued selections and clears the session`
- `removing a selection chip releases its capture`

### Lazy locale port

`createAgentPanelLocale()` starts with English and exposes `snapshot`, `subscribe`
and `changeLanguage(lang)`. It lazy-loads only a bundled non-English dictionary,
then publishes `{lang, strings}` atomically. Failed or superseded loads retain the
prior snapshot and return `false`; the shell can use its existing language-error
notice. The host must update both panel props in the same render. Locale loading
has no provider or editor dependency. The new `agent-panel-locales` directory is
owned exclusively by the delegated translator.

The standalone provider `complete()` API remains buffered for compatibility. The
shared-agent transport uses the incremental direct-provider contract below; panel
snapshots alone are not evidence of real provider or production-shell acceptance.

### Editor-owned batch edit queue

The simple captured-selection chips are not a replacement for Docs' inherited
batch queue (`docs-ai-queue-ui.md`). A separate optional
`AgentPanelEditQueuePort` supplies live editor-owned rows and immutable batch
captures. Each row retains its own instruction, live/orphan state and anchor.
Locate, instruction editing, individual discard and confirmed Clear delegate to
that port. Enter or blur commits a trimmed, nonempty bounded instruction; Escape
or blank input preserves the old value. Queue actions are disabled while a run or
queue action is pending. Four or more rows initially collapse, with explicit user
expansion retained.

One explicit batch Send calls `prepareBatch` once. The editor resolves current
anchors, excludes orphaned passages, orders model targets bottom-up and returns
one opaque multi-range `selectionId`, model instruction, queue-order display echo
and exact consumed item IDs. The panel makes one `session.send` call and consumes
only that batch after runtime acceptance. Entries changed after preparation are
preserved by the editor port. Rejected preparation/Send retains all rows; temporary
capture authority is released after rejection or run settlement. It is never
released while a run is active. A queue with no live row cannot send. Models never
supply queue authority or anchor IDs.

Clear requires an injected caller confirmation function. If it is absent, Clear
is disabled. Cancel retains all rows. After asynchronous confirmation, the panel
rechecks the queue and runtime state; a changed queue is not silently cleared.
The panel never uses a browser confirm dialog or changes document/history state
while discarding pending annotations.

The base 46 labels remain unchanged. `agent-panel-queue-strings.ts` provides a
separate 12-key English source for delegated queue translations. Locale bundles
must load both dictionaries before swapping the visible language.

- `batch Send resolves one captured batch and consumes only after acceptance`
- `batch rejection preserves all queued rows and releases the temporary capture`
- `queue Locate, instruction editing and discard delegate without changing scope`
- `queue Clear confirms and preserves canceled or concurrently changed rows`
- `orphan-only and busy queues cannot mutate or send`

### Explicit editor launch dispatcher

The trusted host binds one launcher to a mounted session and source generation.
Every explicit editor action has a unique `requestId`; retries reuse it. Identical
replays share their original outcome, while a changed payload with the same ID is
rejected. Source replacement disposes the old launcher, model and conversation;
reactivating a tab does not authorize an old pending launch.

The dispatcher resolves preset IDs only through its injected trusted registry,
validates required captured selection handles, and inspects that exact selection
before opening the panel. Unknown, expired, wrong-session or wrong-source requests
leave the composer and queues untouched. Compose can fill the composer but never
calls a provider. Send-preset is an explicit request and sends the trusted prompt
without consuming an unrelated composer draft, attachment or queued item.

A prepared Send uses an optional `contextId` referencing the session's own stored
editor-returned context. The runtime freezes that context synchronously at Send,
rejects a missing/mismatched handle or selection, and passes the original revision,
policy and context ID to `beginRun`. It never accepts caller-supplied document data
or a manifest. A mutation after inspection is rejected by the editor gate before
any provider request. Provider changes or deactivation invalidate preparation.

The nine PDF preset label/prompt pairs have their English localization source in
`agent-panel-pdf-preset-strings.ts`, keyed by the exact trusted PDF preset IDs.
Translations may change visible label/prompt text, never IDs or selection policy.

`createAgentPanelLauncher` accepts `{sessionId, sourceGeneration, session, model,
resolvePreset, onOpen}` and returns `launch`, `activate`, `deactivate`, and `dispose`.
`onOpen` is synchronous view/focus work only. `launch` returns a typed `Reply` with
`{kind: 'composed'}` or `{kind: 'sent', run}`; an accepted run can still settle as
canceled/error/indeterminate, so callers must inspect the returned run outcome.
API error messages are sanitized diagnostics; the view should use its localized
request-failure label rather than display hard-coded diagnostics. A newer draft
or changed capture/attachment queue during pending Compose rejects that launch
instead of overwriting the newer work. No additional UI translation keys are
introduced by this helper.

The launcher disposes its replay/lifecycle state and deactivates the model; its
owner separately disposes the model and session. An active tab may call `activate`
after deactivation, but a disposed launcher cannot be revived. The source token
must come from the real editor inspection, never the incoming launch request.

The launch replay ledger retains at most 256 identities. Once full it rejects new
identities as expired, without evicting any known action or allowing a replay to
execute again. A fresh source session creates a fresh bounded ledger.

### Incremental direct-provider transport

An explicit shared-agent Send requests server-sent events from OpenAI/custom Chat
Completions (`stream: true`), Anthropic Messages (`stream: true`), and Gemini
`streamGenerateContent?alt=sse`. Authentication remains in headers, with the same
fixed/custom endpoints and no retries, proxy, redirects, cookies or background
requests. The standalone `complete()` API remains buffered for compatibility;
a single JSON response from an endpoint ignoring streaming is still accepted.

The shared transport publishes decoded text while the response body is open. SSE
framing must survive split UTF-8, CRLF and multi-line data, comments, keepalives and
multiple events per network chunk. Private reasoning is not transcript text.
Tool-call identifiers, names, JSON arguments and Gemini thought signatures are
assembled privately and returned only after a successful terminal event. A failed,
truncated or malformed stream cannot release any tool calls, including earlier
complete ones. OpenAI/custom require a finish reason and `[DONE]`; Anthropic
requires closed content blocks, a stop reason and `message_stop`; Gemini requires
a finish reason and clean EOF. The reader is canceled/released after terminal,
error or abort. No synthetic text slicing is considered wire streaming.

A configured-key echo is rejected before publication, including a key split across
text deltas or escaped JSON. Text ending in a possible key prefix is held until it
can be disambiguated; canceled/error streams never flush that suffix. Tool payloads
and metadata are checked before use. Earlier safe text may already be visible
when a later event fails; it cannot be retracted, but no tools execute. Provider
error bodies never enter diagnostics. Stream input is bounded to 16 MiB.

Cancel, Forget, provider replacement and stale access generations suppress every
subsequent callback other than the one authoritative completion. A callback that
revokes access must not permit another delta, tool or stop callback from the same
chunk. Local mocked Responses verify these guarantees; paid-provider CORS, shell
mounting and actual browser streaming remain separate acceptance gates. Existing
session settlement ends the editor ledger as canceled after a provider failure;
its result retains the safe error detail and differs from a user cancellation,
whose error is null. Streaming does not change this session outcome contract.

Protocol references: [OpenAI Chat streaming](https://platform.openai.com/docs/api-reference/chat-streaming),
[Anthropic Messages streaming](https://platform.claude.com/docs/en/build-with-claude/streaming),
and [Gemini streamGenerateContent](https://ai.google.dev/api/generate-content#method:-models.streamgeneratecontent).

- `shared transport publishes text before the provider closes the body`
- `SSE framing preserves split Unicode, CRLF, comments and multiline events`
- `parallel tool fragments remain atomic until successful terminal validation`
- `Anthropic text and tool blocks preserve streaming lifecycle and stop reasons`
- `Gemini streaming preserves function signatures and excludes private thoughts`
- `split and escaped key echoes never enter callbacks or tool calls`
- `truncated malformed and failed streams release no tools and sanitize errors`
- `Cancel Forget and provider replacement stop an open body and complete once`
- `revocation inside a callback suppresses the rest of that network chunk`
- `buffered completion and JSON-only endpoint compatibility remain available`
- `real AgentSession snapshots update before the provider response ends`
- `real AgentLoop executes streamed tools only after terminal validation`
- `stopped or failed streamed runs never execute buffered editor calls`

Tool arguments must be JSON objects in both SSE and JSON-only responses. Null,
arrays and scalars are invalid; no malformed payload becomes an empty object.
Gemini's optional partial-argument mode is not requested: `partialArgs` and
`willContinue: true` are rejected rather than executing an incomplete call. Its
ordinary complete `functionCall.args` object and omitted zero-argument object
remain supported.

- `Gemini null or unsupported partial arguments never become zero-argument calls`
- `buffered and JSON-only responses reject non-object tool arguments`

An SSE error event is an error even when its data field is empty. JSON fallback
responses follow the same fail-closed tool boundary: reject provider error
envelopes, missing tool identifiers/names and duplicate identifiers before
publishing any calls. The response body being valid JSON does not establish a
successful provider completion.

- `empty-data SSE error events never release preceding tool calls`
- `JSON fallback rejects error envelopes and duplicate tool identities`

Parsed arguments alone never authorize a tool after a failed, refused or truncated
provider turn. Tool release requires a successful terminal reason: OpenAI/custom
`stop` or `tool_calls`, Anthropic `tool_use`, `end_turn` or `stop_sequence`, and
Gemini `STOP`. Missing, unknown, safety/refusal, malformed-function, unexpected-tool
and token-limit terminal reasons reject every buffered tool. Text-only token-limit
responses still complete with normalized `max_tokens` for the existing truncated
text UI. This rule applies equally to SSE and JSON-only responses.

- `failed refused or truncated terminal reasons never release complete tools`
- `text-only token limits retain normalized truncation without tool calls`

Known tool-fragment fields are type-checked rather than string-coerced: present
OpenAI identifiers/names/argument fragments must be strings, and Anthropic
`input_json_delta.partial_json` must be a string. A malformed later fragment
invalidates an earlier complete call instead of silently disappearing.

- `malformed known tool fragments invalidate earlier complete arguments`

### Local text attachment port

The browser-only registry and Send-time `read_attachment` contract are specified
in [Shared local text attachments](ai-local-attachments.md). A host can pass
`createAgentAttachmentRegistry(sessionId)` as `AgentSessionOptions.attachments`
and adapt `prepareAttachments(files)` to its `register(files)` result. The session
owns capture cancellation and final registry disposal. The registry also extracts
Office and PDF text lazily, with opt-in OCR for images and scanned pages (same
spec).
