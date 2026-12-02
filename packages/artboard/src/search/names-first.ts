// SPDX-License-Identifier: Apache-2.0
import { namesFirst, namesIndex, type NamesIndex } from '@gladoffice/i18n/search-rank'
import type { TemplateMeta } from '../types'

type Named = Pick<TemplateMeta, 'id' | 'name' | 'i18n'>

/** a names file's names by template id, in one language */
export type TemplateNames = Readonly<Record<string, string>>

export interface TemplateNamesFirst {
  /**
   * the search's ids with the templates the query names first, and the templates whose name in
   * `names` the query names that the search did not find, in their tier
   */
  (ids: readonly string[], query: string, lang: string, names?: TemplateNames): string[]
  /** build the names index of `lang` now (a search calls it while its search data loads) */
  prepare(lang: string, names?: TemplateNames): void
}

interface Built {
  lang: string
  names?: TemplateNames
  /** every template's name and its name in `lang` */
  index: NamesIndex<string>
  /** the names of `names` alone, which the search index does not hold */
  file?: NamesIndex<string>
}

/**
 * The templates the query names first (docs/spec/editors/design.md, Templates › Names first),
 * for one catalogue: a names index over each template's name and its name in the interface
 * language (the catalogue's names file for that language, `names`, else the metadata's
 * `i18n`), built once for a language and its `names`. A template whose name in `names` the
 * query names is added when the search did not find it (the names files are not in the
 * search index; owner decision, 2026-12-02).
 */
export function templateNamesFirst(metas: readonly Named[]): TemplateNamesFirst {
  const position = new Map(metas.map((meta, at) => [meta.id, at]))
  let built: Built | undefined
  const indexFor = (lang: string, names?: TemplateNames): Built => {
    if (built?.lang !== lang || built.names !== names) {
      const own = lang === 'en' ? undefined : names
      built = {
        lang,
        names,
        index: namesIndex(
          metas.map((meta) => {
            const name = lang === 'en' ? undefined : (own?.[meta.id] ?? meta.i18n?.[lang]?.name)
            return [meta.id, name ? [meta.name, name] : [meta.name]] as const
          }),
        ),
        file: own
          ? namesIndex(
              metas.flatMap((meta) => {
                const name = own[meta.id]
                return name ? [[meta.id, [name]] as const] : []
              }),
            )
          : undefined,
      }
    }
    return built
  }
  const order = (ids: readonly string[], query: string, lang: string, names?: TemplateNames) => {
    const { index, file } = indexFor(lang, names)
    const found = new Set(ids)
    const added = file
      ? [...file.tiers(query, lang).keys()]
          .filter((id) => !found.has(id))
          .sort((a, b) => position.get(a)! - position.get(b)!)
      : []
    return namesFirst(added.length ? [...ids, ...added] : ids, query, index, lang)
  }
  return Object.assign(order, {
    prepare: (lang: string, names?: TemplateNames) => void indexFor(lang, names),
  })
}
