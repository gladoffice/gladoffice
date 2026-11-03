// SPDX-License-Identifier: Apache-2.0
// stylepick's picker behind the editors' one adapter (docs/spec/editors.md, Style picker,
// Design panel; stylepick.md 7.1): the only module that knows the picker entry's API. The entry is
// code only; each language's browse and search data are static files, read here.
import {
  browse,
  browsePath,
  searchDocs,
  searchPath,
  styleNamesPath,
  type BrowseFile,
  type SearchFile,
} from '@gladoffice/stylepick/picker'
import type { StyleBrowse } from '@gladoffice/artboard/style-picker'
import type { PickerModule } from './style-service'
import type { ReadData } from './stylepick-data'

/** The picker module over `read`: a language without its own file reads English. */
export function createPicker(read: ReadData): PickerModule {
  const inLanguage = async <T>(path: (lang: string) => string, locale: string): Promise<T> => {
    try {
      return (await read(path(locale))) as T
    } catch (error) {
      if (locale === 'en') throw error
      return (await read(path('en'))) as T
    }
  }
  return {
    browse: async (locale) =>
      browse(await inLanguage<BrowseFile>(browsePath, locale)) satisfies StyleBrowse,
    styleNames: (locale) => inLanguage<Record<string, string>>(styleNamesPath, locale),
    searchDocs: async (locale) => searchDocs(await inLanguage<SearchFile>(searchPath, locale)),
  }
}
