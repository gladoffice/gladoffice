// SPDX-License-Identifier: Apache-2.0
/**
 * `@gladoffice/stylepick/picker`: the Style panel's and the picker's data (docs/spec/stylepick.md
 * 7.1). Code only: the app fetches `browsePath(lang)` and, on the first keystroke,
 * `searchPath(lang)`, and hands the files to `browse` and `searchDocs`.
 */
import { DATA_HASH } from '../engine/data-hash'
import { unpackSearch } from './pack'
import type { SearchDoc, SearchFile } from './types'

export { browse, KIND_USES, type PickerBrowse, type StyleChoice, type StyleSession } from './browse'
export type * from './types'
export { similarSubjects, subjectOf, subjectsNamed, type SubjectData } from './subjects'
export { BRIEF_LANGS, briefBucket, briefPath, styleBrief } from './brief'
export {
  DESCRIPTION_LANGS,
  DESCRIPTION_SERVED,
  descriptionPath,
  type DescriptionLang,
} from './descriptions'

/** `<hash>/picker/browse-<lang>.json` */
export const browsePath = (lang: string) => `${DATA_HASH}/picker/browse-${lang}.json`
/** `<hash>/picker/style-names-<lang>.json`: style id → name, a template preview's Style row */
export const styleNamesPath = (lang: string) => `${DATA_HASH}/picker/style-names-${lang}.json`
/** `<hash>/picker/search-<lang>.json` */
export const searchPath = (lang: string) => `${DATA_HASH}/picker/search-${lang}.json`

export const searchDocs = (file: SearchFile): SearchDoc[] => unpackSearch(file)
