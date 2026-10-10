// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import type {
  AgentSession,
  AgentSessionSnapshot,
  AgentSessionRunResult,
} from '../src/agent-session'
import type {
  AgentPanelEditQueuePort,
  AgentPanelEditQueueSnapshot,
  AgentPanelPreparedBatch,
} from '../src/agent-panel-queue'
import { createAgentPanelModel } from '../src/agent-panel'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
function fixture() {
  let snapshot: AgentSessionSnapshot = {
    status: 'idle',
    access: { available: true, generation: 1 },
    context: null,
    messages: [],
    receipts: [],
    current: null,
    runId: null,
    text: '',
    error: null,
    tools: [],
    undoneReceiptIds: [],
  }
  const listeners = new Set<(snapshot: AgentSessionSnapshot) => void>()
  const sending = deferred<AgentSessionRunResult>()
  const session = {
    get snapshot() {
      return snapshot
    },
    subscribe(listener: (snapshot: AgentSessionSnapshot) => void) {
      listeners.add(listener)
      listener(snapshot)
      return () => {
        listeners.delete(listener)
      }
    },
    send: vi.fn<AgentSession['send']>(() => sending.promise),
    deactivate: vi.fn(async () => {}),
  } as unknown as AgentSession
  let queueSnapshot: AgentPanelEditQueueSnapshot = {
    items: [
      { id: 'top', summary: 'Top passage', instruction: 'Edit top', live: true },
      { id: 'bottom', summary: 'Bottom passage', instruction: 'Edit bottom', live: true },
      { id: 'orphan', summary: 'Missing passage', instruction: 'Edit orphan', live: false },
    ],
    maxItems: 20,
    maxInstructionLength: 500,
  }
  const queueListeners = new Set<(snapshot: AgentPanelEditQueueSnapshot) => void>()
  const batch: AgentPanelPreparedBatch = {
    id: 'batch-1',
    selectionId: 'frozen-batch',
    instruction: 'Bottom passage: Edit bottom\nTop passage: Edit top',
    displayText: 'Top passage: Edit top\nBottom passage: Edit bottom',
    itemIds: ['top', 'bottom', 'orphan'],
  }
  const queue: AgentPanelEditQueuePort = {
    get snapshot() {
      return queueSnapshot
    },
    subscribe(listener) {
      queueListeners.add(listener)
      listener(queueSnapshot)
      return () => {
        queueListeners.delete(listener)
      }
    },
    locate: vi.fn(),
    editInstruction: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn(),
    prepareBatch: vi.fn(async () => batch),
    consume: vi.fn(),
    releaseBatch: vi.fn(),
  }
  const confirmClear = vi.fn(async () => true)
  const model = createAgentPanelModel(session, { editQueue: { port: queue, confirmClear } })
  return {
    session,
    queue,
    model,
    batch,
    confirmClear,
    sending,
    emit(next: Partial<AgentSessionSnapshot>) {
      snapshot = { ...snapshot, ...next }
      for (const listener of listeners) listener(snapshot)
    },
    emitQueue(next: Partial<AgentPanelEditQueueSnapshot>) {
      queueSnapshot = { ...queueSnapshot, ...next }
      for (const listener of queueListeners) listener(queueSnapshot)
    },
  }
}
const complete = (accepted = true): AgentSessionRunResult => ({
  runId: accepted ? 'run-1' : '',
  accepted,
  outcome: accepted ? 'finished' : 'error',
  text: '',
  receipts: [],
  error: null,
})

it('batch Send resolves one captured batch and consumes only after acceptance', async () => {
  const { model, session, queue, batch, sending, emit } = fixture()
  const task = model.sendEditQueue()
  await Promise.resolve()
  expect(queue.prepareBatch).toHaveBeenCalledTimes(1)
  expect(session.send).toHaveBeenCalledWith({
    text: batch.instruction,
    displayText: batch.displayText,
    selectionId: batch.selectionId,
    attachments: [],
  })
  expect(queue.consume).not.toHaveBeenCalled()
  emit({ status: 'running', runId: 'run-1' })
  expect(queue.consume).toHaveBeenCalledWith('batch-1')
  expect(queue.releaseBatch).not.toHaveBeenCalled()
  sending.resolve(complete())
  await task
  expect(queue.consume).toHaveBeenCalledTimes(1)
  expect(queue.releaseBatch).toHaveBeenCalledWith('batch-1')
})

it('batch rejection preserves all queued rows and releases the temporary capture', async () => {
  const { model, queue, sending } = fixture()
  const task = model.sendEditQueue()
  await Promise.resolve()
  sending.resolve(complete(false))
  await task
  expect(queue.consume).not.toHaveBeenCalled()
  expect(model.snapshot.editQueue?.items).toHaveLength(3)
  expect(queue.releaseBatch).toHaveBeenCalledWith('batch-1')
})

it('queue Locate, instruction editing and discard delegate without changing scope', async () => {
  const { model, queue } = fixture()
  await model.locateEditQueue('top')
  await model.editQueueInstruction('top', '  Revised instruction  ')
  await model.editQueueInstruction('top', '   ')
  await model.removeEditQueue('orphan')
  expect(queue.locate).toHaveBeenCalledWith('top')
  expect(queue.editInstruction).toHaveBeenCalledExactlyOnceWith('top', 'Revised instruction')
  expect(queue.remove).toHaveBeenCalledWith('orphan')
  expect(queue.prepareBatch).not.toHaveBeenCalled()
})

it('queue Clear confirms and preserves canceled or concurrently changed rows', async () => {
  const { model, queue, confirmClear, emitQueue } = fixture()
  confirmClear.mockResolvedValueOnce(false)
  await model.clearEditQueue()
  expect(queue.clear).not.toHaveBeenCalled()
  const confirmation = deferred<boolean>()
  confirmClear.mockReturnValueOnce(confirmation.promise)
  const changing = model.clearEditQueue()
  emitQueue({ items: [] })
  confirmation.resolve(true)
  await changing
  expect(queue.clear).not.toHaveBeenCalled()
  emitQueue({ items: [{ id: 'new', summary: 'New', instruction: 'Edit', live: true }] })
  await model.clearEditQueue()
  expect(queue.clear).toHaveBeenCalledTimes(1)
  expect(confirmClear).toHaveBeenLastCalledWith(1)
})

it('orphan-only and busy queues cannot mutate or send', async () => {
  const { model, queue, emitQueue, emit } = fixture()
  emitQueue({ items: [{ id: 'orphan', summary: 'Missing', instruction: 'Edit', live: false }] })
  await model.sendEditQueue()
  await model.locateEditQueue('orphan')
  expect(queue.prepareBatch).not.toHaveBeenCalled()
  expect(queue.locate).not.toHaveBeenCalled()
  emit({ status: 'running' })
  await model.editQueueInstruction('orphan', 'Change')
  await model.removeEditQueue('orphan')
  await model.clearEditQueue()
  expect(queue.editInstruction).not.toHaveBeenCalled()
  expect(queue.remove).not.toHaveBeenCalled()
  expect(queue.clear).not.toHaveBeenCalled()
})

it('an indeterminate batch keeps its capture until authoritative reconciliation', async () => {
  const { model, queue, sending, emit } = fixture()
  const task = model.sendEditQueue()
  await Promise.resolve()
  emit({ status: 'running', runId: 'run-1' })
  emit({ status: 'indeterminate' })
  sending.resolve({ ...complete(), outcome: 'indeterminate' })
  await task
  expect(queue.releaseBatch).not.toHaveBeenCalled()
  emit({ status: 'idle' })
  await Promise.resolve()
  expect(queue.releaseBatch).toHaveBeenCalledWith('batch-1')
})

it('deactivation during batch preparation cannot start a background provider request', async () => {
  const { model, session, queue, batch } = fixture()
  const preparing = deferred<AgentPanelPreparedBatch | null>()
  vi.mocked(queue.prepareBatch).mockReturnValueOnce(preparing.promise)
  const task = model.sendEditQueue()
  await model.deactivate()
  preparing.resolve(batch)
  await task
  expect(session.send).not.toHaveBeenCalled()
  expect(queue.consume).not.toHaveBeenCalled()
  expect(queue.releaseBatch).toHaveBeenCalledWith('batch-1')
})
