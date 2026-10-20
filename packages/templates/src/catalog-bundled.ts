// SPDX-License-Identifier: MIT
// Only dev servers and tests use module loaders; builds fetch category JSON files.
import type { SearchResources, TemplateMeta } from '@gladoffice/artboard'
import type { LayoutFeaturesRow } from '../scripts/layout-features.mjs'
// Raw JSON avoids turning multilingual dictionaries into thousands of JavaScript
// object properties during the development server's module transform.
const catalogues = import.meta.glob<string>('./catalog/*.json', {
  query: '?raw',
  import: 'default',
})
const searches = import.meta.glob<string>('./search/*.json', { query: '?raw', import: 'default' })
const layouts = import.meta.glob<string>('./layout/*.json', { query: '?raw', import: 'default' })
const library = import.meta.glob<string>('./library/*.json', { query: '?raw', import: 'default' })
export const category = async (id: string): Promise<TemplateMeta[]> =>
  JSON.parse(await catalogues[`./catalog/${id}.json`]!())
export const search = async (id: string): Promise<SearchResources> =>
  JSON.parse(await searches[`./search/${id}.json`]!())
export const lexicon = async (lang: string): Promise<Record<string, string[]>> =>
  JSON.parse(await searches[`./search/lexicon.${lang}.json`]!())
export const styleNames = async (lang: string): Promise<Record<string, string>> =>
  JSON.parse((await searches[`./search/styles.${lang}.json`]?.()) ?? '{}')
/** `<category>.<lang>` names; a category without names in that language has none */
export const names = async (key: string): Promise<Record<string, string>> =>
  JSON.parse((await catalogues[`./catalog/${key}.json`]?.()) ?? '{}')
/** `layout/<category>.json`: template id → encoded layout features */
export const layout = async (id: string): Promise<Record<string, LayoutFeaturesRow>> =>
  JSON.parse((await layouts[`./layout/${id}.json`]?.()) ?? '{}')
/** `library/<file>`: the picture library's browser index (IMAGES.md §12) */
export const libraryFile = async (file: string): Promise<unknown> => {
  const load = library[`./library/${file}`]
  if (!load) throw new Error(`library/${file}: not in the package`)
  return JSON.parse(await load())
}
