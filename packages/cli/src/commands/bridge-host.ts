// SPDX-License-Identifier: Apache-2.0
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
        log: ctx.log,
      })
    } finally {
      process.removeListener('SIGTERM', onSignal)
      process.removeListener('SIGINT', onSignal)
    }
    return { summary: 'bridge host stopped' }
  },
}
