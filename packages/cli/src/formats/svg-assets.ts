// SPDX-License-Identifier: Apache-2.0
// The SVG asset library for outside agents (docs/spec/ai.md, Outside agents, Library SVG
// assets): the in-app agents' search (`svgAssetHits`) and asset lookup over the samples
// module (`@gladoffice/svg/samples`), its files read from disk; nothing is fetched.
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  findSvgAsset,
  svgAssetHits,
  type SvgAssetHit,
} from '@gladoffice/artboard/agent/svg-asset-tools'
import type { SvgAsset } from '@gladoffice/artboard/capabilities'
import { lexiconExpander, type Lexicon } from '@gladoffice/artboard/search/expand'
import { provideSearchLexicon } from '@gladoffice/platform/search-lexicon'
import type { SvgAssetFiles } from '../resources'

type SamplesModule = typeof import('@gladoffice/svg/samples')

interface Source {
  module: SamplesModule
  /** what `svgAssetHits` and `findSvgAsset` take: the module over these files */
  samples: Pick<SamplesModule, 'loadSvgAssets' | 'searchSvgAssets' | 'prepareSvgNames'>
  fetcher: typeof fetch
}

/** A search hit with where its SVG is: a sample's file, or a library asset's bundle */
type SvgAssetResult = SvgAssetHit & { path?: string; bundle?: string }

const folderUrl = (dir: string) => `${pathToFileURL(resolve(dir)).href}/`

/** `fetch` over the files under `dirs`: any other URL is a 404, never a request */
function localFetch(dirs: string[]): typeof fetch {
  const roots = dirs.map((dir) => resolve(dir) + sep)
  return (async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input)
    const path = url.startsWith('file:') ? resolve(fileURLToPath(url)) : ''
    if (!path || !roots.some((root) => path.startsWith(root)))
      return new Response(null, { status: 404 })
    return readFile(path).then(
      (bytes) => new Response(bytes),
      () => new Response(null, { status: 404 }),
    )
  }) as typeof fetch
}

let lexicon = false
/** the template lexicon (libraries.md, 9) for every library search of this process, once */
function provideLexicon(files: SvgAssetFiles): void {
  if (lexicon || !files.lexicon) return
  lexicon = true
  const { dir, shards } = files.lexicon
  const read = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T
  const expandQuery = lexiconExpander(read<Record<string, number>>(shards), (lang, n) =>
    read<Lexicon>(join(dir, `lexicon.${lang}.${n}.json`)),
  )
  provideSearchLexicon(async () => ({ expandQuery }))
}

/** one source per library folder: the search keeps its asset lists per source */
const sources = new Map<string, Promise<Source>>()
function source(files: SvgAssetFiles): Promise<Source> {
  const key = JSON.stringify(files)
  let found = sources.get(key)
  if (!found) {
    provideLexicon(files)
    found = import('@gladoffice/svg/samples').then((module) => {
      const fetcher = localFetch([files.library, ...(files.samples ? [files.samples] : [])])
      const base = folderUrl(files.samples ?? files.library)
      return {
        module,
        fetcher,
        samples: {
          loadSvgAssets: (lang = 'en') =>
            module.loadSvgAssets(
              lang,
              files.samples ? module.SAMPLES : [],
              base,
              folderUrl(files.library),
              fetcher,
            ),
          searchSvgAssets: module.searchSvgAssets,
          prepareSvgNames: module.prepareSvgNames,
        },
      }
    })
    sources.set(key, found)
  }
  return found
}

/** where an asset's SVG is on disk */
function whereOf(asset: Pick<SvgAsset, 'url'>): { path: string } | { bundle: string } {
  const hash = asset.url.indexOf('#')
  return hash === -1
    ? { path: fileURLToPath(asset.url) }
    : { bundle: fileURLToPath(asset.url.slice(0, hash)) }
}

/** The hits of `query` (any language) of `filter`'s style and category, at most `limit`; null for an empty query. */
export async function searchSvgAssetLibrary(
  files: SvgAssetFiles,
  query: string,
  limit: number,
  lang: string,
  filter: { style?: string; category?: string } = {},
): Promise<SvgAssetResult[] | null> {
  const { samples } = await source(files)
  const found = await svgAssetHits(samples, { query, limit, ...filter }, lang, true)
  if (!found) return null
  return Promise.all(
    found.assets.map(async (hit) => {
      const asset = await findSvgAsset(samples, hit.id, lang)
      return { ...hit, ...('error' in asset ? {} : whereOf(asset)) }
    }),
  )
}

/** An asset and its file (a name in `lang`, the SVG bytes), or the error `findSvgAsset` gives. */
export async function readSvgAssetFile(
  files: SvgAssetFiles,
  id: string,
  lang: string,
): Promise<{ asset: SvgAsset; name: string; bytes: Uint8Array } | { error: string }> {
  const { module, samples, fetcher } = await source(files)
  const asset = await findSvgAsset(samples, id, lang)
  if ('error' in asset) return asset
  return { asset, ...(await module.fetchSvgAsset(asset, fetcher)) }
}
