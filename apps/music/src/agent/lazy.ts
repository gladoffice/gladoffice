// SPDX-License-Identifier: Apache-2.0
import type { AgentHostPort, AgentSurface } from '@gladoffice/platform'
import { lazyAgentSurface } from '@gladoffice/platform/lazy-agent-surface'
import type { Address, MusicController } from '../controller.svelte'
import type { MusicStrings } from '../strings'

/** The music agent surface as the editor holds it before the first agent call. */
export interface LazyMusicAgentSurface extends AgentSurface {
  /**
   * The selection as it is now, frozen for the composer once the surface has loaded: its ID,
   * or null when nothing is selected or the surface could not load (the composer then opens
   * without a selection).
   */
  captureSelection(): Promise<string | null>
  dispose(): void
}

/**
 * The agent surface, loaded with the first agent call or the AI button's first press
 * (docs/spec/music.md, AI): its tools, the op catalogue's guide and the score text stay out
 * of the editor's first open (quality.md, First-open time). A failed load is tried again on
 * the next use.
 */
export function createLazyMusicAgentSurface(
  controller: MusicController,
  strings: () => MusicStrings,
  readAttachment?: AgentHostPort['readAttachment'],
): LazyMusicAgentSurface {
  type Made = ReturnType<typeof import('./surface').createMusicAgentSurface>
  let made: Promise<Made> | undefined
  let disposed = false
  const load = (): Promise<Made> =>
    (made ??= import('./surface')
      .then((m) => m.createMusicAgentSurface(controller, strings, readAttachment))
      .catch((error: unknown) => {
        made = undefined
        throw error
      }))
  const surface = lazyAgentSurface(load)
  return {
    ...surface,
    async captureSelection() {
      // the selection of the press, not of the moment the surface lands
      const selected: Address[] = controller.selected()
      try {
        const hosted = await load()
        return disposed ? null : hosted.captureSelection(selected.length ? selected : null)
      } catch {
        return null
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      surface.dispose()
      // a surface the button loaded but no agent call took is disposed here
      void made?.then((hosted) => hosted.dispose()).catch(() => undefined)
    },
  }
}
