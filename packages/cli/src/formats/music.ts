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
  PRESET_NAMES,
  renderScore,
  type Issue,
  type IssueCode,
  type MusicDoc,
  type StereoBuffer,
  type TimeSig,
} from '@gladoffice/music-core'
import { loadDataFor, setDataSource } from '@gladoffice/music-core/data'
import { encodeFlacAudio } from '@gladoffice/music-core/flac'
import { starterScore } from '@gladoffice/music/starter'
import type {
  LibraryFiles,
  LibraryPiece,
  LibraryQuery,
  LibraryResult,
} from '@gladoffice/music-library'
import type { IssueDraft } from '../check'
import { renderGroups, signatureFromSchema, withFingerprint, type OpCatalog } from '../op-catalog'
import { bravuraPath, musicLibraryDir, musicModelsDir, mp3WasmPath } from '../resources'
import { CliError, EXIT } from '../result'
import { didYouMean } from '../suggest'
import { MUSIC_STYLES, type MusicStyle } from '../commands/music'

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
  'Music ops (`gladoffice music apply --ops`): a JSON array; every entry has "op". A batch is atomic.',
  'Sections are addressed by id; bars, notes and beats are 1-based; notes count within one voice (1-8, default 1). Every voice of a bar is exactly full: a longer duration consumes the following notes or rests, a shorter one leaves rests.',
  'Pitches are MIDI numbers or names ("F#5", in paste clips too); durations "1" "2" "4" "8" "16" "32" "64" (whole = 1) with "." or ".." for dots, or {base, dots?}. Tracks: notes tracks hold written notes; auto tracks (pad, arp, bass, drums) play patterns from the chord symbols.',
  'Writing a melody: set_bar_notes takes bars in the text `music read` prints for a track ("G4/4 B4/4 D5/2 | C5/2. r/4": | between bars, r a rest, C4+E4 a chord, ~ a tie, (D5)/8 a grace note, marks such as dyn=p after a note); a short bar is filled with rests, an overfull one is refused with the beats still free.',
  'Field notation: bare = string, n = number, bool = boolean, ? = optional, a|b = one of. `gladoffice music read <file>` shows the section ids, tracks and notes.',
  'A song from a music model the user runs locally (e.g. YuE2, which writes an ABC score beside its audio): turn the score into an editable song with create_music (abc) or convert, then edit, check and render it. GladOffice never runs or calls such a model itself.',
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
  const text = [
    ...MUSIC_GUIDE_INTRO,
    '',
    ...renderGroups(typed, group),
    ...(examples.length ? ['', 'Examples:', ...examples.map((x) => `  ${x}`)] : []),
    '',
    '`gladoffice music check` lists what is still wrong; `gladoffice music render --out song.wav` lets you hear it.',
  ].join('\n')
  // the instrument presets once, not in every field that takes one
  const presets = PRESET_NAMES.join('|')
  return text.includes(presets)
    ? `${text.split(presets).join('<preset>')}\n\n<preset> is one of: ${PRESET_NAMES.join(', ')}.`
    : text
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

export const RENDER_FORMATS = ['wav', 'mp3', 'ogg', 'flac', 'pdf', 'svg', 'png'] as const
export type RenderFormat = (typeof RENDER_FORMATS)[number]

/** Why a render format is not available here (null: it is). */
export function unavailableReason(format: RenderFormat): string | null {
  if (format === 'ogg')
    return 'Ogg Opus needs the WebCodecs AudioEncoder, which Node does not have; render MP3, FLAC or WAV, or export Ogg from the GladOffice app'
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

interface RenderOptions {
  bits?: 16 | 24
  start?: number
  end?: number
}

const dbfs = (x: number) => (x > 0 ? Math.round(20 * Math.log10(x) * 10) / 10 : -Infinity)

export async function renderMusic(
  doc: MusicDoc,
  format: 'wav' | 'mp3' | 'flac',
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
  const bits = options.bits ?? (format === 'flac' ? 24 : 16)
  const bytes =
    format === 'wav'
      ? encodeWav([buffer.left, buffer.right], buffer.sampleRate, bits)
      : format === 'flac'
        ? encodeFlacAudio(buffer, bits)
        : await encodeMp3(buffer)
  return {
    bytes,
    detail: {
      format,
      ...(format === 'mp3' ? { bitrate: 192 } : { bits }),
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
 * and image) in jsdom: Bravura from disk, the PDF's words in the standard Times faces,
 * a PNG drawn from the SVG in a local browser (the diagram renderer's page).
 */
export async function renderScoreFile(
  doc: MusicDoc,
  format: 'pdf' | 'svg' | 'png',
  options: { accompaniment: boolean },
): Promise<{ bytes: Uint8Array; detail: Record<string, unknown> }> {
  const font = bravuraPath()
  if (!font)
    throw new CliError(EXIT.file, 'the music font (bravura.woff2) was not found', undefined, {
      reason: 'file_not_found',
      suggestion: 'reinstall gladoffice, or render audio',
    })
  const { ensureDom } = await import('../dom')
  await ensureDom()
  const fontBytes = new Uint8Array(readFileSync(font))
  await measureTextWithoutCanvas(fontBytes)
  const { exportScore } = await import('@gladoffice/music/score-export')
  const { en } = await import('@gladoffice/music/strings')
  const svgOrPdf = await exportScore(doc, format === 'png' ? 'svg' : format, {
    lang: 'en',
    strings: en,
    locale: Intl.DateTimeFormat().resolvedOptions().locale,
    accompaniment: options.accompaniment,
    musicFont: async () => fontBytes,
    standardText: true,
  })
  const detail: Record<string, unknown> = { format, accompaniment: options.accompaniment }
  if (format === 'pdf') {
    const { PDFDocument } = await import('pdf-lib')
    detail.pages = (await PDFDocument.load(svgOrPdf)).getPageCount()
    return { bytes: svgOrPdf, detail }
  }
  if (format === 'svg') return { bytes: svgOrPdf, detail }
  const { rasterizeSvg } = await import('./diagrams')
  const png = await rasterizeSvg(new TextDecoder().decode(svgOrPdf))
  if ('reason' in png)
    throw new CliError(EXIT.usage, `PNG ${png.reason}`, undefined, {
      reason: 'unsupported',
      suggestion: 'render --format svg or pdf, or install Chrome, Chromium or Edge',
    })
  return { bytes: png.bytes, detail }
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

/**
 * jsdom has no canvas, and VexFlow places everything by measured text: the clef's and
 * key signature's widths, where a stem meets its notehead, where a dot or flag goes. Music
 * glyphs are measured from Bravura's own outlines (as a browser measures them); words in
 * the PDF's standard Times faces (pdf-lib's metrics), so lyrics and labels are as wide
 * as they print.
 */
async function measureTextWithoutCanvas(fontBytes: Uint8Array): Promise<void> {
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
  const pdf = await PDFDocument.create()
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
  for (const char of text) {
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
 * The editor's MP3 export (packages/audio-core/src/encoders/mp3.ts: rusty_mp3 1.0.5, Apache-2.0, with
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
const libraryModule = () => import('@gladoffice/music-library')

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
): Promise<{ text: string; doc: MusicDoc; entry: LibraryPiece }> {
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
  const entry = catalog.pieces.find((p) => p.id === id)!
  return { text, doc: parseMusic(text, `library piece ${id}`), entry }
}

// ── interchange ────────────────────────────────────────────────────────
