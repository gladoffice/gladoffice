// SPDX-License-Identifier: Apache-2.0
import { validateConfiguration } from './settings'
import type { AiConfiguration, Completion, CompletionRequest, Message, ToolCall } from './types'

type Json = Record<string, unknown>
const object = (v: unknown): Json =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {}
const array = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const string = (v: unknown): string => (typeof v === 'string' ? v : '')
function openAiMessages(request: CompletionRequest): Json[] {
  return [
    { role: 'system', content: request.system },
    ...request.messages.flatMap((message): Json[] => {
      if (message.role === 'tool')
        return message.results.map((r) => ({ role: 'tool', tool_call_id: r.id, content: r.output }))
      if (message.role === 'assistant')
        return [
          {
            role: 'assistant',
            content: message.text || null,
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
      return [
        {
          role: 'user',
          content: message.images?.length
            ? [
                { type: 'text', text: message.text },
                ...message.images.map((i) => ({
                  type: 'image_url',
                  image_url: { url: `data:${i.mime};base64,${i.base64}` },
                })),
              ]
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
          content: r.output,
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
function geminiMessages(messages: Message[]): Json[] {
  return messages.map((m) => {
    if (m.role === 'tool')
      return {
        role: 'user',
        parts: m.results.map((r) => ({
          functionResponse: {
            id: r.id,
            name: r.name,
            response: { output: r.output, isError: r.isError === true },
          },
        })),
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
export function buildRequest(
  input: AiConfiguration,
  request: CompletionRequest,
): { url: string; headers: Record<string, string>; body: Json } {
  const config = validateConfiguration(input)
  const limit = Math.min(65536, Math.max(1, request.maxTokens ?? 4096))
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
        system: request.system,
        messages: anthropicMessages(request.messages),
        max_tokens: limit,
        ...(request.tools?.length
          ? {
              tools: request.tools.map((t) => ({
                name: t.name,
                description: t.description,
                input_schema: t.inputSchema,
              })),
            }
          : {}),
      },
    }
  if (config.provider === 'gemini')
    return {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.model.replace(/^models\//, ''))}:generateContent`,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': config.apiKey },
      body: {
        systemInstruction: { parts: [{ text: request.system }] },
        contents: geminiMessages(request.messages),
        generationConfig: { maxOutputTokens: limit },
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
      },
    }
  return {
    url: `${config.provider === 'custom' ? config.baseUrl : 'https://api.openai.com/v1'}/chat/completions`,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}` },
    body: {
      model: config.model,
      messages: openAiMessages(request),
      ...(config.provider === 'custom' ? { max_tokens: limit } : { max_completion_tokens: limit }),
      stream: false,
      ...(request.tools?.length
        ? {
            tools: request.tools.map((t) => ({
              type: 'function',
              function: { name: t.name, description: t.description, parameters: t.inputSchema },
            })),
          }
        : {}),
    },
  }
}
function normalizeResponse(config: AiConfiguration, data: unknown): Completion {
  const json = object(data)
  if (config.provider === 'anthropic') {
    const blocks = array(json.content).map(object)
    return {
      text: blocks
        .filter((b) => b.type === 'text')
        .map((b) => string(b.text))
        .join(''),
      toolCalls: blocks
        .filter((b) => b.type === 'tool_use')
        .map((b) => ({ id: string(b.id), name: string(b.name), input: object(b.input) })),
      stopReason: string(json.stop_reason),
    }
  }
  if (config.provider === 'gemini') {
    const candidate = object(array(json.candidates)[0])
    const blocks = array(object(candidate.content).parts).map(object)
    if (!blocks.length)
      throw new Error(
        'The provider returned no content. The response may have been blocked by its safety filters.',
      )
    return {
      text: blocks
        .filter((b) => !b.thought)
        .map((b) => string(b.text))
        .join(''),
      toolCalls: blocks
        .filter((b) => b.functionCall)
        .map((b, i) => {
          const c = object(b.functionCall)
          return {
            id: string(c.id) || `call-${i}`,
            name: string(c.name),
            input: object(c.args),
            signature: string(b.thoughtSignature) || undefined,
          }
        }),
      stopReason:
        candidate.finishReason === 'MAX_TOKENS'
          ? 'max_tokens'
          : string(candidate.finishReason).toLowerCase(),
    }
  }
  const choice = object(array(json.choices)[0])
  if (!choice.message) throw new Error('The provider returned no completion.')
  const message = object(choice.message)
  const toolCalls: ToolCall[] = array(message.tool_calls).map((raw) => {
    const t = object(raw)
    const fn = object(t.function)
    let input: unknown
    try {
      input = JSON.parse(string(fn.arguments))
    } catch {
      throw new Error(
        'The provider returned invalid tool arguments. No document action was applied.',
      )
    }
    return { id: string(t.id), name: string(fn.name), input: object(input) }
  })
  return {
    text: string(message.content),
    toolCalls,
    stopReason: choice.finish_reason === 'length' ? 'max_tokens' : string(choice.finish_reason),
  }
}
/** One explicit user request. No retries, proxy fallback, background network, or key-bearing URL. */
export async function complete(
  config: AiConfiguration,
  request: CompletionRequest,
  options: { signal?: AbortSignal; fetch?: typeof fetch } = {},
): Promise<Completion> {
  const built = buildRequest(config, request)
  let response: Response
  try {
    response = await (options.fetch ?? fetch)(built.url, {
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
  } catch {
    if (options.signal?.aborted) throw new Error('Request canceled.')
    throw new Error(
      'The browser could not reach this provider. Possible causes include CORS, a blocked redirect, offline access, or local-network permissions. The endpoint must allow your origin; GladOffice cannot bypass browser security.',
    )
  }
  if (!response.ok) {
    // Never reflect provider response bodies: they may echo keys, prompts, or untrusted markup.
    const reason =
      response.status === 401 || response.status === 403
        ? 'Check your API key and provider permissions.'
        : response.status === 429
          ? 'The provider rate limit or quota was reached.'
          : 'Check the model ID and endpoint in AI settings.'
    throw new Error(`Provider returned HTTP ${response.status}. ${reason}`)
  }
  let data: unknown
  try {
    data = await response.json()
  } catch {
    throw new Error(
      'The provider returned an invalid JSON response. Check the endpoint and model settings.',
    )
  }
  return normalizeResponse(config, data)
}
