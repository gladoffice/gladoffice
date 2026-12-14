// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { decide } from '../src/decide'
import { ProviderError } from '../src/client'
import { forgetConfiguration } from '../src/settings'
import type { AiConfiguration } from '../src/types'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
afterEach(async () => {
  store.set.mockReset()
  await forgetConfiguration()
})

const chat: AiConfiguration = {
  provider: 'anthropic',
  apiKey: 'chat-key-value',
  model: 'claude-test',
  remember: false,
}
const questions = {
  team: {
    type: 'choice',
    instructions: 'Which team should own this ticket?',
    criteria: { frontend: 'Rendering issues.', payments: 'Checkout issues.', account: null },
  },
  is_bug: { type: 'noul', instructions: 'Is this a defect?' },
  urgency: {
    type: 'score',
    instructions: 'How urgent is this?',
    criteria: ['Can wait', 'This week', 'Right now'],
  },
} as const
const state = { ticket: 'The checkout page is blank after I click Pay.' }
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
type Init = RequestInit & { headers: Record<string, string> }

describe("decisions answer with the user's model", () => {
  it('asks every question in one forced tool call and returns typed answers', async () => {
    const fetch = vi.fn(async (_url: string, _init: Init) =>
      json({
        content: [
          {
            type: 'tool_use',
            id: 'call-1',
            name: 'answer',
            input: { q0: 'payments', q1: true, q2: 2 },
          },
        ],
        stop_reason: 'tool_use',
      }),
    )
    const result = await decide(state, questions, {
      configuration: chat,
      fetch: fetch as typeof globalThis.fetch,
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('https://api.anthropic.com/v1/messages')
    const body = JSON.parse(init.body as string)
    expect(body.tool_choice).toEqual({ type: 'tool', name: 'answer' })
    expect(body.tools).toHaveLength(1)
    expect(body.tools[0].input_schema).toMatchObject({
      type: 'object',
      required: ['q0', 'q1', 'q2'],
      properties: {
        q0: { type: 'string', enum: ['frontend', 'payments', 'account'] },
        q1: { type: 'boolean' },
        q2: { type: 'integer', minimum: 0, maximum: 2 },
      },
    })
    const prompt = body.messages[0].content[0].text as string
    for (const text of [
      'The checkout page is blank',
      'Which team',
      'Is this a defect',
      'This week',
    ])
      expect(prompt).toContain(text)
    expect(result.model).toBe('claude-test')
    expect(result.answers).toEqual({
      team: {
        type: 'choice',
        choice: 'payments',
        probabilities: { frontend: 0, payments: 1, account: 0 },
      },
      is_bug: { type: 'noul', noul: 1 },
      urgency: {
        type: 'score',
        score: 2,
        legend: { '0': 'Can wait', '1': 'This week', '2': 'Right now' },
        probabilities: { '0': 0, '1': 0, '2': 1 },
      },
    })
  })

  it('forces the tool on OpenAI-compatible and Gemini requests too', async () => {
    const openai = vi.fn(async (_url: string, _init: Init) =>
      json({
        choices: [
          {
            message: {
              tool_calls: [
                {
                  id: 'c1',
                  type: 'function',
                  function: { name: 'answer', arguments: '{"q0":"No"}' },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      }),
    )
    const one = {
      pick: { type: 'choice', instructions: 'Pick', criteria: { Yes: null, No: null } },
    } as const
    const answer = await decide('text', one, {
      configuration: { ...chat, provider: 'openai' },
      fetch: openai as typeof fetch,
    })
    expect(answer.answers.pick.choice).toBe('No')
    expect(JSON.parse(openai.mock.calls[0]![1].body as string).tool_choice).toEqual({
      type: 'function',
      function: { name: 'answer' },
    })
    const gemini = vi.fn(async (_url: string, _init: Init) =>
      json({
        candidates: [
          {
            content: { parts: [{ functionCall: { name: 'answer', args: { q0: 'Yes' } } }] },
            finishReason: 'STOP',
          },
        ],
      }),
    )
    await decide('text', one, {
      configuration: { ...chat, provider: 'gemini' },
      fetch: gemini as typeof fetch,
    })
    expect(JSON.parse(gemini.mock.calls[0]![1].body as string).toolConfig).toEqual({
      functionCallingConfig: { mode: 'ANY', allowedFunctionNames: ['answer'] },
    })
  })

  it('a custom endpoint decides without a forced tool choice', async () => {
    const custom = vi.fn(async (_url: string, _init: Init) =>
      json({
        choices: [
          {
            message: {
              content: '',
              tool_calls: [
                {
                  id: 'c1',
                  type: 'function',
                  function: { name: 'answer', arguments: '{"q0":"Yes"}' },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      }),
    )
    const one = {
      pick: { type: 'choice', instructions: 'Pick', criteria: { Yes: null, No: null } },
    } as const
    const answer = await decide('text', one, {
      configuration: {
        ...chat,
        provider: 'custom',
        model: 'deepseek-flash',
        baseUrl: 'https://api.deepseek.com/v1',
      },
      fetch: custom as typeof fetch,
    })
    expect(answer.answers.pick.choice).toBe('Yes')
    const body = JSON.parse(custom.mock.calls[0]![1].body as string)
    expect(body.tool_choice).toBeUndefined()
    // a reasoning model thinks before it calls: room for that, not a few hundred tokens
    expect(body.max_tokens).toBeGreaterThanOrEqual(4096)
    // no call at all is an error, never a guess
    const silent = vi.fn(async () =>
      json({ choices: [{ message: { content: 'Yes' }, finish_reason: 'stop' }] }),
    )
    await expect(
      decide('text', one, {
        configuration: { ...chat, provider: 'custom', baseUrl: 'https://api.deepseek.com/v1' },
        fetch: silent as typeof fetch,
      }),
    ).rejects.toBeInstanceOf(ProviderError)
  })

  it('a decision never thinks and gives up after its own deadline', async () => {
    const one = {
      pick: { type: 'choice', instructions: 'Pick', criteria: { Yes: null, No: null } },
    } as const
    // the provider never answers: the decision fails on its own, well before the
    // editor's 30-second call deadline, so the caller's rules can take over
    const hanging = vi.fn(
      (_url: string, init: Init) =>
        new Promise<Response>((_resolve, reject) =>
          init.signal!.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))),
        ),
    )
    const started = Date.now()
    await expect(
      decide('text', one, {
        configuration: {
          ...chat,
          provider: 'custom',
          model: 'deepseek-v4-pro',
          baseUrl: 'https://api.deepseek.com',
          thinking: true,
        },
        fetch: hanging as typeof fetch,
        timeoutMs: 50,
      }),
    ).rejects.toBeInstanceOf(ProviderError)
    // Hang guard: the 50 ms limit, not the hanging fetch, ends the call
    expect(Date.now() - started).toBeLessThan(5000)
    const body = JSON.parse(hanging.mock.calls[0]![1].body as string)
    expect(body.thinking).toEqual({ type: 'disabled' })
  })

  it('rejects an answer outside the options', async () => {
    const fetch = vi.fn(async () =>
      json({
        content: [
          { type: 'tool_use', id: 'c', name: 'answer', input: { q0: 'legal', q1: true, q2: 0 } },
        ],
        stop_reason: 'tool_use',
      }),
    )
    await expect(
      decide(state, questions, { configuration: chat, fetch: fetch as typeof globalThis.fetch }),
    ).rejects.toBeInstanceOf(ProviderError)
  })

  it('refuses malformed questions before any request', async () => {
    const fetch = vi.fn()
    for (const bad of [
      {},
      { s: { type: 'score', instructions: 'x', criteria: ['only one'] } },
      { c: { type: 'choice', instructions: 'x', criteria: {} } },
    ])
      await expect(
        decide(state, bad as never, {
          configuration: chat,
          fetch: fetch as typeof globalThis.fetch,
        }),
      ).rejects.toBeInstanceOf(ProviderError)
    expect(fetch).not.toHaveBeenCalled()
  })
})
