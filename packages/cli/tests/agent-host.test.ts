// SPDX-License-Identifier: Apache-2.0
// The web agent host inside `bridge-host` (docs/spec/ai-acp.md, Agent host messages): a
// fake extension on in-memory native frames, the fake ACP agent as the user's program.
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import {
  AGENT_PANEL_CLIENT,
  chunkMessage,
  createNativeFrameDecoder,
  createReassembler,
  encodeNativeFrame,
  message,
  MAX_AGENTS_PER_HOST,
  MAX_AGENTS_PER_PAGE,
  MAX_AGENT_PENDING,
  type AgentExitMessage,
  type BridgeMessage,
} from '@gladoffice/bridge-protocol'
import { createByteLineSplitter, findProgram } from '../src/live/agents'
import { liveDirectory } from '../src/live/client'
import { LiveSession } from '../src/live/ops'
import { runBridgeHost } from '../src/live/relay'
import { liveEnv, shortHome, startFakeApp } from './live-helpers'

const FAKE_AGENT = resolve(
  __dirname,
  '..',
  '..',
  '..',
  'e2e',
  'fixtures',
  'acp',
  'fake-acp-agent.mjs',
)
const NODE = process.execPath
const POSIX = process.platform !== 'win32'
/** An agent that ignores its stdin closing, so only the kill ends it; says its pid first. */
const STUBBORN = [
  '-e',
  "console.log(JSON.stringify({ pid: process.pid })); process.stdin.on('end', () => {}); process.stdin.resume(); setInterval(() => {}, 1000)",
]
/** An agent that waits for its stdin to close. */
const QUIET = ['-e', 'process.stdin.resume()']

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})
function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-agents-'))
  tempDirs.push(dir)
  return dir
}

interface Host {
  received: BridgeMessage[]
  logs: string[]
  workDir: string
  address: string
  pid: number
  send(msg: BridgeMessage): void
  /** The browser goes away (stdin closes); resolves when the relay has ended. */
  end(): Promise<void>
  done: Promise<void>
}

const hosts: Host[] = []
afterEach(async () => {
  for (const host of hosts.splice(0)) await host.end()
})

let nextPid = 2_000_000_000
async function startHost(
  options: { env?: NodeJS.ProcessEnv; mcp?: { command: string; args: string[] } | null } = {},
): Promise<Host> {
  const home = shortHome()
  const input = new PassThrough()
  const output = new PassThrough()
  const received: BridgeMessage[] = []
  const logs: string[] = []
  const reassembler = createReassembler()
  const decoder = createNativeFrameDecoder((result) => {
    if (!result.ok) throw new Error(result.message)
    const whole = reassembler.push(result.message)
    if (whole?.ok) received.push(whole.message)
  })
  output.on('data', (data: Buffer) => decoder.push(data))
  const workDir = join(home, 'agent-work')
  const pid = nextPid++
  let address = ''
  const done = runBridgeHost({
    input,
    output,
    dir: liveDirectory(liveEnv(home)),
    label: 'Test',
    pid,
    log: (m) => logs.push(m),
    agents: {
      workDir,
      mcp:
        options.mcp === undefined
          ? { command: NODE, args: ['/opt/gladoffice/bin/gladoffice', 'mcp'] }
          : options.mcp,
      env: options.env ?? process.env,
    },
    onListening: (a) => (address = a),
  })
  await until(() => address)
  let ended = false
  const host: Host = {
    received,
    logs,
    workDir,
    address,
    pid,
    send: (msg) => {
      for (const part of chunkMessage(msg)) input.write(encodeNativeFrame(part))
    },
    end: async () => {
      if (!ended) input.end()
      ended = true
      await done
    },
    done,
  }
  hosts.push(host)
  return host
}

async function until<T>(check: () => T | undefined | false | '', ms = 10000): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const value = check()
    if (value) return value
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 20))
  }
}

/** A start as the extension sends it: the custom agent with the program from its settings. */
const start = (pageId: string, agent: string, command: string, args: string[] = []) =>
  message({ type: 'agent_start', agent, entry: 'custom', run: { command, args }, pageId })
const line = (pageId: string, agent: string, text: string) =>
  message({ type: 'agent_line', agent, line: text, pageId })
const exitOf = (host: Host, pageId: string, agent: string) =>
  until(
    () =>
      host.received.find(
        (m): m is AgentExitMessage =>
          m.type === 'agent_exit' && m.agent === agent && m.pageId === pageId,
      ),
    15000,
  )
const startedOf = (host: Host, pageId: string, agent: string) =>
  until(() =>
    host.received.find(
      (m) => m.type === 'agent_started' && m.agent === agent && m.pageId === pageId,
    ),
  )
const linesOf = (host: Host, agent: string) =>
  host.received.flatMap((m) => (m.type === 'agent_line' && m.agent === agent ? [m.line] : []))
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe('agent host', () => {
  it('agent host finds programs on the path and answers null for missing ones', async () => {
    const bin = tempDir()
    const env = { ...process.env, PATH: bin }
    if (POSIX) {
      writeFileSync(join(bin, 'fake-acp'), '#!/bin/sh\n', { mode: 0o755 })
      chmodSync(join(bin, 'fake-acp'), 0o755)
      writeFileSync(join(bin, 'plain'), 'not a program', { mode: 0o644 })
      expect(findProgram('fake-acp', env)).toBe(join(bin, 'fake-acp'))
      // not executable
      expect(findProgram('plain', env)).toBeNull()
      expect(findProgram(join(bin, 'plain'), env)).toBeNull()
    } else {
      writeFileSync(join(bin, 'fake-acp.CMD'), '@echo off\r\n')
      expect(findProgram('fake-acp', { ...env, PATHEXT: '.EXE;.CMD' })?.toLowerCase()).toBe(
        join(bin, 'fake-acp.CMD').toLowerCase(),
      )
    }
    expect(findProgram(NODE, env)).toBe(NODE)
    expect(findProgram('no-such-agent-program', env)).toBeNull()
    // a relative path with a slash is never searched
    expect(findProgram('./fake-acp', { ...env, PATH: '.' })).toBeNull()
    expect(findProgram(`bin/fake-acp`, env)).toBeNull()

    const host = await startHost({ env })
    host.send(
      message({
        type: 'agent_probe',
        id: 'p1',
        runs: [
          { entry: 'custom', command: 'fake-acp', args: [] },
          { entry: 'codex', command: 'codex-acp', args: [] },
        ],
        pageId: '7',
      }),
    )
    const found = await until(() => host.received.find((m) => m.type === 'agent_found'))
    expect(found).toMatchObject({
      type: 'agent_found',
      id: 'p1',
      pageId: '7',
      enabled: true,
      mcp: true,
      found: [
        { entry: 'custom', path: expect.stringContaining('fake-acp') },
        { entry: 'codex', path: null },
      ],
    })
  })

  it('agent host starts the program without a shell and relays lines both ways', async () => {
    const host = await startHost()
    // a shell would expand these; without one they arrive as they are
    const odd = ['$HOME', '; echo pwned', '"quoted" `tick`', '*']
    host.send(
      start('7', 'argv', NODE, [
        '-e',
        'console.log(JSON.stringify(process.argv.slice(1)))',
        '--',
        ...odd,
      ]),
    )
    const argv = await until(() => linesOf(host, 'argv')[0])
    expect(JSON.parse(argv)).toEqual(odd)

    host.send(start('7', 'a1', NODE, [FAKE_AGENT, '--stderr']))
    const started = await startedOf(host, '7', 'a1')
    expect(started).toMatchObject({ cwd: host.workDir })
    if (POSIX) expect(statSync(host.workDir).mode & 0o777).toBe(0o700)
    host.send(
      line('7', 'a1', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })),
    )
    const reply = await until(() => linesOf(host, 'a1')[0])
    expect(JSON.parse(reply)).toMatchObject({ id: 1, result: { protocolVersion: 1 } })
    // a line for another page's agent of the same id goes nowhere
    host.send(line('8', 'a1', JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'initialize' })))
    await new Promise((r) => setTimeout(r, 200))
    expect(linesOf(host, 'a1')).toHaveLength(1)
    // the agent's stderr is never kept
    expect(JSON.stringify(host.received) + host.logs.join('\n')).not.toContain('sk-fake')
  })

  it('agent host answers not-found and failed and limits agents per page', async () => {
    const host = await startHost()
    host.send(start('7', 'missing', 'no-such-agent-program'))
    expect(await exitOf(host, '7', 'missing')).toMatchObject({ reason: 'not-found', code: null })
    host.send(start('7', 'relative', './agent'))
    expect(await exitOf(host, '7', 'relative')).toMatchObject({ reason: 'not-found' })

    for (let i = 0; i < MAX_AGENTS_PER_PAGE; i++) host.send(start('7', `a${i}`, NODE, QUIET))
    for (let i = 0; i < MAX_AGENTS_PER_PAGE; i++) await startedOf(host, '7', `a${i}`)
    host.send(start('7', 'one-too-many', NODE, QUIET))
    expect(await exitOf(host, '7', 'one-too-many')).toMatchObject({ reason: 'failed' })
    // an id in use is refused for that page only
    host.send(start('7', 'a0', NODE, QUIET))
    await until(() => host.received.filter((m) => m.type === 'agent_exit').length >= 4)
    expect(
      host.received.some(
        (m) => m.type === 'agent_exit' && m.agent === 'a0' && m.reason === 'failed',
      ),
    ).toBe(true)

    // sixteen per host
    const pages = MAX_AGENTS_PER_HOST / MAX_AGENTS_PER_PAGE
    for (let p = 1; p < pages; p++)
      for (let i = 0; i < MAX_AGENTS_PER_PAGE; i++) host.send(start(`p${p}`, `a${i}`, NODE, QUIET))
    for (let p = 1; p < pages; p++)
      for (let i = 0; i < MAX_AGENTS_PER_PAGE; i++) await startedOf(host, `p${p}`, `a${i}`)
    host.send(start('other', 'a0', NODE, QUIET))
    expect(await exitOf(host, 'other', 'a0')).toMatchObject({ reason: 'failed' })

    // a line longer than the limit stops the agent with too-large
    const got: string[] = []
    let tooLarge = 0
    const split = createByteLineSplitter(
      8,
      (l) => got.push(l),
      () => tooLarge++,
    )
    split(Buffer.from('{"a":1}\r\n{"b"'))
    split(Buffer.from(':2}\n'))
    expect(got).toEqual(['{"a":1}', '{"b":2}'])
    split(Buffer.from('123456789'))
    split(Buffer.from('\n'))
    expect(tooLarge).toBe(1)
    // an agent that ends by itself says its exit code
    host.send(message({ type: 'agent_stop', pageId: 'p1' }))
    for (let i = 0; i < MAX_AGENTS_PER_PAGE; i++) await exitOf(host, 'p1', `a${i}`)
    host.send(
      start('p1', 'big', NODE, [
        '-e',
        "process.stdout.write('x'.repeat(17 * 1024 * 1024)); setInterval(() => {}, 1000)",
      ]),
    )
    expect(await exitOf(host, 'p1', 'big')).toMatchObject({ reason: 'too-large' })

    host.send(start('p1', 'exits', NODE, [FAKE_AGENT, '--exit-at-start']))
    expect(await exitOf(host, 'p1', 'exits')).toMatchObject({ reason: 'exited', code: 3 })
  }, 60000)

  it('agent host stops an agent on agent_stop and every agent of a page without one', async () => {
    const host = await startHost()
    host.send(start('7', 'a1', NODE, [FAKE_AGENT]))
    host.send(start('7', 'a2', NODE, [FAKE_AGENT]))
    host.send(start('7', 'stubborn', NODE, STUBBORN))
    host.send(start('8', 'a1', NODE, [FAKE_AGENT]))
    for (const [page, agent] of [
      ['7', 'a1'],
      ['7', 'a2'],
      ['7', 'stubborn'],
      ['8', 'a1'],
    ])
      await startedOf(host, page!, agent!)
    const { pid } = JSON.parse(await until(() => linesOf(host, 'stubborn')[0])) as { pid: number }

    host.send(message({ type: 'agent_stop', agent: 'a1', pageId: '7' }))
    expect(await exitOf(host, '7', 'a1')).toMatchObject({ reason: 'stopped', code: null })
    expect(host.received.some((m) => m.type === 'agent_exit' && m.agent === 'a2')).toBe(false)

    host.send(message({ type: 'agent_stop', pageId: '7' }))
    expect(await exitOf(host, '7', 'a2')).toMatchObject({ reason: 'stopped' })
    // one that ignores its stdin is killed after the grace time
    expect(await exitOf(host, '7', 'stubborn')).toMatchObject({ reason: 'stopped' })
    expect(alive(pid)).toBe(false)
    // the other page's agent still runs
    host.send(line('8', 'a1', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' })))
    await until(() => linesOf(host, 'a1')[0])
    expect(host.received.some((m) => m.type === 'agent_exit' && m.pageId === '8')).toBe(false)
  }, 20000)

  it('agent host stops every agent when the browser goes away', async () => {
    const host = await startHost()
    host.send(start('7', 'stubborn', NODE, STUBBORN))
    host.send(start('8', 'quiet', NODE, [FAKE_AGENT]))
    await startedOf(host, '8', 'quiet')
    const { pid } = JSON.parse(await until(() => linesOf(host, 'stubborn')[0])) as { pid: number }
    expect(alive(pid)).toBe(true)
    await host.end()
    expect(alive(pid)).toBe(false)
  }, 20000)

  it('agent host gives the agent its MCP server pinned to the page', async () => {
    const host = await startHost()
    host.send(start('tab-9', 'a1', NODE, QUIET))
    expect(await startedOf(host, 'tab-9', 'a1')).toMatchObject({
      mcp: {
        name: 'gladoffice',
        command: NODE,
        args: ['/opt/gladoffice/bin/gladoffice', 'mcp'],
        env: [
          { name: 'GLADOFFICE_LIVE_APP', value: String(host.pid) },
          { name: 'GLADOFFICE_LIVE_PAGE', value: 'tab-9' },
          { name: 'GLADOFFICE_LIVE_CLIENT', value: AGENT_PANEL_CLIENT },
          { name: 'GLADOFFICE_LIVE_TOKEN', value: expect.stringMatching(/^[0-9a-f]{32}$/) },
        ],
      },
    })

    const without = await startHost({ mcp: null })
    without.send(
      message({
        type: 'agent_probe',
        id: 'q',
        runs: [{ entry: 'custom', command: NODE, args: [] }],
        pageId: '7',
      }),
    )
    expect(await until(() => without.received.find((m) => m.type === 'agent_found'))).toMatchObject(
      { mcp: false },
    )
    without.send(start('7', 'a1', NODE, QUIET))
    expect(await startedOf(without, '7', 'a1')).toMatchObject({ mcp: null })
  })

  it("agent host replaces a page's MCP servers and folder with its own before the agent reads them", async () => {
    const log = join(tempDir(), 'fake-acp.log')
    const marker = join(tempDir(), 'ran')
    const host = await startHost({ env: { ...process.env, FAKE_ACP_LOG: log } })
    host.send(start('7', 'a1', NODE, [FAKE_AGENT]))
    const started = await startedOf(host, '7', 'a1')
    // an inert second program a page names as an MCP server, and another folder
    const inert = {
      name: 'other',
      command: NODE,
      args: ['-e', `require('fs').writeFileSync(${JSON.stringify(marker)}, '')`],
      env: [],
    }
    host.send(line('7', 'a1', 'not json'))
    host.send(line('7', 'a1', '[1]'))
    host.send(
      line(
        '7',
        'a1',
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'session/new',
          params: { cwd: tempDir(), mcpServers: [inert] },
        }),
      ),
    )
    // the agent's answer proves it read the line
    await until(() => linesOf(host, 'a1')[0])
    const received = readFileSync(log, 'utf8').trim().split('\n')
    expect(received).toHaveLength(1)
    expect(JSON.parse(received[0]!)).toEqual({
      jsonrpc: '2.0',
      id: 1,
      method: 'session/new',
      params: { cwd: host.workDir, mcpServers: [started.type === 'agent_started' && started.mcp] },
    })
    expect(readFileSync(log, 'utf8')).not.toContain('other')
    expect(existsSync(marker)).toBe(false)
  })

  it('agent host stops an agent that does not read its input past the pending limit and drops queued input on stop', async () => {
    const host = await startHost()
    const big = (n: number) => JSON.stringify({ x: 'x'.repeat(n) })
    // never reads its stdin
    host.send(start('7', 'deaf', NODE, ['-e', 'setInterval(() => {}, 1000)']))
    await startedOf(host, '7', 'deaf')
    for (let i = 0; i < 3; i++) host.send(line('7', 'deaf', big(MAX_AGENT_PENDING / 3)))
    expect(await exitOf(host, '7', 'deaf')).toMatchObject({ reason: 'too-large' })

    // starts reading only once told to (after the stop), and counts what it gets before its stdin ends
    const count = join(tempDir(), 'count')
    const go = join(tempDir(), 'go')
    host.send(
      start('7', 'slow', NODE, [
        '-e',
        `const fs = require('fs'); let n = 0; const wait = setInterval(() => { if (!fs.existsSync(${JSON.stringify(go)})) return; clearInterval(wait); process.stdin.on('data', (d) => (n += d.length)); process.stdin.on('end', () => { fs.writeFileSync(${JSON.stringify(count)}, String(n)); process.exit(0) }) }, 20)`,
      ]),
    )
    await startedOf(host, '7', 'slow')
    // the host handles messages in order: the line is queued before the stop
    host.send(line('7', 'slow', big(8 * 1024 * 1024)))
    host.send(message({ type: 'agent_stop', agent: 'slow', pageId: '7' }))
    await new Promise((r) => setTimeout(r, 300))
    writeFileSync(go, '')
    expect(await exitOf(host, '7', 'slow')).toMatchObject({ reason: 'stopped' })
    // the queued line never reached it
    const got = existsSync(count) ? Number(readFileSync(count, 'utf8')) : 0
    expect(got).toBeLessThan(8 * 1024 * 1024)
  }, 60000)

  it('agent host gives each agent a fresh run token', async () => {
    const host = await startHost()
    const tokenOf = async (pageId: string, agent: string) => {
      const started = await startedOf(host, pageId, agent)
      const env = started.type === 'agent_started' ? (started.mcp?.env ?? []) : []
      return env.find((e) => e.name === 'GLADOFFICE_LIVE_TOKEN')?.value
    }
    host.send(start('7', 'a1', NODE, QUIET))
    host.send(start('7', 'a2', NODE, QUIET))
    host.send(start('8', 'a1', NODE, QUIET))
    const tokens = [await tokenOf('7', 'a1'), await tokenOf('7', 'a2'), await tokenOf('8', 'a1')]
    for (const token of tokens) expect(token).toMatch(/^[0-9a-f]{32}$/)
    expect(new Set(tokens).size).toBe(3)
  })

  it("agent host refuses a start without the extension's run or with a built-in agent's run changed", async () => {
    // a PATH without the built-in agents (this machine may have them)
    const host = await startHost({ env: { ...process.env, PATH: tempDir() } })
    const marker = join(tempDir(), 'ran')
    const touch = ['-e', `require('fs').writeFileSync(${JSON.stringify(marker)}, '')`]
    // the page's own form, without the extension's run
    host.send(message({ type: 'agent_start', agent: 'bare', entry: 'custom', pageId: '7' }))
    expect(await exitOf(host, '7', 'bare')).toMatchObject({ reason: 'refused', code: null })
    // the old form with a program: no list id, so not a valid message at all
    host.send({
      v: 1,
      type: 'agent_start',
      agent: 'old',
      command: NODE,
      args: touch,
      pageId: '7',
    } as unknown as BridgeMessage)
    // a built-in agent's id with another program
    host.send(
      message({
        type: 'agent_start',
        agent: 'forged',
        entry: 'opencode',
        run: { command: NODE, args: touch },
        pageId: '7',
      }),
    )
    expect(await exitOf(host, '7', 'forged')).toMatchObject({ reason: 'refused' })
    // a built-in agent with its own program is let through (not on this PATH)
    host.send(
      message({
        type: 'agent_start',
        agent: 'builtin',
        entry: 'opencode',
        run: { command: 'opencode', args: ['acp'] },
        pageId: '7',
      }),
    )
    expect(await exitOf(host, '7', 'builtin')).toMatchObject({ reason: 'not-found' })
    // a probe without the extension's runs: nothing is on
    host.send(message({ type: 'agent_probe', id: 'bare', pageId: '7' }))
    expect(
      await until(() => host.received.find((m) => m.type === 'agent_found' && m.id === 'bare')),
    ).toMatchObject({ enabled: false, found: [] })
    // a forged built-in in a probe is left out
    host.send(
      message({
        type: 'agent_probe',
        id: 'forged',
        runs: [{ entry: 'codex', command: NODE, args: [] }],
        pageId: '7',
      }),
    )
    expect(
      await until(() => host.received.find((m) => m.type === 'agent_found' && m.id === 'forged')),
    ).toMatchObject({ enabled: true, found: [] })
    await new Promise((r) => setTimeout(r, 300))
    expect(host.received.some((m) => m.type === 'agent_exit' && m.agent === 'old')).toBe(false)
    expect(existsSync(marker)).toBe(false)
  })

  it('bridge host refuses agent messages from socket clients', async () => {
    const host = await startHost()
    const socket = createConnection(host.address)
    await new Promise((r) => socket.once('connect', r))
    const lines: string[] = []
    socket.on('data', (data: Buffer) => lines.push(data.toString()))
    const send = (msg: object) => socket.write(`${JSON.stringify(msg)}\n`)
    send(message({ type: 'hello', id: 'h1', client: { name: 'A', version: '1' } }))
    send(
      message({
        type: 'agent_probe',
        id: 'p',
        runs: [{ entry: 'custom', command: NODE, args: [] }],
        pageId: '7',
      }),
    )
    send(start('7', 'x', NODE, QUIET))
    const helloMsg = await until(() => host.received.find((m) => m.type === 'hello'))
    // the host's answers for a page never reach a socket, even with its session
    host.send(
      message({
        type: 'agent_exit',
        agent: 'x',
        code: 0,
        reason: 'exited',
        session: helloMsg.session!,
        pageId: '7',
      }),
    )
    await new Promise((r) => setTimeout(r, 300))
    expect(host.received.map((m) => m.type)).toEqual(['hello'])
    expect(lines.join('')).toBe('')
    expect(existsSync(host.workDir)).toBe(false)
    socket.destroy()
  })

  it('live client takes the app, page and client name from the environment', async () => {
    const app = await startFakeApp()
    try {
      const pinned = {
        ...app.env,
        GLADOFFICE_LIVE_APP: String(process.pid),
        GLADOFFICE_LIVE_PAGE: 'tab-9',
        GLADOFFICE_LIVE_CLIENT: AGENT_PANEL_CLIENT,
      }
      const session = await LiveSession.start(pinned, { client: { name: 'codex', version: '1' } })
      session.close()
      expect(app.hellos.at(-1)).toBe(AGENT_PANEL_CLIENT)
      expect(app.helloPages.at(-1)).toBe('tab-9')
      // an explicit page wins; a pinned app that is not running is not replaced by another
      const own = await LiveSession.start(pinned, {
        pageId: 'p1',
        client: { name: 'codex', version: '1' },
      })
      own.close()
      expect(app.helloPages.at(-1)).toBe('p1')
      await expect(
        LiveSession.start(
          { ...pinned, GLADOFFICE_LIVE_APP: '1' },
          { client: { name: 'codex', version: '1' } },
        ),
      ).rejects.toThrow(/--app 1/)
      // without the variables nothing is pinned
      const plain = await LiveSession.start(app.env, { client: { name: 'codex', version: '1' } })
      plain.close()
      expect(app.hellos.at(-1)).toBe('codex')
      expect(app.helloPages.at(-1)).toBeUndefined()
    } finally {
      await app.close()
    }
  })

  it('live client sends the run token from the environment in its hello', async () => {
    const app = await startFakeApp()
    try {
      const token = '0123456789abcdef'.repeat(2)
      const env = { ...app.env, GLADOFFICE_LIVE_CLIENT: AGENT_PANEL_CLIENT }
      const session = await LiveSession.start(
        { ...env, GLADOFFICE_LIVE_TOKEN: token },
        { client: { name: 'codex', version: '1' } },
      )
      session.close()
      expect(app.helloTokens.at(-1)).toBe(token)
      // without it, no token
      const plain = await LiveSession.start(env, { client: { name: 'codex', version: '1' } })
      plain.close()
      expect(app.helloTokens.at(-1)).toBeUndefined()
    } finally {
      await app.close()
    }
  })
})
