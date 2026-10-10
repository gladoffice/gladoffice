// SPDX-License-Identifier: Apache-2.0
import { MessageChannel } from 'node:worker_threads'
import {
  createAgentOutputReservation,
  createAgentOutputReservationClient,
} from '../src/agent-output-reservation'
import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'
import type {
  AgentOutputRequest,
  AgentSurface,
  DocumentStamp,
  Reply,
  RunState,
} from '@gladoffice/platform'
import { createAgentOutputHost } from '../src/agent-output-host'

const stamp: DocumentStamp = { sessionId: 'source', sourceGeneration: 1, revision: 'r1' }
function fixture(reconcileUndo?: AgentSurface['reconcileUndo']) {
  const state = {
    epoch: 0,
    alive: true,
    access: { generation: 1, available: true },
    status: 'active' as RunState['status'],
    revision: 'r1',
  }
  const targets: { changed: boolean; closed: boolean }[] = []
  const file = {
    id: 'incoming',
    name: 'result.pdf',
    bytes: new Uint8Array([1, 2, 3]),
    mimeType: 'application/pdf',
    lastModified: 1,
  }
  const request: AgentOutputRequest = {
    sessionId: 'source',
    requestId: 'publication',
    runId: 'run',
    operationId: 'operation',
    expected: stamp,
    accessGeneration: 1,
    file,
  }
  const ledger = (): RunState => ({
    runId: 'run',
    status: state.status,
    current: { ...stamp, revision: state.revision },
    receipts: [],
  })
  let resolveExecution!: (reply: Reply<never>) => void
  const raw: AgentSurface = {
    ...(reconcileUndo ? { reconcileUndo } : {}),
    inspect: vi.fn<AgentSurface['inspect']>(async () => ({
      ok: true,
      value: {
        contextId: 'context',
        stamp: { ...stamp, revision: state.revision },
        manifest: {
          version: 1,
          domain: 'pdf',
          catalogRevision: '1',
          policyRevision: 1,
          tools: [
            {
              tool: { name: 'nup', description: 'Create output', inputSchema: { type: 'object' } },
              effect: 'new-document',
              undo: 'selective',
            },
          ],
          systemPrompt: 'tools',
        },
        document: '',
        selection: null,
      },
    })),
    setAccess: vi.fn<AgentSurface['setAccess']>(async () => ({ ok: true, value: [] })),
    beginRun: vi.fn<AgentSurface['beginRun']>(async () => ({ ok: true, value: ledger() })),
    execute: vi.fn<AgentSurface['execute']>(
      () =>
        new Promise((resolve) => {
          resolveExecution = resolve
        }),
    ),
    endRun: vi.fn<AgentSurface['endRun']>(async () => {
      state.status = 'canceled'
      return { ok: true, value: ledger() }
    }),
    queryRun: vi.fn<AgentSurface['queryRun']>(async () => ({ ok: true, value: ledger() })),
    undo: vi.fn<AgentSurface['undo']>(async () => ({
      ok: false,
      code: 'unsupported',
      message: 'unused',
    })),
  }
  const adopt = vi.fn((_output) => {
    const target = { changed: false, closed: false }
    targets.push(target)
    return {
      stamp: { sessionId: `output-${targets.length}`, sourceGeneration: 0, revision: 'adopted:0' },
      unchanged: () => !target.changed && !target.closed,
      discard: () => {
        target.closed = true
      },
    }
  })
  const commitOutputs = vi.fn(
    (selected: import('../src/agent-output-host').AgentOutputTarget[]) => {
      for (const target of selected) {
        const index = adopt.mock.results.findIndex((entry) => entry.value === target)
        targets[index].closed = true
      }
      return true
    },
  )
  const sourceRelease = vi.fn()
  const reserveSource = vi.fn(() => ({ ok: true as const, value: { release: sourceRelease } }))
  const created = createAgentOutputHost({
    sessionId: 'source',
    surface: raw,
    access: () => state.access,
    sourceEpoch: () => state.epoch,
    alive: () => state.alive,
    launch: vi.fn(),
    adopt,
    commitOutputs,
    reserveSource,
  })
  async function start(operationId = 'operation') {
    await created.surface.beginRun({
      sessionId: 'source',
      requestId: 'begin',
      runId: 'run',
      contextId: 'context',
      expected: stamp,
      policyRevision: 1,
      accessGeneration: 1,
      attachmentIds: [],
    })
    void created.surface.execute({
      sessionId: 'source',
      requestId: `execute-${operationId}`,
      runId: 'run',
      operationId,
      expected: stamp,
      call: { id: 'call', name: 'nup', input: {} },
    })
  }
  return {
    ...created,
    state,
    raw,
    request,
    adopt,
    targets,
    commitOutputs,
    sourceRelease,
    reserveSource,
    start,
    settle: () => resolveExecution({ ok: false, code: 'aborted', message: 'done' }),
  }
}

it('host publishes one copied unsaved output and reconciles exact retries', async () => {
  const f = fixture()
  await f.start()
  const pending = f.host.publishOutput(f.request)
  f.request.file.bytes[0] = 8
  const result = await pending
  expect(result).toMatchObject({
    ok: true,
    value: { kind: 'new-document', source: stamp, output: { sessionId: 'output-1' } },
  })
  expect(f.adopt.mock.calls[0][0].bytes).toEqual(new Uint8Array([1, 2, 3]))
  f.request.file.bytes[0] = 1
  const replay = await f.host.publishOutput({ ...f.request, requestId: 'retry' })
  expect(replay).toEqual(result)
  expect(f.adopt).toHaveBeenCalledTimes(1)
  expect(
    await f.host.publishOutput({ ...f.request, file: { ...f.request.file, name: 'changed.pdf' } }),
  ).toMatchObject({ ok: false, code: 'invalid' })
  f.settle()
})

it.each(['cancel', 'epoch', 'provider', 'revision', 'dispose'] as const)(
  'host rejects publication after %s during source inspection',
  async (change) => {
    const f = fixture()
    await f.start()
    const inspect = f.raw.inspect
    let release!: () => void
    f.raw.inspect = async (request) => {
      await new Promise<void>((resolve) => {
        release = resolve
      })
      return inspect(request)
    }
    const pending = f.host.publishOutput(f.request)
    await vi.waitFor(() => expect(release).toBeDefined())
    if (change === 'cancel')
      void f.surface.endRun({
        sessionId: 'source',
        requestId: 'stop',
        runId: 'run',
        outcome: 'canceled',
      })
    if (change === 'epoch') f.state.epoch++
    if (change === 'provider') f.state.access.generation++
    if (change === 'revision') f.state.revision = 'r2'
    if (change === 'dispose') f.dispose()
    release()
    expect(await pending).toMatchObject({ ok: false })
    expect(f.adopt).not.toHaveBeenCalled()
    f.settle()
  },
)

it('host refuses publication without an accepted executing operation', async () => {
  const f = fixture()
  expect(await f.host.publishOutput(f.request)).toMatchObject({ ok: false, code: 'aborted' })
  expect(f.adopt).not.toHaveBeenCalled()
})

it('host output undo preflights all targets and rechecks edits before removing any', async () => {
  const f = fixture()
  await f.start()
  const first = await f.host.publishOutput(f.request)
  await f.start('second')
  const second = await f.host.publishOutput({
    ...f.request,
    requestId: 'publish-2',
    operationId: 'second',
  })
  if (!first.ok || !second.ok) throw new Error('Expected outputs')
  const receiptIds = [first.value.id, second.value.id]
  const prepared = await f.host.prepareOutputUndo({
    sessionId: 'source',
    requestId: 'prepare',
    receiptIds,
  })
  if (!prepared.ok) throw new Error('Expected preflight')
  f.targets[1].changed = true
  expect(
    await f.host.undoOutputs({
      sessionId: 'source',
      requestId: 'commit',
      reservationId: prepared.value.reservationId,
    }),
  ).toEqual({ ok: true, value: { status: 'conflict', undoneReceiptIds: [] } })
  expect(f.targets.map((entry) => entry.closed)).toEqual([false, false])
  expect(
    await f.host.prepareOutputUndo({ sessionId: 'source', requestId: 'prepare-2', receiptIds }),
  ).toMatchObject({ ok: false, code: 'conflict' })
})

it('host output undo works after provider removal and replays one committed removal', async () => {
  const f = fixture()
  await f.start()
  const output = await f.host.publishOutput(f.request)
  if (!output.ok) throw new Error('Expected output')
  f.state.access = { generation: 2, available: false }
  const prepared = await f.host.prepareOutputUndo({
    sessionId: 'source',
    requestId: 'prepare',
    receiptIds: [output.value.id],
  })
  if (!prepared.ok) throw new Error('Expected preflight')
  const result = await f.host.undoOutputs({
    sessionId: 'source',
    requestId: 'commit',
    reservationId: prepared.value.reservationId,
  })
  expect(result).toEqual({
    ok: true,
    value: { status: 'undone', undoneReceiptIds: [output.value.id] },
  })
  expect(
    await f.host.undoOutputs({
      sessionId: 'source',
      requestId: 'retry',
      reservationId: prepared.value.reservationId,
    }),
  ).toEqual(result)
  expect(f.targets[0].closed).toBe(true)
  expect(
    await f.host.undoOutputs({
      sessionId: 'source',
      requestId: 'unknown',
      reservationId: 'unknown',
    }),
  ).toMatchObject({ ok: false, code: 'expired' })
})

it('host retains publication receipts after cancellation or disposal loses an acknowledgement', async () => {
  const f = fixture()
  await f.start()
  const committed = await f.host.publishOutput(f.request)
  f.invalidate()
  f.dispose()
  expect(await f.host.publishOutput({ ...f.request, requestId: 'reconcile' })).toEqual(committed)
  expect(f.adopt).toHaveBeenCalledTimes(1)
})

it('a canceled begin acknowledgement cannot restore publication authority', async () => {
  const f = fixture()
  const begin = f.raw.beginRun
  let release!: () => void
  f.raw.beginRun = async (request) => {
    const reply = await begin(request)
    await new Promise<void>((resolve) => {
      release = resolve
    })
    return reply
  }
  const pending = f.start()
  await vi.waitFor(() => expect(release).toBeDefined())
  f.invalidate()
  release()
  await pending
  expect(await f.host.publishOutput(f.request)).toMatchObject({ ok: false, code: 'aborted' })
  expect(f.adopt).not.toHaveBeenCalled()
  f.settle()
})

it('host preserves every tab when a multi-output undo would cross an iframe boundary', async () => {
  const f = fixture()
  await f.start()
  const first = await f.host.publishOutput(f.request)
  await f.start('second')
  const second = await f.host.publishOutput({
    ...f.request,
    requestId: 'second',
    operationId: 'second',
  })
  if (!first.ok || !second.ok) throw new Error('Expected outputs')
  const remote = f.adopt.mock.results[1]
    .value as import('../src/agent-output-host').AgentOutputTarget
  remote.discardRemote = vi.fn<NonNullable<typeof remote.discardRemote>>(async () => ({
    ok: true,
    value: true,
  }))
  expect(
    await f.host.prepareOutputUndo({
      sessionId: 'source',
      requestId: 'prepare',
      receiptIds: [first.value.id, second.value.id],
    }),
  ).toMatchObject({ ok: false, code: 'unsupported' })
  expect(f.targets.map((entry) => entry.closed)).toEqual([false, false])
  expect(remote.discardRemote).not.toHaveBeenCalled()
})

it('host keeps a remote discard indeterminate until its exact target acknowledgement reconciles', async () => {
  const f = fixture()
  await f.start()
  const published = await f.host.publishOutput(f.request)
  if (!published.ok) throw new Error('Expected output')
  const target = f.adopt.mock.results[0]
    .value as import('../src/agent-output-host').AgentOutputTarget
  target.discardRemote = vi
    .fn<NonNullable<typeof target.discardRemote>>()
    .mockResolvedValueOnce({ ok: false, code: 'indeterminate', message: 'Lost acknowledgement' })
    .mockResolvedValue({ ok: true, value: true })
  const prepared = await f.host.prepareOutputUndo({
    sessionId: 'source',
    requestId: 'prepare',
    receiptIds: [published.value.id],
  })
  if (!prepared.ok) throw new Error('Expected preflight')
  const request = {
    sessionId: 'source',
    requestId: 'undo',
    reservationId: prepared.value.reservationId,
  }
  expect(await f.host.undoOutputs(request)).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(f.targets[0].closed).toBe(false)
  expect(await f.host.undoOutputs(request)).toMatchObject({
    ok: true,
    value: { status: 'undone', undoneReceiptIds: [published.value.id] },
  })
  expect(await f.host.undoOutputs(request)).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(target.discardRemote).toHaveBeenCalledTimes(2)
})

it('host coalesces concurrent remote undo and sanitizes thrown acknowledgements before retry', async () => {
  const f = fixture()
  await f.start()
  const published = await f.host.publishOutput(f.request)
  if (!published.ok) throw new Error('Expected output')
  const target = f.adopt.mock.results[0]
    .value as import('../src/agent-output-host').AgentOutputTarget
  let reject!: (reason: Error) => void
  target.discardRemote = vi
    .fn<NonNullable<typeof target.discardRemote>>()
    .mockImplementationOnce(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail
        }),
    )
    .mockResolvedValue({ ok: true, value: true })
  const prepared = await f.host.prepareOutputUndo({
    sessionId: 'source',
    requestId: 'prepare',
    receiptIds: [published.value.id],
  })
  if (!prepared.ok) throw new Error('Expected preflight')
  const request = {
    sessionId: 'source',
    requestId: 'undo',
    reservationId: prepared.value.reservationId,
  }
  const first = f.host.undoOutputs(request),
    second = f.host.undoOutputs(request)
  expect(target.discardRemote).toHaveBeenCalledTimes(1)
  reject(new Error('private provider sentinel'))
  const firstResult = await first
  expect(firstResult).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(await second).toEqual(firstResult)
  expect(JSON.stringify(firstResult)).not.toContain('sentinel')
  expect(await f.host.undoOutputs(request)).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(target.discardRemote).toHaveBeenCalledTimes(2)
})

it('host accepts genuine cross-realm output bytes without accepting another typed array', async () => {
  const f = fixture()
  await f.start()
  const bytes = runInNewContext('new Uint8Array([1, 2, 3])') as Uint8Array
  expect(bytes instanceof Uint8Array).toBe(false)
  expect(
    await f.host.publishOutput({ ...f.request, file: { ...f.request.file, bytes } }),
  ).toMatchObject({ ok: true })
  expect(f.adopt.mock.calls[0][0].bytes).toEqual(new Uint8Array([1, 2, 3]))
  expect(
    await f.host.publishOutput({
      ...f.request,
      operationId: 'bad',
      file: { ...f.request.file, bytes: new Uint16Array([1]) as unknown as Uint8Array },
    }),
  ).toMatchObject({ ok: false, code: 'invalid' })
})

it('host wrapper forwards only an explicitly supplied safe undo reconciliation capability', async () => {
  const reconcile = vi.fn<NonNullable<AgentSurface['reconcileUndo']>>(async () => ({
    ok: true,
    value: { status: 'undone', undoneReceiptIds: ['receipt'], current: null },
  }))
  const f = fixture(reconcile)
  const request = {
    sessionId: 'source',
    requestId: 'undo',
    target: { receiptId: 'receipt' },
    expected: stamp,
  }
  expect(await f.surface.reconcileUndo?.(request)).toMatchObject({
    ok: true,
    value: { status: 'undone' },
  })
  expect(reconcile).toHaveBeenCalledExactlyOnceWith(request)
  expect(f.raw.undo).not.toHaveBeenCalled()
  expect(fixture().surface.reconcileUndo).toBeUndefined()
})

it.each(['removed', 'policy'] as const)(
  'host rejects a live output capability %s after preparation even when bytes are unchanged',
  async (change) => {
    const f = fixture()
    await f.start()
    const inspect = f.raw.inspect
    f.raw.inspect = async (request) => {
      const reply = await inspect(request)
      if (reply.ok) {
        if (change === 'removed') reply.value.manifest.tools = []
        else reply.value.manifest.policyRevision++
      }
      return reply
    }
    expect(await f.host.publishOutput(f.request)).toMatchObject({ ok: false, code: 'forbidden' })
    expect(f.adopt).not.toHaveBeenCalled()
  },
)

it('host inspects output permission after a delayed run query before committing adoption', async () => {
  const f = fixture()
  await f.start()
  let revoked = false,
    release!: () => void
  const inspect = f.raw.inspect,
    query = f.raw.queryRun
  f.raw.inspect = async (request) => {
    const reply = await inspect(request)
    if (reply.ok && revoked) reply.value.manifest.tools = []
    return reply
  }
  f.raw.queryRun = async (request) => {
    await new Promise<void>((resolve) => {
      release = resolve
    })
    return query(request)
  }
  const pending = f.host.publishOutput(f.request)
  await vi.waitFor(() => expect(release).toBeDefined())
  revoked = true
  release()
  expect(await pending).toMatchObject({ ok: false, code: 'forbidden' })
  expect(f.adopt).not.toHaveBeenCalled()
})

it('reserved multi-frame output undo removes all targets in one shell turn', async () => {
  const f = fixture()
  await f.start()
  const first = await f.host.publishOutput(f.request)
  await f.start('second')
  const second = await f.host.publishOutput({
    ...f.request,
    requestId: 'second',
    operationId: 'second',
  })
  if (!first.ok || !second.ok) throw new Error('Expected outputs')
  const events: string[] = []
  for (const [i, adopted] of f.adopt.mock.results.entries()) {
    const target = adopted.value as import('../src/agent-output-host').AgentOutputTarget
    target.discardRemote = vi.fn<NonNullable<typeof target.discardRemote>>(async () => ({
      ok: true,
      value: true,
    }))
    target.reserveRemote = vi.fn<NonNullable<typeof target.reserveRemote>>(async () => {
      events.push(`reserve-${i}`)
      return {
        ok: true,
        value: {
          release: () => {
            events.push(`release-${i}`)
          },
        },
      }
    })
    const discard = target.discard
    target.discard = () => {
      events.push(`discard-${i}`)
      discard()
    }
  }
  const prepared = await f.host.prepareOutputUndo({
    sessionId: 'source',
    requestId: 'prepare',
    receiptIds: [first.value.id, second.value.id],
  })
  if (!prepared.ok) throw new Error('Expected reservation support')
  const request = {
    sessionId: 'source',
    requestId: 'commit',
    reservationId: prepared.value.reservationId,
  }
  expect(await f.host.undoOutputs(request)).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(events).toEqual(['reserve-0', 'reserve-1', 'release-0', 'release-1'])
  expect(await f.host.undoOutputs(request)).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(events).toHaveLength(4)
  expect(f.commitOutputs).toHaveBeenCalledOnce()
})

it('failed remote prepare releases earlier locks and preserves every output', async () => {
  const f = fixture()
  await f.start()
  const first = await f.host.publishOutput(f.request)
  await f.start('second')
  const second = await f.host.publishOutput({
    ...f.request,
    requestId: 'second',
    operationId: 'second',
  })
  if (!first.ok || !second.ok) throw new Error('Expected outputs')
  const release = vi.fn()
  for (const [i, adopted] of f.adopt.mock.results.entries()) {
    const target = adopted.value as import('../src/agent-output-host').AgentOutputTarget
    target.discardRemote = vi.fn<NonNullable<typeof target.discardRemote>>(async () => ({
      ok: true,
      value: true,
    }))
    target.reserveRemote = vi.fn<NonNullable<typeof target.reserveRemote>>(async () =>
      i === 0
        ? { ok: true, value: { release } }
        : { ok: false, code: 'conflict', message: 'A manual edit is pending' },
    )
  }
  const prepared = await f.host.prepareOutputUndo({
    sessionId: 'source',
    requestId: 'prepare',
    receiptIds: [first.value.id, second.value.id],
  })
  if (!prepared.ok) throw new Error('Expected reservation support')
  expect(
    await f.host.undoOutputs({
      sessionId: 'source',
      requestId: 'commit',
      reservationId: prepared.value.reservationId,
    }),
  ).toMatchObject({ ok: false, code: 'conflict' })
  expect(release).toHaveBeenCalledOnce()
  expect(f.targets.map((target) => target.closed)).toEqual([false, false])
})

it('host preserves targets when a previously unmounted output acquires an iframe during preparation', async () => {
  const f = fixture()
  await f.start()
  const first = await f.host.publishOutput(f.request)
  await f.start('second')
  const second = await f.host.publishOutput({
    ...f.request,
    requestId: 'second',
    operationId: 'second',
  })
  if (!first.ok || !second.ok) throw new Error('Expected outputs')
  const a = f.adopt.mock.results[0].value as import('../src/agent-output-host').AgentOutputTarget
  const b = f.adopt.mock.results[1].value as import('../src/agent-output-host').AgentOutputTarget
  const release = vi.fn()
  b.discardRemote = async () => ({ ok: true, value: true })
  b.reserveRemote = async () => {
    a.discardRemote = async () => ({ ok: true, value: true })
    return { ok: true, value: { release } }
  }
  const prepared = await f.host.prepareOutputUndo({
    sessionId: 'source',
    requestId: 'prepare',
    receiptIds: [first.value.id, second.value.id],
  })
  if (!prepared.ok) throw new Error('Expected prepare')
  expect(
    await f.host.undoOutputs({
      sessionId: 'source',
      requestId: 'commit',
      reservationId: prepared.value.reservationId,
    }),
  ).toMatchObject({ ok: true, value: { status: 'conflict' } })
  expect(f.targets.map((target) => target.closed)).toEqual([false, false])
  expect(release).toHaveBeenCalledOnce()
})

it('atomic workspace commit never calls per-target discards and cleanup throws cannot hide success', async () => {
  const f = fixture()
  await f.start()
  const a = await f.host.publishOutput(f.request)
  await f.start('second')
  const b = await f.host.publishOutput({ ...f.request, requestId: 'second', operationId: 'second' })
  if (!a.ok || !b.ok) throw new Error('Expected outputs')
  const released = vi.fn()
  for (const [index, adopted] of f.adopt.mock.results.entries()) {
    const target = adopted.value as import('../src/agent-output-host').AgentOutputTarget
    target.discard = () => {
      throw new Error('Must never perform partial callback removal')
    }
    target.discardRemote = async () => ({ ok: true, value: true })
    target.reserveRemote = async () => ({
      ok: true,
      value: {
        release() {
          if (index === 0) throw new Error('Broken editor cleanup')
          released()
        },
      },
    })
  }
  const prepared = await f.host.prepareOutputUndo({
    sessionId: 'source',
    requestId: 'prepare',
    receiptIds: [a.value.id, b.value.id],
  })
  if (!prepared.ok) throw new Error('Expected prepare')
  expect(
    await f.host.undoOutputs({
      sessionId: 'source',
      requestId: 'commit',
      reservationId: prepared.value.reservationId,
    }),
  ).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(f.targets.map((target) => target.closed)).toEqual([true, true])
  expect(f.commitOutputs).toHaveBeenCalledOnce()
  expect(released).toHaveBeenCalledOnce()
})

it('strong reservations hold source and output commands until one exact commit or release', async () => {
  const f = fixture()
  await f.start()
  const output = await f.host.publishOutput(f.request)
  if (!output.ok) throw new Error('Expected output')
  const target = f.adopt.mock.results[0]
    .value as import('../src/agent-output-host').AgentOutputTarget
  const release = vi.fn()
  target.reserve = vi.fn<NonNullable<typeof target.reserve>>(async () => ({
    ok: true,
    value: { release },
  }))
  const request = { sessionId: 'source', requestId: 'strong', receiptIds: [output.value.id] }
  const result = await f.host.reserveOutputUndo!(request)
  if (!result.ok) throw new Error('Expected strong reservation')
  expect(result.value.locked).toBe(true)
  expect(release).not.toHaveBeenCalled()
  expect(f.sourceRelease).not.toHaveBeenCalled()
  expect(await f.host.reserveOutputUndo!(request)).toEqual(result)
  expect(target.reserve).toHaveBeenCalledOnce()
  const commit = {
    sessionId: 'source',
    requestId: 'commit',
    reservationId: result.value.reservationId,
  }
  expect(await f.host.undoOutputs(commit)).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(f.commitOutputs).toHaveBeenCalledOnce()
  expect(release).toHaveBeenCalledOnce()
  expect(f.sourceRelease).not.toHaveBeenCalled()
  expect(await f.host.undoOutputs(commit)).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(await f.host.releaseOutputUndo!(commit)).toEqual({ ok: true, value: false })
  expect(f.sourceRelease).toHaveBeenCalledOnce()
})

it('strong reservation release preserves outputs and forbids a later commit', async () => {
  const f = fixture()
  await f.start()
  const output = await f.host.publishOutput(f.request)
  if (!output.ok) throw new Error('Expected output')
  const target = f.adopt.mock.results[0]
    .value as import('../src/agent-output-host').AgentOutputTarget
  const release = vi.fn()
  target.reserve = async () => ({ ok: true, value: { release } })
  const result = await f.host.reserveOutputUndo!({
    sessionId: 'source',
    requestId: 'strong',
    receiptIds: [output.value.id],
  })
  if (!result.ok) throw new Error('Expected strong reservation')
  const request = {
    sessionId: 'source',
    requestId: 'abort',
    reservationId: result.value.reservationId,
  }
  expect(await f.host.releaseOutputUndo!(request)).toEqual({ ok: true, value: true })
  expect(await f.host.releaseOutputUndo!(request)).toEqual({ ok: true, value: true })
  expect(release).toHaveBeenCalledOnce()
  expect(f.sourceRelease).toHaveBeenCalledOnce()
  expect(await f.host.undoOutputs({ ...request, requestId: 'commit' })).toMatchObject({
    ok: false,
    code: 'expired',
  })
  expect(f.targets[0].closed).toBe(false)
})

it('strong reservation captures target identities before awaiting an editor lock', async () => {
  const f = fixture()
  await f.start()
  const first = await f.host.publishOutput(f.request)
  await f.start('second')
  const second = await f.host.publishOutput({
    ...f.request,
    requestId: 'second',
    operationId: 'second',
  })
  if (!first.ok || !second.ok) throw new Error('Expected outputs')
  let finish!: () => void
  const target = f.adopt.mock.results[0]
    .value as import('../src/agent-output-host').AgentOutputTarget
  target.reserve = async () => {
    await new Promise<void>((resolve) => {
      finish = resolve
    })
    return { ok: true, value: { release() {} } }
  }
  const request = { sessionId: 'source', requestId: 'strong', receiptIds: [first.value.id] }
  const pending = f.host.reserveOutputUndo!(request)
  request.receiptIds[0] = second.value.id
  finish()
  const reserved = await pending
  if (!reserved.ok) throw new Error('Expected reservation')
  expect(reserved.value.receiptIds).toEqual([first.value.id])
  expect(
    await f.host.undoOutputs({
      sessionId: 'source',
      requestId: 'commit',
      reservationId: reserved.value.reservationId,
    }),
  ).toMatchObject({ ok: true, value: { undoneReceiptIds: [first.value.id] } })
  expect(f.targets.map((target) => target.closed)).toEqual([true, false])
})

it('strong release retains failed locks and stays indeterminate until exact cleanup retry succeeds', async () => {
  const f = fixture()
  await f.start()
  const output = await f.host.publishOutput(f.request)
  if (!output.ok) throw new Error('Expected output')
  const release = vi
    .fn()
    .mockImplementationOnce(() => {
      throw new Error('private cleanup failure')
    })
    .mockImplementation(() => {})
  const target = f.adopt.mock.results[0]
    .value as import('../src/agent-output-host').AgentOutputTarget
  target.reserve = async () => ({ ok: true, value: { release } })
  const prepared = await f.host.reserveOutputUndo!({
    sessionId: 'source',
    requestId: 'strong',
    receiptIds: [output.value.id],
  })
  if (!prepared.ok) throw new Error('Expected reservation')
  const request = {
    sessionId: 'source',
    requestId: 'release',
    reservationId: prepared.value.reservationId,
  }
  expect(await f.host.releaseOutputUndo!(request)).toMatchObject({
    ok: false,
    code: 'indeterminate',
  })
  expect(await f.host.undoOutputs({ ...request, requestId: 'commit' })).toMatchObject({
    ok: false,
    code: 'expired',
  })
  expect(await f.host.releaseOutputUndo!(request)).toEqual({ ok: true, value: true })
  expect(release).toHaveBeenCalledTimes(2)
  expect(f.sourceRelease).toHaveBeenCalledOnce()
  expect(f.targets[0].closed).toBe(false)
})

it('failed strong preparation reconciles retained cleanup rather than acquiring another transaction', async () => {
  const f = fixture()
  await f.start()
  const first = await f.host.publishOutput(f.request)
  await f.start('second')
  const second = await f.host.publishOutput({
    ...f.request,
    requestId: 'second',
    operationId: 'second',
  })
  if (!first.ok || !second.ok) throw new Error('Expected outputs')
  const release = vi
    .fn()
    .mockImplementationOnce(() => {
      throw new Error('cleanup')
    })
    .mockImplementation(() => {})
  const a = f.adopt.mock.results[0].value as import('../src/agent-output-host').AgentOutputTarget
  const b = f.adopt.mock.results[1].value as import('../src/agent-output-host').AgentOutputTarget
  a.reserve = vi.fn<NonNullable<typeof a.reserve>>(async () => ({ ok: true, value: { release } }))
  b.reserve = async () => ({ ok: false, code: 'conflict', message: 'Busy editor' })
  const request = {
    sessionId: 'source',
    requestId: 'strong',
    receiptIds: [first.value.id, second.value.id],
  }
  expect(await f.host.reserveOutputUndo!(request)).toMatchObject({
    ok: false,
    code: 'indeterminate',
  })
  expect(await f.host.reserveOutputUndo!(request)).toMatchObject({ ok: false, code: 'aborted' })
  expect(a.reserve).toHaveBeenCalledOnce()
  expect(release).toHaveBeenCalledTimes(2)
  expect(f.targets.map((target) => target.closed)).toEqual([false, false])
})

it('reentrant release during atomic output teardown cannot abort or finalize a committing transaction', async () => {
  const f = fixture()
  await f.start()
  const output = await f.host.publishOutput(f.request)
  if (!output.ok) throw new Error('Expected output')
  const target = f.adopt.mock.results[0]
    .value as import('../src/agent-output-host').AgentOutputTarget
  target.reserve = async () => ({ ok: true, value: { release() {} } })
  const reserved = await f.host.reserveOutputUndo!({
    sessionId: 'source',
    requestId: 'strong',
    receiptIds: [output.value.id],
  })
  if (!reserved.ok) throw new Error('Expected reservation')
  const request = {
    sessionId: 'source',
    requestId: 'commit',
    reservationId: reserved.value.reservationId,
  }
  let reentrant!: Promise<Reply<boolean>>
  const commit = f.commitOutputs.getMockImplementation()!
  f.commitOutputs.mockImplementation((targets) => {
    const committed = commit(targets)
    reentrant = f.host.releaseOutputUndo!({ ...request, requestId: 'reentrant' })
    return committed
  })
  expect(await f.host.undoOutputs(request)).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(await reentrant).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(f.sourceRelease).not.toHaveBeenCalled()
  expect(await f.host.releaseOutputUndo!({ ...request, requestId: 'finalize' })).toEqual({
    ok: true,
    value: false,
  })
  expect(f.sourceRelease).toHaveBeenCalledOnce()
})

it('failed acquisition retains exact remote cleanup for strong-prepare reconciliation', async () => {
  const f = fixture()
  await f.start()
  const output = await f.host.publishOutput(f.request)
  if (!output.ok) throw new Error('Expected output')
  const channel = new MessageChannel()
  let drop = true,
    allowRelease = false,
    held = false
  const acquire = vi.fn(async () => {
    held = true
    return {
      ok: true as const,
      value: {
        release() {
          if (!allowRelease) throw new Error('Cleanup still failing')
          held = false
        },
      },
    }
  })
  const server = createAgentOutputReservation({
    sessionId: 'output',
    reserve: acquire,
    send: (message) => {
      if (!drop) channel.port2.postMessage(message)
    },
  })
  const client = createAgentOutputReservationClient({
    sessionId: 'output',
    expectedGeneration: 0,
    timeoutMs: 15,
    send: (message) => channel.port1.postMessage(message),
  })
  channel.port1.on('message', (message) => client.receive(message))
  channel.port2.on('message', (message) => server.receive(message))
  const target = f.adopt.mock.results[0]
    .value as import('../src/agent-output-host').AgentOutputTarget
  target.reserve = (signal) => client.reserve(signal)
  const request = { sessionId: 'source', requestId: 'strong', receiptIds: [output.value.id] }
  try {
    expect(await f.host.reserveOutputUndo!(request)).toMatchObject({
      ok: false,
      code: 'indeterminate',
    })
    expect(held).toBe(true)
    allowRelease = true
    drop = false
    expect(await f.host.reserveOutputUndo!(request)).toMatchObject({ ok: false, code: 'aborted' })
    expect(held).toBe(false)
    expect(acquire).toHaveBeenCalledOnce()
    expect(f.targets[0].closed).toBe(false)
  } finally {
    allowRelease = true
    client.dispose()
    server.dispose()
    channel.port1.close()
    channel.port2.close()
  }
})

it('strong preparation caches terminal abort after immediate acquisition cleanup', async () => {
  const f = fixture()
  await f.start()
  const output = await f.host.publishOutput(f.request)
  if (!output.ok) throw new Error('Expected output')
  const release = vi.fn()
  const releaseConfirmed = vi.fn(async () => true)
  const target = f.adopt.mock.results[0]
    .value as import('../src/agent-output-host').AgentOutputTarget
  target.reserve = vi.fn<NonNullable<typeof target.reserve>>(async () => ({
    ok: false,
    code: 'indeterminate',
    message: 'Acquisition acknowledgement was lost',
    cleanup: { release, releaseConfirmed },
  }))
  const request = { sessionId: 'source', requestId: 'strong', receiptIds: [output.value.id] }
  const initial = await f.host.reserveOutputUndo!(request)
  expect(initial).toMatchObject({ ok: false, code: 'aborted' })
  expect(await f.host.reserveOutputUndo!(request)).toEqual(initial)
  expect(await f.host.reserveOutputUndo!(request)).toEqual(initial)
  expect(target.reserve).toHaveBeenCalledOnce()
  expect(f.reserveSource).toHaveBeenCalledOnce()
  expect(f.sourceRelease).toHaveBeenCalledOnce()
  expect(releaseConfirmed).toHaveBeenCalledOnce()
  expect(release).not.toHaveBeenCalled()
  expect(f.commitOutputs).not.toHaveBeenCalled()
  expect(f.targets[0].closed).toBe(false)
})

it('unknown acquisition without cleanup remains indeterminate', async () => {
  const f = fixture()
  await f.start()
  const output = await f.host.publishOutput(f.request)
  if (!output.ok) throw new Error('Expected output')
  const target = f.adopt.mock.results[0]
    .value as import('../src/agent-output-host').AgentOutputTarget
  target.reserve = vi.fn<NonNullable<typeof target.reserve>>(async () => ({
    ok: false,
    code: 'indeterminate',
    message: 'Acquisition outcome is unknown',
  }))
  const request = { sessionId: 'source', requestId: 'strong', receiptIds: [output.value.id] }
  const initial = await f.host.reserveOutputUndo!(request)
  expect(initial).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(await f.host.reserveOutputUndo!(request)).toEqual(initial)
  expect(target.reserve).toHaveBeenCalledOnce()
  expect(f.sourceRelease).toHaveBeenCalledOnce()
  expect(f.targets[0].closed).toBe(false)
})

it.each(['reply', 'throw'] as const)(
  'unknown acquisition survives recovery of a separate known lease (%s)',
  async (outcome) => {
    const f = fixture()
    await f.start()
    const output = await f.host.publishOutput(f.request)
    if (!output.ok) throw new Error('Expected output')
    f.sourceRelease.mockImplementationOnce(() => {
      throw new Error('Known source lease cleanup temporarily failed')
    })
    const target = f.adopt.mock.results[0]
      .value as import('../src/agent-output-host').AgentOutputTarget
    target.reserve = vi.fn<NonNullable<typeof target.reserve>>(async () => {
      if (outcome === 'throw') throw new Error('Unknown acquisition outcome')
      return { ok: false, code: 'indeterminate', message: 'Unknown acquisition outcome' }
    })
    const request = { sessionId: 'source', requestId: 'strong', receiptIds: [output.value.id] }
    expect(await f.host.reserveOutputUndo!(request)).toMatchObject({
      ok: false,
      code: 'indeterminate',
    })
    expect(f.sourceRelease).toHaveBeenCalledOnce()
    const reconciled = await f.host.reserveOutputUndo!(request)
    expect(reconciled).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(f.sourceRelease).toHaveBeenCalledTimes(2)
    const expected = structuredClone(reconciled)
    if (!reconciled.ok) reconciled.message = 'Caller mutation must not change retained uncertainty'
    expect(await f.host.reserveOutputUndo!(request)).toEqual(expected)
    f.dispose()
    expect(target.reserve).toHaveBeenCalledOnce()
    expect(f.reserveSource).toHaveBeenCalledOnce()
    expect(f.sourceRelease).toHaveBeenCalledTimes(2)
    expect(f.commitOutputs).not.toHaveBeenCalled()
    expect(f.targets[0].closed).toBe(false)
  },
)
