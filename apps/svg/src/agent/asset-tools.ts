// SPDX-License-Identifier: Apache-2.0
/**
 * `svg_asset_search` and an asset's file by id for the editor agents that insert SVG assets
 * as pictures (docs/spec/agent-editors.md, Library pictures and SVG assets in Docs and PDF):
 * the design and SVG agents' search (`@gladoffice/artboard/agent/svg-asset-tools`) over this
 * editor's samples module. Light on purpose: an editor's catalog lists the tool in its first
 * open, and the search and the samples load on the first call. The asset files come from
 * GladOffice's own sites, never a third party.
 */
import type { AgentToolCapability } from '@gladoffice/platform'
import { SVG_ASSET_SEARCH_TOOL } from '@gladoffice/artboard/agent/svg-asset-search-tool'

export const svgAssetSearchTool: AgentToolCapability = SVG_ASSET_SEARCH_TOOL

const search = () => import('@gladoffice/artboard/agent/svg-asset-tools')

/** The hits of an `svg_asset_search` input in `lang`, or the error the model sees. */
export async function searchSvgAssetHits(
  input: Record<string, unknown>,
  lang: string,
): Promise<{ assets: unknown[] } | { error: string }> {
  const [{ svgAssetHits }, samples] = await Promise.all([search(), import('../samples')])
  const found = await svgAssetHits(samples, input.query, input.limit, lang)
  return found ?? { error: 'give query' }
}

/** Asset `id`'s SVG text and name in `lang`, or why not (`error`, for the model). */
export async function svgAssetById(
  id: unknown,
  lang: string,
  fetcher: typeof fetch = fetch,
): Promise<{ name: string; text: string; id: string } | { error: string }> {
  const [{ findSvgAsset }, samples] = await Promise.all([search(), import('../samples')])
  const asset = await findSvgAsset(samples, id, lang)
  if ('error' in asset) return asset
  try {
    const file = await samples.fetchSvgAsset(asset, fetcher)
    return { id: asset.id, name: file.name, text: new TextDecoder().decode(file.bytes) }
  } catch (error) {
    return { error: `the asset could not be loaded: ${(error as Error).message}` }
  }
}
