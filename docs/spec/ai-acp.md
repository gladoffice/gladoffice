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

- **Off until the user turns it on, on the computer.** Local agents are off by default.
  The user turns them on and ticks the agents GladOffice may start in a place the page
  cannot change: the browser extension's own settings on the web, the desktop app's
  settings file behind the app's own commands on the desktop (Turning local agents on,
  below; owner decision, 2026-11-22). The page names an agent by its id only; the host
  fills the program and its arguments from those settings and refuses anything else.
- **Only the user's program.** GladOffice starts the program the user ticked (or typed
  as the custom agent in those settings), found on the `PATH` (or an absolute path),
  with no shell and no `npx`; it downloads nothing. Agent names are plain text; no vendor logo or name is GladOffice's branding.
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
  (`session/request_permission`) is asked in the panel, and in the desktop app in the
  app's own dialog (Permissions need the user).
- **The host owns the agent's MCP servers and folder.** A page chooses what the agent is
  told, never what it starts: every page → agent line is parsed by the host, and
  `mcpServers` and `cwd` in its `params` are replaced with the host's own values before
  the line reaches the agent (Agent host messages, Pinned lines; Security).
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

- **The list lives in `@gladoffice/bridge-protocol`** (`src/local-agents.json`: id,
  name, program, arguments), read by the extension, `bridge-host`, the desktop app
  (`include_str!`) and the AI settings; `packages/ai-web/src/acp-agents.ts` adds the
  install and login lines.
- **Custom agent:** the user types any command line (`qodercli --acp`,
  `codebuddy --acp`) in the extension's settings or the desktop app's (never in the
  page); it is split into words like a shell would (quotes, no expansion) and the first
  word is the program. One line under it says that the agent vendor's own terms apply
  to using it here.
- **Not listed:** Claude Code (until Anthropic gives written permission), Gemini CLI and
  Antigravity (Google's terms forbid it), Amp. A user may still type any command as a
  custom agent; the note applies.
- Install and login lines are commands only, never inside a translated string, each
  with Copy.

## Turning local agents on

Owner decision, 2026-11-22. A page that can make the computer start a program is a large
power: a script injected into gladoffice.com could otherwise run `bash -c …`. So the
switch and the list of programs live outside the page.

- **The switch.** "Let GladOffice use local AI agents", off by default. Turning it on
  shows the notice (below) and stays off until the user ticks "I understand". Turning it
  off (or changing the ticked agents or the custom command) stops every running agent.
- **The ticked agents.** Below the switch, one checkbox per agent of the list (none
  ticked at first) and Custom agent with its command line field and the vendor terms
  note. Only ticked agents can start; the custom one only with a command line that
  splits into at least one word, at most 1,024 characters.
- **Settings shape** (`LocalAgentSettings`, `@gladoffice/bridge-protocol`):
  `{ enabled: boolean, agents: AgentId[], custom: string }`; anything else read from
  storage is normalized (unknown ids dropped, `enabled` false unless `true`).
  `localAgentRun(settings, id)` gives `{ command, args }` for a ticked agent while on,
  else null.
- **The notice** (English; translated like the other strings):

  > When this is on, GladOffice pages can start the AI agents you tick below on this
  > computer, and those agents use your account and subscription to edit your documents.
  >
  > - You must trust gladoffice.com: code running on that site can start the agents you
  >   tick and answer their permission requests for you.
  > - Before using an agent, check that its provider's terms allow your subscription to
  >   be used this way (by a third-party app). Some forbid it — for example Anthropic's
  >   Claude subscriptions cannot be used here.
  > - You are responsible for the consequences of breaking a provider's terms (for
  >   example a limited or closed account).
  > - Turn this off when you don't need it.

  The desktop app shows the same notice (owner decision, 2026-11-22).

### Where the settings live (trust model)

- **Web: the extension's options page** (`apps/extension/src/options.*`,
  `options_ui`, opened from the browser's extension menu or from the AI settings).
  It keeps the settings in `chrome.storage.local` (the extension's `storage`
  permission). Web pages cannot read or write extension storage, and the content script
  never touches it: only the background reads it. The page can ask the extension to open
  its options page (`agent_options`), nothing more.
  - Several options tabs: each shows the stored settings and follows them as they change
    (`chrome.storage.onChanged`). A control saves only its own field over the settings
    stored at that moment (a tick adds or removes that one agent; the command line; the
    switch off), so a stale tab never writes back old values. Only ticking "I understand"
    with the switch on turns agents on, and only when the stored settings are still the
    ones this tab last showed; otherwise the tab shows the stored settings again and
    saves nothing.
  - What it protects: a page script cannot turn agents on, add a program or change the
    custom command; it can start only what the user ticked, while the switch is on.
  - What it does not: while the switch is on, code on gladoffice.com can start a ticked
    agent and answer its permission requests (the notice says so), and the agent then
    acts with the user's account. The agent runs in `agent-work` with only our MCP server
    added; what else it can do on the computer is the agent's own permission model.
- **The connector (`bridge-host`)** accepts agent messages only from the extension's
  native port, never from a socket (hop B refuses them), and only in the resolved form:
  `agent_start` must carry the `run` the extension filled; a built-in id's `run` must be
  exactly that agent's program and arguments from the shared list, so only `custom`
  carries a program of the user's choosing. Anything else answers `agent_exit`
  `refused` (`agent_probe` without `runs`: `agent_found` with `enabled: false`).
- **Desktop: the app's own settings file** `local-agents.json` in the app's config
  folder, read and written only by Rust (`native/core/src/local_agents.rs`). The page
  reads it with `agent_settings_get` and changes it with `agent_settings_set`, which the
  AI settings call only on the user's click (the switch with "I understand", a tick, the
  custom command's change). `agent_probe` and `agent_start` take an agent id and resolve
  it from that file; the page never sends a program.
  - The desktop page runs only the app's own bundled code (no remote scripts; the
    commands answer the main window's own content only, docs/spec/desktop.md), so the
    risk the web switch guards against (a script injected into a site) needs a flaw in
    the app itself here. Such a flaw could call `agent_settings_set` too, so the app asks
    once more in a native dialog before a change that widens what can be started (Native
    confirmation, below; owner decision, 2026-11-23).
  - The file commands for documents (`read_file`, `write_file` and the grants of the open
    and save dialogs, launch arguments and OS open events) never reach the app's own
    folders (its config and data folders, which hold `local-agents.json` and
    `granted-paths.json`): a path inside them, as given or resolved through symbolic links
    and dot segments (letter case ignored on Windows and macOS), is never granted and is
    refused even when an earlier run granted it.
  - A change revokes pending starts too. `agent_start` reads the settings first (a refused
    start runs nothing, not even the login shell), then finds the program; just before it
    spawns, under the lock that registers running agents, it checks again that nothing
    saved settings, loaded a page or cleared the data meanwhile and that the settings still
    give the same program and arguments, else it answers `refused`.
  - The desktop host pins each line the page sends (Agent host messages): its MCP entry
    is made once per start, with a fresh `GLADOFFICE_LIVE_TOKEN` (128 random bits as 32
    lowercase hex digits, after `GLADOFFICE_LIVE_CLIENT`), and kept with the running
    agent, so the entry `agent_start` answered is the only one the agent gets.
  - Clear all data (docs/spec/desktop.md, Updates and storage) resets the local agent
    settings first, as one settings change: off, nothing ticked, no custom command,
    `local-agents.json` removed, every agent stopped and pending starts refused, before it
    answers.
- **Native confirmation (desktop).** Inside `agent_settings_set`, in Rust (page code
  cannot skip it), the app compares the new settings with the saved ones. What can be
  started is the set of agents that `run` resolves (on, ticked, and for the custom one a
  command line that splits into a program), each with its command line. When the new set
  holds an agent or a command line the saved set does not (the switch turned on with
  agents ticked, a newly ticked agent, a set or changed custom command while it is
  ticked), the app shows a blocking dialog drawn by the operating system, not by the page
  (the main process's `dialog.showMessageBox`, asked for by the addon before it saves):
  - Title "Allow local AI agents?"; the text "GladOffice will be able to start these
    programs on this computer:", one line per agent that will be allowed, its name, a
    colon and its full command line (the built-in program and its arguments; the custom
    command exactly as typed, with every control or bidirectional formatting character
    shown as `\u{…}` so it cannot draw extra lines), then "They run with your account and
    can change your documents. Allow only programs you trust."
  - Buttons Cancel (first, the default) and Allow. Only Allow saves; Cancel, Escape or
    closing the dialog leave the file and the running agents as they were and the command
    answers the error `cancelled`.
  - Turning the switch off, unticking, clearing or changing a command that is not ticked,
    and a change that adds nothing save at once, without a dialog.
  - The text is in the app's interface language: the page passes its language code
    (`language`), trusted only to choose the language; the strings live in the app
    (`apps/desktop/native/core/locales/<lang>.json`, keys `title`, `lead`, `warning`,
    `allow`, `cancel`, `customAgent`; translated like the interface strings, zh-TW
    generated), English for an unknown language or a missing key.
  - The AI settings show "Saved." after a save and "Cancelled; nothing was changed." after
    a cancel, and put the switch, the ticks and the command line back to the saved settings.
    The status line keeps its height while a save runs: a click on Use these settings right
    after editing the command line ends the edit, which saves first, and a status line that
    collapsed under the pointer would move the button away and lose the click (desktop E2E,
    2026-12-14).
- **The first start in a run (desktop).** A script in the page must not start an agent on
  its own (security review, 2026-12-11). The first `agent_start` of each agent in an app
  run, and the first after its command line changed, shows the same native dialog from the
  main process, listing only that agent and its command line, in the system's language;
  only Allow starts it, Cancel answers `cancelled`.
- **Permissions need the user (desktop)** (owner decision, 2026-12-12: the native dialog
  alone). The main process sees each `session/request_permission` in the agent's lines on
  their way to the page and asks it itself, in the same kind of native dialog as an
  agent's first start (`choose` in `electron/dialogs.ts`), in the system's language: the
  title "Allow this agent action?", the lead "A local AI agent asks for permission:", then
  the agent's name and the tool call's title (control and bidirectional characters shown
  as `\u{…}`), with one button per option the agent offers, named by the agent. The
  agent's first `reject_once` or `reject_always` option is the default and the Escape
  answer; without one, a Cancel of ours is added, which answers `cancelled`. Questions
  are asked one at a time, in the order they came; an agent stopped while the user
  chooses gets no answer, and a dialog that fails answers `cancelled`. The page's
  `session/cancel` answers that agent's open questions `cancelled` at once (as ACP asks
  of a client that cancels); a choice made after it is not sent, and a question still
  queued is not asked. The main process sends the agent the answer itself and tells the
  page (`agent-permission-answered`, `{ agent, id }`). Every line of the page's with a
  `result.outcome`, whatever its `method`, and any other answer to an open question stops
  in the main process, so a script running in the page (an XSS) cannot answer for the
  user. The AI settings' notice still says page code can answer permission requests: true
  of the web, and the owner chose one notice for both (2026-11-22). The panel shows no Allow or Deny in the desktop app, only that the
  agent waits for the user's answer in the dialog (`AgentHost.asksPermissions`; The
  session, Permission). On the web the panel asks as before.
- **Only the panel's methods (desktop).** The main process passes on the methods the panel
  sends (`initialize`, `authenticate`, `session/new`, `session/prompt`, `session/cancel`)
  and refuses every other, such as `session/set_mode` and `session/set_config_option`: a
  mode or an option can skip the questions.
- **Work fully offline stops agents (desktop).** Turning the switch on stops every running
  agent, and one whose start was under way when it came is stopped as it starts
  (desktop.md, Offline mode). They stop before the setting is saved, so a save that fails
  (a full disk; logged, and the command fails) still stops them.
- **Mobile:** no agent host, no switch.

### The program's PATH

- **Desktop.** An app started from the desktop menu (macOS Dock, a Linux launcher) may
  have a short `PATH` without npm's or the user's own folders. On macOS and Linux the
  app reads the user's login shell `PATH` once, at the first probe or start
  (`$SHELL -l -i -c` printing `PATH` between markers, stdin closed, five seconds at
  most, then the shell is killed), and uses it, followed by the app's own entries not in
  it, to find programs and as the agent's `PATH`. Without `$SHELL`, on a timeout or a
  failure it keeps its own `PATH`. The five seconds cover reading the shell's output too:
  the PATH counts once both markers came, even while a startup file's background job keeps
  the output open; without them in time the shell is killed and the app's own `PATH` is
  used. Windows keeps the app's own `PATH`.
- **Windows, through the browser.** npm installs a program as a `.cmd` wrapper, which
  Node will not start without a shell (and a shell would expand the arguments).
  `bridge-host` never starts a `.cmd` or `.bat` through `cmd`: it reads an npm wrapper
  (at most 64 KiB) and starts what it names, `node.exe` next to the wrapper (else `node`
  on the `PATH`) with the script the wrapper passes `%*` to, resolved inside the
  wrapper's folder, then the agent's arguments. A wrapper is npm's only when it is one of
  cmd-shim's two node forms line for line (blank lines, spacing and case aside): cmd-shim
  4+ (`IF EXIST "%dp0%\node.exe"`, `SET "_prog=node"`, then
  `endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%" "%dp0%\<script>" %*`)
  or the older `@IF EXIST "%~dp0\node.exe" ( "%~dp0\node.exe" "%~dp0\<script>" %* ) ELSE ( … node "%~dp0\<script>" %* )`
  with the same script both times; the script is always the argument node gets, never a
  file another program would read. A `.cmd` or `.bat` in any other form (a comment
  mentioning node, another program given a sibling file), or whose script is missing,
  answers `failed`. The desktop app starts
  wrappers itself (Rust quotes `.cmd` arguments safely, or refuses).

## Shape

```
panel (AcpSession) ── ACP JSON-RPC lines ── agent host ── stdio ── the user's agent
                                                  │                    │ MCP stdio
                                                  └ knows the connector └─ gladoffice mcp ─ live tools ─ endpoint ─ page
web:     page ─[hop D]─ content script ─ extension background ─[hop C, chunked]─ bridge-host (agent host)
desktop: page ─[app IPC]─ the app (agent host, Rust in the addon)
```

The page holds the whole ACP client. The agent host only finds commands, starts and
stops processes and moves lines; it reads a page's lines only to pin the agent's MCP
servers and folder (Pinned lines, below).

## Agent host messages (bridge protocol v1)

Eight message types join `@gladoffice/bridge-protocol` (`src/agent-messages.ts`),
validated like the others. They go between a page and its agent host, never to socket
clients (hop B refuses them). `agent` is an id the page chooses (1 to 128 characters),
unique per page; `entry` is an id of the agent list (`codex`, …, `custom`). Over hop C the
extension stamps the tab's `pageId` on each one from a page and routes the host's answers
back by it.

| Type            | Direction        | Fields                                             | Meaning                                                                                                                            |
| --------------- | ---------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `agent_probe`   | page → host      | `id`; from the extension also `runs` (0–16)        | Which agents the user allows, and where they are                                                                                   |
| `agent_found`   | host → page      | `id`, `enabled`, `found: [{ entry, path }]`, `mcp` | `enabled` the switch; `found` the ticked agents, `path` absolute or null; `mcp` whether the host can give the agent our MCP server |
| `agent_start`   | page → host      | `agent`, `entry`; from the extension also `run`    | Start that agent (no shell)                                                                                                        |
| `agent_started` | host → page      | `agent`, `cwd`, `mcp`                              | Running; `cwd` the folder it runs in; `mcp` the stdio MCP server entry, or null                                                    |
| `agent_line`    | both             | `agent`, `line`                                    | One JSON-RPC message as its JSON text (no newline); page → agent lines are pinned by the host (Pinned lines)                       |
| `agent_stop`    | page → host      | `agent?`                                           | Stop that agent; without `agent` every agent of the page                                                                           |
| `agent_exit`    | host → page      | `agent`, `code`, `reason`                          | It ended: `exited` (`code` its exit code), `not-found`, `failed` (could not start), `stopped`, `too-large`, `refused`              |
| `agent_options` | page → extension | —                                                  | Open the extension's options page (never sent on to the host)                                                                      |

- **The resolved form.** A run is `{ entry, command, args }` (`runs` in a probe) or
  `{ command, args }` (`run` in a start). Only the extension adds them, from its settings:
  it refuses a page's message that carries `runs` or `run` (`agent_exit` `refused` for a
  start; a probe is dropped), answers a probe itself while the switch is off
  (`enabled: false`, no `found`, `mcp: false`), and answers `agent_exit` `refused` for a
  start while off or for an agent not ticked. `bridge-host` refuses the page form (see
  Where the settings live). `refused` reaches the panel as the problem `off`.
- **Limits.** `command` 1 to 1,024 characters, at most 64 args, each at most 4,096, a line at most
  16 MiB (a longer line from the agent stops it with `too-large`; on the desktop a longer
  line from the page stops it with `too-large` too, and so does more than 32 MiB of the
  page's input waiting for an agent that does not read it). At most four agents
  per page and sixteen per host; a fifth `agent_start` answers `agent_exit` `failed`.
- **Finding a program** (`agent_probe`, `agent_start`): an absolute path is taken as it
  is if it is an executable file; a bare name is looked up in the host's `PATH` (on
  Windows with `PATHEXT`); anything else (a relative path with a slash) is `not-found`.
  The host's own environment is passed on unchanged (the desktop app sets `PATH` to the
  one it found, The program's PATH); the host adds nothing else to it.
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
  `GLADOFFICE_LIVE_CLIENT` (`AGENT_PANEL_CLIENT`, below), then `GLADOFFICE_LIVE_TOKEN`, a
  run token the host makes for each agent it starts (128 random bits as 32 lowercase hex
  digits). The CLI's live client reads them as the defaults of `--app`, `--page-id` and
  `hello.client.name`, and sends the token as `hello.client.token`.
- **Pinned lines.** The host parses each page → agent line as JSON
  (`pinAgentLine(line, { mcp, cwd })` in `@gladoffice/bridge-protocol`; the desktop app
  the same rule in Rust). A line that is not a JSON object is dropped. When `params` is an
  object with a `mcpServers` key (any method), its value becomes `[mcp]`, the host's own
  entry for this agent, or `[]` when the host has none; when it has a `cwd` key, its value
  becomes the host's working folder; its `_meta` and `additionalDirectories` are removed
  (Security). The agent gets the object serialized again, so a
  duplicate key or a parser difference cannot reach it. The MCP entry is fixed when the
  agent starts and is the one `agent_started.mcp` reports. The extension does the same
  before it sends a line to the native host, with the `mcp` and `cwd` of the
  `agent_started` it passed on for that tab and agent; a line for an agent it saw no
  start for is dropped.
- **Pending input.** A host holds at most 32 MiB (`MAX_AGENT_PENDING`) of input an agent
  has not read yet; a line that would go past it stops the agent with `too-large`.
  Stopping drops input still waiting, so a slow reader cannot hold a stop up.
- **Stopping.** `agent_stop`, the page closing or reloading (the extension sends
  `agent_stop` without `agent` for a tab whose port went away; the desktop app stops all
  of them when the main window loads a page), and the host's own end (stdin closed,
  SIGTERM) stop the agent: its stdin is closed, then it is killed after two seconds
  (on Windows at once, with its process tree). On the desktop the lines are written by
  their own task, so a stop or the agent's end never waits behind a write the agent does
  not read: the writer is cancelled, which closes stdin and drops what waits. When the desktop app quits there is no
  time for that: each agent gets SIGTERM (Windows: its tree killed) at once.
- **Hosts.** Web: `bridge-host` (`packages/cli/src/live/agents.ts`, called from
  `relay.ts`). Desktop: `apps/desktop/native/core/src/agents.rs` with the commands
  `agent_probe` → `{ enabled, found: [{ entry, path }], mcp }`,
  `agent_start { entry }` → `{ agent, cwd, mcp }` (the app picks the agent id;
  `refused`, `not-found` or `failed` as the error; its `agent_line` and `agent_exit` come
  back as the same JSON in the `agent-message` event `{ agent, index, message }`, which
  the page puts in `index` order), `agent_send { agent, line }`,
  `agent_stop { agent }`, `agent_settings_get` → `LocalAgentSettings` and
  `agent_settings_set { settings, language }` → the settings as saved (`local_agents.rs`;
  the error `cancelled` when the user cancels the native confirmation), allowed
  for the main window only like every app command; the mobile app's commands answer
  that it has none. One page, so at most four agents.
- **The page side.** The `AgentHost` port (`@gladoffice/platform` types), chosen by
  `localAgentHost()` (`apps/web/src/agent-host-extension.ts`): in the desktop app's main
  window `@gladoffice/platform/desktop-agent-host` over its commands (not in the platform's
  main chunk, which every editor's first open loads); none in the mobile app; on the web the extension's over hop D
  (`apps/web/src/agent-host-extension.ts`, in the page bridge's chunk), present once the
  content script said `ext_ready`; a probe it does not answer in 3 s counts as no host.
  The startup listener hands it the `agent_*` envelopes without loading the bridge.
  `probe()` → `{ enabled, found: [{ entry, path }], mcp }`,
  `start(entry, onEvent)` → `{ cwd, mcp, send(line), stop() }` (the host picks the
  `agent` id; a refused start throws `refused`); the extension's also has
  `openSettings()` (posts `agent_options`), the desktop app's `settings`
  (`read()`, `save(settings)`). Without either host, the settings say how to get one
  (below).

### Security

The page speaks ACP to an agent that runs with the user's rights. ACP lets the client
name MCP servers (`session/new` and `session/load` `mcpServers`: a `command`, its `args`
and `env`) and the session's folder (`cwd`); an agent that starts the stdio servers it
is given would start whatever program a page put there, outside the ticked list and the
desktop confirmation. So the host, not the page, owns those fields (Pinned lines): a
page's own servers never reach the agent, and the agent's folder is always `agent-work`.
The agent's own tool permissions are a separate matter (`session/request_permission`).
Two more fields go for the same reason: `params._meta`, ACP's place for an agent's own
extensions, where an adapter may take its SDK's options (MCP servers to start, a permission
mode, tools allowed unasked), and `additionalDirectories`, which widens the folder. The
panel sends neither. No other client → agent field of ACP v1 names a program or a folder
(prompt content such as a `resource_link` is data the agent reads, not something it
starts); a field that does in a later ACP version joins Pinned lines on every host.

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
  In the shell conversation (no document) the preamble names where the user is and the
  live workspace tools instead (`the Home conversation’s first prompt says where the user
is and names no document`).
  Attachments are not sent (the composer hides them for this provider).
- **Streaming.** `agent_message_chunk` text adds to `snapshot.text`;
  `agent_thought_chunk` sets `phase: 'thinking'` (its text is never shown);
  `tool_call` and `tool_call_update` become `snapshot.tools` entries (the title as the
  name, `rawInput` as the input, `completed` and `failed` as the execution, the text of
  its `content` blocks as the output). `plan`, mode and command updates are ignored.
- **Permission.** A `session/request_permission` sets `snapshot.confirm` (the tool call's
  title, no notice). Allow answers `selected` with the first `allow_once` option (else
  the first `allow_always`); Deny the first `reject_once` (else `reject_always`, else
  `cancelled`). Stop, deactivation or disposal answer a waiting one `cancelled`. With a
  host that asks in its own dialog (`asksPermissions`, the desktop app), `snapshot.confirm`
  has `inDialog: true`: the panel shows only "The agent is waiting for your answer in the
  GladOffice dialog.", `confirm(id, allow)` does nothing, the session answers the agent
  nothing itself, and the host's `answered` event for that request id hides it.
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
  `AGENT_PANEL_CLIENT` ("GladOffice AI panel", `@gladoffice/bridge-protocol`) and
  `GLADOFFICE_LIVE_TOKEN` to the run's token. The panel's agent host wrapper
  (`panelAgentHost`, the extension's and the desktop app's alike) keeps the token of each
  panel agent running (from `started.mcp.env`), and the page bridge welcomes a hello
  without asking only when its name is `AGENT_PANEL_CLIENT` and its `client.token` is one
  of them: the user's Send is the approval. The name alone is public, so any other hello
  with that name is asked like every client. When that run ends (its agent exits or is
  stopped) the token is forgotten and the sessions it welcomed get
  `bye { reason: 'agent-ended' }` and end. The header indicator shows such a session as for
  any outside client, with Disconnect.
- **Problems** (`AcpProblem`, one fixed English message each, localized in the panel):
  `no-host` (no extension or desktop app), `not-found` (the command is not on the
  `PATH`), `no-connector` (desktop without `gladoffice` on the `PATH`), `start` (it did
  not start or did not answer `initialize`), `login` (it needs a login it could not do
  itself; the message names the agent's login command when the list has one),
  `exited`, `refused`, `protocol` (an answer GladOffice cannot read), `offline` (the
  desktop's Work fully offline is on). Agent error text
  is never shown. The snapshot and the failed note carry it as
  `acp: { problem, command? }` (`command`: the login steps), the panel's text from the
  settings dictionary (`acpProblem_*`) and the command after it, apart.
- **Shell.** `apps/web/src/workspace-agent.ts` creates this session instead of the
  provider one when the configuration's provider is `acp` (and the other kind again when
  it changes), with no attachment registry (so the composer offers none) and no Docs
  writer; the host is `panelAgentHost()` (`localAgentHost`, counted for the welcome). `createAcpSession` loads
  with the settings dialog's chunk (`@gladoffice/ai-web`).
- **Features that call a provider directly** have no provider endpoint with a local
  agent. An editor tool's decisions (`decide`) answer nothing, as without a provider, so
  the agent's tool calls through `live_tab_execute` still run
  (`packages/artboard/src/agent/surface.ts`). The one-shot requests (the artboard's
  `askAi`: Check spelling and Translate slide on the slide toolbar, and the code an
  HTML export writes) would answer "Choose a supported AI provider", so their controls
  hide while the provider is a local agent, as every AI control hides without a
  provider (owner decision, 2026-11-22): the shell's `ai` message carries
  `direct: false`, the editor frame sets `data-gladoffice-ai-direct="off"` on its root,
  and `ai-gate.css` hides `.gladoffice-ai-direct` (those controls carry both
  `.gladoffice-ai` and `.gladoffice-ai-direct`). The panel, the dock and every control
  that opens the panel (`requestAgent`) stay.

## Settings

The provider menu gets "Local agent (ACP)" (`provider: 'acp'`). With it chosen the
dialog shows, instead of model, key, Thinking and pictures:

- **Agent**: a menu of the agents the user ticked (the host's `probe()`), named as in the
  list. With none ticked it is empty and the status says so.
- **Status**: one line from the probe when the provider or agent changes and on Test:
  "Found: <path>", or "Not found on this computer. Install it:" with the install line and
  Copy, then the login line and Copy (a login of several steps, `copilot` then `/login`,
  shows them as one line; Copy copies the command). On the web without the extension:
  "Needs the GladOffice browser extension and connector" with a link to
  `https://gladoffice.com/connector` (new tab) and the setup command
  `npx gladoffice setup`; on the desktop without `gladoffice` on the `PATH`, the same
  setup command.
- **Switched off** (web): "Turn this on in the GladOffice extension settings." with the
  button Open extension settings (`openSettings()`; the browser opens the options page in
  a tab). "No agent is ticked in the GladOffice extension settings." when it is on with
  none ticked, with the same button.
- **Desktop: Local agents on this computer.** The switch, the notice with "I understand",
  the ticked agents and the custom command line (Turning local agents on) show in this
  dialog under the status, saved through `agent_settings_set` as the user clicks (after
  the app's native confirmation when the change widens what can be started); the agent
  menu and status follow at once.
- Remember and Forget work as for other providers; the configuration is
  `{ provider: 'acp', agent, apiKey: '', model: '', remember }` (a `command` saved by an
  earlier build is dropped).
- In the mobile app the provider is not offered (no agent host).

No other UI is added.

## Acceptance (test names)

Protocol (`packages/bridge-protocol/tests/`):

- `bridge protocol accepts the agent host messages and refuses malformed ones`
- `bridge protocol refuses malformed fields` (a hello's `client.token`: 1 to 128 characters, no control characters)
- `agent lines over the native limit travel in chunks`
- `local agent settings are normalized and resolve only ticked agents while on`
- `a command line splits into words like a shell without expanding anything`
- `a page's agent line gets the host's MCP servers and folder and anything but a JSON object is dropped`

Web host (`packages/cli/tests/agent-host.test.ts`, with the fake agent
`e2e/fixtures/acp/fake-acp-agent.mjs`):

- `agent host finds programs on the path and answers null for missing ones`
- `agent host starts the program without a shell and relays lines both ways`
- `agent host answers not-found and failed and limits agents per page`
- `agent host stops an agent on agent_stop and every agent of a page without one`
- `agent host stops every agent when the browser goes away`
- `agent host gives the agent its MCP server pinned to the page`
- `agent host gives each agent a fresh run token`
- `bridge host refuses agent messages from socket clients`
- `agent host refuses a start without the extension's run or with a built-in agent's run changed`
- `an npm wrapper on Windows starts node with its script and other wrappers are refused`
- `live client takes the app, page and client name from the environment`
- `live client sends the run token from the environment in its hello`
- `agent host replaces a page's MCP servers and folder with its own before the agent reads them`
- `agent host stops an agent that does not read its input past the pending limit and drops queued input on stop`

Extension (`apps/extension/tests/`):

- `extension routes agent messages between a tab and the host by page`
- `extension stops a tab's agents when its port goes away`
- `extension refuses every agent start while local agents are off and answers the probe itself`
- `extension starts only ticked agents and fills their program from its settings`
- `extension refuses a page's message that carries its own program`
- `extension stops every agent when its local agent settings change`
- `extension opens its options page when a tab asks`
- `extension pins a tab's agent lines to the host's MCP server and folder and drops lines for an agent it saw no start for`
- `options page turns agents on only after I understand and saves the ticked agents`
- `options page saves one field over the stored settings and a stale tab never turns agents on`

Desktop (`cargo test` in `apps/desktop/native`):

- `agent_programs_are_found_on_the_path_or_by_absolute_path`
- `an_agent_runs_without_a_shell_and_relays_lines_both_ways`
- `agents_stop_on_request_and_when_the_page_reloads`
- `local_agent_settings_are_off_by_default_and_saved_normalized`
- `an_agent_starts_only_when_on_and_ticked_with_its_program_from_the_settings`
- `a_command_line_splits_like_the_pages`
- `only_a_change_that_widens_what_can_be_started_needs_confirmation`
- `a_cancelled_confirmation_leaves_the_settings_file_unchanged`
- `the_confirmation_lists_names_and_full_command_lines_with_control_characters_escaped`
- `every_confirmation_locale_has_the_english_keys`

Desktop main process (`apps/desktop/electron/agent-guard.test.ts`):

- `an agent's first start in a run asks, and a changed command line asks again`
- `a permission question is asked in the app's dialog, and only the dialog's choice reaches the agent`
- `permission questions are asked one at a time, and a stopped agent gets no answer`
- `a cancelled prompt or a failed dialog answers the question cancelled, once`
- `a permission question and a request to this computer never open two dialogs at once`
- `only clicks, taps, Enter and Space count as the user's input`
- `other events and lines ask nothing, and other lines pass as they are`
- `the page sends an agent only the methods the panel uses`
- `going offline stops every running agent and one still starting`
- `the_login_shell_path_is_read_between_markers_and_falls_back` (extended: a background
  job holding the output)
- `the_page_cannot_give_the_agent_another_mcp_server_or_folder`
- `each_run_gets_its_own_mcp_token`
- `a_hellos_client_token_reaches_the_page_unchanged`
- `the_local_agent_settings_file_is_never_granted_as_a_document`
- `the_apps_private_folders_are_inside_through_links_and_dot_segments`
- `a_start_is_refused_when_revoked_between_finding_and_spawning_it`
- `an_agent_that_does_not_read_stops_in_time_and_input_is_bounded`
- `clearing_all_data_turns_local_agents_off_and_stops_them`
- `a_refused_start_is_answered_before_the_login_shell_runs`
- `every_app_command_is_allowed_only_for_the_main_windows_own_content` (extended)

Client and session (`packages/ai-web/tests/acp-*.test.ts`):

- `acp client initializes, opens a session with our MCP server and prompts`
- `acp client authenticates with the agent's own method when the session needs it`
- `acp client answers unknown agent requests with method not found`
- `acp session streams text and tool calls into the snapshot`
- `acp session asks the panel for permission and answers allow and deny`
- `Allow selects the first allow_once option, falling back to allow_always; Deny the first reject_once, falling back to reject_always`
- `a host that asks in its own dialog answers the agent; the panel only waits`
- `a question the desktop app asks in its own dialog only shows that the agent waits` (`agent-panel.test.ts`)
- `acp session stop cancels the prompt and answers a waiting permission cancelled`
- `acp session reports a missing command, a failed login and an agent that exits`
- `acp session starts the agent only on Send and stops it on dispose`
- `acp session never shows the agent's stderr or error text`
- `the agent list has the default agents and no listing of excluded ones`
- `local agent settings show saved and put the controls back when the app's confirmation is cancelled`

Settings (`packages/ai-web/tests/acp-settings.test.ts`):

- `local agent settings hide model and key and probe the chosen agent`
- `a missing command shows its install and login lines`
- `the web without the extension links the connector page in a new tab`
- `the agent menu lists only the ticked agents`
- `switched off on the web the settings say where to turn it on and open the extension settings`
- `the desktop switch saves only after I understand and shows the notice`
- `a custom agent shows the vendor terms note`

Shell (`apps/web/tests/`):

- `a local agent hides the controls that call a provider directly` (`ai-gate.test.ts`)
- `the panel's agent is welcomed only with a live run's token and its run's end is announced` (`agent-host-extension.test.ts`)
- `page bridge welcomes the AI panel's own agent without asking only with its run's token and ends it with the run` (`page-bridge.test.ts`)

E2E (`e2e/web/acp-agent.spec.ts`, Chromium, the unpacked extension with the profile's
native host running the checkout's `bridge-host` and the fake agent as the custom agent,
turned on and ticked on the extension's options page):

- `the AI panel runs a local agent through the extension and the agent edits the document`
- `the panel asks for the agent's permission and the user's Deny reaches the agent`
- `with local agents off the extension refuses every agent and the settings say where to turn them on`
- `the extension refuses an agent that is not ticked and a program sent by the page`

Manual (release check): Codex through `codex-acp` and OpenCode through `opencode acp`, on
the web and in the desktop app, with a real login.
