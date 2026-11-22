// SPDX-License-Identifier: Apache-2.0
import { join } from 'node:path'
import { isSea } from 'node:sea'
import { gladofficeConfigDir } from '../config-dir'
import { launcherPath } from '../resources'
import { browserLabel, parentProcessName, runBridgeHost } from '../live/relay'
import { liveDirectory } from '../live/client'
import type { CommandDef } from '../registry'

export const bridgeHostCommand: CommandDef = {
  name: 'bridge-host',
  summary:
    'The browser bridge relay (host only: the browser starts it through the native messaging host `mcp install` registers). It relays between the GladOffice extension on stdin/stdout and `gladoffice live` / MCP clients on a local socket, and exits when the browser closes stdin.',
  usage: 'bridge-host [-- <arguments from the browser>]',
  quiet: true,
  async run(args, ctx) {
    const stop = new AbortController()
    const onSignal = () => stop.abort()
    process.once('SIGTERM', onSignal)
    process.once('SIGINT', onSignal)
    try {
      await runBridgeHost({
        input: process.stdin,
        output: process.stdout,
        dir: liveDirectory(ctx.env),
        label: browserLabel(args.positionals, parentProcessName()),
        signal: stop.signal,
        agents: {
          workDir: join(gladofficeConfigDir(ctx.env), 'agent-work'),
          // names itself as `mcp install` does: the packaged connector, or Node with the launcher
          mcp: isSea()
            ? { command: process.execPath, args: ['mcp'] }
            : { command: process.execPath, args: [launcherPath(), 'mcp'] },
          env: ctx.env,
        },
        log: ctx.log,
      })
    } finally {
      process.removeListener('SIGTERM', onSignal)
      process.removeListener('SIGINT', onSignal)
    }
    return { summary: 'bridge host stopped' }
  },
}
