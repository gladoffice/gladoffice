// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { decide } from '../src/decide'
import { JEV_OPENROUTER_URL, JEV_TYPESAFE_URL, JevError, callJev } from '../src/jev'
import { ProviderError } from '../src/client'
import { AiConfigurationError, forgetConfiguration, validateConfiguration } from '../src/settings'
import { en } from '../src/locales/en'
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
const withJev: AiConfiguration = {
  ...chat,
  decisions: { via: 'jev-openrouter', apiKey: 'or-key-value' },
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
const jevAnswers = {
  team: {
    type: 'choice',
    choice: 'payments',
    probabilities: { frontend: 0.1, payments: 0.85, account: 0.05 },
    confidence: 0.8,
  },
  is_bug: { type: 'noul', noul: 0.97 },
  urgency: {
    type: 'score',
    score: 1.8,
    legend: { '0': 'Can wait', '1': 'This week', '2': 'Right now' },
    probabilities: { '0': 0.05, '1': 0.1, '2': 0.85 },
    confidence: 0.7,
  },
}
const jevResponse = {
  id: 'gen-dec-1',
  model: 'typesafe/jev-1.13-20260917',
  provider: 'TypeSafe',
  answers: jevAnswers,
  usage: { input_tokens: 275, output_tokens: 20, cost: 0.00003 },
}
const noDelay = vi.fn(async () => undefined)

describe("decisions answer with the user's model without a Jev key", () => {
  it('asks every question in one forced tool call and returns Jev-shaped answers', async () => {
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
})

describe('decisions call Jev through OpenRouter in the browser', () => {
  it('posts the state and questions to OpenRouter with the OpenRouter key', async () => {
    const fetch = vi.fn(async (_url: string, _init: Init) => json(jevResponse))
    const result = await decide(state, questions, {
      configuration: withJev,
      fetch: fetch as typeof globalThis.fetch,
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('https://openrouter.ai/api/v1/systemone')
    expect(url).toBe(JEV_OPENROUTER_URL)
    expect(init.method).toBe('POST')
    expect(init.headers).toEqual({
      'content-type': 'application/json',
      authorization: 'Bearer or-key-value',
    })
    expect(init.credentials).toBe('omit')
    expect(init.redirect).toBe('error')
    expect(JSON.parse(init.body as string)).toEqual({ model: 'jev-latest', state, questions })
    expect(JSON.stringify(init.body)).not.toContain('chat-key-value')
    expect(result).toEqual({
      model: 'typesafe/jev-1.13-20260917',
      answers: jevAnswers,
      usage: { input_tokens: 275, output_tokens: 20, cost: 0.00003 },
    })
  })

  it('retries 429 and 529 with exponential backoff', async () => {
    const statuses = [429, 529, 200]
    const fetch = vi.fn(async () => {
      const status = statuses.shift()!
      return status === 200 ? json(jevResponse) : json({ error: { code: status } }, status)
    })
    const delay = vi.fn(async () => undefined)
    const result = await decide(state, questions, {
      configuration: withJev,
      fetch: fetch as typeof globalThis.fetch,
      delay,
    })
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(delay.mock.calls.map((call) => (call as unknown[])[0])).toEqual([500, 1000])
    expect(result.answers.is_bug.noul).toBe(0.97)
  })

  it('gives up after four attempts with a rate-limit error', async () => {
    const fetch = vi.fn(async () => json({}, 529))
    const error = await decide(state, questions, {
      configuration: withJev,
      fetch: fetch as typeof globalThis.fetch,
      delay: noDelay,
    }).catch((e: unknown) => e)
    expect(fetch).toHaveBeenCalledTimes(4)
    expect(error).toBeInstanceOf(ProviderError)
    expect((error as ProviderError).kind).toBe('rate-limit')
  })

  it('reports a rejected OpenRouter key as a translated configuration error', async () => {
    const fetch = vi.fn(async () => json({ error: { message: 'or-key-value is invalid' } }, 401))
    const error = await decide(state, questions, {
      configuration: withJev,
      fetch: fetch as typeof globalThis.fetch,
      delay: noDelay,
    }).catch((e: unknown) => e)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(error).toBeInstanceOf(AiConfigurationError)
    expect((error as AiConfigurationError).problem).toBe('decisionsKeyRejected')
    expect((error as Error).message).toBe(en.error_decisionsKeyRejected)
    expect((error as Error).message).not.toContain('or-key-value')
  })

  it('never passes on a response that is not a complete answer', async () => {
    const fetch = vi.fn(async () =>
      json({ ...jevResponse, answers: { team: jevAnswers.team, is_bug: jevAnswers.is_bug } }),
    )
    const error = await decide(state, questions, {
      configuration: withJev,
      fetch: fetch as typeof globalThis.fetch,
    }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ProviderError)
    expect((error as ProviderError).kind).toBe('endpoint')
  })
})

describe('Jev from Node', () => {
  it('calls TypeSafe directly with the same body', async () => {
    const fetch = vi.fn(async (_url: string, _init: Init) => json(jevResponse))
    await callJev({
      url: JEV_TYPESAFE_URL,
      apiKey: 'ts-key',
      state,
      questions,
      fetch: fetch as typeof globalThis.fetch,
    })
    expect(fetch.mock.calls[0]![0]).toBe('https://api.typesafe.ai/v1/systemone')
    expect(fetch.mock.calls[0]![1].headers.authorization).toBe('Bearer ts-key')
  })

  it('maps statuses to error kinds without the response body', async () => {
    for (const [status, kind] of [
      [422, 'invalid'],
      [403, 'unauthorized'],
      [500, 'endpoint'],
    ] as const) {
      const error = await callJev({
        url: JEV_TYPESAFE_URL,
        apiKey: 'ts-key',
        state,
        questions,
        fetch: (async () => json({ detail: 'secret detail' }, status)) as typeof fetch,
      }).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(JevError)
      expect((error as JevError).kind).toBe(kind)
      expect((error as Error).message).not.toContain('secret detail')
    }
  })

  it('refuses malformed questions before any request', async () => {
    const fetch = vi.fn()
    for (const bad of [
      {},
      { s: { type: 'score', instructions: 'x', criteria: ['only one'] } },
      { c: { type: 'choice', instructions: 'x', criteria: {} } },
    ])
      await expect(
        callJev({
          url: JEV_TYPESAFE_URL,
          apiKey: 'k',
          state,
          questions: bad as never,
          fetch: fetch as typeof globalThis.fetch,
        }),
      ).rejects.toMatchObject({ kind: 'invalid' })
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('decision settings', () => {
  it('keeps the OpenRouter key with the configuration and requires it for Jev', () => {
    expect(
      validateConfiguration({ ...chat, decisions: { via: 'jev-openrouter', apiKey: ' k ' } })
        .decisions,
    ).toEqual({ via: 'jev-openrouter', apiKey: 'k' })
    expect(validateConfiguration(chat)).not.toHaveProperty('decisions')
    expect(() =>
      validateConfiguration({ ...chat, decisions: { via: 'jev-openrouter', apiKey: ' ' } }),
    ).toThrow(en.error_decisionsKey)
  })

  it("refuses TypeSafe's own API in a browser, which it refuses by CORS", () => {
    expect(() =>
      validateConfiguration({ ...chat, decisions: { via: 'jev-typesafe', apiKey: 'k' } }),
    ).toThrow(en.error_provider)
  })
})
