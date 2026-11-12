// SPDX-License-Identifier: Apache-2.0
import type { AgentSurface, Reply } from '@gladoffice/platform'
import type { createSvgAgentSurface, SvgSurfaceOptions } from './surface'

type Surface = ReturnType<typeof createSvgAgentSurface>
type Method = keyof AgentSurface

/**
 * The SVG agent surface, loaded when the dock first asks (docs/spec/svg-editor.md, AI): the
 * surface, the op catalog and the guide stay out of the editor's first chunk.
 */
export function createLazySvgAgentSurface(
  options: SvgSurfaceOptions,
): AgentSurface & { dispose(): void } {
  let disposed = false
  let loading: Promise<Surface> | undefined
  const closed = { ok: false, code: 'disposed', message: 'The editor was closed.' } as const
  const load = () =>
    (loading ??= import('./surface').then(
      ({ createSvgAgentSurface }) => {
        const surface = createSvgAgentSurface(options)
        if (disposed) surface.dispose()
        return surface
      },
      (error: unknown) => {
        // a failed load (offline, a new deploy) is tried again on the next use
        loading = undefined
        throw error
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
    verifyResponse: call('verifyResponse'),
    assess: call('assess'),
    dispose() {
      if (disposed) return
      disposed = true
      void loading?.then((surface) => surface.dispose())
    },
  }
}
