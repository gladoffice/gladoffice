// SPDX-License-Identifier: Apache-2.0
import type { AgentTransport } from '@gladoffice/agent-core'
import type { AgentWriterResult, AgentWriterUpdate } from '@gladoffice/platform'
import type { Lang } from '@gladoffice/i18n'
import { createDocWriterController } from '@gladoffice/docs-core/ai/doc-writer-controller'
import { aiLangDirectiveFor } from '@gladoffice/docs-core/ai/lang-directive'
import { createAgentTransport } from '@gladoffice/ai-web/agent-transport'
import { getAgentAccess, onAgentAccessChange, type AgentAccess } from '@gladoffice/ai-web/settings'
import type { AgentSession } from '@gladoffice/ai-web/agent-session'
import { isWriterRequest, type AgentWriterEvent, type AgentWriterRequest } from './agent-writer-rpc'

export interface AgentWriterHostOptions {
  sessionId: string
  send(message: AgentWriterEvent): void
  /** The tab's shell-owned agent session; a write must belong to its running run. */
  session(): AgentSession | undefined
  /** The shell's live interface language, captured once per write. */
  getLang(): Lang
  access?(): AgentAccess
  onAccessChange?(listener: (access: AgentAccess) => void): () => void
  createTransport?(accessGeneration: number): AgentTransport
  /**
   * Liveness for the editor's pending write_document call: invoked at the start
   * and every `heartbeatMs` while a write is active, so its RPC acknowledgement
   * deadline does not expire during a long stream or an open Keep/Discard choice.
   */
  onActivity?(runId: string): void
  heartbeatMs?: number
  progressMs?: number
}
export interface AgentWriterHost {
  receive(message: unknown): boolean
  /** Hard cancel: New chat, Forget, deactivation or source invalidation. */
  abandon(): void
  dispose(): void
}
interface Active {
  requestId: string
  runId: string
  generation: number
  abort: AbortController
  pending?: AgentWriterUpdate
  timer?: ReturnType<typeof setTimeout>
  release(): void
}
/** The controller's own fixed messages; anything else becomes a generic failure. */
const SAFE_ERRORS = new Set([
  'The writer was disposed.',
  'A document write is already active.',
  'The writer was canceled.',
  'Document writing is unavailable.',
  'The writer was stopped before producing content.',
  'The writer produced no content.',
  'The user discarded the partial content.',
])
const sanitize = (result: { ok: boolean; html?: string; truncated?: boolean; error?: string }) => {
  const safe: AgentWriterResult = { ok: result.ok === true }
  if (safe.ok && typeof result.html === 'string') safe.html = result.html
  if (result.truncated === true) safe.truncated = true
  if (!safe.ok)
    safe.error = result.error && SAFE_ERRORS.has(result.error) ? result.error : 'Writing failed.'
  return safe
}

/**
 * Trusted shell owner of one tab's Docs writer. Provider configuration, keys and
 * raw diagnostics stay here; only bounded snapshots and fixed results are posted.
 */
export function createAgentWriterHost(options: AgentWriterHostOptions): AgentWriterHost {
  const access = options.access ?? getAgentAccess
  const transport =
    options.createTransport ??
    ((accessGeneration: number) => createAgentTransport({ accessGeneration }))
  let disposed = false
  let active: Active | undefined
  const post = (message: AgentWriterEvent) => {
    if (disposed) return
    try {
      options.send(message)
    } catch {
      /* The editor client settles its own pending work on channel loss. */
    }
  }
  const event = (requestId: string) => ({
    type: 'agent-writer-event' as const,
    sessionId: options.sessionId,
    requestId,
  })
  const flush = (write: Active) => {
    clearTimeout(write.timer)
    write.timer = undefined
    const update = write.pending
    write.pending = undefined
    if (update && active === write) post({ ...event(write.requestId), kind: 'update', update })
  }
  const controller = createDocWriterController({
    getTransport: () => (active && current(active) ? transport(active.generation) : undefined),
    getLanguageDirective: () => aiLangDirectiveFor(options.getLang()),
  })
  controller.subscribe((snapshot) => {
    const write = active
    if (!write || (snapshot.status !== 'writing' && snapshot.status !== 'partial')) return
    const { status, writeId, html, blocks } = snapshot
    write.pending =
      status === 'partial'
        ? { status, writeId, html, blocks, reason: snapshot.reason }
        : { status, writeId, html, blocks }
    if (status === 'partial') flush(write)
    else write.timer ??= setTimeout(() => flush(write), options.progressMs ?? 100)
  })
  function current(write: Active): boolean {
    const now = access()
    const snapshot = options.session()?.snapshot
    return (
      active === write &&
      !disposed &&
      now.available &&
      now.generation === write.generation &&
      snapshot?.status === 'running' &&
      snapshot.runId === write.runId
    )
  }
  const finish = (write: Active) => {
    if (active !== write) return
    active = undefined
    clearTimeout(write.timer)
    write.pending = undefined
    write.release()
  }
  const cancel = (write: Active | undefined) => {
    if (!write) return
    finish(write)
    // Invalidation is synchronous: the open decision settles as discard.
    write.abort.abort()
  }
  const releaseAccess = (options.onAccessChange ?? onAgentAccessChange)((next) => {
    if (active && (!next.available || next.generation !== active.generation)) cancel(active)
  })
  async function start(request: Extract<AgentWriterRequest, { action: 'write' }>) {
    const reply = (result: AgentWriterResult) =>
      post({ ...event(request.requestId), kind: 'result', result })
    if (active) return reply({ ok: false, error: 'A document write is already active.' })
    const session = options.session()
    const snapshot = session?.snapshot
    const now = access()
    if (
      !session ||
      snapshot?.status !== 'running' ||
      snapshot.runId !== request.runId ||
      !now.available
    )
      return reply({ ok: false, error: 'Document writing is unavailable.' })
    let unsubscribe = () => {}
    const beat = () => {
      try {
        options.onActivity?.(request.runId)
      } catch {
        /* Liveness is best effort; the RPC deadline remains authoritative. */
      }
    }
    const heartbeat = setInterval(beat, options.heartbeatMs ?? 10_000)
    const write: Active = {
      requestId: request.requestId,
      runId: request.runId,
      generation: now.generation,
      abort: new AbortController(),
      release: () => {
        clearInterval(heartbeat)
        unsubscribe()
      },
    }
    active = write
    beat()
    // Stopping, finishing or replacing the shared run is terminal for its write.
    const stopWatching = session.subscribe((state) => {
      if (state.status !== 'running' || state.runId !== write.runId) cancel(write)
    })
    unsubscribe = stopWatching
    if (active !== write) stopWatching()
    let result: AgentWriterResult
    try {
      result = await controller.write(
        { ...request.spec, instruction: '' },
        () => {},
        write.abort.signal,
      )
    } catch {
      result = { ok: false }
    }
    const canceled = active !== write
    finish(write)
    reply(canceled ? { ok: false, error: 'The writer was canceled.' } : sanitize(result))
  }
  return {
    receive(message) {
      if (
        !message ||
        typeof message !== 'object' ||
        (message as { type?: unknown }).type !== 'agent-writer-request'
      )
        return false
      if (disposed || (message as { sessionId?: unknown }).sessionId !== options.sessionId)
        return true
      if (!isWriterRequest(message)) {
        const requestId = (message as { requestId?: unknown }).requestId
        if ((message as { action?: unknown }).action === 'write' && typeof requestId === 'string')
          if (requestId.length > 0 && requestId.length <= 256)
            post({
              ...event(requestId),
              kind: 'result',
              result: { ok: false, error: 'Document writing is unavailable.' },
            })
        return true
      }
      const write = active?.requestId === message.requestId ? active : undefined
      if (message.action === 'write') void start(message)
      else if (message.action === 'stop') {
        if (write) controller.stop()
      } else if (message.action === 'cancel') cancel(write)
      else
        post({
          ...event(message.requestId),
          kind: 'decided',
          writeId: message.writeId,
          accepted: !!write && controller.decidePartial(message.writeId, message.keep),
        })
      return true
    },
    abandon() {
      cancel(active)
      controller.abandon()
    },
    dispose() {
      if (disposed) return
      cancel(active)
      disposed = true
      releaseAccess()
      controller.dispose()
    },
  }
}
