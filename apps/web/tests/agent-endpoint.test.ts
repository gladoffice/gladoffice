// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import type { AgentSurface, EditorHandle } from '@gladoffice/platform'
import { createEditorAgentEndpoint } from '../src/agent-endpoint'

function agent(): AgentSurface {
  const unsupported = async () =>
    ({ ok: false, code: 'unsupported', message: 'Not available' }) as const
  return {
    inspect: unsupported,
    beginRun: unsupported,
    execute: unsupported,
    endRun: unsupported,
    queryRun: unsupported,
    undo: unsupported,
    setAccess: vi.fn<AgentSurface['setAccess']>(async () => ({ ok: true, value: [] })),
  }
}
function handle(): EditorHandle {
  return { agent: agent(), setAi: vi.fn(), dispose: vi.fn(), save: vi.fn() }
}

it('editor endpoint forwards the latest AI availability when an asynchronous mount becomes ready', () => {
  const state: { current: EditorHandle | undefined } = { current: undefined }
  const send = vi.fn(),
    gate = vi.fn()
  const endpoint = createEditorAgentEndpoint({
    sessionId: 'mount-a',
    handle: () => state.current,
    send,
    setAvailability: gate,
  })
  endpoint.setAi(true)
  endpoint.setAi(false)
  state.current = handle()
  endpoint.ready()
  expect(gate.mock.calls).toEqual([[true], [false]])
  expect(state.current.setAi).toHaveBeenCalledExactlyOnceWith(false)
  expect(send).toHaveBeenCalledExactlyOnceWith({
    type: 'agent-ready',
    sessionId: 'mount-a',
    available: true,
  })
})

it('editor endpoint forwards live availability to the mounted handle without inventing access epochs', () => {
  const current = handle(),
    gate = vi.fn()
  const endpoint = createEditorAgentEndpoint({
    sessionId: 'mount-a',
    handle: () => current,
    send: vi.fn(),
    setAvailability: gate,
  })
  endpoint.setAi(true)
  endpoint.setAi(false)
  expect(current.setAi).toHaveBeenNthCalledWith(1, true)
  expect(current.setAi).toHaveBeenNthCalledWith(2, false)
  expect(current.agent!.setAccess).not.toHaveBeenCalled()
})

it('editor endpoint revokes the agent before the owner disposes the editor', () => {
  const order: string[] = []
  const current = handle()
  current.agent!.setAccess = vi.fn<AgentSurface['setAccess']>(async () => {
    order.push('revoke')
    return { ok: true, value: [] }
  })
  current.dispose = () => {
    order.push('dispose')
  }
  const endpoint = createEditorAgentEndpoint({
    sessionId: 'mount-a',
    handle: () => current,
    send: vi.fn(),
    setAvailability: vi.fn(),
  })
  endpoint.dispose()
  current.dispose()
  expect(order).toEqual(['revoke', 'dispose'])
  endpoint.dispose()
  expect(order).toEqual(['revoke', 'dispose'])
})

it('editor endpoint reports absent surfaces and remains compatible with hosts without a session ID', () => {
  const current = handle()
  delete current.agent
  const send = vi.fn()
  const endpoint = createEditorAgentEndpoint({
    sessionId: 'mount-a',
    handle: () => current,
    send,
    setAvailability: vi.fn(),
  })
  endpoint.ready()
  expect(send).toHaveBeenCalledWith({ type: 'agent-ready', sessionId: 'mount-a', available: false })
  send.mockClear()
  const legacy = createEditorAgentEndpoint({
    handle: () => current,
    send,
    setAvailability: vi.fn(),
  })
  legacy.ready()
  expect(send).not.toHaveBeenCalled()
  expect(legacy.receive({ type: 'focus' })).toBe(false)
})

it('editor endpoint handles typed agent requests only on its bound session', async () => {
  const current = handle(),
    send = vi.fn()
  const endpoint = createEditorAgentEndpoint({
    sessionId: 'mount-a',
    handle: () => current,
    send,
    setAvailability: vi.fn(),
  })
  expect(
    endpoint.receive({
      type: 'agent-request',
      sessionId: 'mount-b',
      requestId: 'access',
      method: 'setAccess',
      args: { generation: 1, available: true },
    }),
  ).toBe(true)
  expect(current.agent!.setAccess).not.toHaveBeenCalled()
  endpoint.receive({
    type: 'agent-request',
    sessionId: 'mount-a',
    requestId: 'access',
    method: 'setAccess',
    args: { generation: 1, available: true },
  })
  await vi.waitFor(() =>
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'agent-response',
        requestId: 'access',
        reply: { ok: true, value: [] },
      }),
    ),
  )
  expect(current.agent!.setAccess).toHaveBeenCalledExactlyOnceWith({
    generation: 1,
    available: true,
  })
})

it('editor endpoint does not announce a late mount after disposal', () => {
  const state: { current: EditorHandle | undefined } = { current: undefined }
  const send = vi.fn()
  const endpoint = createEditorAgentEndpoint({
    sessionId: 'mount-a',
    handle: () => state.current,
    send,
    setAvailability: vi.fn(),
  })
  endpoint.dispose()
  state.current = handle()
  endpoint.ready()
  endpoint.setAi(true)
  expect(send).not.toHaveBeenCalled()
  expect(state.current.setAi).not.toHaveBeenCalled()
})
