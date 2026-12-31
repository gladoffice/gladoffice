// SPDX-License-Identifier: Apache-2.0
import {
  AiConfigurationError,
  isDeepSeekEndpoint,
  isDesktopAi,
  modelReadsPictures,
  noEndpoint,
  providerFetch,
  secretOf,
  validateConfiguration,
} from './settings'
import {
  anthropicStop,
  assertNoKeyInAnswer,
  assertCompletedTools,
  cutOff,
  guardedText,
  readProviderJson,
  readProviderStream,
  toolInput,
  parsedArguments,
  geminiToolInput,
  usageOf,
  ProviderError,
  object,
  array,
  string,
  type Json,
  type StreamProgress,
} from './provider-stream'
import {
  classifyStatus,
  outputLimitIn,
  PROBLEM_KIND,
  PROVIDER_PROBLEMS,
  readErrorBody,
  waitSeconds,
} from './provider-problems'
import type { AiConfiguration, Completion, CompletionRequest, Message, ToolCall } from './types'

export { ProviderError, type ProviderErrorKind, type ProviderProblem } from './provider-stream'

type ToolResults = Extract<Message, { role: 'tool' }>['results']
/** The line before a tool's pictures where a provider cannot put them in the result itself. */
const imagesOf = (r: ToolResults[number]) => `Images returned by tool call ${r.id} (${r.name}):`
/**
 * What a model that cannot read pictures gets instead of them (docs/spec/ai.md, Pictures):
 * a provider that drops them silently leaves the model guessing what they show.
 */
const NO_PICTURES = (count: number) =>
  `[${count} picture${count === 1 ? '' : 's'} not sent: this model cannot read pictures. Say so if the task needs them.]`
type Image = { base64: string; mime: string }
/** Without pictures: the images become one line of text. */
const withoutImages = (images: Image[] | undefined, pictures: boolean) =>
  pictures || !images?.length
    ? { images, note: '' }
    : { images: undefined, note: NO_PICTURES(images.length) }

/**
 * Chat Completions tool messages take text only: the turn's tool pictures follow in one
 * user message, after every tool message of the turn (they must follow the call).
 */
function openAiToolMessages(results: ToolResults, pictures: boolean): Json[] {
  const messages: Json[] = results.map((r) => {
    const { note } = withoutImages(r.images, pictures)
    return { role: 'tool', tool_call_id: r.id, content: note ? `${r.output}\n${note}` : r.output }
  })
  const pictured = pictures ? results.filter((r) => r.images?.length) : []
  if (pictured.length)
    messages.push({
      role: 'user',
      content: pictured.flatMap((r): Json[] => [
        { type: 'text', text: imagesOf(r) },
        ...r.images!.map((i) => ({
          type: 'image_url',
          image_url: { url: `data:${i.mime};base64,${i.base64}` },
        })),
      ]),
    })
  return messages
}
function openAiMessages(
  request: CompletionRequest,
  echoReasoning = false,
  pictures = true,
): Json[] {
  return [
    { role: 'system', content: request.system },
    ...request.messages.flatMap((message): Json[] => {
      if (message.role === 'tool') return openAiToolMessages(message.results, pictures)
      if (message.role === 'assistant')
        return [
          {
            role: 'assistant',
            content: message.text || null,
            // DeepSeek in thinking mode wants a tool turn's reasoning back
            ...(echoReasoning && message.reasoning ? { reasoning_content: message.reasoning } : {}),
            ...(message.toolCalls?.length
              ? {
                  tool_calls: message.toolCalls.map((t) => ({
                    id: t.id,
                    type: 'function',
                    function: { name: t.name, arguments: JSON.stringify(t.input) },
                  })),
                }
              : {}),
          },
        ]
      const { images, note } = withoutImages(message.images, pictures)
      return [
        {
          role: 'user',
          content: images?.length
            ? [
                { type: 'text', text: message.text },
                ...images.map((i) => ({
                  type: 'image_url',
                  image_url: { url: `data:${i.mime};base64,${i.base64}` },
                })),
              ]
            : note
              ? `${message.text}\n${note}`
              : message.text,
        },
      ]
    }),
  ]
}
function anthropicMessages(messages: Message[]): Json[] {
  return messages.map((m) => {
    if (m.role === 'tool')
      return {
        role: 'user',
        content: m.results.map((r) => ({
          type: 'tool_result',
          tool_use_id: r.id,
          // a tool_result holds text and image blocks
          content: r.images?.length
            ? [
                { type: 'text', text: r.output },
                ...r.images.map((i) => ({
                  type: 'image',
                  source: { type: 'base64', media_type: i.mime, data: i.base64 },
                })),
              ]
            : r.output,
          is_error: r.isError === true,
        })),
      }
    const content: Json[] = m.text ? [{ type: 'text', text: m.text }] : []
    if (m.role === 'assistant')
      content.push(
        ...(m.toolCalls ?? []).map((t) => ({
          type: 'tool_use',
          id: t.id,
          name: t.name,
          input: t.input,
        })),
      )
    else
      content.push(
        ...(m.images ?? []).map((i) => ({
          type: 'image',
          source: { type: 'base64', media_type: i.mime, data: i.base64 },
        })),
      )
    return { role: m.role, content }
  })
}
const EPHEMERAL = { type: 'ephemeral' }
/**
 * Anthropic caches the prefix up to each `cache_control` breakpoint (at most four).
 * Marked: the last tool, the system block and the last block of the last message;
 * the next turn of the run reads the cache up to that message.
 */
function withLastBlockCached(messages: Json[]): Json[] {
  const last = messages.at(-1)
  const content = array(last?.content)
  if (!last || !content.length) return messages
  return [
    ...messages.slice(0, -1),
    {
      ...last,
      content: [...content.slice(0, -1), { ...object(content.at(-1)), cache_control: EPHEMERAL }],
    },
  ]
}
function geminiMessages(messages: Message[]): Json[] {
  return messages.map((m) => {
    if (m.role === 'tool')
      return {
        role: 'user',
        parts: [
          ...m.results.map((r) => ({
            functionResponse: {
              id: r.id,
              name: r.name,
              response: { output: r.output, isError: r.isError === true },
            },
          })),
          // functionResponse.parts takes pictures on some models only: they follow the
          // responses as ordinary parts of the same turn
          ...m.results
            .filter((r) => r.images?.length)
            .flatMap((r): Json[] => [
              { text: imagesOf(r) },
              ...r.images!.map((i) => ({ inlineData: { mimeType: i.mime, data: i.base64 } })),
            ]),
        ],
      }
    const parts: Json[] = m.text ? [{ text: m.text }] : []
    if (m.role === 'assistant')
      parts.push(
        ...(m.toolCalls ?? []).map((t) => ({
          functionCall: { id: t.id, name: t.name, args: t.input },
          ...(t.signature ? { thoughtSignature: t.signature } : {}),
        })),
      )
    else
      parts.push(
        ...(m.images ?? []).map((i) => ({ inlineData: { mimeType: i.mime, data: i.base64 } })),
      )
    return { role: m.role === 'assistant' ? 'model' : 'user', parts }
  })
}
/**
 * Anthropic requires a limit and many custom endpoints default to 4,096 tokens, which a
 * reasoning model spends before its answer; OpenAI and Gemini default to the model's own.
 */
const DEFAULT_OUTPUT_LIMIT = 32000
/** DeepSeek's own maximum: its thinking alone can pass 32,000 tokens (docs/spec/ai.md) */
const DEEPSEEK_OUTPUT_LIMIT = 393216
/** Output limits providers named in a refusal, for this page's later requests to the model. */
const learnedLimits = new Map<string, number>()
const modelKey = (config: AiConfiguration) => `${config.baseUrl ?? config.provider} ${config.model}`
export function buildRequest(
  input: AiConfiguration,
  request: CompletionRequest,
  stream = false,
): { url: string; headers: Record<string, string>; body: Json } {
  const config = validateConfiguration(input)
  // a local agent and copy prompt have no endpoint: nothing is sent anywhere
  if (noEndpoint(config.provider)) throw new AiConfigurationError('provider')
  // A caller's limit is sent as given; otherwise room for reasoning and long tool
  // arguments (docs/spec/ai.md, Output limit).
  const deepseekLimit = config.provider === 'custom' && isDeepSeekEndpoint(config.baseUrl)
  const cap = deepseekLimit ? DEEPSEEK_OUTPUT_LIMIT : 65536
  const explicit =
    request.maxTokens === undefined ? undefined : Math.min(cap, Math.max(1, request.maxTokens))
  const limit = Math.min(
    explicit ?? (deepseekLimit ? DEEPSEEK_OUTPUT_LIMIT : DEFAULT_OUTPUT_LIMIT),
    learnedLimits.get(modelKey(config)) ?? cap,
  )
  if (config.provider === 'anthropic')
    return {
      url: 'https://api.anthropic.com/v1/messages',
      headers: {
        'content-type': 'application/json',
        'x-api-key': config.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: {
        model: config.model,
        system: [{ type: 'text', text: request.system, cache_control: EPHEMERAL }],
        messages: withLastBlockCached(anthropicMessages(request.messages)),
        max_tokens: limit,
        stream,
        ...(request.tools?.length
          ? {
              tools: request.tools.map((t, i, all) => ({
                name: t.name,
                description: t.description,
                input_schema: t.inputSchema,
                ...(i === all.length - 1 ? { cache_control: EPHEMERAL } : {}),
              })),
            }
          : {}),
        ...(request.toolChoice ? { tool_choice: { type: 'tool', name: request.toolChoice } } : {}),
      },
    }
  if (config.provider === 'gemini')
    return {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.model.replace(/^models\//, ''))}:${stream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': config.apiKey },
      body: {
        systemInstruction: { parts: [{ text: request.system }] },
        contents: geminiMessages(request.messages),
        ...(explicit ? { generationConfig: { maxOutputTokens: explicit } } : {}),
        ...(request.tools?.length
          ? {
              tools: [
                {
                  functionDeclarations: request.tools.map((t) => ({
                    name: t.name,
                    description: t.description,
                    parameters: t.inputSchema,
                  })),
                },
              ],
            }
          : {}),
        ...(request.toolChoice
          ? {
              toolConfig: {
                functionCallingConfig: { mode: 'ANY', allowedFunctionNames: [request.toolChoice] },
              },
            }
          : {}),
      },
    }
  const deepseek = config.provider === 'custom' && isDeepSeekEndpoint(config.baseUrl)
  // Always on or off, else as the editor asks (docs/spec/ai.md, Thinking)
  const thinks = deepseek && (config.thinking ?? request.thinking ?? false)
  return {
    url: `${config.provider === 'custom' ? config.baseUrl : 'https://api.openai.com/v1'}/chat/completions`,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}` },
    body: {
      model: config.model,
      messages: openAiMessages(request, thinks, modelReadsPictures(config) !== false),
      ...(config.provider === 'custom'
        ? { max_tokens: limit }
        : explicit
          ? { max_completion_tokens: explicit }
          : {}),
      // DeepSeek thinks by default and spends the output limit on it (docs/spec/ai.md, Thinking)
      ...(deepseek ? { thinking: { type: thinks ? 'enabled' : 'disabled' } } : {}),
      stream,
      // OpenAI reports usage, cache hits included, in a stream only on request; custom
      // endpoints may reject the field.
      ...(stream && config.provider === 'openai'
        ? { stream_options: { include_usage: true } }
        : {}),
      ...(request.tools?.length
        ? {
            tools: request.tools.map((t) => ({
              type: 'function',
              function: { name: t.name, description: t.description, parameters: t.inputSchema },
            })),
          }
        : {}),
      ...(request.toolChoice
        ? { tool_choice: { type: 'function', function: { name: request.toolChoice } } }
        : {}),
    },
  }
}
function normalizeResponse(config: AiConfiguration, data: unknown): Completion {
  const json = object(data)
  if (json.error || json.type === 'error')
    throw new ProviderError('endpoint', 'The provider returned an error response.')
  const usage = usageOf(config.provider, json)
  const withUsage = (completion: Completion): Completion =>
    usage ? { ...completion, usage } : completion
  if (config.provider === 'anthropic') {
    const blocks = array(json.content).map(object)
    return withUsage({
      text: blocks
        .filter((b) => b.type === 'text')
        .map((b) => string(b.text))
        .join(''),
      toolCalls:
        anthropicStop(json.stop_reason) === 'max_tokens'
          ? blocks
              .filter((b) => b.type === 'tool_use')
              .map((b) => cutOff({ id: string(b.id), name: string(b.name) }))
          : blocks
              .filter((b) => b.type === 'tool_use')
              .map((b) => ({ id: string(b.id), name: string(b.name), input: toolInput(b.input) })),
      stopReason: anthropicStop(json.stop_reason),
    })
  }
  if (config.provider === 'gemini') {
    const candidate = object(array(json.candidates)[0])
    const blocks = array(object(candidate.content).parts).map(object)
    if (!blocks.length)
      throw new ProviderError(
        'endpoint',
        'The provider returned no content. The response may have been blocked by its safety filters.',
      )
    return withUsage({
      text: blocks
        .filter((b) => !b.thought)
        .map((b) => string(b.text))
        .join(''),
      toolCalls: blocks
        .filter((b) => b.functionCall)
        .map((b, i) => {
          const c = object(b.functionCall)
          const call = {
            id: string(c.id) || `call-${i}`,
            name: string(c.name),
            signature: string(b.thoughtSignature) || undefined,
          }
          return candidate.finishReason === 'MAX_TOKENS'
            ? cutOff(call)
            : { ...call, input: geminiToolInput(c) }
        }),
      stopReason:
        candidate.finishReason === 'MAX_TOKENS'
          ? 'max_tokens'
          : string(candidate.finishReason).toLowerCase(),
    })
  }
  const choice = object(array(json.choices)[0])
  if (!choice.message) throw new ProviderError('endpoint', 'The provider returned no completion.')
  const message = object(choice.message)
  const toolCalls: ToolCall[] = array(message.tool_calls).map((raw) => {
    const t = object(raw)
    const fn = object(t.function)
    if (choice.finish_reason === 'length')
      return cutOff({ id: string(t.id), name: string(fn.name) })
    const parsed = parsedArguments(string(fn.arguments))
    return 'inputError' in parsed
      ? { id: string(t.id), name: string(fn.name), input: {}, inputError: parsed.inputError }
      : { id: string(t.id), name: string(fn.name), input: toolInput(parsed.value) }
  })
  const reasoning = config.provider === 'custom' ? string(message.reasoning_content) : ''
  return withUsage({
    text: string(message.content) || string(message.refusal),
    ...(reasoning ? { reasoning } : {}),
    toolCalls,
    stopReason: choice.finish_reason === 'length' ? 'max_tokens' : string(choice.finish_reason),
  })
}
interface RequestOptions {
  signal?: AbortSignal
  fetch?: typeof fetch
}
/**
 * One explicit user request, sent again only when the provider refused its output limit and
 * named its own: twice at most, as vLLM names its context first and then what is left of it. No proxy fallback, background network, or key-bearing URL.
 */
async function fetchCompletion(
  config: AiConfiguration,
  request: CompletionRequest,
  options: RequestOptions,
  stream: boolean,
  refits = 0,
): Promise<Response> {
  const built = buildRequest(config, request, stream)
  let response: Response
  try {
    response = await (options.fetch ?? providerFetch())(built.url, {
      method: 'POST',
      headers: built.headers,
      body: JSON.stringify(built.body),
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      mode: 'cors',
      ...(options.signal ? { signal: options.signal } : {}),
    })
  } catch (error) {
    if (options.signal?.aborted) throw new Error('Request canceled.', { cause: error })
    // the desktop app's Work fully offline (docs/spec/desktop.md, Offline mode)
    if (error instanceof TypeError && error.message === 'offline')
      throw new ProviderError('network', PROVIDER_PROBLEMS.offline, 'offline', { cause: error })
    throw new ProviderError(
      'network',
      isDesktopAi()
        ? 'GladOffice could not reach this provider. Check your connection, the endpoint address, and any proxy or firewall.'
        : 'The browser could not reach this provider. Possible causes include CORS, a blocked redirect, offline access, or local-network permissions. The endpoint must allow your origin; GladOffice cannot bypass browser security.',
      undefined,
      { cause: error },
    )
  }
  if (options.signal?.aborted) {
    void response.body?.cancel().catch(() => undefined)
    throw new Error('Request canceled.')
  }
  if (!response.ok) {
    // The body is read only to classify the failure, never reflected: it may echo keys,
    // prompts, or untrusted markup (docs/spec/ai.md, Provider problems).
    const body = await readErrorBody(response)
    const sent = Number(built.body.max_tokens)
    const named =
      response.status === 400 && sent && refits < 2 ? outputLimitIn(body, sent) : undefined
    if (named && !options.signal?.aborted) {
      // what the context has left depends on the conversation: only the model's own is kept
      if (!/context length/i.test(body)) learnedLimits.set(modelKey(config), named)
      const smaller = { ...request, maxTokens: named }
      return fetchCompletion(config, smaller, options, stream, refits + 1)
    }
    const fixed = config.provider !== 'custom'
    const problem = classifyStatus(response.status, body, fixed, response.headers)
    throw new ProviderError(
      PROBLEM_KIND[problem],
      `Provider returned HTTP ${response.status}. ${PROVIDER_PROBLEMS[problem]}`,
      problem,
      { wait: problem === 'rate-limit' ? waitSeconds(response.headers, body) : undefined },
    )
  }
  return response
}
async function readCompletion(
  config: AiConfiguration,
  response: Response,
  signal?: AbortSignal,
  checkKey = false,
): Promise<Completion> {
  let data: unknown
  try {
    data = await readProviderJson(response, signal)
  } catch (error) {
    if (signal?.aborted) throw new Error('Request canceled.', { cause: error })
    // the settings are right when the answer only broke off
    if (error instanceof ProviderError && error.problem === 'connection-lost') throw error
    throw new ProviderError(
      'endpoint',
      'The provider returned an invalid JSON response. Check the endpoint and model settings.',
      undefined,
      { cause: error },
    )
  }
  const completion = normalizeResponse(config, data)
  assertCompletedTools(config.provider, completion)
  // best effort: the assembled answer, never the provider's raw JSON or its field names
  if (checkKey) assertNoKeyInAnswer(completion, secretOf(config))
  return completion
}

/** Buffered compatibility API; shared-agent requests use streamCompletion. */
export async function complete(
  config: AiConfiguration,
  request: CompletionRequest,
  options: RequestOptions = {},
): Promise<Completion> {
  // a buffered answer is checked for the key too (a generated file must not carry it)
  return readCompletion(
    config,
    await fetchCompletion(config, request, options, false),
    options.signal,
    true,
  )
}

/** Text is incremental; tool arguments remain private until the entire response validates. */
export async function streamCompletion(
  input: AiConfiguration,
  request: CompletionRequest,
  options: RequestOptions & {
    onDelta: (text: string) => void
    /** Thinking or a tool call being written, before any visible text. */
    onProgress?: (progress: StreamProgress) => void
  },
): Promise<Completion> {
  const config = validateConfiguration(input)
  const ensureActive = () => {
    if (options.signal?.aborted) throw new Error('Request canceled.')
  }
  ensureActive()
  const response = await fetchCompletion(config, request, options, true)
  // the key is read once the request went: a sealed key is opened only by that request
  const text = guardedText(secretOf(config), (delta) => {
    ensureActive()
    options.onDelta(delta)
    ensureActive()
  })
  const streaming =
    response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ===
    'text/event-stream'
  const completion = streaming
    ? await readProviderStream(
        config,
        response,
        (delta) => text.append(delta),
        options.signal,
        options.onProgress,
      )
    : await readCompletion(config, response, options.signal, true)
  ensureActive()
  assertNoKeyInAnswer(completion, secretOf(config))
  if (!streaming) text.append(completion.text)
  text.finish()
  ensureActive()
  return completion
}
