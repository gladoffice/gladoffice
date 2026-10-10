// SPDX-License-Identifier: Apache-2.0
import { createAgentRpcServer, type EditorHandle } from '@gladoffice/platform'
import type { EditorToShell } from './protocol'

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
  return {
    receive(message: unknown): boolean {
      return server?.receive(message) ?? false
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
      if (sessionId) options.send({ type: 'agent-ready', sessionId, available: !!handle?.agent })
    },
    dispose() {
      if (disposed) return
      disposed = true
      // Access is revoked synchronously before the runtime destroys the editor.
      server?.dispose()
    },
  }
}
