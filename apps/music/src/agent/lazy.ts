// SPDX-License-Identifier: Apache-2.0
import type { AgentHostPort, AgentSurface } from '@gladoffice/platform'
import { lazyAgentSurface } from '@gladoffice/platform/lazy-agent-surface'
import type { MusicController } from '../controller.svelte'
import type { MusicStrings } from '../strings'
import type { MeasureSound } from './surface'

/** The music agent surface as the editor holds it before the first agent call. */
export interface LazyMusicAgentSurface extends AgentSurface {
  dispose(): void
}

/**
 * The agent surface, loaded with the first agent call (docs/spec/music/editor.md, Agent
 * surface): its tools, the op catalogue's guide and the score text stay out of the editor's
 * first open (quality.md, First-open time). A failed load is tried again on the next call.
 * The dock's Send reads the selection as it is then: `inspect` without a `selectionId`.
 */
export function createLazyMusicAgentSurface(
  controller: MusicController,
  strings: () => MusicStrings,
  readAttachment?: AgentHostPort['readAttachment'],
  measure?: MeasureSound,
): LazyMusicAgentSurface {
  return lazyAgentSurface(() =>
    import('./surface').then((m) =>
      m.createMusicAgentSurface(controller, strings, readAttachment, measure),
    ),
  )
}
