// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import {
  applyMusicOps,
  BPM_RANGE,
  checkScore,
  encodeWav,
  harmonyCandidates,
  musicOpCatalogBody,
  MusicFileError,
  parseChord,
  parseKey,
  parseMusicFile,
  renderScore,
  type Issue,
  type IssueCode,
  type MusicDoc,
  type StereoBuffer,
  type TimeSig,
} from '../../../music-core/src/index'
import { loadDataFor, setDataSource } from '../../../music-core/src/synth/load-data'
import { starterScore } from '../../../../apps/music/src/starter'
import type { LibraryFiles, LibraryQuery, LibraryResult } from '../../../music-library/src/index'
import type { IssueDraft } from '../check'
import { renderGroups, signatureFromSchema, withFingerprint, type OpCatalog } from '../op-catalog'
import { musicLibraryDir, musicModelsDir, mp3WasmPath } from '../resources'
import { CliError, EXIT } from '../result'
import { didYouMean } from '../suggest'

/**
 * GladOffice music (`.gladmusic`, docs/spec/music.md, Command line and MCP): the score
 * model, op catalog, checker, synthesizer and interchange are the editor's own
 * (packages/music-core, DOM-free); the starter is the editor's New Song; the library is
 * the music library's catalogue and search (packages/music-library).
 */

// ── files ──────────────────────────────────────────────────────────────

export function parseMusic(bytes: Uint8Array | string, file: string): MusicDoc {
  try {
    return parseMusicFile(bytes)
  } catch (err) {
    if (err instanceof MusicFileError || err instanceof Error)
      throw new CliError(
        EXIT.file,
        `${file}: not a GladOffice music file (${err.message})`,
        undefined,
        {
          reason: 'invalid_argument',
          suggestion:
            'pass a .gladmusic file; MusicXML and MIDI convert with `gladoffice convert --to gladmusic`',
        },
      )
    throw err
  }
}

/** One line: title, tempo, key, meter, sections, bars, tracks, issues. */
export function musicSummary(doc: MusicDoc) {
  const bars = doc.sections.reduce((n, s) => n + s.bars.length, 0)
  const issues = checkScore(doc)
  return {
    title: doc.meta.title,
    ...(doc.meta.composer ? { composer: doc.meta.composer } : {}),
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
  'Music ops (gladoffice music apply --ops): a JSON array; every entry has "op". A batch is atomic.',
  'Sections are addressed by id; bars, notes and beats are 1-based; notes count within one voice (1-8, default 1). Every voice of a bar is exactly full: a longer duration consumes the following notes or rests, a shorter one leaves rests.',
  'Pitches are MIDI numbers or names ("F#5"; a paste clip\'s events take MIDI numbers and {base, dots?} durations); durations "1" "2" "4" "8" "16" "32" "64" with "." or ".." for dots. Tracks: notes tracks hold written notes; auto tracks (pad, arp, bass, drums) play patterns from the chord symbols.',
  'Field notation: bare = string, n = number, bool = boolean, ? = optional, a|b = one of. `gladoffice music read <file>` shows the section ids, tracks and notes.',
]

/** The guide prints each op's typed fields: the MCP tools advertise the ops by name only. */
export function musicGuideText(group?: string): string {
  const catalog = musicOpCatalog()
  const typed = {
    ...catalog,
    ops: catalog.ops.map((e) =>
      e.schema ? { ...e, signature: signatureFromSchema(e.schema) } : e,
    ),
  }
  const examples = catalog.ops
    .filter((e) => (!group || e.group === group) && e.examples?.length)
    .flatMap((e) => e.examples!)
  return [
    ...MUSIC_GUIDE_INTRO,
    '',
    ...renderGroups(typed, group),
    ...(examples.length ? ['', 'Examples:', ...examples.map((x) => `  ${x}`)] : []),
    '',
    '`gladoffice music check` lists what is still wrong; `gladoffice music render --out song.wav` lets you hear it.',
  ].join('\n')
}

export { applyMusicOps }

// ── check ──────────────────────────────────────────────────────────────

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

export const MUSIC_STYLES = ['pop', 'ballad', 'ambient', 'piano'] as const
export type MusicStyle = (typeof MUSIC_STYLES)[number]

/** Each style is an op batch on the starter's band (pad, arpeggio, bass, kick, snare, hat). */
const STYLE_OPS: Record<MusicStyle, { bpm: number; ops: Record<string, unknown>[] }> = {
  pop: { bpm: 100, ops: [] },
  ballad: {
    bpm: 72,
    ops: [
      { op: 'set_track_instrument', track: 'melody', preset: 'piano' },
      { op: 'set_track_instrument', track: 'arp', preset: 'piano' },
      { op: 'delete_track', track: 'hat' },
      { op: 'set_track_mix', track: 'kick', gainDb: -9 },
      { op: 'set_track_mix', track: 'snare', gainDb: -18 },
    ],
  },
  ambient: {
    bpm: 70,
    ops: [
      { op: 'delete_track', track: 'kick' },
      { op: 'delete_track', track: 'snare' },
      { op: 'delete_track', track: 'hat' },
      { op: 'set_track_instrument', track: 'melody', preset: 'bell' },
      { op: 'set_track_mix', track: 'pad', gainDb: -16, reverbSend: 0.8 },
    ],
  },
  piano: {
    bpm: 90,
    ops: [
      { op: 'set_track_instrument', track: 'melody', preset: 'piano' },
      { op: 'set_track_instrument', track: 'arp', preset: 'piano' },
      { op: 'set_track_instrument', track: 'bass', preset: 'piano' },
      { op: 'delete_track', track: 'pad' },
      { op: 'delete_track', track: 'kick' },
      { op: 'delete_track', track: 'snare' },
      { op: 'delete_track', track: 'hat' },
    ],
  },
}

export interface NewSongOptions {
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
      op: 'set_global',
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

export const AUDIO_FORMATS = ['wav', 'mp3'] as const
export const RENDER_FORMATS = ['wav', 'mp3', 'ogg', 'flac', 'pdf', 'png'] as const
export type RenderFormat = (typeof RENDER_FORMATS)[number]

/** Why a render format is not available here (null: it is). */
export function unavailableReason(format: RenderFormat): string | null {
  if (format === 'ogg')
    return 'Ogg Opus needs the WebCodecs AudioEncoder, which Node does not have; render MP3 or WAV, or export Ogg from the GladOffice app'
  // TODO(music): FLAC, PDF and PNG once the editor's exports land on next (TODO.md)
  if (format === 'flac' || format === 'pdf' || format === 'png')
    return `${format.toUpperCase()} export is not available yet; render WAV or MP3`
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
          suggestion: 'reinstall gladoffice (dist/music-models) or run from a GladOffice checkout',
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

export interface RenderOptions {
  bits?: 16 | 24
  start?: number
  end?: number
}

const dbfs = (x: number) => (x > 0 ? Math.round(20 * Math.log10(x) * 10) / 10 : -Infinity)

export async function renderMusic(
  doc: MusicDoc,
  format: 'wav' | 'mp3',
  options: RenderOptions,
): Promise<{ bytes: Uint8Array; detail: Record<string, unknown> }> {
  await loadMusicData(doc)
  const buffer = renderScore(doc, {
    ...(options.start !== undefined ? { from: options.start } : {}),
    ...(options.end !== undefined ? { to: options.end } : {}),
  })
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
  const bits = options.bits ?? 16
  const bytes =
    format === 'wav'
      ? encodeWav([buffer.left, buffer.right], buffer.sampleRate, bits)
      : await encodeMp3(buffer)
  return {
    bytes,
    detail: {
      format,
      ...(format === 'wav' ? { bits } : { bitrate: 192 }),
      seconds: Math.round((frames / buffer.sampleRate) * 1000) / 1000,
      sampleRate: buffer.sampleRate,
      peakDb: dbfs(peak),
      rmsDb: dbfs(rms),
      silent: peak < 1e-4,
    },
  }
}

type Mp3Codec = WebAssembly.Exports & {
  memory: WebAssembly.Memory
  alloc_pcm: (samples: number) => number
  free_pcm: (ptr: number, samples: number) => void
  encode_mp3: (ptr: number, samples: number, rate: number) => number
  mp3_ptr: (handle: number) => number
  mp3_len: (handle: number) => number
  free_mp3: (handle: number) => void
}

/**
 * The editor's MP3 export (apps/music/src/mp3-encode.ts: rusty_mp3 1.0.5, Apache-2.0, with
 * our PCM-sanitizing wrapper), the WASM read from disk instead of fetched.
 */
async function encodeMp3(buffer: StereoBuffer): Promise<Uint8Array> {
  const path = mp3WasmPath()
  if (!path)
    throw new CliError(EXIT.file, 'the MP3 encoder (rusty_mp3.wasm) was not found', undefined, {
      reason: 'file_not_found',
      suggestion: 'render WAV, or reinstall gladoffice',
    })
  const { instance } = await WebAssembly.instantiate(readFileSync(path))
  const codec = instance.exports as Mp3Codec
  const count = buffer.left.length * 2
  const pcm = codec.alloc_pcm(count)
  let output = 0
  try {
    const samples = new Float32Array(codec.memory.buffer, pcm, count)
    for (let i = 0; i < buffer.left.length; i++) {
      samples[i * 2] = buffer.left[i]!
      samples[i * 2 + 1] = buffer.right[i]!
    }
    output = codec.encode_mp3(pcm, count, buffer.sampleRate)
    if (!output) throw new CliError(EXIT.conversion, 'MP3 encoding failed; render WAV instead')
    return new Uint8Array(codec.memory.buffer, codec.mp3_ptr(output), codec.mp3_len(output)).slice()
  } finally {
    if (output) codec.free_mp3(output)
    codec.free_pcm(pcm, count)
  }
}

// ── library ────────────────────────────────────────────────────────────

const PIECE_ID = /^[a-z0-9][a-z0-9-]*$/

function libraryDir(env: NodeJS.ProcessEnv): string {
  const dir = musicLibraryDir(env)
  if (!dir)
    throw new CliError(EXIT.file, 'the music library is not part of the npm package', undefined, {
      reason: 'file_not_found',
      suggestion:
        'set GLADOFFICE_MUSIC_LIBRARY to a folder with the library (catalog.json, search.json, i18n/, pieces/), or run from a GladOffice checkout',
    })
  return resolve(dir)
}

/**
 * The library's code, loaded on first use: its strings module uses Vite's `import.meta.glob`
 * (build.mjs defines it for the bundle), so the other commands never evaluate it.
 */
const libraryModule = () => import('../../../music-library/src/index')

/** The library's files read from disk: the URLs the library builds map back to paths. */
async function libraryFiles(env: NodeJS.ProcessEnv): Promise<{ dir: string; files: LibraryFiles }> {
  const dir = libraryDir(env)
  const { LibraryFiles, musicLibraryBase } = await libraryModule()
  const base = musicLibraryBase()
  const files = new LibraryFiles(async (url) => {
    const rel = decodeURIComponent(url.startsWith(base) ? url.slice(base.length) : '')
    const path = resolve(dir, rel)
    if (!rel || !path.startsWith(dir + sep) || !existsSync(path))
      return new Response(null, { status: 404 })
    return new Response(readFileSync(path))
  })
  return { dir, files }
}

export async function searchLibrary(
  env: NodeJS.ProcessEnv,
  lang: string,
  query: LibraryQuery,
): Promise<{ total: number; pieces: LibraryResult[] }> {
  const { queryLibrary } = await libraryModule()
  return queryLibrary((await libraryFiles(env)).files, lang, query)
}

/** A library piece's `.gladmusic` text, checked against the catalogue and the parser. */
export async function libraryPiece(
  env: NodeJS.ProcessEnv,
  id: string,
): Promise<{ text: string; doc: MusicDoc }> {
  const { files } = await libraryFiles(env)
  const catalog = await files.catalog()
  const ids = catalog.pieces.map((p) => p.id)
  if (!PIECE_ID.test(id) || !ids.includes(id)) {
    const guess = didYouMean(id, ids)
    throw new CliError(EXIT.usage, `no music library piece "${id}"`, undefined, {
      reason: 'target_not_found',
      suggestion: guess
        ? `did you mean "${guess}"? (\`gladoffice music search\` lists the ids)`
        : 'run `gladoffice music search <words>` for piece ids',
    })
  }
  const text = await files.piece(id)
  return { text, doc: parseMusic(text, `library piece ${id}`) }
}

// ── interchange ────────────────────────────────────────────────────────

export const MUSIC_IMPORTS = ['musicxml', 'mxl', 'xml', 'mid', 'midi'] as const
export const MUSIC_EXPORTS = ['musicxml', 'mid'] as const
