// SPDX-License-Identifier: Apache-2.0
/**
 * The AI's SVG asset tools (docs/spec/svg-editor.md, SVG assets, and AI): `svg_asset_search`
 * and `svg_asset_insert`, one definition and one search for the design agent and the SVG
 * Vector agent. Each agent passes the samples module it reaches (the design agent through
 * its host capability, the SVG editor its own) and places the found asset its own way.
 */
import type { AgentToolCapability } from '@gladoffice/platform'
import { queryPositions } from '@gladoffice/platform/search-lexicon'
import type { SvgAsset, SvgSamplesModule } from '../host/capabilities'

type AssetSearch = Pick<SvgSamplesModule, 'loadSvgAssets' | 'searchSvgAssets' | 'prepareSvgNames'>

/**
 * Whether an asset list is whole: `loadSvgAssets` answers with the samples alone when the
 * library cannot be fetched, and with English names when the language's names cannot; such
 * a list is used once and never kept, so the next search tries again.
 */
export const wholeAssetList = (list: readonly SvgAsset[], lang: string): boolean =>
  list.some((asset) => asset.library) &&
  (lang === 'en' || list.some((asset) => asset.english !== undefined))

/**
 * each samples module's whole asset list per language, loaded once a session: the search's
 * names index keys on the list, so a fresh list each call would build it again
 */
const lists = new WeakMap<object, Map<string, Promise<SvgAsset[]>>>()
function assetsOf(samples: Pick<SvgSamplesModule, 'loadSvgAssets'>, lang: string) {
  let byLang = lists.get(samples)
  if (!byLang) lists.set(samples, (byLang = new Map()))
  let list = byLang.get(lang)
  if (!list) {
    list = samples.loadSvgAssets(lang)
    byLang.set(lang, list)
    list.then(
      (loaded) => wholeAssetList(loaded, lang) || byLang.delete(lang),
      () => byLang.delete(lang),
    )
  }
  return list
}

/** One search hit as the model sees it */
export interface SvgAssetHit {
  id: string
  name: string
  tags: string[]
  style: string | undefined
  animated: boolean
  aspect: number
}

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

/** `svg_asset_insert`: `asset` (an id from svg_asset_search) and the editor's own fields */
export function svgAssetInsertTool(
  description: string,
  properties: Record<string, unknown> = {},
): AgentToolCapability {
  return {
    tool: {
      name: 'svg_asset_insert',
      description,
      inputSchema: {
        type: 'object',
        properties: { asset: { type: 'string' }, ...properties },
        required: ['asset'],
      },
    },
    effect: 'edit',
  }
}

/**
 * The hits of `query` (a word of any language, through the lexicon; libraries.md, 9), at
 * most `limit` (1-20, default 8), or null when the query is empty.
 */
export async function svgAssetHits(
  samples: AssetSearch,
  query: unknown,
  limit: unknown,
  lang: string,
): Promise<{ assets: SvgAssetHit[] } | null> {
  const text = typeof query === 'string' ? query.trim() : ''
  if (!text) return null
  const n = Number.isInteger(limit) ? Math.min(20, Math.max(1, limit as number)) : 8
  const [assets, positions] = await Promise.all([
    assetsOf(samples, lang),
    queryPositions(text, lang),
  ])
  await samples.prepareSvgNames(assets)
  const hits = samples
    .searchSvgAssets(assets, text, positions, lang)
    .slice(0, n)
    .map(({ id, name, tags, style, animated, width, height }) => ({
      id,
      name,
      tags,
      style,
      animated,
      aspect: Math.round((width / height) * 100) / 100,
    }))
  return { assets: hits }
}

/** The asset `id` names, or the error the model sees. */
export async function findSvgAsset(
  samples: Pick<SvgSamplesModule, 'loadSvgAssets'>,
  id: unknown,
  lang: string,
): Promise<SvgAsset | { error: string }> {
  const asset = (await assetsOf(samples, lang)).find((a) => a.id === id)
  return asset ?? { error: `no SVG asset "${String(id)}": use an id from svg_asset_search` }
}
