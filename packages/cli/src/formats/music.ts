// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import {
  applyMusicOps,
  arrange,
  secondsAt,
  BPM_RANGE,
  checkScore,
  encodeWav,
  harmonyCandidates,
  musicOpCatalogBody,
  MusicFileError,
  parseChord,
  parseKey,
  isMusicPackage,
  readMusicFile,
  PRESET_NAMES,
  renderScore,
  SAMPLE_RATE,
  soundTags,
  mixReference,
  type Issue,
  type IssueCode,
  type MusicDoc,
  type ReferenceAudio,
  type ReferenceMix,
  type StereoBuffer,
  type TimeSig,
} from '@gladoffice/music-core'
import { loadDataFor, setDataSource } from '@gladoffice/music-core/data'
import type { ScoreSound } from '@gladoffice/audio-core/score-sound'
import { uiLang } from '@gladoffice/i18n/lazy-strings'
import { readMusicPackage } from '@gladoffice/music-core/package'
// the strict check of kept instrument sounds, which the app loads on use
import '@gladoffice/music-core/voice-check'
import { encodeFlacAudio } from '@gladoffice/music-core/flac'
import { scoreStems, stemPeak, type Stems } from '@gladoffice/music-core/stems'
import type { StemPart } from '@gladoffice/music-core/stem-files'
import { lossyHeadroom } from '@gladoffice/music-core/synth/lossy-headroom'
import { starterScore } from '@gladoffice/music/starter'
import type {
  LibraryFiles,
  LibraryPiece,
  LibraryQuery,
  LibraryResult,
} from '@gladoffice/music-library'
import type { IssueDraft } from '../check'
import { sameFile } from '../fs'
import {
  groupExamples,
  FIELD_NOTATION,
  renderGroups,
  signatureFromSchema,
  withFingerprint,
  type OpCatalog,
} from '../op-catalog'
import { musicFromSite, siteFile } from '../library-site'
import { bravuraPath, configureLocalFontFiles, musicLibraryDir, musicModelsDir } from '../resources'
import { CliError, EXIT, newerFormatError, unavailable } from '../result'
import { encodeSound, tagged } from './audio'
import { didYouMean } from '../suggest'
import { MUSIC_STYLES, type MusicStyle } from '../commands/music'

/**
 * GladOffice music (`.gladmusic`, docs/spec/music.md, Command line and MCP): the score
 * model, op catalog, checker, synthesizer and interchange are the editor's own
 * (packages/music-core, DOM-free); the starter is the editor's New Song; the library is
 * the music library's catalogue and search (packages/music-library).
 */

// ── files ──────────────────────────────────────────────────────────────

/**
 * Scores read from a file of a newer minor version (format-ops.md, File format › Versions)
 * or from a package with samples (Kept instrument sounds): `packaged` holds the latter.
 */
const newer = new WeakSet<MusicDoc>()
const packaged = new WeakSet<MusicDoc>()

export function parseMusic(bytes: Uint8Array | string, file: string): MusicDoc {
  try {
    const isPackage = typeof bytes !== 'string' && isMusicPackage(bytes)
    const read = isPackage ? readMusicPackage(bytes) : readMusicFile(bytes)
    if (read.newer || isPackage) newer.add(read.doc)
    if (isPackage) packaged.add(read.doc)
    return read.doc
  } catch (err) {
    const newerFile = newerFormatError(err)
    if (newerFile) throw newerFile
    if (err instanceof MusicFileError || err instanceof Error)
      throw new CliError(
        EXIT.file,
        `${file}: not a GladOffice music file (${err.message})`,
        undefined,
        {
          reason: 'invalid_file',
          suggestion:
            'pass a .gladmusic file; MusicXML and MIDI convert with `gladoffice convert --to gladmusic`',
        },
      )
    throw err
  }
}

/**
 * A score read from a newer minor version's file is never written back over it: what this
 * version did not know would be lost. `--out` to another file writes this version's file.
 */
export function refuseNewerInPlace(doc: MusicDoc, input: string, output: string): void {
  if (newer.has(doc) && sameFile(input, output))
    throw new CliError(
      EXIT.usage,
      packaged.has(doc)
        ? `${input}: a package with sampled instruments, which this version cannot play yet; it opens read-only, so it is not written back in place`
        : `${input}: made by a newer GladOffice; it opens read-only, so it is not written back in place`,
      undefined,
      {
        reason: 'invalid_file',
        suggestion: "write the result to another file with --out (this version's format)",
      },
    )
}

/** One line: title, tempo, key, meter, sections, bars, tracks, issues. */
export function musicSummary(doc: MusicDoc) {
  const bars = doc.sections.reduce((n, s) => n + s.bars.length, 0)
  const issues = checkScore(doc)
  const { transcription: _transcription, ...meta } = doc.meta
  return {
    // the title and the common metadata (docs/spec/music/format-ops.md, Song metadata)
    ...meta,
    bpm: doc.global.bpm,
    key: doc.global.key,
    meter: doc.global.timeSig.join('/'),
    form: doc.form,
    sections: doc.sections.length,
    bars,
    tracks: doc.tracks.length,
    issues: issues.length,
  }
}

// ── ops and guide ──────────────────────────────────────────────────────

let catalogCache: OpCatalog | undefined

/** `guide music`: one entry per op with its JSON schema (the shared catalog, fingerprinted). */
export function musicOpCatalog(): OpCatalog {
  catalogCache ??= withFingerprint(musicOpCatalogBody())
  return catalogCache
}

const MUSIC_GUIDE_INTRO = [
  'Music ops (`gladoffice music apply --ops`): a JSON array; every entry has "op". A batch is strict by default (one rejected op changes nothing); best-effort mode applies the valid ops and reports the rest.',
  'Sections are addressed by id; bars, notes and beats are 1-based; notes count within one voice (1-8, default 1). Every voice of a bar is exactly full: a longer duration consumes the following notes or rests, a shorter one leaves rests.',
  'Pitches are MIDI numbers or names ("F#5", in paste clips too); durations "1" "2" "4" "8" "16" "32" "64" (whole = 1) with "." or ".." for dots, or {base, dots?}. Tracks: notes tracks hold written notes; auto tracks (pad, arp, bass, drums) play patterns from the chord symbols.',
  'Use addNotesAt to layer notes by time (48 ticks per quarter). Use reshapeNotes to move, resize, set velocity or remove a sounding note by any event in its tie chain.',
  'Writing a melody: setBarNotes takes bars in the text `music read` prints for a track, the .gladmusic file\'s event grammar ("C5/4;mf;(1 D5/8 E5/8 F5/4. G5/8;1) | D5/16;acciaccatura C5/4 r/2.": | between bars, r a rest, C4+E4 a chord, ~ a tie, @0.8 a velocity, ;marks after an event such as p, staccato, 3:2/8 for a tuplet, lyric[en]=Twin- for a syllable of lyric version en, v2: before voice 2); a short bar is filled with rests, an overfull one is refused with the beats still free.',
  `${FIELD_NOTATION} \`gladoffice music read <file>\` shows the section ids, tracks and notes.`,
  'Music for a film cut: music_conform turns the anchor times (hits, accents, a stop) into bars whose lines land on them and gives the ops; music_read with timeline gives the start second of every bar; setSectionMix cutTails makes a gap silent (no release or reverb from before); music_render without end stops at the end of the score.',
  'A reference recording to write or align a score against (one per song, never stored in the file): setReference sets where bar 1 starts in it (offsetMs), its volume and mute; detectTempo, sent alone with the recording, writes the tempo heard in it; `music render --reference take.wav --mix both|reference` mixes it in, or writes it alone aligned to bar 1 and as long as the score.',
  'A song from a music model the user runs locally (e.g. YuE2, which writes an ABC score beside its audio): turn the score into an editable song with music_create (abc) or convert, then edit, check and render it. GladOffice never runs or calls such a model itself.',
]

/** The guide prints each op's typed fields: the MCP tools advertise no op names. */
export function musicGuideText(group?: string): string {
  const catalog = musicOpCatalog()
  const typed = {
    ...catalog,
    ops: catalog.ops.map((e) =>
      e.schema ? { ...e, signature: signatureFromSchema(e.schema) } : e,
    ),
  }
  const text = [
    ...MUSIC_GUIDE_INTRO,
    '',
    ...renderGroups(typed, group),
    ...groupExamples(catalog, group),
    '',
    '`gladoffice music check song.gladmusic` lists what is still wrong; `gladoffice music check song.gladmusic --sound` also renders the score and measures it, to judge the mix without hearing it: loudness (LUFS), true peak (dBTP), and per section its loudness, the level of each track that plays (LU against the mix of the tracks) and silences of a second or more. `gladoffice music render song.gladmusic --out song.wav` lets you hear it.',
  ].join('\n')
  // the instrument presets once, not in every field that takes one
  const presets = PRESET_NAMES.join('|')
  return text.includes(presets)
    ? `${text.split(presets).join('<preset>')}\n\n<preset> is one of: ${PRESET_NAMES.join(', ')}.`
    : text
}

export { applyMusicOps }

// ── check ──────────────────────────────────────────────────────────────

/** the last score measured and its figures: an unchanged score is not rendered again */
let measured: { score: string; sound: ScoreSound } | undefined

/** `music check --sound`: the rendered score in figures (synthesizer.md, Sound measurements). */
export async function musicSound(doc: MusicDoc): Promise<ScoreSound> {
  const score = JSON.stringify(doc)
  if (measured?.score !== score) {
    await loadMusicData(doc)
    const { scoreMeter } = await import('@gladoffice/audio-core/score-sound')
    // not a `MusicRenderer`, which holds every segment: gigabytes for a long orchestral score
    const { end, hear, figures } = scoreMeter(doc, SAMPLE_RATE)
    const { left, right } = renderScore(doc, { to: end, hear })
    measured = { score, sound: figures([left, right]) }
  }
  return measured.sound
}

/** The figures as lines, for a person at the terminal. */
export function musicSoundText(sound: ScoreSound): string {
  // a section under half a second may hold no 400 ms block to measure, and has no figure itself
  const levels = (tracks: ScoreSound['tracks'], lufs: number | null, seconds: number) => {
    const none = lufs === null && seconds < 0.5 ? 'too short' : 'not heard'
    return tracks.map(([id, level]) => `${id} ${level ?? none}`)
  }
  return [
    `sound: ${sound.lufs ?? '-'} LUFS, true peak ${sound.truePeakDb ?? '-'} dBTP, ${sound.seconds} s`,
    `tracks, LU against the mix: ${levels(sound.tracks, sound.lufs, sound.seconds).join(', ')}`,
    ...sound.sections.map((s) =>
      [
        `${s.section}, bars ${s.bars.join('-')}, ${s.from}-${s.to} s: ${s.lufs ?? '-'} LUFS`,
        ...levels(s.tracks, s.lufs, s.to - s.from),
        ...(s.silences ?? []).map(
          (q) => `silence of ${q.seconds} s from ${q.from} s (bar ${q.bar})`,
        ),
      ].join(', '),
    ),
  ].join('\n')
}

const CODES = {
  'bar-underfull': true,
  'bar-overfull': true,
  'out-of-range': true,
  'unknown-chord': true,
  'unknown-key': true,
  'param-range': true,
  'empty-form': true,
  'grace-dangling': true,
  'hairpin-open': true,
  'slur-open': true,
  'unknown-preset': true,
  'unused-param': true,
  'voice-unplayable': true,
  'tab-unplayable': true,
} satisfies Record<IssueCode, true>

/** Every check `music check` runs (the checker's issue codes). */
export const MUSIC_CHECKS = Object.keys(CODES) as IssueCode[]

export function musicIssueDrafts(doc: MusicDoc): IssueDraft[] {
  return checkScore(doc).map((i: Issue) => ({
    code: i.code,
    level: i.severity,
    path: locator(i),
    message: i.message,
    ...(i.section ? { section: i.section } : {}),
    ...(i.bar ? { bar: i.bar } : {}),
    ...(i.note ? { note: i.note } : {}),
    ...(i.track ? { track: i.track } : {}),
  }))
}

function locator(i: Issue): string {
  const parts = [
    i.section ? `section ${i.section}` : '',
    i.bar ? `bar ${i.bar}` : '',
    i.note ? `note ${i.note}` : '',
    i.voice ? `voice ${i.voice}` : '',
    i.track ? `track ${i.track}` : '',
    i.scope && !i.section ? i.scope : '',
  ].filter(Boolean)
  return parts.join(' ') || 'score'
}

// ── a new song ─────────────────────────────────────────────────────────

/** Each style is an op batch on the starter's band (pad, arpeggio, bass, kick, snare, hat). */
const STYLE_OPS: Record<MusicStyle, { bpm: number; ops: Record<string, unknown>[] }> = {
  pop: { bpm: 100, ops: [] },
  ballad: {
    bpm: 72,
    ops: [
      { op: 'setTrackInstrument', track: 'melody', preset: 'piano' },
      { op: 'setTrackInstrument', track: 'arp', preset: 'piano' },
      { op: 'deleteTrack', track: 'hat' },
      { op: 'setTrackMix', track: 'kick', gainDb: -9 },
      { op: 'setTrackMix', track: 'snare', gainDb: -18 },
    ],
  },
  ambient: {
    bpm: 70,
    ops: [
      { op: 'deleteTrack', track: 'kick' },
      { op: 'deleteTrack', track: 'snare' },
      { op: 'deleteTrack', track: 'hat' },
      { op: 'setTrackInstrument', track: 'melody', preset: 'bell' },
      { op: 'setTrackMix', track: 'pad', gainDb: -16, reverbSend: 0.8 },
    ],
  },
  piano: {
    bpm: 90,
    ops: [
      { op: 'setTrackInstrument', track: 'melody', preset: 'piano' },
      { op: 'setTrackInstrument', track: 'arp', preset: 'piano' },
      { op: 'setTrackInstrument', track: 'bass', preset: 'piano' },
      { op: 'deleteTrack', track: 'pad' },
      { op: 'deleteTrack', track: 'kick' },
      { op: 'deleteTrack', track: 'snare' },
      { op: 'deleteTrack', track: 'hat' },
    ],
  },
}

interface NewSongOptions {
  title?: string
  key?: string
  bpm?: number
  /** "3/4" */
  meter?: string
  /** "C G Am F" (one bar each) or "C | G | Am F" (bars, their chords spread over the beats) */
  chords?: string
  style?: string
}

const invalid = (message: string, suggestion?: string) =>
  new CliError(EXIT.usage, message, undefined, {
    reason: 'invalid_argument',
    ...(suggestion ? { suggestion } : {}),
  })

function parseMeter(text: string): TimeSig {
  const m = /^(\d{1,2})\/(\d)$/.exec(text.trim())
  const n = m ? Number(m[1]) : NaN
  const d = m ? Number(m[2]) : NaN
  if (!m || n < 1 || n > 16 || ![2, 4, 8].includes(d))
    throw invalid(
      `--meter must be n/2, n/4 or n/8 with n from 1 to 16, got "${text}"`,
      'for example --meter 3/4 or --meter 6/8',
    )
  return [n, d]
}

/** Bars of chord symbols: `|` separates bars, else every chord is a bar. */
function parseChordBars(text: string): string[][] {
  const bars = text.includes('|')
    ? text.split('|').map((bar) =>
        bar
          .trim()
          .split(/[\s,]+/)
          .filter(Boolean),
      )
    : text
        .trim()
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((c) => [c])
  if (!bars.length || bars.some((b) => !b.length))
    throw invalid(
      '--chords has an empty bar',
      'for example --chords "C G Am F" or --chords "C | G | Am F | F"',
    )
  for (const symbol of bars.flat())
    if (!parseChord(symbol))
      throw invalid(
        `--chords: unknown chord "${symbol}"`,
        'use chord symbols such as C, Am, F#m7, Bb, G7, Dsus4, C/E',
      )
  return bars
}

/** The editor's starter song, or one shaped by the options. */
export function newSong(options: NewSongOptions): MusicDoc {
  const style = (options.style ?? 'pop') as MusicStyle
  if (!(MUSIC_STYLES as readonly string[]).includes(style))
    throw invalid(`--style must be one of ${MUSIC_STYLES.join(', ')}`)
  if (options.key !== undefined && !parseKey(options.key))
    throw invalid(
      `--key: unknown key "${options.key}"`,
      'for example --key "D major" or --key "A minor"',
    )
  const bpm = options.bpm ?? STYLE_OPS[style].bpm
  if (!Number.isFinite(bpm) || bpm < BPM_RANGE.min || bpm > BPM_RANGE.max)
    throw invalid(`--bpm must be from ${BPM_RANGE.min} to ${BPM_RANGE.max}`)
  const timeSig = options.meter ? parseMeter(options.meter) : undefined
  const doc = starterScore(options.title ?? 'Untitled')
  const key = options.key ? parseKey(options.key)! : undefined
  if (options.chords === undefined && key) {
    // the starter's I–V–vi–IV (C G Am F) in the key; i–VI–III–VII in a minor key
    const symbols = new Map(harmonyCandidates(key).map((c) => [c.degree, c.symbol]))
    const degrees = symbols.has('I') ? ['I', 'V', 'vi', 'IV'] : ['i', 'VI', 'III', 'VII']
    doc.sections[0]!.bars.forEach((bar, i) => {
      bar.chords = [{ beat: 1, symbol: symbols.get(degrees[i % 4]!)! }]
    })
  }
  if (options.chords !== undefined) {
    const beats = timeSig?.[0] ?? doc.global.timeSig[0]
    doc.sections[0]!.bars = parseChordBars(options.chords).map((symbols) => ({
      chords: symbols.map((symbol, i) => ({
        beat: 1 + Math.floor((i * beats) / symbols.length),
        symbol,
      })),
      notes: {},
    }))
  }
  const ops = [
    {
      op: 'setGlobal',
      bpm,
      ...(options.key ? { key: options.key } : {}),
      ...(timeSig ? { timeSig } : {}),
    },
    ...STYLE_OPS[style].ops,
  ]
  const result = applyMusicOps(doc, ops)
  if ('failure' in result) throw invalid(result.failure.error)
  return result.doc
}

// ── render ─────────────────────────────────────────────────────────────

export const RENDER_FORMATS = ['wav', 'mp3', 'm4a', 'ogg', 'flac', 'pdf', 'svg', 'png'] as const
export type RenderFormat = (typeof RENDER_FORMATS)[number]

/** Why a render format is not available here (null: it is). */
export function unavailableReason(format: RenderFormat): string | null {
  if (format === 'ogg')
    return 'Ogg Opus needs the WebCodecs AudioEncoder, which Node does not have; render MP3, M4A, FLAC or WAV, or export Ogg from the GladOffice app'
  return null
}

let dataSourceSet = false

/** The synthesizer's data files for the presets `doc` uses, read from disk. */
async function loadMusicData(doc: MusicDoc): Promise<void> {
  if (!dataSourceSet) {
    const dir = musicModelsDir()
    if (!dir)
      throw new CliError(
        EXIT.file,
        "the music synthesizer's data files were not found",
        undefined,
        {
          reason: 'file_not_found',
          suggestion: 'install the gladoffice package again',
        },
      )
    setDataSource(async (file) => {
      const path = resolve(dir, file)
      if (!path.startsWith(dir + sep)) throw new Error(`bad data file name "${file}"`)
      return new Uint8Array(readFileSync(path))
    })
    dataSourceSet = true
  }
  await loadDataFor(doc)
}

interface RenderOptions {
  bits?: 16 | 24
  /** MP3: the constant bitrate, kbit/s (default 192) */
  kbps?: number
  start?: number
  end?: number
  /** without `end`: keep the release and reverb tail after the score's end */
  tail?: boolean
  /** the reference recording and what of it to write (docs/spec/music/reference.md, Export) */
  reference?: { audio: ReferenceAudio; mix: ReferenceMix }
}

/** a `.gladmusic` as a sound, for a score track of an audio project (docs/spec/audio.md, Score tracks) */
export async function renderScoreSound(bytes: Uint8Array) {
  const { readScore, scoreSound } = await import('@gladoffice/audio-core/score-source')
  const doc = await readScore(bytes)
  await loadMusicData(doc)
  return scoreSound(renderScore(doc))
}

/** seconds a render without `end` fades out over at the score's end (cli-and-acceptance.md, Film timing) */
const RENDER_END_FADE_SECONDS = 0.02

const dbfs = (x: number) => (x > 0 ? Math.round(20 * Math.log10(x) * 10) / 10 : -Infinity)

/** A buffer that ends at the score's end, with the short fade there: a cue as long as its bars. */
function fadeAtEnd(buffer: StereoBuffer): StereoBuffer {
  const fade = Math.min(buffer.left.length, Math.round(RENDER_END_FADE_SECONDS * buffer.sampleRate))
  for (const ch of [buffer.left, buffer.right])
    for (let i = 0, k = ch.length - fade; i < fade; i++, k++)
      ch[k] = ch[k]! * ((fade - i - 1) / fade)
  return buffer
}

const scoreEnd = (doc: MusicDoc): number => {
  const arrangement = arrange(doc)
  return secondsAt(arrangement, arrangement.totalBeats)
}

/**
 * The song's stems (docs/spec/music/synthesizer.md, Stems), each as long as `renderMusic`
 * writes the mix: to the score's end with its fade, or with the tail after it.
 */
export async function songStems(
  doc: MusicDoc,
  options: { lossy: boolean; muted: boolean; tail: boolean },
): Promise<{ stems: Stems; render: (index: number) => StemPart }> {
  await loadMusicData(doc)
  const { muted, tail, lossy } = options
  const stems = scoreStems(doc, { muted, to: tail ? Infinity : scoreEnd(doc) })
  return {
    stems,
    render: (index) => {
      const stem = stems.render(index)
      if (!tail) fadeAtEnd(stem)
      const { id } = stems.tracks[index]!
      return { ...stem, id, count: stems.tracks.length, peak: stemPeak(stem, lossy) }
    },
  }
}

/** Samples as a sound file with the song's tags; `dropped`: the fields its format cannot hold. */
export async function encodeSong(
  buffer: StereoBuffer,
  format: 'wav' | 'mp3' | 'm4a' | 'flac',
  doc: MusicDoc,
  options: { bits?: 16 | 24; kbps?: number } = {},
): Promise<{ bytes: Uint8Array; dropped: string[] }> {
  const bits = options.bits ?? (format === 'flac' ? 24 : 16)
  const encoded =
    format === 'wav'
      ? encodeWav([buffer.left, buffer.right], buffer.sampleRate, bits)
      : format === 'flac'
        ? encodeFlacAudio(buffer, bits)
        : // MP3 at `kbps`; M4A as the app writes it (AAC-LC, 192 kbit/s)
          await encodeSound([buffer.left, buffer.right], buffer.sampleRate, format, {
            ...(format === 'mp3' ? { kbps: options.kbps } : {}),
          })
  // the song's metadata in the file's own tags (docs/spec/music/interchange.md, Song
  // metadata), through the one writer of sound files with Info: what the format cannot hold
  // is left out and named, what it holds is read back
  return tagged(encoded, format, soundTags(doc.meta))
}

export async function renderMusic(
  doc: MusicDoc,
  format: 'wav' | 'mp3' | 'm4a' | 'flac',
  options: RenderOptions,
): Promise<{ bytes: Uint8Array; dropped: string[]; detail: Record<string, unknown> }> {
  await loadMusicData(doc)
  const atEnd = options.end === undefined && !options.tail
  let buffer = renderScore(doc, {
    ...(options.start !== undefined ? { from: options.start } : {}),
    to: options.end ?? (atEnd ? scoreEnd(doc) : Infinity),
  })
  if (atEnd) fadeAtEnd(buffer)
  if (options.reference)
    buffer = mixReference(
      buffer,
      options.reference.audio,
      doc.reference ?? { offsetMs: 0, volume: 1 },
      options.reference.mix,
      options.start,
    )
  if (format === 'mp3' || format === 'm4a') lossyHeadroom(buffer.left, buffer.right)
  let peak = 0
  let sum = 0
  for (const ch of [buffer.left, buffer.right])
    for (let i = 0; i < ch.length; i++) {
      const x = Math.abs(ch[i]!)
      if (x > peak) peak = x
      sum += x * x
    }
  const frames = buffer.left.length
  const rms = frames ? Math.sqrt(sum / (2 * frames)) : 0
  const bits = options.bits ?? (format === 'flac' ? 24 : 16)
  return {
    ...(await encodeSong(buffer, format, doc, options)),
    detail: {
      format,
      ...(format === 'mp3'
        ? { bitrate: options.kbps ?? 192 }
        : format === 'm4a'
          ? { bitrate: 192 }
          : { bits }),
      seconds: Math.round((frames / buffer.sampleRate) * 1000) / 1000,
      sampleRate: buffer.sampleRate,
      peakDb: dbfs(peak),
      rmsDb: dbfs(rms),
      silent: peak < 1e-4,
    },
  }
}

/**
 * The editor's score export (apps/music/src/score-export.ts, docs/spec/music.md, Score PDF
 * and image) in jsdom: Bravura from disk, the PDF's words in the standard Times faces
 * (right-to-left lyrics shaped in the GladOffice fonts of their script, from disk),
 * a PNG drawn from the SVG in a local browser (the diagram renderer's page).
 */
export async function renderScoreFile(
  doc: MusicDoc,
  format: 'pdf' | 'svg' | 'png',
  options: { accompaniment: boolean; allowMissingFonts?: boolean; page?: number },
): Promise<{ bytes: Uint8Array[]; detail: Record<string, unknown> }> {
  const font = bravuraPath()
  if (!font)
    throw new CliError(EXIT.file, 'the music font (bravura.woff2) was not found', undefined, {
      reason: 'file_not_found',
      suggestion: 'reinstall gladoffice, or render audio',
    })
  const { ensureDom } = await import('../dom')
  await ensureDom()
  const fontBytes = new Uint8Array(readFileSync(font))
  // Hebrew, Arabic and Persian lyrics: the GladOffice faces of their script, read from disk
  configureLocalFontFiles()
  const sung = doc.sections.flatMap((section) =>
    section.bars.flatMap((bar) =>
      Object.values(bar.notes).flatMap((events) =>
        events.flatMap((e) => (e.lyric ?? []).map((l) => l.text)),
      ),
    ),
  )
  await measureTextWithoutCanvas(fontBytes, sung.join(''))
  const { exportScore, isRtlText, scorePageSvgs } = await import('@gladoffice/music/score-export')
  const { en } = await import('@gladoffice/music/strings')
  let missing = ''
  const exportOptions = {
    lang: 'en',
    strings: en,
    locale: Intl.DateTimeFormat().resolvedOptions().locale,
    accompaniment: options.accompaniment,
    musicFont: async () => fontBytes,
    standardText: true,
    missing: (chars: string) => (missing = chars),
  }
  const detail: Record<string, unknown> = { format, accompaniment: options.accompaniment }
  if (format === 'png') {
    const pages = await scorePageSvgs(doc, exportOptions)
    if (options.page !== undefined && options.page > pages.length)
      throw new CliError(
        EXIT.usage,
        `--page ${options.page} is past the score's last page (${pages.length})`,
        undefined,
        { reason: 'invalid_argument' },
      )
    const { rasterizeSvgs } = await import('./diagrams')
    const png = await rasterizeSvgs(options.page ? [pages[options.page - 1]!] : pages)
    if ('reason' in png)
      throw new CliError(EXIT.usage, `PNG ${png.reason}`, undefined, {
        reason: 'unsupported',
        suggestion: 'render --format svg or pdf, or install Chrome, Chromium or Edge',
      })
    return { bytes: png.bytes, detail: { ...detail, pages: pages.length } }
  }
  const svgOrPdf = await exportScore(doc, format, exportOptions)
  if (format === 'pdf') {
    // never a PDF that silently leaves words out
    if (missing && !options.allowMissingFonts)
      throw new CliError(
        EXIT.usage,
        `the PDF would leave out characters no font here can draw: ${[...missing].join(' ')}`,
        { missing },
        {
          reason: 'unsupported',
          suggestion:
            'set GLADOFFICE_FONTS_DIR to the GladOffice fonts (packages/fonts/hosted), render --format svg or png, or pass --allow-missing-fonts to write the PDF without them',
        },
      )
    const { PDFDocument } = await import('pdf-lib')
    detail.pages = (await PDFDocument.load(svgOrPdf)).getPageCount()
    const warnings: string[] = []
    if (missing) {
      detail.missing = missing
      warnings.push(`characters left out (no font for them here): ${[...missing].join(' ')}`)
    }
    if (sung.some(isRtlText))
      warnings.push(
        'right-to-left lyrics are drawn shaped and in order; the order in which PDF readers extract mixed-direction text from them is approximate',
      )
    if (warnings.length) detail.warnings = warnings
  }
  return { bytes: [svgOrPdf], detail }
}

/** The few Bravura glyph metrics the measurement needs (fontkit's font). */
interface MeasureFont {
  unitsPerEm: number
  hasGlyphForCodePoint(cp: number): boolean
  glyphForCodePoint(cp: number): {
    advanceWidth: number
    bbox: { minX: number; minY: number; maxX: number; maxY: number }
  }
}

let measureFont: MeasureFont | undefined
/** The GladOffice faces the lyrics' characters are set in where Times has none, by character. */
let wordFonts = new Map<string, WordFont>()

interface WordFont {
  unitsPerEm: number
  layout(text: string): { advanceWidth: number }
}
/** What the standard Times faces encode (WinAnsi), near enough: a letter past it needs a face. */
const IN_TIMES = /^[\u0020-\u007e\u00a0-\u00ff\u2010-\u2026\u20ac]$/

async function loadWordFonts(text: string): Promise<void> {
  wordFonts = new Map()
  const chars = new Set([...text].filter((c) => !IN_TIMES.test(c)))
  if (!chars.size) return
  // the tatweels a split word is drawn with (score-model.md, Right-to-left lyrics)
  if (/\p{Script=Arabic}/u.test(text)) chars.add('\u0640')
  const [{ fallbackRuns, sfntBytes }, { loadFontkit }] = await Promise.all([
    import('@gladoffice/fonts'),
    import('@gladoffice/pdf-text'),
  ])
  const fontkit = await loadFontkit()
  const families = new Map<string, string>()
  for (const c of chars) {
    const family = fallbackRuns('Source Serif 4', c)[0]?.family
    if (family) families.set(family, (families.get(family) ?? '') + c)
  }
  for (const [family, own] of families) {
    const got = await sfntBytes(family, 400, own)
    for (const face of got.ok ? got.faces : []) {
      const font = fontkit.create(face.bytes) as unknown as WordFont
      for (const c of face.text) if (!wordFonts.has(c)) wordFonts.set(c, font)
    }
  }
}

/**
 * jsdom has no canvas, and VexFlow places everything by measured text: the clef's and
 * key signature's widths, where a stem meets its notehead, where a dot or flag goes. Music
 * glyphs are measured from Bravura's own outlines (as a browser measures them); words in
 * the PDF's standard Times faces (pdf-lib's metrics), and lyrics those cannot draw in the
 * GladOffice faces the PDF sets them in, so words are as wide as they print.
 */
async function measureTextWithoutCanvas(fontBytes: Uint8Array, lyrics: string): Promise<void> {
  await loadWordFonts(lyrics)
  if (!measureFont) {
    const { loadFontkit } = await import('@gladoffice/pdf-text')
    const fontkit = await loadFontkit()
    measureFont = fontkit.create(fontBytes) as unknown as MeasureFont
  }
  const canvas = (
    globalThis as unknown as { HTMLCanvasElement?: { prototype: Record<string, unknown> } }
  ).HTMLCanvasElement
  if (!canvas || canvas.prototype.gladofficeMeasure) return
  const { PDFDocument, StandardFonts } = await import('pdf-lib')
  const pdf = await PDFDocument.create({ updateMetadata: false })
  const times = {
    regular: pdf.embedStandardFont(StandardFonts.TimesRoman),
    bold: pdf.embedStandardFont(StandardFonts.TimesRomanBold),
    italic: pdf.embedStandardFont(StandardFonts.TimesRomanItalic),
    boldItalic: pdf.embedStandardFont(StandardFonts.TimesRomanBoldItalic),
  }
  canvas.prototype.gladofficeMeasure = true
  canvas.prototype.getContext = function () {
    const context = {
      font: '10px serif',
      measureText(text: string) {
        return measureCss(context.font, text, times)
      },
    }
    return context
  }
}

type TimesFaces = Record<
  'regular' | 'bold' | 'italic' | 'boldItalic',
  { widthOfTextAtSize(text: string, size: number): number }
>

/** The text's characters one by one, but those of one GladOffice face together: their letters join. */
function faceRuns(text: string): { char: string; font?: WordFont }[] {
  const out: { char: string; font?: WordFont }[] = []
  for (const char of text) {
    const font = wordFonts.get(char)
    const last = out.at(-1)
    if (font && last?.font === font) last.char += char
    else out.push({ char, ...(font ? { font } : {}) })
  }
  return out
}

/** A canvas `measureText` for a CSS font: Bravura glyphs from the font, words in Times. */
function measureCss(css: string, text: string, times: TimesFaces) {
  const m = /(\d+(?:\.\d+)?)(px|pt)\s+(.*)$/.exec(css)
  const size = m ? (m[2] === 'pt' ? (Number(m[1]) * 4) / 3 : Number(m[1])) : 10
  const music = /bravura/i.test(m?.[3]?.split(',')[0] ?? '')
  const bold = /\b(bold|[6-9]00)\b/.test(css)
  const face =
    times[/\bitalic\b/.test(css) ? (bold ? 'boldItalic' : 'italic') : bold ? 'bold' : 'regular']
  const font = measureFont
  let width = 0
  let ascent = 0
  let descent = 0
  let left = 0
  let right = 0
  for (const { char, font: own } of faceRuns(text)) {
    if (own) {
      width += (own.layout(char).advanceWidth * size) / own.unitsPerEm
      right = width
      ascent = Math.max(ascent, size * 0.7)
      descent = Math.max(descent, size * 0.2)
      continue
    }
    const cp = char.codePointAt(0)!
    if (music && font?.hasGlyphForCodePoint(cp)) {
      const scale = size / font.unitsPerEm
      const glyph = font.glyphForCodePoint(cp)
      const box = glyph.bbox
      if (width === 0) left = -box.minX * scale
      ascent = Math.max(ascent, box.maxY * scale)
      descent = Math.max(descent, -box.minY * scale)
      right = width + box.maxX * scale
      width += glyph.advanceWidth * scale
      continue
    }
    let w: number
    try {
      w = face.widthOfTextAtSize(char, size)
    } catch {
      w = size * 0.5 // outside WinAnsi
    }
    width += w
    right = width
    ascent = Math.max(ascent, size * 0.7)
    descent = Math.max(descent, size * 0.2)
  }
  return {
    width,
    actualBoundingBoxAscent: ascent,
    actualBoundingBoxDescent: descent,
    actualBoundingBoxLeft: left,
    actualBoundingBoxRight: right,
    fontBoundingBoxAscent: size * 0.9,
    fontBoundingBoxDescent: size * 0.25,
  }
}

// ── library ────────────────────────────────────────────────────────────

const PIECE_ID = /^[a-z0-9][a-z0-9-]*$/

/** the library's folder; null where its files come from our site */
function libraryDir(env: NodeJS.ProcessEnv): string | null {
  const dir = musicLibraryDir(env)
  if (!dir && musicFromSite(env)) return null
  if (!dir)
    throw unavailable('this installation has no music library', 'library:music', {
      suggestion: 'start a song with `gladoffice music create`',
      install_hint:
        'set GLADOFFICE_MUSIC_LIBRARY to a folder with the library (catalog.json, search.json, i18n/, pieces/)',
    })
  return resolve(dir)
}

/**
 * The library's code, loaded on first use: its strings module uses Vite's `import.meta.glob`
 * (build.mjs defines it for the bundle), so the other commands never evaluate it.
 */
const libraryModule = () => import('@gladoffice/music-library')

/** The library's files, from disk or our site: the URLs the library builds map back to paths. */
export async function libraryFiles(env: NodeJS.ProcessEnv): Promise<LibraryFiles> {
  const dir = libraryDir(env)
  const { LibraryFiles, musicLibraryBase } = await libraryModule()
  const base = musicLibraryBase()
  return new LibraryFiles(async (url) => {
    const rel = decodeURIComponent(url.startsWith(base) ? url.slice(base.length) : '')
    if (!dir) {
      const bytes = rel ? await siteFile(env, 'music', `music/${rel}`) : null
      return new Response(bytes && new Uint8Array(bytes), { status: bytes ? 200 : 404 })
    }
    const path = resolve(dir, rel)
    if (!rel || !path.startsWith(dir + sep) || !existsSync(path))
      return new Response(null, { status: 404 })
    return new Response(readFileSync(path))
  })
}

export async function searchLibrary(
  files: LibraryFiles,
  lang: string,
  query: LibraryQuery,
): Promise<{ total: number; pieces: LibraryResult[] }> {
  const { queryLibrary } = await libraryModule()
  return queryLibrary(files, uiLang(lang), query)
}

/** A library piece's `.gladmusic` text, checked against the catalogue and the parser. */
export async function libraryPiece(
  env: NodeJS.ProcessEnv,
  id: string,
  /** a song's words in this language when the library has them (music-library.md, Lyrics) */
  lang?: string,
): Promise<{ text: string; doc: MusicDoc; entry: LibraryPiece }> {
  const files = await libraryFiles(env)
  // the main catalogue, else the shards' (docs/spec/music-library.md, Lookup by id)
  const found = PIECE_ID.test(id) ? await files.find(id) : undefined
  if (!found) {
    const ids = (await files.catalog({ shards: true })).pieces.map((p) => p.id)
    const guess = didYouMean(id, ids)
    throw new CliError(EXIT.usage, `no music library piece "${id}"`, undefined, {
      reason: 'target_not_found',
      suggestion: guess
        ? `did you mean "${guess}"? (\`gladoffice music search\` lists the ids)`
        : 'run `gladoffice music search <words>` for piece ids',
    })
  }
  const text = await files.piece(id, lang)
  return { text, doc: parseMusic(text, `library piece ${id}`), entry: found.piece }
}

/**
 * A library piece as MusicXML (`.mxl`; music-library.md, Download): the pack's score where the
 * catalogue marks `score: 1`, else exported from the piece, as the library view does.
 */
export async function libraryScore(
  env: NodeJS.ProcessEnv,
  entry: LibraryPiece,
  lang?: string,
): Promise<Uint8Array> {
  return (await libraryFiles(env)).musicXml(entry, lang)
}

// ── interchange ────────────────────────────────────────────────────────
