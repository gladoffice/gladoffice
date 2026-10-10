// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import { createAgentPanelModel } from '../src/agent-panel'
import type { AgentSession, AgentSessionSnapshot } from '../src/agent-session'

function fakeSession() {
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
  const listeners = new Set<(value: AgentSessionSnapshot) => void>()
  const emit = (next: Partial<AgentSessionSnapshot>) => {
    snapshot = { ...snapshot, ...next }
    for (const listener of listeners) listener(snapshot)
  }
  const session = {
    get snapshot() {
      return snapshot
    },
    subscribe(listener: (value: AgentSessionSnapshot) => void) {
      listeners.add(listener)
      listener(snapshot)
      return () => listeners.delete(listener)
    },
    inspect: vi.fn(),
    send: vi.fn<AgentSession['send']>(async () => {
      emit({ status: 'running', runId: 'run-1' })
      emit({ status: 'idle', messages: [{ role: 'user', text: 'Asked' }] })
      return {
        accepted: true,
        runId: 'run-1',
        outcome: 'finished',
        text: '',
        receipts: [],
        error: null,
      }
    }),
    stop: vi.fn(async () => {
      emit({ status: 'idle' })
    }),
    undo: vi.fn(),
    reconcile: vi.fn(async () => {}),
    deactivate: vi.fn(async () => {}),
    dispose: vi.fn(async () => {}),
    clear: vi.fn(async () => {
      if (snapshot.status !== 'idle') return false
      emit({ messages: [], displayMessages: [], text: '', tools: [], context: null })
      return true
    }),
  }
  return { session, emit }
}

it('newChat stops the run, releases queued selections and clears the session', async () => {
  const { session, emit } = fakeSession()
  const releaseSelection = vi.fn()
  const model = createAgentPanelModel(session as unknown as AgentSession, { releaseSelection })
  model.enqueue({ id: 'a', selectionId: 'sel-a', summary: 'First' })
  model.enqueue({ id: 'b', selectionId: 'sel-b', summary: 'Second' })
  model.selectQueued('a')
  model.setDraft('Unsent draft')
  model.addAttachments([{ id: 'file-1', name: 'notes.txt' }])
  emit({ status: 'running', runId: 'run-9', messages: [{ role: 'user', text: 'Old' }] })

  expect(await model.newChat()).toBe(true)
  expect(session.stop).toHaveBeenCalledTimes(1)
  expect(session.clear).toHaveBeenCalledTimes(1)
  expect(session.stop.mock.invocationCallOrder[0]).toBeLessThan(
    session.clear.mock.invocationCallOrder[0]!,
  )
  expect(releaseSelection.mock.calls.map(([id]) => id).sort()).toEqual(['sel-a', 'sel-b'])
  const state = model.snapshot
  expect(state.queue).toEqual([])
  expect(state.activeId).toBeNull()
  expect(state.hasLastRequest).toBe(false)
  expect(state.session.messages).toEqual([])
  // The unsent draft and its attachments are the user's own and stay.
  expect(state.draft).toBe('Unsent draft')
  expect(state.attachments).toEqual([{ id: 'file-1', name: 'notes.txt' }])
  expect(session.send).not.toHaveBeenCalled()
})

it('newChat keeps everything when the session refuses to clear', async () => {
  const { session, emit } = fakeSession()
  const releaseSelection = vi.fn()
  const model = createAgentPanelModel(session as unknown as AgentSession, { releaseSelection })
  model.enqueue({ id: 'a', selectionId: 'sel-a', summary: 'First' })
  emit({ status: 'indeterminate', messages: [{ role: 'user', text: 'Old' }] })
  session.stop.mockImplementationOnce(async () => {})
  expect(await model.newChat()).toBe(false)
  expect(model.snapshot.queue).toHaveLength(1)
  expect(releaseSelection).not.toHaveBeenCalled()
  expect(model.snapshot.session.messages).toHaveLength(1)
})

it('removing a selection chip releases its capture', async () => {
  const { session } = fakeSession()
  const releaseSelection = vi.fn()
  const model = createAgentPanelModel(session as unknown as AgentSession, { releaseSelection })
  model.enqueue({ id: 'a', selectionId: 'sel-a', summary: 'First' })
  model.enqueue({ id: 'b', selectionId: 'sel-b', summary: 'Second' })
  model.removeQueued('a')
  expect(releaseSelection).toHaveBeenCalledExactlyOnceWith('sel-a')
  // A selection used by an accepted Send stays for "Use last prompt".
  model.selectQueued('b')
  model.setDraft('Use it')
  await model.send()
  expect(model.snapshot.queue).toEqual([])
  expect(releaseSelection).toHaveBeenCalledTimes(1)
  model.restoreLastRequest()
  expect(model.snapshot.queue.map((item) => item.selectionId)).toEqual(['sel-b'])
})
