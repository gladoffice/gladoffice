// SPDX-License-Identifier: Apache-2.0
import { streamText, type AgentTransport, type StreamTextOutcome } from '@gladoffice/agent-core'
import {
  buildDocWriterRequest,
  countFragmentBlocks,
  DOC_MAX_CHARS,
  extractFragment,
  type AiDocWriter,
  type DocWriteResult,
} from './doc-writer-request'

type PartialReason = Extract<StreamTextOutcome, { status: 'partial' }>['reason']
type Progress = { readonly writeId: number; readonly html: string; readonly blocks: number }

/** Content is private to this session. Provider diagnostics/configuration are never included. */
export type DocWriterSnapshot =
  | { readonly status: 'idle' | 'disposed' }
  | (Progress & { readonly status: 'writing' })
  | (Progress & { readonly status: 'partial'; readonly reason: PartialReason })

export interface DocWriterControllerOptions {
  /** Trusted host only: called on explicit write, never on construction or inspection. */
  getTransport(): AgentTransport | undefined
  /** Captured once with the transport; a later language change affects the next write. */
  getLanguageDirective?(): string
}

export interface DocWriterController extends AiDocWriter {
  readonly snapshot: DocWriterSnapshot
  subscribe(listener: (snapshot: DocWriterSnapshot) => void): () => void
  /** Stop the stream while retaining authority to Keep its partial output. */
  stop(): boolean
  decidePartial(writeId: number, keep: boolean): boolean
  /** New chat, Forget or authority invalidation: discard and permit a later fresh write. */
  abandon(): void
  /** Permanently reject new work and discard anything pending. */
  dispose(): void
}

interface Write {
  id: number
  controller: AbortController
  invalidated: boolean
  decision?: (keep: boolean) => void
  removeAbort(): void
}

/**
 * Framework-free writer, structurally compatible with the canonical Docs tool.
 * It prepares content only; the editor adapter still owns permission and revision
 * checks, draft rendering and the final undoable edit. Never pass its transport
 * or provider configuration through editor RPC.
 */
export function createDocWriterController(
  options: DocWriterControllerOptions,
): DocWriterController {
  let snapshot: DocWriterSnapshot = Object.freeze({ status: 'idle' })
  let active: Write | undefined
  let disposed = false
  let sequence = 0
  let generation = 0
  const listeners = new Set<(snapshot: DocWriterSnapshot) => void>()
  const failed = (error: string): DocWriteResult => ({ ok: false, error })
  const notify = (listener: (state: DocWriterSnapshot) => void, value: DocWriterSnapshot) => {
    try {
      listener(value)
    } catch {
      // A broken view must not prevent cancellation, settlement or other listeners.
    }
  }
  const publish = (value: DocWriterSnapshot) => {
    snapshot = Object.freeze(value)
    for (const listener of [...listeners]) {
      // An earlier subscriber may synchronously abandon/dispose or start a new write.
      if (snapshot !== value) break
      if (listeners.has(listener)) notify(listener, value)
    }
  }
  const current = (write: Write) => active === write && !write.invalidated && !disposed
  const invalidate = (write: Write) => {
    if (active !== write || write.invalidated) return
    write.invalidated = true
    active = undefined
    write.removeAbort()
    write.decision?.(false)
    write.decision = undefined
    write.controller.abort()
    if (!active) publish({ status: disposed ? 'disposed' : 'idle' })
  }

  return {
    get snapshot() {
      return snapshot
    },
    subscribe(listener) {
      if (!disposed) listeners.add(listener)
      notify(listener, snapshot)
      return () => listeners.delete(listener)
    },
    async write(spec, onProgress, signal) {
      if (disposed) return failed('The writer was disposed.')
      if (active) return failed('A document write is already active.')
      if (signal?.aborted) return failed('The writer was canceled.')

      const epoch = generation
      const write: Write = {
        id: ++sequence,
        controller: new AbortController(),
        invalidated: false,
        removeAbort: () => signal?.removeEventListener('abort', onAbort),
      }
      const onAbort = () => invalidate(write)
      active = write
      signal?.addEventListener('abort', onAbort, { once: true })
      const perform = async (): Promise<DocWriteResult> => {
        let transport: AgentTransport | undefined
        let request: ReturnType<typeof buildDocWriterRequest>
        try {
          transport = options.getTransport()
          request = buildDocWriterRequest(spec, options.getLanguageDirective?.() ?? '')
        } catch {
          return failed('Document writing is unavailable.')
        }
        if (!current(write)) return failed('The writer was canceled.')
        if (!transport) return failed('Document writing is unavailable.')
        publish({ status: 'writing', writeId: write.id, html: '', blocks: 0 })
        const attempt = async (): Promise<StreamTextOutcome> => {
          if (!current(write)) return { status: 'empty', error: 'canceled' }
          try {
            return await streamText({
              // Guard cancellation callbacks from misbehaving host transports.
              transport: {
                stream(input, callbacks) {
                  const handle = transport.stream(input, callbacks)
                  return {
                    cancel() {
                      try {
                        handle.cancel()
                      } catch {
                        // streamText already settled; transport failure cannot revive it.
                      }
                    },
                  }
                },
              },
              ...request,
              signal: write.controller.signal,
              maxChars: DOC_MAX_CHARS,
              extract: (raw) => ({ text: extractFragment(raw.slice(0, DOC_MAX_CHARS)) }),
              onProgress(html) {
                if (!current(write)) return
                try {
                  onProgress(html)
                } catch {
                  // The canonical tool cleans its draft in finally even if a view failed.
                }
                if (current(write))
                  publish({
                    status: 'writing',
                    writeId: write.id,
                    html,
                    blocks: countFragmentBlocks(html),
                  })
              },
            })
          } catch {
            // Startup can throw before a handle exists. Never forward raw diagnostics.
            return { status: 'empty', error: 'request failed' }
          }
        }
        let outcome = await attempt()
        if (current(write) && outcome.status === 'empty' && !write.controller.signal.aborted)
          outcome = await attempt()
        if (!current(write)) return failed('The writer was canceled.')
        if (outcome.status === 'complete') return { ok: true, html: outcome.text }
        if (outcome.status === 'empty')
          return failed(
            write.controller.signal.aborted
              ? 'The writer was stopped before producing content.'
              : 'The writer produced no content.',
          )
        const partial = outcome
        const keep = await new Promise<boolean>((resolve) => {
          write.decision = resolve
          publish({
            status: 'partial',
            writeId: write.id,
            html: partial.text,
            blocks: countFragmentBlocks(partial.text),
            reason: partial.reason,
          })
        })
        if (!current(write)) return failed('The writer was canceled.')
        return keep
          ? { ok: true, html: partial.text, truncated: true }
          : failed('The user discarded the partial content.')
      }
      let result: DocWriteResult
      try {
        result = await perform()
      } finally {
        write.removeAbort()
        if (active === write) {
          active = undefined
          publish({ status: disposed ? 'disposed' : 'idle' })
        }
      }
      // Completion observers may synchronously revoke authority before settlement.
      return write.invalidated || epoch !== generation || disposed || signal?.aborted
        ? failed('The writer was canceled.')
        : result
    },
    stop() {
      if (!active || snapshot.status !== 'writing' || active.controller.signal.aborted) return false
      active.controller.abort()
      return true
    },
    decidePartial(writeId, keep) {
      if (snapshot.status !== 'partial' || active?.id !== writeId || !active.decision) return false
      const resolve = active.decision
      active.decision = undefined
      resolve(keep)
      return true
    },
    abandon() {
      generation++
      if (active) invalidate(active)
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (active) invalidate(active)
      else publish({ status: 'disposed' })
      listeners.clear()
    },
  }
}
