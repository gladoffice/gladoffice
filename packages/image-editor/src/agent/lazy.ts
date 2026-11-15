// SPDX-License-Identifier: Apache-2.0
import type { AgentSurface } from '@gladoffice/platform'
import { lazyAgentSurface } from '@gladoffice/platform/lazy-agent-surface'
import type { PictureAgentHost } from './surface'

/**
 * The Picture tab's agent surface, loaded on first use (docs/spec/image-editor.md, AI): its
 * ops, catalogue and guide stay out of the editor's first open.
 */
export function createLazyPictureAgentSurface(
  host: PictureAgentHost,
): AgentSurface & { dispose(): void } {
  return lazyAgentSurface(() => import('./surface').then((m) => m.createPictureAgentSurface(host)))
}
