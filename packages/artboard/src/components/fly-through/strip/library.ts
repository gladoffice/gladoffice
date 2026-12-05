// SPDX-License-Identifier: Apache-2.0
// The SVG asset library as the platformer's panel reads it (docs/spec/fly-through.md, 4.3):
// through the host's `svgSamples` capability, loaded when Fly-through mode opens the panel.
import { queryPositions } from '@gladoffice/platform/search-lexicon'
import { wholeAssetList } from '../../../agent/svg-asset-tools'
import { svgSamples, type SvgAsset } from '../../../host/capabilities'
import { locale } from '../../../i18n/locale.svelte'
import type { StripStyle } from '../../../fly-through/strip/themes'

const lists = new Map<string, Promise<SvgAsset[]>>()

/** every library asset, names in the reader's language now (once per language a session) */
export function libraryAssets(): Promise<SvgAsset[]> {
  const lang = locale.current
  let list = lists.get(lang)
  if (!list) {
    list = svgSamples().then((m) => m.loadSvgAssets(lang))
    lists.set(lang, list)
    // a list the network left partial is used once, never kept (wholeAssetList)
    list.then(
      (loaded) => wholeAssetList(loaded, lang) || lists.delete(lang),
      () => lists.delete(lang),
    )
  }
  return list
}

const texts = new Map<string, Promise<string | undefined>>()

/** a library asset's SVG by id; undefined when the library has no such asset */
export function readAsset(id: string): Promise<string | undefined> {
  let text = texts.get(id)
  if (!text) {
    text = (async () => {
      const asset = (await libraryAssets()).find((a) => a.id === id)
      if (!asset) return undefined
      const { bytes } = await (await svgSamples()).fetchSvgAsset(asset)
      return new TextDecoder().decode(bytes)
    })().catch(() => undefined)
    texts.set(id, text)
  }
  return text
}

/** the library's pieces of a style matching `query` (no people; pixel: the platformer set) */
export async function searchPieces(query: string, style: StripStyle): Promise<SvgAsset[]> {
  const [{ searchSvgAssets, prepareSvgNames }, assets, positions] = await Promise.all([
    svgSamples(),
    libraryAssets(),
    queryPositions(query, locale.current),
  ])
  await prepareSvgNames(assets)
  return searchSvgAssets(assets, query, positions, locale.current)
    .filter((a) => a.style === style && !a.id.startsWith('people-'))
    .filter((a) => style !== 'pixel' || a.id.includes('-pf-'))
    .slice(0, 24)
}
