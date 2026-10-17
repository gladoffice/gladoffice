// SPDX-License-Identifier: Apache-2.0
// Count-triggered compaction and restore that leaves compaction to the run's start.
import { expect, it } from 'vitest'
import {
  AgentLoop,
  type AgentMessage,
  type AgentSkill,
  type AgentStreamCallbacks,
  type AgentStreamRequest,
} from '../src'

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const skill: AgentSkill = {
  id: 'test',
  systemPrompt: 'Test',
  tools: [],
  executeTool: () => ({ output: 'ok', summary: 'ok' }),
}
function transport() {
  const requests: AgentStreamRequest[] = []
  return {
    requests,
    stream(request: AgentStreamRequest, callbacks: AgentStreamCallbacks) {
      requests.push(request)
      queueMicrotask(() => {
        callbacks.onDelta(request.system.includes('compressor') ? 'summary' : 'answer')
        callbacks.onDone()
      })
      return { cancel() {} }
    },
  }
}
const turns = (count: number): AgentMessage[] =>
  Array.from({ length: count }, (_, i): AgentMessage[] => [
    { role: 'user', text: `q${i}` },
    { role: 'assistant', text: `a${i}` },
  ]).flat()

it('a history over maxMessages folds its older half into the model summary at the run start', async () => {
  const t = transport()
  const loop = new AgentLoop({
    transport: t,
    skill,
    compaction: { maxMessages: 8 },
    maxHistory: 40,
  })
  loop.restore(turns(6), { deferCompaction: true })
  expect(loop.messages).toHaveLength(12)
  loop.run('next')
  for (let i = 0; i < 5; i++) await flush()
  expect(t.requests).toHaveLength(2)
  expect(t.requests[0]!.system).toContain('conversation compressor')
  const sent = t.requests[1]!.messages
  expect(sent[0]).toMatchObject({ role: 'user', text: expect.stringContaining('summary') })
  // the newest half (4 messages) stays verbatim, then the new instruction
  expect(sent.slice(2).map((m) => (m.role === 'tool' ? '' : m.text))).toEqual([
    'q4',
    'a4',
    'q5',
    'a5',
    'next',
  ])
})

it('restore without deferring still digests and trims at once, sending nothing', () => {
  const t = transport()
  const loop = new AgentLoop({ transport: t, skill, maxHistory: 4 })
  loop.restore(turns(6))
  expect(loop.messages.length).toBeLessThanOrEqual(4)
  expect(t.requests).toHaveLength(0)
})
