// SPDX-License-Identifier: Apache-2.0
// docs/spec/ai.md, Images in tool results
import { describe, expect, it, vi } from 'vitest'
import { buildRequest } from '../src/client'
import type { AiConfiguration, CompletionRequest } from '../src/types'
vi.mock('@gladoffice/platform', () => ({ platform: { settings: { get: vi.fn(), set: vi.fn() } } }))

const config = (provider: AiConfiguration['provider']): AiConfiguration => ({
  provider,
  apiKey: 'private-test-value',
  model: 'model-test',
  remember: false,
  ...(provider === 'custom' ? { baseUrl: 'https://llm.example.com/v1' } : {}),
})
const png = { base64: 'iVBORw0KGgo=', mime: 'image/png' }
const request: CompletionRequest = {
  system: 'Office helper',
  messages: [
    { role: 'user', text: 'Look at page 1' },
    {
      role: 'assistant',
      text: '',
      toolCalls: [
        { id: 'call-1', name: 'render', input: { pages: [1] } },
        { id: 'call-2', name: 'design_read', input: {} },
      ],
    },
    {
      role: 'tool',
      results: [
        { id: 'call-1', name: 'render', output: 'Page 1, 800×600', images: [png] },
        { id: 'call-2', name: 'design_read', output: '{"pages":1}' },
      ],
    },
  ],
}
type Body = Record<string, unknown> & { messages?: Record<string, unknown>[] }

describe('tool result images per provider', () => {
  it('Anthropic puts tool images in the tool_result as image blocks', () => {
    const body = buildRequest(config('anthropic'), request).body as Body
    const results = body.messages!.at(-1)!.content as Record<string, unknown>[]
    expect(results[0]).toMatchObject({
      type: 'tool_result',
      tool_use_id: 'call-1',
      content: [
        { type: 'text', text: 'Page 1, 800×600' },
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png.base64 } },
      ],
    })
    // a result without images keeps its plain text content; the last block is cached
    expect(results[1]).toMatchObject({
      content: '{"pages":1}',
      cache_control: { type: 'ephemeral' },
    })
  })

  it('OpenAI and custom endpoints follow the tool messages with one user message of images', () => {
    for (const provider of ['openai', 'custom'] as const) {
      const body = buildRequest(config(provider), request).body as Body
      const tail = body.messages!.slice(-3)
      expect(tail.map((m) => m.role)).toEqual(['tool', 'tool', 'user'])
      expect(tail[0]).toEqual({ role: 'tool', tool_call_id: 'call-1', content: 'Page 1, 800×600' })
      expect(tail[2]!.content).toEqual([
        { type: 'text', text: 'Images returned by tool call call-1 (render):' },
        { type: 'image_url', image_url: { url: `data:image/png;base64,${png.base64}` } },
      ])
    }
  })

  it('Gemini adds tool images as inline parts after the function responses', () => {
    const body = buildRequest(config('gemini'), request).body as Record<string, unknown>
    const contents = body.contents as { role: string; parts: Record<string, unknown>[] }[]
    const turn = contents.at(-1)!
    expect(turn.role).toBe('user')
    expect(turn.parts.map((p) => Object.keys(p)[0])).toEqual([
      'functionResponse',
      'functionResponse',
      'text',
      'inlineData',
    ])
    expect(turn.parts[3]).toEqual({ inlineData: { mimeType: 'image/png', data: png.base64 } })
  })

  it('a turn without tool images is sent exactly as before', () => {
    const plain: CompletionRequest = {
      ...request,
      messages: request.messages.map((m) =>
        m.role === 'tool' ? { ...m, results: m.results.map(({ images: _images, ...r }) => r) } : m,
      ),
    }
    const openai = buildRequest(config('openai'), plain).body as Body
    expect(openai.messages!.at(-1)!.role).toBe('tool')
    const gemini = buildRequest(config('gemini'), plain).body as Record<string, unknown>
    const turn = (gemini.contents as { parts: unknown[] }[]).at(-1)!
    expect(turn.parts).toHaveLength(2)
  })
})

it('a model that cannot read pictures gets a line instead of them', () => {
  const textOnly = { ...config('custom'), model: 'deepseek-v4-pro' }
  const withPicture: CompletionRequest = {
    ...request,
    messages: [
      { role: 'user', text: 'What is this?', images: [png] },
      ...request.messages.slice(1),
    ],
  }
  const body = buildRequest(textOnly, withPicture).body as Body
  expect(JSON.stringify(body)).not.toContain(png.base64)
  expect(body.messages![1]!.content).toBe(
    'What is this?\n[1 picture not sent: this model cannot read pictures. Say so if the task needs them.]',
  )
  expect(body.messages!.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'call-2' })
  expect(body.messages!.at(-2)!.content).toContain('[1 picture not sent')
  // ticked in the settings, or an unknown model: the pictures go
  const ticked = buildRequest({ ...textOnly, pictures: true }, withPicture).body as Body
  expect(JSON.stringify(ticked)).toContain(png.base64)
})
