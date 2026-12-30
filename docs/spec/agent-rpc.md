<!-- SPDX-License-Identifier: Apache-2.0 -->

# Agent surface and RPC

One AI dock in the shell serves every editor. The dock asks the editor's agent
surface for context, the tool catalog and tool execution; the editor answers. That
is the whole protocol: plain request and response over the tab's existing
MessagePort (decided by the owner, 2026-10-11).

Same-origin frames do not lose messages, and a frame that dies takes its session
with it, so there is no replay, no receipts, no reconciliation and no ledger. A
request that gets no answer in time, or a frame that goes away, ends the run with a
clear error. A long tool call says that it is still working by reporting progress
(Long calls, below).

## The surface

`packages/platform/src/agent.ts` holds the type-only contract.
`EditorHandle.agent` is optional; an editor without it shows "not available in
this editor yet" in the dock.

```ts
interface AgentSurface {
  // reader: which AI asks, where several share one document; turn: the model turn that asks,
  // counted by the reader; unseen: the answer goes to no model (Places)
  inspect(request: {
    selectionId?: string
    reader?: string
    turn?: number | 'app'
    unseen?: boolean
  }): Promise<Reply<AgentContext>>
  beginRun(request: {
    runId: string
    selectionId?: string
    attachmentIds: string[]
    // a run the bridge's control begins: it never calls the user's provider (ai.md)
    outside?: boolean
    // the run this one continues (Continue): both are one edit
    continues?: string
    reader?: string
  }): Promise<Reply<null>>
  execute(
    request: { runId: string; call: AgentToolCall },
    options?: { onProgress?(progress: AgentProgress): void },
  ): Promise<Reply<ToolExecution>>
  endRun(request: { runId: string }): Promise<Reply<null>>
  undoRun(request: { runId: string }): Promise<Reply<'undone' | 'not-latest' | 'gone'>>
  verifyResponse?(request: {
    runId: string
    text: string
    executed: ExecutedToolCall[]
  }): Promise<Reply<string | null>>
  assess?(request: { runId: string; call: AgentToolCall }): Promise<Reply<DestructiveNotice | null>>
  listen?(request: {
    show?: 'before' | 'after'
    keep?: boolean
  }): Promise<Reply<{ runId: string; shown: 'before' | 'after' } | null>>
}
interface DestructiveNotice {
  kind: DestructiveKind // 'delete-pages', 'redact', 'overwrite-cells', 'close-discard', …
  count?: number // sheets, pages, slides, rows, columns, cells or blocks
  name?: string // a tab's title
}
interface AgentProgress {
  done?: number // whole, non-negative counts: pages, images, blocks
  total?: number
  waiting?: true // the tool waits on the user; this time is not counted toward the cap
}
interface AgentContext {
  manifest: {
    domain: AgentDomain
    tools: AgentToolDef[]
    readTools?: string[]
    systemPrompt: string
  }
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
  calls it too. Tool calls committed before Stop stay part of the run. `endRun` waits for the
  running call, which hears the run's signal; one that goes on for 5 seconds after it (a load
  that never ends, a tool that does not listen) is left behind as `stale`, so the tab is free
  for the next Send. It edits nothing afterwards, as `run.commit` refuses an ended run (`a tool
that ignores Stop leaves the editor free for the next run, and edits nothing later`,
  `packages/platform/tests/agent-surface.test.ts`).
- **Undo.** One AI run is one undo group in the editor's own history. `undoRun`
  undoes that group if it is still the latest change in the editor (`undone`);
  otherwise it changes nothing and answers `not-latest`, and the user undoes in order
  with the editor's own Undo (their later edits first, then the AI step). A run with
  no changes, an unknown run, or a run whose source was replaced answers `gone`.
  Selective undo of an AI run under later user edits is not offered.
- **Assess** says whether a call would be destructive, before the dock runs it
  ([ai.md](ai.md), Confirming destructive actions). The helper finds the tool in the
  run's catalog and answers its entry's `destructive(input)` predicate
  (`AgentToolCapability.destructive`), or null: no predicate, a read-only document
  (execute refuses the edit itself) or input the predicate cannot read (execute reports
  it). It changes nothing and runs outside the call queue. An editor without it answers
  `unsupported` over the RPC, which the dock treats as null.
- **Listen** (Music and Audio) says whether the last run can still be heard before and after
  it, and which side is shown; `show` switches, `keep` shows After and ends the choice, and
  `undoRun` discards ([ai.md](ai.md), Hear an AI edit before it is kept). `busy` while a run
  is active.
- **Errors** are `Reply` failures with a code (`invalid`, `unsupported`,
  `forbidden`, `stale`, `busy`, `timeout`, `disposed`) and a short message the
  editor wrote. A thrown exception never crosses: the surface helper and the RPC
  server answer a fixed generic message instead.
- **Output in another tab.** A tool that derives a new document (Sheets' CSV copy,
  PDF extracts) opens it with the ordinary `EditorContext.openNew(file, { background:
true })`: a new, unsaved tab behind the one whose dock holds the conversation. Each
  tab is undone or closed on its own; there is no cross-tab undo. Acceptance: `an AI
output opens in the background, a user copy in front`.
- **Saving.** Editor tools never save, export or download. The AI saves only through
  the workspace control's `document_save`, `document_save_as` and `document_export`
  (below; owner decision, 2026-10-16), which run the shell's own save flow.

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
- **History.** The newest tool result with pictures keeps all of them, so a render of
  four printed pages reaches the model whole (`the newest tool result keeps all its
pictures, more than the history keeps`); older results, newest first and the later of
  two in one turn first (`of two renders in one turn, the later one is the newest`), keep
  theirs whole while the total stays within 2 pictures, and lose all of them otherwise.
  When a newer one arrives, an older one is replaced by a note telling the model to render again, so a
  long render loop sends a few pictures, not megabytes, and everything before the
  replaced picture stays a stable cached prefix. In the compaction budget a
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
execution and `undoRun`. The module loads with the editor's surface, on the first agent call
(only Code and PDF open with theirs); what an opening needs of it is apart: the edits' count
(`/document-edits`) and the refusal an export throws (`AgentSurfaceError`, in `/errors`).
A tool reports progress with `run.progress({ done, total })`;
the helper hands each report to the running call's `onProgress`. Every editor uses it: Code & Text, the artboard editors,
Docs, Sheets and PDF ([pdf-agent.md](pdf-agent.md)).

## Places

The person edits while an AI works. An AI never overwrites or deletes what the person did since
it last looked, and never hits another place because the person's change moved things. One gate
in `createAgentSurface`, which every tool call passes, keeps this for every editor; no tool, op or
number is named anywhere:

- **One counter decides.** `documentEdits(context)` (`@gladoffice/platform/document-edits`) counts a
  document's changes, once, for the shell and for the AI: `changed(place)` raises the revision
  the shell saves and recovers by ([shell.md](shell.md), Save state) and the count the gate goes
  by. So no change is unknown to the gate that the shell would save: a wordless one (an empty
  table row, a page break, a colour), one that is no undo step (a page setup, a header typed in a
  dialog, the Info), an Undo. The type requires `edits()` of every host. Selection, scrolling,
  layout, spelling marks, autosave and recalculation raise nothing.
- **A change is the person's, or another AI's,** unless it is one of these two:
  - **The calling AI's own:** what its tool changes inside **`run.commit(write)`**, the only way a
    tool changes the document. `write` makes the change before it returns: the gate looks at the
    count, writes and moves its caller's look to the new count in one unbroken run, so nobody else
    can act in between. A tool waits (for rows that stream in, a file, a recalculation) outside of
    it and commits each part of its change by itself; a write that waits inside is a type error and
    is refused when it runs. Everything outside of `commit` is the person's from the moment it
    happens. So a tool that forgets it is refused at its next change, and overwrites nobody. A tool
    that has waited and now starts long work (a picture's upscale, a 3D model to build) asks
    `run.check()` first, so it is not refused only after all of it.
  - **Nobody's**, `nobody(change)`: what follows by itself from a change that was already counted as
    whose it was. It is saved, so it raises the revision, and only that. It covers the effect's own
    write and nothing made at the same time. A person's change taken for one of these would be
    overwritten in silence, so the list is closed (`NobodysChange`) and an entry needs its reason
    here:

  | `NobodysChange`              | Why it is saved, and nobody's edit                                                          |
  | ---------------------------- | ------------------------------------------------------------------------------------------- |
  | `page numbers after layout`  | a Docs contents list takes its page numbers from the layout, after every edit that moves it |
  | `3D poster`                  | the still picture of a 3D model in Docs, drawn when the model has loaded                    |
  | `live draft`                 | Docs shows a text while an AI writes it, and takes it out before it lands as one edit       |
  | `late template part`         | a Design template's part that arrives after the page it belongs to was added                |
  | `chart data after its cells` | a chart keeps a copy of its cells' values, written half a second after them                 |
  | `sheet zoom`                 | Excel keeps a sheet's zoom in the file; each step of the wheel is one                       |
  | `format taken by a formula`  | a formula shows its source cells' number format, which comes with its result                |

- **A tool takes back what it made** with `run.ifAlone(write)`: `commit` while nobody else changed
  the document, and nothing at all after somebody did. Then the part stays, and the AI hears so.
- **An edit call is refused** (`stale`) when the count rose since its caller's last look, at
  its start and again in `run.commit`. The refusal is worded once the call is over, whatever its
  tool made of it, so it names every change up to then, and it says whether a part the call had
  made before stands. After such a part the caller reads again first. Each caller is a reader of
  its own: the app's assistant, and one per workspace control (each outside AI, a dock or Home
  acting on another tab). Connections of
  an outside client that send the same `token` in their `hello` are one reader: on the command
  line each command is a connection, and its `look` is the token
  ([browser-bridge.md](browser-bridge.md), CLI). A caller that has never looked
  reads first.
- **The answer names the change.** `changed` takes the place in words (sheet and range, page,
  block, layer, track, field), with a short text where there is one; an Undo says "undone: " and
  the place. An editor whose content is a value says `COMPARED` instead, and the words are the
  difference between the content its AI saw and the content now (`content()`, `changes()`). A
  refusal and a read begin with the places since the caller's look. Above 5,000 characters the
  places come without their words. Sheets names a changed range with the text of its first cells
  (`a filled cell is named with its shifted formula`) and says how many cells it does not show,
  emptied cells and rich text among them (`cells with rich
text and emptied ones are counted, a change of their format is not`), and PDF a note by its page
  with its words, up to 200 characters and how many are left out, including when the note is
  deleted (`deleting a PDF note names it in the refusal, unless copying is forbidden`), or without
  them where the PDF
  forbids copying (`a note in a PDF that forbids copying is named by its page, without its words`),
  so a refusal asks the model to read first every place named
  without all its words (`a refusal asks to read first what it names without its words`,
  `a paste is named with the words of its cells, and how many the model is not shown`). A change
  that was taken back again is told as that, and the gate opens.
- **A change that cannot be named** (`changed(null)`, words over 12,000 characters, more than 1,000
  changes) keeps the gate shut until the caller looks at the whole document (`inspect`), and the
  answer says so. `inspect` opens it, and says that a change could not be named and that the model
  reads the parts it is about to change first where the document is cut; a context that is cut
  says that it is. The contract fails every change it plays that has no place, so that this stays
  the exception.
- **What counts as a look:** only what a model is shown. The context (`inspect`) always does; an
  answer of a read tool, or a refusal, only when nothing changed or the change was named in it, so
  a read of another part hides nothing.
  `inspect({ unseen: true })` is the interface's own (the dock's context, Ask AI on a selection)
  and is nobody's look. An own edit counts too. An answer counts from the model's next turn on
  (`turn` in the call and in `inspect`): calls written in one turn were written before its answers,
  `tab_inspect` too, and also when a run ended between them. No turn's number comes again, in
  another message or connection either. An outside AI's calls carry no turn,
  so a call counts what its caller had been answered when it arrived (one that arrives while a
  `tab_inspect` is unanswered is of its turn), and a refusal is no look for it: it reads again.
- **The end.** A refusal counts when the person changed something since the refusal before it, or
  when the change could not be named; an edit that goes through starts the count again. The third
  says that the user is still editing and asks the model to stop. After it, a read opens the gate as
  before.
- Undo run is the caller's own change, and never takes back what the person did. A call the app
  makes itself (`turn: 'app'`, the design review) shows the model nothing, and its answer names no
  change. A call that will be refused is not asked about (`assess` answers null).

| Editor      | Who counts                                               | Names the change by                                                                 |
| ----------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Code & Text | every change of the text                                 | the changed lines (a diff)                                                          |
| Artboard    | the store's edit stamp                                   | page, element, field and its value                                                  |
| Docs        | every body transaction, every document store, the Info   | block by its lasting number, with its HTML; store or Info field and its value       |
| Music       | the score model                                          | the changed text lines                                                              |
| Sheets      | the grid's changes; a dialog or operation that has none  | the change, its sheet, ranges and first texts; the dialog's or operation's name     |
| PDF         | every operation's commit, undo and redo; the text editor | the operation, its pages, the field, name or note; one over the whole file has none |
| Audio       | the project model                                        | track, clip or label, field and its value                                           |
| SVG         | the drawing's store                                      | node, field and its value                                                           |
| Image       | the picture's history                                    | the step's name and layer                                                           |
| 3D          | the scene's history                                      | the nodes' ids                                                                      |
| Subtitles   | the document's undo steps                                | cue, field and its value                                                            |
| Viewers     | nothing changes                                          | nothing                                                                             |

Acceptance: every editor runs one contract on its own surface
(`packages/platform/tests/agent-gate-contract.ts`), and one without it fails
`apps/web/tests/agent-gate-registry.test.ts`. Each change is made the way the editor's own mount
hears it, and the contract fails when the shell was not told of it: `an edit after the person
changed something is refused once, then goes through`, `a change of any kind, out of sight of what
the AI reads, is named by its place`, `the person's Undo, of their own step and of the AI's, closes
the gate once`, `Undo of every kind of step is told; Undo run is the AI's own`, `a batch that takes
itself back refuses nothing`, `what follows an AI's edit refuses nothing, and hides nothing the
person does meanwhile`, `what is saved and nobody did refuses nothing, and hides no change made with
it`, `what the person does while an edit waits stays, is told, and outlives Undo of the run`, `a
change of any other kind while an edit waits is told, their own Undo too`, `a new connection of an AI
goes on where it was; another AI, and the dock, look for themselves`, `a look the person alone is
shown is none of the AI`, `a read and an edit written in one turn overwrite nothing`, `what is
nobody's edit refuses nothing`, `an untouched document refuses none of 200 calls`, `the person, two
AIs and Undo: an edit goes through only when its AI was told of every change`. The two
cases of an edit that waits play every such edit an editor has: one that waits first, one that waits
between two of its parts, one that fails after its first. Sheets' operations have tests of their own
([sheets-agent.md](sheets-agent.md), Edits and undo). In the browser: `the real CLI works in the page
through the real relay and the extension`
(`live inspect`, then `live run --look`).

## RPC

`createAgentRpcClient({ sessionId, send, timeoutMs, maxMs })` returns a surface
proxy, the editor control port, `receive(message)` and `dispose()`.
`createAgentRpcServer({ sessionId, surface, send })` returns `receive` and
`dispose`. Both multiplex the tab's existing port; neither installs a global
listener. Both come from `@gladoffice/platform/agent-rpc`, not the package entry: the
entry's chunk is in every editor's first open, and a page editor (a viewer, Audio, Image,
SVG) never answers agent requests through it (`the platform's entry chunk holds no agent
RPC`, tools/check-web-build).

- Request `{ type: 'agent-request', sessionId, requestId, method, args }`, reply
  `{ type: 'agent-response', sessionId, requestId, reply }`. The request ID only
  pairs a reply with its request. Messages for another session, unknown methods,
  arguments that are not plain JSON objects, request arguments over 1 MiB and
  `execute` replies over 12 MiB are ignored or answered `invalid`.
- A request without a reply fails with `timeout` after 30 seconds, unless it reports
  progress (Long calls).
- `dispose()` fails every pending request with `disposed`; a reply after that is
  ignored. The shell disposes the client when the tab closes or its frame is
  replaced, which ends a running session.
- Keys, provider settings and file platform capabilities never cross. Tool
  arguments are JSON data, validated again by the editor.

## Long calls

Some tools run for minutes: text recognition, compressing an image-heavy PDF, the
Docs writer, exporting a long deck. One mechanism keeps them alive (decided
2026-10-17); there is no other keep-alive.

- **Reporting.** `execute` and the editor control's `exportAs` take
  `{ onProgress }`. In the editor a tool calls `run.progress({ done, total })`
  (`AgentSurfaceRun`), an export hook its `options.onProgress`. Report per item
  (a page, an image, a block), not per percent. The RPC server sends each report as
  `{ type: 'agent-progress', sessionId, requestId, progress }` over the same port, at
  most four a second per request (the latest report wins) and none after the reply.
  Only whole, non-negative `done` and `total`, and `waiting: true`, cross.
- **Deadline.** Each report restarts that request's 30-second deadline, so a tool
  that keeps reporting lives on and one that goes silent fails with `timeout` 30
  seconds after its last report. A hard cap (`maxMs`, 10 minutes from the request;
  30 minutes for the Docs `write_document`, owner decision 2026-10-17) ends any request
  however often it reports (`timeout`, "The editor did not finish in time."). The workspace
  control ends its run in that tab with the timeout, so the tab is free again as soon as the
  editor's slow tool is done (`a call that ran out of time ends its run, so the tab is free
once the slow tool is done`).
- **Waiting on the user** is not work: from a report with `waiting: true` until the
  next report without it, the cap's clock stands still (the 30-second deadline still
  applies, so the editor keeps reporting). Waiting on the user must never throw away
  what a tool made (owner decision, 2026-10-17). The dock then ends the run, which aborts the run's signal: a tool that
  checks it (PDF does, before each page and before it commits) changes nothing.
- **Showing it.** The dock shows the latest report on the running tool's row
  ("Running pdf_ocr… 3 of 12"); without a `total` the row keeps "Running …". The
  workspace control's `call` takes the same `onProgress` and passes it to
  `tab_execute` and `document_export`, so a bridge caller sees the same reports.
- **The Docs writer** reports the blocks written on each update and, while the write
  is open, every 10 seconds. While its Keep/Discard choice is open the reports say
  `waiting`, so the cap never ends the run during that choice and the written text
  stays for the user to keep or discard, however long they take. (Keeping the text
  after the run ended instead would need an edit outside any run; the wait is simply
  not counted.)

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

## Workspace control

One module in the shell, `apps/web/src/control.ts` (its tool catalog and input validation
in `control-catalog.ts`), is the only way an AI acts on the workspace: tabs, files,
saving, history, navigation, and every tab's agent surface. The in-app dock calls it today; the browser extension bridge, the CLI's MCP tools and the
desktop app ([browser-bridge.md](browser-bridge.md)) call exactly the same interface over
their own transport, with no second catalog anywhere. It is framework-free: the shell
gives it a small host
(`createWorkspaceControlHost` in `apps/web/src/lib/control-host.svelte.ts`) over
`workspace.svelte.ts`, and its tests use a fake host.

```ts
const CONTROL_VERSION = 1
interface WorkspaceControl {
  readonly version: 1
  // ControlTool = AgentToolDef + effect (+ destructive: true when some inputs are)
  listTools(): { version: 1; tools: ControlTool[] }
  call(
    tool: string,
    input: unknown,
    options?: {
      confirm?(notice: DestructiveNotice): Promise<boolean> // dock callers only
      signal?: AbortSignal
      onProgress?(progress: AgentProgress): void
    },
  ): Promise<Reply<Json>>
  /** End every editor run this caller began (its turn or connection ended). */
  endRuns(): Promise<void>
}
createWorkspaceControl(host, { caller: 'dock', tabId } | { caller: 'bridge' })
```

- **JSON in, JSON out.** `input` and every result are plain JSON. The control validates
  the input against the tool's schema (unknown properties, wrong types and out-of-range
  numbers are `invalid`) before it touches anything. Failures are the same `Reply`
  codes as the surface; a thrown error becomes a fixed generic message. File bytes are
  base64 strings (`{ name, mimeType, size, base64 }`), at most 64 MiB of file.
- **Versioned.** `version` is 1. Adding a tool or an optional input property keeps
  the version; renaming, removing or changing the meaning of either bumps it, and a
  bridge refuses a version it does not know.
- **Callers.** One catalog with two profiles. The `bridge` caller (an outside harness)
  gets every tool and property. The `dock` caller is bound to the tab whose
  conversation runs: `tabId` defaults to that tab, and the bridge-only parts are left
  out of its `listTools()` and refused by `call` (`forbidden`): `tab_activate`,
  `document_mark_saved`, the `activate` property of `document_new` and `file_open`,
  `file_open`'s `name`, `bytesBase64` and `path`, `document_mark_saved`'s `path`, `music_library_open`'s `activate`, `deliver: "bytes"` and `tab_execute`'s
  `pictures`.
  Activating another tab would stop the dock's own run (the dock follows the active
  tab), so documents the dock opens or creates open in the background, like other AI
  outputs, and the dock cannot close its own tab. Nor can it Save As its own tab in a
  format whose save reopens the tab (shell.md, Save as type: a tab with no file of its own
  yet, or a package's other form, its ZIP file or its folder, outside a git folder): the
  shell answers which saves reopen (`saveAsReopens`), and the dock gets `forbidden`, pointing
  at `document_export`. Acceptance: `the dock refuses a Save As that would reopen its own
tab, a package's other form included` (`apps/web/tests/control.test.ts`), `a package's
other form reopens the tab outside a git folder, never in one`
  (`apps/web/tests/workspace-git-folder.test.ts`). A bridge caller's `tabId` defaults
  to the active tab.
- **Confirming.** A dock call that would be destructive runs only after
  `options.confirm(notice)` answered true (the dock's Allow once); false is `forbidden`
  with the message the model reads ("The user declined this action, …"), and a dock call
  without `confirm` is `forbidden` too. Destructive: `tab_close` with `discard` on a tab
  with unsaved changes (`close-discard`), `document_save` of a tab that has a file
  (`overwrite-file`; a new document's first save picks a place and is not asked), `document_version_history` with a version id (`replace-document`), and
  `tab_execute` when the tab's `AgentSurface.assess` says so, or when that assess fails
  (fail closed: `confirm(null)`, the dock says the editor could not check the call).
  `listTools()` marks these tools `destructive: true`. The dock's skill also asks once
  per tab and run before the run first reads or edits another tab (`use-other-tab`),
  `tab_undo_run` included: an earlier run's permission does not carry over.
  Its prompt allows saving, exporting, closing or discarding only when the user's
  message asks for exactly that: sending, e-mailing or sharing is not possible and is
  said so, never answered with an export ("Email this deck to …" exported a PDF without
  a word, 2026-11-05; `the dock skill keeps saving and exporting to what the user asked`).
  In the shared surface (`createAgentSurface`), an edit tool whose predicate throws
  answers `invalid` from `assess`, so the dock asks. A **bridge** caller is never asked and its `confirm` is
  ignored: the outside harness (Claude Code, Codex, …) has its own permission system.
- **Tab ids** are the workspace's tab ids, as `tabs_list` reports them.

### Tools

| Tool                       | Effect | Input                                                                                  | Result                                                                                                                                                                                                                                                                                              |
| -------------------------- | ------ | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tabs_list`                | read   | —                                                                                      | `{ active, tabs: [{ id, kind, title, dirty, active, named, ready, ai, saveFormats, format?, playback? }] }`; `playback` while the tab sounds or is paused part-way: `{ playing, paused, position?, length?, seekable, controls }` (seconds)                                                         |
| `tab_playback`             | edit   | `{ tabId?, action: play \| pause \| stop \| seek, position? }`                         | `{ action }`, sent as the tab's speaker sends it ([shell.md](shell.md), Playback control on the tab); `unsupported` when `controls` is false or a seek when not `seekable`; `invalid` for a seek without `position`, which is held to the length. The new state shows in `tabs_list` a moment later |
| `tab_activate`             | edit   | `{ tabId }`                                                                            | `{ active }` (bridge only)                                                                                                                                                                                                                                                                          |
| `tab_close`                | edit   | `{ tabId, discard? }`                                                                  | `{ closed: true }`; a tab with unsaved changes is refused (`forbidden`) unless `discard: true`, which closes it without asking and drops its recovery copy                                                                                                                                          |
| `recent_list`              | read   | `{ query?, limit? }`                                                                   | `{ files: [{ id, name, kind, modified, size, starred, tabId? }] }`                                                                                                                                                                                                                                  |
| `templates_search`         | read   | `{ query?, limit? }`                                                                   | `{ templates: [{ id, name, description?, tags, category, width, height, pages }] }`                                                                                                                                                                                                                 |
| `music_library_search`     | read   | `{ query?, style?, mood?, use?, instrument?, place?, tempo?, length?, loop?, limit? }` | `{ total, pieces: [{ id, name, description, style, styleName, places, moods, uses, instruments, loop, bpm, seconds, key, meter, author }] }` ([music-library.md](music-library.md))                                                                                                                 |
| `music_library_open`       | edit   | `{ id, activate? }`                                                                    | `{ tabId, kind, title }` once the editor has started: a copy of the piece in a new music tab                                                                                                                                                                                                        |
| `document_new`             | edit   | `{ kind, template?, width?, height?, name?, activate? }`                               | `{ tabId, kind, title }` once the editor has started                                                                                                                                                                                                                                                |
| `file_open`                | edit   | `{ recentId \| name, bytesBase64, path?; activate?, editor? }`                         | `{ tabId, kind, title }` once the editor has started                                                                                                                                                                                                                                                |
| `document_version_history` | edit   | `{ tabId?, versionId? }`                                                               | Lists this file's saved versions newest first. With a listed id, Restore returns `{ restored: true, tabId }` for the reopened unsaved tab, or `{ restored: false }` on cancellation.                                                                                                                |
| `document_save`            | edit   | `{ tabId?, deliver? }`                                                                 | `{ saved: true, name, method? }` or `{ saved: false }`; `deliver: "bytes"` returns `{ file, notices, revision }`                                                                                                                                                                                    |
| `document_save_as`         | edit   | `{ tabId?, format?, deliver? }`                                                        | as `document_save`; `deliver: "bytes"` returns `{ file, notices, revision? }` (`revision` only in the tab's own format)                                                                                                                                                                             |
| `document_mark_saved`      | edit   | `{ tabId, name, revision, path? }`                                                     | `{ saved: true, name, dirty }` (bridge only)                                                                                                                                                                                                                                                        |
| `document_export`          | edit   | `{ tabId?, format?, options?, deliver? }`                                              | without `format`: `{ formats: [{ id, via }] }`; else `{ exported: true, name }`, `{ exported: false }` or `{ file }`                                                                                                                                                                                |
| `undo`, `redo`             | edit   | `{ tabId? }`                                                                           | `{ changed }`: false when there was nothing to undo or redo                                                                                                                                                                                                                                         |
| `navigate`                 | read   | `{ tabId?, page? \| slide? \| cell? \| line? \| block? }`                              | `{ moved }`                                                                                                                                                                                                                                                                                         |
| `tab_inspect`              | read   | `{ tabId, selectionId? }`                                                              | the tab's `AgentContext`                                                                                                                                                                                                                                                                            |
| `tab_execute`              | edit   | `{ tabId, tool, input, selectionId?, pictures? }`                                      | the editor's `ToolExecution`                                                                                                                                                                                                                                                                        |
| `tab_end_run`              | edit   | `{ tabId }`                                                                            | `{ ended }`                                                                                                                                                                                                                                                                                         |
| `tab_undo_run`             | edit   | `{ tabId }`                                                                            | `{ status }`: `undone`, `not-latest` or `gone`                                                                                                                                                                                                                                                      |
| `find_control`             | read   | `{ query, tabId?, limit? }`                                                            | `{ where, tabId?, controls: [{ id, name, nameEn?, path, shortcut?, place, disabled?, reason? }], note?, shell: [...] }`: the command search index of the tab and the shell's controls ([command-search.md](command-search.md), The assistant asks where)                                            |
| `show_control`             | read   | `{ id, tabId? }`                                                                       | `{ shown: true, id, name, path, place }`, or `{ shown: false, id, note }` ("Shortcut: X", "In the right-click menu", "Not available here right now"); never runs it                                                                                                                                 |

- **`document_new`** takes every kind Home creates: `docs`, `sheets`, `slides`, `pdf`,
  `design`, `web` (a blank site), `code`, `music`, `svg`, `video` (Home's Video card), `image`,
  `audio` and `scene3d`, each kind behind a feature switch only while its switch is on (SVG,
  Video, 3D); `width`/`height` (50 to 8,000 px) size a new design, website or video; `template`
  (an id from `templates_search`) starts a design from that template.
  `name` (a file name, no folders, checked as `file_open`'s) names the new tab as a rename
  of the tab does (docs/spec/shell.md, Header › Tabs › Names): a `code` tab takes the whole
  name, and its extension picks the syntax and the Save name as opening a file of that
  name would (`test_inventory.py`; the editor stops naming it from its first heading);
  another kind takes the name without its own extension (`Q3 report.docx` is
  `Q3 report`), and Save adds the format's. A name whose extension another editor opens
  (`notes.txt` for `docs`) is `invalid` (`newDocumentTitle`, `apps/web/src/doc-name.ts`).
  Without a name the tab is "Untitled …" as on Home (a real-model evaluation, 2026-11-13:
  a new `test_inventory.py` stayed "Untitled text" and saved as a text file).
  **`templates_search`** is Home's template search (`getCatalogSearch`, through
  `@gladoffice/artboard/template-search`): words of the names, descriptions, tags and
  categories in every language the catalog carries, ranked as the gallery ranks them;
  each result's name, description and tags are in the UI language where the template
  has them. Without a query it lists the catalog's first templates.
  **`recent_list`** tells a file's `kind` as Home does, by its name, type and record, never by
  reading the file: `null` when they do not say (opening it looks at its bytes). It answers the
  whole list: right after an update it waits until every stored file has its record (shell.md,
  Recent files); a file the browser cannot read is left out.
  **`file_open`** opens a file from the recent list (`recentId` from
  `recent_list`; a file that is already open answers its tab) or, for a bridge caller,
  bytes the harness read: `name` (a file name with its extension, no folders) and
  `bytesBase64` (at most 64 MiB of file), exactly one source per call. Bytes carry no
  identity, so they always open a new tab; they become a recent file as a dropped file
  does, and a type GladOffice cannot open is `unsupported` before anything is stored.
  The CLI reads a path and sends its bytes, with the file's real `path` beside them
  (bridge only): the tab keeps it only to answer `open_check`, never to read or write
  the file ([agent-connector.md](agent-connector.md#open-files)); a later wave may let
  the desktop app open `{ path }` itself. Both wait until the editor has started (or failed, `stale` with its
  message). `editor` is File › Open with (headless parity H5, 2026-12-08): one of the
  file's Open with choices (`editorChoiceFor`, file-kind.ts, such as `docs` for a `.md`
  file or `audio` for a video), opened as `openFile`'s chosen kind, without changing the
  editor the format remembers; another editor, or a file with no choice, is `invalid`, and
  so is a recent file already open in another editor (its tab's File › Open with
  switches it), also when a concurrent `file_open` in another editor opened it first.
  The CLI's `live open --editor` and MCP `live_file_open` pass it; an empty value is
  refused (`invalid_argument`), never taken as no editor, before anything reaches the app:
  the CLI before it connects, MCP for a path and a recent file alike. Acceptance
  (`apps/web/tests/control-host.test.ts`): `the shell control opens a file with another
editor of its Open with choices`, `two concurrent opens of one closed file in different
editors refuse the second`; `packages/cli/tests/live.test.ts`: `live open and export
refuse an empty editor or options`, `live_document_export refuses options that are not an
object`, `live_file_open refuses an empty editor with a path or a recent file`.
- **Saving** runs `saveTab`, the same flow as the Save button: a file with a known
  location is written back, a new or Save As target opens the save picker (a download
  where the browser has none), and `format` is a Save As format id (the tab's
  `saveFormats`) chosen without the type dialog. Saving in another format writes a copy
  and the tab keeps its own file, as Save As does; only a tab with no file of its own yet
  (`named` false) is reopened on the saved file (shell.md, Save as type). The dock cannot
  reopen its own tab that way (`forbidden`): the reopened tab would end its conversation; it
  exports a converted copy instead, or the user saves with File › Save As. A browser opens a save picker only right
  after a user click, which a tool call is not: the shell then shows its "ready to
  save" prompt (`askSaveGesture`) and the call waits until the user clicks Continue
  (`saved: true`) or closes it (`saved: false`, not an error). Stop closes the prompt.
  The in-app dock on the web can therefore save to the opened file, the browser's
  storage (recent files and recovery copies) or a place the user picks; never a path
  of its own choosing. A bridge caller may instead pass `deliver: "bytes"`: the
  tab's content in that format comes back as `{ file }` for the harness to write
  where it likes, and the tab's saved state does not change until the caller marks it
  saved.
- **Pictures for a bridge caller.** A `tab_execute` result's pictures (`render` and any
  other tool's `images`) are made compact for a bridge caller: each is drawn again as a
  JPEG of quality 0.8 with its long side at most 1,280 px (never enlarged), on white.
  `pictures: "full"` keeps them as the editor made them (PNG up to 1,568 px, or what
  `scale` asked for); `"compact"` is the default. The property is bridge-only (the dock's
  loop bounds its own pictures). An outside harness passes the result on to a model whose
  tool results have a size limit, and a picture of a slide reads as well at 1,280 px
  (`a bridge caller gets compact JPEG pictures unless it asks for full ones`).
- **`document_mark_saved`** is that acknowledgement ([browser-bridge.md](browser-bridge.md)). Bytes
  delivered by `document_save` or `document_save_as` in the tab's own format come with
  an opaque `revision`; a conversion to another format has none (it is a copy, the tab
  stays as it is). After writing the file, the caller sends the revision with the
  written file's `name` (and its real `path`, kept for `open_check` as with
  `file_open`). The tab takes that name (it must keep the delivered file's
  extension when the editor saves several formats, as the name decides the next save's
  format) and the delivered content as its saved state: a recent file with no file
  handle, since the browser cannot write the harness's path, so the next Save in the
  app asks where. Its recovery copy is removed and it is clean, unless it was edited
  after the bytes were taken (`dirty: true`: the change counter is read before the
  capture, so an edit landing during it counts). A revision is used once, only by the
  caller it was given to and only while it is that tab's latest delivery; otherwise
  `stale`. `endRuns()` forgets the revisions not used yet, and a run whose `beginRun` was
  still pending is ended as soon as it begins, answering `stale` (`a run that begins after
its caller ended is ended at once, so the tab is not left busy`, control.test.ts). The recent-file copy a bridge
  opened or saved for a tab is replaced by its next outside save, so the recent list
  keeps one.
- **`document_export`** lists and writes the tab's export formats: its other Save As
  formats (a conversion that leaves the tab as it is) and the formats the editor
  exports itself (`EditorHandle.exportFormats`, such as a deck's PDF). An editor export
  with the id of a Save As format replaces that conversion in the list (Docs' `html` is
  File › Export's standalone page; Save As HTML stays with `document_save_as`). The
  file goes through the shell's export path (picker or download, with the same prompt)
  or, for a bridge, `deliver: "bytes"`. A sound file written with Info (Audio, Music) adds `infoDropped`: the fields
  its format could not hold, left out (docs/format/gladaudio.md, One save rule); a
  `document_save_as` delivery carries it too. A document naming fonts drawn here in another
  face adds `fontsReplaced: [{ family, face }]` to an export and a `document_save_as`, never
  asking (font-embedding.md, 10). `options` are the export dialog's choices
  (headless parity H3 and A1, 2026-12-08): the `ExportSettings` Batch convert already
  hands an editor's `exportAs` (`@gladoffice/platform/export-settings`; video resolution,
  frame rate and quality, GIF width and frame rate, page image quality and scale, EPUB
  contents, PDF bookmarks; a design's PNG, one page or every page in a ZIP, takes `scale`
  as its JPEG does) and a sound's MP3 or Ogg Opus `bitrate`, which Audio takes
  when the format offers that rate, else the last one chosen. The editor takes those its
  format has; a conversion (`via: "convert"`) takes none and refuses them (`invalid`).
  The CLI's `live export --options` and MCP `live_document_export` pass them, and refuse
  an empty value (`invalid_argument`) or one that is not a JSON object (`invalid_json` in
  the CLI, `invalid_argument` in MCP); headless,
  `convert` and `audio render` have flags for most of them (an MP3's bitrate, not Ogg
  Opus, which Node cannot encode: headless-parity `convert:audio:ogg`). Acceptance:
  `apps/web/tests/control-host.test.ts`: `the shell control exports through the editor's
own export with progress, as a file or bytes`; `apps/audio/tests/editor.test.ts`:
  `Save As MP3 takes the given bitrate`; `packages/artboard/tests/exported-pictures.test.ts`:
  `a design's PNG takes the given scale, one page or a ZIP`.
- **No editor dialog on an AI save** (owner decision, 2026-11-14, #20): `document_save`,
  `document_save_as` and `document_export` (and their `deliver: "bytes"` forms) tell the
  editor the save is an AI's (`EditorSaveOptions.agent`, carried by the shell's
  `serialize` message). The editor then asks nothing: a setting a user Save As would ask
  for (the Image tab's save options: quality, lossless WebP, colors, dithering, GIF timing
  and TIFF compression) takes the value used last for that
  file and type, or the format's default, and the file is written at once. Acceptance
  (`apps/web/tests/control-host.test.ts`): `an AI save, Save As or export tells the editor
it is the AI's`; (`apps/web/tests/capture-editor.test.ts`): `editor capture forwards an
AI save`.
- **`undo`/`redo`** run the editor's own history (`EditorHandle.undo`/`redo`, the
  same as its toolbar buttons), not only a run's group. They are refused (`busy`)
  while a dock conversation runs in that tab; the control first ends a run it began
  there itself. **`navigate`** moves the editor to a one-based page (PDF), slide or
  page (Slides, Design), line (Code & Text), sheet cell or range such as `Data!B2`
  (Sheets, through `sheetnav://`) or block index from the document context (Docs,
  through `docnav://`). A `pagenav://N` citation in an answer reaches the same `navigate`
  hook with `{ page: N }` (PDF, Slides, Design). A place the document does not have answers `moved: false`; an
  editor without navigation is `unsupported`.
- **Pass-through.** `tab_inspect`, `tab_execute`, `tab_end_run` and `tab_undo_run`
  reach the tab's `AgentSurface` unchanged: the editor validates the tool and its
  input, checks permissions and keeps the run's undo group. The control waits for a
  new tab's surface to be announced. The first `tab_execute` in a tab begins a run
  there (with `selectionId`, a selection from `tab_inspect`); the run lasts until
  `tab_end_run`, or until the caller's turn ends (`endRuns`, the dock calls it when
  its run ends). A tab whose own dock conversation is running answers `busy`. Runs
  in another tab are not part of the dock tab's run: there is no cross-tab undo, and
  they are undone with `tab_undo_run` or that editor's own Undo. The dock's own tab is
  driven by its own catalog, so `tab_execute` there is `invalid`.

- **`find_control`, `show_control`** ("where is X?", [command-search.md](command-search.md),
  The assistant asks where). `find_control` ranks the tab's command search index as the
  search does (at most `limit`, default 10, matches) and adds the shell's own controls that
  match (`shell`, at most 5, ids prefixed `shell:`); without a tab (Home) only the shell's
  (`where: "shell"`). A tab whose editor has no quick access (a viewer) answers no controls
  and a `note`; a tab whose editor has not started is `stale`. `show_control` reveals and
  spotlights one id as Enter on its row does (a tab not in front comes to the front first);
  an id the index does not hold is `invalid`. Both are read tools: nothing in the document
  changes and no command runs. Their descriptions tell the model to use them for "where is"
  and "how do I" questions; the dock's guide (`ASSISTANT_GUIDE`) says so too.
- **The Home conversation** (no tab): `dockWorkspace(undefined)` gives the dock the tools that
  make sense without a tab (the `home` profile: `tabs_list`, `tab_activate`, `recent_list`,
  `templates_search`, `music_library_search`, `music_library_open`, `document_new`,
  `file_open`, `find_control`, `show_control`, `tab_inspect`, `tab_execute`, `tab_end_run`,
  `tab_undo_run`), with the dock's limits (no bridge-only properties; documents open in the
  background; `tab_activate` brings one to the front, which no tab's run is stopped by). Its
  skill asks once per tab and run before it reads or edits a tab it did not make, as a tab's
  dock asks about other tabs.

**Editor control RPC.** The shell reaches an editor's history, navigation and exports
through the same agent RPC, with five more methods answered by the editor endpoint
from `EditorHandle` hooks: `undo`, `redo` (`Reply<boolean>`), `navigate`
(`Reply<boolean>`), `exportFormats` (`Reply<SaveFormat[]>`) and `exportAs`
(`{ format }` → `Reply<OfficeFile>`, with progress, Long calls). A missing hook is
`unsupported`. `findControls` (`{ query, limit? }`) and `showControl` (`{ id }`) answer
from the editor's command search (its quick access drawn in the editor's root; the
chunk loads on the first call); an editor without one answers `unsupported`. An export hook's own refusal (`AgentSurfaceError`: busy, not ready, no
copying allowed) answers its code and message; any other throw the generic message.
Hooks:

- **History.** Docs, Sheets, Slides and Design, PDF and Code & Text have `undo`/`redo`,
  each the toolbar's own. Sheets runs the QAT's Undo and Redo (`ChromeActions.undo`,
  Univer's history; the adapter's revisions on a blank in-memory book), so the edit
  journal follows each step exactly as after ⌘Z and the next save writes what is left.
- **Navigation.** Slides and Design (`page`, `slide`), PDF (`page`) and Code & Text
  (`line`) have `navigate`; Docs (`block`) and Sheets (`cell`) navigate through their
  citation links.
- **Exports**, each through the editor's own Export action with the file handed back
  instead of written; long ones report per page:

  | Editor         | `exportFormats`                                                                                                                                                                                                                                                    | The same action as                 |
  | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- |
  | Slides, Design | `pdf` (every page), `png` (the current page), `zip` (every page as PNG), `jpeg` and `svg` (every page, one ZIP), `html`, `mp4`, `webm`, `gif` (decks, designs and videos), `glad` (a deck opened from PowerPoint), and `handouts`, `pptx`, `docx` by document kind | the Export dialog                  |
  | Docs           | `pdf`, `images` (every page as a PNG in a ZIP; one PNG for one page), `html` (the standalone page), `epub`                                                                                                                                                         | File › Export (`exportFile`)       |
  | Sheets         | `pdf`, `csv`, `tsv` (the active sheet, as the File menu writes it)                                                                                                                                                                                                 | File › Export PDF, CSV, TSV        |
  | PDF            | `docx`, `xlsx`, `pptx` (the browser converter), `images` (every page at 150 dpi, ZIP or one PNG), `jpeg` (every page, one ZIP), `png` (the current page), `txt`                                                                                                    | the Convert tab (`convertActions`) |
  | Code & Text    | `docx` (Markdown, HTML), `epub` (Markdown)                                                                                                                                                                                                                         | Export to Word, Export to EPUB     |
  | SVG Vector     | `lottie`, `dotlottie`, `mp4`, `webm`, `gif`                                                                                                                                                                                                                        | the Export dialog                  |

  `exportAs` takes `settings` (`@gladoffice/platform/export-settings`): a dialog export's
  options, the rest at their defaults (conversions.md 10.7).

  Docs' Markdown, text, RTF, ODT, DOC and Word variants, and Sheets' xls and ods, are
  their Save As conversions (`via: "convert"`).

  A PDF export asked for while the editor is still opening (Docs before its document is
  ready, Sheets before its workbook has fully loaded) answers `stale` with the editor's
  reason, so a caller can ask again (the shell's Office-to-PDF conversion does,
  shell.md). Acceptance: `the workspace control says why a workbook still loading cannot
export` (`apps/sheets/tests/control-hooks.test.ts`).

An editor control request has the RPC's deadline: 30 seconds, restarted by each
progress report, at most 10 minutes.

**The dock.** The dock's session composes a `workspace` skill
(`createControlSkill`) beside the editor's skill and the attachment skill: the
dock-profile tools with the same names and schemas, each call answered by
`control.call` and shown as a tool row. Workspace results never count as changes of
the dock tab's run, so Undo AI in the dock never touches them. A `tab_execute` result keeps
the other editor's pictures (`images`), so the dock's model sees another tab's `render` as it
sees its own tab's (owner decision #29, 2026-11-14: they were dropped, and an AI that made a
background tab could not look at it). A dock leaves out the
workspace tools its editor has no use for: outside Music, the music library tools. The
tab, file, history and navigation tools stay in every dock: they act on other tabs too
(`a dock offers only the workspace tools its editor uses`).

Acceptance (`apps/web/tests/control.test.ts` unless noted):

- `control lists one versioned catalog and leaves bridge-only parts out of the dock`
- `a dock offers only the workspace tools its editor uses`
- `the dock gets another tab's render pictures through tab_execute`
- `the dock asks once per run before reading or editing another tab`
- `control validates input before it reaches the workspace`
- `control lists tabs and recent files as plain JSON`
- `control refuses to close a tab with unsaved changes unless told to discard`
- `control creates and opens documents in the background for the dock`
- `document_new creates an SVG drawing, without a template or size`,
  `the shell control creates an SVG drawing as Home does`
- `document_new makes every kind of Home's create cards, each behind its switch`,
  `document_new sizes a new video and refuses a size for a picture or a sound`,
  `the shell control creates a video, a picture and a sound as Home's cards do`
- `control passes a new document's name and refuses one with folders`
- `a new document's name fits its kind` (`apps/web/tests/doc-name.test.ts`)
- `the shell control names a new document as a rename of its tab`
  (`apps/web/tests/control-host.test.ts`)
- `control saves through the shell flow with the chosen format and reports a closed prompt`
- `control hands the bytes to a bridge caller and leaves the tab unsaved`
- `control marks a tab saved with the revision of the bytes it delivered`
- `control keeps a tab edited after the capture unsaved and refuses foreign revisions`
- `control opens a file from bytes for a bridge caller`
- `control converts and exports through the editor's formats`
- `control runs the editor's own undo and refuses it during a dock run`
- `control routes navigation to the editor hook or its citation link`
- `control runs another tab's tools inside one run and ends it with the caller`
- `control answers busy for a tab whose own conversation is running`
- `the dock skill answers workspace calls as tool results without changes`
- `control asks the dock before a destructive call and never asks a bridge caller`
- `a tab_execute whose assess fails asks confirm(null) first: no confirm or a Deny runs nothing, Allow once runs it`
- `control passes a long editor call's progress to its caller`
- `editor endpoint sends an export hook's progress before its reply`,
  `editor endpoint answers an export hook's own failure with its message and leaves other errors to the RPC`
  (`apps/web/tests/agent-endpoint.test.ts`)
- `agent RPC carries editor control methods and answers unsupported without a hook`
  (`packages/platform/tests/agent-rpc.test.ts`)
- `the shell control saves in the chosen format without the type dialog`,
  `the shell control closes a tab with unsaved changes only when told to discard`,
  `the shell control creates a document in the background and waits for its editor`,
  `the shell control reaches an in-page editor's own undo and navigation`,
  `the shell control marks a tab saved from delivered bytes and keeps later edits unsaved`,
  `the shell control opens bytes in a new background tab and refuses unknown types`,
  `the shell control redoes what undo took back and says when nothing is left`,
  `the shell control exports through the editor's own export with progress, as a file or bytes`,
  `the shell control searches templates as Home does, by a name in any language, shown in the UI's`
  (`apps/web/tests/control-host.test.ts`)
- editor hooks: `the workspace control runs the editor's own history and moves between
pages` (`packages/artboard/src/mount.test.ts`), `the workspace control runs the
editor's own history and goes to a line` (`apps/code/tests/mount.test.ts`), `the
workspace control runs the PDF editor's own Undo and Redo and goes to a page`
  (`apps/pdf/tests/app/save-undo.test.tsx`), `Docs browser entry runs the editor's own
Undo and Redo for the workspace control` (`apps/docs/tests/native-web-entry.test.ts`)
- editor exports: `Docs browser entry hands File › Export's HTML to the workspace control
without writing it` (`apps/docs/tests/native-web-entry.test.ts`), `Docs hands File ›
Export's PDF and page images to the workspace control with progress`
  (`apps/docs/tests/docs-pdf-export.test.ts`), `the workspace control exports the PDF
through the Convert tab's own actions` (`apps/pdf/tests/app/save-undo.test.tsx`)
- Sheets (`apps/sheets/tests/control-hooks.test.ts`): `the workspace control runs the
Sheets QAT's own Undo and Redo`, `the workspace control undoes a user edit, then an AI
run, and each save follows`, `the workspace control exports the active sheet as File ›
Export writes it`, `the workspace control says why a workbook still loading cannot
export`
- `the dock session offers workspace tools beside the editor's own`
  (`packages/ai-web/tests/agent-session-workspace.test.ts`)
- `the dock creates a document in the background and writes in it`,
  `the workspace control undoes a Sheets user edit, then the AI edit, and each save keeps the rest`
  (`e2e/web/agent-workspace.spec.ts`)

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
- `agent RPC progress keeps a slow tool alive past the deadline`
- `agent RPC times out a tool that goes silent after reporting progress`
- `agent RPC ends a request at its hard cap however often it reports progress`
- `agent RPC gives write_document a 30-minute cap`
- `agent RPC does not count the user's Keep or Discard wait toward the cap`
- `agent RPC ignores progress of another session or request and keeps only counts`
- `agent RPC sends a burst of progress at most four times a second, the latest last`
- `agent surface hands a tool's progress to its own call only`
  (`packages/platform/tests/agent-surface.test.ts`)
- `the dock shows a running tool's progress on its row until it finishes`
  (`packages/ai-web/tests/agent-session-workspace.test.ts`), `a running tool row
shows how far the tool has come` (`packages/ai-web/tests/agent-panel.test.ts`)
- `the Docs writer keeps its write_document call alive while the write is open` (its
  open Keep/Discard choice reports `waiting`)
  (`apps/docs/tests/docs-writer-card.test.ts`)
- `find_control and show_control reach the tab's editor and the shell's controls`,
  `the Home conversation gets the workspace tools that need no tab`
  (`apps/web/tests/control.test.ts`); `the editor endpoint answers findControls and
showControl from the editor's quick access, and unsupported without one`
  (`apps/web/tests/agent-endpoint.test.ts`)
- `agent RPC disposal fails pending requests and ignores late replies`
- `agent RPC carries tool images and refuses a tool reply over the reply limit`
- `agent RPC carries assess and answers unsupported for an editor without it`
- `agent surface assesses a destructive call without running it`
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
