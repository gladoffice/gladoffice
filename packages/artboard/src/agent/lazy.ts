// SPDX-License-Identifier: Apache-2.0
import type { AgentAccess, AgentSurface, Reply } from '@gladoffice/platform'
import type { createArtboardAgentSurface } from './surface'

type Surface = ReturnType<typeof createArtboardAgentSurface>
type Method = Exclude<keyof AgentSurface, 'setAccess'>

/**
 * The agent surface, loaded on first use (docs/spec/agent-editors.md): its tools,
 * validator and font manifest stay out of the editor's first chunk. Until a provider is
 * available, access changes are answered here without loading anything.
 */
export function createLazyArtboardAgentSurface(sessionId: string): AgentSurface & {
  dispose(): void
} {
  let disposed = false
  let access: AgentAccess = { generation: 0, available: false }
  let loading: Promise<Surface> | undefined
  const closed = { ok: false, code: 'disposed', message: 'The editor was closed.' } as const
  const load = () =>
    (loading ??= import('./surface').then(async ({ createArtboardAgentSurface }) => {
      const surface = createArtboardAgentSurface({ sessionId })
      if (disposed) surface.dispose()
      else await surface.setAccess(access)
      return surface
    }))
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
    queryRun: call('queryRun'),
    undo: call('undo'),
    reconcileUndo: call('reconcileUndo'),
    verifyResponse: call('verifyResponse'),
    async setAccess(next) {
      if (disposed) return closed
      access = next
      if (!loading && !next.available) return { ok: true, value: [] }
      return (await load()).setAccess(next)
    },
    dispose() {
      if (disposed) return
      disposed = true
      void loading?.then((surface) => surface.dispose())
    },
  }
}
