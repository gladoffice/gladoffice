// SPDX-License-Identifier: Apache-2.0
/**
 * The web agent host (docs/spec/ai-acp.md, Agent host messages): `bridge-host` finds,
 * starts and stops the user's own ACP agent for a page and moves its JSON-RPC lines.
 * It parses ACP only to pin a page's lines to its own MCP server and folder
 * (`pinAgentLine`, docs/spec/ai-acp.md, Pinned lines). Agents are keyed by the page (`pageId`, stamped by the extension)
 * and the id the page chose. It starts only what the extension resolved from the user's
 * settings (`run`), and a built-in agent only with its own program from the shared list
 * (docs/spec/ai-acp.md, Where the settings live).
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { accessSync, chmodSync, constants, mkdirSync, statSync } from 'node:fs'
import path from 'node:path'
import {
  AGENT_PANEL_CLIENT,
  MAX_AGENT_LINE,
  MAX_AGENT_PENDING,
  MAX_AGENTS_PER_HOST,
  MAX_AGENTS_PER_PAGE,
  isBuiltInRun,
  message,
  pinAgentLine,
  type AgentExitReason,
  type AgentMcpServer,
  type AgentMessage,
  type AgentProgram,
  type BridgeMessage,
} from '@gladoffice/bridge-protocol'
import { isWindowsBatch, resolveNpmWrapper } from './npm-wrapper'

/** How long a stopped agent has after its stdin closes before it is killed. */
const STOP_GRACE_MS = 2000

/** How this program starts `gladoffice mcp` (absolute `command`), or null when it cannot. */
export interface McpCommand {
  command: string
  args: string[]
}

interface AgentHostOptions {
  /** Sends a message toward the browser (it carries the page's `pageId`). */
  send(msg: BridgeMessage): void
  /** The host's environment: the PATH to search, passed on to agents unchanged. */
  env: NodeJS.ProcessEnv
  /** The folder agents run in; created user-only on the first start. */
  workDir: string
  /** The connector entry agents get; null: `agent_found.mcp` false, `agent_started.mcp` null. */
  mcp: McpCommand | null
  /** The endpoint's pid (`GLADOFFICE_LIVE_APP`). */
  pid: number
  log?: (message: string) => void
  /** Default `process.platform` (tests). */
  platform?: NodeJS.Platform
}

interface AgentHost {
  /** A page's `agent_probe`, `agent_start`, `agent_line` or `agent_stop`, resolved by the extension. */
  handle(msg: AgentMessage): void
  /** Stops every agent; resolves once all have ended. */
  stopAll(): Promise<void>
}

/**
 * A program's absolute path: an absolute path as it is when it is an executable file, a
 * bare name from the PATH (with PATHEXT on Windows), anything else null.
 */
export function findProgram(
  command: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): string | null {
  const p = platform === 'win32' ? path.win32 : path.posix
  if (p.isAbsolute(command)) return isProgram(command, platform) ? command : null
  if (command.includes('/') || (platform === 'win32' && command.includes('\\'))) return null
  const dirs = (env.PATH ?? env.Path ?? '').split(p.delimiter).filter(Boolean)
  const exts =
    platform === 'win32' ? (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean) : []
  const names =
    platform === 'win32' && !exts.some((e) => command.toLowerCase().endsWith(e.toLowerCase()))
      ? exts.map((e) => command + e)
      : [command]
  for (const dir of dirs) {
    if (!p.isAbsolute(dir)) continue
    for (const name of names) {
      const file = p.join(dir, name)
      if (isProgram(file, platform)) return file
    }
  }
  return null
}

function isProgram(file: string, platform: NodeJS.Platform): boolean {
  try {
    if (!statSync(file).isFile()) return false
    if (platform !== 'win32') accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

interface Running {
  pageId: string
  agent: string
  child: ChildProcess
  /** Its MCP entry, fixed at start: what `agent_started.mcp` says and every line is pinned to. */
  mcp: AgentMcpServer | null
  /** Set once the host ends it: how `agent_exit` says it ended. */
  ending?: AgentExitReason
  timer?: ReturnType<typeof setTimeout>
  ended: Promise<void>
}

/**
 * Calls `onLine` with each newline-ended line of a byte stream (without `\n` or `\r\n`);
 * `onTooLarge` once a line grows past `max` bytes.
 */
export function createByteLineSplitter(
  max: number,
  onLine: (line: string) => void,
  onTooLarge: () => void,
): (chunk: Buffer) => void {
  let parts: Buffer[] = []
  let size = 0
  let over = false
  return (chunk) => {
    if (over) return
    let start = 0
    for (let at = chunk.indexOf(10); at !== -1; at = chunk.indexOf(10, start)) {
      const piece = chunk.subarray(start, at)
      start = at + 1
      if (size + piece.length > max) {
        over = true
        onTooLarge()
        return
      }
      let line = Buffer.concat([...parts, piece]).toString('utf8')
      parts = []
      size = 0
      if (line.endsWith('\r')) line = line.slice(0, -1)
      if (line) onLine(line)
    }
    const rest = chunk.subarray(start)
    if (size + rest.length > max) {
      over = true
      onTooLarge()
      return
    }
    if (rest.length) {
      parts.push(rest)
      size += rest.length
    }
  }
}

export function createAgentHost(o: AgentHostOptions): AgentHost {
  const platform = o.platform ?? process.platform
  const log = o.log ?? (() => {})
  const agents = new Map<string, Running>()
  const keyOf = (pageId: string, agent: string) => `${pageId}\n${agent}`
  const ofPage = (pageId: string) => [...agents.values()].filter((a) => a.pageId === pageId)
  let workReady = false

  const exit = (pageId: string, agent: string, reason: AgentExitReason, code: number | null) =>
    o.send(message({ type: 'agent_exit', agent, code, reason, pageId }))

  const mcpFor = (pageId: string): AgentMcpServer | null =>
    o.mcp && {
      name: 'gladoffice',
      command: o.mcp.command,
      args: [...o.mcp.args],
      env: [
        { name: 'GLADOFFICE_LIVE_APP', value: String(o.pid) },
        { name: 'GLADOFFICE_LIVE_PAGE', value: pageId },
        { name: 'GLADOFFICE_LIVE_CLIENT', value: AGENT_PANEL_CLIENT },
        // this run's own: the page welcomes the panel's name only with it (The approval prompt)
        { name: 'GLADOFFICE_LIVE_TOKEN', value: randomBytes(16).toString('hex') },
      ],
    }

  const prepareWorkDir = () => {
    if (workReady) return
    mkdirSync(o.workDir, { recursive: true, mode: 0o700 })
    if (platform !== 'win32') chmodSync(o.workDir, 0o700)
    workReady = true
  }

  function stop(running: Running, reason: AgentExitReason) {
    if (running.ending) return
    running.ending = reason
    // closes its stdin at once: input it has not read yet is dropped, never waited for
    running.child.stdin?.destroy()
    const kill = () => {
      if (running.child.exitCode !== null || running.child.signalCode !== null) return
      if (platform === 'win32' && running.child.pid !== undefined)
        spawn('taskkill', ['/T', '/F', '/PID', String(running.child.pid)], {
          stdio: 'ignore',
          windowsHide: true,
        }).on('error', () => running.child.kill())
      else running.child.kill('SIGKILL')
    }
    if (platform === 'win32') kill()
    else {
      running.timer = setTimeout(kill, STOP_GRACE_MS)
      running.timer.unref?.()
    }
  }

  /** What to spawn for a found program: on Windows an npm wrapper becomes node and its script. */
  const spawnable = (program: string, args: string[]): AgentProgram | null =>
    platform === 'win32' && isWindowsBatch(program)
      ? resolveNpmWrapper(program, args, { node: () => findProgram('node', o.env, platform) })
      : { command: program, args }

  function start(pageId: string, agent: string, command: string, args: string[]) {
    const key = keyOf(pageId, agent)
    if (
      agents.has(key) ||
      ofPage(pageId).length >= MAX_AGENTS_PER_PAGE ||
      agents.size >= MAX_AGENTS_PER_HOST
    )
      return exit(pageId, agent, 'failed', null)
    const program = findProgram(command, o.env, platform)
    if (!program) return exit(pageId, agent, 'not-found', null)
    // never a .cmd or .bat through cmd: only an npm wrapper, as node and its script
    const target = spawnable(program, args)
    if (!target) return exit(pageId, agent, 'failed', null)
    let child: ChildProcess
    try {
      prepareWorkDir()
      // no shell: the program and its arguments go to the system as they are
      child = spawn(target.command, target.args, {
        cwd: o.workDir,
        env: o.env,
        stdio: ['pipe', 'pipe', 'ignore'],
        shell: false,
        windowsHide: true,
      })
    } catch (error) {
      log(
        `bridge-host: an agent could not start: ${(error as NodeJS.ErrnoException).code ?? 'error'}`,
      )
      return exit(pageId, agent, 'failed', null)
    }
    let started = false
    let finished!: () => void
    const running: Running = {
      pageId,
      agent,
      child,
      mcp: mcpFor(pageId),
      ended: new Promise<void>((resolve) => (finished = resolve)),
    }
    agents.set(key, running)
    child.stdin?.on('error', () => {})
    child.once('spawn', () => {
      started = true
      o.send(message({ type: 'agent_started', agent, cwd: o.workDir, mcp: running.mcp, pageId }))
    })
    child.stdout?.on(
      'data',
      createByteLineSplitter(
        MAX_AGENT_LINE,
        (line) => {
          if (!running.ending) o.send(message({ type: 'agent_line', agent, line, pageId }))
        },
        () => stop(running, 'too-large'),
      ),
    )
    let gone = false
    const end = (code: number | null) => {
      if (gone) return
      gone = true
      if (running.timer) clearTimeout(running.timer)
      if (agents.get(key) === running) agents.delete(key)
      if (!started) exit(pageId, agent, 'failed', null)
      else if (running.ending) exit(pageId, agent, running.ending, null)
      else exit(pageId, agent, 'exited', code)
      finished()
    }
    child.once('error', (error: NodeJS.ErrnoException) => {
      log(`bridge-host: an agent failed: ${error.code ?? 'error'}`)
      if (!started) end(null)
    })
    child.once('close', (code) => end(code))
  }

  return {
    handle(msg) {
      const pageId = msg.pageId
      if (!pageId) return log(`bridge-host: dropped ${msg.type} without a page`)
      switch (msg.type) {
        case 'agent_probe': {
          // only the extension's resolved form; a built-in agent only with its own program
          const runs = (msg.runs ?? []).filter(
            (run) => run.entry === 'custom' || isBuiltInRun(run.entry, run),
          )
          return o.send(
            message({
              type: 'agent_found',
              id: msg.id,
              enabled: msg.runs !== undefined,
              found: runs.map((run) => ({
                entry: run.entry,
                path: findProgram(run.command, o.env, platform),
              })),
              mcp: o.mcp !== null,
              pageId,
            }),
          )
        }
        case 'agent_start': {
          const run = msg.run
          if (!run || (msg.entry !== 'custom' && !isBuiltInRun(msg.entry, run))) {
            log(`bridge-host: refused a start that the extension did not resolve`)
            return exit(pageId, msg.agent, 'refused', null)
          }
          return start(pageId, msg.agent, run.command, run.args)
        }
        case 'agent_options':
          return
        case 'agent_line': {
          const running = agents.get(keyOf(pageId, msg.agent))
          if (!running || running.ending) return
          const pinned = pinAgentLine(msg.line, { mcp: running.mcp, cwd: o.workDir })
          if (pinned === null)
            return log('bridge-host: dropped an agent line that is not a JSON object')
          const stdin = running.child.stdin
          if (!stdin) return
          // a slow reader cannot pile up the host's memory (Pending input)
          if (stdin.writableLength + Buffer.byteLength(pinned) + 1 > MAX_AGENT_PENDING)
            return stop(running, 'too-large')
          stdin.write(`${pinned}\n`)
          return
        }
        case 'agent_stop': {
          const chosen =
            msg.agent === undefined
              ? ofPage(pageId)
              : [agents.get(keyOf(pageId, msg.agent))].filter((a) => a !== undefined)
          for (const running of chosen) stop(running, 'stopped')
          return
        }
      }
    },
    async stopAll() {
      const all = [...agents.values()]
      for (const running of all) stop(running, 'stopped')
      await Promise.all(all.map((running) => running.ended))
    },
  }
}
