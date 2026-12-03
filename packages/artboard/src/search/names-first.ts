// SPDX-License-Identifier: Apache-2.0
import {
  buildNamesIndex,
  namesFirst,
  namesQuery,
  type NamesIndex,
} from '@gladoffice/i18n/search-rank'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'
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
  /**
   * build the names index of `lang` now, in slices that yield to the event loop (a search
   * calls it while its search data loads)
   */
  prepare(lang: string, names?: TemplateNames): Promise<void>
}

interface Built {
  /** every template's names: its name, its English name and its name in the language */
  index: NamesIndex<string>
  /** the names of `names` alone, which the search index does not hold */
  file?: NamesIndex<string>
}

/**
 * The templates the query names first (docs/spec/editors/design.md, Templates › Names first),
 * for one catalogue: a names index over each template's name, its English name and its name in
 * the interface language (the catalogue's names file for that language, `names`, and the
 * metadata's `i18n`), built once for a language and its `names`. A template whose name in
 * `names` the query names is added when the search did not find it (the names files are not in
 * the search index; owner decision, 2026-12-02).
 */
export function templateNamesFirst(metas: readonly Named[]): TemplateNamesFirst {
  const position = new Map(metas.map((meta, at) => [meta.id, at]))
  let built:
    { lang: string; names?: TemplateNames; steps: Generator<void, Built, void> } | undefined
  let done: Built | undefined

  function* build(lang: string, names?: TemplateNames): Generator<void, Built, void> {
    const own = lang === 'en' ? undefined : names
    // each template's names are read as its slice is indexed, never the catalogue's at once
    function* entries() {
      for (const meta of metas) {
        const all = [meta.name, meta.i18n?.en?.name]
        if (lang !== 'en') all.push(own?.[meta.id], meta.i18n?.[lang]?.name)
        yield [meta.id, all.filter((name): name is string => !!name)] as const
      }
    }
    function* fileEntries(names: TemplateNames) {
      for (const meta of metas) {
        const name = names[meta.id]
        if (name) yield [meta.id, [name]] as const
      }
    }
    const index = yield* buildNamesIndex(entries())
    const file = own ? yield* buildNamesIndex(fileEntries(own)) : undefined
    return { index, file }
  }
  /** the build of `lang` and `names`, started if another is under way or done */
  const start = (lang: string, names?: TemplateNames) => {
    if (built?.lang !== lang || built.names !== names) {
      built = { lang, names, steps: build(lang, names) }
      done = undefined
    }
    return built
  }
  /** the rest of the build at once */
  const finish = (lang: string, names?: TemplateNames): Built => {
    const own = start(lang, names)
    if (!done)
      for (;;) {
        const step = own.steps.next()
        if (step.done) {
          if (built === own) done = step.value
          return step.value
        }
      }
    return done
  }
  const order = (ids: readonly string[], query: string, lang: string, names?: TemplateNames) => {
    if (!namesQuery(query, lang)) return [...ids]
    const { index, file } = finish(lang, names)
    const found = new Set(ids)
    const added = file
      ? [...file.tiers(query, lang).keys()]
          .filter((id) => !found.has(id))
          .sort((a, b) => position.get(a)! - position.get(b)!)
      : []
    return namesFirst(added.length ? [...ids, ...added] : ids, query, index, lang)
  }
  return Object.assign(order, {
    async prepare(lang: string, names?: TemplateNames) {
      const own = start(lang, names)
      while (built === own && !done) {
        const step = own.steps.next()
        if (step.done) done = step.value
        // the page paints and takes input between slices
        else await yieldToMain()
      }
    },
  })
}
