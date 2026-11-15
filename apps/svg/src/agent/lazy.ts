// SPDX-License-Identifier: Apache-2.0
import type { AgentSurface } from '@gladoffice/platform'
import { lazyAgentSurface } from '@gladoffice/platform/lazy-agent-surface'
import type { SvgSurfaceOptions } from './surface'

/**
 * The SVG agent surface, loaded when the dock first asks (docs/spec/svg-editor.md, AI): the
 * surface, the op catalog and the guide stay out of the editor's first chunk.
 */
export function createLazySvgAgentSurface(
  options: SvgSurfaceOptions,
): AgentSurface & { dispose(): void } {
  return lazyAgentSurface(() => import('./surface').then((m) => m.createSvgAgentSurface(options)))
}
