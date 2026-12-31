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
import type { ArtboardDocument, CanvasElement, ImageElement, Page } from '../types'
import { takePicture } from '../utils/crop'
import { createImage } from '../utils/factory'
import { pageHeight } from '../utils/pages'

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
  category: string | undefined
  animated: boolean
  aspect: number
  /** its ready motions, for `svg_asset_insert`'s `motion`; none when it has none */
  motions?: string[]
}

export { SVG_ASSET_SEARCH_TOOL } from './svg-asset-search-tool'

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
 * The hits of `query` (a word of any language, through the lexicon; libraries.md, 9) of the
 * `style` and `category` given, if any, at most `limit` (1-20, default 8), or null when the
 * query is empty. `input` is svg_asset_search's. `withMotions`: for a caller whose
 * svg_asset_insert takes a `motion`, each hit's ready motions.
 */
export async function svgAssetHits(
  samples: AssetSearch,
  input: { query?: unknown; limit?: unknown; style?: unknown; category?: unknown },
  lang: string,
  withMotions = false,
): Promise<{ assets: SvgAssetHit[] } | null> {
  const { query, limit, ...filter } = input
  const text = typeof query === 'string' ? query.trim() : ''
  if (!text) return null
  const n = Number.isInteger(limit) ? Math.min(20, Math.max(1, limit as number)) : 8
  const [assets, positions] = await Promise.all([
    assetsOf(samples, lang),
    queryPositions(text, lang),
  ])
  await samples.prepareSvgNames(assets)
  let found = samples.searchSvgAssets(assets, text, positions, lang)
  const words = text.split(/\s+/)
  if (!found.length && words.length > 1) {
    // no asset has every word (video trial, 2026-12-11): those with the most of them
    const count = new Map<SvgAsset, number>()
    for (const word of words)
      for (const asset of samples.searchSvgAssets(
        assets,
        word,
        await queryPositions(word, lang),
        lang,
      ))
        count.set(asset, (count.get(asset) ?? 0) + 1)
    found = [...count].sort((a, b) => b[1] - a[1]).map(([asset]) => asset)
  }
  const moving = withMotions ? await import('../media/svg-asset-motion') : null
  const motionsOf = ({ motions, rig = '', view = '' }: SvgAsset) => {
    const ids = moving ? (motions ?? moving.rigMotionIds(rig, view)) : []
    return ids.length ? { motions: ids } : {}
  }
  const hits = found
    .filter(
      (asset) =>
        (filter.style === undefined || asset.style === filter.style) &&
        (filter.category === undefined || asset.category === filter.category),
    )
    .slice(0, n)
    .map((asset) => ({
      id: asset.id,
      name: asset.name,
      tags: asset.tags,
      style: asset.style,
      category: asset.category,
      animated: asset.animated,
      aspect: Math.round((asset.width / asset.height) * 100) / 100,
      ...motionsOf(asset),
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

/**
 * What `svg_asset_insert` adds to a page without an image element: a picture or, with a
 * `motion`, moving parts (svg-asset-library.md, 10), whose code is loaded here, once.
 * `pack`: the library pack the asset was read from, kept on the group (13, Provenance).
 */
export async function svgAssetMaker(motion: unknown, pack?: string) {
  const moving = motion === undefined ? null : await import('../media/svg-asset-motion')
  return (
    doc: Pick<ArtboardDocument, 'width' | 'height'>,
    page: Page,
    picture: SvgPicture,
    name: string,
    place: { width?: unknown; x?: unknown; y?: unknown },
  ): { element: CanvasElement; travel?: number } | { error: string } =>
    moving
      ? moving.movingAssetElement(doc, page, picture.src, name, { ...place, motion, pack })
      : { element: svgPictureElement(doc, page, picture, name, place) }
}

/** An asset's file as a picture source: an SVG data URL and its width / height */
interface SvgPicture {
  src: string
  aspect: number
}

/**
 * `svg_asset_insert` into an image element: the asset becomes its picture, cropped to its
 * frame as `picture_replace` crops (docs/spec/svg-editor.md, SVG assets). Changes `el`.
 */
export function fillWithSvgPicture(el: ImageElement, { src, aspect }: SvgPicture): void {
  takePicture(el, src, aspect)
  if (!el.custom?.includes('picture')) el.custom = [...(el.custom ?? []), 'picture']
}

/**
 * `svg_asset_insert` without an image element: a new picture named `name` on `page`, `width`
 * px wide (default 40 % of the document's width), its top left at `x`, `y`, else centred.
 */
function svgPictureElement(
  doc: Pick<ArtboardDocument, 'width' | 'height'>,
  page: Page,
  { src, aspect }: SvgPicture,
  name: string,
  place: { width?: unknown; x?: unknown; y?: unknown },
): ImageElement {
  const { width } = place
  const asked = typeof width === 'number' && width > 0 ? width : 0
  const wide = Math.round(asked || doc.width * 0.4)
  const tall = Math.round(wide / (aspect || 1))
  const at = (v: unknown, centred: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : centred
  return createImage({
    src,
    naturalAspect: aspect,
    name,
    width: wide,
    height: tall,
    x: at(place.x, Math.round((doc.width - wide) / 2)),
    y: at(place.y, Math.round((pageHeight(doc, page) - tall) / 2)),
  })
}
