// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { AgentLoop, isCompactionSummary } from '../src'
import type { AgentMessage, AgentTransport } from '../src'

const size = (messages: AgentMessage[]) => JSON.stringify(messages).length
/** a model that takes `limit` characters, and calls `read` `calls` times before it answers */
function setup(limit: number, calls: number, output: string) {
  const sizes: number[] = []
  let done = 0
  const transport: AgentTransport = {
    stream(request, cb) {
      queueMicrotask(() => {
        sizes.push(size(request.messages))
        if (size(request.messages) > limit) return cb.onError('too large')
        if (done < calls) cb.onToolCall({ id: `c${++done}`, name: 'read', input: { at: done } })
        else cb.onDelta('Answer')
        cb.onDone()
      })
      return { cancel: () => cb.onDone() }
    },
  }
  const events = { onDone: vi.fn(), onError: vi.fn() }
  const loop = new AgentLoop({
    transport,
    events,
    tooLarge: (error) => error === 'too large',
    skill: {
      id: 'test',
      systemPrompt: 's',
      tools: [{ name: 'read', description: '', inputSchema: { type: 'object' } }],
      executeTool: async (call) => ({ output: `${call.id} ${output}`, summary: 'read' }),
    },
  })
  return { loop, events, sizes }
}
const long: AgentMessage[] = [
  { role: 'user', text: 'Make the first table' },
  { role: 'assistant', text: 'x'.repeat(9000) },
]

describe('a request too large for the model is made smaller and sent again', () => {
  it('folds the earlier conversation, keeping what the user asked', async () => {
    const { loop, events, sizes } = setup(4000, 0, '')
    loop.restore(long)
    loop.run('Now the second')
    await vi.waitFor(() => expect(events.onDone).toHaveBeenCalledOnce())
    expect(events.onError).not.toHaveBeenCalled()
    expect(sizes).toHaveLength(2)
    expect(isCompactionSummary(loop.messages[0]!)).toBe(true)
    expect(JSON.stringify(loop.messages)).toContain('Make the first table')
    expect(loop.messages.at(-1)).toEqual({ role: 'assistant', text: 'Answer' })
  })
  it('keeps the summary of a conversation already folded', async () => {
    const { loop, events } = setup(4000, 0, '')
    loop.restore([
      { role: 'user', text: '[Summary of earlier conversation (auto-compacted)]\nLogo is blue' },
      { role: 'assistant', text: 'Understood' },
      ...long,
    ])
    loop.run('Go on')
    await vi.waitFor(() => expect(events.onDone).toHaveBeenCalledOnce())
    expect(JSON.stringify(loop.messages)).toContain('Logo is blue')
  })
  it('cuts older tool outputs of the run, then the newest', async () => {
    const { loop, events } = setup(8000, 4, 'y'.repeat(6000))
    loop.run('Read it all')
    await vi.waitFor(() => expect(events.onDone).toHaveBeenCalledOnce())
    expect(events.onError).not.toHaveBeenCalled()
    const results = loop.messages.flatMap((m) => (m.role === 'tool' ? m.results : []))
    expect(results.map((r) => r.id)).toEqual(['c1', 'c2', 'c3', 'c4'])
    expect(results[0]!.output).toContain('output truncated')
  })
  it('a run that fails all the same leaves the earlier conversation as it was', async () => {
    const { loop, events, sizes } = setup(4000, 0, '')
    loop.restore(long)
    loop.run('z'.repeat(5000))
    await vi.waitFor(() => expect(events.onError).toHaveBeenCalledOnce())
    expect(sizes).toHaveLength(2)
    expect(loop.messages).toEqual(long)
  })
  it('a message that cannot be made smaller ends the run with the error', async () => {
    const { loop, events, sizes } = setup(100, 0, '')
    loop.run('z'.repeat(500))
    await vi.waitFor(() => expect(events.onError).toHaveBeenCalledExactlyOnceWith('too large'))
    expect(sizes).toHaveLength(1)
    expect(loop.busy).toBe(false)
  })
})
