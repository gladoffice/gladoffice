// SPDX-License-Identifier: Apache-2.0
// docs/spec/ai.md, Style and self-review in the dock (Review before finishing)
import { describe, expect, it, vi } from 'vitest'
import {
  AgentLoop,
  REVIEW_CLOSING_NOTE,
  REVIEW_PREFIX,
  type AgentImage,
  type AgentLoopOptions,
  type AgentStreamCallbacks,
  type AgentStreamRequest,
  type AgentTransport,
} from '../src'

type Step = (cb: AgentStreamCallbacks) => void
function scripted(script: Step[]): AgentTransport & { requests: AgentStreamRequest[] } {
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
const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0))
}
const png: AgentImage = { base64: 'AAAA', mime: 'image/png' }
const edit: Step = (cb) => {
  cb.onToolCall({ id: `e${Math.random()}`, name: 'edit', input: {} })
  cb.onDone()
}
const read: Step = (cb) => {
  cb.onToolCall({ id: `r${Math.random()}`, name: 'read', input: {} })
  cb.onDone()
}
const answer =
  (text: string): Step =>
  (cb) => {
    cb.onDelta(text)
    cb.onDone()
  }

function setup(script: Step[], review: NonNullable<AgentLoopOptions['review']>) {
  const transport = scripted(script)
  const onDone = vi.fn()
  const onTurnEnd = vi.fn()
  const loop = new AgentLoop({
    transport,
    compaction: false,
    skill: {
      id: 'test',
      systemPrompt: 'rules',
      tools: [
        { name: 'edit', description: 'e', inputSchema: { type: 'object' } },
        { name: 'read', description: 'r', inputSchema: { type: 'object' } },
      ],
      executeTool: (call) =>
        call.name === 'edit'
          ? { output: 'ok', summary: 'Edited', mutated: true }
          : { output: 'doc', summary: 'Read' },
    },
    review,
    events: { onDone, onTurnEnd },
  })
  return { loop, transport, onDone, onTurnEnd }
}

describe('review before finishing', () => {
  it("a final answer after a change starts a review round with the hook's message and pictures", async () => {
    const review = vi
      .fn()
      .mockResolvedValueOnce({ text: 'Findings: none.', images: [png] })
      .mockResolvedValue(null)
    const { loop, transport, onDone, onTurnEnd } = setup(
      [edit, answer('Made it.'), answer('It is done.')],
      review,
    )
    loop.run('make a poster')
    await flush()
    expect(review).toHaveBeenCalledTimes(1)
    expect(review.mock.calls[0]![0]).toBe(1)
    expect(transport.requests).toHaveLength(3)
    const last = transport.requests[2]!.messages.at(-1)!
    expect(last.role).toBe('user')
    expect(last.role === 'user' && last.text.startsWith(REVIEW_PREFIX)).toBe(true)
    expect(last.role === 'user' && last.text).toContain('Findings: none.')
    expect(last.role === 'user' && last.images).toEqual([png])
    // the answer before the round stays: the bubble is sealed
    expect(transport.requests[2]!.messages.at(-2)).toMatchObject({
      role: 'assistant',
      text: 'Made it.',
    })
    expect(onTurnEnd).toHaveBeenCalledTimes(2)
    expect(onDone).toHaveBeenCalledOnce()
    expect(onDone.mock.calls[0]![0]).toMatchObject({ text: 'It is done.', cancelled: false })
  })

  it('a run that changed nothing is never reviewed', async () => {
    const review = vi.fn().mockResolvedValue({ text: 'x' })
    const { loop, transport, onDone } = setup([read, answer('Here it is.')], review)
    loop.run('what is on the page?')
    await flush()
    expect(review).not.toHaveBeenCalled()
    expect(transport.requests).toHaveLength(2)
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('review rounds stop when the hook returns null', async () => {
    const review = vi
      .fn()
      .mockResolvedValueOnce({ text: 'Round one.' })
      .mockResolvedValueOnce({ text: 'Round two.' })
      .mockResolvedValue(null)
    // the model fixes after each round, so each final answer follows a change
    const { loop, transport, onDone } = setup(
      [edit, answer('A'), edit, answer('B'), edit, answer('C')],
      review,
    )
    loop.run('build')
    await flush()
    expect(review.mock.calls.map((call) => call[0])).toEqual([1, 2, 3])
    expect(transport.requests).toHaveLength(6)
    expect(onDone).toHaveBeenCalledOnce()
    expect(onDone.mock.calls[0]![0]).toMatchObject({ text: 'C' })
  })

  it('an answer without a change since the last round ends the run', async () => {
    const review = vi.fn().mockResolvedValue({ text: 'Look again.' })
    const { loop, transport, onDone } = setup([edit, answer('A'), answer('Done.')], review)
    loop.run('build')
    await flush()
    expect(review).toHaveBeenCalledTimes(1)
    expect(transport.requests).toHaveLength(3)
    expect(onDone.mock.calls[0]![0]).toMatchObject({ text: 'Done.' })
  })

  it('a stopped run is not reviewed', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const review = vi.fn().mockResolvedValue({ text: 'x' })
    const transport: AgentTransport = {
      stream(_request, cb) {
        void gate.then(() => {
          cb.onToolCall({ id: 'e1', name: 'edit', input: {} })
          cb.onDone()
        })
        return { cancel: () => queueMicrotask(() => cb.onDone()) }
      },
    }
    const onDone = vi.fn()
    const loop = new AgentLoop({
      transport,
      compaction: false,
      skill: {
        id: 'test',
        systemPrompt: '',
        tools: [{ name: 'edit', description: 'e', inputSchema: { type: 'object' } }],
        executeTool: () => ({ output: 'ok', summary: 'Edited', mutated: true }),
      },
      review,
      events: { onDone },
    })
    loop.run('build')
    await flush()
    loop.cancel()
    release()
    await flush()
    expect(review).not.toHaveBeenCalled()
    expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ cancelled: true }))
  })

  it('older review pictures leave the history', async () => {
    const review = vi
      .fn()
      .mockResolvedValueOnce({ text: 'one', images: [png] })
      .mockResolvedValueOnce({ text: 'two', images: [png] })
      .mockResolvedValue(null)
    const { loop, transport } = setup(
      [edit, answer('A'), edit, answer('B'), answer('C'), answer('Next run.')],
      review,
    )
    loop.run('build')
    await flush()
    const reviews = (messages: AgentStreamRequest['messages']) =>
      messages.filter((m) => m.role === 'user' && m.text.startsWith(REVIEW_PREFIX))
    const second = reviews(transport.requests[4]!.messages)
    expect(second).toHaveLength(2)
    expect(second[0]).not.toHaveProperty('images')
    expect(second[1]).toMatchObject({ images: [png] })
    loop.run('and now?')
    await flush()
    const later = reviews(transport.requests.at(-1)!.messages)
    expect(later.every((m) => !('images' in m) || !m.images?.length)).toBe(true)
  })

  it('a last review round allows one fixing turn, then the run ends without tools', async () => {
    const review = vi
      .fn()
      .mockResolvedValueOnce({ text: 'Last look.', final: true })
      .mockResolvedValue({ text: 'again' })
    const { loop, transport, onDone } = setup(
      [edit, answer('A'), edit, answer('Closed.'), answer('Next run.')],
      review,
    )
    loop.run('build')
    await flush()
    // no second round although the fixing turn changed the document: the hook is asked
    // once more only to keep the better version, and what it returns is not sent
    expect(review.mock.calls.map((call) => call[0])).toEqual([1, 2])
    expect(transport.requests).toHaveLength(4)
    const closing = transport.requests[3]!
    expect(closing.tools).toEqual([])
    expect(closing.messages.at(-1)).toEqual({ role: 'user', text: REVIEW_CLOSING_NOTE })
    expect(transport.requests[2]!.tools.length).toBeGreaterThan(0)
    expect(onDone).toHaveBeenCalledOnce()
    expect(onDone.mock.calls[0]![0]).toMatchObject({ text: 'Closed.', turnLimit: false })
    // the closing note does not stay to poison the next run
    loop.run('and now?')
    await flush()
    expect(
      transport.requests[4]!.messages.some(
        (m) => m.role === 'user' && m.text === REVIEW_CLOSING_NOTE,
      ),
    ).toBe(false)
  })

  it("after the last round's fixes the hook is asked once more before the run ends", async () => {
    let settled = false
    const review = vi.fn(async (round: number) => {
      if (round === 2) {
        // the run has not ended yet while the hook keeps the better version
        settled = true
        expect(onDone).not.toHaveBeenCalled()
      }
      return round === 1 ? { text: 'Last look.', final: true } : null
    })
    const { loop, onDone } = setup([edit, answer('A'), edit, answer('Closed.')], review)
    loop.run('build')
    await flush()
    expect(settled).toBe(true)
    expect(onDone).toHaveBeenCalledOnce()
    // a closing turn without a change since the round is not settled again
    const quiet = vi
      .fn()
      .mockResolvedValueOnce({ text: 'Look.', final: true })
      .mockResolvedValue(null)
    const second = setup([edit, answer('A'), answer('Nothing to fix.'), answer('Closed.')], quiet)
    second.loop.run('build')
    await flush()
    expect(quiet).toHaveBeenCalledTimes(1)
  })
})
