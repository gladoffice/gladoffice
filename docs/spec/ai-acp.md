<!-- SPDX-License-Identifier: Apache-2.0 -->

# Local agent (ACP): the AI panel on the user's own coding agent

The AI panel can run on a coding agent the user installed and logged in to on their own
computer, through the [Agent Client Protocol](https://agentclientprotocol.com) (ACP), so
the user's own subscription pays for it instead of an API key (owner decision,
2026-11-22). GladOffice has one generic ACP client and no per-agent code. Codex is used
through the ACP adapter `codex-acp` (npm `@agentclientprotocol/codex-acp`), which the
user installs; GladOffice bundles none of it and never uses `codex app-server` directly.

Related: [ai.md](ai.md) (the in-app agent and its settings),
[ai-session-runtime.md](ai-session-runtime.md) (the session contract the panel reads),
[browser-bridge.md](browser-bridge.md) (the extension, the native host and the desktop
endpoint, which this reuses), [agent-connector.md](agent-connector.md) (the MCP server
the agent edits through).

## Hard rules

- **Only the user's program.** GladOffice starts the command the user picked or typed,
  found on the `PATH` (or an absolute path), with no shell and no `npx`; it downloads
  nothing. Agent names are plain text; no vendor logo or name is GladOffice's branding.
- **No credentials.** GladOffice never reads, stores or forwards a token, a key or a
  login. Login is the agent's own: ACP `authenticate` with one of the agent's own methods
  (the agent opens its own sign-in), or the command the user runs in a terminal.
  The agent's stderr is never shown or kept (it may hold secrets).
- **Interactive, single user.** An agent starts only when the user presses Send (or Test
  in the settings, which only looks the command up). Nothing runs in the background, and
  the agent stops when its panel's source closes.
- **Edits are undoable ops.** The agent edits the open document only through our MCP
  server's live tools (the connector, `gladoffice mcp`), which go through the workspace
  control like every outside harness ([browser-bridge.md](browser-bridge.md)), so each
  edit is an editor run the user can undo. Every permission the agent asks for
  (`session/request_permission`) is asked in the panel.
- **No AI control before a provider.** Choosing "Local agent (ACP)" in the AI settings
  and pressing Use these settings configures the provider; until then nothing shows
  ([ai.md](ai.md), Settings).

## Agents

A static list ships with the app (`packages/ai-web/src/acp-agents.ts`); nothing is
fetched at run time. A default entry is listed only for an agent whose terms allow a
third-party client to start the user's own logged-in CLI (research 2026-11-22,
`tmp/ai-subscription-terms/`). Commands checked against each vendor's documentation on
2026-11-22.

| Id         | Name               | Command                 | Install (user runs it)                                          | Log in (user runs it)       |
| ---------- | ------------------ | ----------------------- | --------------------------------------------------------------- | --------------------------- |
| `codex`    | Codex              | `codex-acp`             | `npm install -g @agentclientprotocol/codex-acp`                 | signs in on first use (ACP) |
| `copilot`  | GitHub Copilot CLI | `copilot --acp --stdio` | `npm install -g @github/copilot`                                | `copilot`, then `/login`    |
| `cursor`   | Cursor CLI         | `agent acp`             | `curl https://cursor.com/install -fsS \| bash`                  | `agent login`               |
| `opencode` | OpenCode           | `opencode acp`          | `npm install -g @opencode/cli`                                  | `opencode auth login`       |
| `kimi`     | Kimi Code          | `kimi acp`              | `curl -fsSL https://code.kimi.com/kimi-code/install.sh \| bash` | `kimi`, then `/login`       |
| `custom`   | Custom agent       | what the user types     | —                                                               | —                           |

- **Custom agent:** the user types any command line (`qodercli --acp`,
  `codebuddy --acp`); it is split into words like a shell would (quotes, no
  expansion) and the first word is the program. One line under it says that the agent
  vendor's own terms apply to using it here.
- **Not listed:** Claude Code (until Anthropic gives written permission), Gemini CLI and
  Antigravity (Google's terms forbid it), Amp. A user may still type any command as a
  custom agent; the note applies.
- Install and login lines are commands only, never inside a translated string, each
  with Copy.

## Shape

```
panel (AcpSession) ── ACP JSON-RPC lines ── agent host ── stdio ── the user's agent
                                                  │                    │ MCP stdio
                                                  └ knows the connector └─ gladoffice mcp ─ live tools ─ endpoint ─ page
web:     page ─[hop D]─ content script ─ extension background ─[hop C, chunked]─ bridge-host (agent host)
desktop: page ─[Tauri IPC]─ the app (agent host, Rust)
```

The page holds the whole ACP client. The agent host only finds commands, starts and
stops processes and moves lines; it never parses ACP.

## Agent host messages (bridge protocol v1)

Seven message types join `@gladoffice/bridge-protocol` (`src/messages.ts`), validated
like the others. They go between a page and its agent host, never to socket clients
(hop B refuses them). `agent` is an id the page chooses (1 to 128 characters), unique
per page. Over hop C the extension stamps the tab's `pageId` on each one from a page and
routes the host's answers back by it.

| Type            | Direction   | Fields                                    | Meaning                                                                                                    |
| --------------- | ----------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `agent_probe`   | page → host | `id`, `commands` (1–16 program names)     | Look the programs up on `PATH`                                                                             |
| `agent_found`   | host → page | `id`, `found: [{ command, path }]`, `mcp` | `path` absolute or null; `mcp` whether the host can give the agent our MCP server                          |
| `agent_start`   | page → host | `agent`, `command`, `args` (≤ 64)         | Start the program (no shell)                                                                               |
| `agent_started` | host → page | `agent`, `cwd`, `mcp`                     | Running; `cwd` the folder it runs in; `mcp` the stdio MCP server entry, or null                            |
| `agent_line`    | both        | `agent`, `line`                           | One JSON-RPC message as its JSON text (no newline)                                                         |
| `agent_stop`    | page → host | `agent?`                                  | Stop that agent; without `agent` every agent of the page                                                   |
| `agent_exit`    | host → page | `agent`, `code`, `reason`                 | It ended: `exited` (`code` its exit code), `not-found`, `failed` (could not start), `stopped`, `too-large` |

- **Limits.** `command` 1 to 1,024 characters, each arg at most 4,096, a line at most
  16 MiB (a longer line from the agent stops it with `too-large`). At most four agents
  per page and sixteen per host; a fifth `agent_start` answers `agent_exit` `failed`.
- **Finding a program** (`agent_probe`, `agent_start`): an absolute path is taken as it
  is if it is an executable file; a bare name is looked up in the host's `PATH` (on
  Windows with `PATHEXT`); anything else (a relative path with a slash) is `not-found`.
  The host's own environment is passed on unchanged; the host adds nothing to it.
- **Working folder.** The agent runs in an `agent-work` folder of GladOffice's own
  settings (the CLI: its settings folder, `GLADOFFICE_CONFIG_DIR`, else
  `~/.config/gladoffice` and the macOS and Windows equivalents, as `config-dir.ts`
  says; the app: its app data folder), created user-only (mode 0700). The page sends it as
  `session/new`'s `cwd`. Document files never go there; the agent edits through MCP.
- **The MCP entry.** `mcp` is ACP's stdio entry
  `{ name: "gladoffice", command, args, env: [{ name, value }] }` with an absolute
  `command`. The web host names itself (the npm launcher or the packaged connector, as
  `mcp install` does) with `args: ["mcp"]`; the desktop app names the `gladoffice`
  program on its `PATH` (installed with `npx gladoffice setup`), or answers null.
  `env` pins the live tools to this page: `GLADOFFICE_LIVE_APP` (the endpoint's pid),
  `GLADOFFICE_LIVE_PAGE` (the tab's `pageId`; `main` on the desktop) and
  `GLADOFFICE_LIVE_CLIENT` (`AGENT_PANEL_CLIENT`, below). The CLI's live client reads them as
  the defaults of `--app`, `--page-id` and `hello.client.name`.
- **Stopping.** `agent_stop`, the page closing or reloading (the extension sends
  `agent_stop` without `agent` for a tab whose port went away; the desktop app stops all
  of them when the main window loads a page), and the host's own end (stdin closed,
  SIGTERM) stop the agent: its stdin is closed, then it is killed after two seconds
  (on Windows at once, with its process tree). When the desktop app quits there is no
  time for that: each agent gets SIGTERM (Windows: its tree killed) at once.
- **Hosts.** Web: `bridge-host` (`packages/cli/src/live/agents.ts`, called from
  `relay.ts`). Desktop: `apps/desktop/src-tauri/src/agents.rs` with the commands
  `agent_probe { commands }` → `{ found, mcp }`, `agent_start { command, args, channel }`
  → `{ agent, cwd, mcp }` (the app picks the agent id; `not-found` or `failed` as the
  error; its `agent_line` and `agent_exit` come back on the Tauri channel as the same
  JSON), `agent_send { agent, line }` and `agent_stop { agent }`, allowed for the main
  window only like every app command; the mobile app's commands answer that it has none. One
  page, so at most four agents.
- **The page side.** The `AgentHost` port (`@gladoffice/platform` types), chosen by
  `localAgentHost()` (`apps/web/src/agent-host-extension.ts`): in the desktop app's main
  window `@gladoffice/platform/tauri-agent-host` over its commands (not in the platform's
  main chunk, which every editor's first open loads); none in the mobile app; on the web the extension's over hop D
  (`apps/web/src/agent-host-extension.ts`, in the page bridge's chunk), present once the
  content script said `ext_ready`; a probe it does not answer in 3 s counts as no host.
  The startup listener hands it the `agent_*` envelopes without loading the bridge.
  `probe(commands)`, `start(command, args, onEvent)` → `{ cwd, mcp, send(line), stop() }`
  (the host picks the `agent` id). Without either, the settings say how to get one (below).

## The client (`packages/ai-web/src/acp-client.ts`)

Our own small JSON-RPC 2.0 client over lines (no SDK: a new runtime dependency is not
needed for about 300 lines). Protocol version 1.

1. `initialize { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false,
writeTextFile: false }, terminal: false }, clientInfo: { name: "GladOffice", version } }`.
   The agent's `authMethods` are kept.
2. `session/new { cwd, mcpServers: [mcp] }`. An answer with error code `-32000`
   (authentication required) calls `authenticate { methodId }` with the agent's first
   method that is not of type `terminal`, then `session/new` once more. If it still
   fails, the run ends with the problem `login` (below).
3. `session/prompt { sessionId, prompt: [{ type: "text", text }] }`; its answer's
   `stopReason` ends the run. `session/cancel` is a notification sent on Stop.
4. From the agent: `session/update` notifications and `session/request_permission`
   requests. Any other request is answered `-32601` (method not found); unknown
   notifications and update kinds are ignored.

- Ids are numbers; an answer for an unknown id is dropped; a line that is not JSON-RPC
  is dropped. A request has no time limit (a prompt runs as long as the agent works),
  except `initialize`, which gives up after 30 s (problem `start`).

## The session (`packages/ai-web/src/acp-session.ts`)

`createAcpSession(options)` returns an `AgentSession` ([ai-session-runtime.md](ai-session-runtime.md)),
so the same panel shows it. One agent process per session, started at its first Send and
kept for later Sends; New chat starts a new ACP session in the same process.

- **Prompt.** The first prompt of an ACP session starts with a short fixed preamble: the
  app, the tab's title, kind and id, and that it must edit only through the `gladoffice`
  MCP server's live tools (`live_connect`, then `live_tab_inspect` and
  `live_tab_execute` on that tab), never files on disk; then the user's standing
  instructions for the editor, then the user's text. Later prompts carry only the text.
  Attachments are not sent (the composer hides them for this provider).
- **Streaming.** `agent_message_chunk` text adds to `snapshot.text`;
  `agent_thought_chunk` sets `phase: 'thinking'` (its text is never shown);
  `tool_call` and `tool_call_update` become `snapshot.tools` entries (the title as the
  name, `rawInput` as the input, `completed` and `failed` as the execution, the text of
  its `content` blocks as the output). `plan`, mode and command updates are ignored.
- **Permission.** A `session/request_permission` sets `snapshot.confirm` (the tool call's
  title, no notice). Allow answers `selected` with the first `allow_once` option (else
  the first `allow_always`); Deny the first `reject_once` (else `reject_always`, else
  `cancelled`). Stop, deactivation or disposal answer a waiting one `cancelled`.
- **Ending a run.** `end_turn` finishes; `cancelled` is canceled; `max_tokens` and
  `max_turn_requests` finish with `incomplete`; `refusal` finishes with the note
  `failed` and problem `refused`. The agent exiting during a run is an error with problem
  `exited`.
- **Stop** sends `session/cancel`; the run ends when the prompt answers, or after five
  seconds the agent is stopped.
- **Runs and Undo.** `snapshot.runs` stays empty: the agent's edits are runs of the
  bridge session, undone with the editor's Undo (or `tab_undo_run` by the agent). No
  extra UI says so (minimal UI); `undo` answers `unsupported`.
  The session is marked `local`, so its run does not hold the tab: the workspace
  control refuses an outside client's edits while the in-app agent converses in a tab
  (`busy`), but not while a local agent does, since the agent edits through those very
  tools (`a local agent's own run does not hold its tab against the agent's live tools`,
  `apps/web/tests/control-host.test.ts`).
- **The approval prompt.** The agent host sets `GLADOFFICE_LIVE_CLIENT` to
  `AGENT_PANEL_CLIENT` ("GladOffice AI panel", `@gladoffice/bridge-protocol`). From the
  moment a session starts its agent, the page bridge welcomes that name without asking,
  for the tab: the user's Send is the approval. The header indicator shows it as for any
  outside client, with Disconnect.
- **Problems** (`AcpProblem`, one fixed English message each, localized in the panel):
  `no-host` (no extension or desktop app), `not-found` (the command is not on the
  `PATH`), `no-connector` (desktop without `gladoffice` on the `PATH`), `start` (it did
  not start or did not answer `initialize`), `login` (it needs a login it could not do
  itself; the message names the agent's login command when the list has one),
  `exited`, `refused`, `protocol` (an answer GladOffice cannot read). Agent error text
  is never shown. The snapshot and the failed note carry it as
  `acp: { problem, command? }` (`command`: the login steps), the panel's text from the
  settings dictionary (`acpProblem_*`) and the command after it, apart.
- **Shell.** `apps/web/src/workspace-agent.ts` creates this session instead of the
  provider one when the configuration's provider is `acp` (and the other kind again when
  it changes), with no attachment registry (so the composer offers none) and no Docs
  writer; the host is `panelAgentHost()` (`localAgentHost`, counted for the welcome). `createAcpSession` loads
  with the settings dialog's chunk (`@gladoffice/ai-web`).
- **Features that call a provider directly** (an editor tool's decisions, `decide`;
  the artboard's one-shot Ask AI and Describe a design; the Docs writer) have no
  provider endpoint with a local agent. Decisions answer nothing, as without a provider,
  so the agent's tool calls through `live_tab_execute` still run
  (`packages/artboard/src/agent/surface.ts`); the one-shot requests answer "Choose a
  supported AI provider" without sending anything. Whether those controls should hide
  for a local agent is an owner decision (TODO.md).

## Settings

The provider menu gets "Local agent (ACP)" (`provider: 'acp'`). With it chosen the
dialog shows, instead of model, key, Thinking and pictures:

- **Agent**: a menu of the list above.
- **Command** (Custom agent only): a text field and the risk note.
- **Status**: one line from a probe of the chosen command when the provider or agent
  changes and on Test: "Found: <path>", or "Not found on this computer. Install it:"
  with the install line and Copy, then the login line and Copy (a login of several steps,
  `copilot` then `/login`, shows them as one line; Copy copies the command). On the web without the
  extension: "Needs the GladOffice browser extension and connector" with a link to
  `https://gladoffice.com/connector` (new tab) and the setup command
  `npx gladoffice setup`; on the desktop without `gladoffice` on the `PATH`, the same
  setup command.
- Remember and Forget work as for other providers; the configuration is
  `{ provider: 'acp', agent, command?, apiKey: '', model: '', remember }`.
- In the mobile app the provider is not offered (no agent host).

No other UI is added.

## Acceptance (test names)

Protocol (`packages/bridge-protocol/tests/`):

- `bridge protocol accepts the agent host messages and refuses malformed ones`
- `agent lines over the native limit travel in chunks`

Web host (`packages/cli/tests/agent-host.test.ts`, with the fake agent
`e2e/fixtures/acp/fake-acp-agent.mjs`):

- `agent host finds programs on the path and answers null for missing ones`
- `agent host starts the program without a shell and relays lines both ways`
- `agent host answers not-found and failed and limits agents per page`
- `agent host stops an agent on agent_stop and every agent of a page without one`
- `agent host stops every agent when the browser goes away`
- `agent host gives the agent its MCP server pinned to the page`
- `bridge host refuses agent messages from socket clients`
- `live client takes the app, page and client name from the environment`

Extension (`apps/extension/tests/`):

- `extension routes agent messages between a tab and the host by page`
- `extension stops a tab's agents when its port goes away`

Desktop (`cargo test` in `apps/desktop/src-tauri`):

- `agent_programs_are_found_on_the_path_or_by_absolute_path`
- `an_agent_runs_without_a_shell_and_relays_lines_both_ways`
- `agents_stop_on_request_and_when_the_page_reloads`
- `every_app_command_is_allowed_only_for_the_main_windows_own_content` (extended)

Client and session (`packages/ai-web/tests/acp-*.test.ts`):

- `acp client initializes, opens a session with our MCP server and prompts`
- `acp client authenticates with the agent's own method when the session needs it`
- `acp client answers unknown agent requests with method not found`
- `acp session streams text and tool calls into the snapshot`
- `acp session asks the panel for permission and answers allow and deny`
- `acp session stop cancels the prompt and answers a waiting permission cancelled`
- `acp session reports a missing command, a failed login and an agent that exits`
- `acp session starts the agent only on Send and stops it on dispose`
- `acp session never shows the agent's stderr or error text`
- `the agent list has the default agents and no listing of excluded ones`

Settings (`packages/ai-web/tests/acp-settings.test.ts`):

- `local agent settings hide model and key and probe the chosen command`
- `a missing command shows its install and login lines`
- `the web without the extension links the connector page in a new tab`
- `a custom agent shows the vendor terms note`

E2E (`e2e/web/acp-agent.spec.ts`, Chromium, the unpacked extension with the profile's
native host running the checkout's `bridge-host` and the fake agent as a custom agent):

- `the AI panel runs a local agent through the extension and the agent edits the document`
- `the panel asks for the agent's permission and the user's Deny reaches the agent`

Manual (release check): Codex through `codex-acp` and OpenCode through `opencode acp`, on
the web and in the desktop app, with a real login.
