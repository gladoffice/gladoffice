<!-- SPDX-License-Identifier: Apache-2.0 -->

# Browser bridge: the user's own AI harness drives the live app

A coding agent on the user's computer (Claude Code, Codex, any MCP client: the
_harness_) works in the GladOffice tab the user has open, through the same workspace
control the in-app dock uses ([agent-rpc.md](agent-rpc.md#workspace-control)). The owner
delegated the design (2026-10-17); this spec records it. Wave 2 builds it in four parts:
the shared package and this spec (W2-0), the page bridge in `apps/web` (W2a), the CLI in
`packages/cli` (W2b) and the extension in `apps/extension` (W2c). The desktop app
(wave 3) serves the same protocol itself ([Desktop endpoint](#desktop-endpoint)).
How users install the local side (the agent connector, in three packagings, with one
`gladoffice setup`) and the rule for files open in the app are in
[agent-connector.md](agent-connector.md).

## Shape

One control API, one wire protocol; every hop only forwards.

```
harness ─MCP stdio / CLI─ gladoffice (MCP process or `gladoffice live …`)
        ─[B: local socket, NDJSON]─ endpoint
endpoint = web:     `gladoffice bridge-host` (native-messaging relay, started by the browser)
                    ─[C: native messaging, chunked]─ extension background
                    ─[D: content script ⇄ page, window.postMessage]─ page bridge ─ control
endpoint = desktop: the Electron app itself ─[app IPC, NDJSON]─ page bridge ─ control
```

- The page bridge calls only `createWorkspaceControl(host, { caller: 'bridge' })`:
  `listTools()`, `call(tool, input, { signal })`, `endRuns()`. There is no second tool
  catalog anywhere; the CLI mirrors whatever `listTools()` answers.
- AI provider keys never cross the bridge; the control has no access to settings.
- Every hop carries the same JSON messages (protocol v1 below); only the framing differs.

## Protocol v1

Every message is a JSON object `{ v: 1, type, ... }`. The types, their fields and
validators are in `@gladoffice/bridge-protocol` (`src/messages.ts`); this table is the
contract.

| Type         | Direction             | Fields                                     | Answer                                                                                |
| ------------ | --------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------- |
| `hello`      | client → page         | `id?`, `client: { name, version, token? }` | `welcome { id?, app: { kind, version, controlVersion } }` or `denied { id?, reason }` |
| `list_tools` | client → page         | `id?`                                      | `tools { id?, version, tools }`: exactly `control.listTools()`                        |
| `call`       | client → page         | `id`, `tool`, `input` (an object)          | `result { id, reply }`: exactly `control.call()`'s `Reply`                            |
| `cancel`     | client → page         | `id` (of a pending call)                   | none; the call ends with its own `result` (`stale`)                                   |
| `bye`        | either side           | `reason`                                   | none; the page ends that client's runs (`endRuns()`)                                  |
| `pages`      | client → extension    | `id?`                                      | `pages { id?, pages: [{ pageId, title, focused }] }`                                  |
| `open_check` | client → page         | `id`, `path`                               | `open_status { id, open: [{ pageId, tabId, title, dirty }] }`, without `hello`        |
| `page_ready` | page → content script | —                                          | hop D only                                                                            |
| `ext_ready`  | content script → page | —                                          | hop D only                                                                            |
| `chunk`      | hop C, both ways      | `id`, `seq`, `last`, `data`                | hop C only                                                                            |

- **Common fields.** `session` and `pageId` may appear on any message (below). Unknown
  properties are ignored, so v1 can gain optional ones; an unknown `type` is refused.
- **Correlation.** Every request may carry an `id` (1 to 128 characters) and its answer
  echoes it; `call` and `cancel` must. The client chooses ids, unique among its pending
  requests. The `pages` request and its answer share the type; the answer has `pages`.
- **`open_check`** asks whether any tab has a file of that real path open, before the
  connector writes it ([agent-connector.md](agent-connector.md#open-files)). The page
  answers it without a welcome and names only tabs holding that path; the extension
  asks every GladOffice tab and merges the answers. It joins v1 before any release, so
  no released peer lacks it. `open_status` may carry `incomplete: true`: a tab has not answered
  yet, and the same `id` is answered once more when it has (agent-connector.md, Open files). A
  peer that does not know the mark takes the first answer as the whole one.
- **Versions.** `v` is the protocol version (`PROTOCOL_VERSION`, 1). The welcome's
  `app.controlVersion` is the page's `CONTROL_VERSION`; a client that does not know it
  sends `bye { reason: 'unsupported-version' }` and stops.
- **Limits.** A message is at most `MAX_MESSAGE_BYTES` (96 MiB of UTF-8 JSON); a file
  inside one (base64 in `call.input` or `result.reply`) is at most 64 MiB. Strings are
  bounded: ids, `session`, `pageId` and tool names 128 characters, `client.name` 64
  printable characters, reasons and page titles 1,024.
- **Refusals, the same on every hop** (`replyToInvalid`):
  - another `v`: answer `bye { reason: 'unsupported-version' }` and close;
  - an oversize message: `bye { reason: 'too-large' }` and close;
  - a malformed `call` with a usable `id`: a `result` with that `id` whose reply is
    `{ ok: false, code: 'invalid', message }`;
  - anything else malformed: dropped (logged in development builds).
- **`client.token`.** Optional, 1 to 128 characters without control characters: the
  run token an agent host gave the AI panel's MCP server (`GLADOFFICE_LIVE_TOKEN`;
  docs/spec/ai-acp.md, The approval prompt). The CLI's live client sends it when that
  variable is set; else a one-shot command that reads or edits a document sends its `look`
  (below, CLI), and the MCP server none. Sessions with one token are one reader of the documents (agent-rpc.md, Places); it
  allows nothing. Only the page reads it; it is never shown or stored.
- **Reasons.** `bye`: `disconnect` (the user pressed Disconnect, or the client quits),
  `closed` (the socket client went away), `page-closed`, `unsupported-version`,
  `too-large`, `agent-ended` (the AI panel's agent whose run welcomed it ended;
  docs/spec/ai-acp.md, The approval prompt), `in-app-ai` (the user chose this app's AI;
  [ai.md](ai.md), One AI at a time). `denied`: `declined` (the user said no), `no-page` (no
  GladOffice tab is open, or none with that `pageId`), `in-app-ai` (this app's AI is in
  use). Others are allowed and shown as they are.

### Sessions and pages

Several harnesses may be connected at once (each MCP server process is one socket
client), all through one endpoint and, for the web, one native port.

- **`session`.** The endpoint gives each socket connection a session id, stamps it on
  every message it forwards toward the page, and routes messages coming back by it,
  removing it. Hop B never carries `session`. When a socket closes, the endpoint sends
  `bye { session, reason: 'closed' }` toward the page.
- **One control per session.** The page bridge keeps, per session, the client's name,
  whether it was welcomed, its pending calls (for `cancel`) and its own
  `createWorkspaceControl(host, { caller: 'bridge' })`, so `bye` ends only that
  client's runs and revisions.
- **`pageId`.** The extension background names each connected GladOffice tab (its tab
  id as a string) and answers `pages` itself. A `hello` without `pageId` goes to the last
  focused GladOffice tab; the `welcome` comes back with that tab's `pageId`, and the
  background binds the session to it: later requests without `pageId` go there. A request
  with a `pageId` goes to that tab. No tab: `denied { reason: 'no-page' }` for a hello,
  `result { reply: { ok: false, code: 'stale' } }` for a call. When a bound tab closes or
  reloads, the background sends the client `bye { reason: 'page-closed' }` (with its
  session).
- **Approval.** A page answers a `hello` by asking the user "<name> wants to control
  GladOffice" (Allow / Deny), once per client name; a later `hello` with an allowed name
  is welcomed without asking, and one with a declined name is denied without asking until
  the page reloads. Answers are never remembered beyond the page load: they live in memory
  only, so after every load a client's first `hello` needs the user's Allow (owner
  decision, 2026-12-07, replacing the tab-long approvals of 2026-10-23). Allowing a client
  makes the outside AI the AI in use, and while this app's AI is in use a `hello` is
  refused without asking ([ai.md](ai.md), One AI at a time). `open_check` is no session
  message: it is answered whatever AI is in use. After the Allow no read asks again, `tabs_list`
  and `recent_list` (file names) included; the Privacy page says what the two return, so it changes
  with them (`extensionSees`, and `extensionOpenCheck` for `open_check`; `the privacy page says what a connected AI tool sees of open and
recent files`, `apps/web/tests/site-pages.test.ts`). The approval is keyed by the
  client name: another program on this computer that connects with the same name is not
  asked again within that tab (it shows in the header). A `hello` that arrives while a prompt is open
  waits for it: the same name gets the same answer, another name is asked next. A call or `list_tools` from a session the page
  has not welcomed answers `forbidden` (`list_tools`: `denied`). While any session is
  welcomed the shell header shows "Outside AI connected: <name>" with Disconnect, which
  sends `bye { reason: 'disconnect' }` to every session, ends their runs and forgets the
  approvals (`approvals last the page load: a new page asks again, and disconnect forgets
them`). A page the browser keeps in its back/forward cache counts as a new load when it is
  shown again: leaving it (`pagehide`) closes the bridge, which forgets every answer, so a
  page restored from that cache asks again (same test).

### Hop B: local socket

- **Framing.** Newline-delimited JSON (`encodeLine`, `createLineDecoder`). A line may
  arrive in any number of reads; a carriage return before the newline is tolerated; empty
  lines are skipped.
- **Where.** The endpoint directory (`endpointDirectory()`): Linux
  `$XDG_RUNTIME_DIR/gladoffice` (else `~/.cache/gladoffice/run`), macOS
  `~/Library/Caches/GladOffice/run`, Windows `%LOCALAPPDATA%\GladOffice\run`. It is
  created with mode 0700 and must be a directory this user owns
  (`ensureEndpointDirectory`). Each endpoint listens on `<kind>-<pid>.sock` in it (Windows:
  the named pipe `\\.\pipe\gladoffice-<user>-<kind>-<pid>`, `endpointAddress`), then
  writes `<kind>-<pid>.json` = `{ kind, pid, startedAt, label }` (mode 0600,
  `writeEndpointManifest`) and removes both on exit (`removeEndpoint`). `kind` is `web`
  or `desktop`.
- **Short socket paths.** A Unix socket path holds at most 107 bytes on Linux and 103 on
  macOS; a long `XDG_RUNTIME_DIR` or home folder made the relay fail with `listen EINVAL`
  (2026-11-14). When `<dir>/<kind>-<pid>.sock` is longer than 100 bytes, the socket goes to
  `/tmp/gladoffice-<uid>-<hash>/<kind>-<pid>.sock` instead, `<hash>` the first 12 hex
  digits of the endpoint directory's SHA-256, so the relay and every client compute the
  same address from the directory alone; that folder is made and checked like the
  endpoint directory (0700, owned by this user), and the manifest stays in the endpoint
  directory (`endpointAddress`; `packages/bridge-protocol/tests/endpoints.test.ts`:
  `a socket path too long for the system moves to a short per-user folder`). The desktop
  app's listener (`apps/desktop/native/core/src/bridge.rs`) keeps the plain path for now.
- **Discovery.** `listEndpoints()` answers the live endpoints, newest first, and removes
  the files of dead processes. A client picks the newest unless told otherwise
  (`--app <kind|pid>`, `pickEndpoint`). A refused connection (a reused pid) is treated as
  stale as well.
- **The Microsoft Store package.** Windows redirects the folders a packaged (MSIX) app
  creates under `%LOCALAPPDATA%` into that package's private copy,
  `%LOCALAPPDATA%\Packages\<package family name>\LocalCache\Local\` (docs/spec/desktop.md,
  Microsoft Store package), which other processes do not see. The app keeps writing to the
  endpoint directory as everywhere; on Windows `listEndpoints()` also lists
  `GladOffice\run` in every package's private copy that has one
  (`packagedEndpointDirectories`), so a client finds the Store app whatever the package's
  identity and whichever process made the folder first. Its stale files are removed there
  too. Named pipes are not redirected, so the address is the same. Acceptance
  (`packages/bridge-protocol/tests/endpoints.test.ts`): `on Windows the listing also finds
the Store app's endpoints in its package's private copy`.
- **Authentication** is the user-only directory and pipe: no tokens. See Security model.

### Hop C: native messaging

- **Framing.** Chrome and Firefox native messaging: a 32-bit little-endian length, then
  UTF-8 JSON (`encodeNativeFrame`, `createNativeFrameDecoder` on the host side; the
  browser frames for the extension). The relay writes only frames to stdout and logs to
  stderr.
- **Chunks.** Chrome refuses a host → extension message over 1 MB
  (`NATIVE_MAX_FRAME_BYTES`). The sender of either direction passes every message through
  `chunkMessage`: one whose JSON is over 512 KiB (`CHUNK_THRESHOLD_BYTES`) becomes
  `chunk { id, seq, last, data }` messages, `data` being consecutive slices of its JSON
  text, each at most 512 KiB once escaped (`CHUNK_DATA_BYTES`; a surrogate pair is never
  split). The chunk `id` is fresh (never the message's own id). The receiver passes
  everything through `createReassembler().push`, which answers whole messages, validates
  the rebuilt one, refuses chunks out of order and keeps at most eight partial messages.
- The background opens the native port when the first GladOffice tab announces
  `page_ready` and closes it 10 seconds after the last one goes (`CLOSE_GRACE_MS`), so
  the relay (and its endpoint) lives while a GladOffice tab is open and a reload keeps
  it. Chrome keeps the service worker alive while the native port is open.

### Hop D: content script and page

- Both sides post `pageEnvelope(dir, msg)` = `{ gladofficeBridge: 1, dir, msg }` with
  `window.postMessage(envelope, location.origin)`; `dir` is `to-page` (content script →
  page) or `to-ext` (page → content script).
- Both read events with `readPageEvent(event, dir, window)`, which accepts only
  `event.source === window`, `event.origin === location.origin`, the marker and its own
  direction.
- The page announces `page_ready` when its bridge starts listening and again in answer to
  `ext_ready`; the content script announces `ext_ready` when it loads. Either may come
  first. The content script says `ext_ready` only once, at `document_idle`, so the page
  starts listening before its startup's first `await` (the bridge module still loads only
  once the shell is up); a page that missed it would never offer the local agents.
- The page bridge is lazy: listening costs one `message` listener; the bridge module and
  the control load on the first `hello`.

## Shared package `@gladoffice/bridge-protocol`

`packages/bridge-protocol`, Apache-2.0, no dependencies, framework-free.

- **Main entry** (browser-safe: pages, content scripts, extension workers, Node):
  constants (`PROTOCOL_VERSION`, `MAX_MESSAGE_BYTES`, `MAX_FILE_BYTES`,
  `NATIVE_HOST_NAME` = `com.gladoffice.bridge`, chunk limits, extension ids, page
  matches, `PAGE_MARK`, `ENDPOINT_KINDS`); message types (`BridgeMessage` and one
  interface per type); `message()` (adds `v`); `parseMessage`, `parseMessageText`,
  `serializeMessage`, `replyToInvalid`; `encodeLine`, `createLineDecoder`;
  `encodeNativeFrame`, `createNativeFrameDecoder`; `chunkMessage`, `createReassembler`;
  `pageEnvelope`, `readPageEvent`.
- **`@gladoffice/bridge-protocol/node`** (Node only): `endpointDirectory`,
  `ensureEndpointDirectory`, `endpointAddress`, `writeEndpointManifest`,
  `removeEndpoint`, `listEndpoints`, `pickEndpoint`, `isProcessAlive`.
- Decoders take bytes (`Uint8Array`, a Node `Buffer` included) or strings and report
  `ParseResult`s: `{ ok: true, message }` or a failure
  `{ ok: false, reason, message, type?, id?, session? }`, where the reasons `too-large`
  and `unsupported-version` end the connection.

## Page side (W2a)

- `apps/web` listens for hop D envelopes from startup (one listener) and loads the
  bridge on the first `hello`. Sessions, approval, indicator and Disconnect as above.
  New UI text (the prompt, the indicator, Disconnect) gets English strings and a Sonnet
  translator for the other languages.
- `call` → `control.call(tool, input, { signal })` with one `AbortController` per call
  id; `cancel` aborts it. `bye` and a page unload end the session's runs (`endRuns()`).
- The welcome's `app` is `{ kind: 'web', version, controlVersion: CONTROL_VERSION }`,
  `version` being the app's version.
- **Modules.** `page-bridge-listener.ts` is the startup listener, in the shell bundle
  without the protocol package: it checks the envelope by hand (same window, same origin,
  marker, `to-page`), answers `ext_ready` with `page_ready` itself, and loads the bridge
  on any other envelope, queueing envelopes until it is up. `page-bridge.ts` is the
  framework-free bridge (`createPageBridge`) and the hop D transport
  (`createWindowTransport`); `lib/page-bridge.svelte.ts` wires it to the shell (control,
  prompt, indicator).
- **Transport seam.** The bridge talks to a `BridgeTransport`
  `{ kind, send(message), listen(receive) }`, `receive` taking each `ParseResult`. The
  web build uses the hop D transport; the desktop app uses `createDesktopTransport`
  (`kind: 'desktop'`, [Desktop endpoint](#desktop-endpoint)) and starts the bridge with
  it (`startPageBridge(transport)`). A message without `session` belongs to one default
  session, so a transport with a single client needs no session ids.
- **Refusals.** A `list_tools` before a welcome answers `denied { reason: 'not-welcomed' }`;
  a `call` answers `result { reply: { ok: false, code: 'forbidden' } }`. A second
  pending `call` with the same id answers `invalid`. Malformed messages get
  `replyToInvalid`; an `unsupported-version` or `too-large` one also ends its session.
- **Prompt.** The approval is the shell's own modal dialog, not a browser `confirm`.
  Escape counts as Deny. If every session waiting for a prompt leaves (`bye`) before the
  user answers, the prompt closes and nothing is remembered.
- **Indicator.** With several welcomed sessions the header names each client once,
  listed in the UI language (`Intl.ListFormat`), in the order they were welcomed. On
  phone widths it shrinks to an icon and Disconnect (the text stays for screen readers
  and as a tooltip) and the GitHub link steps aside while it shows.
  Disconnect forgets every answer of this page load (allowed and declined), so the next
  `hello` asks again.

Acceptance (`apps/web/tests/page-bridge.test.ts`, W2a), besides the four names below:

- `page bridge keeps the runs of several sessions apart`
- `page bridge asks for a waiting name once and closes the prompt when its clients leave`
- `page bridge answers malformed messages and ends a session on another version`
- `page bridge welcomes a desktop client over a transport without session ids`
- `page bridge refuses outside clients while this app's AI is in use, and allowing one
chooses the outside AI`, `choosing this app's AI lets a dispatched call finish, then closes
the session`, `a released call keeps the bridge finishing until it settles, even after
Disconnect`, `page bridge answers open_check whatever AI is in use` (One AI at a time)
- `page listener announces page_ready, answers ext_ready and loads the bridge on the first message`
- `the page listens before its first await, so it hears the content script ext_ready`
- `page listener ignores another window, another origin and the page's own envelopes`

E2E (`e2e/web/page-bridge.spec.ts`, a fake content script injected with Playwright's
`addInitScript`; the real extension is tested by the browser-bridge E2E below):

- `an outside client edits a document through the page bridge`
- `a Docs block an outside client wrote shows at once with no AI provider set`
- `the page bridge ignores another origin and another frame`
- `the page bridge prompt and indicator fit a phone`

## CLI (W2b)

The CLI and MCP client skip calls cancelled before dispatch (`an already cancelled live call never reaches the page`).
On cancellation they send one cancel and return stale without waiting for the page (`a sleeping page cannot hold a cancelled live call open`).
Requests without a shorter deadline time out after an hour, allowing for the longest editor operations.
The client cancels timed-out calls and ignores late replies (`a late live result cannot answer the next call`).
A timeout does not guarantee that an edit was undone.

- **MCP tools** mirror the control tools 1:1 as `live_<tool>` (`live_tabs_list`,
  `live_tab_execute`, `live_find_control` and `live_show_control` for "where is X?",
  [command-search.md](command-search.md), The assistant asks where, …), plus `live_status`
  and `live_connect`. The mirrored ones are
  listed only from the live catalog (`list_tools`), never copied into the CLI, with the
  control's own short descriptions; the editors' catalogs come from `live_tab_inspect`.
  Their MCP annotations: `readOnlyHint` for a read tool, `destructiveHint` for a tool
  the control lists `destructive: true` (`tab_close`, `document_save`, `tab_execute`:
  [ai.md](ai.md), Confirming destructive actions), so the harness's own permission
  system can ask; the page never asks a bridge caller itself
  (`MCP live tools connect on request and mirror the live catalog`).
  Nothing connects when the MCP server starts (that would ask the user in every
  GladOffice tab whenever a harness starts):
  - `live_status { app? }` lists the endpoints (`kind`, `pid`, `label`, `startedAt`)
    with their GladOffice tabs (`pages`, answered without `hello`, so without asking
    the user, and therefore without the pages' titles) and the current connection. `hint` then
    says that the names come after Allow (`live status says that page names come after Allow`).
  - `live_connect { app?, page_id? }` is the endpoint and page selection: it sends
    `hello` (the user approves), then `list_tools`, registers one `live_<tool>` per
    control tool and notifies the client (`notifications/tools/list_changed`). Its
    answer names the app, the page and the tools. Connecting to another endpoint or
    page first says `bye { reason: 'disconnect' }` on the old one. The MCP server never
    connects again by itself: after a session ends for any reason (the tab closed or
    reloaded, Disconnect, `in-app-ai`), every `live_<tool>` answers `live_unavailable`
    until `live_connect` connects again (owner decision, 2026-12-07; `a session that ended
never connects again by itself`).
  - The bytes-shaped parts take paths instead: `live_file_open { recentId | path,
activate? }` reads the file and sends `name` + `bytesBase64`;
    `live_document_save { tabId?, path }` and `live_document_save_as
{ tabId?, format?, path }` pin the tab first (`tabs_list` answers the active one when
    `tabId` is absent), ask for `deliver: "bytes"`, write the file (any path: the owner
    allowed saving everywhere, within `GLADOFFICE_ALLOWED_ROOTS` when set; written
    atomically, an existing file replaced) and, when a `revision` came back (the tab's
    own format), send `document_mark_saved` with the path's file name;
    `live_document_export { tabId?, format?, path? }` lists the formats without
    `format`, else writes the export. The path's extension must be the delivered
    file's (checked before writing, so a `.docx` never lands in `report.odt`; another
    format is `format`). The delivery's `notices` stay in the answer (with `--json`, `gladoffice live save` also lists them under `warnings`).
  - The MCP process's `hello.client.name` is the MCP client's name from `initialize`
    (else `gladoffice CLI`).
  - **Results are MCP content, never JSON inside JSON.** `live_tab_execute` answers the
    editor's `output` as its own text block (it is already JSON or prose and is not
    encoded again), each picture as an MCP image block (`{ type: 'image', data,
mimeType }`; compact JPEG by default, `pictures: "full"` for the editor's own:
    [agent-rpc.md](agent-rpc.md), Pictures for a bridge caller) and `isError` when the
    execution is one. `live_tab_inspect` answers the JSON of the tab's manifest and
    selection, then the document text as a text block of its own. Other tools answer one
    JSON text block (`MCP live results carry pictures as image blocks and editor output
as text`).
  - **A page that is (re)loading.** The page bridge creates the workspace control on the
    first `list_tools`; when that fails (the page is still loading its modules, or is
    reloading), it waits 500 ms and tries once more before it answers
    `denied { reason: 'control-unavailable' }`. The CLI then says why ("the GladOffice
    page could not start its workspace control; it is probably still loading or
    reloading") and `live_connect` connects once more after 1.5 s before it gives up (`live_connect retries once when
the page is still loading`).
- **`gladoffice live …`** commands with the same operations and built-in help:
  `live status` (endpoints and their pages, unnamed; no `hello`), `live tools`, `live tabs`,
  `live open <path> [--editor kind]` (File › Open with), `live save <tab> <path> [--format f]` (`document_save`, or
  `document_save_as` with `--format`), `live export <tab> <format> <path> [--options json]`
  (the export dialog's choices, as `document_export` takes them),
  `live inspect <tab>`, `live run <tab> <tool> <json> [--look id]`, `live call <tool> [json]`
  (any control tool, its input as JSON; `@file` reads the JSON from a file); options
  `--app <kind|pid>` and `--page-id <id>`. They print the control's answer (with
  `--json`, the CLI's usual envelope with the answer under `detail`). Each invocation
  is one session named `gladoffice CLI` (asked once per page load) that ends with
  `bye { reason: 'disconnect' }`. An AI edits only what it has seen
  ([agent-rpc.md](agent-rpc.md), Places), and the session is a new one with every command, so
  `live inspect` answers with a random `look`, which `live run --look <id>` (and
  `live call tab_execute`) sends as `client.token`; the answer of every run carries it for the next
  one. An edit without it is refused with that hint, and two AIs on one computer never share what
  one of them read (`live inspect gives a look, live run takes it and gives the next, and no two
readers share one`). The process that ran the command is no identity: agents start a new shell for
  each. Each `live run` is its own AI run, undone with
  `tab_undo_run` or the editor's Undo. A refused call exits 1 with the control's own code under
  `detail.app_code` (code `live_refused`); no endpoint, a declined `hello` or a lost
  connection is `live_unavailable` (exit 4, `detail.needs: "app"`). The MCP `live_*` tools
  answer the same error envelope (agent-connector.md, Results and errors).
- **`gladoffice bridge-host`**: the native messaging relay (host-only: the browser
  starts it). It ensures the endpoint directory, removes stale endpoints, listens on
  `endpointAddress(dir, 'web', pid)`, publishes its manifest, assigns each socket client
  a session, and relays between socket clients (NDJSON) and stdin/stdout (frames +
  chunks; nothing else is written to stdout). Socket clients may send only `hello`,
  `list_tools`, `call`, `cancel`, `bye`, `pages` and `open_check`; anything else is dropped, and a
  `session` they set is replaced. Messages from the extension without a known session
  are dropped. It is also the web agent host ([ai-acp.md](ai-acp.md)): the extension's
  `agent_probe`, `agent_start`, `agent_line` and `agent_stop` (by `pageId`, no session)
  go to `src/live/agents.ts`, never to a socket, its answers go back chunked, and its
  agents stop when it ends. The label is `Firefox` when the browser passed `FIREFOX_EXTENSION_ID`,
  else the parent process on Linux (`Chrome`, `Chromium`, `Edge`, `Brave`), else
  `Chrome-family browser`. When stdin closes (the last GladOffice tab or the browser
  went away), or on SIGTERM/SIGINT, it sends `bye { reason: 'page-closed' }` to every
  client, closes their sockets, removes its files and exits.
- **`gladoffice mcp install`** also registers the native host (below) for every
  supported browser found (`gladoffice setup` does this, the MCP registration and the
  skill in one step: [agent-connector.md](agent-connector.md#setup)), and `mcp uninstall` removes it once no coding agent has
  gladoffice registered any more (another agent may still use the bridge). `mcp list`
  shows each browser's registration.
- The endpoint directory follows `GLADOFFICE_HOME` like the rest of the CLI (tests point
  it at a temporary home on every OS).

### Native host registration

The manifest is named `com.gladoffice.bridge.json`:
`{ name: "com.gladoffice.bridge", description, path, type: "stdio", allowed_origins }`
for the Chrome family (`chromeAllowedOrigins()`) and `allowed_extensions:
["bridge@gladoffice.com"]` instead for Firefox. `path` is a launcher script the install
writes (mode 0755, rewritten by every install, since the Node path changes with
upgrades), as a manifest cannot pass arguments: it runs the absolute Node binary of the
install (`process.execPath`; the browser's `PATH` may lack Node) with the CLI's absolute
launcher, `bridge-host --` and the browser's own arguments (the caller's origin;
Windows Chrome adds `--parent-window=…`; Firefox passes the manifest path and the add-on
id), which `--` keeps from being read as options. Linux
`~/.local/share/gladoffice/bridge-host`, macOS
`~/Library/Application Support/GladOffice/bridge-host`, Windows
`%LOCALAPPDATA%\GladOffice\bridge-host.cmd`. An install run from a temporary `npx`
cache warns and recommends a global install. A packaged connector (the standalone
executable or the desktop app's sidecar) needs no launcher: `path` names the executable,
which runs `bridge-host` when started with the browser's arguments
([agent-connector.md](agent-connector.md#native-host-the-program-the-browser-starts)).

A browser is _found_ when its user data directory exists: Linux
`$XDG_CONFIG_HOME` (else `~/.config`) `/google-chrome`, `/chromium`, `/microsoft-edge`,
`/BraveSoftware/Brave-Browser`, and `~/.mozilla`; macOS `~/Library/Application Support/`
`Google/Chrome`, `Chromium`, `Microsoft Edge`, `BraveSoftware/Brave-Browser`, `Firefox`;
Windows `%LOCALAPPDATA%\` `Google\Chrome\User Data`, `Chromium\User Data`,
`Microsoft\Edge\User Data`, `BraveSoftware\Brave-Browser\User Data`, and
`%APPDATA%\Mozilla\Firefox`.

| Browser  | Linux (`$XDG_CONFIG_HOME`, else `~/.config`)               | macOS (`~/Library/Application Support/…`)           | Windows (`HKCU\Software\…\NativeMessagingHosts\com.gladoffice.bridge`) |
| -------- | ---------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------- |
| Chrome   | `google-chrome/NativeMessagingHosts/`                      | `Google/Chrome/NativeMessagingHosts/`               | `Google\Chrome`                                                        |
| Chromium | `chromium/NativeMessagingHosts/`                           | `Chromium/NativeMessagingHosts/`                    | `Chromium`                                                             |
| Edge     | `microsoft-edge/NativeMessagingHosts/`                     | `Microsoft Edge/NativeMessagingHosts/`              | `Microsoft\Edge`                                                       |
| Brave    | `BraveSoftware/Brave-Browser/NativeMessagingHosts/`        | `BraveSoftware/Brave-Browser/NativeMessagingHosts/` | `Google\Chrome` (Brave reads Chrome's key)                             |
| Firefox  | `~/.mozilla/native-messaging-hosts/` (not under `.config`) | `Mozilla/NativeMessagingHosts/`                     | `Mozilla`                                                              |

Sources (checked 2026-10-17): Chrome's native messaging guide (Chrome and Chromium, all
three systems), Microsoft Edge's native messaging guide (Edge; Edge also falls back to
the Chromium and Chrome keys on Windows), MDN "Native manifests" (Firefox), Chromium's
`user_data_dir.md` (`$XDG_CONFIG_HOME` on Linux). Brave publishes no guide; its paths
follow its user data directory, and on Windows it reads Chrome's registry key, as
established installers do (KeePassXC's `NativeMessageInstaller.cpp`). Snap and Flatpak
browsers on Linux may not start hosts outside their sandbox.

On Windows the manifests live in `%LOCALAPPDATA%\GladOffice\native-host\`
(`com.gladoffice.bridge.chrome.json` for the Chrome family,
`com.gladoffice.bridge.firefox.json` for Firefox) and each registry key's default value
is its manifest's path (`reg add … /ve /t REG_SZ /d <path> /f`; `reg delete … /f` to
remove).

## Extension (W2c)

- `apps/extension`, Manifest V3, Chrome and Firefox manifests from one source, a zip per
  store, no remote code and no `eval`.
- **Permissions:** `nativeMessaging` and `storage` (the options page's local agent
  settings, [ai-acp.md](ai-acp.md#turning-local-agents-on); only the background and the
  options page read it). One content script on `PAGE_MATCHES`
  (`https://gladoffice.com/*`); development builds add `DEV_PAGE_MATCHES`
  (`http://localhost/*`, `http://127.0.0.1/*`). No host permissions, no `tabs`.
- **Page origins.** A match pattern cannot name a port in Firefox, so the background
  itself admits a `page` port only from an exact origin: `PAGE_ORIGINS`
  (`https://gladoffice.com`) in a store build; a development build adds
  `DEV_PAGE_ORIGINS` (the dev server and the test preview: `http://localhost:4173`,
  `http://127.0.0.1:4173`, and the same on 4174) and each `--dev-origin <origin>` given
  to `scripts/build.ts` (a test preview on another port; only `http://localhost` or
  `http://127.0.0.1` with a port). The origin comes from the browser (`port.sender.url`),
  never from the page; any other page's port is disconnected before it is registered, so
  another program serving a page on localhost never reaches the local agents, file paths
  or documents (2026-12-15 review).
- **Ids.** Chrome family: the development manifest's `key` is
  `CHROME_DEV_EXTENSION_KEY` (id `CHROME_DEV_EXTENSION_ID`); store ids are added to
  `CHROME_STORE_EXTENSION_IDS` after the first upload (owner), which updates
  `allowed_origins`. Firefox: `browser_specific_settings.gecko.id` =
  `FIREFOX_EXTENSION_ID` and `data_collection_permissions: { required: ["websiteContent"] }` (Mozilla counts data
  handed to a native program as transmitted).
- **Background** (Chrome service worker, Firefox background script; `src/background.ts`,
  `createBackground` over an injected API so it is tested with fakes): keeps the
  GladOffice tabs that announced `page_ready` (with their focus order), the native port,
  session bindings and `pages` answers, and forwards between the native port and the
  tabs' content scripts. Each content script holds one long-lived `runtime.connect`
  port named `page` (no `tabs` permission needed: the port's sender gives the tab id,
  and its disconnect means the tab closed or navigated). Both ports carry chunks:
  hop C because of the 1 MB native limit, the `page` port because a runtime message is
  at most 64 MiB. All state is in memory; when Chrome stops an idle worker, the content
  scripts reconnect and announce `page_ready` again.
  - **Routing.** From the relay: `pages` is answered; a `hello` goes to its `pageId`,
    else the last focused tab (`denied { reason: 'no-page' }` without one) and the
    session is pending there; `list_tools`, `call` and `cancel` go to their `pageId`,
    else the session's tab, else the last focused tab (without one: `denied` for
    `list_tools`, a `stale` result for `call`); `bye` goes to the session's tab and
    unbinds it, and one for a session that never sent a `hello` (a `live status`
    probe) is dropped. From a tab: `welcome` binds the session (the background adds its
    `pageId`), `denied` drops a pending one, `bye` unbinds, `tools` and `result` pass;
    a tab cannot answer for a session bound to another tab, and messages without a
    `session` are dropped. Agent host messages ([ai-acp.md](ai-acp.md)) are the
    exception: a tab's `agent_probe`, `agent_start`, `agent_line` and `agent_stop` go to
    the relay with the tab's `pageId` (no session), probes and starts only as the
    extension's local agent settings allow and resolved from them (ai-acp.md, Agent host
    messages), `agent_options` opens the options page; the relay's `agent_found`,
    `agent_started`, `agent_line` and `agent_exit` go to the tab their `pageId` names
    (dropped for an unknown one), and a tab whose port goes away (closed, reloaded,
    navigated) sends `agent_stop` with only its `pageId`.
  - **`pages`.** `title` is the tab's `document.title` as its content script reports it
    (the API gives no titles without `tabs`). It names the person's file, and clients ask for
    `pages` before Allow, so the answer always says `''` (2026-12-24: `extension never tells a
client a page's title`); the extension's own popup shows it; `focused` marks the tab a `hello` without
    `pageId` would go to: the last one focused, else the newest.
  - **The host.** A native port that stays open 400 ms (`SETTLE_MS`) or sends a message
    is connected. When it closes, every session's tab gets `bye { reason: 'closed' }`
    and every local agent a tab started or asked to start ends with `agent_exit`
    (`code: null`, `reason: 'failed'`), so its pending requests fail and its run tokens
    go (the relay that ran it is gone; a new relay does not know it), and the browser's error decides what follows: not installed (`missing`: Chrome's
    "not found", Firefox's "No such native application") and installed for other ids
    (`forbidden`) are tried again only when a GladOffice tab gains focus or the popup
    asks; any other exit (`failed`) is retried after 1, 2, 4 … 30 s while tabs are
    open (a connection that lasted 10 s resets the delay).
- **Content script** (`src/content.ts`): posts `ext_ready` when it loads and connects its
  `page` port only after the page announced `page_ready`, so a GladOffice page without
  the bridge costs nothing. It forwards hop D envelopes both ways (a malformed `call`
  from the page gets its `invalid` result from `replyToInvalid`), and reports the tab's
  title and focus when they change. When the worker stops it reconnects after a second,
  once the tab is visible; it stops for good when the extension is gone (`runtime.id`).
- **Popup:** whether the relay is installed and running and which tabs are connected (the
  default one marked); if the native host is missing, refuses the extension or speaks
  another protocol version, how to install or update the connector: a download link to
  `https://gladoffice.com/connector` (new tab) and, for developers,
  `npx gladoffice setup` with Copy; and Try again
  ([agent-connector.md](agent-connector.md#browser-path-install-flow)). Opened without a
  GladOffice tab, it probes the host (opens the native port and closes it after
  `SETTLE_MS`) to tell installed from missing.
- **Options page** (`src/options.*`, `options_ui`, opened in a tab): the local agent
  switch, its notice, the ticked agents and the custom command
  ([ai-acp.md](ai-acp.md#turning-local-agents-on)).
- **Build.** `bun run --filter @gladoffice/extension build` (`scripts/build.ts`, Bun's
  bundler, one plain unminified script per entry) writes `dist/chrome/`,
  `dist/firefox/`, the store zips `gladoffice-bridge-{chrome,firefox}-<version>.zip`
  (sorted entries, fixed dates: reproducible) and the development builds
  `dist/dev-chrome/` and `dist/dev-firefox/`, which never go into a zip. Firefox needs
  140 or later (`data_collection_permissions`). Icons use the transparent mark at
  16/32/48/128 px (shell.md, Brand mark).
- **Languages.** The popup, the options page and the description use `chrome.i18n` (`_locales/<locale>/
messages.json`, English the source and default): Chrome's folder names for the 21
  languages (`zh_CN`, `pt_BR`, …). `zh_TW` is generated at build time from `zh_CN`
  with `tools/zh-tw.mjs`'s `convertJson`, and `pt_PT` is a copy of `pt_BR`. The install
  command is never inside a translated string.
- **Store listing** text and answers: `apps/extension/STORE.md`.
- **Store checklist** (Chrome Web Store, Edge Add-ons, Firefox AMO): single purpose
  ("lets AI tools on this computer work in GladOffice tabs"); `nativeMessaging` and
  `storage` justifications; no remote code; the data forms declare website content, which
  goes only to the local connector; the privacy page states the Limited Use requirements (`extensionLimitedUse`), which Google
  asks for; privacy policy URL `https://gladoffice.com/privacy` with an
  extension section (P7);
  icons 16/32/48/128 and screenshots; AMO also gets the source and build instructions
  for the bundled code.

## Desktop endpoint

The desktop app (`apps/desktop`, wave 3) is an endpoint itself: no relay, no extension.
`gladoffice live …` and the MCP live tools work against it unchanged; `--app desktop`
(MCP `app: "desktop"`) picks it when a browser endpoint is newer.

- **Listening** (`native/core/src/bridge.rs`, `bridge_server.rs`, in the main process
  through the addon). At start the app
  creates the endpoint directory exactly as `endpointDirectory()` does (`XDG_RUNTIME_DIR`
  and `GLADOFFICE_HOME` read the same way; user-only, a looser mode tightened, another
  user's directory refused), removes files its own pid left behind, listens on
  `desktop-<pid>.sock` (Windows: `\\.\pipe\gladoffice-<user>-desktop-<pid>`, the user
  from `USERNAME` sanitized like `endpointAddress`, remote clients refused), then writes
  `desktop-<pid>.json` = `{ kind: 'desktop', pid, startedAt, label: 'GladOffice desktop' }`
  (mode 0600, renamed into place). When the app quits normally both files are removed
  and the clients see their sockets close (a `bye { reason: 'page-closed' }` is queued
  for each but may not be written before the process ends); a killed app leaves its
  files, which the clients remove as those of a dead process. Files of other dead
  endpoints are left to the clients (`listEndpoints` removes them). If the endpoint cannot start, the app runs
  without it.
- **Hop B** is the relay's: NDJSON (split anywhere, a carriage return before the newline
  dropped, empty lines skipped, 96 MiB a line), one session per connection, only
  `hello`, `list_tools`, `call`, `cancel`, `bye`, `pages` and `open_check` from clients, a client's
  `session` replaced. Another `v`: `bye { reason: 'unsupported-version' }` and close; an
  oversize line: `bye { reason: 'too-large' }` and close; a line that is not a JSON
  object: dropped. Anything else goes to the page, which answers a malformed message as
  usual (`replyToInvalid`, routed back by its session).
- **Agent host.** The page starts its local agent through the app's own commands
  (`agent_probe`, `agent_start`, `agent_send`, `agent_stop`, `agent_settings_get`,
  `agent_settings_set`, `native/core/src/agents.rs`; [ai-acp.md](ai-acp.md)), never over
  hop B.
- **The page.** The app has one page, `pageId: 'main'` (the main window). The endpoint
  answers `pages` itself (`[{ pageId: 'main', title: 'GladOffice', focused: true }]`, a fixed title that names no file,
  once the page listens, else none), adds `pageId: 'main'` to a welcome, and treats a
  request for another `pageId` like a missing page (`denied { reason: 'no-page' }` for
  `hello` and `list_tools`, a `stale` result for `call`). A `bye` from a client that
  never said hello is dropped. When the main window starts loading a page (a reload),
  every session that said hello hears `bye { reason: 'page-closed' }`, mail for the old
  page is dropped, and the page listens again only once it asks for its mail; when a
  client's socket closes, the page hears `bye { session, reason: 'closed' }`.
- **The IPC (hop "app IPC").** Mail for the page is NDJSON with the session stamped on
  each message. The app sends the event `bridge-mail` (no payload) to the main window; the page
  takes the mail with the command `bridge_receive` (raw bytes; the first take after a
  load means the page listens) and sends its answers with `bridge_send` (raw NDJSON
  bytes), which the endpoint routes by `session`, removing it. Mail for a page that is
  still loading waits, up to 64 messages; more are refused like a missing page.
- **Page side.** The shell (`main.ts`) listens on the desktop instead of hop D:
  `listenForDesktopBridge` (`page-bridge-listener.ts`, shell bundle) subscribes and takes
  the waiting mail, and loads the bridge on the first mail (`loadDesktopBridge`,
  queueing mail while it loads). `createDesktopTransport` (`page-bridge.ts`) decodes the
  mail with `createLineDecoder` and sends `encodeLine` text. The channel itself
  (`desktopBridgeChannel`, `@gladoffice/platform/desktop-network`) only moves bytes. Approval, sessions,
  the indicator and Disconnect are the page bridge's, as in a browser.
- **Scoped to the main window.** The main process's IPC gate
  (`apps/desktop/electron/gate.ts`, `commands.ts`;
  [desktop-electron.md](desktop-electron.md#security-model)) answers only listed commands
  from the main window's own `app://gladoffice` page, and `bridge_receive` and
  `bridge_send` only from its top frame. Same-origin editor frames inside the main window
  are the app's own code (see SECURITY.md); a frame that reached the commands could only
  forge answers to sessions it does not know about.
- **Saving.** The harness saves exactly as with a browser: `deliver: "bytes"`, the CLI
  writes the path, then `document_mark_saved`. The app could write files itself, but
  then a path from the bridge would become one of its file grants, which
  [desktop file access](desktop-file-access.md) reserves for the user's own choices;
  one path for both apps also keeps `GLADOFFICE_ALLOWED_ROOTS` and the CLI's atomic
  writer in force. A tab saved this way has no file handle in the app: the user's next
  Save asks where, as after `live open`.

Acceptance (`cargo test` in `apps/desktop/native`; the gate in
`apps/desktop/electron/gate.test.ts`):

- `ndjson_decoder_joins_lines_split_across_reads_and_skips_empty_ones`
- `ndjson_decoder_stops_at_an_oversize_line`
- `endpoint_directory_follows_each_platform`
- `endpoint_addresses_are_sockets_in_the_directory_or_per_user_windows_pipes`
- `the_manifest_is_published_user_only_and_removed_with_the_socket`
- `the_router_stamps_sessions_toward_the_page_and_routes_answers_back_without_them`
- `the_router_answers_pages_itself_and_queues_for_a_loading_page`
- `the_router_refuses_another_page_id_like_a_missing_page`
- `the_router_refuses_another_version_an_oversize_line_and_other_hops_messages`
- `a_closed_or_reloaded_page_ends_the_sessions_that_said_hello` (the client's next hello
  reaches the reloaded page, which welcomes an allowed name without asking)
- `a_loading_page_queues_a_bounded_number_of_messages`
- `the_endpoint_serves_ndjson_clients_and_removes_its_files_on_exit` (a real socket)
- `a frame of another origin is refused`
- `every app-origin call is served alike: the origin is the boundary`

Page and platform (`apps/web/tests/page-bridge.test.ts`,
`packages/platform/tests/desktop-ai.test.ts`):

- `desktop transport reads the app's NDJSON mail and answers each session in lines`
- `desktop listener loads the bridge on the first mail and queues mail while it loads`
- `takes waiting mail when it starts listening and again on each notification, in order`

Smoke test (manual, Linux with a display; done 2026-10-17 on the Tauri app in a nested
Xephyr display, to repeat on Electron): start the app (`bun run --filter
@gladoffice/desktop electron:start` after `bun run build:web`), then `gladoffice live status` lists the `desktop` endpoint with its page,
`gladoffice live call document_new '{"kind":"docs"}' --app desktop` opens a tab after
the user allows "gladoffice CLI", `gladoffice live save` writes the file and marks the
tab saved, `live open` and `live save` of a 4 MB file round-trip byte for byte in under
a second each, a normal quit removes the endpoint's files, and `live status` removes
those of a killed app.

## Security model

- **Who can connect.** Only processes of the same OS user: the endpoint directory is
  0700 and owned by the user, the socket lives inside it (the desktop app's as well). The
  desktop app's Windows pipe is made with a DACL that names only the current user
  (`D:P(A;;GA;;;<user SID>)`, `bridge_server.rs`), so another user of the machine cannot
  open it even for reading (security review P3-9; test
  `the pipe's access is this user's alone`, and on Windows CI
  `the desktop pipe's DACL names only this user`). On Windows, Node creates pipes
  with the default security descriptor, which gives other users read but not write
  access; the relay answers only requests it read on the same connection, so a reader
  that cannot write gets nothing. Node also cannot set `PIPE_REJECT_REMOTE_CLIENTS`
  (the desktop app's Rust endpoint does, `reject_remote_clients`), so the CLI relay's
  pipe can be opened over the network by a client that authenticates to the machine
  over SMB; such a client is already a user of the machine and gets nothing it could
  not read as that user (security review 2026-11-13, accepted; known limit). Anything
  running as the user could also drive the browser itself, so no token is added.
- **Who decides.** The user approves each client name on each page load and can
  disconnect at any time; the indicator shows while any client is connected.
- **The page boundary.** The content script runs only on GladOffice's origin; envelopes
  are accepted only from the same window and origin. Another extension with access to
  gladoffice.com could post envelopes too, but it can already script the page.
- **What crosses.** Only the workspace control: no keys, no settings, no arbitrary
  script. The agent host messages start only the agents the user turned on and ticked
  outside the page ([ai-acp.md](ai-acp.md#where-the-settings-live-trust-model)). Saving anywhere happens in the CLI with the harness's rights (owner decision),
  in the desktop app too ([Desktop endpoint](#desktop-endpoint), Saving).
  Document content reaches the harness; prompt injection in it is the harness's concern,
  as with any file it reads.
- **Limits.** 96 MiB per message, 64 MiB per file, eight partial chunked messages,
  validated before anything reaches the control, which validates its input again.

## Acceptance

Package (`packages/bridge-protocol/tests/`):

- `bridge protocol accepts every v1 message type`
- `bridge protocol accepts messages from another realm`
- `bridge protocol ignores unknown properties and refuses unknown types`
- `bridge protocol refuses malformed fields`
- `bridge protocol refuses another version and answers it with bye`
- `bridge protocol answers a malformed call with an invalid result`
- `bridge protocol refuses an oversize message on both sides`
- `NDJSON decoder joins a message split across partial reads, even inside a character`
- `NDJSON decoder reads several messages in one read and skips empty lines`
- `NDJSON decoder copies bytes it keeps, so a reused read buffer is safe`
- `NDJSON decoder reports bad lines and keeps reading`
- `NDJSON decoder stops at an oversize line`
- `NDJSON decoder reports a stream that ends inside a message`
- `native frames carry a little-endian length and round-trip across partial reads`
- `native frame decoder refuses a frame longer than the limit`
- `chunking leaves a message at the threshold whole and splits one byte more`
- `chunking round-trips a message around the 1 MB native limit in frames under it`
- `chunking sizes slices by their escaped form, for quotes, CJK and emoji`
- `chunks use a fresh id, not the message id`
- `reassembly passes whole messages through and keeps interleaved messages apart`
- `reassembly refuses chunks out of order, a missing start and nested chunks`
- `reassembly limits the pending messages and their size`
- `page envelopes are read only from the same window, origin and direction`
- `page envelopes report a malformed message inside a real envelope`
- `endpoint directory follows each platform`
- `endpoint addresses are sockets in the directory or per-user Windows pipes`
- `endpoint directory is created user-only and a loose mode is tightened`
- `endpoint manifests are written, listed newest first and removed`
- `endpoint listing removes the files of a dead process and skips unfinished ones`
- `endpoint listing answers nothing when the directory does not exist`
- `endpoint choice takes the newest, a kind or a process id`
- `the main entry imports nothing but its own browser-safe modules`
- `the development extension id derives from its public key`

Control (`apps/web/tests/control.test.ts`, `control-host.test.ts`; listed in
[agent-rpc.md](agent-rpc.md#workspace-control)): bytes deliveries with a revision,
`document_mark_saved`, `file_open` from bytes;
`AI provider keys never cross the bridge: no message the page sends holds a configured key`
(`control-host.test.ts`).

To be written by W2a/b/c (names to keep):

- `page bridge asks once per client name and welcomes it again without asking` (W2a)
- `page bridge answers calls through the control and cancels them` (W2a)
- `page bridge refuses calls from a session it has not welcomed` (W2a)
- `disconnect sends bye to every session and ends their runs` (W2a)
- `bridge host relays sessions between sockets and native frames` (W2b)
- `bridge host publishes its endpoint and removes it when stdin closes` (W2b)
- `live save writes the bytes and marks the tab saved` (W2b)
- `mcp install registers the native host for each browser` (W2b)
- `bridge host chunks long messages both ways through the real process` (W2b)
- `bridge host cleans up stale endpoints` (W2b)
- `endpoint choice skips a refused endpoint and removes its files` (W2b)
- `MCP live tools connect on request and mirror the live catalog` (W2b)
- `MCP live results carry pictures as image blocks and editor output as text`,
  `live_connect retries once when the page is still loading` (W2b)
- `page bridge creates the control again once before it answers control-unavailable` (W2a)
- `live open sends the file's bytes and live export writes the export` (W2b)
- `live save refuses a path whose extension is not the delivered file's` (W2b)
- `mcp uninstall keeps the native host while another agent is registered` (W2b)
- `extension routes a hello to the last focused page and binds the session` (W2c)
- `extension answers pages and no-page without a GladOffice tab` (W2c)
- `extension never tells a client a page's title`,
  `live status says that page names come after Allow` (2026-12-24)
- `extension drops a bye from a client that never said hello` (W2c)
- `extension manifests ask only for nativeMessaging, storage and gladoffice.com` (W2c)
- `extension admits a page only from an exact GladOffice origin` (W2c)
- `extension ends its pages' local agents when the native host goes away` (W2c)
- E2E: `an outside client edits a document through the extension and a fake relay`
  (`e2e/web/browser-bridge.spec.ts`, Playwright with the unpacked extension), and
  `the real CLI works in the page through the real relay and the extension`: the
  profile's native host runs the checkout's `gladoffice bridge-host` with its own
  `XDG_RUNTIME_DIR`, and the test runs `gladoffice live status`, `live call` and
  `live run` against it (Linux, macOS)
- More W2c tests (`apps/extension/tests/`): the native port's grace period, page-closed,
  chunks both ways, backoff, missing and forbidden hosts, the popup's probe, a page
  answering only its own sessions, the content script's envelopes, reconnection and
  state, the store zips' contents and reproducibility. More E2E in the same spec file:
  `the extension relays a page and a fake relay, with chunks both ways` (a stub page on
  the dev server's origin) and `the popup shows how to install a missing connector`
  (formerly `the popup shows how to install a missing native host`).
  Chromium (Linux, macOS) finds the test's native host manifest in the profile's own
  `NativeMessagingHosts` folder, so the test never touches the user's.
