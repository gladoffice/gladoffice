// SPDX-License-Identifier: Apache-2.0
import type { AgentHostPort, AgentSurface, Reply } from '@gladoffice/platform'
import type { AudioController } from '../controller.svelte'
import type { createAudioAgentSurface } from './surface'

type Surface = ReturnType<typeof createAudioAgentSurface>

/**
 * The agent surface, loaded with the first agent call (docs/spec/audio.md, AI): its tools,
 * the op catalogue's guide and the inspection stay out of the editor's first open.
 */
export function createLazyAudioAgentSurface(
  controller: AudioController,
  readAttachment?: AgentHostPort['readAttachment'],
): AgentSurface & { dispose(): void } {
  let disposed = false
  let loading: Promise<Surface> | undefined
  const closed = { ok: false, code: 'disposed', message: 'The editor was closed.' } as const
  const load = () =>
    (loading ??= import('./surface').then(
      ({ createAudioAgentSurface }) => {
        const surface = createAudioAgentSurface(controller, readAttachment)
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
    <M extends keyof AgentSurface>(method: M) =>
    async (request: unknown, options?: unknown): Promise<Reply<never>> => {
      if (disposed) return closed
      const surface = await load()
      if (disposed) return closed
      const run = surface[method] as
        ((request: unknown, options?: unknown) => Promise<Reply<never>>) | undefined
      if (!run) return { ok: false, code: 'unsupported', message: `${method} is not supported.` }
      return run.call(surface, request, options)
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
