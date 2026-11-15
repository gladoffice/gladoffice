// SPDX-License-Identifier: Apache-2.0
import type { AgentSurface } from '@gladoffice/platform'
import { lazyAgentSurface } from '@gladoffice/platform/lazy-agent-surface'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardSurfaceOptions } from './surface'

/**
 * The agent surface, loaded on first use (docs/spec/agent-editors.md): its tools,
 * validator and font manifest stay out of the editor's first chunk. The video ops and
 * their guide (agent/video-ops.ts) load only while a video document is open
 * (docs/spec/video.md, 6).
 */
export function createLazyArtboardAgentSurface(
  options: ArtboardSurfaceOptions = {},
): AgentSurface & { dispose(): void } {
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
  return lazyAgentSurface(
    () => import('./surface').then((m) => m.createArtboardAgentSurface(options)),
    syncVideoOps,
  )
}
