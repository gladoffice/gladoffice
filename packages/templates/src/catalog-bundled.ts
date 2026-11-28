// SPDX-License-Identifier: MIT
// Only dev servers and tests use module loaders. Builds fetch the files from the template site.
import type { SearchResources, TemplateMeta, UseNames } from '@gladoffice/artboard/model'
// Raw JSON avoids turning multilingual dictionaries into thousands of JavaScript
// object properties during the development server's module transform.
const catalogues = import.meta.glob<string>('./catalog/*.json', {
  query: '?raw',
  import: 'default',
})
const searches = import.meta.glob<string>('./search/*.json', { query: '?raw', import: 'default' })
const library = import.meta.glob<string>('./library/*.json', { query: '?raw', import: 'default' })
export const category = async (id: string): Promise<TemplateMeta[]> =>
  JSON.parse(await catalogues[`./catalog/${id}.json`]!())
export const search = async (id: string): Promise<SearchResources> =>
  JSON.parse(await searches[`./search/${id}.json`]!())
export const lexicon = async (lang: string, shard: number): Promise<Record<string, string[]>> =>
  JSON.parse(await searches[`./search/lexicon.${lang}.${shard}.json`]!())
export const lookNames = async (lang: string): Promise<Record<string, string>> =>
  JSON.parse((await searches[`./search/looks.${lang}.json`]?.()) ?? '{}')
export const useNames = async (lang: string): Promise<UseNames> =>
  JSON.parse((await searches[`./search/uses.${lang}.json`]?.()) ?? '{"groups":{},"uses":{}}')
/** `<category>.<lang>` names; a category without names in that language has none */
export const names = async (key: string): Promise<Record<string, string>> =>
  JSON.parse((await catalogues[`./catalog/${key}.json`]?.()) ?? '{}')
/** `library/<file>`: the image library's browser index (IMAGES.md §12) */
export const libraryFile = async (file: string): Promise<unknown> => {
  const load = library[`./library/${file}`]
  if (!load) throw new Error(`library/${file}: not in the package`)
  return JSON.parse(await load())
}
