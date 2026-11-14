// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
/**
 * `@gladoffice/svg/samples`: the SVG assets (docs/spec/svg-editor.md, SVG assets), the
 * drawings and animations the artboard editors and Docs insert as pictures and the SVG Vector
 * editor opens as new documents. The manifest is bundled with this module, which every host
 * loads only when its assets source opens; each language's names and tags are a chunk of
 * their own, loaded on first use. The files are served beside the template files, in their
 * `svg/` folder; dev servers and unit tests read the package's own `samples/files/`. No
 * Svelte, no editor module, no DOM.
 */
import manifest from '../samples/samples.json'

/** One sample of `samples/samples.json` */
export interface SvgSample {
  id: string
  /** English */
  name: string
  /** English, lower case */
  tags: string[]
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

// a variable, not a literal: the bundler must not resolve the folder as assets
const PACKAGE_FILES = '../samples/files/'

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

/** The URL of a sample's `.svg` file */
export const sampleUrl = (id: string, base = sampleFilesBase()): string =>
  new URL(`${encodeURIComponent(id)}.svg`, base).href

/** The URL of a sample's WebP thumbnail */
export const sampleThumbUrl = (id: string, base = sampleFilesBase()): string =>
  new URL(`thumbs/${encodeURIComponent(id)}.webp`, base).href

const files = import.meta.glob<SampleTranslations>(
  ['../samples/translations/*.json', '!../samples/translations/pending.json'],
  { import: 'default' },
)

/**
 * The names and tags in `lang` (an interface language code), or null for English, a
 * language without a file and a failed load.
 */
async function loadSampleTranslations(lang: string): Promise<SampleTranslations | null> {
  const load = lang === 'en' ? undefined : files[`../samples/translations/${lang}.json`]
  return load ? load().catch(() => null) : null
}

const own = (record: Record<string, string> | undefined, key: string) =>
  record && Object.hasOwn(record, key) && record[key] ? record[key] : undefined

/** One SVG asset as a picker shows it: names and tags in the reader's language */
export interface SvgAsset {
  id: string
  name: string
  tags: string[]
  width: number
  height: number
  animated: boolean
  /** the WebP thumbnail */
  thumb: string
  /** the `.svg` file */
  url: string
  /** what search matches, lower case: the names and tags in the reader's language and English */
  words: string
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
  }
}

/** The assets with their names and tags in `lang` (an interface language code) */
export async function loadSvgAssets(
  lang = 'en',
  samples: readonly SvgSample[] = SAMPLES,
  base = sampleFilesBase(),
): Promise<SvgAsset[]> {
  const translations = await loadSampleTranslations(lang)
  return samples.map((sample) => svgAsset(sample, translations, base))
}

/**
 * The assets a query finds: every word of it in the names or tags (the reader's language or
 * English); all of them for an empty query, in their own order.
 */
export function searchSvgAssets(assets: readonly SvgAsset[], query: string): SvgAsset[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return assets.filter((asset) => words.every((word) => asset.words.includes(word)))
}

/** An asset's file: its bytes and a file name in the reader's language */
export async function fetchSvgAsset(
  asset: Pick<SvgAsset, 'id' | 'name' | 'url'>,
  fetcher: typeof fetch = fetch,
): Promise<{ name: string; bytes: Uint8Array }> {
  const response = await fetcher(asset.url)
  if (!response.ok) throw new Error(`${asset.id}: HTTP ${response.status}`)
  const stem = asset.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || asset.id
  return { name: `${stem}.svg`, bytes: new Uint8Array(await response.arrayBuffer()) }
}
