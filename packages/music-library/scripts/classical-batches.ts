// SPDX-License-Identifier: Apache-2.0
/** Prepare the two ready-encoding batches (owner decision 2026-10-26), then run classical.ts. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { format, resolveConfig } from 'prettier'
import {
  checkScore,
  composersText,
  freeLicenseOf,
  type MusicDoc,
  type SourceRecord,
} from '@gladoffice/music-core'
import type { ClassicalPeriod } from '../src/catalog'
import {
  CLASSICAL_SOURCE,
  classicalMetas,
  type ClassicalMeta,
  type ReadyEncodingReview,
} from './classical'
import { composerNames } from '../src/composers'
import { readRegistry } from './composers'
import { PACKAGE } from './names'
import { bpmOf, readOutsideScore } from './import-core'

/** classical/*.json is score metadata, CC0-1.0 like the scores (owner decision, 2026-11-28) */
export const CLASSICAL_LICENSE = 'SPDX-License-Identifier: CC0-1.0'

type Batch = 'top200' | 'top500'
interface BatchPiece {
  id: string
  status: string
  work: string
  composer: string
  death_date: string
  first_publication_year: number
  pd: Record<string, unknown>
  source: SourceRecord & { provider?: string }
  artifacts: { score?: string; native?: string; input?: string; source_record?: string }
  imslp?: { info?: Record<string, string> }
  piano_version?: Record<string, unknown>
  attribution?: Record<string, unknown>
  original_instrumentation: string
  selected_section: string
}

const EXCLUDED = new Set([
  'pachelbel-canon',
  'traditional-mo-li-hua',
  'okano-furusato',
  'traditional-sakura',
])

export function selectReadyEncodings<T extends { id: string; status: string }>(
  batch: Batch,
  rows: T[],
): T[] {
  return rows.filter(
    (row) =>
      row.status === (batch === 'top200' ? 'needs review' : 'converted; needs review') &&
      !EXCLUDED.has(row.id),
  )
}

/** Missing catalogue periods, recorded explicitly rather than inferred from death dates. */
const PERIODS: Record<string, ClassicalPeriod> = {
  'Christian Petzold': 'baroque',
  'Johann Sebastian Bach': 'baroque',
  'George Frideric Handel': 'baroque',
  'Henry Purcell': 'baroque',
  'Ludwig van Beethoven': 'classical-era',
  'Wolfgang Amadeus Mozart': 'classical-era',
  'Muzio Clementi': 'classical-era',
  'Friedrich Kuhlau': 'classical-era',
  'Francisco Tárrega': 'romantic',
  'John Philip Sousa': 'romantic',
  'Scott Joplin': 'romantic',
  'Franz Schubert': 'romantic',
  'Antonín Dvořák': 'romantic',
  'Friedrich Burgmüller': 'romantic',
  'Frédéric Chopin': 'romantic',
  'Claude Debussy': 'romantic',
  'Charles L. Johnson': 'early-20th-century',
  'Edward MacDowell': 'romantic',
  'Felix Mendelssohn': 'romantic',
  'Robert Schumann': 'romantic',
  'Johann Strauss II': 'romantic',
  'Pyotr Ilyich Tchaikovsky': 'romantic',
  'Alexander Borodin': 'romantic',
  'Mikhail Glinka': 'romantic',
  'Edvard Grieg': 'romantic',
  'Nikolay Rimsky-Korsakov': 'romantic',
  'Léo Delibes': 'romantic',
  'Bedřich Smetana': 'romantic',
  'Carl Czerny': 'romantic',
  'Tom Turpin': 'romantic',
}
const FOLK = new Set([
  'gruber-silent-night',
  'mason-joy-world',
  'wade-adeste-fideles',
  'redner-bethlehem',
  'willis-midnight-clear',
  'liliuokalani-aloha',
  'monk-abide',
  'crosby-knapp-assurance',
  'dykes-eternal-father',
  'dykes-holy-holy',
  'elvey-crown-him',
  'smart-angels-realms',
  'okano-momiji',
])
const SOURCE_PERIODS: Record<string, ClassicalPeriod> = {
  Baroque: 'baroque',
  Classical: 'classical-era',
  Romantic: 'romantic',
  'Early 20th century': 'early-20th-century',
}

function periodOf(row: BatchPiece): ClassicalPeriod {
  if (FOLK.has(row.id)) return 'folk-traditional'
  const period = row.imslp?.info?.['Composer Time PeriodComp. Period']
  const result = (period && SOURCE_PERIODS[period]) || PERIODS[row.composer]
  if (!result) throw new Error(`${row.id}: no period`)
  return result
}

/** Only display typography changes; keep work/movement and historical piano-version labels. */
function titleOf(work: string): string {
  return work
    .replace(/\b(No\.|Op\.|K\.|D\.|S\.|L\.|B\.|Anh\.)(?=\d)/g, '$1 ')
    .replace(/\bplates?(?=\d)/g, '$& ')
    .replace(/\bcopyright(?=\d)/g, 'copyright ')
    .replace(/\(d(?=\d)/g, '(d. ')
}

/** Broad browsing moods from the main tempo and the mode (Classical pieces). */
export function derivedMoods(doc: MusicDoc, key = doc.global.key): string[] {
  const bpm = bpmOf(doc)
  return [
    bpm < 80 ? 'calm' : bpm >= 120 ? 'energetic' : 'flowing',
    /minor/.test(key) ? 'reflective' : 'bright',
  ]
}

/** The key correction an earlier run recorded, kept when the record is written again. */
function keptKeyEntry(id: string): unknown[] {
  const file = join(PACKAGE, 'classical', `${id}.repairs.json`)
  if (!existsSync(file)) return []
  const record = JSON.parse(readFileSync(file, 'utf8')) as { presentation?: { field?: string }[] }
  return (record.presentation ?? []).filter((entry) => entry.field === 'key')
}

const ALIAS_WHY =
  "one spelling per composer across the library (composer registry, owner 2026-10-31): the encoding's own spelling; the source list wrote the alias"

export async function prepareBatches(source = CLASSICAL_SOURCE): Promise<Record<Batch, number>> {
  const formatting = { ...(await resolveConfig(join(PACKAGE, 'package.json'))), parser: 'json' }
  const counts = { top200: 0, top500: 0 }
  const existing = new Map(classicalMetas().map((meta) => [meta.id, meta]))
  const registry = composerNames(readRegistry())
  for (const batch of ['top200', 'top500'] as const) {
    const rows = JSON.parse(readFileSync(join(source, batch, 'list.json'), 'utf8'))
      .pieces as BatchPiece[]
    for (const row of selectReadyEncodings(batch, rows)) {
      const from = join(batch, row.artifacts.score ?? row.artifacts.native!)
      const doc = readOutsideScore(readFileSync(join(source, from)))
      const license = freeLicenseOf(doc.meta)
      if (!doc.meta.source || !license) throw new Error(`${row.id}: no permitted source`)
      const transcription = doc.meta.transcription ?? { deviations: [] }
      const id = `classical-${row.id}`
      // one spelling per composer (Composer names): the registry's, for an alias too
      const composer = registry.get(row.composer)?.composer.name ?? row.composer
      const style = periodOf(row)
      const review: ReadyEncodingReview = {
        ownerDecision: '2026-10-26',
        batch,
        status: 'pending',
        scoreIssues: checkScore(doc),
        deviations: transcription.deviations,
      }
      const sourceNote = `${row.work}. ${row.original_instrumentation}; ${row.selected_section}. From ${transcription.edition ?? 'the source encoding'} (${license}).`
      const meta: ClassicalMeta = {
        id,
        popularity: existing.get(id)?.popularity,
        verification: existing.get(id)?.verification ?? 'single-source',
        name: existing.get(id)?.name ?? titleOf(row.work),
        work: row.work,
        composer,
        // the listener's description is curated (Classical pieces, Descriptions); the
        // source note keeps the scoring, selection and edition
        description: existing.get(id)?.description ?? sourceNote,
        sourceNote,
        style,
        // No mood tags in the source lists: derive broad browsing moods from their main
        // tempo and mode (the corrected key when the meta has one).
        moods: derivedMoods(doc, existing.get(id)?.key),
        uses: ['background', 'study'],
        loopable: false,
        from,
        ...(existing.get(id)?.key ? { key: existing.get(id)!.key } : {}),
      }
      const sourceText = readFileSync(
        join(source, batch, row.artifacts.source_record ?? `sources/${row.id}/SOURCE.txt`),
        'utf8',
      )
      const record = {
        license: CLASSICAL_LICENSE,
        work: row.work,
        composer,
        composerDeath: row.death_date,
        firstPublicationYear: row.first_publication_year,
        pd: row.pd,
        period: style,
        source: row.source,
        ...(row.piano_version ? { pianoVersion: row.piano_version } : {}),
        ...(row.attribution ? { attribution: row.attribution } : {}),
        credits: [row.composer, transcription.edition ?? row.source.edition, doc.meta.source],
        sourceRecord: sourceText,
        encoding: {
          batch,
          score: from,
          input: row.artifacts.input ?? null,
          method: 'ready machine-readable encoding; no OMR',
        },
        review,
        presentation: [
          { field: 'title', from: doc.meta.title, to: meta.name },
          ...(composersText(doc.meta) !== composer
            ? [{ field: 'composer', from: composersText(doc.meta) || null, to: composer }]
            : row.composer !== composer
              ? [{ field: 'composer', from: row.composer, to: composer, why: ALIAS_WHY }]
              : []),
          ...keptKeyEntry(id),
        ],
      }
      for (const [file, value] of [
        [`${id}.json`, meta],
        [`${id}.repairs.json`, record],
      ] as const)
        writeFileSync(
          join(PACKAGE, 'classical', file),
          await format(JSON.stringify({ license: CLASSICAL_LICENSE, ...value }), formatting),
        )
      counts[batch]++
    }
  }
  return counts
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--source')
  console.log(await prepareBatches(at >= 0 ? args[at + 1]! : CLASSICAL_SOURCE))
}
