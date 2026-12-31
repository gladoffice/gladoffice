// SPDX-License-Identifier: Apache-2.0
/**
 * The `render` tool's catalog entry (docs/spec/agent-editors.md, Render), apart from the
 * drawing helpers of `./agent-render`, which re-exports it: an editor that lists the tool in
 * its first open (Docs) leaves the rulers and the picture encoding to the first render.
 * Imported as `@gladoffice/platform/agent-render-tool`.
 */
import type { AgentToolCapability } from './agent'

export const RENDER_TOOL = 'render'
/** The default long side in pixels: the largest Anthropic keeps without downscaling. */
export const RENDER_LONG_SIDE = 1568
export const MIN_SCALE = 0.25
export const MAX_SCALE = 2

export const RENDER_SCALE_SCHEMA = {
  type: 'number',
  minimum: MIN_SCALE,
  maximum: MAX_SCALE,
  description: `Size against the default (long side ${RENDER_LONG_SIDE} px), 1: less for an overview, more only for small detail.`,
} as const

/** The ruler switches of a render that draws none unless asked (`lead`: what they measure). */
export const rulersOnRequest = (lead: string) => ({
  rulers: { type: 'boolean', description: `${lead}, default false` },
  grid: { type: 'boolean', description: 'with rulers: faint lines at their labels' },
})

/** The `render` catalog entry: a read tool, so it stays on read-only documents. */
export function renderTool(
  description: string,
  properties: Record<string, unknown>,
): AgentToolCapability {
  return {
    tool: {
      name: RENDER_TOOL,
      description: `${description} Returns pictures to check layout, overflow, overlap, colors and what the user sees.`,
      inputSchema: {
        type: 'object',
        properties: { ...properties, scale: RENDER_SCALE_SCHEMA },
        additionalProperties: false,
      },
    },
    effect: 'read',
  }
}
