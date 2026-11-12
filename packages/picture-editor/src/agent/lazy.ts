// SPDX-License-Identifier: Apache-2.0
import type { AgentSurface, Reply } from '@gladoffice/platform'
import type { createPictureAgentSurface, PictureAgentHost } from './surface'

type Surface = ReturnType<typeof createPictureAgentSurface>
type Method = keyof AgentSurface

/**
 * The Picture tab's agent surface, loaded on first use (docs/spec/picture-editor.md, AI): its
 * ops, catalogue and guide stay out of the editor's first open.
 */
export function createLazyPictureAgentSurface(host: PictureAgentHost): AgentSurface & { dispose(): void } {
  let disposed = false
  let loading: Promise<Surface> | undefined
  const closed = { ok: false, code: 'disposed', message: 'The editor was closed.' } as const
  const load = () =>
    (loading ??= import('./surface').then(
      ({ createPictureAgentSurface }) => {
        const surface = createPictureAgentSurface(host)
        if (disposed) surface.dispose()
        return surface
      },
      (err: unknown) => {
        // a failed load (offline, a new deploy) is tried again on the next use
        loading = undefined
        throw err
      },
    ))
  const call =
    <M extends Method>(method: M) =>
    async (request: Parameters<NonNullable<AgentSurface[M]>>[0]): Promise<Reply<never>> => {
      if (disposed) return closed
      const surface = await load()
      const run = surface[method] as ((request: unknown) => Promise<Reply<never>>) | undefined
      if (disposed) return closed
      if (!run) return { ok: false, code: 'unsupported', message: `${method} is not supported.` }
      return run.call(surface, request)
    }
  return {
    inspect: call('inspect'),
    beginRun: call('beginRun'),
    execute: call('execute'),
    endRun: call('endRun'),
    undoRun: call('undoRun'),
    // without it the dock cannot tell an ordinary edit from a destructive one and asks before each
    assess: call('assess'),
    dispose() {
      if (disposed) return
      disposed = true
      void loading?.then((surface) => surface.dispose())
    },
  }
}
