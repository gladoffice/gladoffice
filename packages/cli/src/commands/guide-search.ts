// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { lexiconExpander, type Lexicon } from '@gladoffice/artboard/search/expand'
import { foldDiacritics, lexiconBucket } from '@gladoffice/artboard/search/lexicon-shards.mjs'
import { shortDescription } from '@gladoffice/platform/op-catalog'
import type { JsonSchema, OpCatalog } from '../op-catalog'
import { searchLexiconDir } from '../resources'
import type { CommandResult } from '../result'

interface GuideTopic {
  domain: string
  topic: string
  group?: string
  text: string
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
  name: Set<string>
  group: Set<string>
  body: Set<string>
}

function words(text: string): string[] {
  return foldDiacritics(text.toLowerCase()).match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
}

/** Keep identifiers whole as well as splitting them at camelCase and punctuation. */
function indexWords(text: string): Set<string> {
  return new Set([...words(text), ...words(text.replace(/([a-z0-9])([A-Z])/g, '$1 $2'))])
}

function descriptions(schema: JsonSchema): string[] {
  return [
    ...(typeof schema.description === 'string' ? [schema.description] : []),
    ...Object.values(schema).flatMap((value) =>
      value && typeof value === 'object' ? descriptions(value as JsonSchema) : [],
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
        name: indexWords([op, ...(entry.aliases ?? [])].join(' ')),
        group: indexWords(group),
        body: indexWords(
          [
            domain,
            entry.signature,
            entry.note,
            entry.reason,
            entry.doc,
            ...(entry.schema ? descriptions(entry.schema) : []),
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
    [...groupTopics, ...topics].map(({ domain, topic, group = null, text }) => ({
      match: {
        domain,
        group,
        op: null,
        summary: shortDescription(firstLine(text)) ?? (topic || domain),
        guide: `guide(${[domain, topic]
          .filter(Boolean)
          .map((part) => JSON.stringify(part))
          .join(', ')})`,
      },
      name: indexWords(topic || domain),
      group: new Set<string>(),
      body: indexWords(`${domain} ${text}`),
    })),
  )
}

function expandLexicon() {
  const dir = searchLexiconDir()
  const counts = JSON.parse(readFileSync(join(dir, 'lexicon-shards.json'), 'utf8')) as Record<
    string,
    number
  >
  return lexiconExpander(counts, async (lang, bucket) => {
    const table = JSON.parse(
      readFileSync(join(dir, 'search', `lexicon.${lang}.${bucket}.json`), 'utf8'),
    ) as Lexicon
    // The template lexicon omits this PDF command. Use the existing editor label as a term.
    const { pdfWatermarkLabel } = await import('@gladoffice/pdf/headless')
    const label = await pdfWatermarkLabel(lang)
    if (label && lexiconBucket(label, counts[lang]!) === bucket)
      table.watermark = [...(table.watermark ?? []), label]
    return table
  })
}

function prefixOf(word: string, terms: Set<string>): boolean {
  for (const term of terms) if (term.startsWith(word)) return true
  return false
}

function wordScore(word: string, { name, group, body }: Indexed): number {
  if (name.has(word)) return 8
  if (prefixOf(word, name)) return 6
  if (group.has(word)) return 4
  if (prefixOf(word, group)) return 3
  return prefixOf(word, body) ? 1 : 0
}

export function createGuideSearch(load: () => Promise<[OpCatalog[], GuideTopic[]]>) {
  let index: Promise<Indexed[]> | undefined
  let expand: ReturnType<typeof expandLexicon> | undefined

  return async (query: string): Promise<CommandResult> => {
    const text = query.replace(/[^\p{L}\p{M}\p{N}\s'’-]+/gu, ' ')
    const matches: Match[] = []
    if (words(text).length) {
      expand ??= expandLexicon()
      index ??= load().then(([catalogs, topics]) => indexGuide(catalogs, topics))
      const [entries, slots] = await Promise.all([index, expand(text, 'en')])
      const alternatives = slots.map(({ alts }) => alts.map(words).filter((terms) => terms.length))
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
}
