// SPDX-License-Identifier: Apache-2.0
import type { AgentSurface } from '@gladoffice/platform'
import type { AgentSession, AgentSessionSnapshot } from './agent-session-types'

export function createSessionView(
  options: { surface?: AgentSurface },
  session: {
    state(): AgentSessionSnapshot
    disposed(): boolean
    busy?(): boolean
    freeze(snapshot: AgentSessionSnapshot): AgentSessionSnapshot
  },
) {
  const listeners = new Set<(snapshot: AgentSessionSnapshot) => void>()
  let published: AgentSessionSnapshot | null = null
  const publish = () => (published ??= session.freeze({ ...session.state() }))
  const notify = () => {
    published = null
    const snapshot = publish()
    for (const listener of [...listeners]) {
      try {
        listener(snapshot)
      } catch {
        /* isolate UI errors */
      }
    }
  }
  const subscribe: AgentSession['subscribe'] = (listener) => {
    listeners.add(listener)
    try {
      listener(publish())
    } catch {
      /* isolate UI errors */
    }
    return () => listeners.delete(listener)
  }
  const inspect: AgentSession['inspect'] = async (input = {}) => {
    if (session.disposed())
      return { ok: false, code: 'disposed', message: 'This editor session is closed.' }
    if (!options.surface)
      return { ok: false, code: 'unsupported', message: 'The editor has no context to show.' }
    const reply = await options.surface.inspect({
      ...(input.selectionId ? { selectionId: input.selectionId } : {}),
      unseen: true,
    })
    if (reply.ok && !session.busy?.() && !session.disposed()) {
      session.state().context = structuredClone(reply.value)
      notify()
    }
    return reply
  }
  return { publish, notify, subscribe, inspect, clearListeners: () => listeners.clear() }
}
