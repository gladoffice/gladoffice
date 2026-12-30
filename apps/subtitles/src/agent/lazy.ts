// SPDX-License-Identifier: Apache-2.0
import type { AgentSurface } from '@gladoffice/platform'
import { lazyAgentSurface } from '@gladoffice/platform/lazy-agent-surface'
import type { SubtitleController } from '../controller.svelte'

/** The agent surface with its op catalogue, loaded with the first agent call. */
export const createLazySubtitleAgentSurface = (
  controller: SubtitleController,
): AgentSurface & { dispose(): void } =>
  lazyAgentSurface(() => import('./surface').then((m) => m.createSubtitleAgentSurface(controller)))
