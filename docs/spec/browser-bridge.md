<!-- SPDX-License-Identifier: Apache-2.0 -->

# Browser bridge: the user's own AI harness drives the live app

A coding agent on the user's computer (Claude Code, Codex, any MCP client: the
_harness_) works in the GladOffice tab the user has open, through the same workspace
control the in-app dock uses ([agent-rpc.md](agent-rpc.md#workspace-control)). The owner
delegated the design (2026-10-17); this spec records it. Wave 2 builds it in four parts:
the shared package and this spec (W2-0), the page bridge in `apps/web` (W2a), the CLI in
`packages/cli` (W2b) and the extension in `apps/extension` (W2c). The desktop app
(wave 3) serves the same protocol itself.

## Shape

One control API, one wire protocol; every hop only forwards.

```
harness ─MCP stdio / CLI─ gladoffice (MCP process or `gladoffice live …`)
        ─[B: local socket, NDJSON]─ endpoint
endpoint = web:     `gladoffice bridge-host` (native-messaging relay, started by the browser)
                    ─[C: native messaging, chunked]─ extension background
                    ─[D: content script ⇄ page, window.postMessage]─ page bridge ─ control
endpoint = desktop: the Tauri app itself (wave 3) ─[Tauri IPC]─ page bridge ─ control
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

| Type         | Direction             | Fields                             | Answer                                                                                |
| ------------ | --------------------- | ---------------------------------- | ------------------------------------------------------------------------------------- |
| `hello`      | client → page         | `id?`, `client: { name, version }` | `welcome { id?, app: { kind, version, controlVersion } }` or `denied { id?, reason }` |
| `list_tools` | client → page         | `id?`                              | `tools { id?, version, tools }`: exactly `control.listTools()`                        |
| `call`       | client → page         | `id`, `tool`, `input` (an object)  | `result { id, reply }`: exactly `control.call()`'s `Reply`                            |
| `cancel`     | client → page         | `id` (of a pending call)           | none; the call ends with its own `result` (`stale`)                                   |
| `bye`        | either side           | `reason`                           | none; the page ends that client's runs (`endRuns()`)                                  |
| `pages`      | client → extension    | `id?`                              | `pages { id?, pages: [{ pageId, title, focused }] }`                                  |
| `page_ready` | page → content script | —                                  | hop D only                                                                            |
| `ext_ready`  | content script → page | —                                  | hop D only                                                                            |
| `chunk`      | hop C, both ways      | `id`, `seq`, `last`, `data`        | hop C only                                                                            |

- **Common fields.** `session` and `pageId` may appear on any message (below). Unknown
  properties are ignored, so v1 can gain optional ones; an unknown `type` is refused.
- **Correlation.** Every request may carry an `id` (1 to 128 characters) and its answer
  echoes it; `call` and `cancel` must. The client chooses ids, unique among its pending
  requests. The `pages` request and its answer share the type; the answer has `pages`.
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
- **Reasons.** `bye`: `disconnect` (the user pressed Disconnect, or the client quits),
  `closed` (the socket client went away), `page-closed`, `unsupported-version`,
  `too-large`. `denied`: `declined` (the user said no), `no-page` (no GladOffice tab is
  open, or none with that `pageId`). Others are allowed and shown as they are.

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
  GladOffice" (Allow / Deny), once per client name per page load; a later `hello` with an
  allowed name is welcomed without asking, and one with a declined name is denied
  without asking until the page reloads. A `hello` that arrives while a prompt is open
  waits for it: the same name gets the same answer, another name is asked next. A call or `list_tools` from a session the page
  has not welcomed answers `forbidden` (`list_tools`: `denied`). While any session is
  welcomed the shell header shows "Outside AI connected: <name>" with Disconnect, which
  sends `bye { reason: 'disconnect' }` to every session, ends their runs and forgets the
  approvals of this page load.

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
- **Discovery.** `listEndpoints()` answers the live endpoints, newest first, and removes
  the files of dead processes. A client picks the newest unless told otherwise
  (`--app <kind|pid>`, `pickEndpoint`). A refused connection (a reused pid) is treated as
  stale as well.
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
  `page_ready` and closes it when the last one goes, so the relay (and its endpoint) lives
  while a GladOffice tab is open.

### Hop D: content script and page

- Both sides post `pageEnvelope(dir, msg)` = `{ gladofficeBridge: 1, dir, msg }` with
  `window.postMessage(envelope, location.origin)`; `dir` is `to-page` (content script →
  page) or `to-ext` (page → content script).
- Both read events with `readPageEvent(event, dir, window)`, which accepts only
  `event.source === window`, `event.origin === location.origin`, the marker and its own
  direction.
- The page announces `page_ready` when its bridge starts listening and again in answer to
  `ext_ready`; the content script announces `ext_ready` when it loads. Either may come
  first.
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
  web build uses the hop D transport; the desktop app (wave 3) implements the same
  interface over Tauri IPC (`kind: 'desktop'`) and starts the bridge with it
  (`startPageBridge(transport)`). A message without `session` belongs to one default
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
- `page listener announces page_ready, answers ext_ready and loads the bridge on the first message`
- `page listener ignores another window, another origin and the page's own envelopes`

E2E (`e2e/web/page-bridge.spec.ts`, a fake content script injected with Playwright's
`addInitScript`; the real extension is tested by the browser-bridge E2E below):

- `an outside client edits a document through the page bridge`
- `the page bridge ignores another origin and another frame`
- `the page bridge prompt and indicator fit a phone`

## CLI (W2b)

- **MCP tools** mirror the control tools 1:1 as `live_<tool>` (`live_tabs_list`,
  `live_tab_execute`, …) with compact descriptions, plus `live_pages`. They are listed
  only from the live catalog (`list_tools`), never copied into the CLI. The bytes-shaped
  parts take paths instead: `live_file_open { path }` reads the file and sends `name` +
  `bytesBase64`; `live_document_save` and `live_document_save_as` take
  `{ tabId?, format?, path }`, ask for `deliver: "bytes"`, write the file (any path: the owner
  allowed saving everywhere) and, in the tab's own format, send `document_mark_saved`
  with the returned `revision`; `live_document_export { tabId?, format, path }` writes
  the export. The MCP process's `hello.client.name` is the MCP client's name from
  `initialize` (else `gladoffice CLI`).
- **`gladoffice live …`** commands, each with built-in help: `live status` (endpoints,
  pages, connection), `live tools`, `live tabs`, `live open <path>`,
  `live save <tab> <path> [--format f]`, `live export <tab> <format> <path>`,
  `live inspect <tab>`, `live run <tab> <tool> <json>`, `live call <tool> [json]`;
  options `--app <kind|pid>` and `--page <pageId>`.
- **`gladoffice bridge-host`**: the native messaging relay. It ensures the endpoint
  directory, listens on `endpointAddress(dir, 'web', pid)`, publishes its manifest
  (label: the browser), assigns sessions, and relays between socket clients (NDJSON)
  and stdin/stdout (frames + chunks). It exits when stdin closes, removing its files.
- **`gladoffice mcp install`** also registers the native host (below) for every
  supported browser found, and `mcp uninstall` removes it.

### Native host registration

The manifest is named `com.gladoffice.bridge.json`:
`{ name: "com.gladoffice.bridge", description, path, type: "stdio", allowed_origins }`
for the Chrome family (`chromeAllowedOrigins()`) and `allowed_extensions:
["bridge@gladoffice.com"]` instead for Firefox. `path` is a launcher script the install
writes, since a manifest cannot pass arguments: it runs the absolute Node binary of the
install (`process.execPath`; the browser's `PATH` may lack Node) with the CLI's absolute
entry and `bridge-host`. Linux `~/.local/share/gladoffice/bridge-host`, macOS
`~/Library/Application Support/GladOffice/bridge-host`, Windows
`%LOCALAPPDATA%\GladOffice\bridge-host.cmd`. An install run from a temporary `npx`
cache warns and recommends a global install.

| Browser  | Linux                                                         | macOS (`~/Library/Application Support/…`)           | Windows (`HKCU\Software\…\NativeMessagingHosts\com.gladoffice.bridge`) |
| -------- | ------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------- |
| Chrome   | `~/.config/google-chrome/NativeMessagingHosts/`               | `Google/Chrome/NativeMessagingHosts/`               | `Google\Chrome`                                                        |
| Chromium | `~/.config/chromium/NativeMessagingHosts/`                    | `Chromium/NativeMessagingHosts/`                    | `Chromium`                                                             |
| Edge     | `~/.config/microsoft-edge/NativeMessagingHosts/`              | `Microsoft Edge/NativeMessagingHosts/`              | `Microsoft\Edge`                                                       |
| Brave    | `~/.config/BraveSoftware/Brave-Browser/NativeMessagingHosts/` | `BraveSoftware/Brave-Browser/NativeMessagingHosts/` | `BraveSoftware\Brave-Browser`                                          |
| Firefox  | `~/.mozilla/native-messaging-hosts/`                          | `Mozilla/NativeMessagingHosts/`                     | `Mozilla`                                                              |

On Windows the manifests live in `%LOCALAPPDATA%\GladOffice\native-host\` (one for the
Chrome family, one for Firefox) and the registry key's default value is the manifest's
path. W2b verifies each location against the browser before relying on it.

## Extension (W2c)

- `apps/extension`, Manifest V3, Chrome and Firefox manifests from one source, a zip per
  store, no remote code and no `eval`.
- **Permissions:** only `nativeMessaging`. One content script on `PAGE_MATCHES`
  (`https://gladoffice.com/*`); development builds add `DEV_PAGE_MATCHES`
  (`http://localhost/*`, `http://127.0.0.1/*`). No host permissions, no `tabs`.
- **Ids.** Chrome family: the development manifest's `key` is
  `CHROME_DEV_EXTENSION_KEY` (id `CHROME_DEV_EXTENSION_ID`); store ids are added to
  `CHROME_STORE_EXTENSION_IDS` after the first upload (owner), which updates
  `allowed_origins`. Firefox: `browser_specific_settings.gecko.id` =
  `FIREFOX_EXTENSION_ID` and `data_collection_permissions: { required: ["none"] }`.
- **Background** (Chrome service worker, Firefox background script): keeps the
  GladOffice tabs that announced `page_ready` (with their focus order), the native port,
  session bindings and `pages` answers, and forwards between the port (with chunking) and
  the tabs' content scripts (`chrome.tabs.sendMessage` / `runtime.sendMessage`, which
  needs no `tabs` permission for its own content scripts).
- **Content script:** forwards between hop D and the background; nothing else.
- **Popup:** whether the relay is installed and running and which tabs are connected; if
  the native host is missing, how to install it (`npx gladoffice mcp install`).
- **Store checklist** (Chrome Web Store, Edge Add-ons, Firefox AMO): single purpose
  ("lets AI tools on this computer work in GladOffice tabs"); `nativeMessaging`
  justification; no remote code; no data collected (the disclosure forms say so);
  privacy policy URL `https://gladoffice.com/privacy` with an extension section (P7);
  icons 16/32/48/128 and screenshots; AMO also gets the source and build instructions
  for the bundled code.

## Security model

- **Who can connect.** Only processes of the same OS user: the endpoint directory is
  0700 and owned by the user, the socket lives inside it. On Windows, Node creates pipes
  with the default security descriptor, which gives other users read but not write
  access; the relay answers only requests it read on the same connection, so a reader
  that cannot write gets nothing. Anything running as the user could also drive the
  browser itself, so no token is added.
- **Who decides.** The user approves each client name on each page load and can
  disconnect at any time; the indicator shows while any client is connected.
- **The page boundary.** The content script runs only on GladOffice's origin; envelopes
  are accepted only from the same window and origin. Another extension with access to
  gladoffice.com could post envelopes too, but it can already script the page.
- **What crosses.** Only the workspace control: no keys, no settings, no arbitrary
  script. Saving anywhere happens in the CLI with the harness's rights (owner decision).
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
`document_mark_saved`, `file_open` from bytes.

To be written by W2a/b/c (names to keep):

- `page bridge asks once per client name and welcomes it again without asking` (W2a)
- `page bridge answers calls through the control and cancels them` (W2a)
- `page bridge refuses calls from a session it has not welcomed` (W2a)
- `disconnect sends bye to every session and ends their runs` (W2a)
- `bridge host relays sessions between sockets and native frames` (W2b)
- `bridge host publishes its endpoint and removes it when stdin closes` (W2b)
- `live save writes the bytes and marks the tab saved` (W2b)
- `mcp install registers the native host for each browser` (W2b)
- `extension routes a hello to the last focused page and binds the session` (W2c)
- `extension answers pages and no-page without a GladOffice tab` (W2c)
- `extension manifests ask only for nativeMessaging and gladoffice.com` (W2c)
- E2E: `an outside client edits a document through the extension and a fake relay`
  (`e2e/web/browser-bridge.spec.ts`, Playwright with the unpacked extension)
