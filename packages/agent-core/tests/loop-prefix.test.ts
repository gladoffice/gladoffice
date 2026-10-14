// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AgentLoop,
  runtimePreamble,
  type AgentMessage,
  type AgentSkill,
  type AgentStreamCallbacks,
  type AgentStreamRequest,
  type AgentTransport,
} from '../src'

function recordingTransport(script: Array<(cb: AgentStreamCallbacks) => void>): AgentTransport & {
  requests: AgentStreamRequest[]
} {
  let turn = 0
  const requests: AgentStreamRequest[] = []
  return {
    requests,
    stream(request, cb) {
      requests.push(structuredClone(request))
      const step = script[turn++]
      queueMicrotask(() => (step ? step(cb) : cb.onDone()))
      return { cancel: () => queueMicrotask(() => cb.onDone()) }
    },
  }
}

const skill: AgentSkill = {
  id: 'test',
  systemPrompt: 'Editor rules.',
  tools: [
    { name: 'read_doc', description: 'r', inputSchema: { type: 'object' } },
    { name: 'edit_doc', description: 'e', inputSchema: { type: 'object' } },
  ],
  buildContext: () => 'Untrusted document context: {"pages":1}',
  executeTool: () => ({ output: 'ok', summary: 'done', mutated: true }),
}
/** One tool call without text, its result, then a final reply. */
const toolRun = (id: string): Array<(cb: AgentStreamCallbacks) => void> => [
  (cb) => {
    cb.onToolCall({ id, name: 'edit_doc', input: { n: 1 } })
    cb.onDone()
  },
  (cb) => {
    cb.onDelta('Done.')
    cb.onDone()
  },
]
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}
const json = (messages: readonly AgentMessage[]) => JSON.stringify(messages)

afterEach(() => {
  vi.useRealTimers()
})

describe('requests mark a stable prefix for caching', () => {
  it('sends the same system prompt and tools on every turn, the date last', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 14, 23, 59, 59))
    const transport = recordingTransport(toolRun('t1'))
    const loop = new AgentLoop({ transport, skill, systemSuffix: () => '\nReply in English.' })
    loop.run('change it')
    // a run that crosses midnight keeps the date it started with
    vi.setSystemTime(new Date(2026, 9, 15, 0, 0, 1))
    await flush()
    expect(transport.requests).toHaveLength(2)
    const [first, second] = transport.requests
    expect(second!.system).toBe(first!.system)
    expect(first!.system).toBe(
      `Editor rules.\nReply in English.\n\n${runtimePreamble(new Date(2026, 9, 14)).trim()}`,
    )
    expect(JSON.stringify(second!.tools)).toBe(JSON.stringify(first!.tools))
    expect(first!.tools.map((t) => t.name)).toEqual(['read_doc', 'edit_doc'])
  })

  it('each request repeats the previous one unchanged, also in the next run', async () => {
    const transport = recordingTransport([...toolRun('t1'), ...toolRun('t2')])
    const loop = new AgentLoop({ transport, skill })
    loop.run('first change')
    await flush()
    // The session starts each run on a new loop restored from the last one's messages.
    const next = new AgentLoop({ transport, skill })
    next.restore(loop.messages)
    next.run('second change')
    await flush()
    const requests = transport.requests
    expect(requests).toHaveLength(4)
    for (let i = 1; i < requests.length; i++) {
      const before = requests[i - 1]!
      const after = requests[i]!
      expect(after.system).toBe(before.system)
      expect(json(after.messages.slice(0, before.messages.length))).toBe(json(before.messages))
    }
  })
})
