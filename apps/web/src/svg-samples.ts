// SPDX-License-Identifier: Apache-2.0
// The template gallery with the SVG editor's samples as its `svg` category
// (docs/spec/svg-editor.md, Samples). Loaded with the template shelf, never in the
// initial bundle: the samples' manifest comes with it.
import type { SearchResources, TemplateLibrary, TemplateMeta } from '@gladoffice/artboard'
import type { OfficeFile } from '@gladoffice/platform'
import {
  SAMPLES,
  SAMPLE_CATEGORY,
  loadSampleMetas,
  loadSampleNames,
  type SvgSample,
} from '@gladoffice/svg/samples'

/**
 * `library` with the samples as one more category: listed by its count, in All, found
 * by search, its names in the interface language (`lang()`, read when a load starts),
 * the category named after the SVG Vector editor (`label()`, the shell's `label_svg`).
 * The library itself without samples.
 */
export function withSamples(
  library: TemplateLibrary,
  lang: () => string,
  samples: readonly SvgSample[] = SAMPLES,
  label: () => string = () => 'SVG Vector',
): TemplateLibrary {
  if (!samples.length) return library
  const metas = new Map<string, Promise<TemplateMeta[]>>()
  const loadSamples = (code: string) => {
    let pending = metas.get(code)
    if (!pending) {
      pending = loadSampleMetas(code, samples)
      metas.set(code, pending)
      void pending.catch(() => metas.delete(code))
    }
    return pending
  }
  const ownSearch = library.loadSearchResources
  const ownNames = library.loadNames
  return {
    ...library,
    index: [...library.index, ...samples.map(({ id }) => ({ id, category: SAMPLE_CATEGORY }))],
    ...(library.categories ? { categories: [...library.categories, SAMPLE_CATEGORY] } : {}),
    loadCategory: (category) =>
      category === SAMPLE_CATEGORY ? loadSamples(lang()) : library.loadCategory(category),
    // the editor's name in the interface language
    categoryLabel: (id) => (id === SAMPLE_CATEGORY ? label() : (library.categoryLabel?.(id) ?? id)),
    ...(ownSearch
      ? {
          loadSearchResources: (category: string) =>
            category === SAMPLE_CATEGORY
              ? Promise.resolve({} as SearchResources)
              : ownSearch(category),
        }
      : {}),
    loadNames: (category, code) =>
      category === SAMPLE_CATEGORY
        ? loadSampleNames(code)
        : (ownNames?.(category, code) ?? Promise.resolve({})),
  }
}

/**
 * A sample's file, fetched from its own address, named after the sample in `lang`, as a
 * new document's file (it has no place on disk yet).
 */
export async function sampleFile(
  meta: TemplateMeta,
  lang: string,
  fetcher: typeof fetch = fetch,
): Promise<OfficeFile> {
  if (!meta.artwork) throw new Error(`${meta.id} is not a sample`)
  const [response, names] = await Promise.all([fetcher(meta.artwork), loadSampleNames(lang)])
  if (!response.ok) throw new Error(`${meta.id}: HTTP ${response.status}`)
  const name = (names[meta.id] || meta.name).replace(/[\\/:*?"<>|]+/g, ' ').trim() || meta.id
  return {
    id: crypto.randomUUID(),
    name: `${name}.svg`,
    bytes: new Uint8Array(await response.arrayBuffer()),
    mimeType: 'image/svg+xml',
    lastModified: Date.now(),
  }
}
