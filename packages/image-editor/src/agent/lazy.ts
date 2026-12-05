// SPDX-License-Identifier: Apache-2.0
import type { AgentSurface } from '@gladoffice/platform'
import { lazyAgentSurface } from '@gladoffice/platform/lazy-agent-surface'
import type { PictureAgentHost } from './surface'

/**
 * The Image tab's agent surface, loaded on first use (docs/spec/image-editor.md, AI): its
 * ops, catalogue and guide stay out of the editor's first open, and so does the list of their
 * files (src/agent/open.ts).
 */
export function createLazyPictureAgentSurface(
  host: PictureAgentHost,
  enqueue?: <T>(command: () => Promise<T>, signal?: AbortSignal, readOnly?: boolean) => Promise<T>,
): AgentSurface & { dispose(): void } {
  const surface = lazyAgentSurface(() =>
    import('./open').then((m) => m.openPictureAgentSurface(host)),
  )
  if (!enqueue) return surface
  // Reserve the editor turn at the public call, before even the lazy agent import.
  // Stop can decline a waiting call immediately. Once started, the agent owns cancellation
  // and its reply includes the completed rollback.
  // the runs begun and not ended: taken at the call, so an endRun made while the surface loads
  // ends a run for good, and a second run the surface refuses leaves the first one running
  const activeRuns = new Set<string>()
  let disposed = false
  const waiting = new Map<AbortController, string>()
  return {
    ...surface,
    async beginRun(request) {
      const running = activeRuns.has(request.runId)
      activeRuns.add(request.runId)
      // a refused run, or one whose surface failed to load, is not kept
      const result = await surface.beginRun(request).catch((error: unknown) => {
        if (!running) activeRuns.delete(request.runId)
        throw error
      })
      if (!result.ok && !running) activeRuns.delete(request.runId)
      return result
    },
    inspect: (request) => enqueue(() => surface.inspect(request), undefined, true),
    execute(request, options) {
      if (disposed) return surface.execute(request, options)
      if (!activeRuns.has(request.runId))
        return Promise.resolve({ ok: false, code: 'stale', message: 'The run has ended.' })
      // a picture search or the guide reads no document: no turn, so drawing and Save go on
      if (request.call.name === 'picture_search' || request.call.name === 'guide')
        return surface.execute(request, options)
      const stop = new AbortController()
      waiting.set(stop, request.runId)
      const stopped = { ok: false, code: 'stale', message: 'The run was stopped.' } as const
      const result = enqueue(
        async () => {
          waiting.delete(stop)
          return surface.execute(request, options)
        },
        stop.signal,
        request.call.name !== 'image_apply',
      )
      return result.catch((error: unknown) => {
        waiting.delete(stop)
        if (stop.signal.aborted) return stopped
        throw error
      })
    },
    endRun(request) {
      activeRuns.delete(request.runId)
      for (const [stop, id] of waiting) {
        if (request.runId === id) {
          stop.abort()
          waiting.delete(stop)
        }
      }
      return surface.endRun(request)
    },
    undoRun: (request) => enqueue(() => surface.undoRun(request), undefined, true),
    dispose() {
      disposed = true
      for (const stop of waiting.keys()) stop.abort()
      waiting.clear()
      surface.dispose()
    },
  }
}
