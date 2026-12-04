// SPDX-License-Identifier: Apache-2.0
/**
 * `svg_asset_search`'s definition alone (docs/spec/svg-editor.md, SVG assets, and AI): no
 * code of the search, so an editor's catalog can list it in its first open and load the
 * search (`svg-asset-tools.ts`) on the first call.
 */
import type { AgentToolCapability } from '@gladoffice/platform'

export const SVG_ASSET_SEARCH_TOOL: AgentToolCapability = {
  tool: {
    name: 'svg_asset_search',
    description:
      'Find GladOffice SVG assets (icons, illustrations, animated characters, loaders, badges, patterns, maps, a chart kit) whose names or tags match every query word. Each hit: id, name, tags, style, animated (moves in shows, videos and websites, still elsewhere), aspect. Then svg_asset_insert. For people, use the four new sets first (humaaans, open-peeps, kenney-toon, kenney-shape). Their hits come first. Old people sets are a fallback: use one only when no new set has a fitting character, profession or style AND the old one matches both; users still find them in the library.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 20, description: 'default 8' },
      },
      required: ['query'],
    },
  },
  effect: 'read',
}
