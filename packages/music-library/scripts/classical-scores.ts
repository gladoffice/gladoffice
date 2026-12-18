// SPDX-License-Identifier: Apache-2.0
/**
 * The MusicXML pack (docs/spec/music-library.md, MusicXML pack):
 *
 *   bun scripts/classical-scores.ts
 *
 * A piece's score file is its source MusicXML with the identification rewritten (the
 * piece's name, composer, rights and what changed); `library/scores/` holds one `.mxl` per piece and
 * a README.txt, and `classical/scores.json` lists them for the catalogue.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  composersText,
  exportMusicXml,
  importMusicXml,
  musicXmlText,
  mxlFile,
  parseMusicFile,
  type MusicDoc,
} from '@gladoffice/music-core'
import { escapeMarkup as x } from '@gladoffice/platform/escape'
import { AI_TRANSCRIBED, CLASSICAL_SOURCE, classicalMetas } from './classical'
import { CLASSICAL_LICENSE } from './classical-batches'
import { PACKAGE } from './names'

export interface ScoreIdentity {
  title: string
  composer: string
  rights: string
  /** YYYY-MM-DD */
  date: string
  /** the source and what changed */
  description: string
  /** the public-domain print an AI read the notes from (AI-transcribed pieces) */
  aiTranscribedFrom?: string
}

// a fixed time keeps a rebuilt score file byte for byte the same
const MTIME = new Date('2026-12-11T00:00:00Z')

/** The source MusicXML (plain or `.mxl`) as a pack file with the piece's identification. */
export async function scoreFile(input: Uint8Array, identity: ScoreIdentity): Promise<Uint8Array> {
  const text = await musicXmlText(input)
  const open = /<score-partwise\b[^>]*>/.exec(text)
  const partList = text.indexOf('<part-list')
  if (!open || partList < 0) throw new Error('Not a partwise MusicXML score')
  const head = text.slice(open.index + open[0].length, partList)
  // the encoder's declarations of what the file writes stay true
  const supports = head.match(/<supports\b[^>]*\/>/g) ?? []
  const kept = head
    .replace(/<work>[\s\S]*?<\/work>/, '')
    .replace(/<movement-number>[\s\S]*?<\/movement-number>/, '')
    .replace(/<movement-title>[\s\S]*?<\/movement-title>/, '')
    .replace(/<identification>[\s\S]*?<\/identification>/, '')
  const description = identity.aiTranscribedFrom
    ? `${AI_TRANSCRIBED}: ${identity.aiTranscribedFrom}. ${identity.description}`
    : identity.description
  const identification =
    `\n  <work><work-title>${x(identity.title)}</work-title></work>` +
    `\n  <movement-title>${x(identity.title)}</movement-title>` +
    `\n  <identification>` +
    `<creator type="composer">${x(identity.composer)}</creator>` +
    `<rights>${x(identity.rights)}</rights>` +
    `<encoding><software>GladOffice</software><encoding-date>${identity.date}</encoding-date>` +
    `<encoding-description>${x(description)}</encoding-description>${supports.join('')}</encoding>` +
    `</identification>`
  const score =
    text.slice(0, open.index + open[0].length) + identification + kept + text.slice(partList)
  return mxlFile(score, { mtime: MTIME })
}

/** Whether two scores hold the same notes in every bar of every track, tracks paired in order. */
export function sameNotes(a: MusicDoc, b: MusicDoc): boolean {
  // words are not notes: their lyric versions are named by the library, not the source; nor
  // are kept MusicXML elements (`extra`), which a piece made before 2.1 does not have; nor are
  // track ids, which a MusicXML import writes as track1, track2… (MusicXML pack, Tracks matched
  // in order)
  const notes = (doc: MusicDoc) => {
    const order = new Map(doc.tracks.map((t, i) => [t.id, String(i)]))
    return JSON.stringify([
      doc.tracks.map((t) => t.kind),
      doc.form,
      doc.sections.map((s) =>
        s.bars.map((bar) =>
          Object.fromEntries(
            Object.entries(bar.notes).map(([track, events]) => [
              order.get(track) ?? `?${track}`,
              events.map(({ lyric: _, extra: _x, ...event }) => event),
            ]),
          ),
        ),
      ),
    ])
  }
  return notes(a) === notes(b)
}

/**
 * The existing classical pieces' score files (MusicXML pack, Existing pieces): the recorded
 * source MusicXML where it imports to the library piece's notes, else the piece exported from
 * its `.gladmusic`, marked so; a piece neither gives exactly is left out and listed.
 */
export async function existingScores(
  source: string,
  root = PACKAGE,
  today = new Date().toISOString().slice(0, 10),
  only?: ReadonlySet<string>,
): Promise<{ routes: Record<string, 'source' | 'export'>; missing: string[] }> {
  const inputs = new Map<string, { input: string; format: string; dir: string }>()
  for (const batch of ['top200', 'top500']) {
    const file = join(source, batch, 'sources', 'inputs.json')
    if (!existsSync(file)) continue
    for (const job of JSON.parse(readFileSync(file, 'utf8')))
      inputs.set(job.id, { ...job, dir: join(source, batch) })
  }
  const routes: Record<string, 'source' | 'export'> = {}
  const missing: string[] = []
  for (const meta of classicalMetas(root)) {
    if (/^bulk\d/.test(meta.from) || (only && !only.has(meta.id))) continue
    const piece = parseMusicFile(
      readFileSync(join(root, 'library', 'pieces', `${meta.id}.gladmusic`)),
    )
    const job = inputs.get(meta.id.replace(/^classical-/, ''))
    const identity = (description: string): ScoreIdentity => ({
      title: meta.name,
      composer: meta.composer ?? composersText(piece.meta),
      rights: `Public domain composition. Encoding: ${piece.meta.license === 'CC0-1.0' ? 'CC0 1.0' : 'public domain'}, ${piece.meta.source ?? 'see the GladOffice music library'}. Changes by GladOffice: CC0 1.0.`,
      date: today,
      description,
      ...(meta.aiTranscribedFrom ? { aiTranscribedFrom: meta.aiTranscribedFrom } : {}),
    })
    const edition = piece.meta.transcription?.edition ?? 'the recorded source'
    const tries: [route: 'source' | 'export', bytes: Uint8Array, description: string][] = []
    if (job?.format === 'musicxml')
      tries.push([
        'source',
        new Uint8Array(readFileSync(join(job.dir, job.input))),
        `${edition}. Changes: the identification only.`,
      ])
    tries.push([
      'export',
      new TextEncoder().encode(exportMusicXml(piece).text),
      `Generated from the playback version (the GladOffice music library's .gladmusic); accidental spelling inferred. Source: ${edition}.`,
    ])
    let done = false
    for (const [route, bytes, description] of tries) {
      const pack = await scoreFile(bytes, identity(description))
      if (!sameNotes((await importMusicXml(pack)).doc, piece)) continue
      writeFileSync(join(root, 'library', 'scores', `${meta.id}.mxl`), pack)
      routes[meta.id] = route
      done = true
      break
    }
    if (done) continue
    missing.push(meta.id)
    // a score file from an earlier run that no longer gives the piece's notes goes
    const stale = join(root, 'library', 'scores', `${meta.id}.mxl`)
    if (existsSync(stale)) unlinkSync(stale)
  }
  return { routes, missing }
}

export interface ScoreIndex {
  license: string
  /** piece id → its score file */
  scores: Record<string, { bytes: number; sha256: string; route: 'source' | 'cluster' | 'export' }>
}

/** Writes the pack's README.txt and `classical/scores.json` from the `.mxl` files in `library/scores/`. */
export function writePack(
  root = PACKAGE,
  routes: Record<string, ScoreIndex['scores'][string]['route']> = {},
): ScoreIndex {
  // served with the library, a packed group outside git (MusicXML pack, Outside git)
  const folder = join(root, 'library', 'scores')
  const ids = existsSync(folder)
    ? readdirSync(folder)
        .filter((f) => f.endsWith('.mxl'))
        .map((f) => f.slice(0, -4))
        .sort()
    : []
  // the browser's own MusicXML export would lose the AI label (AI-transcribed pieces)
  const unpacked = classicalMetas(root).filter((m) => m.aiTranscribedFrom && !ids.includes(m.id))
  if (unpacked.length)
    throw new Error(
      `AI-transcribed pieces without a score file: ${unpacked.map((m) => m.id).join(', ')}`,
    )
  const old: ScoreIndex | null = existsSync(join(root, 'classical', 'scores.json'))
    ? JSON.parse(readFileSync(join(root, 'classical', 'scores.json'), 'utf8'))
    : null
  const index: ScoreIndex = { license: CLASSICAL_LICENSE, scores: {} }
  const lines: string[] = []
  for (const id of ids) {
    const bytes = new Uint8Array(readFileSync(join(folder, `${id}.mxl`)))
    const route = routes[id] ?? old?.scores[id]?.route ?? 'source'
    index.scores[id] = {
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      route,
    }
    const meta = JSON.parse(readFileSync(join(root, 'classical', `${id}.json`), 'utf8'))
    lines.push(`${id}.mxl\t${meta.name}\t${meta.composer ?? ''}`)
  }
  const readme = [
    'GladOffice classical scores (MusicXML)',
    '',
    'The compositions are in the public domain. Each file is the source encoding the',
    'GladOffice music library piece was made from; its identification names the source and its',
    'licence (CC0 or public domain). Changes by GladOffice are dedicated to the public domain',
    'under CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/).',
    '',
    ...lines,
    '',
  ].join('\n')
  writeFileSync(join(folder, 'README.txt'), readme)
  writeFileSync(join(root, 'classical', 'scores.json'), `${JSON.stringify(index, null, 2)}\n`)
  return index
}

if (import.meta.main) {
  // --existing <classical source>: the pieces before the bulk imports get their score files first;
  // --only <id,…> limits it to those pieces, so the others keep their pinned bytes and dates
  const at = process.argv.indexOf('--existing')
  const onlyAt = process.argv.indexOf('--only')
  const only = onlyAt >= 0 ? process.argv[onlyAt + 1]?.split(',').filter(Boolean) : undefined
  if (onlyAt >= 0 && (!only?.length || at < 0))
    throw new Error('--only takes a list of piece ids and needs --existing <classical source>')
  let routes: Record<string, 'source' | 'export'> = {}
  if (at >= 0) {
    const existing = await existingScores(
      process.argv[at + 1] ?? CLASSICAL_SOURCE,
      PACKAGE,
      undefined,
      only && new Set(only),
    )
    routes = existing.routes
    const count = (r: string) => Object.values(routes).filter((v) => v === r).length
    console.log(
      `Existing: ${count('source')} source, ${count('export')} export, missing ${existing.missing.join(', ') || 'none'}`,
    )
  }
  const index = writePack(PACKAGE, routes)
  console.log(`Scores: ${Object.keys(index.scores).length}`)
}
