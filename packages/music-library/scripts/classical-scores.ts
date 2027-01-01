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
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  barEvents,
  composersText,
  eventPitches,
  importMusicXml,
  musicXmlText,
  mxlFile,
  parseKey,
  parseMusicFile,
  pitchName,
  sectionContexts,
  serializeText,
  type MusicDoc,
} from '@gladoffice/music-core'
import { escapeMarkup as x } from '@gladoffice/platform/escape'
import { CLASSICAL_SOURCE, classicalMetas } from './classical'
import { CLASSICAL_LICENSE } from './classical-batches'
import { readIndex, writeIndex } from './library-files'
import { PACKAGE } from './names'

export interface ScoreIdentity {
  title: string
  composer: string
  rights: string
  /** YYYY-MM-DD */
  date: string
  /** the source and what changed */
  description: string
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
  const identification =
    `\n  <work><work-title>${x(identity.title)}</work-title></work>` +
    `\n  <movement-title>${x(identity.title)}</movement-title>` +
    `\n  <identification>` +
    `<creator type="composer">${x(identity.composer)}</creator>` +
    `<rights>${x(identity.rights)}</rights>` +
    `<encoding><software>GladOffice</software><encoding-date>${identity.date}</encoding-date>` +
    `<encoding-description>${x(identity.description)}</encoding-description>${supports.join('')}</encoding>` +
    `</identification>`
  const score =
    text.slice(0, open.index + open[0].length) + identification + kept + text.slice(partList)
  return mxlFile(score, { mtime: MTIME })
}

/**
 * `piece` with a guitar's staff and its linked TAB staff as one track, as `imported` has them
 * (docs/spec/music/interchange.md); an older import kept two tracks of the same notes. The TAB
 * staff's stays, as `imported` has the marks written there alone.
 */
export function linkedStavesAsOne(piece: MusicDoc, imported: MusicDoc): MusicDoc {
  const bars = piece.sections.flatMap((s) => s.bars)
  const sounds = (id: string) =>
    JSON.stringify(bars.map((bar) => bar.notes[id]?.map(({ pitch, dur }) => [pitch, dur])))
  const twins = new Set<string>()
  for (const [i, { tab }] of imported.tracks.entries()) {
    const [staff, copy] = piece.tracks.slice(i + twins.size)
    if (tab && staff && copy && sounds(staff.id) === sounds(copy.id)) twins.add(staff.id)
  }
  if (piece.tracks.length - twins.size !== imported.tracks.length) return piece
  const one = structuredClone(piece)
  one.tracks = one.tracks.filter((t) => !twins.has(t.id))
  for (const bar of one.sections.flatMap((s) => s.bars))
    for (const id of twins) delete bar.notes[id]
  return one
}

/** Whether two scores hold the same notes in every bar of every track, tracks paired in order. */
export function sameNotes(a: MusicDoc, b: MusicDoc): boolean {
  // words are not notes: their lyric versions are named by the library, not the source; nor
  // are kept MusicXML elements (`extra`) or a written name that is not the key's (`spelled`),
  // which an older piece does not have; nor is the wording of a hairpin (`hairpinText`), which
  // an older import kept from a mark that lost to another; nor are slurs, articulations,
  // ornaments and tremolos, which an older import lost where a note has more than one
  // <notations>; nor are a guitar's strings, which sound the same; nor are track ids, which a MusicXML import writes as track1, track2… (MusicXML pack, Tracks matched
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
              events.map(
                ({
                  lyric: _,
                  extra: _x,
                  spelled: _s,
                  hairpinText: _h,
                  slur: _l,
                  art: _a,
                  orn: _o,
                  trem: _t,
                  strings: _g,
                  ...event
                }) => event,
              ),
            ]),
          ),
        ),
      ),
    ])
  }
  return notes(a) === notes(b)
}

function writtenNotes(doc: MusicDoc) {
  const notes = []
  for (const section of doc.sections) {
    const contexts = sectionContexts(doc, section)
    for (const [i, bar] of section.bars.entries()) {
      const key = parseKey(contexts[i]!.key)!
      for (const { id } of doc.tracks)
        for (const event of barEvents(doc, bar, id)) {
          const names = eventPitches(event).map((p) => pitchName(p, key, event.spelled))
          if (names.length) notes.push({ event, names })
        }
    }
  }
  return notes
}

const withoutNames = (doc: MusicDoc) =>
  JSON.stringify(doc, (key, value) => (key === 'spelled' ? undefined : value))

export async function restoreNames(file: string, pack: Uint8Array, write: boolean) {
  const piece = parseMusicFile(readFileSync(file))
  const { doc } = await importMusicXml(pack)
  const original = writtenNotes(piece)
  const notes = original.reduce((n, e) => n + e.names.length, 0)
  if (!sameNotes(piece, doc)) return { notes, changed: 0, unpaired: 1 }
  const before = withoutNames(piece)
  let changed = 0
  for (const [i, { names }] of writtenNotes(doc).entries()) {
    const { event, names: old } = original[i]!
    changed += names.filter((name, j) => name !== old[j]).length
    event.spelled = names
  }
  if (changed) {
    const text = serializeText(piece)
    assert(withoutNames(parseMusicFile(text)) === before, file)
    if (write) writeFileSync(file, text)
  }
  return { notes, changed, unpaired: 0 }
}

/**
 * The existing classical pieces' score files (MusicXML pack, Existing pieces): the recorded
 * source MusicXML where it imports to the library piece's notes. Every other piece is left out
 * and listed: the app converts it from its `.gladmusic`.
 */
export async function existingScores(
  source: string,
  root = PACKAGE,
  today = new Date().toISOString().slice(0, 10),
  only?: ReadonlySet<string>,
): Promise<{ routes: Record<string, 'source'>; missing: string[] }> {
  const inputs = new Map<string, { input: string; format: string; dir: string }>()
  for (const batch of ['top200', 'top500']) {
    const file = join(source, batch, 'sources', 'inputs.json')
    if (!existsSync(file)) continue
    for (const job of JSON.parse(readFileSync(file, 'utf8')))
      inputs.set(job.id, { ...job, dir: join(source, batch) })
  }
  const routes: Record<string, 'source'> = {}
  const missing: string[] = []
  for (const meta of classicalMetas(root)) {
    if (/^bulk\d/.test(meta.from) || (only && !only.has(meta.id))) continue
    const file = join(root, 'library', 'scores', `${meta.id}.mxl`)
    const job = inputs.get(meta.id.replace(/^classical-/, ''))
    // an AI-transcribed piece has no source encoding: its converted score carries the label
    if (job?.format === 'musicxml' && !meta.aiTranscribedFrom) {
      const piece = parseMusicFile(
        readFileSync(join(root, 'library', 'pieces', `${meta.id}.gladmusic`)),
      )
      const pack = await scoreFile(new Uint8Array(readFileSync(join(job.dir, job.input))), {
        title: meta.name,
        composer: meta.composer ?? composersText(piece.meta),
        rights: `Public domain composition. Encoding: ${piece.meta.license === 'CC0-1.0' ? 'CC0 1.0' : 'public domain'}, ${piece.meta.source ?? 'see the GladOffice music library'}. Changes by GladOffice: CC0 1.0.`,
        date: today,
        description: `${piece.meta.transcription?.edition ?? 'the recorded source'}. Changes: the identification only.`,
      })
      const { doc } = await importMusicXml(pack)
      if (sameNotes(doc, linkedStavesAsOne(piece, doc))) {
        writeFileSync(file, pack)
        routes[meta.id] = 'source'
        continue
      }
    }
    missing.push(meta.id)
    // a score file from an earlier run that no longer gives the piece's notes goes
    if (existsSync(file)) unlinkSync(file)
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
  const old: ScoreIndex | null = existsSync(join(root, 'classical', 'scores.json'))
    ? JSON.parse(readFileSync(join(root, 'classical', 'scores.json'), 'utf8'))
    : null
  const files = existsSync(folder) ? readdirSync(folder).filter((f) => f.endsWith('.mxl')) : []
  const index: ScoreIndex = { license: CLASSICAL_LICENSE, scores: {} }
  const lines: string[] = []
  for (const file of files.sort()) {
    const id = file.slice(0, -4)
    const route = routes[id] ?? old?.scores[id]?.route ?? 'source'
    // exported from our own .gladmusic by an earlier run: the app converts the piece itself
    if (route === 'export') {
      unlinkSync(join(folder, file))
      continue
    }
    const bytes = new Uint8Array(readFileSync(join(folder, file)))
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

if (import.meta.main && process.argv[2] === '--names') {
  const library = join(PACKAGE, 'library')
  const scores = join(library, 'scores')
  const { catalog, descriptions } = readIndex(library)
  const write = process.argv.includes('--write')
  const total = { pieces: 0, notes: 0, changed: 0, unpaired: 0 }
  console.log('piece\tnotes\tnames changed\tnot paired')
  for (const name of readdirSync(scores).sort()) {
    if (!name.endsWith('.mxl')) continue
    const id = name.slice(0, -4)
    const file = join(library, 'pieces', `${id}.gladmusic`)
    if (!existsSync(file)) continue
    const result = await restoreNames(file, readFileSync(join(scores, name)), write)
    console.log(`${id}\t${result.notes}\t${result.changed}\t${result.unpaired}`)
    catalog.pieces.find((piece) => piece.id === id)!.bytes = statSync(file).size
    total.pieces++
    total.notes += result.notes
    total.changed += result.changed
    total.unpaired += result.unpaired
  }
  if (write && total.changed) writeIndex(catalog, descriptions, library)
  console.log(`Total (${total.pieces})\t${total.notes}\t${total.changed}\t${total.unpaired}`)
} else if (import.meta.main) {
  // --existing <classical source>: the pieces before the bulk imports get their score files first;
  // --only <id,…> limits it to those pieces, so the others keep their pinned bytes and dates
  const at = process.argv.indexOf('--existing')
  const onlyAt = process.argv.indexOf('--only')
  const only = onlyAt >= 0 ? process.argv[onlyAt + 1]?.split(',').filter(Boolean) : undefined
  if (onlyAt >= 0 && (!only?.length || at < 0))
    throw new Error('--only takes a list of piece ids and needs --existing <classical source>')
  let routes: Record<string, 'source'> = {}
  if (at >= 0) {
    const existing = await existingScores(
      process.argv[at + 1] ?? CLASSICAL_SOURCE,
      PACKAGE,
      undefined,
      only && new Set(only),
    )
    routes = existing.routes
    console.log(
      `Existing: ${Object.keys(routes).length} source, converted by the app ${existing.missing.join(', ') || 'none'}`,
    )
  }
  const index = writePack(PACKAGE, routes)
  console.log(`Scores: ${Object.keys(index.scores).length}`)
}
