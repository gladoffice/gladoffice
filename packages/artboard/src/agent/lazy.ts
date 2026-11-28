// SPDX-License-Identifier: Apache-2.0
import type { AgentSurface } from '@gladoffice/platform'
import { lazyAgentSurface } from '@gladoffice/platform/lazy-agent-surface'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardSurfaceOptions } from './surface'

/**
 * The agent surface, loaded on first use (docs/spec/agent-editors.md): its tools,
 * validator and font manifest stay out of the editor's first chunk. The video ops and
 * their guide (agent/video-ops.ts) load only while a video document is open
 * (docs/spec/video.md, 6), the stage ops (agent/fly-through-ops.ts) while a deck, a video or a
 * website is.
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
  type StageOps = Pick<typeof import('./fly-through-ops'), 'registerStageOps' | 'dropStageOps'>
  let stageOps: Promise<StageOps> | undefined
  /** the stage ops while a deck, a video or a website is open (fly-through.md, 6) */
  const syncStageOps = () => {
    const kind = store.documentNow.kind
    const staged = kind === 'deck' || kind === 'video' || kind === 'site'
    if (!staged && !stageOps) return undefined
    stageOps ??= import('./fly-through-ops').then(
      ({ registerStageOps, dropStageOps }) => ({ registerStageOps, dropStageOps }),
      (err: unknown) => {
        stageOps = undefined
        throw err
      },
    )
    return stageOps.then((m) => (staged ? m.registerStageOps() : m.dropStageOps()))
  }
  return lazyAgentSurface(
    () => import('./surface').then((m) => m.createArtboardAgentSurface(options)),
    () => {
      const video = syncVideoOps()
      const stage = syncStageOps()
      return video || stage ? Promise.all([video, stage]) : undefined
    },
  )
}
