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
uses a new pair, so drafts, selection handles, attachments and runs never
migrate by active-tab identity. The panel never disposes a background session just
because its dock is hidden.

`AgentPanel.svelte` renders the prompt form (`AgentComposer.svelte`), the run's steps and
change receipts (`AgentActivity.svelte`) and each answer's Markdown (`AgentMarkdown.svelte`)
as child components without styles of their own. The panel's one stylesheet styles them
all: every rule but the root's is written as `:global(.agent-panel …)`, which keeps the
specificity and order it had as a scoped rule.

Editor selection/preset requests must capture an editor-owned selection ID before
moving focus. `model.enqueue({ id, selectionId, summary, prompt? })` preserves that
handle. `model.selectQueued(id)` chooses its original target; moving the editor's
live selection cannot retarget it. The chosen selection shows once, as the
composer's scope chip; the queue above lists only the other queued selections
(`the selected context shows once, as the scope chip, and the queue lists the
others`). A preset only fills the draft. Both queued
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

## Suggestion chips and composer tool buttons

The trusted presets the shell passes (`presets`) are suggestion chips. While the
conversation is empty they show in the transcript's empty state, under its "empty" text;
once it has a message they sit above the composer, as before. A chip only fills the draft
either way (owner design, 2026-12-05: an editor's suggested prompts live in the assistant).

`actions` (optional) are the host's composer tool buttons, shown after Attach, each with
its trusted icon (markup from the shell's own icon set, never from a document or model),
its label and, when it toggles a mode, `aria-pressed` from `pressed`. Pressing one calls its
`run()` and sends nothing; the panel knows nothing of what it does (shell.md, Agent dock,
Composer tool buttons). Acceptance (`packages/ai-web/tests/agent-panel-actions.test.ts`):
`suggestion chips show in the empty state and above the composer once there is a message`,
`composer tool buttons run their action, show their pressed state and never send`.

## Composer, activity and history

Draft and queue state belong to the UI model. Runtime messages, streaming text,
tools, statuses and runs are read from the real session. Send is guarded
against duplicate clicks and keeps a rejected draft intact; it clears only the
accepted draft and its attachment/selection references. A subsequent draft typed
while the accepted run streams is retained. The last accepted request can be
restored into the composer without starting a request.

Enter sends, Shift+Enter inserts a newline, and IME/composition Enter never sends.
Escape in the composer stops an active run; while idle it closes the panel. Stop
remains `stopping` until the editor has ended the run. The panel displays tool
activity, plain-text tool output, escaped assistant messages and the change
summaries of each run. It
never renders model HTML, remote images or automatic links. Streaming follows the
transcript end while the user is already at the end; a manual scroll away is
preserved. Tool-call-only assistant turns do not create empty transcript bubbles.

Each run that changed the document, including changes made before Stop, stays
listed with one "Undo run" action (`session.undo(runId)`); there is no per-tool
undo. The panel shows the outcome: undone, not the latest change (undo the later
edits first with the editor's Undo) or no longer available. Undo is blocked while a
run is active or another undo is pending. Removing a provider hides new AI
composer/actions but keeps the transcript and Undo run; no new AI control appears
without configured access.

## Language, theme and focus

All UI labels use the English source/schema in `agent-panel-strings.ts`; the 20
other languages are bundled in `agent-panel-locales`, written and reviewed by the
delegated translator (AGENTS.md, Who does what). The caller swaps complete
dictionaries and `lang` together. Tests check every bundle against the English
schema and switch a live panel through all 21 languages.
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
- `Stop stays pending until the run ends and keeps its changes listed`
- `provider removal hides new AI actions but keeps Undo run available`
- `Undo run shows not-latest or gone without dropping the run`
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

### Style and Review before finishing

Two composer controls for Design, Website & App and Slides tabs (owner request,
2026-11-05; the agent side is in [ai.md](ai.md#style-and-self-review-in-the-dock-design-website--app-slides)).
No other UI comes with them.

- **Where.** The shell's dock creates the tab's model with `visual: true` for the shell
  kinds `design` and `slides` (`agent-dock.ts`). Only then does the snapshot carry
  `style` and `review`; elsewhere both stay `null` and the panel shows neither control.
  Both hide with the rest of the composer while no provider is configured.
- **Style.** A button in the composer's action row, before Send, with the look of the
  dock's other buttons (pointer cursor, theme tokens). Without a choice it reads
  "Style" (title "Choose a style for the AI to design in"). The panel's `onChooseStyle`
  prop opens the picker: `AgentDock.svelte` loads the gallery's `StylePicker` on demand
  (`@gladoffice/artboard/style-picker`) with the shell's `StylePickerService`, the tab's
  document kind for its recommendations and no template counts (`counts` is optional: the
  cards then show no count). Choosing a style calls `model.setStyle({id, name})`; Any
  style clears it. With a choice the button reads "Style: <name>" and a small × beside it
  ("Clear the style <name>") clears it. The choice is the model's, per tab, never stored:
  New chat clears it (`New chat clears the chosen style`).
- **Review before finishing.** A checkbox in the composer, like the Track toggle, labelled
  "Review before finishing", checked by default. Its value is the per-browser setting
  (`getReview`/`setReview` in `settings.ts`), read when the model is created and written
  when the user changes it. Each Send in a visual tab passes `review` to `session.send`.
- **Steps.** Each review round is one step row labelled "Review" (`stepReview`), running
  while the dock checks the document and then holding the findings.

Acceptance (`packages/ai-web/tests/agent-style-review.test.ts`):
`only a visual editor's panel shows Style and Review before finishing`, `the style button
opens the host picker and shows the chosen style with a clear control`, `New chat clears
the chosen style`, `toggling Review before finishing stores the setting`, `the controls
hide while no provider is configured`; `a review step row is labelled Review`
(`packages/ai-web/tests/agent-step-label.test.ts`); `the dock offers the visual controls
only in Design and Slides tabs` (`apps/web/tests/agent-dock.test.ts`); `the style picker
shows no counts without them` (`packages/artboard/src/stylepicker/stylepicker.test.ts`);
`the dock Style button opens the style picker for the tab, and a pick becomes the run style`
(`apps/web/tests/components/agent-dock.test.ts`).

### New chat and released selections

`createAgentPanelModel` accepts an optional trusted `releaseSelection(selectionId)`
port. The model calls it when the user removes a captured selection chip, and on
`newChat()` for every chip still queued. A selection consumed by an accepted Send is
not released, since "Use last prompt" can restore it.

`model.newChat()` invalidates pending batch preparation, stops an active run and
waits for its settlement, then calls `session.clear()`; once that succeeds it
forgets the last request and drops and releases the selection chips. The unsent draft and its attachments are kept,
and the editor-owned batch queue is untouched. It returns `false` and keeps the
conversation when the session refuses to clear. The host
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
has no provider or editor dependency.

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

`agent-panel-queue-strings.ts` is the queue's own English source, translated in
`agent-panel-queue-locales`. Locale bundles must load both dictionaries before
swapping the visible language.

- `batch Send resolves one captured batch and consumes only after acceptance`
- `batch rejection preserves all queued rows and releases the temporary capture`
- `queue Locate, instruction editing and discard delegate without changing scope`
- `queue Clear confirms and preserves canceled or concurrently changed rows`
- `orphan-only and busy queues cannot mutate or send`

### Explicit editor launch dispatcher

The trusted host binds one launcher to a mounted session. Reactivating a tab does
not authorize an old pending launch.

The dispatcher resolves preset IDs only through its injected trusted registry,
validates required captured selection handles, and inspects that exact selection
before opening the panel. Unknown, expired, wrong-session or wrong-source requests
leave the composer and queues untouched. Compose can fill the composer but never
calls a provider. Send-preset is an explicit request and sends the trusted prompt
without consuming an unrelated composer draft, attachment or queued item.

A prepared Send passes the captured selection ID; the session inspects the editor
again at Send and never accepts caller-supplied document data or a manifest.
Provider changes or deactivation invalidate preparation.

The nine PDF preset label/prompt pairs have their English localization source in
`agent-panel-pdf-preset-strings.ts`, keyed by the exact trusted PDF preset IDs.
Translations may change visible label/prompt text, never IDs or selection policy.

`createAgentPanelLauncher` accepts `{sessionId, session, model, resolvePreset,
onOpen}` and returns `launch`, `activate`, `deactivate`, and `dispose`.
`onOpen` is synchronous view/focus work only. `launch` returns a typed `Reply` with
`{kind: 'composed'}` or `{kind: 'sent', run}`; an accepted run can still settle as
canceled or error, so callers must inspect the returned run outcome.
API error messages are sanitized diagnostics; the view should use its localized
request-failure label rather than display hard-coded diagnostics. A newer draft
or changed capture/attachment queue during pending Compose rejects that launch
instead of overwriting the newer work. No additional UI translation keys are
introduced by this helper.

The launcher disposes its replay/lifecycle state and deactivates the model; its
owner separately disposes the model and session. An active tab may call `activate`
after deactivation, but a disposed launcher cannot be revived.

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
mounting and actual browser streaming remain separate acceptance gates. A provider
failure ends the editor run; its result keeps the safe error detail and differs
from a user cancellation, whose error is null.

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
Gemini `STOP`. Missing, unknown, safety/refusal, malformed-function and unexpected-tool
terminal reasons reject every buffered tool. A token-limit terminal reason releases
every call of the turn marked `truncated`, with empty arguments and never run, so the
agent loop asks the model to split it ([ai.md](ai.md), Output limit). Text-only
token-limit responses complete with normalized `max_tokens` for the truncated text UI.
This rule applies equally to SSE and JSON-only responses.

OpenAI refusal text follows the same key checks and transcript path as answer text
(`OpenAI refusal text reaches the conversation once`). A terminal `content_filter`,
`refusal` or `SAFETY` ends the run as a provider error even without a tool call
(`a blocked answer without tools fails the run`).

- `failed or refused terminal reasons never release complete tools`
- `a tool call cut off by the output limit goes back to the model to split`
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
