// SPDX-License-Identifier: Apache-2.0
/**
 * bun scripts/reorchestrate.ts [--source <original-library>] [--write] [--workers 1..3]
 *   [--baseline <previously-validated-library>] [--demos <outside-repo-directory>]
 * Without --write, print the deterministic mapping and range failures only.
 * Use the original library as --source to reproduce the published before/after report.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { Worker } from 'node:worker_threads'
import { arrange, checkScore, encodeWav, serialize, type MusicDoc } from '@gladoffice/music-core'
import type { LibraryCatalog, LibraryPiece } from '../src/catalog'
import { instrumentsOf, readOutsideScore } from './import-core'
import {
  assertPreserved,
  canReuseMix,
  playabilityFailure,
  reorchestrate,
  trackPitches,
  type Orchestration,
} from './reorchestration'
import { PRESETS } from '@gladoffice/music-core'
import type { Balanced } from './reorchestrate-render'
import { loadDataFor, setDataSource } from '@gladoffice/music-core/data'
import { renderScore, secondsAt } from '@gladoffice/music-core'
import { nameTracksByInstrument } from './instrument-names'
import { PACKAGE, loadLyricsDeliveries } from './names'

interface Piece {
  entry: LibraryPiece
  before: MusicDoc
  orchestration: Orchestration
  reused?: MusicDoc
  result?: Balanced
  error?: string
}
const args = process.argv.slice(2)
function arg(name: string) {
  const i = args.indexOf(name)
  return i < 0 ? undefined : args[i + 1]
}
const source = resolve(arg('--source') ?? join(PACKAGE, 'library'))
const output = join(PACKAGE, 'library')
// the lyrics deliveries are checked before any score is written (Lyrics)
loadLyricsDeliveries()
const baseline = arg('--baseline')
if (baseline && resolve(baseline) === resolve(output))
  throw new Error('--baseline must be a fixed library copy, not the mutable output')
const workers = Number(arg('--workers') ?? 3)
if (!Number.isInteger(workers) || workers < 1 || workers > 3)
  throw new Error('--workers must be 1, 2 or 3')
const catalog = JSON.parse(readFileSync(join(source, 'catalog.json'), 'utf8')) as LibraryCatalog
const pieces: Piece[] = []
const failures: string[] = []
for (const entry of catalog.pieces) {
  const before = readOutsideScore(readFileSync(join(source, `pieces/${entry.id}.gladmusic`)))
  try {
    const orchestration = reorchestrate(before, entry.id, entry.style)
    assertPreserved(before, orchestration.doc, orchestration.changes)
    const arranged = arrange(orchestration.doc)
    for (const track of orchestration.doc.tracks) {
      const [lo, hi] = PRESETS[track.instrument.preset].range
      if (trackPitches(orchestration.doc, track.id, arranged).some((p) => p < lo || p > hi))
        throw new Error(`${track.id}: pitch outside ${track.instrument.preset} range`)
      if (!orchestration.protected) {
        const failure = playabilityFailure(
          orchestration.doc,
          track.id,
          track.instrument.preset,
          arranged,
        )
        if (failure) throw new Error(`${track.id}/${track.instrument.preset}: ${failure}`)
      }
    }
    const issues = checkScore(orchestration.doc)
    if (issues.length) throw new Error(issues.map((i) => i.message).join('; '))
    const previous = baseline
      ? readOutsideScore(readFileSync(join(baseline, `pieces/${entry.id}.gladmusic`)))
      : undefined
    const reused = previous && canReuseMix(orchestration.doc, previous) ? previous : undefined
    if (reused) assertPreserved(before, reused, orchestration.changes)
    pieces.push({ entry, before, orchestration, reused })
  } catch (error) {
    failures.push(`${entry.id}: ${String(error)}`)
  }
}

const changed = pieces.filter((p) => p.orchestration.changes.length)
const finalDoc = (p: Piece) => p.result?.doc ?? p.reused ?? p.orchestration.doc
const gainsOf = (p: Piece) =>
  finalDoc(p).tracks.flatMap((track, i) => {
    const db = +(track.mix.gainDb - p.before.tracks[i]!.mix.gainDb).toFixed(3)
    return db ? [{ track: track.id, db }] : []
  })
const boost = (p: Piece) => Math.max(0, ...gainsOf(p).map((g) => g.db))
const renderQueue = changed.filter((p) => !p.reused || boost(p) > 12)
console.log(
  `Mapped ${pieces.length}/${catalog.pieces.length}; changed ${changed.length} from original, ${changed.filter((p) => !p.reused).length} from baseline; render ${renderQueue.length}; protected ${pieces.filter((p) => p.orchestration.protected).length}; failures ${failures.length}.`,
)
const counts = (docs: MusicDoc[], mode: 'pieces' | 'tracks' | 'lead') => {
  const count: Record<string, number> = {}
  for (const [index, doc] of docs.entries()) {
    const presets =
      mode === 'lead'
        ? [doc.tracks.find((t) => t.id === pieces[index]!.orchestration.lead)!.instrument.preset]
        : mode === 'pieces'
          ? [...new Set(doc.tracks.map((t) => t.instrument.preset))]
          : doc.tracks.map((t) => t.instrument.preset)
    for (const preset of presets) count[preset] = (count[preset] ?? 0) + 1
  }
  return count
}
const beforeCounts = counts(
  pieces.map((p) => p.before),
  'pieces',
)
const afterCounts = counts(
  pieces.map((p) => p.orchestration.doc),
  'pieces',
)
for (const preset of Object.keys(PRESETS))
  if (beforeCounts[preset] || afterCounts[preset])
    console.log(`  ${preset}: ${beforeCounts[preset] ?? 0} -> ${afterCounts[preset] ?? 0}`)
for (const failure of failures) console.error(`FAIL ${failure}`)
if (failures.length) process.exit(1)
if (!args.includes('--write')) process.exit(0)

function writePiece(piece: Piece, mixed: MusicDoc) {
  // a track whose name mentions an instrument it no longer plays is renamed (Track names after re-orchestration)
  const doc = nameTracksByInstrument(mixed).doc
  const bytes = serialize(doc)
  writeFileSync(join(output, `pieces/${piece.entry.id}.gladmusic`), bytes)
  piece.entry.bytes = bytes.length
  piece.entry.instruments = instrumentsOf(doc)
}
for (const piece of pieces) if (piece.reused) writePiece(piece, piece.reused)

let completed = 0
let cursor = 0
const started = Date.now()
async function renderWorker(): Promise<void> {
  const worker = new Worker(new URL('./reorchestrate-worker.ts', import.meta.url))
  try {
    while (cursor < renderQueue.length) {
      const piece = renderQueue[cursor++]!
      const reply = await new Promise<{ result?: Balanced; error?: string }>((accept, reject) => {
        worker.once('message', accept)
        worker.once('error', reject)
        worker.postMessage({ id: piece.entry.id, doc: piece.reused ?? piece.orchestration.doc })
      })
      worker.removeAllListeners('error')
      if (reply.error) {
        piece.error = reply.error
        failures.push(`${piece.entry.id}: ${reply.error}`)
        console.error(`FAIL ${piece.entry.id}: ${reply.error}`)
      } else {
        piece.result = reply.result!
        assertPreserved(piece.before, piece.result.doc, piece.orchestration.changes)
        writePiece(piece, piece.result.doc)
      }
      completed++
      if (completed % 25 === 0 || completed === renderQueue.length)
        console.log(
          `Rendered ${completed}/${renderQueue.length}; failures ${failures.length}; elapsed ${Math.round((Date.now() - started) / 1000)} s.`,
        )
    }
  } finally {
    await worker.terminate()
  }
}
await Promise.all(Array.from({ length: workers }, renderWorker))

// Keep search descriptions, translations, ordering and all non-instrument metadata intact.
const head = { ...catalog, pieces: [] }
const catalogText = `${JSON.stringify(head).slice(0, -3)}[\n${catalog.pieces.map((p) => JSON.stringify(p)).join(',\n')}\n]}\n`
writeFileSync(join(output, 'catalog.json'), catalogText)

function report(): string {
  const modes = ['pieces', 'tracks', 'lead'] as const
  const pairs = modes.map((mode) => [
    counts(
      pieces.map((p) => p.before),
      mode,
    ),
    counts(pieces.map(finalDoc), mode),
  ])
  const lines = [
    '<!-- SPDX-License-Identifier: Apache-2.0 -->',
    '',
    '# Music library re-orchestration',
    '',
    'Re-orchestrated 2026-10-24 under the owner-approved plan of 2026-10-23. Implementation: `scripts/reorchestration.ts`;',
    'batch runner: `scripts/reorchestrate.ts`; audio gate: `scripts/reorchestrate-render.ts`.',
    '',
    '## Rules',
    '',
    '- Stable FNV-1a piece/role/track seeds rotate style palettes; track names identifying an available, culturally fitting instrument take precedence.',
    '- Every registry preset explicitly declares monophonic or polyphonic playing. Auto pads, chords and overlapping held notes exclude single-line instruments. Arpeggios are checked as rendered events; release tails do not count as held-note overlap.',
    '- Winds and bowed strings reject notes shorter than a 32nd at the local tempo and leaps over an octave between onsets less than a quarter-note beat apart. Winds reject holds over 12 seconds. Named parts cannot override these rules; fitting plucked/polyphonic/keyboard alternatives preserve every note.',
    '- Synth pluck, bass, leads and pads remain in electronic/game styles. Electric piano remains in lo-fi, jazz, soul, city pop, funk and related styles; organ remains in gospel, reggae, funk, baroque and jazz/soul/blues.',
    '- Regional instruments stay in their cultures: Chinese guzheng/pipa/erhu/dizi; Japanese koto/shakuhachi; Middle Eastern oud/ney; Indian sitar; West African kora; Andean quena/charango; tango bandoneon; Celtic bagpipe. East Asian fusion may combine Chinese and Japanese voices.',
    '- Jiangnan uses soft cajon (no Chinese low drum in the registry), woodblock and shaker; festive uses gong, woodblock and crash cymbals. Neither uses taiko or triangle. Japanese/Okinawan leads use koto or shakuhachi; Indian classical uses sitar/flute. No shamisen or sanshin preset exists.',
    '- Mariachi rotates trumpet/violin leads, nylon/steel guitar and vihuela approximations, string-section or guitar harmony and upright double bass for guitarron (low nylon guitar when bowed-bass limits reject a figure). Higher seed bits avoid correlated two-choice rotations. Named cantabile parts identify the primary melody. Accordion stays in fitting folk/French/Slavic styles; Greek uses mandolin/guitar, Ethiopian piano. Game adventure uses an acoustic fantasy palette.',
    '- Only registry presets are used. Missing gayageum, morin khuur, mbira and gamelan instruments use acoustic approximations (harp, bowed strings, marimba/vibraphone). No separate pipe organ or brush preset exists; the current organ and noise-heavy snare parameters approximate these roles.',
    '- Drum tracks and every stroke/velocity stay in place. Regional kits select tabla, congas/bongos, djembe, taiko, cajon, gong, woodblock and shakers; electronic kits retain kick/snare/hat with style-specific parameters.',
    '- Notes, chords, durations, velocities, expression, structure and master settings are preserved. Both written pitches and complete arranged auto patterns are range-checked. Only necessary whole-track octave shifts are permitted, including chord/tie pitches and every auto-pattern override. Named instruments and playable regional voices take precedence, then unshifted alternatives.',
    '- Source-tagged CC0/public-domain imports are protected. This library contains no such tagged imports; the baroque pieces are generated originals.',
    '- Full pieces, including releases and reverb tails, are rendered at 44,100 Hz with real instrument data. Every post-master sample must be finite, sound must be non-silent, peak must be below -0.5 dBFS, and stereo RMS must be -20 to -13 dBFS. Only track gain is adjusted; the normal master is preserved. At most three workers run concurrently.',
    '- Common track gain is tried first, then equalized stem peaks and a score-seeded search of constant stem gains. The full linear dry/reverb buses are reused during gain search; the unchanged master is applied and every sample checked. Tests compare this with normal renderScore output.',
    '- Catalogue instrument facets and file byte sizes are regenerated. Search descriptions, names and translated content are unchanged; preview audio is synthesized on demand and has no stored index to regenerate.',
    '- An optional fixed, already validated baseline reuses a mix only when the entire proposed score matches apart from track gain. Every new score and every unchanged score boosted over +12 dB is rendered again; other byte-identical validated scores are reused.',
    '',
    'Reproduce against an original library copy:',
    '',
    '```sh',
    `bun packages/music-library/scripts/reorchestrate.ts --source <original-library>${baseline ? ' --baseline <previously-validated-library>' : ''} --write --workers 3 --demos <outside-repo-dir>`,
    '```',
    '',
    '## Instrument counts',
    '',
    'Pieces counts each preset once per piece; tracks counts every track; lead is one primary melody track per piece. The approved targets refer to pieces, not tracks.',
    'Counts use the checked-in 1,100-piece baseline, which differs from the earlier snapshot in NOTES.md; targets are approximate and selections follow style and playable range.',
    '',
    '| Preset | Pieces before → after | Tracks before → after | Leads before → after |',
    '| --- | ---: | ---: | ---: |',
  ]
  for (const preset of Object.keys(PRESETS))
    if (pairs.some((pair) => pair.some((c) => c![preset])))
      lines.push(
        `| ${preset} | ${pairs.map((pair) => `${pair[0]![preset] ?? 0} → ${pair[1]![preset] ?? 0}`).join(' | ')} |`,
      )
  const ok = renderQueue.filter((p) => p.result)
  const peaks = ok.map((p) => p.result!.metrics.peakDb)
  const rms = ok.map((p) => p.result!.metrics.rmsDb)
  const boosted = changed.filter((p) => boost(p) > 12 && p.result)
  lines.push(
    '',
    '## Rendering',
    '',
    `${catalog.pieces.length} pieces; ${changed.length} changed from the original synths; ${changed.filter((p) => !p.reused).length} changed from the fixed baseline; ${ok.length}/${renderQueue.length} full renders passed; ${failures.length} failures.`,
    `${pieces.filter((p) => p.reused && !p.result).length} previously validated scores are reused unchanged. Every changed score and every track boost over +12 dB was rendered again.`,
    `${changed.filter((p) => p.orchestration.changes.some((c) => c.octave)).length} pieces have necessary octave shifts (${changed.flatMap((p) => p.orchestration.changes).filter((c) => c.octave).length} tracks); ${changed.filter((p) => gainsOf(p).length).length} pieces have mix-gain adjustments.`,
    `Peak range ${Math.min(...peaks).toFixed(3)} to ${Math.max(...peaks).toFixed(3)} dBFS; RMS ${Math.min(...rms).toFixed(3)} to ${Math.max(...rms).toFixed(3)} dBFS.`,
    '',
    ...(failures.length ? failures.map((f) => `- ${f}`) : ['Failures: none.']),
    '',
    '## Original synths retained',
    '',
    '| Piece | Reason |',
    '| --- | --- |',
    ...pieces
      .filter((p) => !p.orchestration.changes.length)
      .map((p) => `| ${p.entry.id} | ${p.orchestration.keptReason} |`),
    '',
    '## Track boosts over +12 dB against original synths',
    '',
    `${boosted.length} pieces. Each row uses the largest individual track boost, not master gain; all full-render samples pass the finite, non-silent and no-clipping gate.`,
    '',
    '| Piece | Largest track boost (dB) | Peak (dBFS) | Stereo RMS (dBFS) |',
    '| --- | ---: | ---: | ---: |',
    ...boosted.map(
      (p) =>
        `| ${p.entry.id} | +${boost(p).toFixed(3)} | ${p.result!.metrics.peakDb.toFixed(3)} | ${p.result!.metrics.rmsDb.toFixed(3)} |`,
    ),
    '',
    '## Per-piece octave and mix changes',
    '',
    'Octaves are semitones applied to the whole named track. Gain lists each adjusted track; “all” means the same delta on every track. A dash means no adjustment. A common gain is tried first; if a transient-heavy stem prevents both limits, track peaks are balanced. Instruments are determined by the style rules above and stored in each score.',
    '',
    '| Piece | Octave shifts (track: semitones) | Track gain delta (dB) |',
    '| --- | --- | ---: |',
  )
  for (const p of changed) {
    const gains = gainsOf(p)
    lines.push(
      `| ${p.entry.id} | ${
        p.orchestration.changes
          .filter((c) => c.octave)
          .map((c) => `${c.track}: ${c.octave > 0 ? '+' : ''}${c.octave}`)
          .join('; ') || '—'
      } | ${!gains.length ? '—' : gains.length === finalDoc(p).tracks.length && new Set(gains.map((g) => g.db)).size === 1 ? `all: ${gains[0]!.db}` : gains.map((g) => `${g.track}: ${g.db}`).join('; ')} |`,
    )
  }
  return `${lines.join('\n')}\n`
}
writeFileSync(join(PACKAGE, 'REORCHESTRATION.md'), report())

const demos = arg('--demos')
if (demos && !failures.length) {
  const folder = resolve(demos)
  if (folder.startsWith(resolve(PACKAGE, '../..') + sep))
    throw new Error('--demos must be outside the repository')
  mkdirSync(folder, { recursive: true })
  setDataSource(
    async (file) =>
      new Uint8Array(readFileSync(new URL(`../../music-core/models/${file}`, import.meta.url))),
  )
  const demoStyles = [
    'chinese-jiangnan',
    'chinese-festive',
    'mariachi',
    'mariachi',
    'japanese-traditional',
    'okinawan',
    'indian-classical',
    'former-violin-pad',
  ]
  const index = [
    'GladOffice re-orchestration v2: eight 20-second MP3 previews',
    '44,100 Hz stereo, actual score master, no preview normalization.',
    '',
  ]
  const regional = new Set([
    'guzheng',
    'pipa',
    'erhu',
    'dizi',
    'koto',
    'shakuhachi',
    'oud',
    'ney',
    'sitar',
    'kora',
    'bandoneon',
    'quena',
    'charango',
    'bagpipe',
  ])
  let regionalCount = 0
  const chosen: Piece[] = []
  for (let i = 0; i < demoStyles.length; i++) {
    const style = demoStyles[i]!
    const piece = pieces.find(
      (p) =>
        p.result &&
        !chosen.includes(p) &&
        (style === 'former-violin-pad'
          ? p.before.tracks.some(
              (t) => t.kind === 'auto' && t.role === 'pad' && /\bviolin\b/i.test(t.name),
            )
          : p.entry.style === style &&
            (style !== 'mariachi' ||
              !chosen.some(
                (old) =>
                  old.entry.style === style &&
                  old.result!.doc.tracks.map((t) => t.instrument.preset).join(',') ===
                    p.result!.doc.tracks.map((t) => t.instrument.preset).join(','),
              ))),
    )
    if (!piece) throw new Error(`No distinct preview for ${style}`)
    chosen.push(piece)
    const doc = piece.result!.doc
    const arrangement = arrange(doc)
    if (
      arrangement.tracks.some(
        ({ track, events }) =>
          regional.has(track.instrument.preset) &&
          !track.mix.mute &&
          events.some((event) => event.vel > 0 && secondsAt(arrangement, event.start) < 20),
      )
    )
      regionalCount++
    await loadDataFor(doc)
    const audio = renderScore(doc, { to: 20 })
    if (audio.left.length < 20 * audio.sampleRate)
      throw new Error(`${piece.entry.id} is shorter than 20 seconds`)
    const file = `${String(i + 1).padStart(2, '0')}-${piece.entry.id}.mp3`
    execFileSync(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-i',
        'pipe:0',
        '-t',
        '20',
        '-codec:a',
        'libmp3lame',
        '-b:a',
        '192k',
        join(folder, file),
      ],
      {
        input: encodeWav([audio.left, audio.right], audio.sampleRate, 24),
      },
    )
    const presets = [...new Set(doc.tracks.map((t) => t.instrument.preset))].join(', ')
    index.push(
      `${file} | ${piece.entry.name} | ${piece.entry.style}${style === 'former-violin-pad' ? ' (former violin pad)' : ''} | ${presets}`,
    )
  }
  if (regionalCount < 5) throw new Error(`Only ${regionalCount} regional-instrument previews`)
  index.splice(
    2,
    0,
    `${regionalCount} previews have regional instrument events in the first 20 seconds.`,
  )
  writeFileSync(join(folder, 'index.txt'), `${index.join('\n')}\n`)
  console.log(`Wrote 8 previews to ${folder}`)
}
console.log(`Done: ${completed} rendered; ${failures.length} failures.`)
if (failures.length) process.exitCode = 1
