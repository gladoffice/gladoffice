// SPDX-License-Identifier: Apache-2.0
import { vi } from 'vitest'
import type { AgentContext } from '@gladoffice/platform'
import type { AgentSession, AgentSessionSnapshot } from '@gladoffice/ai-web/agent-session'

/** A scripted AgentSession: inspection only, Send rejects, no provider exists. */
export function fakeSession(sessionId: string) {
  let generation = 1
  let inspectFails = false
  let snapshot: AgentSessionSnapshot = {
    status: 'idle',
    access: { available: true, generation: 1 },
    context: null,
    messages: [],
    runs: [],
    runId: null,
    text: '',
    error: null,
    tools: [],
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
    inspect: vi.fn<AgentSession['inspect']>(async (options = {}) => {
      if (inspectFails) return { ok: false, code: 'forbidden', message: 'Not ready' }
      const context: AgentContext = {
        document: `${sessionId} generation ${generation}`,
        selection: options.selectionId
          ? { id: options.selectionId, summary: 'Captured words' }
          : null,
        manifest: { domain: 'text', tools: [], systemPrompt: '' },
      }
      emit({ context })
      return { ok: true, value: context }
    }),
    send: vi.fn<AgentSession['send']>(async () => ({
      accepted: false,
      runId: '',
      outcome: 'error',
      text: '',
      changes: [],
      error: 'Rejected',
    })),
    stop: vi.fn(async () => {}),
    undo: vi.fn(),
    deactivate: vi.fn(async () => {}),
    dispose: vi.fn(async () => {}),
    clear: vi.fn<AgentSession['clear']>(async () => {
      if (snapshot.status !== 'idle') return false
      emit({ messages: [], displayMessages: [], text: '', tools: [], error: null, context: null })
      return true
    }),
  }
  return {
    session: session as unknown as AgentSession & typeof session,
    setGeneration(value: number) {
      generation = value
    },
    failInspect(value: boolean) {
      inspectFails = value
    },
    emit,
  }
}
