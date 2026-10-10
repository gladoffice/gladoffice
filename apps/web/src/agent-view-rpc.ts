// SPDX-License-Identifier: Apache-2.0
// Dock-to-editor view messages on the tab's owned channel
// (docs/spec/workspace-agent-host.md, Citation links and the track toggle):
// citation navigation is fire-and-forget; the track toggle is a pushed snapshot
// from the editor plus a user override from the dock.
import type { AgentTrackPort, AgentTrackState } from '@gladoffice/platform'

export type AgentNavigate = { type: 'agent-navigate'; sessionId: string; href: string }
export type AgentTrackEvent = {
  type: 'agent-track'
  sessionId: string
  track: boolean
  forced: boolean
}
export type AgentTrackSet = { type: 'agent-track-set'; sessionId: string; track: boolean | null }

const HREF_MAX = 512
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const keys = (value: Record<string, unknown>, allowed: readonly string[]) =>
  Object.keys(value).every((key) => allowed.includes(key))
const id = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 256

/** Any message of this family, valid or not. */
export function isViewMessage(value: unknown): boolean {
  return (
    record(value) &&
    ['agent-navigate', 'agent-track', 'agent-track-set'].includes(value.type as string)
  )
}
export function isAgentNavigate(value: unknown): value is AgentNavigate {
  return (
    record(value) &&
    value.type === 'agent-navigate' &&
    keys(value, ['type', 'sessionId', 'href']) &&
    id(value.sessionId) &&
    typeof value.href === 'string' &&
    value.href.length > 0 &&
    value.href.length <= HREF_MAX
  )
}
export function isAgentTrackEvent(value: unknown): value is AgentTrackEvent {
  return (
    record(value) &&
    value.type === 'agent-track' &&
    keys(value, ['type', 'sessionId', 'track', 'forced']) &&
    id(value.sessionId) &&
    typeof value.track === 'boolean' &&
    typeof value.forced === 'boolean'
  )
}
export function isAgentTrackSet(value: unknown): value is AgentTrackSet {
  return (
    record(value) &&
    value.type === 'agent-track-set' &&
    keys(value, ['type', 'sessionId', 'track']) &&
    id(value.sessionId) &&
    (value.track === null || typeof value.track === 'boolean')
  )
}

/** Editor side: push the track state while subscribed and apply the dock's override. */
export function createTrackServer(options: {
  sessionId: string
  track(): AgentTrackPort | undefined
  send(message: AgentTrackEvent): void
}) {
  let unsubscribe: (() => void) | undefined
  let last = ''
  const push = (state: AgentTrackState) => {
    const message: AgentTrackEvent = {
      type: 'agent-track',
      sessionId: options.sessionId,
      track: state.track,
      forced: state.forced,
    }
    const key = JSON.stringify(message)
    if (key === last) return
    last = key
    try {
      options.send(message)
    } catch {
      /* The shell keeps its last snapshot. */
    }
  }
  return {
    start() {
      const port = options.track()
      if (!port || unsubscribe) return
      push(port.snapshot)
      unsubscribe = port.subscribe(push)
    },
    receive(message: AgentTrackSet) {
      if (message.sessionId === options.sessionId) options.track()?.set(message.track)
    },
    dispose() {
      unsubscribe?.()
      unsubscribe = undefined
    },
  }
}

/** Shell side: the editor's last pushed track state, and the override channel back. */
export function createRemoteTrack(options: {
  sessionId: string
  send(message: AgentTrackSet): void
}) {
  let snapshot: AgentTrackState = { track: false, forced: false }
  let disposed = false
  const listeners = new Set<(state: AgentTrackState) => void>()
  const port: AgentTrackPort = {
    get snapshot() {
      return snapshot
    },
    subscribe(listener) {
      listeners.add(listener)
      listener(snapshot)
      return () => {
        listeners.delete(listener)
      }
    },
    set(track) {
      if (disposed) return
      try {
        options.send({ type: 'agent-track-set', sessionId: options.sessionId, track })
      } catch {
        /* The editor's next snapshot shows what applies. */
      }
    },
  }
  return {
    port,
    receive(message: AgentTrackEvent) {
      if (disposed || message.sessionId !== options.sessionId) return
      snapshot = { track: message.track, forced: message.forced }
      for (const listener of [...listeners]) listener(snapshot)
    },
    dispose() {
      disposed = true
      listeners.clear()
    },
  }
}
