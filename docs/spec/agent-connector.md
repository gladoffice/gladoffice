<!-- SPDX-License-Identifier: Apache-2.0 -->

# Agent connector: how the user's own AI harness reaches GladOffice

The user's own AI harness (Claude Code, Codex, Cursor, Gemini CLI, any MCP client)
works with GladOffice in two ways (owner decision, 2026-10-28):

- **Browser path:** in the GladOffice tab the user has open, through the browser
  extension ([browser-bridge.md](browser-bridge.md)).
- **Desktop path:** in the desktop app's window, through the app's own endpoint
  ([browser-bridge.md](browser-bridge.md#desktop-endpoint)), and on files on disk when
  no app runs.

Both need one local program, the **agent connector**: the MCP server, the `live`
commands, the file tools and the `bridge-host` native-messaging relay. Today it is the
code in `packages/cli`. The `gladoffice` command line as a product of its own is
optional; the connector is what users must be able to install. Target: ready for the
Alpha release. The desktop app ships in the Alpha release
([desktop.md](desktop.md)), so its connector part ships with it
([Alpha scope](#alpha-scope)).

## Why a local program

- **Harnesses start or call MCP servers locally.** An MCP client talks to a server it
  starts as a local process (stdio) or to an address it is given (HTTP). Neither a web
  page nor a browser extension can be that process, and neither can listen on a port:
  browsers give pages and extensions no server sockets.
- **The browser side needs a native host.** The only way from an extension to a local
  program is native messaging, and the browser starts only a host program named by a
  host manifest at a fixed place on disk (a file per browser; on Windows a registry key
  as well). An extension cannot write that file, so something installed on the computer
  must ([browser-bridge.md](browser-bridge.md#native-host-registration)).
- **The desktop app is a local program already**, so on the desktop path the app carries
  the connector itself and nothing else is installed.

So the browser path always needs one installation step outside the browser store, and
the work below makes that step one download (or one command) and one click.

## One connector, three packagings

The same code (`packages/cli`, one esbuild build; [Startup](#startup)) ships three ways. They differ only in
how they are installed and started; their commands, protocol and files
(`GLADOFFICE_HOME`, the endpoint directory) are the same. The MCP tool list can differ:
a library the installation lacks hides its tools (`design_templates`, `design_pictures`,
`music_library_search`, `music_library_open`, `svg_asset_search`, `svg_asset_insert`), and a feature switch the build turns off
hides its tools ([architecture.md](architecture.md#feature-switches)). What an
installation has is in `features` ([API version and features](#api-version-and-features)).

| Packaging                | For                                   | Needs Node | The connector's program                                                               |
| ------------------------ | ------------------------------------- | ---------- | ------------------------------------------------------------------------------------- |
| Desktop app (sidecar)    | Desktop users                         | No         | `gladoffice-connector` in the app's `resources/` (electron-builder)                   |
| Standalone connector     | Browser users without the desktop app | No         | `gladoffice` from the "GladOffice connector" installer, one self-contained executable |
| npm package `gladoffice` | Developers                            | Node 22+   | `npx gladoffice` or a global install (today's CLI)                                    |

- **Same version, same code.** The sidecar and the standalone executable are built from
  the npm package's bundle at the same commit and carry its version
  ([architecture.md](architecture.md#releases-and-version-numbers)); the bridge protocol
  version (v1) is what must match between a connector and a page.
- **What every packaging carries.** The bundle's own data, with no checkout: the style data
  named styles need (`style_prompt`, `design_create` `style`, `guide style`; the English
  prompts and briefs, owner decision 2026-11-19, agent-editors.md, Design items and the
  AI). The template, picture, music and SVG asset libraries are not carried: templates and
  music come from our sites when a command needs them ([ai.md](ai.md), Libraries from our
  sites), and the tools that need another one are left out of the tool list where it is missing, so the tool list depends on what is
  installed (`tools/list` is authoritative).
  The package includes the PDF editor's fallback fonts for offline decorations.
  The Node bundle treats browser worker URLs as asset references. The CLI's browser
  page bundles the website runtimes it writes on HTML export.
- **One copy is enough.** When the desktop app is installed, its setup registers the
  sidecar as the native host as well, so the browser extension uses the desktop app's
  connector; the standalone connector is not needed beside it.
- **Precedence.** Each MCP entry and each browser's native host names one program. Setup
  ranks the packagings desktop app, then standalone, then npm. Setup from a lower one
  leaves an entry that names a higher one in place, as long as that program still exists,
  and reports it as `kept` with the program's path; `--force` replaces it. An entry that
  names a program that no longer exists (an uninstalled app) is replaced. Any GladOffice
  program counts as ours (`isGladOfficeLauncher` learns `gladoffice-connector` and the
  standalone path), so nothing of another vendor is ever replaced without `--force`
  ([ai.md](ai.md#outside-agents-cli-and-mcp), `mcp install`).
- **Absolute paths.** MCP entries and native host manifests name the program by its
  absolute path, so which `gladoffice` comes first on `PATH` never decides what a harness
  or a browser starts.

### Standalone connector

After Alpha (Alpha installs by command: [Alpha scope](#alpha-scope)); the desktop
sidecar uses the same build.

- **Build** (`bun run --filter gladoffice build:connector`): the npm bundle plus its
  runtime assets (PDFium and spreadsheet WASM, the skill, the design catalog, the music
  models and font) and jsdom, packed into one executable per target with Node's
  single-executable applications (SEA: `node --experimental-sea-config`, assets read with
  `sea.getAsset`). If a dependency cannot run from a SEA, the equivalent is a folder
  with a pinned Node binary, the bundle and a launcher, installed the same way. Bun's
  `--compile` is not used: the CLI is tested on Node.
- **Targets:** Linux x64 and arm64, macOS arm64 and x64, Windows x64.
- **Installers.** Windows: a per-user `.msi` (no administrator rights). macOS: a `.pkg`
  installing for the current user. Linux: a `.deb` and a `.tar.gz` with `install.sh`
  (user-local, into `~/.local/lib/gladoffice-connector` with `~/.local/bin/gladoffice`).
  Each puts `gladoffice` on the user's `PATH`, runs `gladoffice setup` as its last step
  and shows its report; each uninstaller (and `install.sh --uninstall`) runs
  `gladoffice setup --remove` first. Versions use the numeric mapping (Alpha `0.1.x`).
- **Where users get it:** the site page `gladoffice.com/connector`
  ([site-pages.md](site-pages.md#connector-page)) with one download per system and the
  developer line `npx gladoffice setup`. The files
  themselves are assets of the GitHub Releases of the public repository (owner decision,
  2026-10-28); how they are signed is an owner decision (TODO.md).
- **Size.** About the size of a Node binary plus the bundle (roughly 100 MB unpacked);
  the installers are compressed.

### Desktop app

- `apps/desktop` bundles the standalone executable as the sidecar
  `gladoffice-connector` (staged into the package's `resources/` by
  `scripts/package.mjs`, built by the same `build:connector` step first;
  [desktop-electron.md](desktop-electron.md#packaging-and-signing)). It is never started at
  app launch.
- **The app's binary forwards connector commands.** `GladOffice --connector <args…>`
  runs the sidecar with those arguments, passes stdin, stdout and stderr through and
  exits with its code, without opening a window or taking the single-instance lock;
  `GladOffice --mcp` is `--connector mcp`. Launch-file handling never sees these
  arguments ([desktop-file-access.md](desktop-file-access.md#launch-files)).
- MCP entries written from the app name the sidecar directly
  (`{ command: "<sidecar path>", args: ["mcp"] }`), not the forwarder, so an MCP server
  never starts the app.
- On macOS and Windows the app puts no command on `PATH` by itself; its setup writes a
  `gladoffice` shim (`~/.local/bin/gladoffice` on macOS;
  `%LOCALAPPDATA%\GladOffice\bin\gladoffice.cmd` added to the user's `Path` on Windows)
  only when no other `gladoffice` is on `PATH`, so the skill's commands work there too.
  On Linux the `.deb`'s `/usr/bin/gladoffice` is the app itself, which forwards
  `gladoffice --connector …`; the shim is written to `~/.local/bin/gladoffice` under
  the same condition.

### Native host: the program the browser starts

A packaged connector (sidecar or standalone) is started by the browser directly: its
host manifest's `path` is the executable itself, with no launcher script. Started with
the browser's own arguments (one `chrome-extension://…/` origin, optionally followed by
`--parent-window=…`; or Firefox's manifest path and add-on id), it runs `bridge-host`.
The npm package keeps the launcher script, which names Node and the bundle
([browser-bridge.md](browser-bridge.md#native-host-registration)).

### Startup

The browser starts `bridge-host` for every connection and a harness starts the MCP
server for every session, so neither may wait for the engines (owner decision,
2026-10-28). The build is split into ES module chunks
([architecture.md](architecture.md#build-and-hosting)): the entry chunk holds
`--version`, `--help`, `bridge-host`, `live`, `mcp install`, `skill` and `setup` once it
exists; `mcp` adds the server's own chunk (the MCP SDK and zod) and answers up to
`tools/list` with the typed op schemas written at build time to `dist/mcp-schemas.json`
(an apply tool's `ops` name no op since 2026-11-19: `guide(<domain>)` lists them, so a new
op adds no bytes to the tool list; agent-editors.md, Guides and the token budget).
Every other command, and every MCP tool call that runs one, loads its engine chunks on
first use. An engine constant the entry needs (the package size limits) is copied into
the CLI, with a test that keeps it equal to the engine's.

A rebuild (`bin/gladoffice` in a checkout, an npm update) replaces the chunks under a
running MCP server. So that the server keeps working (audit, 2026-11-18): every module the
entry loads with `import()` (each command's `-run` module, the MCP server's) is an esbuild
entry with a fixed name, `dist/lazy-commands-audio-run.mjs`, which a rebuild overwrites, so
the server's next first use of a command loads the new code; shared and engine chunks keep
their hashed names, and a checkout's rebuild keeps the previous build's chunks beside the new
ones (deleting only older ones), so modules the server has already loaded still find the
chunks they import lazily (`packages/cli/tests/rebuild-under-server.test.ts`: `every module
the entry loads lazily is an entry with a fixed name`, `a rebuild keeps the previous build's
chunks and removes older ones`). A server older than two rebuilds can still miss a chunk:
that call answers `restart_required` with "gladoffice was updated while running; restart the
MCP server" instead of a `conversion_failed` naming a missing file, and its suggestion says
how to restart and that the same commands run from a shell meanwhile (`gladoffice <command>`,
in a checkout `packages/cli/bin/gladoffice <command>`)
(`a chunk deleted by a rebuild answers restart_required, not conversion_failed`, `a missing
lazy command module answers restart_required and names the CLI meanwhile`).

A checkout's build that fails halfway (its licence notices, say, after the chunks are
written) removes `dist/gladoffice.mjs`, so the launcher's next start builds again and fails
the same way, instead of running a half-built `dist/` whose entry is newer than the sources
(`packages/cli/tests/rebuild-under-server.test.ts`: `a build that fails halfway leaves no
entry, so the next start builds again`). On GitHub this hid a shard without the crate
sources behind a passing retry (web.yml, 2026-12-20).

Measured on the development machine before the split (one 29 MB CommonJS bundle):
`gladoffice --version` took 0.9–1.5 s (up to 6 s under load) and about 210 MB; an MCP
`initialize` and `tools/list` round trip took 2.2 s and 530 MB, because it loaded every
op catalog. After the split (same machine, load about 10): `--version` 0.1 s and 58 MB,
`bridge-host` 0.1 s and 60 MB, the MCP round trip 0.26 s and 85 MB, `info` on a docx
0.27 s and 92 MB.

## Setup

`gladoffice setup` connects this computer's harnesses and browsers to this connector in
one step. The standalone installers and the desktop app's **Connect AI agents** run
exactly this command.

1. **Browsers.** Register the native host for every supported browser found (the
   detection and paths of [Native host registration](browser-bridge.md#native-host-registration)).
2. **Harnesses.** Register the MCP server with every harness found: what
   `mcp install all` does today, with this connector's program as the command.
3. **Skills.** Install the `gladoffice` skill and the GladOffice design skill
   (`gladoffice-design`, [ai.md](ai.md), The design skill) into every harness that reads
   skills: what `skill install all` does. Each skill is its own item per harness
   (`skill` names it).
4. **Command.** Write the `gladoffice` shim where a packaging asks for one (above). The
   npm package asks for one when it runs from the npx cache (the Alpha install command,
   [Alpha scope](#alpha-scope)): `~/.local/bin/gladoffice` (Windows:
   `%LOCALAPPDATA%\GladOffice\bin\gladoffice.cmd`) running `npx -y gladoffice@<major>`, under the
   same condition (no other `gladoffice` on `PATH`), so the skill's commands work after
   `npx gladoffice setup`. A global npm install is on `PATH` already and asks for none.
   An MCP entry or shim that runs npx names the package with its major pinned
   (`gladoffice@1`, API review 2026-11-19), so a later major never replaces it unasked; a
   prerelease names its exact version (`gladoffice@1.0.0-alpha.1`), because an npm range of
   a major leaves prereleases out and a prerelease may break the next (`pins the major of a
stable version and the exact version of a prerelease`,
   `packages/cli/tests/mcp-install.test.ts`).
   A shim directory that is not on `PATH` is reported as the warning
   `command_not_on_path`; on Windows setup does not edit the user's `Path` yet.

- **Packagings by program.** The desktop sidecar is a program named
  `gladoffice-connector`; the standalone connector is a `gladoffice` executable inside a
  `gladoffice-connector` folder; any other GladOffice launcher (the launcher script, Node
  on it, `npx gladoffice`) is the npm package. A host manifest's `path` is judged the same
  way (every manifest of our host name is GladOffice's). Removal treats entries of the
  same packaging as its own, so an older npm install's entries go with the current one's.
- **Skills.** A copy edited by hand since setup wrote it (any of its files), or a newer
  one, is `kept` (`--force` replaces it); `--remove` deletes only an unedited copy setup
  wrote (the `skill install` ledger), every file of the skill's folder.

- **Idempotent.** A second run changes nothing and says so per item (`unchanged`). It
  updates what an older GladOffice install wrote (`updated`) and follows the precedence
  above (`kept`).
- **Nothing outside GladOffice's own entries.** A config file setup cannot parse
  (comments, an error) is left alone and reported (`manual`): the text report prints the file
  and the snippet to add, with `--remove` the file to take the entry out of (`the text report
names the file and the entry to add by hand, or to take out with --remove`,
  `packages/cli/tests/setup.test.ts`); another
  vendor's `gladoffice` entry is `occupied` and kept without `--force`. One item that
  fails does not stop the others: setup reports every item and exits 1 if any failed.
- **`gladoffice setup --remove`** undoes it: the MCP entries and the skill this
  connector wrote, the native host registrations that name this connector's program and
  its shim. An entry that names another GladOffice program (a desktop app installed
  beside the npm package) stays, so removing one packaging never disconnects another.
- **Report.** Text by default; `--json` gives the CLI's envelope with `detail.browsers`,
  `detail.agents`, `detail.skills` and `detail.command`, each item
  `{ id, label, status, path?, program?, snippet?, skill? }` with `status` one of `registered`,
  `updated`, `unchanged`, `kept`, `occupied`, `manual`, `absent` (nothing found),
  `removed` or `failed`. The installers and the desktop app show this report. A run with a
  failed item exits 1 with error `setup_failed`, whose `detail` is the same report.
- `mcp install`, `mcp uninstall` and `skill install` keep working on their own; setup is
  built from them, not beside them.
- **MCP.** Setup is not an MCP tool: a harness should not register itself.

## Browser path: install flow

1. The user installs the GladOffice extension from the Chrome Web Store, Edge Add-ons
   or Firefox Add-ons ([browser-bridge.md](browser-bridge.md#extension-w2c), Store
   checklist).
2. **The popup finds the connector missing** (its native-host probe answers `missing`)
   and says what to do: **Download the GladOffice connector** opens
   `https://gladoffice.com/connector` in a new tab; for developers it shows
   `npx gladoffice setup` with Copy; **Try again** probes again. With the desktop app
   installed and set up, the probe finds its connector and nothing is asked. A connector
   that refuses this extension (`forbidden`) or speaks another protocol version
   (`bye { reason: 'unsupported-version' }`) gets "Update the GladOffice connector"
   with the same download and command. The command is never inside a translated string.
   The extension calls the second case `outdated`: a host message whose `v` is not this
   extension's protocol version, or a `bye` with reason `unsupported-version` and no
   session. It closes the native port and does not retry by itself; Try again (or a
   GladOffice tab's focus) reaches the host again.
3. The user runs the installer (or the command). Its last step is `gladoffice setup`:
   the browsers, the harnesses and the skill are registered at once. The popup's Try
   again, or the next focus of a GladOffice tab, then connects.
4. The harness, asked to work in the open document, calls `live_status` and
   `live_connect` (or `gladoffice live …`).
5. The page asks the user once per page load to allow the harness (existing:
   [browser-bridge.md](browser-bridge.md#sessions-and-pages), Approval).

A harness started before setup sees the MCP server only after it restarts; the
installer's report says so.

## Desktop path: install flow

1. The user installs the desktop app.
2. **Connect AI agents** (desktop build only) runs `gladoffice-connector setup` and
   shows its report; **Disconnect AI agents** runs `setup --remove`. GladOffice has no
   settings page ([shell.md](shell.md)), so it is a section of the AI settings dialog,
   which the top bar always offers. Every registration names the app's own sidecar, so
   the harnesses, the skill and the browser extension all use the app's connector. This
   is a connector setting, not an in-app AI control: it is shown whether or not an AI
   provider is configured, since the harness brings its own model (owner decision,
   2026-10-28).
3. **With the app running**, the harness's live tools work in the app's window (its
   endpoint, `app: "desktop"`); the user allows the harness once per page load as in a
   browser.
4. **Without the app**, the MCP server still starts (the sidecar is a program of its
   own) and the file tools work headless on files on disk; `live_status` lists no
   endpoint, and the skill tells the agent to work on the file or ask the user to open
   GladOffice.

## Open files

An agent may edit a file on disk that the user has open in the desktop app or in a
browser tab. Writing it behind the app's back loses work either way: the app's next
save overwrites the agent's edit, or the agent's write hides unsaved changes in the
tab. The rule:

- **Writes to an open file are refused.** Before the connector writes a path (every
  document write goes through the CLI's checked writer `writeChecked` in `fs.ts`; only
  the connector's own files, such as agent configurations, use `writeOutput` directly: `*_apply` in place or to
  `--out`, `create`, `convert`, `merge`, `render` and `music_render` outputs,
  `deck_build`, `text_apply`, `live save` and `live export` to a path), it asks every
  running endpoint whether that path is open. If any tab has it open, nothing is
  written and the command fails with error `file_open_in_app`,
  `detail: { path, app, pid, pageId, tabId, title, dirty }`, and a message that names
  the way out: work in the open document with the live tools (`live_connect` with that
  `app` and `pageId`, then `live_tab_inspect` and `live_tab_execute` on that tab; on the
  command line `gladoffice live inspect <tab>` and `live run`), or ask the user to close
  the tab and try again. Exit code 1, as for other refusals.
- **An op batch writes once.** `*_apply` writes after all its ops ran, in every mode
  ([agent-editors.md › Op batches](agent-editors.md#op-batches-every-_apply)); a strict
  batch with a rejected op and a dry run write nothing, so they are never refused here.
- **The tab being saved is exempt.** `live save <tab> <path>` may write the path that
  tab itself has open; another tab with the same path open refuses it.
- **Asked first and last.** The writer asks the app (and checks for a newer version)
  before it makes the bytes, and again once they are made (the Office repair and its
  picture conversion included), right before the synchronous write: temp file, mode
  taken from the target, rename. A refusal at either point leaves the target as it was
  (`a file a tab opens while the repair runs is refused, and nothing is written`, `a file
a tab has open before the repair is refused, even if the tab closes meanwhile`,
  `packages/cli/tests/write-checked.test.ts`).
- **Malformed input is refused.** A live MCP save or export whose `tabId`, `format` or
  `path` is given but is not a non-empty string is refused (`invalid_argument`), never
  dropped, so it never picks the active tab (`a live save with a malformed path or tab is
refused`, `packages/cli/tests/live.test.ts`).
- **Routing edits into the open document automatically is not done.** File ops and the
  editors' live tools are close but not the same catalog, a connection asks the user
  first (an approval prompt in the middle of a file tool would surprise them), and the
  agent can do it itself with one `live_connect`. The refusal tells it how.
- **Reads are allowed.** Read tools read the file on disk; when that file is open with
  unsaved changes, the answer adds the warning `open_in_app_unsaved` (the disk copy is
  older than what the user sees; read the tab with `live_tab_inspect` instead).
- **A package folder whose last save was cut off** is read with the warning `save_cut_off`
  ([gladdoc.md](gladdoc.md), Opened after a cut-off save).
- **Open in an Office program** (2026-12-24). A written file with the lock file of Word, Excel or
  PowerPoint (`~$` before the name; Word puts it in place of a long name's first two letters) or
  LibreOffice (`.~lock.<name>#`) beside it gives the warning `open_in_office`: the program shows
  the older version, and saving there replaces the edit. Two long names
  can share one lock file: the warning names both. It is no refusal, as a crash leaves the
  lock file behind (`a file with the lock file of Word, Excel or LibreOffice beside it is
written with a warning`, `packages/cli/tests/open-files.test.ts`).
- **Asking an endpoint** (`open_check`, [browser-bridge.md](browser-bridge.md#protocol-v1)):
  the connector lists the endpoints (no endpoint, no question), sends
  `open_check { id, path }` to each, without `hello` and so without asking the user,
  and waits at most one second for `open_status { id, open: [{ pageId, tabId, title,
dirty }] }`. An endpoint that does not answer in time counts as not having the file
  open: a stale endpoint (a bridge host whose browser is gone) is then dropped for five
  minutes in that connector process, so the MCP server's later calls do not wait for it;
  after that it is asked again (2026-11-10, MCP evaluation: every call warned). An
  endpoint that answers late is alive and is not dropped. The connector keeps listening
  for a late answer while the command runs (up to three more seconds) and gives the
  warning `open_check_unanswered` only when that answer says a tab has the file open; an
  endpoint that never answers, or closes the connection without an answer, has nothing of
  it open (second trial, 2026-12-11: a plain `design apply` warned about a browser that
  did not have the file). Only the MCP server waits for late answers at the end of a
  call; a standalone command ends without them, so it waits at most the one second
  (`a standalone run beside a silent endpoint gives no warning and waits one second, not
four`, `an MCP server warns about a late answer that has the file open and asks that
endpoint again; a silent one is dropped for five minutes`,
  `packages/cli/tests/open-files.test.ts`). Reads are checked once the
  command has run (each file it read), so a read waits for the same answer. The answer reveals only
  whether a path the caller already knows is open: no other paths cross.
- **Who knows a path.** The desktop app knows the path of every file it opened or saved
  (its file handles hold the path). A browser tab knows a path only when the connector
  gave it one: `live open` sends the file's real path with its bytes and `live save`
  with `document_mark_saved` (the bridge-only `path` property of `file_open` and
  `document_mark_saved`, [agent-rpc.md](agent-rpc.md#tools)); the tab keeps it while it
  is open. A file the user opened in the browser with the file picker has no path the
  page can see, so it is not protected; the skill says so.
- **Comparing paths.** The connector sends the real path (`realpath`; for a file not
  yet written, its directory's real path and the name). The page stores real paths
  (the desktop's pickers and launch files canonicalize them; `live open` and `live save`
  send them). The page compares exactly, ignoring case on Windows and macOS.
- **Who answers.** The page answers `open_check` itself from its tabs (the page bridge
  answers it before any welcome; it reads nothing but the tabs' paths). While the app
  restores the last session, a saved tab not yet back counts as open with the path its
  file's stored handle gives, so a restart never answers "not open" for it. The extension
  background sends it to every GladOffice tab and answers with the open ones once all
  have answered, or with the ones known after 500 ms; the desktop endpoint passes it to its page like other
  client messages. `bridge-host` and the desktop endpoint accept `open_check` from
  socket clients.
- **A busy tab is not taken for a closed file** (decision 2026-12-31).
  1. After 500 ms with a tab still silent, the extension answers `open_status` with
     `incomplete: true` and the tabs known so far. It keeps the check, and once the last tab has
     answered or gone it sends `open_status` with the same `id` again, without the mark. A late
     tab that has the file open is told at once, still marked, as another may never answer. After
     three more seconds it drops the check.
  2. Before a write, the connector waits at most three seconds for that second answer and takes
     every tab of either: one that has the file open refuses the write as always. A read does not
     wait. Complete answers cost nothing more, and an endpoint that sends nothing at all is
     treated as above.
  3. When the second never comes, the write goes on with the warning `open_check_unanswered`,
     which names the endpoint. Refusing would let one frozen background tab stop every write. One
     command waits and warns once for each endpoint, however many files it writes.
  4. Old and new work together, as version 1 ignores unknown properties: an older connector
     takes the first answer as the whole one, and an older extension never sends the mark, so its
     first answer is taken as before. The desktop endpoint has one page and passes the question on.

  Acceptance: `extension asks every GladOffice tab and answers with the open ones`
  (`apps/extension/tests/background.test.ts`), `a write waits for the whole answer when a busy
tab misses the first`, `a write goes on with open_check_unanswered when a tab never answers`, `an
older extension, which marks nothing, is answered at once as before`
  (`packages/cli/tests/open-files.test.ts`), `an older connector takes the incomplete open_status and
leaves; the whole one is dropped` (`packages/cli/tests/bridge-host.test.ts`).

- **The desktop's own file grants are unchanged:** a path from `open_check` or from the
  bridge never becomes a grant ([desktop-file-access.md](desktop-file-access.md)).

### The skill

The skill (`skills/gladoffice/`, bundled with the connector) is a folder, laid out as Agent
Skills are meant to be, so an agent loads only what its task needs:

- **`SKILL.md`**, the entry file, stays under 10 KB (aim: 8 KB). It holds the front matter
  (name, the trigger description, `metadata.version`), the read → apply → check → re-read
  loop, how to look up ops with `guide`, the most common commands, the path policy and
  safety rules (files open in the app included), and a table that links each domain to its
  reference file.
- **Reference files** beside it, one per domain: `docs.md`, `sheets.md`, `slides.md`,
  `design.md` (designs and video), `music.md`, `pdf.md`, `image.md`, `svg.md`, `audio.md`
  (with `tts`), `subtitles.md`, `text.md`, `viewers.md`, and the cross-cutting `files.md` (convert, export,
  render, merge, inspect, clean), `live.md` (the open app and the MCP server) and
  `errors.md` (error codes, warnings, stability). They hold the full command rows, op
  behaviour, pitfalls and examples of their domain; nothing is said only in a reference
  file that `SKILL.md` would need to route the agent there.
- Every reference file `SKILL.md` names exists, and `SKILL.md` stays under 10 KB
  (`the entry file stays under 10 KB and every reference file it names exists`, in
  `packages/cli/tests/skill-names.test.ts`). The checks below read the whole folder.
- `gladoffice skill install` and `setup` copy every file of the folder, and the folder's
  `metadata.version` (in `SKILL.md`) is bumped when any of its files changes
  (`bun run check:skill-version`), so an installed copy is updated as a whole.

The skill says, in its Working in the open app section (`live.md`) and its error list
(`errors.md`), and in short in `SKILL.md`:

- install with `gladoffice setup` (or the connector from `gladoffice.com/connector`),
  not `mcp install`;
- `live_status` names no files, and every write is checked; on `file_open_in_app`, connect and edit the tab with the live tools, then
  save with `live save` to the same path, or ask the user to close the tab;
- on `open_in_app_unsaved`, read the tab, not the file;
- files the user opened in the browser by hand are not detected: when the user says a
  file is open in GladOffice, use the live tools.

Every command, op, MCP tool and error code the skill names exists
(`the skill names only commands, ops, MCP tools and error codes that exist`, in
`packages/cli/tests/skill-names.test.ts`, following `mcp-wording.test.ts`). It is the
reverse of the existing check that every command appears in the skill
(`help-sync.test.ts`).

The skill and `packages/cli/README.md` describe the release build. A command, MCP tool,
guide domain or resource behind a feature switch that the release turns off
([architecture.md](architecture.md#feature-switches)) is not in the skill; in Alpha that
is 3D (`model3d`, the `model3d_*` tools, `guide 3d`). The README says in one line that a
CLI built with `GLADOFFICE_FEATURE_3D=on` adds them. Both skill checks run with the
release switches (`the skill names no part a release switch turns off`).

## Results and errors

One envelope for the CLI's `--json` and every MCP tool, the live tools included (owner
decision 1, 2026-11-19: the names below replace `command`, the numeric `code` and
`error`; [API version 1](#api-version-and-features)).

- **Success.** `{ status, tool, summary, output_path?, warnings?, detail? }`. `status` is
  `ok` or `partial` (a batch wrote what applied and lost some ops: `detail.failures`,
  `detail.batch`, `detail.retry`; agent-editors.md, Op batches). Over MCP `tool` is the
  MCP tool's name (`design_templates`, `slides_apply`); on the command line it is the
  command path (`design search`, `slides apply`: the command and its verb).
- **Error.** `{ status: "error", tool, code, exit_code, message, suggestion?, detail? }`.
  `code` is the stable string a program branches on; `exit_code` is its number from the
  table below; `message` is for people. A rejected op is an entry of
  `detail.failures`: `{ index, op, code, message, usage?, did_you_mean?, field?,
valid_range?, available?, supported?, needs?, run_in? }` (`field` with `unknown_field`;
  `available` lists ids only, the ids a read lists). Warnings and check issues keep their
  own string `code`. The executors' transaction prose ("Nothing was applied (atomic) …")
  never reaches a message: the batch says what was applied.
- **Progress.** A long export (a video or animated picture; video.md, 6, MP4 from the CLI
  and MCP) prints progress events before the envelope with `--json`, one JSON object per
  line, `{ event: "progress", unit, done, total }`; the envelope is always the last line,
  and only these lines carry `event`. Over MCP they are `notifications/progress` for a call
  that sent `_meta.progressToken`, never part of the result: the page is asked for its
  count four times a second, and the server sends at most one notification a second, the
  last count always (second trial, 2026-12-11: an 11 s GIF sent one, at its end; `mcp
progress is throttled to one notification a second, the last one always`,
  `packages/cli/tests/mcp-params.test.ts`).
- **Argument errors.** Every MCP tool answers a call whose arguments do not fit its schema
  (a required parameter missing, a value of the wrong type) with the error envelope,
  `invalid_argument` naming each parameter, as it answers an unknown parameter with
  `unknown_parameter`; never the SDK's plain `-32602` text (second trial, 2026-12-11:
  `design_write` and `design_apply_template` answered in a second shape; `a missing
required parameter is the invalid_argument envelope`, `packages/cli/tests/mcp-params.test.ts`).
- **Flags in MCP errors.** A command-line flag in an error is its parameter's name over
  MCP (`--force` → `force`); text in backticks is left as written, so a quoted command is
  never half rewritten (`mcp error wording leaves backtick spans alone`,
  `packages/cli/tests/mcp-wording.test.ts`).
- **MCP.** The envelope is always the first content block (a partial batch's prose summary,
  download links and pictures follow it), and the same object is the result's
  `structuredContent`. No tool declares an `outputSchema`: one per tool would add about
  9 KB to `tools/list` (it is repeated for every tool), over the 80 KiB budget of the time
  (96 KiB since 2026-12-03; `packages/cli/tests/mcp.test.ts`); the envelope's keys above are the contract and
  `detail` stays open.
- **Downloads over HTTP** (`gladoffice mcp --http`): `output_url`, a `url` on each
  `detail.files`, `detail.previews` and `detail.outputs` entry and `detail.file_urls` (for a
  list of bare paths) are given only for a file the call wrote (`withWrites` in `fs.ts`
  records each). A path a dry run only planned, an input's name and a file that merely
  exists at a listed path never get one. Tests in `packages/cli/tests/mcp-http.test.ts`:
  - `links only the files the request wrote, never an input or a planned path`
  - `hands back no file a dry run only planned, even when one exists at that path`
  - `hands back every page picture of a batch conversion`
  - `hands back every file an audio project unpack writes` (`audio_unpack` lists the
    folder's files it wrote in `detail.files`, 2026-12-08)
- **Options without effect.** An option the command takes but this call had no use for
  (`convert a.docx --to txt --fps 30`) is not refused, and it is said: one line on stderr, with
  `--json` and over MCP the warning `option_ignored`. The CLI knows by watching which given
  options the command read (`watchFlags`, `args.ts`), so no command keeps a list; `--force` is
  never named, and a batch in worker threads names none. `option_ignored names the options the
call had no use for` (`packages/cli/tests/cli.test.ts`).
- **Short options.** Options start with two dashes; `-h` is `--help` and `-o` is `--out`. Any
  other argument that starts with one dash is refused (`unknown_option`), so a misread option
  never leaves a command writing over its input. A lone `-`, a negative number as an option's
  value (`--target -16`) and everything after `--` are taken as given. Tests in
  `packages/cli/tests/args.test.ts`:
  - `reads -o as --out, never as a file name or as the value of the flag before it`
  - `refuses any other single-dash argument`
- **New outputs.** Every write goes through `writeOutput` in `fs.ts`. An output that did
  not exist when the command resolved it (an `--out`, a new file at the input's path, a file
  beside it, a video's WebM fallback, an `.srt`) is created only if it still does not exist
  when the bytes are written, unless `--force`: of two callers creating one file the second
  gets `output_exists` and the first file stays. Test in
  `packages/cli/tests/write-scope.test.ts`:
  - `of two concurrent creators of one file, one writes it and the other is refused`

  On a file system without hard links (FAT, some network shares) an empty file takes the name
  and the whole one replaces it, so a command cut short never leaves part of a document there
  (`a new output on a volume without hard links appears whole, or not at all`,
  `packages/cli/tests/fs-atomic.test.ts`).

- **A folder that refuses the write.** An output, or a folder made for it, that the system
  refuses (read-only folder or drive, no permission) fails with `not_writable` (exit 2), naming
  the file asked for (`an output in a read-only folder is refused by its own name, not a temporary
one`, `packages/cli/tests/fs-out.test.ts`). So does a file that is write-protected itself (no
  write permission for anyone): the write is a rename, which asks the folder only (`a
write-protected file is refused by name and stays as it was`, `packages/cli/tests/write-checked.test.ts`).
- A folder used as a regular file fails with exit 2, `invalid_file` on input and
  `not_writable` on forced output (`sheet refuses a folder as a regular file`).
  Running out of space during a save gives `not_writable` (exit 2) and names the requested
  path (`a full disk leaves the workbook intact and reports the output path`).
  Both tests are in `packages/cli/tests/fs-atomic.test.ts`.
- **A file changed since it was read** (2026-12-24). No write replaces a file the command read
  that another program has changed or deleted since: a second command, Word, a sync. The app does
  the same for its Save (shell.md, Saving). `read-files.ts` keeps the hash of the bytes each
  command read (`readInput`, a package folder's files) and compares it with the file right before
  the rename, by content, never by date; a package folder is compared whole before its first
  write. The command fails with `stale` (exit 2), writes nothing, and names the file in
  `detail.path`; the caller reads it again and repeats the edit. A file saved again unchanged is
  no conflict, and `--out` onto a file that was not read keeps the `--force` rule above. Known
  limit: two processes that compare and rename within the same few microseconds are not kept
  apart, as no lock file is written beside the user's.
  - **The MCP server runs the edits of one file one after another** (`inTurn` in `mcp/run.ts`,
    by real path), so parallel calls of an agent all succeed, each on what the one before wrote.
    A second process (another server, the command line) gets `stale`. A call that waited behind an
    edit of its file succeeds with the warning `edited_meanwhile`: its block, row or slide numbers
    may be from before that edit. It is no refusal, as parallel appends and cell edits are
    harmless and the server cannot tell which numbers a call means. A call the client cancelled
    while it waited is not run, as the client may send it again.
  - **Between two commands** nothing is remembered, so `read` of `docs`, `sheet`, `slides`, `pdf`
    and `design` answers `detail.fingerprint`, the first 16 hex digits of the SHA-256 of the file it
    read, and `apply` takes it back (`--fingerprint`, MCP `fingerprint`): a file that has changed
    since is refused with the same `stale` before any op runs. Only the first time the command
    reads the file counts: what it reads back after its own write is another version. It is
    optional, and an edit makes another version of the file too, so the next edit that uses it
    needs a new read. A package folder has none, as it is no one file: its read gives no fingerprint and an `apply` with one is refused
    (`invalid_argument`). One wrapper does it for every command that lists the option
    (`fingerprint.ts`).
  - Tests in `packages/cli/tests/stale-writes.test.ts`: `<kind> apply takes the file its read named
and refuses another version of it`, `names a .gladdoc and a .gladsheet file, and a folder has none`,
    `is an argument of the five MCP tools that edit such a file`, `an edit of a file another program saved
meanwhile is refused as stale and writes nothing`, `a docx, a cleaned file and a file deleted
meanwhile are refused too`, `a file saved again unchanged, another --out and a second write are
no conflict`, `a package folder one of whose files changed since it was read is not written at
all`, `parallel edits of one file over MCP run one after another, so none is lost`, `a call the
client cancelled while it waited for its turn writes nothing`, `an edit that waited behind
another of the same file warns that its numbers may be old`; in `fs-atomic.test.ts`: `a file
locked while it is compared with what was read is tried again`.
- **Live errors.** A refusal from the open app is the same envelope with code
  `live_refused` and the app's own code in `detail.app_code` (`invalid`, `forbidden`,
  `busy`, `stale`, `unsupported`); no app is `live_unavailable`.
- **Hints.** `detail.next` is only ever a pagination offset (a number: call again with
  `offset` set to it). A prose next step is `detail.hint`.
- **Unavailable here.** Something this installation lacks answers code `unavailable`
  (exit 4) with `detail.needs`: `"browser"` (a local Chrome, Chromium or Edge),
  `"app"` (only the GladOffice app runs it), `"model"`, `"library:<templates|pictures|music|styles|models|svg-assets>"`,
  `"addon:<id>"` or `"feature:<id>"`; an optional `detail.install_hint`; and
  `detail.run_in: "live_tab_execute"` when the open app can do it. An op of a batch that
  only the app runs (sheets editor-only ops, the image editor's frames and
  upscale, the PDF editor's `pdf_image_cutout`; `pdf_ocr` and `recognizeText` run here,
  pdf-agent.md, OCR without the app) is refused with `needs`
  and `run_in` on its failure (`detail.failures[i]`); the live connection passes every tab
  tool through, with no list of its own (`a bridge caller reaches the editors' OCR and
cut-out ops, which the command line refuses`, apps/web/tests/control.test.ts). `unsupported` is kept for what is never possible here: a wrong file
  type, a route that does not exist, AVIF output.
- **Checkers** (`docs/sheet/design/music/audio check`, `slides audit`, `slides check`)
  exit 0 with their findings and `detail.counts`; a script gates on `counts.error`, or
  passes `--fail-on error|warning|info` and the checker exits 5 when a finding reaches
  that level, the output unchanged ([ai.md](ai.md#checks-for-scripts-and-ci-owner-decision-2026-11-24)).
- SIGINT and SIGTERM wait for the save to finish (`a signal during a save leaves no temporary file`).
- On Linux, EPIPE changes only success to 141 (128 + SIGPIPE, `a closed pipe ends quietly`).

Every error code has exactly one exit code (`EXIT_CODES`, `packages/cli/src/result.ts`;
a `CliError` takes its exit code from it, so a code never sits under two):

| Exit    | Codes                                                                                                                                                                                                                                                                                                                               |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 usage | `unknown_command`, `unknown_option`, `unknown_parameter`, `missing_argument`, `invalid_argument`, `invalid_json`, `invalid_usage`, `unknown_op`, `unknown_field`, `op_rejected`, `unresolved_placeholder`, `target_not_found`, `out_of_range`, `sheet_not_found`, `unsupported`, `file_open_in_app`, `live_refused`, `setup_failed` |
| 2 file  | `file_not_found`, `invalid_file`, `newer_format`, `output_exists`, `outside_allowed_roots`, `resource_limit`, `stale`, `not_writable`                                                                                                                                                                                               |

`newer_format` is a file made with a newer GladOffice: a newer major version of its format
(docs/format/README.md, Versions and extensions), from any reader (`.glad`, `.gladdoc`,
`.gladsheet`, `.gladmusic`, the SVG model, the 3D scene's extras). Its `detail` is
`{ format, file_schema, app_schema }` and its suggestion is to update GladOffice. Before
2026-11-30 the same file was `invalid_file` or `conversion_failed`.
| 3 failed | `conversion_failed`, `restart_required` |
| 4 unavailable | `unavailable`, `live_unavailable` |

0 is success, `partial` included (the human output starts with `partial:`). 5 is a
checker run with `--fail-on` that found an issue at that level: the output is the success
envelope with its findings, not an error.

### API version and features

- **`api`** is an integer, 1 since 2026-11-19, 2 since 2026-12-24, kept apart from the package version
  (`API_VERSION`, `packages/cli/src/api-version.ts`). It goes up with every breaking
  change to tools, parameters, ops, fields, error or issue codes and result shapes.
- **`features`**: `{ svg, model3d, video, browser, libraries: { templates, pictures,
music, styles, svgAssets }, addons: [] }`: the build's feature switches, whether a local browser
  was found, which libraries can be used (installed, or from our sites) and the installed add-ons (none yet).
- Both are in the MCP `initialize` answer as
  `capabilities.experimental.gladoffice = { api, features }`, in
  `gladoffice --version --json` (`{ status, version, api, features }`; `--version` prints
  `gladoffice <version> (API <api>)`), and in `guide` without arguments (its first line;
  `detail.api` and `detail.features` with `--json`).
- A missing library keeps its tools hidden (owner decision 4, 2026-11-19); the command
  line answers `unavailable` with `detail.needs: "library:<name>"`.

### Stability

The package's README and the skill say the same in their Stability sections (owner
decision 1, 2026-11-19; the review's proposal, accepted):

- **Prereleases** (`1.0.0-alpha.N`, `-beta.N`): a breaking change is allowed only with an
  `api` bump and a "Breaking" line in `packages/cli/CHANGELOG.md`.
- **From 1.0.0** changes are additive only. A rename goes through an alias
  ([Op names and compatibility](#op-names-and-compatibility)) and the old name answers a
  `deprecated` warning for at least one release before it is removed.
- **Inputs are closed, outputs are open.** Unknown parameters, options, ops and fields
  are refused; clients ignore result fields and warning, issue and error codes they do not
  know.
- **The promised `detail` subset:** `failures`, `batch`, `retry`, `issues`, `counts`,
  `created`, `aliased`, `truncated` / `next`, `needs` / `install_hint` / `run_in`, and the
  envelope's `output_path`. Every other `detail` field is informative.
- **Breaking:** removing or renaming a tool, parameter, command, option, op, field, enum
  value, or error or issue code; a type change; an index-base or unit change; an optional
  input becoming required; a default change that alters what gets written; removing a
  promised result field.
- **Not breaking:** new tools, commands, optional parameters or fields, new input enum
  values, new result fields, new warning codes, new aliases, wording.
- **Reading it:** `api` and `features` as above. A client built for a newer `api` checks
  it first; an older server refuses what it does not know (inputs are closed).
- **Pinning:** `mcp install` and `setup` from the npx cache write the exact version while
  the package is a prerelease (`gladoffice@1.0.0-alpha.1`) and `gladoffice@<major>` once
  it is stable (`npxPackage()`, `packages/cli/src/launch.ts`). The skill's frontmatter
  names the `api` it is written for (`metadata.api`).

## Op names and compatibility

The op names and fields an agent writes in `*_apply` are part of the public API from Alpha.
Canonical op names use camelCase, with the existing `pdf_`-prefixed PDF names as the
exception. The former Music and Sheets snake_case op names remain aliases.
They change only by adding: a new name for an op or a field is an alias the old name keeps
working beside, read the same way by the CLI, the MCP server, the in-app agent and
`live_tab_execute` (one `normalizeOps`, [agent-editors.md](agent-editors.md#op-aliases-and-unknown-fields-every-_apply)).
Answers echo the canonical name, so a client that sent an alias learns it. An unknown field is
refused with `unknown_field` in every domain, so a client never mistakes an ignored field
for an applied one. Warning and issue codes are snake_case (one name per meaning:
`formula_error`, `pictures_dropped`, `raised_text_flattened`, `unresolved_placeholder`, `video_time`, `motion_end_hold`);
each module that emits them lists them in a static `*_CODES` / `*_CHECKS` array, the list a
contract snapshot reads (`packages/cli/tests/issue-codes.test.ts`: `every listed code is
snake_case`, `every literal warning or issue code in the source is in its module list`). The
audio and music checkers' kebab-case codes (`leading-silence`, `bar-underfull`) are the
exception for now: the music library's repair files and the Music editor store them.

### Contract snapshot

`packages/cli/api/contract.json` is the public API as data, generated and checked in (not in
the npm package yet). It holds no descriptions, so a wording edit changes nothing, and its keys
are sorted: `api`; `tools` of the default build with their annotations and each parameter's
type, enum, bounds and `required`; `tools_by_feature` (3D, SVG, Beta formats) and
`tools_by_library` (templates, pictures, music, styles, svgAssets); `http_deltas`, the parameters that
differ over HTTP; `resources`; `ops` per domain with each op's group, `aliases`,
`field_aliases`, `needs` and fields (type, enum, bounds, `required`, the unit or index base a
field's description names); `errors`, each code with its exit code; `warning_codes` and
`issue_codes` from the modules' static lists; `cli`, each command's usage and its options
(`value` or `switch`). `live-tools.json` beside it holds the app control's tools as
`live_connect` mirrors them (`live_<name>`), from `apps/web/src/control-catalog.ts`.

- `packages/cli/tests/api-contract.test.ts` builds the contract in process (the MCP server
  over an in-memory transport, the op catalogues, the registry) and
  `apps/web/tests/control-contract.test.ts` the live tools; each fails when its file differs.
  `bun run api:snapshot` writes both files again.
- `node tools/api-diff.mjs [--base next] [--released <ref>]` classifies the change between
  the base's files and the working copy by the compatibility rule: a removed or renamed
  tool, parameter, op, field, alias, enum value, error, warning or issue code, command or
  option, a changed type, unit or exit code, a tightened bound, an input that becomes
  required and an op that comes to need the app are **breaking**, and need `api` above the
  release's (`--released`, by default the base) and a new "Breaking" line in the
  CHANGELOG's Unreleased section; anything new that nothing has to send is **additive** and
  needs an "Added" line, including a new canonical op name. A bound (`minimum`, `maximum`,
  `minItems`, `maxItems`) that is loosened or dropped is additive, one that is added or
  tightened breaking. So is an op's field or a tool's parameter additive that loses its list of
  values or choices as a whole and now takes all that they took. An op that needed the app took no call, so the required fields it gains
  when it runs headless are additive. Moving the old name to
  `aliases` or `field_aliases`, annotations, the
  derived sections and a changed `usage` or `description` text (help that names a new option;
  coordinator decision, 2026-11-25) need nothing, and so does a unit dropped from an enum or a
  plain text field (a word of the description, such as the "s" of "http(s)", never a unit a
  caller sends). It exits 1 with the reasons. `test:affected` runs it when
  the CLI, the op catalogues, the alias layer, the bridge protocol or the app control's
  catalogue change (`CONTRACT_SOURCES` in `tools/test-affected.mjs`).

Acceptance: `the public API matches api/contract.json`, `the app control tools match
api/live-tools.json`, and `tools/tests/api-diff.test.mjs` (`a name moved to aliases is
neither breaking nor additive`, `a breaking change needs an api bump and a Breaking line; an
addition an Added line`, `a dropped bound is additive, an added bound breaking`, `an input that takes any name instead of those of a list is an addition`, `a tool whose typed ops become ops by name alone is wider, unless a call would now fail`, `an op that
needed the app gains its required fields as an addition`).

## Alpha scope

New work for the Alpha release (each a TODO.md line):

1. **`gladoffice setup` and `setup --remove`** in `packages/cli`, built from
   `mcp install`, `skill install` and the native host registration, with the precedence
   rules and the report above.
2. **Install by command (owner decision, 2026-10-28).** Alpha ships no standalone
   build, no installers and no code signing. Users install with npm
   (`npx gladoffice setup`) or with a one-line script: `install.sh` (macOS, Linux:
   `curl -fsSL https://gladoffice.com/connector.sh | bash`) and `install.ps1` (Windows
   PowerShell). Each script checks for Node 22.12 or newer (if missing, it prints how
   to install Node and stops), then runs `npx -y 'gladoffice@0.0.0 - <version>' setup`;
   arguments go to setup (`| bash -s -- --remove`). The scripts are
   `packages/cli/connector/install.sh` and `install.ps1` (which never calls `exit`, since
   `iex` would close the window), carry the npm package's version, and the site serves them as
   `connector.sh` and `connector.ps1` (site-pages.md, Connector page). The hyphen range
   `0.0.0 - <version>` (owner decision, 2026-12-20; npm's `<=<version>`, written without `<`,
   which cmd.exe reads as a redirection when PowerShell's `npx` is `npx.cmd`) installs the
   newest npm release up to the site's version, so a site release no longer waits for the same
   version on npm (a prerelease bound admits prereleases of its own x.y.z only:
   `0.0.0 - 1.0.0-alpha.0.dev.1` finds `1.0.0-alpha.0`), and a
   CLI too old for the page is reported by the version handshake (the bridge protocol's
   `unsupported-version`, which the extension shows as outdated, and the `api` number above).
   The standalone build, the `.msi` / `.pkg` / `.deb` / `.tar.gz` installers and signing come
   after Alpha.
3. **The download page** `gladoffice.com/connector` (a site page, in every page
   language); in Alpha it shows the commands of item 2 only.
4. **Extension popup** detection and guidance (missing, forbidden, outdated; the
   install commands of item 2). New popup strings, and the site page, go to the Sol translator.
5. **Open files:** `open_check` / `open_status` in the protocol package, the page
   bridge's answer, the extension's fan-out, the relay and the desktop endpoint
   accepting it, `path` on `file_open` and `document_mark_saved`, and the check in the
   CLI's writer.
6. **Skill update** and the skill-names test.
7. **Desktop preparation:** the sidecar, `--connector` / `--mcp` forwarding, Connect
   AI agents in the AI settings dialog (strings to the Sol translator). Released with the desktop app.

Not new: the MCP server, `live` commands, `bridge-host`, `mcp install`, `skill install`,
the extension and the desktop endpoint exist
([browser-bridge.md](browser-bridge.md), [ai.md](ai.md#outside-agents-cli-and-mcp)).

## Acceptance

Results and errors (`packages/cli/tests/api-envelope.test.ts`):

- `every error code has one exit code and the spec table lists them all`
- `the CLI error envelope names the command path, the code and the exit code`
- `the MCP envelope names the tool, comes first and is the structured content`
- `a partial batch keeps the envelope first and its failures say code and message`
- `a dry run's retry note says nothing was written`
- `prose next steps are detail.hint and detail.next is only a number`
- `a missing library answers unavailable with what it needs`
- `version json gives the api version and the features`
- `guide without arguments names the api version and the features`
- `MCP initialize carries the api version and the features`

Startup (`packages/cli/tests/startup.test.ts`, against the built `dist/`):

- `--version loads no engine chunk`
- `bridge-host loads no engine chunk`
- `an MCP initialize and tools/list round trip loads no engine chunk`
- `an engine command loads its engine chunk on first use`
- `the build imports every command module by its fixed name`
- `the entry starts in a fraction of the time the engines take to load`
- `setup loads no engine chunk` (with `setup`)

Setup (`packages/cli/tests/setup.test.ts`, a temporary home with fake agents and
browsers):

- `setup registers the native host, the MCP server and the skill for everything found`
- `setup run twice reports unchanged and writes nothing`
- `setup updates entries an older GladOffice install wrote`
- `setup keeps an entry of a higher packaging whose program exists`
- `setup replaces an entry whose program no longer exists`
- `setup leaves another vendor's entry and an unparsable config alone and reports them`
- `setup reports every item and exits 1 when one fails`
- `setup remove takes away only what this connector wrote`
- `setup remove keeps the desktop app's registrations when run from the npm package`
- `setup json lists browsers, agents, skills and the command with their status`
- `isGladOfficeLauncher recognizes the desktop sidecar and the standalone connector`
- `the npx run writes a command shim that runs npx when no gladoffice is on the path`
- `Windows setup writes %LOCALAPPDATA%\GladOffice\bin\gladoffice.cmd running npx -y gladoffice@<major> with every argument`
- `no shim when another gladoffice is on the path`
- `the desktop shim runs the sidecar`

Install by command (`packages/cli/tests/install-scripts.test.ts`):

- `install.sh runs npx setup for the package version or older when Node is new enough`
- `install.sh stops with how to install Node when Node is missing or too old`
- `install.ps1 runs npx setup for the package version or older when Node is new enough`
- `install.ps1 stops with how to install Node when Node is missing or too old`
- `install.ps1 checks Node 22.12 and runs npx setup for the package version or older`
- `both scripts carry the package version`

The two install.ps1 runs use every PowerShell on the machine (`pwsh`, and Windows PowerShell
on Windows), run as `irm … | iex` and `& ([scriptblock]::Create(…)) --remove` with a fake
`node` and `npx`; the release suite's macOS and Windows job runs them, as does any Linux
machine with pwsh.

Standalone connector (`packages/cli/tests/connector-build.test.ts`, and CI per target):

- `the connector executable runs without Node on the path`
- `the connector executable answers the MCP tool list and reads a docx`
- `the connector started with a browser's arguments runs bridge-host`
- `a packaged connector's host manifest names the executable, with no launcher script`
- `the connector's version is the npm package's`
- Installers (CI, Linux in a container, macOS and Windows runners):
  `the installer puts gladoffice on the path and runs setup`, `the uninstaller runs setup
remove and leaves no files`

Open files (`packages/cli/tests/open-files.test.ts` with a fake endpoint;
`packages/bridge-protocol/tests/`; `apps/web/tests/page-bridge.test.ts`;
`apps/extension/tests/`; `cargo test` in `apps/desktop/native`):

- `a write to a file open in the app is refused with file_open_in_app and writes nothing`
- `the refusal names the endpoint, the page and the tab and the live tools to use`
- `live save may write the path its own tab has open but not one another tab has open`
- `a read of a file open with unsaved changes warns open_in_app_unsaved`
- `with no endpoint running the writer asks nothing`
- `an endpoint that does not answer in time counts as closed with a warning`
- `an endpoint that does not answer warns once and is not asked again for five minutes`
- `paths are compared by their real path, ignoring case on Windows and macOS`
- `bridge protocol accepts open_check and open_status`
- `page bridge answers open_check without a welcome and reveals only that path`
- `open_check finds a tab still restoring by its saved session's path`
  (`apps/web/tests/workspace-recovery.test.ts`)
- `live open and live save give the tab its real path`
- `extension asks every GladOffice tab and answers with the open ones`
- `bridge host and the desktop endpoint accept open_check from socket clients`
  (`the_router_passes_open_check_to_the_page_without_a_hello` in Rust)
- MCP: `an MCP apply on a file open in the app answers file_open_in_app with the live
tools to call`

Skill (`packages/cli/tests/skill-names.test.ts`):

- `the skill names only commands, ops, MCP tools and error codes that exist`
- `the skill tells the agent to run setup and what to do with file_open_in_app`

Extension (`apps/extension/tests/`, `e2e/web/browser-bridge.spec.ts`):

- `the popup offers the connector download and the setup command when the host is missing`
- `the popup asks to update the connector when it refuses the extension or the version`
- `the popup download opens the connector page in a new tab`
- `a host that speaks another protocol version leaves the host outdated without retrying`
- E2E: `the popup shows how to install a missing connector` (replaces `the popup shows how
to install a missing native host`)

Site page (`apps/web/tests/site-pages.test.ts`):

- `the connector page gives the install command per system and the setup command`
  (Alpha; after Alpha `the connector page lists a download per system and the setup command`)
- `the connector page links open in a new tab`
- `the connector page is not in the top bar and About links it`

Desktop (`cargo test` in `apps/desktop/native`, `apps/desktop/electron/*.test.ts`;
`apps/web/tests/`):

- `connector_arguments_forward_to_the_sidecar_without_a_window`
- `connector_arguments_never_reach_launch_files`
- `the_bundle_lists_the_connector_sidecar`
- `connect AI agents runs setup with the app's connector and shows its report`
- `connect AI agents shows in the desktop build only, with or without an AI provider`
