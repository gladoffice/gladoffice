// SPDX-License-Identifier: Apache-2.0
import type { AgentTransport } from '@gladoffice/agent-core'
import { streamCompletion } from './client'
import { getAgentAccess, getConfiguration, onAgentAccessChange } from './settings'

export interface AgentTransportOptions {
  /** Captured by an explicit Send, never renewed by a background request. */
  accessGeneration: number
  fetch?: typeof fetch
}

/** Adapts native direct-provider streams to AgentLoop with captured access authority. */
export function createAgentTransport(options: AgentTransportOptions): AgentTransport {
  return {
    stream(request, callbacks) {
      const controller = new AbortController()
      let finished = false
      let unsubscribe = () => undefined as void
      const current = () => {
        const access = getAgentAccess()
        return access.available && access.generation === options.accessGeneration
      }
      const finish = () => {
        if (finished) return
        finished = true
        unsubscribe()
        callbacks.onDone()
      }
      const cancel = () => {
        controller.abort()
        finish()
      }
      const fail = (message: string) => {
        if (finished) return
        try {
          callbacks.onError(message)
        } finally {
          finish()
        }
      }
      unsubscribe = onAgentAccessChange(() => {
        if (!current()) cancel()
      })
      void (async () => {
        try {
          // Defer even a rejected request: AgentLoop must receive its handle
          // before any completion callback can start another turn.
          await Promise.resolve()
          if (finished) return
          if (!current()) {
            fail('AI access changed. Send again with the current settings.')
            return
          }
          const configuration = await getConfiguration()
          if (finished) return
          if (!configuration || !current()) {
            fail('AI access changed. Send again with the current settings.')
            return
          }
          callbacks.onPhase?.({ kind: 'requesting' })
          const completion = await streamCompletion(configuration, request, {
            onDelta(text) {
              if (finished || controller.signal.aborted) return
              if (!current()) {
                cancel()
                return
              }
              callbacks.onPhase?.({ kind: 'responding' })
              if (finished || !current()) return
              callbacks.onDelta(text)
            },
            signal: controller.signal,
            ...(options.fetch ? { fetch: options.fetch } : {}),
          })
          if (finished || controller.signal.aborted) return
          if (!current()) {
            cancel()
            return
          }
          for (const call of completion.toolCalls) {
            if (finished || !current()) return
            callbacks.onToolCall(call)
          }
          if (finished || !current()) return
          callbacks.onStopReason?.(completion.stopReason)
          finish()
        } catch {
          if (finished) return
          if (controller.signal.aborted || !current()) cancel()
          else fail('The AI request failed. Check the provider settings and try again.')
        }
      })()
      return { cancel }
    },
  }
}
