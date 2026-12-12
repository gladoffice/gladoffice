// SPDX-License-Identifier: Apache-2.0
/**
 * GladOffice's own small Agent Client Protocol client (docs/spec/ai-acp.md, The client):
 * JSON-RPC 2.0 over the lines an agent host moves, protocol version 1. It never keeps or
 * repeats the agent's error text: a failure is one of a few fixed problems.
 */

const ACP_PROTOCOL_VERSION = 1
/** How long `initialize` may take before the start counts as failed. */
const INITIALIZE_MS = 30_000
/** ACP's "authentication required". */
const AUTH_REQUIRED = -32000
const METHOD_NOT_FOUND = -32601

type AcpClientProblem = 'start' | 'login' | 'protocol' | 'exited'
const MESSAGES: Readonly<Record<AcpClientProblem, string>> = {
  start: 'The agent did not start.',
  login: 'The agent needs a login.',
  protocol: 'The agent sent an answer GladOffice could not read.',
  exited: 'The agent stopped.',
}
/** A failed request: a fixed problem, never the agent's own text. */
export class AcpFailure extends Error {
  constructor(
    readonly problem: AcpClientProblem,
    /** The JSON-RPC error code of the answer, when there was one. */
    readonly code?: number,
  ) {
    super(MESSAGES[problem])
    this.name = 'AcpFailure'
  }
}

type Json = Record<string, unknown>
/** An ACP stdio MCP server entry (`session/new` `mcpServers`). */
export interface AcpMcpServer {
  name: string
  command: string
  args: string[]
  env: { name: string; value: string }[]
}
export interface AcpPermissionOption {
  optionId: string
  name?: string
  kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always' | string
}
export interface AcpPermissionRequest {
  /** The JSON-RPC request's id. */
  id: unknown
  sessionId: string
  toolCall: { toolCallId?: string; title?: string } & Json
  options: AcpPermissionOption[]
}
export type AcpPermissionOutcome =
  { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' }

interface AcpClientOptions {
  /** Writes one JSON-RPC message (its JSON text, no newline) to the agent. */
  send(line: string): void
  /** A `session/update` notification's `sessionId` and `update`. */
  onUpdate(sessionId: string, update: Json): void
  /** A `session/request_permission` request: the outcome to answer; null when the host answered. */
  onPermission(request: AcpPermissionRequest): Promise<AcpPermissionOutcome | null>
  /** GladOffice's version, for `clientInfo`. */
  version?: string
  initializeMs?: number
}

export interface AcpClient {
  /** One line from the agent. */
  receive(line: string): void
  /** The agent is gone: every waiting request fails with `exited`. */
  close(): void
  initialize(): Promise<void>
  /** `session/new`, logging in once with the agent's own method when it asks. */
  newSession(cwd: string, mcpServers: AcpMcpServer[]): Promise<string>
  prompt(sessionId: string, text: string): Promise<{ stopReason: string }>
  /** `session/cancel` (a notification). */
  cancel(sessionId: string): void
}

const isObject = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value)

export function createAcpClient(options: AcpClientOptions): AcpClient {
  let nextId = 1
  let closed = false
  const waiting = new Map<number, { resolve(result: unknown): void; reject(error: Error): void }>()
  let authMethods: Json[] = []

  const write = (message: Json) => {
    if (closed) return
    try {
      options.send(JSON.stringify({ jsonrpc: '2.0', ...message }))
    } catch {
      /* the host went away; its exit event closes the client */
    }
  }
  /** A request's result; an error answer rejects with its code (never its message). */
  const request = (method: string, params: Json): Promise<unknown> => {
    if (closed) return Promise.reject(new AcpFailure('exited'))
    const id = nextId++
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject })
      write({ id, method, params })
    })
  }
  const answerRequest = (id: unknown, body: { result: unknown } | { error: Json }) =>
    write({ id, ...body })

  async function agentRequest(id: unknown, method: string, params: unknown): Promise<void> {
    if (method !== 'session/request_permission' || !isObject(params)) {
      answerRequest(id, { error: { code: METHOD_NOT_FOUND, message: 'Method not found' } })
      return
    }
    let outcome: AcpPermissionOutcome | null
    try {
      outcome = await options.onPermission({
        id,
        sessionId: String(params.sessionId ?? ''),
        toolCall: isObject(params.toolCall) ? params.toolCall : {},
        options: Array.isArray(params.options)
          ? params.options.filter(
              (o): o is AcpPermissionOption => isObject(o) && typeof o.optionId === 'string',
            )
          : [],
      })
    } catch {
      outcome = { outcome: 'cancelled' }
    }
    if (outcome) answerRequest(id, { result: { outcome } })
  }

  function receive(line: string): void {
    let message: unknown
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    if (!isObject(message) || message.jsonrpc !== '2.0') return
    const { id, method } = message
    if (typeof method === 'string') {
      if (id !== undefined && id !== null) void agentRequest(id, method, message.params)
      else if (method === 'session/update' && isObject(message.params)) {
        const { sessionId, update } = message.params
        if (typeof sessionId === 'string' && isObject(update)) options.onUpdate(sessionId, update)
      }
      return
    }
    if (typeof id !== 'number') return
    const pending = waiting.get(id)
    if (!pending) return
    waiting.delete(id)
    if (isObject(message.error)) {
      const code = message.error.code
      pending.reject(new AcpFailure('protocol', typeof code === 'number' ? code : undefined))
    } else pending.resolve(message.result)
  }

  return {
    receive,
    close() {
      if (closed) return
      closed = true
      for (const pending of waiting.values()) pending.reject(new AcpFailure('exited'))
      waiting.clear()
    },
    async initialize() {
      let timer: ReturnType<typeof setTimeout> | undefined
      const limit = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new AcpFailure('start')),
          options.initializeMs ?? INITIALIZE_MS,
        )
      })
      try {
        const result = await Promise.race([
          request('initialize', {
            protocolVersion: ACP_PROTOCOL_VERSION,
            clientCapabilities: {
              fs: { readTextFile: false, writeTextFile: false },
              terminal: false,
            },
            clientInfo: { name: 'GladOffice', version: options.version ?? '0' },
          }),
          limit,
        ])
        if (!isObject(result)) throw new AcpFailure('protocol')
        authMethods = Array.isArray(result.authMethods) ? result.authMethods.filter(isObject) : []
      } catch {
        // no answer in time, an error answer or an agent that ended: it did not start
        throw new AcpFailure('start')
      } finally {
        clearTimeout(timer)
      }
    },
    async newSession(cwd, mcpServers) {
      const open = async () => {
        const result = await request('session/new', { cwd, mcpServers })
        if (!isObject(result) || typeof result.sessionId !== 'string' || !result.sessionId)
          throw new AcpFailure('protocol')
        return result.sessionId
      }
      try {
        return await open()
      } catch (error) {
        if (!(error instanceof AcpFailure) || error.code !== AUTH_REQUIRED) throw error
      }
      // the agent's own sign-in, never a terminal one (the user runs that)
      const method = authMethods.find((m) => typeof m.id === 'string' && m.type !== 'terminal')
      if (!method) throw new AcpFailure('login')
      try {
        await request('authenticate', { methodId: method.id })
        return await open()
      } catch (error) {
        if (error instanceof AcpFailure && error.problem === 'exited') throw error
        throw new AcpFailure('login')
      }
    },
    async prompt(sessionId, text) {
      const result = await request('session/prompt', {
        sessionId,
        prompt: [{ type: 'text', text }],
      })
      if (!isObject(result) || typeof result.stopReason !== 'string')
        throw new AcpFailure('protocol')
      return { stopReason: result.stopReason }
    },
    cancel(sessionId) {
      write({ method: 'session/cancel', params: { sessionId } })
    },
  }
}
