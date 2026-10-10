// SPDX-License-Identifier: Apache-2.0
import { MessageChannel } from 'node:worker_threads'
import { expect, it, vi } from 'vitest'
import {
  createAgentOutputReservation,
  type AgentOutputReservationResponse,
} from '../src/agent-output-reservation'
import type { Reply } from '@gladoffice/platform'
type LockReply = Reply<{ release(): void }>

const request = {
  type: 'agent-output-reserve' as const,
  sessionId: 'output',
  requestId: 'reserve',
  expectedGeneration: 0,
}
it('reservation blocks mutations while another frame is preparing', async () => {
  const { port1, port2 } = new MessageChannel()
  let locked = false
  const release = vi.fn(() => {
    locked = false
  })
  const reserve = vi.fn(async () => {
    locked = true
    return { ok: true as const, value: { release } }
  })
  const guard = createAgentOutputReservation({
    sessionId: 'output',
    reserve,
    send: (value) => port2.postMessage(value),
  })
  port2.on('message', (value) => guard.receive(value))
  const receive = () =>
    new Promise<AgentOutputReservationResponse>((resolve) => port1.once('message', resolve))
  try {
    const reply = receive()
    port1.postMessage(request)
    expect(await reply).toMatchObject({ outcome: 'reserved' })
    expect(locked).toBe(true)
    const replay = receive()
    port1.postMessage(request)
    expect(await replay).toMatchObject({ outcome: 'reserved' })
    expect(reserve).toHaveBeenCalledOnce()
    port1.postMessage({ ...request, type: 'agent-output-release' })
    await vi.waitFor(() => expect(locked).toBe(false))
    expect(release).toHaveBeenCalledOnce()
  } finally {
    guard.dispose()
    port1.close()
    port2.close()
  }
})
it('reservation abort before a late acquisition releases the eventual lock', async () => {
  let finish!: (value: LockReply) => void
  const release = vi.fn(),
    send = vi.fn()
  const guard = createAgentOutputReservation({
    sessionId: 'output',
    reserve: () =>
      new Promise((resolve) => {
        finish = resolve
      }),
    send,
  })
  guard.receive(request)
  guard.receive({ ...request, type: 'agent-output-release' })
  finish({ ok: true, value: { release } })
  await vi.waitFor(() => expect(release).toHaveBeenCalledOnce())
  expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ outcome: 'reserved' }))
})
it('reservation rejects a pending edit and releases the acquired lock', async () => {
  let finish!: (value: LockReply) => void
  const release = vi.fn(),
    send = vi.fn()
  const guard = createAgentOutputReservation({
    sessionId: 'output',
    reserve: () =>
      new Promise((resolve) => {
        finish = resolve
      }),
    send,
  })
  guard.receive(request)
  guard.changed()
  finish({ ok: true, value: { release } })
  await vi.waitFor(() =>
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'conflict' })),
  )
  expect(release).toHaveBeenCalledOnce()
})

it('reservation client retains cleanup while an aborted acquisition is still pending', async () => {
  const { createAgentOutputReservationClient } = await import('../src/agent-output-reservation')
  const { port1, port2 } = new MessageChannel()
  let finish!: (value: LockReply) => void
  const release = vi.fn()
  const guard = createAgentOutputReservation({
    sessionId: 'output',
    reserve: () =>
      new Promise((resolve) => {
        finish = resolve
      }),
    send: (value) => port2.postMessage(value),
  })
  const client = createAgentOutputReservationClient({
    sessionId: 'output',
    expectedGeneration: 0,
    timeoutMs: 20,
    send: (value) => port1.postMessage(value),
  })
  port2.on('message', (value) => guard.receive(value))
  port1.on('message', (value) => client.receive(value))
  try {
    const result = await client.reserve(new AbortController().signal)
    expect(result).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(result.cleanup).toBeDefined()
    finish({ ok: true, value: { release } })
    await vi.waitFor(() => expect(release).toHaveBeenCalledOnce())
    expect(await result.cleanup!.releaseConfirmed!()).toBe(true)
  } finally {
    client.dispose()
    guard.dispose()
    port1.close()
    port2.close()
  }
})

it('reservation client disposal releases every held lock through the owned channel', async () => {
  const { createAgentOutputReservationClient } = await import('../src/agent-output-reservation')
  const { port1, port2 } = new MessageChannel()
  const release = vi.fn()
  const guard = createAgentOutputReservation({
    sessionId: 'output',
    reserve: async () => ({ ok: true, value: { release } }),
    send: (value) => port2.postMessage(value),
  })
  const client = createAgentOutputReservationClient({
    sessionId: 'output',
    expectedGeneration: 0,
    send: (value) => port1.postMessage(value),
  })
  port2.on('message', (value) => guard.receive(value))
  port1.on('message', (value) => client.receive(value))
  try {
    expect(await client.reserve(new AbortController().signal)).toMatchObject({ ok: true })
    client.dispose()
    await vi.waitFor(() => expect(release).toHaveBeenCalledOnce())
  } finally {
    client.dispose()
    guard.dispose()
    port1.close()
    port2.close()
  }
})

it('reservation validates mount and exact identities without reopening a released lock', async () => {
  const release = vi.fn(),
    send = vi.fn()
  const reserve = vi.fn(async () => ({ ok: true as const, value: { release } }))
  const guard = createAgentOutputReservation({ sessionId: 'output', reserve, send })
  guard.receive({ ...request, sessionId: 'foreign' })
  guard.receive({ ...request, unexpected: true })
  expect(reserve).not.toHaveBeenCalled()
  guard.receive({ ...request, type: 'agent-output-release' })
  guard.receive(request)
  expect(reserve).not.toHaveBeenCalled()
  expect(send.mock.calls.at(-1)?.[0]).toMatchObject({ outcome: 'released' })
  guard.receive({ ...request, requestId: 'other' })
  await vi.waitFor(() => expect(reserve).toHaveBeenCalledOnce())
  guard.receive({ ...request, requestId: 'other', expectedGeneration: 1 })
  expect(send.mock.calls.at(-1)?.[0]).toMatchObject({ outcome: 'conflict' })
  guard.dispose()
  expect(release).toHaveBeenCalledOnce()
})

it('reservation disposal contains one broken release and still releases every other lock', async () => {
  let calls = 0
  const release = vi.fn(),
    send = vi.fn()
  const guard = createAgentOutputReservation({
    sessionId: 'output',
    send,
    reserve: async () => ({
      ok: true,
      value: {
        release:
          calls++ === 0
            ? () => {
                throw new Error('private cleanup failure')
              }
            : release,
      },
    }),
  })
  guard.receive(request)
  guard.receive({ ...request, requestId: 'second' })
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2))
  expect(() => guard.dispose()).not.toThrow()
  expect(release).toHaveBeenCalledOnce()
})

it('reservation contains a thrown reply send and releases its retained lock on disposal', async () => {
  const release = vi.fn()
  const guard = createAgentOutputReservation({
    sessionId: 'output',
    send: () => {
      throw new Error('Channel closed')
    },
    reserve: async () => ({ ok: true, value: { release } }),
  })
  guard.receive(request)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(() => guard.dispose()).not.toThrow()
  expect(release).toHaveBeenCalledOnce()
})

it('confirmed remote release retains its identity after a lost acknowledgement', async () => {
  const { createAgentOutputReservationClient } = await import('../src/agent-output-reservation')
  const { port1, port2 } = new MessageChannel()
  const release = vi.fn()
  let drop = true
  const guard = createAgentOutputReservation({
    sessionId: 'output',
    reserve: async () => ({ ok: true, value: { release } }),
    send: (message) => {
      if (drop && message.outcome === 'released') return
      port2.postMessage(message)
    },
  })
  const client = createAgentOutputReservationClient({
    sessionId: 'output',
    expectedGeneration: 0,
    timeoutMs: 20,
    send: (message) => port1.postMessage(message),
  })
  port1.on('message', (message) => client.receive(message))
  port2.on('message', (message) => guard.receive(message))
  try {
    const acquired = await client.reserve(new AbortController().signal)
    if (!acquired.ok) throw new Error('Expected lock')
    expect(await acquired.value.releaseConfirmed!()).toBe(false)
    expect(release).toHaveBeenCalledOnce()
    drop = false
    expect(await acquired.value.releaseConfirmed!()).toBe(true)
    expect(release).toHaveBeenCalledOnce()
  } finally {
    client.dispose()
    guard.dispose()
    port1.close()
    port2.close()
  }
})

it('pending acquisition abort is not acknowledged until the eventual lock is actually released', async () => {
  let complete!: (reply: LockReply) => void
  const release = vi
    .fn()
    .mockImplementationOnce(() => {
      throw new Error('First release failed')
    })
    .mockImplementation(() => {})
  const send = vi.fn()
  const guard = createAgentOutputReservation({
    sessionId: 'output',
    reserve: () =>
      new Promise((resolve) => {
        complete = resolve
      }),
    send,
  })
  guard.receive(request)
  guard.receive({ ...request, type: 'agent-output-release' })
  expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ outcome: 'released' }))
  complete({ ok: true, value: { release } })
  await vi.waitFor(() =>
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'indeterminate' })),
  )
  expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ outcome: 'released' }))
  guard.receive({ ...request, type: 'agent-output-release' })
  expect(send.mock.calls.at(-1)?.[0]).toMatchObject({ outcome: 'released' })
  expect(release).toHaveBeenCalledTimes(2)
})
