// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
/**
 * `@gladoffice/svg/samples`: the SVG assets (docs/spec/svg-editor.md, SVG assets), the
 * drawings and animations the artboard editors and Docs insert as pictures and the SVG Vector
 * editor opens as new documents. The manifest is bundled with this module, which every host
 * loads only when its assets source opens; each language's names and tags are a chunk of
 * their own, loaded on first use. The files are served beside the template files, in their
 * `svg/` folder; dev servers and unit tests read the package's own `samples/files/`. The
 * library's approved assets follow the samples (svg-asset-library.md, Import into the
 * library): its index and translations are fetched, not bundled, when the source first
 * opens, and a bundle of SVG texts (one per category and style) only when a tile, an insert
 * or a new document needs one of its assets. No Svelte, no editor module, no DOM.
 */
import { buildNamesIndex, namesQuery, type NamesIndex } from '@gladoffice/i18n/search-rank'
import {
  SVG_ASSET_CATEGORIES,
  SVG_ASSET_SET_STYLES as SET_STYLES,
  SVG_ASSET_STYLES,
} from '@gladoffice/platform/library-search-tools'
import { hasColour } from '@gladoffice/platform/picture-colours.mjs'
import type { QueryPositions } from '@gladoffice/platform/search-lexicon'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'
import manifest from '../samples/samples.json'
import { svgBrowseOrder } from './library-order'

/** One sample of `samples/samples.json` */
export interface SvgSample {
  id: string
  /** English */
  name: string
  /** English, lower case */
  tags: string[]
  /** one of `SVG_ASSET_CATEGORIES`, from its tags (gallery-frame.md, The SVG assets picker) */
  category: SvgAssetCategory
  /** the artboard's size in px */
  width: number
  height: number
  /** the moment the thumbnail shows, in ms */
  thumbTime: number
  /** whether it moves: CSS keyframes from the editor's tracks (the contract checks it) */
  animated: boolean
  /** the model and effort that made it */
  author: string
  /** use-case ids (template-semantics.md, Uses) */
  uses?: string[]
  /** style picker ids */
  styles?: string[]
}

interface SampleManifest {
  version: number
  samples: SvgSample[]
}

/** one language's `samples/translations/<lang>.json` */
export interface SampleTranslations {
  license?: string
  /** sample id → name */
  names: Record<string, string>
  /** sample id → hash of the English name the translation was made from */
  source?: Record<string, string>
  /** English tag → tag */
  tags: Record<string, string>
}

/** The assets, in the order the pickers show them */
export const SAMPLES: readonly SvgSample[] = (manifest as SampleManifest).samples

/**
 * How many assets the source offers: the samples and the library (its index's size, which
 * the build reads; none in a checkout without the pack). Home's SVG Vector card shows it.
 */
export const SVG_ASSET_COUNT: number =
  SAMPLES.length + (Number(import.meta.env.GLADOFFICE_SVG_LIBRARY_COUNT) || 0)

// variables, not literals: the bundler must not resolve the folders as assets
const PACKAGE_FILES = '../samples/files/'
const PACKAGE_LIBRARY = '../library/'

/**
 * The folder of the sample files, with a trailing slash: `svg/` beside the template files
 * of a build (`site`, the build's `GLADOFFICE_TEMPLATES_URL`: the template site or its own
 * `templates/`), else the package's own files. The one place a sample becomes a URL.
 */
export function sampleFilesBase(
  site: string | undefined = import.meta.env.GLADOFFICE_TEMPLATES_URL,
): string {
  if (site) return new URL('svg/', new URL(site, globalThis.document?.baseURI)).href
  return new URL(PACKAGE_FILES, import.meta.url).href
}

/**
 * The library's folder, with a trailing slash: `svg/library/` beside the template files of
 * a build, else the package's own `library/` (the `svg-library` pack; svg-asset-library.md,
 * Import into the library).
 */
export function svgLibraryBase(
  site: string | undefined = import.meta.env.GLADOFFICE_TEMPLATES_URL,
): string {
  if (site) return new URL('svg/library/', new URL(site, globalThis.document?.baseURI)).href
  return new URL(PACKAGE_LIBRARY, import.meta.url).href
}

/** The URL of a sample's `.svg` file */
export const sampleUrl = (id: string, base = sampleFilesBase()): string =>
  new URL(`${encodeURIComponent(id)}.svg`, base).href

/** The URL of a sample's WebP thumbnail */
export const sampleThumbUrl = (id: string, base = sampleFilesBase()): string =>
  new URL(`thumbs/${encodeURIComponent(id)}.webp`, base).href

type TranslationsModule = { default: SampleTranslations }

/**
 * Each language's file, one chunk each: plain imports, so the CLI's bundle carries them too
 * (a Vite glob is empty there). `samples.test.ts` checks the list against the folder.
 */
export const SAMPLE_TRANSLATIONS: Readonly<Record<string, () => Promise<TranslationsModule>>> = {
  ar: () => import('../samples/translations/ar.json'),
  cs: () => import('../samples/translations/cs.json'),
  de: () => import('../samples/translations/de.json'),
  es: () => import('../samples/translations/es.json'),
  fr: () => import('../samples/translations/fr.json'),
  he: () => import('../samples/translations/he.json'),
  hi: () => import('../samples/translations/hi.json'),
  id: () => import('../samples/translations/id.json'),
  it: () => import('../samples/translations/it.json'),
  ja: () => import('../samples/translations/ja.json'),
  ko: () => import('../samples/translations/ko.json'),
  ms: () => import('../samples/translations/ms.json'),
  nl: () => import('../samples/translations/nl.json'),
  pl: () => import('../samples/translations/pl.json'),
  pt: () => import('../samples/translations/pt.json'),
  ru: () => import('../samples/translations/ru.json'),
  th: () => import('../samples/translations/th.json'),
  vi: () => import('../samples/translations/vi.json'),
  zh: () => import('../samples/translations/zh.json'),
  'zh-TW': () => import('../samples/translations/zh-TW.json'),
}

/**
 * The names and tags in `lang` (an interface language code), or null for English, a
 * language without a file and a failed load.
 */
async function loadSampleTranslations(lang: string): Promise<SampleTranslations | null> {
  const load = Object.hasOwn(SAMPLE_TRANSLATIONS, lang) ? SAMPLE_TRANSLATIONS[lang] : undefined
  return load
    ? load()
        .then((module) => module.default)
        .catch(() => null)
    : null
}

const own = (record: Record<string, string> | undefined, key: string) =>
  record && Object.hasOwn(record, key) && record[key] ? record[key] : undefined

// the lists live with svg_asset_search's definition, whose filters they are
export { SVG_ASSET_CATEGORIES, SVG_ASSET_STYLES }
export type SvgAssetStyle = (typeof SVG_ASSET_STYLES)[number]
export type SvgAssetCategory = (typeof SVG_ASSET_CATEGORIES)[number]

/**
 * The whole scale a pixel asset's tile draws it at (svg-asset-library.md, 15 Hosts): the
 * largest that fits the tile (`width` × `height` px), at least 1, so every art pixel stays
 * square. A pixel asset's `width` and `height` are its grid.
 */
export const pixelTileScale = (
  asset: Pick<SvgAsset, 'width' | 'height'>,
  width: number,
  height: number,
): number =>
  Math.max(
    1,
    Math.floor(Math.min(width / Math.max(1, asset.width), height / Math.max(1, asset.height))),
  )

/** One entry of the library's `index.json` */
export interface SvgLibraryEntry {
  id: string
  /** English */
  name: string
  /** English, lower case */
  tags: string[]
  category: SvgAssetCategory
  style: SvgAssetStyle
  view: string
  /** `humanoid-v1`, `quadruped-v1`, `parts`, `frames` (pixel) or `none` */
  rig: string
  author: string
  size: { class: string; height: number } | null
  /** the viewBox (a pixel asset's: its grid) */
  width: number
  height: number
  /** how many swatches */
  swatches: number
  /** the main colours, a bit per `COLOUR_NAMES` entry (svg-asset-library.md, 14); none in an older pack */
  colours?: number
  /** the shipped pose ids */
  poses: string[]
  /** a `parts` asset's own ready motions (svg-asset-library.md, 10); none in an older pack */
  motions?: string[]
  batch: string | null
}

/** One SVG asset as a picker shows it: names and tags in the reader's language */
export interface SvgAsset {
  id: string
  name: string
  tags: string[]
  width: number
  height: number
  animated: boolean
  /** the WebP thumbnail; empty for a library asset (`loadSvgAssetThumbs`) */
  thumb: string
  /** the `.svg` file; a library asset's is its bundle's URL with `#<id>` */
  url: string
  /** a library asset's bundle: the URL of its category and style's SVG texts */
  bundle?: string
  /** what search matches, lower case: the names and tags in the reader's language and English */
  words: string
  /** the English name, where `name` is in another language (names first) */
  english?: string
  /** the picker's rail: every asset has one, the samples' from the manifest */
  category: SvgAssetCategory
  /** a library asset (the samples have none of these) */
  library?: true
  style?: SvgAssetStyle
  rig?: string
  view?: string
  motions?: string[]
  /** a library asset's main colours, as its index entry has them (the Color filter) */
  colours?: number
  /** a library asset's pack, from its bundle (svg-asset-library.md, 13 Provenance) */
  pack?: string
  /** a library asset's place in the browse order (libraries.md, 8); the samples come first */
  browse?: number
}

/** A sample as an asset, its name and tags from `translations` where they have them */
export function svgAsset(
  sample: SvgSample,
  translations?: SampleTranslations | null,
  base = sampleFilesBase(),
): SvgAsset {
  const name = own(translations?.names, sample.id) ?? sample.name
  const tags = sample.tags.map((tag) => own(translations?.tags, tag) ?? tag)
  return {
    id: sample.id,
    name,
    tags,
    width: sample.width,
    height: sample.height,
    animated: sample.animated,
    thumb: sampleThumbUrl(sample.id, base),
    url: sampleUrl(sample.id, base),
    words: [name, ...tags, sample.name, ...sample.tags].join(' ').toLowerCase(),
    ...(name === sample.name ? {} : { english: sample.name }),
    category: sample.category,
  }
}

/** a map the build writes as JSON; empty in a build or test without it */
function builtMap<T>(json: string | undefined): Readonly<Record<string, T>> {
  try {
    return JSON.parse(json || '{}')
  } catch {
    return {}
  }
}

/**
 * Each library bundle's pack (`animals--flat-cut` → `svg-library-20261117s-06`), as the build
 * reads it from packs.json
 */
const LIBRARY_PACKS = builtMap<string>(import.meta.env.GLADOFFICE_SVG_LIBRARY_PACKS)

/** the ready motions of each library asset that has its own, as the build reads them from the index */
const LIBRARY_MOTIONS = builtMap<string[]>(import.meta.env.GLADOFFICE_SVG_LIBRARY_MOTIONS)

const bundleUrl = (category: string, style: string, library: string) =>
  new URL(`bundles/${category}--${style}.json`, library).href

/**
 * The library asset `id` as `fetchSvgAsset` takes it, with its own motions, from its id alone
 * (`<category>-<subject>-<style>`), so a drawing already in a document needs no index; null for
 * any other id.
 */
export function svgLibraryAsset(
  id: string,
  library = svgLibraryBase(),
  motions: Readonly<Record<string, string[]>> = LIBRARY_MOTIONS,
): (Pick<SvgAsset, 'id' | 'name' | 'url'> & { motions: string[] }) | null {
  const category = SVG_ASSET_CATEGORIES.find((c) => id.startsWith(`${c}-`))
  const style = SVG_ASSET_STYLES.find((s) => id.endsWith(`-${s}`))
  if (!category || !style) return null
  const url = `${bundleUrl(category, style, library)}#${encodeURIComponent(id)}`
  return { id, name: id, url, motions: Object.hasOwn(motions, id) ? motions[id]! : [] }
}

/** A library entry as an asset, its name and tags from `translations` where they have them */
function libraryAsset(
  entry: SvgLibraryEntry,
  translations: SampleTranslations | null,
  library: string,
  packs: Readonly<Record<string, string>>,
  browse: number,
): SvgAsset {
  const { id, category, style, rig, view, motions } = entry
  const name = own(translations?.names, id) ?? entry.name
  const tags = entry.tags.map((tag) => own(translations?.tags, tag) ?? tag)
  const bundle = bundleUrl(category, style, library)
  const pack = own(packs, `${category}--${style}`)
  return {
    id,
    name,
    tags,
    width: entry.width,
    height: entry.height,
    animated: false,
    thumb: '',
    bundle,
    url: `${bundle}#${encodeURIComponent(id)}`,
    words: [name, ...tags, entry.name, ...entry.tags].join(' ').toLowerCase(),
    ...(name === entry.name ? {} : { english: entry.name }),
    category,
    style,
    rig,
    view,
    ...(motions ? { motions } : {}),
    ...(typeof entry.colours === 'number' ? { colours: entry.colours } : {}),
    library: true,
    ...(pack ? { pack } : {}),
    browse,
  }
}

/** Fetched JSON, or null for a missing file or one that does not parse */
async function fetchJson<T>(url: string, fetcher: typeof fetch): Promise<T | null> {
  const response = await fetcher(url)
  return response.ok ? ((await response.json().catch(() => null)) as T | null) : null
}

/** the session's fetches by URL; a failed request is forgotten, so the next open tries again */
const fetched = new Map<string, Promise<unknown>>()
function fetchOnce<T>(url: string, fetcher: typeof fetch): Promise<T | null> {
  let load = fetched.get(url)
  if (!load) {
    load = fetchJson<T>(url, fetcher).catch(() => {
      fetched.delete(url)
      return null
    })
    fetched.set(url, load)
  }
  return load as Promise<T | null>
}

/** The library's entries, or none when its index is missing or broken */
async function loadLibrary(library: string, fetcher: typeof fetch): Promise<SvgLibraryEntry[]> {
  const index = await fetchOnce<{ format?: unknown; schema?: unknown; assets?: unknown }>(
    `${library}index.json`,
    fetcher,
  )
  if (!index || !Array.isArray(index.assets)) return []
  if (index.format !== 'glad-svg-library' || index.schema !== 1) return []
  const assets = index.assets as SvgLibraryEntry[]
  return assets.filter(
    (entry) =>
      typeof entry?.id === 'string' && typeof entry.name === 'string' && Array.isArray(entry.tags),
  )
}

/**
 * The assets with their names and tags in `lang` (an interface language code): the samples,
 * then the library's (`library`, its folder; fetched once a session), each with the pack its
 * bundle came from (`packs`, by bundle).
 */
export async function loadSvgAssets(
  lang = 'en',
  samples: readonly SvgSample[] = SAMPLES,
  base = sampleFilesBase(),
  library = svgLibraryBase(),
  fetcher: typeof fetch = fetch,
  packs: Readonly<Record<string, string>> = LIBRARY_PACKS,
): Promise<SvgAsset[]> {
  const [translations, entries] = await Promise.all([
    loadSampleTranslations(lang),
    loadLibrary(library, fetcher),
  ])
  const libraryTranslations =
    entries.length && lang !== 'en'
      ? await fetchOnce<SampleTranslations>(
          `${library}translations/${encodeURIComponent(lang)}.json`,
          fetcher,
        )
      : null
  const browse = new Map(
    svgBrowseOrder(entries, SVG_ASSET_CATEGORIES).map((entry, at) => [entry, at]),
  )
  return [
    ...samples.map((sample) => svgAsset(sample, translations, base)),
    ...entries.map((entry) =>
      libraryAsset(entry, libraryTranslations, library, packs, browse.get(entry)!),
    ),
  ]
}

/** a word of a script written without spaces: found anywhere, not only at a word's start */
const NO_SPACES =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u

/**
 * The assets a query finds: every word of it in the names or tags (the reader's language or
 * English), the set styles' assets first, each group in its own order; all of them for an
 * empty query, in their own order. Then the assets that every one of the query's lexicon
 * `positions` finds through one of its words or English concepts, each starting a word of
 * the names or tags (libraries.md, 9, Search in any language), in the same order. Of them
 * all, the assets the query names come first (libraries.md, 10, Search order), the set styles'
 * first within each name tier, once `prepareSvgNames` has built the list's names index (until
 * then the order above); `lang` is the reader's, for its function words.
 */
export function searchSvgAssets(
  assets: readonly SvgAsset[],
  query: string,
  positions: QueryPositions = [],
  lang = 'en',
): SvgAsset[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return [...assets]
  const found = assets.filter((asset) => words.every((word) => asset.words.includes(word)))
  const own = new Set(found)
  const terms = positions.map((alts) =>
    alts.map((alt) => {
      const term = alt.toLowerCase().replace(/[\s-]+/g, ' ')
      return NO_SPACES.test(term) ? term : ` ${term}`
    }),
  )
  const more = terms.length
    ? assets.filter((asset) => {
        if (own.has(asset)) return false
        const text = ` ${asset.words.replace(/[\s-]+/g, ' ')}`
        return terms.every((alts) => alts.some((term) => text.includes(term)))
      })
    : []
  const first = (asset: SvgAsset) => (SET_STYLES as readonly string[]).includes(asset.style ?? '')
  const ordered = (list: SvgAsset[]) => [...list.filter(first), ...list.filter((a) => !first(a))]
  const results = [...ordered(found), ...ordered(more)]
  if (results.length < 2 || !namesQuery(query, lang)) return results
  const index = namesIndexes.get(assets)
  if (!index) return results
  const tiers = index.tiers(query, lang)
  const named = results.filter((asset) => tiers.has(asset))
  if (!named.length) return results
  named.sort((a, b) => tiers.get(b)! - tiers.get(a)! || Number(first(b)) - Number(first(a)))
  return [...named, ...results.filter((asset) => !tiers.has(asset))]
}

/** each asset list's names index, once `prepareSvgNames` has built it */
const namesIndexes = new WeakMap<readonly SvgAsset[], NamesIndex<SvgAsset>>()
const building = new WeakMap<readonly SvgAsset[], Promise<void>>()

/**
 * Builds the names index `searchSvgAssets` orders `assets` by, in slices that give the page
 * back between them (a library's names, segmented and normalized, take a long task at once);
 * once per list.
 */
export function prepareSvgNames(assets: readonly SvgAsset[]): Promise<void> {
  let ready = building.get(assets)
  if (!ready) {
    ready = (async () => {
      const steps = buildNamesIndex(
        (function* () {
          for (const asset of assets) yield [asset, [asset.name, asset.english ?? '']] as const
        })(),
      )
      for (let step = steps.next(); ; step = steps.next()) {
        if (step.done) return void namesIndexes.set(assets, step.value)
        await yieldToMain()
      }
    })()
    building.set(assets, ready)
  }
  return ready
}

/** Whether an asset moves or stands on a rig: the picker's Animated or rigged toggle */
export const svgAssetMoves = (asset: Pick<SvgAsset, 'animated' | 'rig'>): boolean =>
  asset.animated || (!!asset.rig && asset.rig !== 'none')

/** The picker's filters (gallery-frame.md, The SVG assets picker); empty means any */
export interface SvgAssetFilter {
  query?: string
  category?: SvgAssetCategory | ''
  style?: SvgAssetStyle | ''
  /** only the assets that are animated or rigged */
  moving?: boolean
  /** only the assets with this main colour (a `COLOUR_NAMES` name) */
  colour?: string
  /** the query's lexicon positions (`searchSvgAssets`) */
  positions?: QueryPositions
  /** the reader's language, for the query's function words (`searchSvgAssets`) */
  lang?: string
}

/**
 * The assets the picker shows for `filter`: with a search in their own order, without one in
 * the browse order (the samples first, then the library's; libraries.md, 8); and each category's count:
 * how many choosing it would show with the other filters and the search (`total`, All's).
 */
export function filterSvgAssets(
  assets: readonly SvgAsset[],
  {
    query = '',
    category = '',
    style = '',
    moving = false,
    colour = '',
    positions,
    lang,
  }: SvgAssetFilter,
): { shown: SvgAsset[]; counts: Record<SvgAssetCategory, number>; total: number } {
  const counts = Object.fromEntries(SVG_ASSET_CATEGORIES.map((id) => [id, 0])) as Record<
    SvgAssetCategory,
    number
  >
  const matching = searchSvgAssets(assets, query, positions, lang).filter(
    (asset) =>
      (!style || asset.style === style) &&
      (!moving || svgAssetMoves(asset)) &&
      (!colour || hasColour(asset.colours, colour)),
  )
  for (const asset of matching) if (Object.hasOwn(counts, asset.category)) counts[asset.category]++
  if (!query.trim()) matching.sort((a, b) => (a.browse ?? -1) - (b.browse ?? -1))
  const shown = category ? matching.filter((asset) => asset.category === category) : matching
  return { shown, counts, total: matching.length }
}

/** A library bundle's SVG texts by id (fetched once a session); none when it fails */
async function loadBundle(url: string, fetcher: typeof fetch): Promise<Record<string, string>> {
  const bundle = await fetchOnce<{ assets?: Record<string, string> }>(url, fetcher)
  return bundle?.assets && typeof bundle.assets === 'object' ? bundle.assets : {}
}

/**
 * The tile pictures of `assets`' library assets by id: each one's SVG text as a data URL.
 * Loads only the bundles those assets are in, each once a session; a bundle that fails
 * gives its assets none. A sample has its `thumb` file instead.
 */
export async function loadSvgAssetThumbs(
  assets: readonly Pick<SvgAsset, 'id' | 'bundle'>[],
  fetcher: typeof fetch = fetch,
): Promise<Record<string, string>> {
  const urls = [...new Set(assets.flatMap((asset) => (asset.bundle ? [asset.bundle] : [])))]
  const bundles = new Map(
    await Promise.all(urls.map(async (url) => [url, await loadBundle(url, fetcher)] as const)),
  )
  const thumbs: Record<string, string> = {}
  for (const { id, bundle } of assets) {
    const text = bundle ? bundles.get(bundle)?.[id] : undefined
    if (typeof text === 'string') thumbs[id] = `data:image/svg+xml,${encodeURIComponent(text)}`
  }
  return thumbs
}

/**
 * An asset's file: its bytes and a file name in the reader's language. A library asset
 * (`<bundle>#<id>`) is read from its bundle.
 */
export async function fetchSvgAsset(
  asset: Pick<SvgAsset, 'id' | 'name' | 'url'>,
  fetcher: typeof fetch = fetch,
): Promise<{ name: string; bytes: Uint8Array }> {
  const stem = asset.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || asset.id
  const hash = asset.url.indexOf('#')
  if (hash !== -1) {
    const id = decodeURIComponent(asset.url.slice(hash + 1))
    const text = (await loadBundle(asset.url.slice(0, hash), fetcher))[id]
    if (typeof text !== 'string') throw new Error(`${asset.id}: not in its library bundle`)
    return { name: `${stem}.svg`, bytes: new TextEncoder().encode(text) }
  }
  const response = await fetcher(asset.url)
  if (!response.ok) throw new Error(`${asset.id}: HTTP ${response.status}`)
  return { name: `${stem}.svg`, bytes: new Uint8Array(await response.arrayBuffer()) }
}
