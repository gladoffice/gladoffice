// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import type {
  AgentProgress,
  AgentWriterHandle,
  AgentWriterPort,
  AgentWriterSpec,
} from '@gladoffice/platform'
import type { AiDocWriter, DocWriteResult, DraftLanding } from '@gladoffice/docs-core/ai/doc-writer'

export type DocsWriterView =
  | { readonly status: 'idle' }
  | { readonly status: 'writing'; readonly blocks: number }
  | {
      readonly status: 'partial'
      readonly blocks: number
      readonly reason: 'error' | 'stopped' | 'max_tokens'
    }
export interface DocsAgentWriter {
  readonly view: DocsWriterView
  /** Stop the stream only; partial output stays for Keep or Discard. */
  stop(): void
  decide(keep: boolean): Promise<boolean>
  /** Hard cancel (permission loss, closing): no Keep is offered. */
  cancel(): void
  /** `openDraft` comes from the surface that runs the call: this file is in Docs' first open. */
  forRun(run: WriterRun, openDraft: OpenDraft): AiDocWriter
  dispose(): void
}
export interface WriterRun {
  runId: string
  input: Record<string, unknown>
  /** The tool call's progress (blocks written), which keeps the call alive. */
  progress?(progress: AgentProgress): void
}
/** The live draft where the call's input puts it, or why it cannot go there (document-writing.ts). */
export type OpenDraft = (
  editor: Editor,
  input: Record<string, unknown>,
) => Pick<DraftLanding, 'update' | 'finish'> | { error: string }
/**
 * How often an open write reports that it is still working when the stream is quiet
 * or a Keep/Discard choice is open; well inside the RPC's 30-second deadline.
 */
const ALIVE_MS = 10_000
interface Active {
  abort: AbortController
  handle?: AgentWriterHandle
  writeId?: number
}
const IDLE: DocsWriterView = { status: 'idle' }

/**
 * Editor-side writer over the shell's credential-free port. It mirrors the
 * streamed fragment as a history-free live draft at the canonical position and
 * removes it before the guarded surface installs the prepared result.
 */
export function createDocsAgentWriter(options: {
  port: AgentWriterPort
  getEditor(): Editor
}): DocsAgentWriter {
  let view = $state.raw<DocsWriterView>(IDLE)
  let active: Active | undefined
  let disposed = false
  const failed = (error: string): DocWriteResult => ({ ok: false, error })
  const cancel = () => active?.abort.abort()
  return {
    get view() {
      return view
    },
    stop() {
      if (view.status === 'writing') active?.handle?.stop()
    },
    async decide(keep) {
      const write = active
      if (!write?.handle || view.status !== 'partial' || write.writeId === undefined) return false
      return write.handle.decide(write.writeId, keep)
    },
    cancel,
    forRun(run, openDraft) {
      return {
        async write(spec, onProgress, signal) {
          if (disposed) return failed('The writer was disposed.')
          if (active) return failed('A document write is already active.')
          if (signal?.aborted) return failed('The writer was canceled.')
          const draft = openDraft(options.getEditor(), run.input)
          if ('error' in draft) return failed(draft.error)
          const write: Active = { abort: new AbortController() }
          const settle = () => {
            draft.finish()
            if (active !== write) return
            active = undefined
            view = IDLE
          }
          const forward = () => write.abort.abort()
          signal?.addEventListener('abort', forward, { once: true })
          // Any hard cancellation removes the live draft at once.
          write.abort.signal.addEventListener('abort', settle, { once: true })
          active = write
          view = { status: 'writing', blocks: 0 }
          // The open write keeps its write_document call alive (docs/spec/agent-rpc.md, Long
          // calls); an open Keep/Discard choice waits on the user, which never counts toward
          // the call's cap, so waiting never throws away the text.
          const alive = () =>
            run.progress?.(
              view.status === 'partial'
                ? { done: view.blocks, waiting: true }
                : { done: view.status === 'idle' ? 0 : view.blocks },
            )
          const heartbeat = setInterval(alive, ALIVE_MS)
          const request: AgentWriterSpec = { plan: spec.plan }
          if (spec.title !== undefined) request.title = spec.title
          if (spec.context !== undefined) request.context = spec.context
          try {
            write.handle = options.port.write(
              { runId: run.runId, spec: request },
              (update) => {
                if (active !== write) return
                try {
                  onProgress(update.html)
                } catch {
                  /* The detached preparation cleans its own draft. */
                }
                draft.update(update.html)
                write.writeId = update.writeId
                view =
                  update.status === 'partial'
                    ? { status: 'partial', blocks: update.blocks, reason: update.reason }
                    : { status: 'writing', blocks: update.blocks }
                alive()
              },
              write.abort.signal,
            )
            return await write.handle.result
          } catch {
            return failed('Document writing is unavailable.')
          } finally {
            clearInterval(heartbeat)
            signal?.removeEventListener('abort', forward)
            settle()
          }
        },
      }
    },
    dispose() {
      disposed = true
      cancel()
    },
  }
}
