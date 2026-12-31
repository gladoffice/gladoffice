// SPDX-License-Identifier: Apache-2.0
import type { AiConfiguration, Completion, CompletionUsage, Provider, ToolCall } from './types'
// the held key, for the echo checks of a key-free configuration
import { secretOf } from './settings'
import {
  classifyStatus,
  KIND_PROBLEM,
  PROBLEM_KIND,
  PROVIDER_PROBLEMS,
  waitSeconds,
  type ProviderErrorKind,
  type ProviderProblem,
} from './provider-problems'

/** Lenient readers of provider JSON: a missing or wrong-typed field reads as empty. */
export type Json = Record<string, unknown>
export const object = (value: unknown): Json =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {}
export const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
export const string = (value: unknown): string => (typeof value === 'string' ? value : '')
const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
/** The token counts in one provider response or stream event, prompt cache hits included. */
export function usageOf(provider: Provider, json: Json): CompletionUsage | undefined {
  const u = object(provider === 'gemini' ? json.usageMetadata : json.usage)
  const values =
    provider === 'anthropic'
      ? [u.input_tokens, u.output_tokens, u.cache_read_input_tokens, u.cache_creation_input_tokens]
      : provider === 'gemini'
        ? [u.promptTokenCount, u.candidatesTokenCount, u.cachedContentTokenCount]
        : [u.prompt_tokens, u.completion_tokens, object(u.prompt_tokens_details).cached_tokens]
  const usage: CompletionUsage = {}
  const names = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'] as const
  names.forEach((name, i) => {
    const value = count(values[i])
    if (value !== undefined) usage[name] = value
  })
  return Object.keys(usage).length ? usage : undefined
}
const mergeUsage = (
  previous: CompletionUsage | undefined,
  next: CompletionUsage | undefined,
): CompletionUsage | undefined => (next ? { ...previous, ...next } : previous)

export type { ProviderErrorKind, ProviderProblem } from './provider-problems'
/**
 * A failure of the provider request itself. Its message is fixed text, never provider
 * data; `kind` is coarse, `problem` says what went wrong (docs/spec/ai.md, Provider problems).
 */
export class ProviderError extends Error {
  readonly problem: ProviderProblem
  /** `rate-limit`: the whole seconds the provider asks to wait, when it says. */
  readonly wait: number | undefined
  constructor(
    readonly kind: ProviderErrorKind,
    message: string,
    problem?: ProviderProblem,
    options?: ErrorOptions & { wait?: number | undefined },
  ) {
    super(message, options)
    this.wait = options?.wait
    this.name = 'ProviderError'
    this.problem = problem ?? KIND_PROBLEM[kind]
  }
}
const invalid = () =>
  new ProviderError('endpoint', 'The provider returned an invalid or incomplete stream.')
/** An error sent inside a stream, after its HTTP 200: it carries a status or a name. */
function streamError(data: string): ProviderError {
  const status =
    Number(/"code":\s*([45]\d\d)\b/.exec(data)?.[1]) ||
    (/rate_limit|insufficient_quota/.test(data) && 429) ||
    (/context_length_exceeded/.test(data) && 400) ||
    (/overloaded|server_error|"api_error"/.test(data) && 500)
  if (!status) return invalid()
  const problem = classifyStatus(status, data)
  return new ProviderError(PROBLEM_KIND[problem], PROVIDER_PROBLEMS[problem], problem, {
    wait: problem === 'rate-limit' ? waitSeconds(null, data) : undefined,
  })
}
const connectionLost = () =>
  new ProviderError('network', PROVIDER_PROBLEMS['connection-lost'], 'connection-lost')
const checkAbort = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new Error('Request canceled.')
}
const MAX_STREAM_BYTES = 16 * 1024 * 1024

/**
 * Best effort (docs/spec/ai.md, Keys stay in the shell): the assembled answer's decoded
 * values, never their escaped JSON nor field names (a local key such as `token` would match
 * `prompt_tokens`).
 */
function assertNoKey(value: unknown, key: string): void {
  if (!key) return
  if (typeof value === 'string') {
    if (value.includes(key))
      throw new ProviderError('endpoint', 'The provider returned an unsafe response.')
  } else if (value && typeof value === 'object') {
    for (const child of Object.values(value)) assertNoKey(child, key)
  }
}

/**
 * The key in what the model sent: the answer, its reasoning and its tool calls. The rest of
 * a completion (stop reason, usage) is the endpoint's or the app's own wording, never
 * scanned: a key such as `token` would match `max_tokens` (docs/spec/ai.md, Keys stay in
 * the shell).
 */
export function assertNoKeyInAnswer(completion: Completion, key: string): void {
  assertNoKey([completion.text, completion.reasoning ?? '', completion.toolCalls], key)
}

/** Delay only the suffix that could become a key when the next delta arrives. */
export function guardedText(key: string, emit: (text: string) => void) {
  let pending = ''
  return {
    append(text: string) {
      pending += text
      assertNoKey(pending, key)
      let held = Math.min(pending.length, key.length - 1)
      while (held && !pending.endsWith(key.slice(0, held))) held--
      const safe = pending.slice(0, pending.length - held)
      pending = pending.slice(pending.length - held)
      if (safe) emit(safe)
    },
    finish() {
      if (pending) emit(pending)
      pending = ''
    },
  }
}

/**
 * How long an answer that has begun may send nothing. A model that thinks sends events or
 * comments, and one that sends a tool call whole is silent for a minute or two. Before the
 * first byte there is no limit: a local model may read a long request for longer.
 */
const STALL_MS = 5 * 60_000

/** The reader owns its lock, including mocked bodies that ignore fetch abort. */
async function readBody(
  response: Response,
  consume: (chunk: string) => boolean,
  signal?: AbortSignal,
  max = MAX_STREAM_BYTES,
): Promise<void> {
  if (!response.body) throw invalid()
  const reader = response.body.getReader()
  const cancel = () => {
    void reader.cancel().catch(() => undefined)
  }
  signal?.addEventListener('abort', cancel, { once: true })
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let total = 0
  let stalled = false
  let stall: ReturnType<typeof setTimeout> | undefined
  try {
    checkAbort(signal)
    while (true) {
      let next: ReadableStreamReadResult<Uint8Array>
      try {
        next = await reader.read()
      } catch {
        checkAbort(signal)
        throw connectionLost()
      }
      checkAbort(signal)
      if (stalled) throw connectionLost()
      clearTimeout(stall)
      stall = setTimeout(() => {
        stalled = true
        cancel()
      }, STALL_MS)
      if (next.done) {
        consume(decoder.decode())
        return
      }
      total += next.value.byteLength
      if (total > max) throw invalid()
      if (consume(decoder.decode(next.value, { stream: true }))) return
    }
  } catch (error) {
    checkAbort(signal)
    if (error instanceof ProviderError && error.message === PROVIDER_PROBLEMS[error.problem])
      throw error
    // Reader failures and callback exceptions may contain provider data.
    throw invalid()
  } finally {
    clearTimeout(stall)
    signal?.removeEventListener('abort', cancel)
    cancel()
    reader.releaseLock()
  }
}

/** `parts`: how many large parts (pictures) the answer may hold; each has the whole limit. */
export async function readProviderJson(
  response: Response,
  signal?: AbortSignal,
  parts = 1,
): Promise<unknown> {
  let text = ''
  await readBody(
    response,
    (chunk) => {
      text += chunk
      return false
    },
    signal,
    MAX_STREAM_BYTES * parts,
  )
  try {
    return JSON.parse(text)
  } catch {
    throw invalid()
  }
}

async function readEvents(
  response: Response,
  onData: (data: string) => boolean,
  signal?: AbortSignal,
): Promise<void> {
  let line = ''
  let data: string[] = []
  let eventName = ''
  let carriageReturn = false
  const consumeLine = () => {
    const current = line
    line = ''
    if (!current) {
      const payload = data.join('\n')
      const name = eventName
      const hasData = data.length > 0
      data = []
      eventName = ''
      if (hasData && name === 'error') throw streamError(payload)
      return payload ? onData(payload) : false
    }
    if (current.startsWith('data:')) data.push(current.slice(5).replace(/^ /, ''))
    else if (current === 'data') data.push('')
    else if (current.startsWith('event:')) eventName = current.slice(6).replace(/^ /, '')
    return false
  }
  await readBody(
    response,
    (chunk) => {
      for (const character of chunk) {
        checkAbort(signal)
        if (carriageReturn) {
          carriageReturn = false
          if (character === '\n') continue
        }
        if (character === '\r' || character === '\n') {
          carriageReturn = character === '\r'
          if (consumeLine()) return true
        } else line += character
      }
      return false
    },
    signal,
  )
  // A terminated data line without the event's blank line is truncated SSE.
  if (line || data.length) throw invalid()
}

function inputObject(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid()
  return value as Json
}
/** Never reinterpret malformed or incomplete tool arguments as a zero-argument call. */
export function toolInput(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new ProviderError(
      'endpoint',
      'The provider returned invalid tool arguments. No document action was applied.',
    )
  return value as Json
}
export function geminiToolInput(call: Json): Json {
  if (call.partialArgs !== undefined || call.willContinue === true)
    throw new ProviderError(
      'endpoint',
      'The provider returned invalid tool arguments. No document action was applied.',
    )
  return toolInput(call.args === undefined ? {} : call.args)
}
/**
 * A call of a turn cut off by the output limit: released unrunnable, without its partial
 * arguments, so the agent loop asks the model to split it (docs/spec/ai.md, Output limit).
 */
export function cutOff(call: Omit<ToolCall, 'input' | 'truncated'>): ToolCall {
  return { ...call, input: {}, truncated: true }
}
/** An answer that filled the context was cut off, as one at the output limit. */
export const anthropicStop = (reason: unknown): string =>
  reason === 'model_context_window_exceeded' ? 'max_tokens' : string(reason)
export function assertCompletedTools(provider: Provider, completion: Completion): void {
  if (['content_filter', 'refusal', 'safety'].includes(completion.stopReason))
    throw new ProviderError('endpoint', PROVIDER_PROBLEMS['bad-request'], 'bad-request')
  const calls = completion.toolCalls
  if (
    calls.some((call) => !call.id || !call.name) ||
    new Set(calls.map((call) => call.id)).size !== calls.length
  )
    throw invalid()
  const successfulReasons =
    provider === 'gemini'
      ? ['stop']
      : provider === 'anthropic'
        ? ['tool_use', 'end_turn', 'stop_sequence']
        : ['stop', 'tool_calls']
  const cut = completion.stopReason === 'max_tokens' && calls.every((call) => call.truncated)
  if (calls.length && !cut && !successfulReasons.includes(completion.stopReason)) throw invalid()
}
/**
 * A finished call's arguments parsed, or `inputError` when they are not valid JSON (a
 * model's slip, never run: the agent loop asks for the call again; docs/spec/ai.md, Output
 * limit). The error names only the position, never the provider's text.
 */
export function parsedArguments(value: string): { value: unknown } | { inputError: string } {
  try {
    return { value: JSON.parse(value) }
  } catch (error) {
    const at = /position (\d+)/.exec(error instanceof Error ? error.message : '')
    return { inputError: `the arguments are not valid JSON${at ? ` (at position ${at[1]})` : ''}` }
  }
}
function parsedInput(value: string): { input: Json; inputError?: string } {
  const parsed = parsedArguments(value)
  return 'inputError' in parsed
    ? { input: {}, inputError: parsed.inputError }
    : { input: inputObject(parsed.value) }
}
function optionalFragment(value: unknown): string {
  if (value === undefined) return ''
  if (typeof value !== 'string') throw invalid()
  return value
}
function index(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw invalid()
  return value as number
}
interface PendingCall {
  id: string
  name: string
  arguments: string
}
interface AnthropicBlock {
  type: string
  closed: boolean
  call?: PendingCall
  input?: Json
}

/** Parse native provider SSE; tool calls are returned only after full validation. */
/** What a stream is busy with before any visible text: thinking, or writing a tool call. */
export type StreamProgress = { kind: 'thinking' } | { kind: 'tool-input'; toolName: string }

export async function readProviderStream(
  config: AiConfiguration,
  response: Response,
  onText: (text: string) => void,
  signal?: AbortSignal,
  onProgress?: (progress: StreamProgress) => void,
): Promise<Completion> {
  let lastProgress = ''
  /** Reported once per change, so a long silent answer shows what it is doing. */
  const progress = (next: StreamProgress) => {
    const key = next.kind === 'thinking' ? 'thinking' : `tool:${next.toolName}`
    if (key === lastProgress || !onProgress) return
    lastProgress = key
    onProgress(next)
  }
  let text = ''
  let reasoning = ''
  let stopReason = ''
  let terminal = false
  let anthropicStarted = false
  let usage: CompletionUsage | undefined
  const calls = new Map<number, PendingCall>()
  const blocks = new Map<number, AnthropicBlock>()
  const geminiCalls: ToolCall[] = []
  const append = (delta: unknown) => {
    const value = string(delta)
    text += value
    if (value) onText(value)
  }
  await readEvents(
    response,
    (data) => {
      checkAbort(signal)
      if (data === '[DONE]') {
        if (config.provider !== 'openai' && config.provider !== 'custom') throw invalid()
        if (!stopReason) throw invalid()
        terminal = true
        return true
      }
      let json: Json
      try {
        json = inputObject(JSON.parse(data))
      } catch {
        throw invalid()
      }
      if (json.error || json.type === 'error') throw streamError(data)
      if (config.provider === 'anthropic') {
        const type = string(json.type)
        if (type === 'message_start') {
          if (anthropicStarted) throw invalid()
          anthropicStarted = true
          usage = mergeUsage(usage, usageOf('anthropic', object(json.message)))
        } else if (type === 'content_block_start') {
          if (!anthropicStarted || stopReason) throw invalid()
          const i = index(json.index)
          if (blocks.has(i)) throw invalid()
          const block = object(json.content_block)
          const entry: AnthropicBlock = { type: string(block.type), closed: false }
          if (block.type === 'tool_use') {
            entry.call = { id: string(block.id), name: string(block.name), arguments: '' }
            entry.input = inputObject(block.input)
          }
          blocks.set(i, entry)
          if (block.type === 'text') append(block.text)
          else if (block.type === 'thinking') progress({ kind: 'thinking' })
          else if (entry.call) progress({ kind: 'tool-input', toolName: entry.call.name })
        } else if (type === 'content_block_delta') {
          const block = blocks.get(index(json.index))
          if (!block || block.closed || stopReason) throw invalid()
          const delta = object(json.delta)
          if (delta.type === 'text_delta') {
            if (block.type !== 'text') throw invalid()
            append(delta.text)
          } else if (delta.type === 'input_json_delta') {
            if (!block.call) throw invalid()
            if (typeof delta.partial_json !== 'string') throw invalid()
            block.call.arguments += delta.partial_json
          }
        } else if (type === 'content_block_stop') {
          const block = blocks.get(index(json.index))
          if (!block || block.closed) throw invalid()
          block.closed = true
        } else if (type === 'message_delta') {
          stopReason = anthropicStop(object(json.delta).stop_reason) || stopReason
          usage = mergeUsage(usage, usageOf('anthropic', json))
        } else if (type === 'message_stop') {
          if (!anthropicStarted || !stopReason || [...blocks.values()].some((b) => !b.closed))
            throw invalid()
          terminal = true
          return true
        }
      } else if (config.provider === 'gemini') {
        usage = mergeUsage(usage, usageOf('gemini', json))
        const candidate = array(json.candidates)
          .map(object)
          .find((c) => c.index === 0 || c.index === undefined)
        if (!candidate) return false
        const parts = array(object(candidate.content).parts).map(object)
        if (stopReason && parts.length) throw invalid()
        for (const part of parts) {
          if (part.thought) progress({ kind: 'thinking' })
          else append(part.text)
          if (part.functionCall) {
            const call = object(part.functionCall)
            geminiCalls.push({
              id: string(call.id) || `call-${geminiCalls.length}`,
              name: string(call.name),
              input: geminiToolInput(call),
              ...(part.thoughtSignature ? { signature: string(part.thoughtSignature) } : {}),
            })
          }
        }
        const reason = string(candidate.finishReason)
        if (reason) stopReason = reason === 'MAX_TOKENS' ? 'max_tokens' : reason.toLowerCase()
        // Gemini has no [DONE] sentinel; require its finish reason and clean EOF.
        terminal = !!stopReason
      } else {
        usage = mergeUsage(usage, usageOf(config.provider, json))
        const choice = array(json.choices)
          .map(object)
          .find((c) => c.index === 0 || c.index === undefined)
        if (!choice) return false // Optional usage-only event.
        const delta = object(choice.delta)
        const content = string(delta.content) || string(delta.refusal)
        if (stopReason && (content || array(delta.tool_calls).length)) throw invalid()
        append(content)
        if (config.provider === 'custom' && delta.reasoning_content) {
          reasoning += string(delta.reasoning_content)
          progress({ kind: 'thinking' })
        }
        for (const raw of array(delta.tool_calls)) {
          const call = inputObject(raw)
          const i = index(call.index)
          const pending = calls.get(i) ?? { id: '', name: '', arguments: '' }
          const fn = call.function === undefined ? {} : inputObject(call.function)
          pending.id += optionalFragment(call.id)
          pending.name += optionalFragment(fn.name)
          pending.arguments += optionalFragment(fn.arguments)
          calls.set(i, pending)
          if (pending.name && pending.arguments)
            progress({ kind: 'tool-input', toolName: pending.name })
        }
        const reason = string(choice.finish_reason)
        if (reason) stopReason = reason === 'length' ? 'max_tokens' : reason
      }
      return false
    },
    signal,
  )
  checkAbort(signal)
  if (!terminal) throw invalid()
  const cut = stopReason === 'max_tokens'
  const toolCalls =
    config.provider === 'gemini'
      ? cut
        ? geminiCalls.map(({ input: _input, ...call }) => cutOff(call))
        : geminiCalls
      : config.provider === 'anthropic'
        ? [...blocks.entries()]
            .sort(([a], [b]) => a - b)
            .flatMap(([, block]): ToolCall[] =>
              block.call
                ? cut
                  ? [cutOff({ id: block.call.id, name: block.call.name })]
                  : [
                      {
                        id: block.call.id,
                        name: block.call.name,
                        ...(block.call.arguments
                          ? parsedInput(block.call.arguments)
                          : { input: block.input! }),
                      },
                    ]
                : [],
            )
        : [...calls.entries()]
            .sort(([a], [b]) => a - b)
            .map(([, call]) =>
              cut
                ? cutOff({ id: call.id, name: call.name })
                : { id: call.id, name: call.name, ...parsedInput(call.arguments) },
            )
  const completion: Completion = {
    text,
    toolCalls,
    stopReason,
    ...(usage ? { usage } : {}),
    ...(reasoning ? { reasoning } : {}),
  }
  assertCompletedTools(config.provider, completion)
  assertNoKeyInAnswer(completion, secretOf(config))
  return completion
}
