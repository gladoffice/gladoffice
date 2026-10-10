// SPDX-License-Identifier: Apache-2.0
export interface AgentOutputDiscardRequest {
  type: 'agent-output-discard'
  sessionId: string
  requestId: string
  expectedGeneration: number
}
export interface AgentOutputDiscardResponse {
  type: 'agent-output-discarded'
  sessionId: string
  requestId: string
  outcome: 'discarded' | 'conflict' | 'indeterminate'
}
/** Runtime-local guard sees changes before their shell messages are delivered. */
export function createAgentOutputDiscard(options: {
  sessionId?: string
  dispose(): void
  send(message: AgentOutputDiscardResponse): void
}) {
  let generation = 0,
    disposed = false
  const replies = new Map<string, { expected: number; reply: AgentOutputDiscardResponse }>()
  return {
    changed() {
      generation++
    },
    dispose() {
      disposed = true
    },
    receive(value: unknown): boolean {
      if (
        !value ||
        typeof value !== 'object' ||
        (value as { type?: unknown }).type !== 'agent-output-discard'
      )
        return false
      const message = value as AgentOutputDiscardRequest
      if (
        !options.sessionId ||
        message.sessionId !== options.sessionId ||
        typeof message.requestId !== 'string' ||
        !message.requestId ||
        message.requestId.length > 256
      )
        return true
      const prior = replies.get(message.requestId)
      let outcome: AgentOutputDiscardResponse['outcome'] = 'conflict'
      if (prior && prior.expected === message.expectedGeneration) {
        options.send(prior.reply)
        return true
      }
      if (
        !prior &&
        !disposed &&
        replies.size < 128 &&
        Number.isSafeInteger(message.expectedGeneration) &&
        message.expectedGeneration === generation &&
        Object.keys(message).every((key) =>
          ['type', 'sessionId', 'requestId', 'expectedGeneration'].includes(key),
        )
      ) {
        disposed = true
        try {
          options.dispose()
          outcome = 'discarded'
        } catch {
          outcome = 'indeterminate'
        }
      }
      const reply: AgentOutputDiscardResponse = {
        type: 'agent-output-discarded',
        sessionId: options.sessionId,
        requestId: message.requestId,
        outcome,
      }
      if (!prior && replies.size < 128)
        replies.set(message.requestId, { expected: message.expectedGeneration, reply })
      options.send(reply)
      return true
    },
  }
}
