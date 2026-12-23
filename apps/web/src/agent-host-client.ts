// SPDX-License-Identifier: Apache-2.0
// The editor frame's end of the agent host channel: apart from agent-host-rpc.ts, whose server
// the shell runs, so that the shell's initial JavaScript does not hold it.
import type { AgentAttachmentFile, AgentHostPort, Reply } from '@gladoffice/platform'
import {
  attachmentReply,
  attachmentRequest,
  failure,
  launch,
  type AgentHostLaunch,
  type AgentHostRequest,
} from './agent-host-rpc'
import { record, id } from './rpc-shapes'

/** The editor side: an `AgentHostPort` that posts to the shell. */
export function createAgentHostClient(options: {
  sessionId: string
  send(message: AgentHostRequest | AgentHostLaunch): void
  timeoutMs?: number
}) {
  let disposed = false
  let sequence = 0
  const pending = new Map<
    string,
    { finish(reply: Reply<AgentAttachmentFile>): void; timer: ReturnType<typeof setTimeout> }
  >()
  const settle = (requestId: string, reply: Reply<AgentAttachmentFile>) => {
    const entry = pending.get(requestId)
    if (!entry) return
    pending.delete(requestId)
    clearTimeout(entry.timer)
    entry.finish(reply)
  }
  const host: AgentHostPort = {
    requestAgent(value) {
      if (!disposed && launch(value) && value.sessionId === options.sessionId)
        options.send({
          type: 'agent-host-launch',
          sessionId: options.sessionId,
          request: structuredClone(value),
        })
    },
    readAttachment(args) {
      if (disposed) return Promise.resolve(failure('disposed', 'The editor was closed.'))
      if (!attachmentRequest(args))
        return Promise.resolve(failure('invalid', 'Invalid attachment request.'))
      const requestId = `${options.sessionId}:attachment:${++sequence}`
      return new Promise((finish) => {
        pending.set(requestId, {
          finish,
          timer: setTimeout(
            () => settle(requestId, failure('timeout', 'The shell did not respond.')),
            options.timeoutMs ?? 30_000,
          ),
        })
        try {
          options.send({
            type: 'agent-host-request',
            sessionId: options.sessionId,
            requestId,
            args: structuredClone(args),
          })
        } catch {
          settle(requestId, failure('disposed', 'The editor was closed.'))
        }
      })
    },
  }
  return {
    host,
    receive(value: unknown): boolean {
      if (!record(value) || value.type !== 'agent-host-response') return false
      if (value.sessionId !== options.sessionId || !id(value.requestId)) return true
      settle(
        value.requestId,
        attachmentReply(value.reply) ? value.reply : failure('invalid', 'Invalid shell reply.'),
      )
      return true
    },
    dispose() {
      disposed = true
      for (const requestId of [...pending.keys()])
        settle(requestId, failure('disposed', 'The editor was closed.'))
    },
  }
}
