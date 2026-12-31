// SPDX-License-Identifier: Apache-2.0
// Protocol v1 messages and their validators (docs/spec/browser-bridge.md, Protocol v1).
import { ENDPOINT_KINDS, MAX_MESSAGE_BYTES, PROTOCOL_VERSION, type EndpointKind } from './constants'
import {
  AGENT_MESSAGE_TYPES,
  agentMessageProblem,
  isAgentMessageType,
  type AgentMessage,
} from './agent-messages'

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

/** The workspace control's failure codes (`Reply` in docs/spec/agent-rpc.md). */
export const ERROR_CODES = [
  'invalid',
  'unsupported',
  'forbidden',
  'stale',
  'busy',
  'timeout',
  'disposed',
] as const
export type ErrorCode = (typeof ERROR_CODES)[number]
/** `control.call()`'s answer, unchanged. */
export type Reply = { ok: true; value: Json } | { ok: false; code: ErrorCode; message: string }

export interface ClientInfo {
  /** Shown to the user: "<name> wants to control GladOffice". */
  name: string
  version: string
  /**
   * The run token an agent host gave the AI panel's MCP server (`GLADOFFICE_LIVE_TOKEN`):
   * the page welcomes the panel's name without asking only with a live one.
   */
  token?: string
}
export interface AppInfo {
  kind: EndpointKind
  version: string
  /** `CONTROL_VERSION` of the page's workspace control. */
  controlVersion: number
}
export interface PageInfo {
  pageId: string
  title: string
  focused: boolean
}
/** A workspace control tool as `control.listTools()` lists it. */
export interface ToolInfo {
  name: string
  description: string
  inputSchema: { [key: string]: Json }
  effect: 'read' | 'edit'
  /**
   * Some inputs delete, discard or overwrite (the in-app dock asks the user first); a
   * harness maps it onto its own permission prompt, such as MCP's `destructiveHint`.
   */
  destructive?: true
}

/** Fields every message may carry. */
export interface Envelope {
  v: typeof PROTOCOL_VERSION
  /** Stamped by the endpoint on hops C and D: which socket client the message belongs to. */
  session?: string
  /** Hops C and D: the GladOffice tab a request is for, or a welcome came from. */
  pageId?: string
}
export interface HelloMessage extends Envelope {
  type: 'hello'
  id?: string
  client: ClientInfo
}
export interface WelcomeMessage extends Envelope {
  type: 'welcome'
  id?: string
  app: AppInfo
}
export interface DeniedMessage extends Envelope {
  type: 'denied'
  id?: string
  reason: string
}
export interface ListToolsMessage extends Envelope {
  type: 'list_tools'
  id?: string
}
export interface ToolsMessage extends Envelope {
  type: 'tools'
  id?: string
  version: number
  tools: ToolInfo[]
}
export interface CallMessage extends Envelope {
  type: 'call'
  id: string
  tool: string
  input: { [key: string]: Json }
}
export interface ResultMessage extends Envelope {
  type: 'result'
  id: string
  reply: Reply
}
export interface CancelMessage extends Envelope {
  type: 'cancel'
  id: string
}
export interface ByeMessage extends Envelope {
  type: 'bye'
  reason: string
}
/** A request without `pages`; the extension's answer with them. */
export interface PagesMessage extends Envelope {
  type: 'pages'
  id?: string
  pages?: PageInfo[]
}
/**
 * Is a file of this real path open in any tab? Answered without `hello`
 * (docs/spec/agent-connector.md, Open files).
 */
export interface OpenCheckMessage extends Envelope {
  type: 'open_check'
  id: string
  /** The real path, as the connector is about to write or read it. */
  path: string
}
/** A tab holding the checked path. */
export interface OpenTab {
  pageId: string
  tabId: string
  title: string
  /** The tab has unsaved changes. */
  dirty: boolean
}
/** The answer to `open_check`: only the tabs holding that path. */
export interface OpenStatusMessage extends Envelope {
  type: 'open_status'
  id: string
  open: OpenTab[]
  /** A tab has not answered yet: the same `id` is answered again, unmarked, once every tab has. */
  incomplete?: true
}
/** Hop D: the page bridge is listening. */
export interface PageReadyMessage extends Envelope {
  type: 'page_ready'
}
/** Hop D: the content script is listening. */
export interface ExtReadyMessage extends Envelope {
  type: 'ext_ready'
}
/** Hop C: one slice of a long message's JSON text. */
export interface ChunkMessage extends Envelope {
  type: 'chunk'
  id: string
  seq: number
  last: boolean
  data: string
}
export type BridgeMessage =
  | HelloMessage
  | WelcomeMessage
  | DeniedMessage
  | ListToolsMessage
  | ToolsMessage
  | CallMessage
  | ResultMessage
  | CancelMessage
  | ByeMessage
  | PagesMessage
  | OpenCheckMessage
  | OpenStatusMessage
  | PageReadyMessage
  | ExtReadyMessage
  | ChunkMessage
  | AgentMessage
export type MessageType = BridgeMessage['type']
/** A message as written by its sender, before `v` is added (see `message`). */
export type Unversioned<M extends BridgeMessage = BridgeMessage> = M extends unknown
  ? Omit<M, 'v'>
  : never

/** Well-known `bye` and `denied` reasons; others are allowed and shown as they are. */
export const REASONS = {
  /** The user pressed Disconnect, or the client is quitting. */
  disconnect: 'disconnect',
  /** The socket client went away (sent by the endpoint toward the page). */
  closed: 'closed',
  /** The page was closed or reloaded (sent by the extension toward the client). */
  pageClosed: 'page-closed',
  /** The user declined the connection. */
  declined: 'declined',
  /** No GladOffice page is open (or none with this pageId). */
  noPage: 'no-page',
  unsupportedVersion: 'unsupported-version',
  tooLarge: 'too-large',
  /** The AI panel's agent run that welcomed the client ended (sent by the page). */
  agentEnded: 'agent-ended',
} as const

export type ParseFailure = {
  ok: false
  /** `unsupported-version` and `too-large` end the connection; `invalid` does not. */
  reason: 'invalid' | 'unsupported-version' | 'too-large'
  message: string
  /** What could be read of the bad message, to answer it. */
  type?: string
  id?: string
  session?: string
}
export type ParseResult = { ok: true; message: BridgeMessage } | ParseFailure

// ---- validation ----

const MAX_ID = 128
const MAX_TEXT = 1024
const MAX_PAGES = 256
const MAX_PATH = 4096

// No prototype check: a Firefox content script sees page messages through wrappers whose
// prototype is the page's own Object.prototype. The control validates its input again.
const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const isText = (value: unknown, min: number, max: number): value is string =>
  typeof value === 'string' && value.length >= min && value.length <= max
const isId = (value: unknown): value is string => isText(value, 1, MAX_ID)
const hasControl = (text: string) => [...text].some((c) => c < ' ' || c === '\u007f')
const optional = (value: unknown, check: (value: unknown) => boolean) =>
  value === undefined || check(value)

/** The first problem with a message of a known type, or undefined. */
function problem(type: MessageType, m: Record<string, unknown>): string | undefined {
  if (isAgentMessageType(type)) return agentMessageProblem(type, m)
  switch (type) {
    case 'hello': {
      const client = m.client
      if (!isObject(client) || !isText(client.name, 1, 64) || !isText(client.version, 0, 64))
        return 'hello needs client {name (1 to 64 characters), version}.'
      if (hasControl(client.name)) return 'client.name has control characters.'
      if (!optional(client.token, (t) => isText(t, 1, MAX_ID) && !hasControl(t)))
        return 'client.token is 1 to 128 characters without control characters.'
      return optional(m.id, isId) ? undefined : 'id must be a short string.'
    }
    case 'welcome': {
      const app = m.app
      if (
        !isObject(app) ||
        !ENDPOINT_KINDS.includes(app.kind as EndpointKind) ||
        !isText(app.version, 0, 64) ||
        !Number.isSafeInteger(app.controlVersion) ||
        (app.controlVersion as number) < 1
      )
        return 'welcome needs app {kind, version, controlVersion}.'
      return optional(m.id, isId) ? undefined : 'id must be a short string.'
    }
    case 'denied':
    case 'bye':
      if (!isText(m.reason, 0, MAX_TEXT)) return `${type} needs a reason.`
      return type === 'denied' && !optional(m.id, isId) ? 'id must be a short string.' : undefined
    case 'list_tools':
      return optional(m.id, isId) ? undefined : 'id must be a short string.'
    case 'tools': {
      if (!Number.isSafeInteger(m.version) || !Array.isArray(m.tools))
        return 'tools needs version and tools.'
      const bad = m.tools.some(
        (tool) =>
          !isObject(tool) ||
          !isText(tool.name, 1, MAX_ID) ||
          typeof tool.description !== 'string' ||
          !isObject(tool.inputSchema) ||
          (tool.effect !== 'read' && tool.effect !== 'edit') ||
          (tool.destructive !== undefined && tool.destructive !== true),
      )
      if (bad) return 'Each tool needs name, description, inputSchema and effect.'
      return optional(m.id, isId) ? undefined : 'id must be a short string.'
    }
    case 'call':
      if (!isId(m.id)) return 'call needs an id.'
      if (!isText(m.tool, 1, MAX_ID)) return 'call needs a tool name.'
      return isObject(m.input) ? undefined : 'call input must be an object.'
    case 'result': {
      if (!isId(m.id)) return 'result needs an id.'
      const reply = m.reply
      if (!isObject(reply)) return 'result needs a reply.'
      if (reply.ok === true) return 'value' in reply ? undefined : 'A reply needs a value.'
      if (
        reply.ok === false &&
        ERROR_CODES.includes(reply.code as ErrorCode) &&
        typeof reply.message === 'string'
      )
        return undefined
      return 'A reply is {ok: true, value} or {ok: false, code, message}.'
    }
    case 'cancel':
      return isId(m.id) ? undefined : 'cancel needs an id.'
    case 'pages': {
      if (!optional(m.id, isId)) return 'id must be a short string.'
      if (m.pages === undefined) return undefined
      if (!Array.isArray(m.pages) || m.pages.length > MAX_PAGES) return 'pages must be a list.'
      const bad = m.pages.some(
        (page) =>
          !isObject(page) ||
          !isId(page.pageId) ||
          !isText(page.title, 0, MAX_TEXT) ||
          typeof page.focused !== 'boolean',
      )
      return bad ? 'Each page needs pageId, title and focused.' : undefined
    }
    case 'open_check':
      if (!isId(m.id)) return 'open_check needs an id.'
      return isText(m.path, 1, MAX_PATH) ? undefined : 'open_check needs a path.'
    case 'open_status': {
      if (!isId(m.id)) return 'open_status needs an id.'
      if (!Array.isArray(m.open) || m.open.length > MAX_PAGES) return 'open must be a list.'
      const bad = m.open.some(
        (tab) =>
          !isObject(tab) ||
          !isId(tab.pageId) ||
          !isId(tab.tabId) ||
          !isText(tab.title, 0, MAX_TEXT) ||
          typeof tab.dirty !== 'boolean',
      )
      return bad ? 'Each open tab needs pageId, tabId, title and dirty.' : undefined
    }
    case 'page_ready':
    case 'ext_ready':
      return undefined
    case 'chunk':
      if (!isId(m.id)) return 'chunk needs an id.'
      if (!Number.isSafeInteger(m.seq) || (m.seq as number) < 0) return 'chunk needs a seq.'
      if (typeof m.last !== 'boolean' || typeof m.data !== 'string')
        return 'chunk needs last and data.'
      return undefined
  }
}

const TYPES: readonly MessageType[] = [
  'hello',
  'welcome',
  'denied',
  'list_tools',
  'tools',
  'call',
  'result',
  'cancel',
  'bye',
  'pages',
  'open_check',
  'open_status',
  'page_ready',
  'ext_ready',
  'chunk',
  ...AGENT_MESSAGE_TYPES,
]

/**
 * Check a received value (already parsed from JSON or cloned by `postMessage`). Unknown
 * properties are ignored, so v1 can gain optional ones; unknown types are refused.
 */
export function parseMessage(value: unknown): ParseResult {
  if (!isObject(value)) return { ok: false, reason: 'invalid', message: 'A message is an object.' }
  const found = {
    ...(typeof value.type === 'string' ? { type: value.type.slice(0, MAX_ID) } : {}),
    ...(isId(value.id) ? { id: value.id } : {}),
    ...(isId(value.session) ? { session: value.session } : {}),
  }
  if (value.v !== PROTOCOL_VERSION)
    return {
      ok: false,
      reason: 'unsupported-version',
      message: `This side speaks bridge protocol ${PROTOCOL_VERSION}.`,
      ...found,
    }
  if (!TYPES.includes(value.type as MessageType))
    return { ok: false, reason: 'invalid', message: 'Unknown message type.', ...found }
  if (!optional(value.session, isId) || !optional(value.pageId, isId))
    return {
      ok: false,
      reason: 'invalid',
      message: 'session and pageId are short strings.',
      ...found,
    }
  const bad = problem(value.type as MessageType, value)
  return bad
    ? { ok: false, reason: 'invalid', message: bad, ...found }
    : { ok: true, message: value as unknown as BridgeMessage }
}

const encoder = new TextEncoder()
/** UTF-8 length of a string. */
export const utf8Length = (text: string): number => encoder.encode(text).byteLength

/** Parse one message's JSON text, refusing more than `MAX_MESSAGE_BYTES`. */
export function parseMessageText(text: string, maxBytes = MAX_MESSAGE_BYTES): ParseResult {
  // a UTF-16 unit takes at most 3 UTF-8 bytes: measure only when it could be too long
  if (text.length * 3 > maxBytes && utf8Length(text) > maxBytes)
    return { ok: false, reason: 'too-large', message: 'The message is too large.' }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'invalid', message: 'The message is not JSON.' }
  }
  return parseMessage(value)
}

/** Thrown when a message cannot be sent: it is larger than the protocol allows. */
export class BridgeProtocolError extends Error {
  constructor(
    readonly reason: 'too-large' | 'invalid',
    message: string,
  ) {
    super(message)
    this.name = 'BridgeProtocolError'
  }
}

/** A message's JSON text; throws `BridgeProtocolError` above `MAX_MESSAGE_BYTES`. */
export function serializeMessage(message: BridgeMessage, maxBytes = MAX_MESSAGE_BYTES): string {
  const text = JSON.stringify(message)
  if (text.length * 3 > maxBytes && utf8Length(text) > maxBytes)
    throw new BridgeProtocolError('too-large', 'The message is too large for the bridge.')
  return text
}

/** A message with `v` set: `message({ type: 'list_tools', id: '1' })`. */
export const message = <M extends BridgeMessage>(fields: Unversioned<M>): M =>
  ({ v: PROTOCOL_VERSION, ...fields }) as M

/**
 * What a receiver sends back for a message it refused, the same on every hop: `bye` for
 * another protocol version or an oversize message (then it closes the connection), a
 * failed `result` for a malformed call with a usable id, and nothing otherwise.
 */
export function replyToInvalid(failure: ParseFailure): BridgeMessage | undefined {
  const session = failure.session ? { session: failure.session } : {}
  if (failure.reason !== 'invalid')
    return message<ByeMessage>({ type: 'bye', reason: failure.reason, ...session })
  if (failure.type === 'call' && failure.id)
    return message<ResultMessage>({
      type: 'result',
      id: failure.id,
      reply: { ok: false, code: 'invalid', message: failure.message },
      ...session,
    })
  return undefined
}
