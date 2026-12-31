// SPDX-License-Identifier: Apache-2.0
// `gladoffice bridge-host` as the browser runs it: a child process with a fake extension
// on stdin/stdout and socket clients on its endpoint (docs/spec/browser-bridge.md, CLI).
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createConnection, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { afterEach, beforeAll, describe, expect, it, afterAll } from 'vitest'
import {
  chunkMessage,
  createLineDecoder,
  createNativeFrameDecoder,
  createReassembler,
  encodeNativeFrame,
  FIREFOX_EXTENSION_ID,
  message,
  NATIVE_MAX_FRAME_BYTES,
  type BridgeMessage,
} from '@gladoffice/bridge-protocol'
import {
  ensureEndpointDirectory,
  listEndpoints,
  writeEndpointManifest,
} from '@gladoffice/bridge-protocol/node'
import { liveDirectory } from '../src/live/client'
import { browserLabel } from '../src/live/relay'
import { liveEnv, shortHome } from './live-helpers'

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const SRC = resolve(__dirname, '..', 'src')
let entry: string

beforeAll(async () => {
  // the command as bin/gladoffice runs it, without bundling the whole CLI
  const dir = tempDir('gladoffice-relay-')
  const source = join(dir, 'entry.ts')
  writeFileSync(
    source,
    `import { bridgeHostCommand } from ${JSON.stringify(join(SRC, 'commands', 'bridge-host.ts'))}
await bridgeHostCommand.run(
  { positionals: process.argv.slice(2), flags: {} },
  { cwd: process.cwd(), env: process.env, log: (m) => process.stderr.write(m + '\\n'), warn() {} },
)
process.exit(0)
`,
  )
  entry = join(dir, 'relay.mjs')
  await build({
    entryPoints: [source],
    outfile: entry,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'warning',
    absWorkingDir: resolve(__dirname, '..'),
  })
})

interface Relay {
  child: ChildProcessWithoutNullStreams
  env: NodeJS.ProcessEnv
  dir: string
  /** Messages the relay wrote to stdout, reassembled. */
  received: BridgeMessage[]
  send(msg: BridgeMessage): void
  exited: Promise<number | null>
}

const relays: Relay[] = []
afterEach(() => {
  for (const relay of relays.splice(0)) relay.child.kill()
})

async function until<T>(check: () => T | undefined | false, ms = 10000): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const value = check()
    if (value) return value
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 20))
  }
}

async function startRelay(args: string[] = [], home = shortHome()): Promise<Relay> {
  const env = { ...liveEnv(home), PATH: process.env.PATH ?? '' }
  const child = spawn(process.execPath, [entry, ...args], { env, stdio: 'pipe' })
  const received: BridgeMessage[] = []
  const reassembler = createReassembler()
  const decoder = createNativeFrameDecoder((result) => {
    if (!result.ok) throw new Error(result.message)
    const whole = reassembler.push(result.message)
    if (whole?.ok) received.push(whole.message)
  })
  child.stdout.on('data', (data: Buffer) => decoder.push(data))
  child.stderr.on('data', () => {})
  const exited = new Promise<number | null>((done) => child.on('exit', (code) => done(code)))
  const relay: Relay = {
    child,
    env,
    dir: liveDirectory(env),
    received,
    send: (msg) => {
      for (const part of chunkMessage(msg)) child.stdin.write(encodeNativeFrame(part))
    },
    exited,
  }
  relays.push(relay)
  await waitForEndpoint(relay)
  return relay
}

async function waitForEndpoint(relay: Relay) {
  const end = Date.now() + 10000
  while (Date.now() < end) {
    const found = (await listEndpoints(relay.dir)).find((e) => e.pid === relay.child.pid)
    if (found) return found
    await new Promise((r) => setTimeout(r, 20))
  }
  throw new Error('the relay did not publish its endpoint')
}

interface Client {
  socket: Socket
  lines: BridgeMessage[]
  send(msg: BridgeMessage | Record<string, unknown>): void
  closed: Promise<void>
}

async function connectClient(relay: Relay): Promise<Client> {
  const endpoint = (await listEndpoints(relay.dir)).find((e) => e.pid === relay.child.pid)!
  const socket = createConnection(endpoint.address)
  await new Promise((r) => socket.once('connect', r))
  const lines: BridgeMessage[] = []
  const decoder = createLineDecoder((result) => {
    if (result.ok) lines.push(result.message)
  })
  socket.on('data', (data: Buffer) => decoder.push(data))
  return {
    socket,
    lines,
    send: (msg) => socket.write(`${JSON.stringify(msg)}\n`),
    closed: new Promise((r) => socket.on('close', () => r())),
  }
}

const hello = (name: string) => message({ type: 'hello', id: 'h1', client: { name, version: '1' } })

describe('gladoffice bridge-host', () => {
  it('bridge host relays sessions between sockets and native frames', async () => {
    const relay = await startRelay()
    const a = await connectClient(relay)
    const b = await connectClient(relay)
    a.send(hello('A'))
    b.send({ ...hello('B'), session: 'forged' })
    // only client → page types pass; hop C and D types are dropped
    a.send(message({ type: 'page_ready' }))
    a.send(message({ type: 'chunk', id: 'x', seq: 0, last: true, data: '{}' }))
    const hellos = await until(() =>
      relay.received.length >= 2 ? relay.received.filter((m) => m.type === 'hello') : undefined,
    )
    expect(hellos).toHaveLength(2)
    const sessionOf = (name: string) =>
      hellos.find((m) => m.type === 'hello' && m.client.name === name)!.session!
    const [sa, sb] = [sessionOf('A'), sessionOf('B')]
    expect(sa).toBeTruthy()
    expect(sb).not.toBe('forged')
    expect(sa).not.toBe(sb)

    relay.send(
      message({
        type: 'welcome',
        id: 'h1',
        app: { kind: 'web', version: 't', controlVersion: 1 },
        session: sb,
        pageId: '7',
      }),
    )
    const welcome = await until(() => b.lines[0])
    expect(welcome).toEqual({
      v: 1,
      type: 'welcome',
      id: 'h1',
      app: { kind: 'web', version: 't', controlVersion: 1 },
      pageId: '7',
    })
    // a message for an unknown session, or none, goes nowhere
    relay.send(message({ type: 'denied', id: 'h1', reason: 'declined', session: 'nobody' }))
    relay.send(message({ type: 'denied', id: 'h1', reason: 'declined' }))
    // a malformed call from a client is answered on its own socket, not forwarded
    a.send({ v: 1, type: 'call', id: 'c1', tool: '', input: {} })
    const invalid = await until(() => a.lines.find((m) => m.type === 'result'))
    expect(invalid).toMatchObject({ id: 'c1', reply: { ok: false, code: 'invalid' } })
    expect(a.lines).toHaveLength(1)

    a.socket.end()
    const bye = await until(() => relay.received.find((m) => m.type === 'bye'))
    expect(bye).toEqual({ v: 1, type: 'bye', reason: 'closed', session: sa })
    expect(relay.received.filter((m) => m.type === 'call')).toEqual([])
    expect(relay.received.some((m) => m.type === 'page_ready' || m.type === 'chunk')).toBe(false)
  })

  it('bridge host and the desktop endpoint accept open_check from socket clients', async () => {
    const relay = await startRelay()
    const client = await connectClient(relay)
    // no hello: an open check never asks the user
    client.send(message({ type: 'open_check', id: 'o1', path: '/home/u/a.docx' }))
    const check = await until(() => relay.received.find((m) => m.type === 'open_check'))
    expect(check).toMatchObject({ type: 'open_check', id: 'o1', path: '/home/u/a.docx' })
    relay.send(
      message({
        type: 'open_status',
        id: 'o1',
        open: [{ pageId: '7', tabId: 't1', title: 'a.docx', dirty: false }],
        session: check.session!,
      }),
    )
    const status = await until(() => client.lines.find((m) => m.type === 'open_status'))
    expect(status).toEqual({
      v: 1,
      type: 'open_status',
      id: 'o1',
      open: [{ pageId: '7', tabId: 't1', title: 'a.docx', dirty: false }],
    })
  })

  it('an older connector takes the incomplete open_status and leaves; the whole one is dropped', async () => {
    const relay = await startRelay()
    const old = await connectClient(relay)
    old.send(message({ type: 'open_check', id: 'o1', path: '/home/u/a.docx' }))
    const check = await until(() => relay.received.find((m) => m.type === 'open_check'))
    const status = message({ type: 'open_status', id: 'o1', open: [], session: check.session! })
    relay.send({ ...status, incomplete: true } as BridgeMessage)
    // version 1 ignores a property it does not know
    expect(await until(() => old.lines.find((m) => m.type === 'open_status'))).toMatchObject({
      id: 'o1',
      open: [],
    })
    old.socket.end()
    await until(() => relay.received.find((m) => m.type === 'bye'))
    relay.send(status)
    const next = await connectClient(relay)
    next.send(message({ type: 'open_check', id: 'o2', path: '/home/u/b.docx' }))
    await until(() => relay.received.find((m) => m.type === 'open_check' && m.id === 'o2'))
    expect(next.lines).toEqual([])
  })

  it('bridge host publishes its endpoint and removes it when stdin closes', async () => {
    const relay = await startRelay(['/path/to/com.gladoffice.bridge.json', FIREFOX_EXTENSION_ID])
    const [endpoint] = await listEndpoints(relay.dir)
    expect(endpoint).toMatchObject({ kind: 'web', pid: relay.child.pid, label: 'Firefox' })
    const client = await connectClient(relay)
    relay.child.stdin.end()
    await client.closed
    expect(client.lines).toEqual([{ v: 1, type: 'bye', reason: 'page-closed' }])
    expect(await relay.exited).toBe(0)
    expect(readdirSync(relay.dir)).toEqual([])
  })

  it('bridge host in a long endpoint directory listens on a short socket path', async () => {
    // a long XDG_RUNTIME_DIR or home made listen fail with EINVAL (browser-bridge.md, Short socket paths)
    const home = join(shortHome(), 'h'.repeat(110))
    const relay = await startRelay([], home)
    const [endpoint] = await listEndpoints(relay.dir)
    if (process.platform !== 'win32')
      expect(Buffer.byteLength(endpoint!.address)).toBeLessThanOrEqual(100)
    const client = await connectClient(relay)
    relay.child.stdin.end()
    await client.closed
    expect(await relay.exited).toBe(0)
    if (process.platform !== 'win32') expect(existsSync(endpoint!.address)).toBe(false)
  })

  it('bridge host chunks long messages both ways through the real process', async () => {
    const relay = await startRelay()
    const client = await connectClient(relay)
    const big = 'x'.repeat(1_500_000) + '漢字😀"\\'
    client.send(message({ type: 'call', id: 'c1', tool: 'file_open', input: { bytesBase64: big } }))
    const call = await until(() => relay.received.find((m) => m.type === 'call'))
    expect(call).toMatchObject({ type: 'call', id: 'c1', input: { bytesBase64: big } })
    const session = call.session!

    relay.send(
      message({ type: 'result', id: 'c1', reply: { ok: true, value: { base64: big } }, session }),
    )
    const result = await until(() => client.lines.find((m) => m.type === 'result'))
    expect(result).toEqual({
      v: 1,
      type: 'result',
      id: 'c1',
      reply: { ok: true, value: { base64: big } },
    })
  })

  it('bridge host writes only frames under the native limit', async () => {
    const relay = await startRelay()
    const client = await connectClient(relay)
    const frames: number[] = []
    let pending = Buffer.alloc(0)
    relay.child.stdout.on('data', (data: Buffer) => {
      pending = Buffer.concat([pending, data])
      while (pending.byteLength >= 4) {
        const size = pending.readUInt32LE(0)
        if (pending.byteLength < 4 + size) break
        frames.push(size)
        pending = pending.subarray(4 + size)
      }
    })
    client.send(message({ type: 'call', id: 'c1', tool: 't', input: { s: 'y'.repeat(3_000_000) } }))
    await until(() => relay.received.some((m) => m.type === 'call'))
    expect(frames.length).toBeGreaterThan(5)
    for (const size of frames) expect(size).toBeLessThanOrEqual(NATIVE_MAX_FRAME_BYTES)
  })

  it('bridge host cleans up stale endpoints', async () => {
    const home = shortHome()
    const dir = liveDirectory(liveEnv(home))
    // a process that has exited: its pid is free
    const dead = spawnSync(process.execPath, ['-e', 'process.pid']).pid!
    await ensureEndpointDirectory(dir)
    await writeEndpointManifest(dir, { kind: 'web', pid: dead, startedAt: 1, label: 'Old' })
    if (process.platform !== 'win32') writeFileSync(join(dir, `web-${dead}.sock`), '')
    const relay = await startRelay([], home)
    expect(existsSync(join(dir, `web-${dead}.json`))).toBe(false)
    expect(existsSync(join(dir, `web-${dead}.sock`))).toBe(false)
    expect((await listEndpoints(dir)).map((e) => e.pid)).toEqual([relay.child.pid])
  })

  it('names the browser from its arguments and parent process', () => {
    expect(browserLabel(['/x/com.gladoffice.bridge.json', FIREFOX_EXTENSION_ID])).toBe('Firefox')
    expect(browserLabel(['chrome-extension://abc/'], 'msedge')).toBe('Edge')
    expect(browserLabel(['chrome-extension://abc/'], 'brave')).toBe('Brave')
    expect(browserLabel(['chrome-extension://abc/'], 'chrome')).toBe('Chrome')
    expect(browserLabel(['chrome-extension://abc/', '--parent-window=0'])).toBe(
      'Chrome-family browser',
    )
  })
})
