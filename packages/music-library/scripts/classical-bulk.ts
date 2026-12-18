// SPDX-License-Identifier: Apache-2.0
/**
 * The cross-checked bulk import (docs/spec/music-library.md, Cross-checked bulk import):
 *
 *   bun scripts/classical-bulk.ts [--batch bulk1] [--jobs <file>] [--source <dir>]
 *   bun scripts/classical-bulk.ts --all [--source <dir>]
 *
 * `--all` re-imports every batch from its kept jobs, rewrites the MusicXML pack's index and
 * adds the pieces to the library: one command after an importer change.
 *
 * Each job names a decided piece: its meta, its primary encoding and the encodings that
 * verify it. A piece that passes is written as its MusicXML pack file (`library/scores/<id>.mxl`),
 * the `.gladmusic` made from that file (`<source>/<batch>/`), and `classical/<id>.json` and
 * `.repairs.json`; one that does not is listed as held with the reason. Then
 * `classical.ts --only <ids>` adds the taken pieces to the library.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  checkScore,
  explainHarmless,
  importMusicXml,
  keyName,
  markSungParts,
  musicXmlText,
  parseKey,
  parseMusicFile,
  restoreInstrument,
  serialize,
  type FreeLicense,
  type InterchangeNote,
  type Keyboard,
  type MusicDoc,
} from '@gladoffice/music-core'
import { CLASSICAL_SOURCE, addClassical, type ClassicalMeta, type Verification } from './classical'
import { CLASSICAL_LICENSE, derivedMoods } from './classical-batches'
import { crossCheck } from './cross-check'
import { PACKAGE } from './names'
import { scoreFile, sameNotes, writePack, type ScoreIdentity } from './classical-scores'
import { cutMeasures } from './movements'

/** One encoding of the movement: the primary, or one that verifies it. */
export interface BulkEncoding {
  /** the MusicXML or `.mxl` on disk */
  file: string
  corpus: 'pdmx' | 'openscore-lieder' | 'openscore-quartets' | 'hauptstimme' | 'mutopia'
  url: string
  license: FreeLicense
  /** the corpus, score id, title and archive path */
  edition: string
}

export interface BulkJob extends Omit<
  ClassicalMeta,
  'from' | 'license' | 'moods' | 'uses' | 'loopable'
> {
  work: string
  composer: string
  composerDied: number
  /** the year the work is dated or known published by (Wikidata), when known */
  published?: number
  /** the evidence for the US rule: publication by 1930 */
  publication: string
  primary: BulkEncoding
  /** cross-checked: the agreeing encoding; settled: the near pair and the third */
  checks: BulkEncoding[]
  /** parts a keyboard work plays on again (interchange.md, instrument restored to the original) */
  restore?: { part: string; to: Keyboard }[]
  /** one movement of a whole-work file: its bars, 1-based and inclusive (Movements) */
  cut?: { from: number; to: number }
  /** why the source's words are left out (a poet not known to have died by 1955; Song texts) */
  withoutWords?: string
}

const CURATED = new Set<BulkEncoding['corpus']>([
  'openscore-lieder',
  'openscore-quartets',
  'hauptstimme',
])
const NEAR = 0.95

const read = async (encoding: BulkEncoding) =>
  importMusicXml(new Uint8Array(readFileSync(encoding.file)))

/**
 * Why the job's verification does not hold, or none: the evidence the tier needs
 * (Cross-checked bulk import, Verification tiers).
 */
export async function verificationProblem(job: BulkJob, doc: MusicDoc): Promise<string | null> {
  const tier: Verification = job.verification
  const others = await Promise.all(job.checks.map(async (c) => (await read(c)).doc))
  if (tier === 'curated')
    return CURATED.has(job.primary.corpus) ? null : `${job.primary.corpus} is not a curated corpus`
  if (tier === 'single-source') return job.checks.length ? 'single-source with checks' : null
  if (tier === 'cross-checked') {
    const check = others[0] ? crossCheck(doc, others[0]) : null
    if (!check) return 'cross-checked without a second encoding'
    return check.agree ? null : `differs from the second encoding in bars ${check.bars.join(', ')}`
  }
  const [near, third] = others.map((other) => crossCheck(doc, other))
  if (!near || !third) return 'settled without a near pair and a third encoding'
  if (near.shared < NEAR) return `the pair shares ${(near.shared * 100).toFixed(1)} % of its notes`
  // every bar the pair differs in is one where the third agrees with the primary
  const open = near.bars.filter((bar) => third.bars.includes(bar))
  return open.length ? `no majority in bars ${open.join(', ')}` : null
}

const LETTER_CLASS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/**
 * The minor key a title names when the score carries its signature as a major key without
 * the mode and the last sounding bar's lowest note is its tonic, else null (Classical
 * pieces, Key): a movement of a minor work in the relative major keeps its key.
 */
export function titledMinorKey(name: string, doc: MusicDoc): string | null {
  const m = /\b([A-G])(?:[\s-]?(sharp|flat)|([#b♯♭]))?[\s-]+[Mm]inor\b/.exec(name)
  if (!m) return null
  const shift = /sharp|#|♯/.test(m[2] ?? m[3] ?? '') ? 1 : m[2] || m[3] ? -1 : 0
  const minor = parseKey(`${m[1]}${['b', '', '#'][shift + 1]} minor`)
  const major = parseKey(doc.global.key)
  if (!minor || major?.mode !== 'major' || minor.alteration !== major.alteration) return null
  const last = doc.sections.find((s) => s.id === doc.form.at(-1))?.bars ?? []
  for (let i = last.length - 1; i >= 0; i--) {
    // the bass of the final chord: the last note of every voice, not an earlier lower note
    const ends = new Map<string, number[]>()
    for (const [track, events] of Object.entries(last[i]!.notes))
      for (const e of events)
        if (e.pitch !== null) ends.set(`${track} ${e.voice ?? 1}`, [e.pitch, ...(e.chord ?? [])])
    const pitches = [...ends.values()].flat()
    if (pitches.length)
      return (Math.min(...pitches) - LETTER_CLASS[m[1]!]! - shift) % 12 === 0
        ? keyName(minor)
        : null
  }
  return null
}

export interface BulkResult {
  taken: string[]
  held: { id: string; why: string }[]
}

// The file on disk is the importer's own download, not a reference anyone else can follow: the
// record keeps the URL and edition.
const withoutFile = ({ file: _file, ...encoding }: BulkEncoding) => encoding

/** Imports every job that passes; writes nothing for a held one. */
export async function importBulk(
  jobs: BulkJob[],
  source = CLASSICAL_SOURCE,
  root = PACKAGE,
  today = new Date().toISOString().slice(0, 10),
  batch = 'bulk1',
): Promise<BulkResult> {
  const result: BulkResult = { taken: [], held: [] }
  for (const job of jobs) {
    const hold = (why: string) => result.held.push({ id: job.id, why })
    // a keyboard work on another instrument's staves gets its keyboard back in the source itself
    let text = await musicXmlText(new Uint8Array(readFileSync(job.primary.file)))
    const restored: InterchangeNote[] = []
    for (const { part, to } of job.restore ?? []) {
      const r = restoreInstrument(text, part, to)
      text = r.text
      restored.push(r.note)
    }
    if (job.cut) text = cutMeasures(text, job.cut.from, job.cut.to)
    let sung: string[] = []
    if (job.withoutWords) {
      ;({ text, parts: sung } = markSungParts(text))
      // not <lyric-font> or <lyric-language> in <defaults>
      text = text.replace(/<lyric(?=[\s>])[\s\S]*?<\/lyric>/g, '')
    }
    const sourceXml = new TextEncoder().encode(text)
    const imported0 = await importMusicXml(sourceXml)
    const original = { ...imported0, report: [...imported0.report, ...restored] }
    const report = explainHarmless(original.report)
    const open = report.filter((d) => !d.explained?.trim())
    if (open.length) {
      hold(
        `unexplained: ${[...new Set(open.map((d) => d.what.replace(/^\[measure [^\]]*\] /, '')))].join('; ')}`,
      )
      continue
    }
    const issues = checkScore(parseMusicFile(serialize(original.doc)))
    if (issues.length) {
      hold(`check: ${[...new Set(issues.map((i) => i.code))].join(', ')}`)
      continue
    }
    const problem = await verificationProblem(job, original.doc)
    if (problem) {
      hold(problem)
      continue
    }
    const identity: ScoreIdentity = {
      title: job.name,
      composer: job.composer,
      rights: `Public domain composition. Encoding: ${job.primary.license === 'CC0' ? 'CC0 1.0' : 'public domain'}, ${job.primary.url}. Changes by GladOffice: CC0 1.0.`,
      date: today,
      description: `${job.primary.edition}. Changes: ${[
        'the identification',
        ...(job.cut ? [`bars ${job.cut.from}-${job.cut.to} of the whole work (one movement)`] : []),
        ...(sung.length
          ? [`part${sung.length > 1 ? 's' : ''} ${sung.join(', ')} marked as a voice`]
          : []),
        ...(job.withoutWords ? [`the sung words left out (${job.withoutWords})`] : []),
        ...restored.map((n) => `part ${n.part}: ${n.what}`),
      ].join('; ')}${job.cut || job.withoutWords || restored.length ? '' : ' only'}.`,
    }
    const pack = await scoreFile(sourceXml, identity)
    const imported = await importMusicXml(pack)
    if (!sameNotes(imported.doc, original.doc)) {
      hold('the pack file does not import to the same notes')
      continue
    }
    const from = `${batch}/${job.id.replace(/^classical-/, '')}.gladmusic`
    const doc: MusicDoc = {
      ...imported.doc,
      meta: {
        ...imported.doc.meta,
        title: job.name,
        ...(job.primary.license === 'CC0'
          ? { license: 'CC0-1.0' }
          : { licenseText: 'Public domain' }),
        source: job.primary.url,
        transcription: {
          edition: job.primary.edition,
          deviations: explainHarmless([...imported.report, ...restored]),
          ...(job.checks.length
            ? {
                others: job.checks.map((c) => ({
                  url: c.url,
                  edition: c.edition,
                  license: c.license,
                })),
              }
            : {}),
        },
      },
    }
    const write = (path: string, bytes: string | Uint8Array) => {
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, bytes)
    }
    write(join(root, 'library', 'scores', `${job.id}.mxl`), pack)
    write(join(source, from), serialize(doc))
    const {
      primary,
      checks,
      composerDied,
      published,
      publication,
      restore,
      cut,
      withoutWords,
      ...meta
    } = job
    const key = job.key ?? titledMinorKey(job.name, doc) ?? undefined
    const classical: ClassicalMeta & { license: string } = {
      license: CLASSICAL_LICENSE,
      ...meta,
      ...(key ? { key } : {}),
      moods: derivedMoods(doc, key),
      uses: ['background', 'study'],
      loopable: false,
      from,
    }
    write(join(root, 'classical', `${job.id}.json`), `${JSON.stringify(classical, null, 2)}\n`)
    const record = {
      license: CLASSICAL_LICENSE,
      work: job.work,
      composer: job.composer,
      composerDied,
      ...(published ? { published } : {}),
      publication,
      ...(restore ? { restore } : {}),
      ...(cut ? { cut } : {}),
      ...(withoutWords ? { withoutWords } : {}),
      // a part the source names only by its id ("P1") is shown by its part (Track names)
      presentation: [
        ...Object.entries(job.trackNames ?? {}).map(([track, to]) => ({
          track,
          from: doc.tracks.find((t) => t.id === track)?.name ?? null,
          to,
          why: 'the source names the part only by its id',
        })),
        // a signature without its mode names its major key (Classical pieces, Key)
        ...(key
          ? [
              {
                field: 'key',
                from: doc.global.key,
                to: key,
                why: job.key
                  ? 'the source names no mode'
                  : 'the source names no mode; the title names the minor key and the last bar rests on its tonic',
              },
            ]
          : []),
      ],
      batch: `${batch} (owner decisions 2026-12-11)`,
      verification: job.verification,
      source: withoutFile(primary),
      checks: checks.map(withoutFile),
    }
    write(join(root, 'classical', `${job.id}.repairs.json`), `${JSON.stringify(record, null, 2)}\n`)
    result.taken.push(job.id)
  }
  return result
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const option = (name: string, fallback: string) => {
    const at = args.indexOf(name)
    return at >= 0 ? args[at + 1]! : fallback
  }
  const source = option('--source', CLASSICAL_SOURCE)
  // --all re-imports every batch from its kept jobs, then adds them all to the library
  const batches = args.includes('--all')
    ? readdirSync(source)
        .filter((d) => /^bulk\d+$/.test(d) && existsSync(join(source, d, 'jobs.json')))
        .sort()
    : [option('--batch', 'bulk1')]
  const taken: string[] = []
  for (const batch of batches) {
    const jobsFile = option('--jobs', join(source, batch, 'jobs.json'))
    if (!existsSync(jobsFile)) throw new Error(`No jobs file ${jobsFile}`)
    const result = await importBulk(
      JSON.parse(readFileSync(jobsFile, 'utf8')),
      source,
      PACKAGE,
      undefined,
      batch,
    )
    writeFileSync(join(dirname(jobsFile), 'result.json'), JSON.stringify(result, null, 1))
    console.log(`${batch}: taken ${result.taken.length}, held ${result.held.length}`)
    taken.push(...result.taken)
  }
  if (args.includes('--all')) {
    writePack()
    console.log(`Library: ${addClassical(source, undefined, taken).length} bulk pieces added`)
  }
}
