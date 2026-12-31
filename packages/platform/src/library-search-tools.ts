// SPDX-License-Identifier: Apache-2.0
/**
 * The definitions alone of the library searches the editor agents share
 * (docs/spec/agent-editors.md, Library pictures; Library pictures and SVG assets in Docs and
 * PDF): `picture_search` of the image library, `svg_asset_search` of the SVG assets and
 * `sound_search` of the built-in sounds. Data
 * only, so an editor's catalog can list them in its first open (the PDF editor's does) and
 * load the searches (`@gladoffice/image-editor/picture-search-tool`,
 * `@gladoffice/svg/asset-tools`) on the first call.
 */
import type { AgentToolCapability } from './agent'
import { PICTURE_TYPES } from './picture-mediums.mjs'

/** the kinds a picture search may widen to */
export const PICTURE_SEARCH_KINDS = [
  'picture',
  'texture',
  'pattern',
  'graphic',
  'decoration',
  'logo',
] as const

/** `then` names the op or tool that puts a hit in (Image's insertPicture, Docs' insert_picture…) */
export function pictureSearchTool(then: string): AgentToolCapability {
  return {
    tool: {
      name: 'picture_search',
      description: `Find pictures in the GladOffice image library by words in any language. Pictures are never generated: query words match subjects and styles; kinds widen the search to textures, patterns, graphics, decorations or logos. Each hit: name, subject, styles, aspect. Then ${then}.`,
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          kinds: { type: 'array', items: { type: 'string', enum: [...PICTURE_SEARCH_KINDS] } },
          // the Type filter's ids (packages/templates/IMAGES.md §12)
          type: { type: 'string', enum: [...PICTURE_TYPES] },
          limit: { type: 'integer', minimum: 1, maximum: 20, description: 'default 8' },
        },
        required: ['query'],
      },
    },
    effect: 'read',
  }
}

/** `sound_search` (docs/spec/sound-effects.md, Agents): run by music-core's `sfx-find` */
export const SOUND_SEARCH_TOOL: AgentToolCapability = {
  tool: {
    name: 'sound_search',
    description:
      "Find built-in sounds by words in any language or by category. Each hit: id (an op's sound), name, category, length, where its peak is (or a seamless loop), band.",
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 40, description: 'default 12' },
      },
      required: ['query'],
    },
  },
  effect: 'read',
}

/**
 * The styles of the four CC0 people sets (svg-asset-library.md, 4. Set styles), which a search
 * lists first (The AI and the people sets; owner decision, 2026-11-21)
 */
export const SVG_ASSET_SET_STYLES = [
  'humaaans',
  'open-peeps',
  'kenney-toon',
  'kenney-shape',
] as const

/** The SVG asset library's styles, in the picker's order (svg-asset-library.md, Styles) */
export const SVG_ASSET_STYLES = [
  'flat-cut',
  'mono-line',
  'rounded-cartoon',
  'shaded-game',
  'isometric',
  'hand-drawn',
  ...SVG_ASSET_SET_STYLES,
  'pixel',
] as const

/** The SVG asset library's categories, in the picker's order (svg-asset-library.md, Categories) */
export const SVG_ASSET_CATEGORIES = [
  'people',
  'animals',
  'objects',
  'vehicles',
  'buildings',
  'nature',
  'symbols',
  'tiles',
] as const

/** `svg_asset_search` (docs/spec/svg-editor.md, SVG assets, and AI) */
export const SVG_ASSET_SEARCH_TOOL: AgentToolCapability = {
  tool: {
    name: 'svg_asset_search',
    description:
      'Find GladOffice SVG assets (icons, illustrations, animated characters, loaders, badges, patterns, maps, a chart kit) whose names or tags match every query word, of one style or category if given. Each hit: id, name, tags, style, category, animated (moves in shows, videos and websites, still elsewhere), aspect. Then svg_asset_insert. For people, use the four new sets first (humaaans, open-peeps, kenney-toon, kenney-shape). Their hits come first. Old people sets are a fallback: use one only when no new set has a fitting character, profession or style AND the old one matches both; users still find them in the library.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 20, description: 'default 8' },
        style: { type: 'string', enum: [...SVG_ASSET_STYLES] },
        category: { type: 'string', enum: [...SVG_ASSET_CATEGORIES] },
      },
      required: ['query'],
    },
  },
  effect: 'read',
}
