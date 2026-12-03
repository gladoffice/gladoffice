// SPDX-License-Identifier: Apache-2.0
/**
 * Piece names and descriptions for translators (docs/spec/music-library.md, Translations):
 *
 *   bun scripts/translations.ts extract --lang fr|zh|es|ja|ko --out <dir> [--batch k/N]
 *   bun scripts/translations.ts apply <file|dir>
 *   bun scripts/translations.ts status
 *
 * `extract` writes the pieces still without a current translation in that language, each
 * with its English name and description, its style and moods for context, and the rules;
 * the translator fills `name` and `description`. `apply` checks a finished batch, keeps
 * each translation with the hash of its English (a renamed piece is offered again), then
 * rewrites `library/i18n/` (zh-TW generated from zh) and the catalogue's `nameLangs`.
 * zh-TW is never translated.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readIndex, writeIndex } from './library-files'
import {
  LICENSE,
  TRANSLATED,
  nameHash,
  loadLyricsDeliveries,
  readTranslations,
  sourceHash,
  translationPath,
  type TranslationFile,
} from './names'

const LANGUAGE: Record<(typeof TRANSLATED)[number], string> = {
  fr: 'French',
  zh: 'Simplified Chinese',
  es: 'Spanish',
  ja: 'Japanese',
  ko: 'Korean',
}

export const RULES = [
  'Each entry is a piece of instrumental music in a library. Fill `name` and `description` in the target language; leave `source` as it is.',
  'The name is a short, evocative title, as a music library or streaming service would show it in that language: natural, not word for word, at most about 40 characters (CJK: about 16). No quotation marks around it, no trailing full stop.',
  'Names ending in Reprise, Revisited, Variation, Encore, Echoes, Afterglow, Interlude or Refrain mark a second piece with the same first words: translate the word too, so the two names stay different.',
  'The description is one sentence for a listener choosing music: keep what it says about instruments, mood and uses, in the usual words of that language. Instrument names follow common usage (electric piano, synth pad, strings).',
  'Never translate GladOffice or other brand names. Keep numbers as digits.',
  'Chinese and Japanese: no space between CJK characters and Latin letters or digits. Simplified Chinese quotes with “ ” and ‘ ’; Japanese uses 「」. Write Simplified Chinese only; Traditional Chinese is generated.',
  'French: a non-breaking space (U+00A0) before : ; ! ? and inside « ».',
  'Style and moods are context only; do not add them to the name.',
  'A name already filled in is the current translation of an unchanged name: keep it unless it is wrong.',
  "Classical pieces lead with the name listeners in the target language know best, then an em dash and the formal title with local punctuation. Retain the original-language title when usual. Localize keys and opus labels, keep catalogue numbers and movement distinctions, and include no composer or edition credits. Classical titles may equal the source and exceed the generated originals' title-length limits.",
]

interface BatchEntry {
  id: string
  source: { name: string; description: string }
  context: { style: string; moods: string[] }
  name: string
  description: string
}
interface Batch {
  license: string
  lang: string
  language: string
  rules: string[]
  pieces: BatchEntry[]
}

function flags(argv: string[]): { args: string[]; flags: Record<string, string> } {
  const args: string[] = []
  const options: Record<string, string> = {}
  for (let i = 0; i < argv.length; i++)
    if (argv[i]!.startsWith('--')) options[argv[i]!.slice(2)] = argv[++i] ?? ''
    else args.push(argv[i]!)
  return { args, flags: options }
}

function isTranslated(lang: string): lang is (typeof TRANSLATED)[number] {
  return (TRANSLATED as readonly string[]).includes(lang)
}

function extract(options: Record<string, string>): void {
  const lang = options.lang ?? ''
  if (!isTranslated(lang)) throw new Error(`--lang must be one of ${TRANSLATED.join(', ')}`)
  if (!options.out) throw new Error('--out <dir> is required')
  const { catalog, descriptions } = readIndex()
  const done = readTranslations(lang).pieces
  const styles = new Map(catalog.styles.map((style) => [style.id, style]))
  let pieces = catalog.pieces.filter((piece) => {
    const entry = done[piece.id]
    return !entry || entry.source !== sourceHash(piece.name, descriptions[piece.id] ?? '')
  })
  const [k, n] = (options.batch ?? '1/1').split('/').map(Number)
  if (!k || !n || k > n) throw new Error('--batch is k/N with 1 ≤ k ≤ N')
  pieces = pieces.filter((_, i) => i % n === k - 1)
  const batch: Batch = {
    license: LICENSE,
    lang,
    language: LANGUAGE[lang],
    rules: RULES,
    pieces: pieces.map((piece) => ({
      id: piece.id,
      source: { name: piece.name, description: descriptions[piece.id] ?? '' },
      context: {
        style: styles.get(piece.style)?.name ?? piece.style,
        moods: piece.moods,
      },
      // a name still current (only its description changed) comes filled in
      name: done[piece.id]?.nameSource === nameHash(piece.name) ? done[piece.id]!.name : '',
      description: '',
    })),
  }
  mkdirSync(options.out, { recursive: true })
  const file = join(options.out, n > 1 ? `${lang}-${k}.json` : `${lang}.json`)
  writeFileSync(file, `${JSON.stringify(batch, null, 2)}\n`)
  console.log(`${file}: ${batch.pieces.length} pieces in ${batch.language}`)
}

/** Problems with a finished entry, or none. */
export function entryProblems(entry: BatchEntry, lang: string): string[] {
  const problems: string[] = []
  const name = entry.name?.trim() ?? ''
  const description = entry.description?.trim() ?? ''
  if (!name) problems.push('empty name')
  if (!description) problems.push('empty description')
  if (/[\n\r]/.test(name + description)) problems.push('a line break')
  if (/^["“«「].*["”»」]$/.test(name)) problems.push('quotes around the name')
  const cjk = lang === 'zh' || lang === 'ja' || lang === 'ko'
  const classical = entry.id.startsWith('classical-')
  if (!classical && [...name].length > (cjk ? 24 : 60)) problems.push('name too long')
  if (!classical && name === entry.source.name && lang !== 'en')
    problems.push('name left in English')
  return problems
}

function apply(target: string): void {
  // the lyrics deliveries are checked before anything is written (Lyrics)
  const lyrics = loadLyricsDeliveries()
  const paths = statSync(target).isDirectory()
    ? readdirSync(target)
        .filter((file) => file.endsWith('.json'))
        .map((file) => join(target, file))
    : [target]
  const { catalog, descriptions } = readIndex()
  const current = new Map(catalog.pieces.map((piece) => [piece.id, piece]))
  let failed = 0
  for (const path of paths) {
    const batch = JSON.parse(readFileSync(path, 'utf8')) as Batch
    if (!isTranslated(batch.lang)) throw new Error(`${path}: unknown language ${batch.lang}`)
    const file: TranslationFile = readTranslations(batch.lang)
    let written = 0
    for (const entry of batch.pieces) {
      const piece = current.get(entry.id)
      const english = piece && { name: piece.name, description: descriptions[piece.id] ?? '' }
      const problems = entryProblems(entry, batch.lang)
      if (!english) problems.push('no such piece')
      else if (
        english.name !== entry.source.name ||
        english.description !== entry.source.description
      )
        problems.push('the English changed since the batch was made')
      if (problems.length) {
        failed++
        console.error(`${path} ${entry.id}: ${problems.join(', ')}`)
        continue
      }
      file.pieces[entry.id] = {
        name: entry.name.trim(),
        description: entry.description.trim(),
        source: sourceHash(english!.name, english!.description),
      }
      written++
    }
    const sorted: TranslationFile = {
      license: LICENSE,
      pieces: Object.fromEntries(
        Object.entries(file.pieces).sort(([a], [b]) => a.localeCompare(b)),
      ),
    }
    mkdirSync(join(translationPath(batch.lang), '..'), { recursive: true })
    writeFileSync(translationPath(batch.lang), `${JSON.stringify(sorted, null, 1)}\n`)
    console.log(`${path}: ${written} ${batch.lang} translations written`)
  }
  const sizes = writeIndex(catalog, descriptions, undefined, lyrics)
  for (const names of sizes.names)
    console.log(
      `library/i18n/${names.lang}.json: ${names.pieces} pieces, ${(names.brotli / 1024).toFixed(1)} KiB Brotli`,
    )
  if (failed) {
    console.error(`${failed} entries were not applied; fix them and apply again.`)
    process.exitCode = 1
  }
}

function status(): void {
  const { catalog, descriptions } = readIndex()
  for (const lang of TRANSLATED) {
    const { pieces } = readTranslations(lang)
    const current = catalog.pieces.filter(
      (piece) => pieces[piece.id]?.source === sourceHash(piece.name, descriptions[piece.id] ?? ''),
    ).length
    console.log(`${lang}: ${current} of ${catalog.pieces.length} current`)
  }
}

if (import.meta.main) {
  const [command, ...rest] = process.argv.slice(2)
  const { args, flags: options } = flags(rest)
  if (command === 'extract') extract(options)
  else if (command === 'apply' && args[0] && existsSync(args[0])) apply(args[0])
  else if (command === 'status') status()
  else {
    console.error(
      'usage: translations.ts extract --lang fr|zh|es|ja|ko --out <dir> [--batch k/N] | apply <file|dir> | status',
    )
    process.exitCode = 2
  }
}
