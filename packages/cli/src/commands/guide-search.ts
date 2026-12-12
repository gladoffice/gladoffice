// SPDX-License-Identifier: Apache-2.0
import { queryExpansion } from '@gladoffice/artboard/search/expand'
import { foldDiacritics } from '@gladoffice/artboard/search/lexicon-shards.mjs'
import { shortDescription } from '@gladoffice/platform/op-catalog'
import type { JsonSchema, OpCatalog } from '../op-catalog'
import { readGuideLexicon } from '../resources'
import type { CommandResult } from '../result'

interface GuideTopic {
  domain: string
  topic: string
  group?: string
  text: string
  /** where to read on, when it is not guide(domain, topic): a command's help */
  guide?: string
}

interface Match {
  domain: string
  group: string | null
  op: string | null
  summary: string
  guide: string
}

interface Indexed {
  match: Match
  name: IndexedText
  group: IndexedText
  body: IndexedText
}

interface IndexedText {
  terms: Set<string>
  phrases: string
}

function words(text: string): string[] {
  return foldDiacritics(text.toLowerCase()).match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
}

/**
 * Keep identifiers whole as well as splitting them at camelCase, at a letter before a
 * digit (`addModel3d` is found by "3d") and at punctuation.
 */
function indexText(text: string): IndexedText {
  const original = words(text)
  const split = words(text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/(\p{L})(\d)/gu, '$1 $2'))
  return {
    terms: new Set([...original, ...split]),
    phrases: ` ${original.join(' ')} | ${split.join(' ')} `,
  }
}

function schemaText(schema: JsonSchema): string[] {
  return [
    ...Object.keys(schema.properties ?? {}),
    ...(typeof schema.description === 'string' ? [schema.description] : []),
    ...Object.values(schema).flatMap((value) =>
      value && typeof value === 'object' ? schemaText(value as JsonSchema) : [],
    ),
  ]
}

function firstLine(text: string): string | undefined {
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .match(/^\s*([^\s][^\n]*)/m)?.[1]
    ?.replace(/^#+\s+/, '')
}

function indexGuide(catalogs: OpCatalog[], topics: GuideTopic[]): Indexed[] {
  const entries = catalogs.flatMap(({ domain, ops }) =>
    ops.map((entry): Indexed => {
      const { group, op } = entry
      const note = [
        entry.available === false ? 'Editor-only.' : '',
        entry.note ?? firstLine(entry.doc ?? '') ?? entry.reason,
      ]
        .filter(Boolean)
        .join(' ')
      return {
        match: {
          domain,
          group,
          op,
          summary: shortDescription(note) ?? shortDescription(entry.signature) ?? op,
          guide: `guide(${JSON.stringify(domain)}, ${JSON.stringify(op)})`,
        },
        name: indexText([op, ...(entry.aliases ?? [])].join(' ')),
        group: indexText(group),
        body: indexText(
          [
            domain,
            entry.signature,
            entry.note,
            entry.reason,
            entry.doc,
            ...(entry.keys ?? []),
            ...(entry.schema ? schemaText(entry.schema) : []),
            ...(entry.examples ?? []),
          ].join(' '),
        ),
      }
    }),
  )
  const groupTopics: GuideTopic[] = catalogs.flatMap(({ domain, groups }) =>
    groups.flatMap(({ name, summary }) =>
      summary ? [{ domain, topic: name, group: name, text: summary }] : [],
    ),
  )
  return entries.concat(
    [...groupTopics, ...topics].map(({ domain, topic, group = null, text, guide }) => ({
      match: {
        domain,
        group,
        op: null,
        summary: shortDescription(firstLine(text)) ?? (topic || domain),
        guide:
          guide ??
          `guide(${[domain, topic]
            .filter(Boolean)
            .map((part) => JSON.stringify(part))
            .join(', ')})`,
      },
      name: indexText(topic || domain),
      group: indexText(''),
      body: indexText(`${domain} ${text}`),
    })),
  )
}

function termMatcher(entries: Indexed[]): (term: string) => boolean {
  const byWord = new Map<string, Set<string>>()
  for (const { name, group, body } of entries) {
    for (const { terms, phrases } of [name, group, body]) {
      for (const word of terms) {
        if (!byWord.has(word)) byWord.set(word, new Set())
        byWord.get(word)!.add(phrases)
      }
    }
  }
  return (term) => {
    const parts = words(term)
    const [first] = parts
    const candidates = first && byWord.get(first)
    if (!candidates) return false
    if (parts.length === 1) return true
    const phrase = ` ${parts.join(' ')} `
    for (const text of candidates) if (text.includes(phrase)) return true
    return false
  }
}

function prefixOf(word: string, terms: Set<string>): boolean {
  for (const term of terms) if (term.startsWith(word)) return true
  return false
}

function wordScore(word: string, { name, group, body }: Indexed): number {
  if (name.terms.has(word)) return 8
  if (prefixOf(word, name.terms)) return 6
  if (group.terms.has(word)) return 4
  if (prefixOf(word, group.terms)) return 3
  return prefixOf(word, body.terms) ? 1 : 0
}

export function createGuideSearch(load: () => Promise<[OpCatalog[], GuideTopic[]]>) {
  let index: Promise<Indexed[]> | undefined
  const loadIndex = () =>
    (index ??= load().then(([catalogs, topics]) => indexGuide(catalogs, topics)))
  const guideTermMatcher = async () => termMatcher(await loadIndex())
  const loadExpansion = async () => {
    const { terms, aliases } = await readGuideLexicon(guideTermMatcher)
    return { expansion: queryExpansion(terms), english: new Map(Object.entries(aliases)) }
  }
  let expand: ReturnType<typeof loadExpansion> | undefined

  async function search(query: string): Promise<CommandResult> {
    const text = query.replace(/[^\p{L}\p{M}\p{N}\s'’-]+/gu, ' ')
    const matches: Match[] = []
    if (words(text).length) {
      expand ??= loadExpansion()
      const [entries, { expansion, english }] = await Promise.all([loadIndex(), expand])
      // the words typed count too: the template lexicon drops a digit-led word it knows
      // ("3d") for its concepts, as it does for dates
      const alternatives = expansion.slots(text).map(({ text: typed, alts }) =>
        [...new Set([typed, ...alts])]
          .flatMap((term) => [term, ...(english.get(term) ?? [])])
          .map(words)
          .filter((terms) => terms.length),
      )
      const ranked = entries.flatMap((entry) => {
        let score = 0
        for (const slot of alternatives) {
          const best = Math.max(
            0,
            ...slot.map((terms) => Math.min(...terms.map((word) => wordScore(word, entry)))),
          )
          if (!best) return []
          score += best
        }
        return [{ match: entry.match, score }]
      })
      matches.push(
        ...ranked
          .sort((a, b) => b.score - a.score)
          .slice(0, 10)
          .map(({ match }) => match),
      )
    }

    if (!matches.length) {
      const hint = 'Run guide() with no arguments to browse domains and groups.'
      return { summary: `No guide matches. ${hint}`, detail: { matches, hint } }
    }
    const summary = matches
      .map(
        (match) =>
          `${[match.domain, match.group, match.op].filter(Boolean).join(' / ')} — ${match.summary}\n  ${match.guide}`,
      )
      .join('\n')
    return { summary, detail: { matches } }
  }
  return { guideTermMatcher, search }
}
