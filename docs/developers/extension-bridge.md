<!-- SPDX-License-Identifier: Apache-2.0 -->

# Extension bridge

How a program on your computer works in the GladOffice tab or desktop window you have open.

An AI tool that speaks MCP uses the bridge through `gladoffice mcp`
([Command line](../../packages/cli/README.md)). This page is for programs that talk to the
bridge themselves. The full specification is
[browser-bridge.md](../spec/browser-bridge.md).

## The parts

```text
your program ── local socket ── gladoffice bridge-host ── browser extension ── GladOffice tab
your program ── local socket ── GladOffice desktop app
```

- **The browser extension**, GladOffice Bridge, runs only on GladOffice's pages. It has two
  permissions: `nativeMessaging`, and `storage` for its own settings.
- **`gladoffice bridge-host`** is the native messaging host. The browser starts it when a
  GladOffice tab opens and stops it after the last one closes. You never start it yourself.
- **The desktop app** listens on the same kind of socket, so it needs neither of the two.

## Set it up

The extension is not in the browser stores yet. Build it from a checkout:

```bash
bun run --filter @gladoffice/extension build
```

Load `apps/extension/dist/dev-chrome/` in Chrome (Extensions, Developer mode, Load unpacked),
or `apps/extension/dist/dev-firefox/manifest.json` in Firefox (`about:debugging`, Load
Temporary Add-on). Then register the native host for the browsers on your computer:

```bash
npx -y gladoffice setup
```

This also registers the MCP server with the coding agents it finds.
`npx -y gladoffice setup --remove` takes all of it away again. With a GladOffice tab open, this
lists the running apps and their tabs:

```bash
npx -y gladoffice live status
```

## Find an app

Each running app writes a small file, `<kind>-<pid>.json`, in one directory:

| System  | Directory                                                     |
| ------- | ------------------------------------------------------------- |
| Linux   | `$XDG_RUNTIME_DIR/gladoffice`, else `~/.cache/gladoffice/run` |
| macOS   | `~/Library/Caches/GladOffice/run`                             |
| Windows | `%LOCALAPPDATA%\GladOffice\run`                               |

The file holds `kind` (`web` or `desktop`), `pid`, `startedAt` (milliseconds) and `label`, such
as `Chrome`. The app listens on the socket `<kind>-<pid>.sock` beside it. On Windows it
listens on the named pipe `\\.\pipe\gladoffice-<user>-<kind>-<pid>`. When the socket's path
would be longer than 100 bytes, the browser's host puts the socket at
`/tmp/gladoffice-<uid>-<hash>/<kind>-<pid>.sock`, where `<hash>` is the first 12 hex digits of
the SHA-256 of the directory's path.

Files of a process that has ended may be left behind, so be ready for a refused connection.

## Talk to it

Each message is one JSON object on one line, in UTF-8, with `v` set to `1` and a `type`. A
message may be up to 96 MiB and a file inside one up to 64 MiB.

| You send     | Fields                                      | The answer                                                   |
| ------------ | ------------------------------------------- | ------------------------------------------------------------ |
| `pages`      | `id?`                                       | `pages` with the open tabs: `pageId`, `title`, `focused`     |
| `hello`      | `client: {name, version}`, `id?`, `pageId?` | `welcome` with `app` and `pageId`, or `denied` with `reason` |
| `list_tools` | `id?`                                       | `tools` with each tool's name, description and input schema  |
| `call`       | `id`, `tool`, `input`                       | `result` with `reply`                                        |
| `cancel`     | `id` of a call                              | none; the call may still end with a `result`                 |
| `open_check` | `id`, `path`                                | `open_status`: the tabs that hold the file at this path      |
| `bye`        | `reason`                                    | none; the session ends                                       |

- `pages` and `open_check` need no `hello`. In `pages` a browser's titles are always empty, as a
  title can name a file, and the desktop app's title is `GladOffice`.
- An `open_status` with `incomplete: true` means that a busy tab has not answered yet: a second one
  with the same `id` follows once it has. If none comes within three seconds, that tab stays silent.
- On `hello` the page asks the person whether `client.name` may control GladOffice. The
  answer holds until the page loads again. `list_tools` and `call` need it.
- `reply` is `{"ok": true, "value": …}` or `{"ok": false, "code": …, "message": …}`. The
  codes are `invalid`, `unsupported`, `forbidden`, `stale`, `busy`, `timeout` and
  `disposed`.
- The app sends `bye` when the person disconnects you or the tab closes. Connect again only
  when the person asks for it.
- A message of another `v` is answered with `bye` and the reason `unsupported-version`.

The tools are the ones the app's own AI panel uses. `tab_inspect` describes a tab's document and
its operations, `tab_execute` runs them, and an edit goes into the document's undo history. See
[agent-rpc.md](../spec/agent-rpc.md) for every tool.

## An example

This Node program lists the open GladOffice tabs. Save it as `tabs.mjs` and run
`node tabs.mjs` on Linux or macOS. To stay short it does not look for a socket under `/tmp`
([Find an app](#find-an-app)).

```js
import { existsSync, readdirSync } from 'node:fs'
import { connect } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'

const run = process.env.XDG_RUNTIME_DIR
const directory =
  process.platform === 'darwin'
    ? join(homedir(), 'Library/Caches/GladOffice/run')
    : run
      ? join(run, 'gladoffice')
      : join(homedir(), '.cache/gladoffice/run')

const files = existsSync(directory) ? readdirSync(directory) : []
for (const name of files.filter((file) => file.endsWith('.sock'))) {
  const socket = connect(join(directory, name))
  let text = ''
  socket.on('error', () => console.log(`${name}: not running`))
  socket.on('connect', () => socket.write('{"v":1,"type":"pages","id":"1"}\n'))
  socket.on('data', (data) => {
    text += data
    if (!text.includes('\n')) return
    console.log(name, JSON.parse(text.slice(0, text.indexOf('\n'))).pages)
    socket.end()
  })
}
```

In TypeScript, `@gladoffice/bridge-protocol` in the repository has the message types, a
validator and the search for running apps ([npm packages](npm-packages.md)).

## Who may connect

On Linux and macOS the directory belongs to one user of the computer, so only that user's
programs reach the socket. The person allows each program by name and can disconnect it at any
time from the header. A program gets the open documents and the tools above, never the settings
or the AI keys. See [Security](../../SECURITY.md).
