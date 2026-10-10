// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import { createAgentOutputDiscard } from '../src/agent-output-discard'
const request = {
  type: 'agent-output-discard' as const,
  sessionId: 'output',
  requestId: 'discard',
  expectedGeneration: 0,
}
it('editor-local discard rejects an edit before its dirty message reaches the shell', () => {
  const dispose = vi.fn(),
    send = vi.fn()
  const guard = createAgentOutputDiscard({ sessionId: 'output', dispose, send })
  guard.changed()
  guard.receive(request)
  expect(dispose).not.toHaveBeenCalled()
  expect(send).toHaveBeenCalledWith({
    type: 'agent-output-discarded',
    sessionId: 'output',
    requestId: 'discard',
    outcome: 'conflict',
  })
})
it('editor-local discard replays a lost acknowledgement without disposing twice', () => {
  const dispose = vi.fn(),
    send = vi.fn()
  const guard = createAgentOutputDiscard({ sessionId: 'output', dispose, send })
  guard.receive(request)
  guard.receive(request)
  expect(dispose).toHaveBeenCalledOnce()
  expect(send).toHaveBeenCalledTimes(2)
  expect(send.mock.calls[0]).toEqual(send.mock.calls[1])
  expect(send.mock.calls[0][0].outcome).toBe('discarded')
})
it('editor-local discard protects pending saves and rejects foreign or changed retry identities', () => {
  const dispose = vi.fn(),
    send = vi.fn()
  const guard = createAgentOutputDiscard({ sessionId: 'output', dispose, send })
  guard.changed()
  guard.receive({ ...request, sessionId: 'foreign' })
  expect(send).not.toHaveBeenCalled()
  guard.receive(request)
  guard.receive({ ...request, expectedGeneration: 1 })
  expect(dispose).not.toHaveBeenCalled()
  expect(send.mock.calls.at(-1)![0].outcome).toBe('conflict')
})
