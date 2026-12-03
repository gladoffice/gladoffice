// SPDX-License-Identifier: Apache-2.0
import { readFileSync, readdirSync } from 'node:fs'

const source = new URL('../templates/src/', import.meta.url)
const locales = new URL('../../apps/pdf/src/locales/', import.meta.url)
const read = (file) => JSON.parse(readFileSync(new URL(file, source), 'utf8'))

/**
 * Build the guide's offline search table from the template search lexicon.
 * @param {(term: string) => boolean} matches
 */
export async function buildGuideLexicon(matches) {
  /** @type {Record<string, number>} */
  const counts = read('lexicon-shards.json')
  /** @param {string} lang @returns {import('@gladoffice/artboard/search/expand').Lexicon[]} */
  const tables = (lang) =>
    Array.from({ length: counts[lang] }, (_, n) => read(`search/lexicon.${lang}.${n}.json`))
  const english = tables('en')
  /** @type {Map<string, string[]>} */
  const aliases = new Map()
  for (const table of english) {
    for (const [concept, terms] of Object.entries(table)) {
      const indexed = terms.filter(matches)
      if (indexed.length) aliases.set(concept, [...(aliases.get(concept) ?? []), ...indexed])
    }
  }

  /** @type {Map<string, Set<string>>} */
  const terms = new Map()
  const selected = new Map()
  for (const lang of Object.keys(counts)) {
    for (const table of lang === 'en' ? english : tables(lang)) {
      for (const [concept, words] of Object.entries(table)) {
        const keep = selected.get(concept) ?? (aliases.has(concept) || matches(concept))
        selected.set(concept, keep)
        if (!keep) continue
        let set = terms.get(concept)
        if (!set) terms.set(concept, (set = new Set()))
        for (const word of words) set.add(word)
      }
    }
  }

  // The template lexicon omits this PDF command. Use the editor's existing labels.
  if (matches('watermark')) {
    const labels = await Promise.all(
      readdirSync(locales)
        .filter((name) => name !== 'en.ts' && Object.hasOwn(counts, name.slice(0, -3)))
        .sort()
        .map(async (name) => {
          const { default: messages } = await import(new URL(name, locales).href)
          return messages['ribbon.layout.watermark']
        }),
    )
    terms.set('watermark', new Set([...(terms.get('watermark') ?? []), ...labels]))
  }

  return {
    terms: Object.fromEntries([...terms].map(([concept, words]) => [concept, [...words]])),
    aliases: Object.fromEntries(aliases),
  }
}
