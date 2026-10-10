// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { streamCompletion } from '../src/client'
import type { AiConfiguration } from '../src/types'
const config: AiConfiguration = {
  provider: 'gemini',
  apiKey: 'FAKE_REVIEW_TERMINAL_KEY',
  model: 'mock',
  remember: false,
}
const request = { system: 'test', messages: [{ role: 'user' as const, text: 'test' }] }
const event = (data: unknown) =>
  `data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`

describe('independent unsuccessful terminal review', () => {
  it.each([
    ['sse', 'MALFORMED_FUNCTION_CALL'],
    ['json', 'MALFORMED_FUNCTION_CALL'],
    ['sse', 'UNEXPECTED_TOOL_CALL'],
    ['json', 'UNEXPECTED_TOOL_CALL'],
    ['sse', 'SAFETY'],
    ['json', 'SAFETY'],
  ] as const)(
    'rejects Gemini %s tools followed by unsuccessful terminal reason %s',
    async (mode, reason) => {
      const candidate = {
        index: 0,
        content: { parts: [{ functionCall: { id: 'call', name: 'edit', args: { value: 1 } } }] },
      }
      const wire =
        mode === 'sse'
          ? event({ candidates: [candidate] }) +
            event({ candidates: [{ index: 0, finishReason: reason }] })
          : JSON.stringify({ candidates: [{ ...candidate, finishReason: reason }] })
      const response = new Response(wire, {
        headers: { 'content-type': mode === 'sse' ? 'text/event-stream' : 'application/json' },
      })
      await expect(
        streamCompletion(config, request, {
          fetch: vi.fn().mockResolvedValue(response),
          onDelta: vi.fn(),
        }),
      ).rejects.toThrow()
      expect(response.body!.locked).toBe(false)
    },
  )

  it.each(['sse', 'json'] as const)(
    'rejects OpenAI %s tools followed by content_filter',
    async (mode) => {
      const call = { index: 0, id: 'call', function: { name: 'edit', arguments: '{"value":1}' } }
      const wire =
        mode === 'sse'
          ? event({ choices: [{ index: 0, delta: { tool_calls: [call] } }] }) +
            event({ choices: [{ index: 0, delta: {}, finish_reason: 'content_filter' }] }) +
            event('[DONE]')
          : JSON.stringify({
              choices: [{ message: { tool_calls: [call] }, finish_reason: 'content_filter' }],
            })
      const response = new Response(wire, {
        headers: { 'content-type': mode === 'sse' ? 'text/event-stream' : 'application/json' },
      })
      await expect(
        streamCompletion({ ...config, provider: 'openai' }, request, {
          fetch: vi.fn().mockResolvedValue(response),
          onDelta: vi.fn(),
        }),
      ).rejects.toThrow()
      expect(response.body!.locked).toBe(false)
    },
  )
})
