// SPDX-License-Identifier: Apache-2.0
import type { AgentHostPort, AgentSurface } from '@gladoffice/platform'
import { lazyAgentSurface } from '@gladoffice/platform/lazy-agent-surface'
import type { AudioController } from '../controller.svelte'

/**
 * The agent surface, loaded with the first agent call (docs/spec/audio.md, AI): its tools,
 * the op catalogue's guide and the inspection stay out of the editor's first open.
 */
export function createLazyAudioAgentSurface(
  controller: AudioController,
  readAttachment?: AgentHostPort['readAttachment'],
): AgentSurface & { dispose(): void } {
  return lazyAgentSurface(() =>
    import('./surface').then((m) => m.createAudioAgentSurface(controller, readAttachment)),
  )
}
