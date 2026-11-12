// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
/**
 * `@gladoffice/svg/samples`: the SVG editor's samples as entries of the template gallery
 * (docs/spec/svg-editor.md, Samples). The manifest is bundled with this module (the gallery's
 * category list needs its ids at once); each language's names and tags are a chunk of their
 * own, loaded on first use. The files are served beside the template files, in their `svg/`
 * folder; dev servers and unit tests read the package's own `samples/files/`. No Svelte, no
 * editor module, no DOM.
 */
import type { TemplateMeta } from '@gladoffice/artboard/model'
import manifest from '../samples/samples.json'

/** The gallery category of the samples */
export const SAMPLE_CATEGORY = 'svg'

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

/** The samples, in gallery order */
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

/**
 * A sample as a gallery entry: English name and tags, those of `lang` in `i18n` when
 * `translations` has them; the card shows `thumb`, the preview and Use read `artwork`.
 */
export function sampleMeta(
  sample: SvgSample,
  lang?: string,
  translations?: SampleTranslations | null,
  base = sampleFilesBase(),
): TemplateMeta {
  const meta: TemplateMeta = {
    id: sample.id,
    name: sample.name,
    category: SAMPLE_CATEGORY,
    tags: sample.tags,
    width: sample.width,
    height: sample.height,
    palette: [],
    author: sample.author,
    thumb: sampleThumbUrl(sample.id, base),
    artwork: sampleUrl(sample.id, base),
    ...(sample.uses?.length ? { uses: sample.uses } : {}),
    ...(sample.styles?.length ? { styles: sample.styles } : {}),
  }
  if (lang && translations) {
    const name = own(translations.names, sample.id)
    const tags = sample.tags.map((tag) => own(translations.tags, tag) ?? tag)
    meta.i18n = { [lang]: { ...(name ? { name } : {}), tags } }
  }
  return meta
}

/** The samples as gallery entries, with their names and tags in `lang` */
export async function loadSampleMetas(
  lang = 'en',
  samples: readonly SvgSample[] = SAMPLES,
): Promise<TemplateMeta[]> {
  const translations = await loadSampleTranslations(lang)
  return samples.map((sample) => sampleMeta(sample, lang, translations))
}

/** sample id → name in `lang` (empty for English and a language without names) */
export async function loadSampleNames(lang: string): Promise<Record<string, string>> {
  return { ...(await loadSampleTranslations(lang))?.names }
}
