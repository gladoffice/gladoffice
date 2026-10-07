// SPDX-License-Identifier: Apache-2.0
import type {
  AiChatRequest,
  AiChatResponse,
  AiSettings,
  AiStreamChunk,
  AiStreamRequest,
} from '../../ai-provider/src/types'
import { complete } from './client'
import { getConfiguration } from './settings'

/** Browser replacement for the upstream IPC shape. Settings passed by a document
 * cannot redirect a key: the user's explicitly configured browser vault is authoritative. */
export function createLegacyAiBridge() {
  const listeners = new Set<(chunk: AiStreamChunk) => void>()
  const requests = new Map<string, AbortController>()
  const emit = (chunk: AiStreamChunk) => {
    for (const listener of listeners) listener(chunk)
  }
  return {
    async getAiSettings(): Promise<AiSettings> {
      const c = await getConfiguration()
      const provider = c?.provider ?? 'openai'
      const providers = Object.fromEntries(
        ['anthropic', 'openai', 'gemini', 'custom'].map((id) => [
          id,
          {
            apiKey: id === provider && c ? 'configured-in-browser' : '',
            model: id === provider ? (c?.model ?? '') : '',
            ...(id === 'custom' && c?.baseUrl ? { baseUrl: c.baseUrl } : {}),
          },
        ]),
      )
      return { provider, providers, gskToolsEnabled: false, maxOutputTokens: 4096 } as AiSettings
    },
    async aiChat(request: AiChatRequest): Promise<AiChatResponse> {
      try {
        const config = await getConfiguration()
        if (!config) throw new Error('Configure your own API key using the shell AI button first.')
        const response = await complete(config, {
          system: request.system,
          messages: [{ role: 'user', text: request.user }],
        })
        return { ok: true, content: response.text }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'AI request failed.' }
      }
    },
    async aiStream(request: AiStreamRequest): Promise<void> {
      if (requests.has(request.requestId)) throw new Error('This AI request is already running.')
      const controller = new AbortController()
      requests.set(request.requestId, controller)
      // The legacy transport expects start to resolve immediately, then receives events.
      void (async () => {
        const timeout = setTimeout(() => controller.abort(), 180_000)
        const ping = setInterval(() => emit({ requestId: request.requestId, type: 'ping' }), 15_000)
        try {
          const config = await getConfiguration()
          if (!config)
            throw new Error('Configure your own API key using the shell AI button first.')
          const result = await complete(config, request, { signal: controller.signal })
          if (controller.signal.aborted) throw new Error('Request canceled.')
          if (result.text) emit({ requestId: request.requestId, type: 'delta', text: result.text })
          for (const toolCall of result.toolCalls)
            emit({ requestId: request.requestId, type: 'tool-call', toolCall })
          emit({ requestId: request.requestId, type: 'done', stopReason: result.stopReason })
        } catch (error) {
          emit({
            requestId: request.requestId,
            type: 'error',
            error: error instanceof Error ? error.message : 'AI request failed.',
          })
        } finally {
          clearTimeout(timeout)
          clearInterval(ping)
          requests.delete(request.requestId)
        }
      })()
    },
    async aiStreamCancel(requestId: string): Promise<void> {
      requests.get(requestId)?.abort()
    },
    onAiStream(handler: (chunk: AiStreamChunk) => void): () => void {
      listeners.add(handler)
      return () => listeners.delete(handler)
    },
    dispose(): void {
      for (const controller of requests.values()) controller.abort()
      requests.clear()
      listeners.clear()
    },
  }
}
