// SPDX-License-Identifier: Apache-2.0
import type { AgentSurface, Reply } from '@gladoffice/platform'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardSurfaceOptions, createArtboardAgentSurface } from './surface'

type Surface = ReturnType<typeof createArtboardAgentSurface>
type Method = keyof AgentSurface

/**
 * The agent surface, loaded on first use (docs/spec/agent-editors.md): its tools,
 * validator and font manifest stay out of the editor's first chunk. The video ops and
 * their guide (agent/video-ops.ts) load only while a video document is open
 * (docs/spec/video.md, 6).
 */
export function createLazyArtboardAgentSurface(
  options: ArtboardSurfaceOptions = {},
): AgentSurface & { dispose(): void } {
  let disposed = false
  let loading: Promise<Surface> | undefined
  const closed = { ok: false, code: 'disposed', message: 'The editor was closed.' } as const
  const store = options.store ?? editor
  type VideoOps = Pick<typeof import('./video-ops'), 'registerVideoOps' | 'dropVideoOps'>
  let videoOps: Promise<VideoOps> | undefined
  /** the video ops in the catalog while a video is open, out of it for another kind */
  const syncVideoOps = () => {
    const video = store.documentNow.kind === 'video'
    if (!video && !videoOps) return undefined
    videoOps ??= import('./video-ops').then(
      ({ registerVideoOps, dropVideoOps }) => ({ registerVideoOps, dropVideoOps }),
      (err: unknown) => {
        videoOps = undefined
        throw err
      },
    )
    return videoOps.then((m) => (video ? m.registerVideoOps() : m.dropVideoOps()))
  }
  const load = () =>
    (loading ??= import('./surface').then(
      ({ createArtboardAgentSurface }) => {
        const surface = createArtboardAgentSurface(options)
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
      const [surface] = await Promise.all([load(), syncVideoOps()])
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
