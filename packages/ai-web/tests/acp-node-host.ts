// SPDX-License-Identifier: Apache-2.0
// A test-only agent host: starts e2e/fixtures/acp/fake-acp-agent.mjs with node, without a
// shell, and moves its lines (docs/spec/ai-acp.md). Never a package export.
import { spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import type { AgentHost, AgentHostMcp } from '@gladoffice/platform'
import { splitCommandLine } from '@gladoffice/bridge-protocol/local-agents'

const FAKE_AGENT = fileURLToPath(
  new URL('../../../e2e/fixtures/acp/fake-acp-agent.mjs', import.meta.url),
)
export const TEST_MCP: AgentHostMcp = {
  name: 'gladoffice',
  command: '/nonexistent/gladoffice',
  args: ['mcp'],
  env: [{ name: 'GLADOFFICE_LIVE_PAGE', value: 'page-1' }],
}

interface NodeHost extends AgentHost {
  /** Every program started, and whether it is still running. */
  readonly started: { command: string; args: string[]; child: ChildProcess }[]
  running(): number
}

/**
 * The custom agent is ticked with the command line `custom` (the host's own settings, as
 * the extension's): 'fake <args>' runs the fake agent with `args`, any other program is
 * not found; every other agent is refused (not ticked).
 */
export function nodeAgentHost(
  options: { mcp?: AgentHostMcp | null; custom?: string } = {},
): NodeHost {
  const [command = '', ...args] = splitCommandLine(options.custom ?? 'fake') ?? []
  const started: NodeHost['started'] = []
  const alive = new Set<ChildProcess>()
  return {
    started,
    running: () => alive.size,
    async probe() {
      return {
        enabled: true,
        found: [{ entry: 'custom', path: command === 'fake' ? FAKE_AGENT : null }],
        mcp: true,
      }
    },
    async start(entry, onEvent) {
      if (entry !== 'custom') throw new Error('refused')
      if (command !== 'fake') throw new Error('not-found')
      const child = spawn(process.execPath, [FAKE_AGENT, ...args], {
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      started.push({ command, args, child })
      alive.add(child)
      createInterface({ input: child.stdout! }).on('line', (line) =>
        onEvent({ type: 'line', line }),
      )
      // stderr is read and dropped, as a real host does
      child.stderr!.resume()
      let stopped = false
      child.on('exit', (code) => {
        alive.delete(child)
        onEvent({ type: 'exit', code, reason: stopped ? 'stopped' : 'exited' })
      })
      return {
        cwd: '/tmp/agent-work',
        mcp: options.mcp === undefined ? TEST_MCP : options.mcp,
        send: (line) => void child.stdin!.write(line + '\n'),
        stop() {
          stopped = true
          child.stdin!.end()
          setTimeout(() => child.kill(), 2000).unref()
        },
      }
    },
  }
}
