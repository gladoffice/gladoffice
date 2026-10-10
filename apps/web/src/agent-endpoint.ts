// SPDX-License-Identifier: Apache-2.0
import { createAgentRpcServer, type EditorHandle } from '@gladoffice/platform'
import type { EditorToShell } from './protocol'
import { createEditQueueServer, isSelectionRelease } from './agent-queue-rpc'

export interface EditorAgentEndpointOptions {
  sessionId?: string
  handle(): EditorHandle | undefined
  send(message: EditorToShell): void
  setAvailability(available: boolean): void
}

/** Multiplex the existing owned channel; never create a global message listener. */
export function createEditorAgentEndpoint(options: EditorAgentEndpointOptions) {
  let disposed = false
  let available = false
  const sessionId = options.sessionId
  const server = sessionId
    ? createAgentRpcServer({
        sessionId,
        surface: () => options.handle()?.agent,
        send: options.send,
      })
    : undefined
  // The editor-owned batch edit queue and selection release share the owned channel.
  const queue = sessionId
    ? createEditQueueServer({
        sessionId,
        queue: () => options.handle()?.agentQueue,
        send: options.send,
      })
    : undefined
  return {
    receive(message: unknown): boolean {
      if (server?.receive(message) || queue?.receive(message)) return true
      if (!isSelectionRelease(message)) return false
      if (!disposed && message.sessionId === sessionId) {
        try {
          options.handle()?.releaseAgentSelection?.(message.selectionId)
        } catch {
          /* The editor bounds its own capture map. */
        }
      }
      return true
    },
    setAi(value: boolean) {
      if (disposed) return
      available = value
      options.setAvailability(value)
      options.handle()?.setAi?.(value)
    },
    ready() {
      if (disposed) return
      const handle = options.handle()
      handle?.setAi?.(available)
      if (!sessionId) return
      options.send({
        type: 'agent-ready',
        sessionId,
        available: !!handle?.agent,
        ...(handle?.agentQueue ? { queue: true } : {}),
      })
      queue?.start()
    },
    dispose() {
      if (disposed) return
      disposed = true
      // Access is revoked synchronously before the runtime destroys the editor.
      server?.dispose()
      queue?.dispose()
    },
  }
}
