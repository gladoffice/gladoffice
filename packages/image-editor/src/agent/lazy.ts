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
  const waiting = new Map<AbortController, string>()
  return {
    ...surface,
    execute(request, options) {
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
      for (const [stop, id] of waiting) {
        if (request.runId === id) {
          stop.abort()
          waiting.delete(stop)
        }
      }
      return surface.endRun(request)
    },
    undoRun: (request) => enqueue(() => surface.undoRun(request)),
    dispose() {
      for (const stop of waiting.keys()) stop.abort()
      waiting.clear()
      surface.dispose()
    },
  }
}
