// SPDX-License-Identifier: Apache-2.0
import { namesFirst, namesIndex, type NamesIndex } from '@gladoffice/i18n/search-rank'
import type { TemplateMeta } from '../types'

type Named = Pick<TemplateMeta, 'id' | 'name' | 'i18n'>

/** a names file's names by template id, in one language */
export type TemplateNames = Readonly<Record<string, string>>

export interface TemplateNamesFirst {
  /** the search's ids with the templates the query names first */
  (ids: readonly string[], query: string, lang: string, names?: TemplateNames): string[]
  /** build the names index of `lang` now (a search calls it while its search data loads) */
  prepare(lang: string, names?: TemplateNames): void
}

/**
 * The templates the query names first (docs/spec/editors/design.md, Templates › Names first),
 * for one catalogue: a names index over each template's name and its name in the interface
 * language (the catalogue's names file for that language, `names`, else the metadata's
 * `i18n`), built once for a language and its `names`.
 */
export function templateNamesFirst(metas: readonly Named[]): TemplateNamesFirst {
  let built: { lang: string; names?: TemplateNames; index: NamesIndex<string> } | undefined
  const indexFor = (lang: string, names?: TemplateNames) => {
    if (built?.lang !== lang || built.names !== names)
      built = {
        lang,
        names,
        index: namesIndex(
          metas.map((meta) => {
            const own = lang === 'en' ? undefined : (names?.[meta.id] ?? meta.i18n?.[lang]?.name)
            return [meta.id, own ? [meta.name, own] : [meta.name]] as const
          }),
        ),
      }
    return built.index
  }
  const order = (ids: readonly string[], query: string, lang: string, names?: TemplateNames) =>
    namesFirst(ids, query, indexFor(lang, names), lang)
  return Object.assign(order, {
    prepare: (lang: string, names?: TemplateNames) => void indexFor(lang, names),
  })
}
