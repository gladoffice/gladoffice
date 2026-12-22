// SPDX-License-Identifier: Apache-2.0
import type { AgentSurface } from '@gladoffice/platform'
import { lazyAgentSurface } from '@gladoffice/platform/lazy-agent-surface'
import { resolveKind } from '../export/html/kind'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardSurfaceOptions } from './surface'

/**
 * The agent surface, loaded on first use (docs/spec/agent-editors.md): its tools,
 * validator and font manifest stay out of the editor's first chunk. The video ops and
 * their guide (agent/video-ops.ts) load only while a video document is open
 * (docs/spec/video.md, 6), the fly-through ops (agent/fly-through-ops.ts) while a deck, a video or a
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
  type FlyThroughOps = Pick<
    typeof import('./fly-through-ops'),
    'registerFlyThroughOps' | 'dropFlyThroughOps'
  >
  let flyThroughOps: Promise<FlyThroughOps> | undefined
  /** the fly-through ops while a deck, a video or a website is open (fly-through.md, 6) */
  const syncFlyThroughOps = () => {
    const supportsFlyThrough = ['deck', 'video', 'site'].includes(resolveKind(store.documentNow))
    if (!supportsFlyThrough && !flyThroughOps) return undefined
    flyThroughOps ??= import('./fly-through-ops').then(
      ({ registerFlyThroughOps, dropFlyThroughOps }) => ({
        registerFlyThroughOps,
        dropFlyThroughOps,
      }),
      (err: unknown) => {
        flyThroughOps = undefined
        throw err
      },
    )
    return flyThroughOps.then((m) =>
      supportsFlyThrough ? m.registerFlyThroughOps() : m.dropFlyThroughOps(),
    )
  }
  return lazyAgentSurface(
    () => import('./surface').then((m) => m.createArtboardAgentSurface(options)),
    () => {
      const video = syncVideoOps()
      const flyThrough = syncFlyThroughOps()
      return video || flyThrough ? Promise.all([video, flyThrough]) : undefined
    },
  )
}
