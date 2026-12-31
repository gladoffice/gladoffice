// SPDX-License-Identifier: Apache-2.0
import type { AgentTransport } from '@gladoffice/agent-core'
import { ProviderError, streamCompletion, type ProviderErrorKind } from './client'
import type { AgentDomain } from '@gladoffice/platform'
import { EDITOR_THINKS, getAgentAccess, getConfiguration, onAgentAccessChange } from './settings'
import { withRunBudget } from './run-budget'
import {
  KIND_PROBLEM,
  PROBLEM_KIND,
  PROVIDER_PROBLEMS,
  problemMessage,
  providerProblemOf,
} from './provider-problems'
export { providerWaitOf } from './provider-problems'

/** One fixed message per coarse provider failure kind; provider text is never passed on. */
export const PROVIDER_FAILURES: Readonly<Record<ProviderErrorKind, string>> = Object.freeze({
  unauthorized: PROVIDER_PROBLEMS[KIND_PROBLEM.unauthorized],
  'rate-limit': PROVIDER_PROBLEMS[KIND_PROBLEM['rate-limit']],
  network: PROVIDER_PROBLEMS[KIND_PROBLEM.network],
  endpoint: PROVIDER_PROBLEMS[KIND_PROBLEM.endpoint],
})
const GENERIC_FAILURE = 'The AI request failed. Check the provider settings and try again.'

/** The kind of a transport error message, or null when it is not a provider failure. */
export function providerFailureKind(message: string): ProviderErrorKind | null {
  const problem = providerProblemOf(message)
  return problem ? PROBLEM_KIND[problem] : null
}
/**
 * What went wrong, for a transport error message (docs/spec/ai.md, Provider problems), or
 * null when it is not a provider failure. `providerProblemText` words it for the reader.
 */
export const providerFailureProblem = providerProblemOf

/** A rate limit that passes sooner is waited for, this often for one request. */
const MAX_WAIT_SECONDS = 60
const MAX_WAITS = 3

export interface AgentTransportOptions {
  /** Captured by an explicit Send, never renewed by a background request. */
  accessGeneration: number
  /** The editor the run belongs to: Auto thinks as it needs (docs/spec/ai.md, Thinking). */
  domain?: AgentDomain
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
      let consumerFailed = false
      let spoke = false
      let waits = 0
      const send = async (): Promise<void> => {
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
          const completion = await streamCompletion(
            configuration,
            {
              ...request,
              messages: withRunBudget(request.messages),
              ...(options.domain ? { thinking: EDITOR_THINKS[options.domain] } : {}),
            },
            {
              onDelta(text) {
                if (finished || controller.signal.aborted) return
                if (!current()) {
                  cancel()
                  return
                }
                spoke = true
                try {
                  callbacks.onPhase?.({ kind: 'responding' })
                  if (finished || !current()) return
                  callbacks.onDelta(text)
                } catch (error) {
                  // The stream reader reports this as an invalid stream; it was ours.
                  consumerFailed = true
                  throw error
                }
              },
              // a long answer with no visible text yet says what it is doing
              onProgress(progress) {
                if (finished || controller.signal.aborted || !current()) return
                callbacks.onPhase?.(progress)
              },
              signal: controller.signal,
              ...(options.fetch ? { fetch: options.fetch } : {}),
            },
          )
          if (finished || controller.signal.aborted) return
          if (!current()) {
            cancel()
            return
          }
          // the loop keeps it on the assistant turn, echoed back within the run
          if (completion.reasoning) callbacks.onReasoning?.(completion.reasoning)
          for (const call of completion.toolCalls) {
            if (finished || !current()) return
            callbacks.onToolCall(call)
          }
          if (finished || !current()) return
          callbacks.onStopReason?.(completion.stopReason)
          finish()
        } catch (error) {
          if (finished) return
          const wait = error instanceof ProviderError ? error.wait : undefined
          if (controller.signal.aborted || !current()) cancel()
          else if (wait && wait <= MAX_WAIT_SECONDS && !spoke && waits++ < MAX_WAITS) {
            callbacks.onPhase?.({ kind: 'waiting', seconds: wait })
            const timer = setTimeout(() => void send(), wait * 1000)
            controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
          }
          // Only the client's own failures carry a kind; callback exceptions stay generic.
          else
            fail(
              error instanceof ProviderError && !consumerFailed
                ? problemMessage(error.problem, wait)
                : GENERIC_FAILURE,
            )
        }
      }
      void send()
      return { cancel }
    },
  }
}
