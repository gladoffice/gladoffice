// SPDX-License-Identifier: Apache-2.0
/**
 * `gladoffice bridge-host`: the native messaging relay the browser starts
 * (docs/spec/browser-bridge.md, CLI). It listens on the local endpoint (hop B, NDJSON),
 * gives each socket client a session and forwards between the clients and the
 * extension on stdin/stdout (hop C, native frames with chunking). Nothing but frames is
 * written to stdout.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import {
  chunkMessage,
  createLineDecoder,
  createNativeFrameDecoder,
  createReassembler,
  encodeLine,
  encodeNativeFrame,
  AGENT_PAGE_TYPES,
  FIREFOX_EXTENSION_ID,
  isAgentMessageType,
  message,
  REASONS,
  replyToInvalid,
  type AgentMessage,
  type BridgeMessage,
  type ByeMessage,
  type MessageType,
  type ParseResult,
} from '@gladoffice/bridge-protocol'
import {
  ensureEndpointDirectory,
  listEndpoints,
  prepareEndpointAddress,
  removeEndpoint,
  writeEndpointManifest,
} from '@gladoffice/bridge-protocol/node'
import { createAgentHost, type McpCommand } from './agents'

/** What a socket client may send toward the page; the rest belongs to other hops (never agent_*). */
const FROM_CLIENT: ReadonlySet<MessageType> = new Set([
  'hello',
  'list_tools',
  'call',
  'cancel',
  'bye',
  'pages',
  'open_check',
])

interface RelayOptions {
  /** The browser's pipe to us (stdin). */
  input: NodeJS.ReadableStream
  /** Our pipe to the browser (stdout): frames only. */
  output: NodeJS.WritableStream
  /** The endpoint directory. */
  dir: string
  /** Shown to clients choosing an app. */
  label: string
  /** Default `process.pid`. */
  pid?: number
  /** Ends the relay like a closed stdin (SIGTERM, SIGINT). */
  signal?: AbortSignal
  /** Diagnostics (stderr). */
  log?: (message: string) => void
  /** The agent host (docs/spec/ai-acp.md): the folder agents run in and our MCP entry. */
  agents?: { workDir: string; mcp: McpCommand | null; env: NodeJS.ProcessEnv }
  /** Called once the endpoint is published (tests). */
  onListening?: (address: string) => void
}

/** Runs until stdin closes or `signal` aborts; then says bye, closes and removes its files. */
export async function runBridgeHost(options: RelayOptions): Promise<void> {
  const { input, output, dir, label } = options
  const pid = options.pid ?? process.pid
  const log = options.log ?? (() => {})
  await ensureEndpointDirectory(dir)
  // removes the files of relays that died without cleaning up
  await listEndpoints(dir)
  // a short socket folder when the directory's path is too long (browser-bridge.md)
  const address = await prepareEndpointAddress(dir, 'web', pid)

  const clients = new Map<string, Socket>()
  let closing = false

  const toBrowser = (msg: BridgeMessage) => {
    if (closing) return
    try {
      for (const part of chunkMessage(msg)) output.write(Buffer.from(encodeNativeFrame(part)))
    } catch (error) {
      log(`bridge-host: cannot send a message: ${(error as Error).message}`)
    }
  }

  const agents = options.agents
    ? createAgentHost({ ...options.agents, send: toBrowser, pid, log })
    : undefined

  const server: Server = createServer((socket) => {
    const session = randomUUID()
    clients.set(session, socket)
    const reply = (msg: BridgeMessage) => {
      if (!socket.destroyed) socket.write(encodeLine(msg))
    }
    const decoder = createLineDecoder((result: ParseResult) => {
      if (!result.ok) {
        const { session: _ignored, ...failure } = result
        const answer = replyToInvalid(failure)
        if (answer) reply(answer)
        if (result.reason !== 'invalid') socket.end()
        return
      }
      const msg = result.message
      if (!FROM_CLIENT.has(msg.type)) return
      // hop B never carries a session: whatever the client set is replaced
      toBrowser({ ...msg, session })
    })
    socket.on('data', (data: Buffer) => decoder.push(data))
    socket.on('end', () => decoder.end())
    socket.on('error', () => {})
    socket.on('close', () => {
      clients.delete(session)
      toBrowser(message<ByeMessage>({ type: 'bye', reason: REASONS.closed, session }))
    })
  })

  const reassembler = createReassembler()
  const fromBrowser = (result: ParseResult) => {
    if (!result.ok) {
      log(`bridge-host: refused a message from the browser: ${result.message}`)
      if (result.reason === 'too-large') finish()
      return
    }
    const whole = reassembler.push(result.message)
    if (!whole) return
    if (!whole.ok) {
      log(`bridge-host: refused a chunked message from the browser: ${whole.message}`)
      return
    }
    if (isAgentMessageType(whole.message.type)) {
      // page → agent host; never forwarded to a socket
      if (AGENT_PAGE_TYPES.includes(whole.message.type))
        agents?.handle(whole.message as AgentMessage)
      return
    }
    const { session, ...msg } = whole.message
    const socket = session ? clients.get(session) : undefined
    if (!socket || socket.destroyed) return
    socket.write(encodeLine(msg as BridgeMessage))
  }
  const frames = createNativeFrameDecoder(fromBrowser)

  let done!: () => void
  const finished = new Promise<void>((resolve) => (done = resolve))
  let finishing = false
  function finish() {
    if (finishing) return
    finishing = true
    closing = true
    input.removeListener('data', onInput)
    const bye = encodeLine(message<ByeMessage>({ type: 'bye', reason: REASONS.pageClosed }))
    for (const socket of clients.values()) {
      socket.end(bye)
      // a client that does not close its side does not keep the relay alive
      setTimeout(() => socket.destroy(), 1000).unref()
    }
    reassembler.clear()
    server.close()
    Promise.all([
      agents?.stopAll(),
      removeEndpoint(dir, 'web', pid).catch((error) =>
        log(`bridge-host: cleanup failed: ${(error as Error).message}`),
      ),
    ]).finally(done)
  }
  const onInput = (data: Buffer) => frames.push(data)

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(address, () => {
      server.removeListener('error', reject)
      resolve()
    })
  })
  server.on('error', (error) => log(`bridge-host: ${error.message}`))
  await writeEndpointManifest(dir, { kind: 'web', pid, startedAt: Date.now(), label })
  options.onListening?.(address)

  input.on('data', onInput)
  input.on('end', finish)
  input.on('close', finish)
  input.on('error', finish)
  output.on('error', finish)
  if (options.signal?.aborted) finish()
  options.signal?.addEventListener('abort', finish, { once: true })
  await finished
}

const PARENTS: [RegExp, string][] = [
  [/edge/i, 'Edge'],
  [/brave/i, 'Brave'],
  [/chromium/i, 'Chromium'],
  [/chrome/i, 'Chrome'],
  [/firefox/i, 'Firefox'],
]

/**
 * Which browser started the relay: Firefox passes its add-on id; the Chrome family
 * passes only the caller's origin, so the parent process (Linux) tells them apart.
 */
export function browserLabel(args: readonly string[], parentName?: string): string {
  if (args.includes(FIREFOX_EXTENSION_ID)) return 'Firefox'
  for (const [pattern, name] of PARENTS) if (parentName && pattern.test(parentName)) return name
  return 'Chrome-family browser'
}

/** The parent process's name on Linux, where /proc has it. */
export function parentProcessName(): string | undefined {
  if (process.platform !== 'linux') return undefined
  try {
    return readFileSync(`/proc/${process.ppid}/comm`, 'utf8').trim()
  } catch {
    return undefined
  }
}
