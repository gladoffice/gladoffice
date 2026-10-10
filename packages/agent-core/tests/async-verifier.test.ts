// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { AgentLoop, composeSkills, type AgentSkill, type AgentStreamCallbacks } from '../src'
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((yes) => {
    resolve = yes
  })
  return { promise, resolve }
}
function setup(verifyResponse: NonNullable<AgentSkill['verifyResponse']>) {
  const callbacks: AgentStreamCallbacks[] = []
  const onDone = vi.fn()
  const skill: AgentSkill = {
    id: 'test',
    systemPrompt: 'test',
    tools: [],
    executeTool: () => ({ summary: '', output: '' }),
    verifyResponse,
  }
  const loop = new AgentLoop({
    skill,
    compaction: false,
    transport: {
      stream: (_request, cb) => {
        callbacks.push(cb)
        queueMicrotask(() => {
          cb.onDelta('A claim')
          cb.onDone()
        })
        return { cancel: () => cb.onDone() }
      },
    },
    events: { onDone },
  })
  return { loop, callbacks, onDone, skill }
}
describe('asynchronous response verification', () => {
  it('awaits one correction and never sends a promise to the model', async () => {
    const pending = deferred<string | null>()
    const verify = vi.fn().mockReturnValue(pending.promise)
    const { loop, callbacks, onDone } = setup(verify)
    loop.run('answer')
    await flush()
    expect(callbacks).toHaveLength(1)
    expect(onDone).not.toHaveBeenCalled()
    pending.resolve('Correct the claim')
    await flush()
    await flush()
    expect(callbacks).toHaveLength(2)
    expect(verify).toHaveBeenCalledOnce()
    expect(loop.messages).toContainEqual({ role: 'user', text: 'Correct the claim' })
    expect(onDone).toHaveBeenCalledOnce()
  })
  it('cancellation settles without waiting for a verifier or restarting', async () => {
    const pending = deferred<string | null>()
    const { loop, callbacks, onDone } = setup(() => pending.promise)
    loop.run('answer')
    await flush()
    loop.cancel()
    await flush()
    expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ cancelled: true }))
    expect(loop.busy).toBe(false)
    pending.resolve('Do more work')
    await flush()
    expect(callbacks).toHaveLength(1)
    expect(onDone).toHaveBeenCalledOnce()
  })
  it('reset discards a delayed verifier without resurrecting history', async () => {
    const pending = deferred<string | null>()
    const { loop, callbacks, onDone } = setup(() => pending.promise)
    loop.run('answer')
    await flush()
    loop.reset()
    pending.resolve('Do more work')
    await flush()
    expect(callbacks).toHaveLength(1)
    expect(loop.messages).toEqual([])
    expect(onDone).not.toHaveBeenCalled()
  })
  it('composed verifiers await earlier async checks and keep synchronous results synchronous', async () => {
    const pending = deferred<string | null>()
    const a = setup(() => pending.promise).skill
    const b = setup(() => 'second correction').skill
    const composed = composeSkills('both', '', [a, b])
    const result = composed.verifyResponse!('claim', [])
    pending.resolve(null)
    expect(await result).toBe('second correction')
    expect(composeSkills('sync', '', [b]).verifyResponse!('claim', [])).toBe('second correction')
  })
})
