// SPDX-License-Identifier: Apache-2.0
import { LIBRARY_SORTS, type LibrarySort } from '../../../music-library/src/sort'
import { basename, extname } from 'node:path'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { checkResult } from '../check'
import {
  applyMusicOps,
  libraryPiece,
  MUSIC_CHECKS,
  MUSIC_STYLES,
  musicIssueDrafts,
  musicSummary,
  newSong,
  parseMusic,
  RENDER_FORMATS,
  renderMusic,
  renderScoreFile,
  searchLibrary,
  unavailableReason,
  type RenderFormat,
} from '../formats/music'
import {
  importAbc,
  scoreText,
  serialize,
  suggestChords,
  type MusicDoc,
  type VoiceNo,
} from '../../../music-core/src/index'
import { readInput, resolveInput, resolveOutput, writeOutput } from '../fs'
import { opSuggestion } from '../op-errors'
import { parseOpsArray, readOpsInput } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'

const VERBS = ['read', 'apply', 'check', 'create', 'render', 'harmonize', 'search', 'open']

export const musicCommand: CommandDef = {
  name: 'music',
  summary:
    'Read, edit, check, create and render GladOffice music (.gladmusic): the score as text, every op of the music editor, the checker, a new song from the starter, WAV, MP3 and FLAC audio, the score as PDF, SVG or PNG, chord suggestions, and the music library (search, open a copy).',
  usage:
    'music read <file.gladmusic> [--section id] | music apply <file.gladmusic> --ops <file|-> [--dry-run] [--out <path>] [--force] | music check <file.gladmusic> | music create --out <file.gladmusic> [--title t] [--key k] [--bpm n] [--meter n/d] [--chords "C G | Am F"] [--style s] [--abc <file.abc>] [--force] | music render <file.gladmusic> --out <path> [--format wav|mp3|flac|pdf|svg|png] [--bits 16|24] [--start s] [--end s] [--no-accompaniment] [--force] | music harmonize <file.gladmusic> --section id [--bar n] [--to-bar n] [--track id] [--voice n] | music search [query] [--style l] [--mood l] [--use l] [--instrument l] [--place l] [--tempo l] [--length l] [--loop] [--sort default|popularity|name|author|length|tempo] [--limit n] [--lang x] | music open <piece-id> --out <file.gladmusic> [--force]',
  options: [
    {
      name: 'section',
      value: 'id',
      description: 'read: only this section; harmonize: the section (required)',
    },
    { name: 'ops', value: 'file', description: 'apply: JSON ops file, or "-" for stdin' },
    { name: 'dry-run', description: 'apply: validate the ops without writing' },
    {
      name: 'out',
      value: 'path',
      description:
        'apply: write here instead of in place; create/open: the new .gladmusic (required); render: the audio or score file (required)',
    },
    { name: 'force', description: 'overwrite an existing output file' },
    { name: 'title', value: 'text', description: 'create: the song title (default Untitled)' },
    {
      name: 'key',
      value: 'key',
      description: 'create: the key, "D major", "A minor" (default C major)',
    },
    {
      name: 'bpm',
      value: 'n',
      description:
        'create: the tempo in BPM (default by style: pop 100, ballad 72, ambient 70, piano 90)',
    },
    {
      name: 'meter',
      value: 'n/d',
      description: 'create: the time signature, 3/4, 6/8 (default 4/4)',
    },
    {
      name: 'chords',
      value: 'chords',
      description:
        'create: chord symbols, one bar each ("C G Am F"), or bars split by | with their chords spread over the beats ("C | G | Am F"); default C G Am F twice',
    },
    {
      name: 'style',
      value: 'style',
      description: `create: the band, ${MUSIC_STYLES.join(', ')} (default pop); search: style ids, groups or regions, comma-separated`,
    },
    {
      name: 'abc',
      value: 'file',
      description: 'create: the song from an ABC notation file instead of the starter',
    },
    {
      name: 'format',
      value: 'format',
      description:
        'render: wav, mp3, flac (audio), pdf, svg or png (the score; png needs a local Chrome, Chromium or Edge); default: the --out extension; ogg is not available here',
    },
    {
      name: 'no-accompaniment',
      description: 'render pdf, svg or png: the notes tracks only, without the auto tracks',
    },
    {
      name: 'bits',
      value: '16|24',
      description: 'render: WAV (default 16) or FLAC (default 24) bit depth',
    },
    { name: 'start', value: 'seconds', description: 'render: from this time (default 0)' },
    {
      name: 'end',
      value: 'seconds',
      description: 'render: up to this time (default the end, with the reverb tail)',
    },
    { name: 'bar', value: 'n', description: 'harmonize: first bar, 1-based (default 1)' },
    { name: 'to-bar', value: 'n', description: 'harmonize: last bar (default the last)' },
    {
      name: 'track',
      value: 'id',
      description: 'harmonize: the melody track (default the first notes track)',
    },
    { name: 'voice', value: 'n', description: "harmonize: the melody's voice, 1-8 (default 1)" },
    {
      name: 'mood',
      value: 'list',
      description: 'search: moods, comma-separated (calm, happy, warm, epic…)',
    },
    {
      name: 'use',
      value: 'list',
      description: 'search: uses, comma-separated (video, podcast, game, study…)',
    },
    {
      name: 'instrument',
      value: 'list',
      description: 'search: instrument presets, comma-separated (piano, guitar, strings…)',
    },
    {
      name: 'place',
      value: 'list',
      description: 'search: countries or cultures, comma-separated (china, ireland, brazil…)',
    },
    {
      name: 'tempo',
      value: 'list',
      description: 'search: tempo bands, comma-separated (slow, medium, fast)',
    },
    {
      name: 'length',
      value: 'list',
      description: 'search: length bands, comma-separated (short, medium, long, extended)',
    },
    { name: 'loop', description: 'search: only pieces that loop seamlessly' },
    {
      name: 'sort',
      value: 'order',
      description: `search: ${LIBRARY_SORTS.join(', ')} (default: category order, or search relevance)`,
    },
    { name: 'limit', value: 'n', description: 'search: at most this many pieces (default 20)' },
    {
      name: 'lang',
      value: 'lang',
      description: 'search: names and descriptions in this language where translated (default en)',
    },
  ],
  async run(args, ctx) {
    const [verb, file] = args.positionals
    switch (verb) {
      case 'read':
        return read(file, args, ctx)
      case 'apply':
        return apply(file, args, ctx)
      case 'check':
        return check(file, ctx)
      case 'create':
        return create(args, ctx)
      case 'render':
        return render(file, args, ctx)
      case 'harmonize':
        return harmonize(file, args, ctx)
      case 'search':
        return search(file, args, ctx)
      case 'open':
        return open(file, args, ctx)
      default:
        throw new CliError(
          EXIT.usage,
          `expected "music ${VERBS.join('|')}"`,
          { supported: VERBS },
          {
            reason: verb === undefined ? 'missing_argument' : 'invalid_argument',
            suggestion: 'run `gladoffice help music`',
          },
        )
    }
  },
}

function load(file: string | undefined, ctx: CommandContext): { path: string; doc: MusicDoc } {
  const path = resolveInput(file, ctx)
  return { path, doc: parseMusic(readInput(path), path) }
}

function sectionFlag(args: ParsedArgs, doc: MusicDoc, required = false): string | undefined {
  const section = flagString(args, 'section')
  if (section === undefined) {
    if (required)
      throw new CliError(EXIT.usage, 'missing --section <id>', undefined, {
        reason: 'missing_argument',
        suggestion: `sections: ${doc.sections.map((s) => s.id).join(', ')}`,
      })
    return undefined
  }
  if (!doc.sections.some((s) => s.id === section))
    throw new CliError(
      EXIT.usage,
      `unknown section "${section}"`,
      { available: doc.sections.map((s) => s.id) },
      {
        reason: 'target_not_found',
        suggestion: `sections: ${doc.sections.map((s) => s.id).join(', ')}`,
      },
    )
  return section
}

function intFlag(args: ParsedArgs, name: string, min: number, max = Infinity): number | undefined {
  const raw = flagString(args, name)
  if (raw === undefined) return undefined
  const n = Number(raw)
  if (!Number.isInteger(n) || n < min || n > max)
    throw new CliError(
      EXIT.usage,
      `--${name} must be a whole number from ${min}${max < Infinity ? ` to ${max}` : ''}`,
      undefined,
      {
        reason: 'invalid_argument',
      },
    )
  return n
}

function secondsFlag(args: ParsedArgs, name: string): number | undefined {
  const raw = flagString(args, name)
  if (raw === undefined) return undefined
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0)
    throw new CliError(EXIT.usage, `--${name} must be seconds, 0 or more`, undefined, {
      reason: 'invalid_argument',
    })
  return n
}

function read(file: string | undefined, args: ParsedArgs, ctx: CommandContext): CommandResult {
  const { path, doc } = load(file, ctx)
  const section = sectionFlag(args, doc)
  const s = musicSummary(doc)
  const head = `${basename(path)}: "${s.title}"${s.composer ? ` by ${s.composer}` : ''}, ${s.bpm} BPM, ${s.key}, ${s.meter}, ${s.sections} section(s), ${s.bars} bar(s), ${s.tracks} track(s), ${s.issues} issue(s)`
  const text = scoreText(doc, section)
  // the score text is the human output; --json carries it as detail.text
  if (flagBool(args, 'json')) return { summary: head, detail: { ...s, text } }
  return { summary: `${head}\n${text}` }
}

function apply(file: string | undefined, args: ParsedArgs, ctx: CommandContext): CommandResult {
  const { path, doc } = load(file, ctx)
  const { text, source } = readOpsInput(args, ctx)
  const ops = parseOpsArray(text, source)
  const result = applyMusicOps(doc, ops)
  if ('failure' in result) {
    const f = result.failure
    throw new CliError(
      EXIT.usage,
      `op ${f.index} (${f.op}) rejected: ${f.error}`,
      {
        failures: [f],
        batch: { total: ops.length, applied: 0, failed: 1, skipped: ops.length - f.index - 1 },
      },
      { reason: f.reason, suggestion: opSuggestion(f, 'music') },
    )
  }
  const issues = musicIssueDrafts(result.doc)
  const errors = issues.filter((i) => i.level === 'error').length
  const check = {
    errors,
    warnings: issues.length - errors,
    ...(issues.length ? { first: issues.slice(0, 5).map((i) => `${i.path}: ${i.message}`) } : {}),
  }
  const detail = { ops: ops.length, records: result.summary, check }
  if (flagBool(args, 'dry-run'))
    return { summary: `dry run: ${ops.length} op(s) validated, nothing written`, detail }
  const out = flagString(args, 'out')
  const output = resolveOutput(out, ctx, {
    fallback: path,
    force: flagBool(args, 'force'),
    fresh: out !== undefined,
  })
  writeOutput(output, serialize(result.doc))
  return {
    summary: `applied ${ops.length} op(s) to ${basename(output)}${issues.length ? `; ${issues.length} check finding(s), see detail.check` : ''}`,
    outputPath: output,
    detail: {
      ...detail,
      next: 'run `gladoffice music read` to confirm, `gladoffice music render` to hear it',
    },
  }
}

function check(file: string | undefined, ctx: CommandContext): CommandResult {
  const path = resolveInput(file, ctx)
  let doc: MusicDoc
  try {
    doc = parseMusic(readInput(path), path)
  } catch (err) {
    return checkResult(
      path,
      [{ code: 'parse', level: 'error', path: 'file', message: (err as Error).message }],
      MUSIC_CHECKS,
    )
  }
  return checkResult(path, musicIssueDrafts(doc), MUSIC_CHECKS)
}

/** the starter's options, which a song from ABC notation does not take */
const STARTER_FLAGS = ['key', 'bpm', 'meter', 'chords', 'style'] as const

function create(args: ParsedArgs, ctx: CommandContext): CommandResult {
  const abc = flagString(args, 'abc')
  if (abc !== undefined) return createFromAbc(abc, args, ctx)
  const bpmRaw = flagString(args, 'bpm')
  const bpm = bpmRaw === undefined ? undefined : Number(bpmRaw)
  const doc = newSong({
    ...(flagString(args, 'title') !== undefined ? { title: flagString(args, 'title') } : {}),
    ...(flagString(args, 'key') !== undefined ? { key: flagString(args, 'key') } : {}),
    ...(bpm !== undefined ? { bpm } : {}),
    ...(flagString(args, 'meter') !== undefined ? { meter: flagString(args, 'meter') } : {}),
    ...(flagString(args, 'chords') !== undefined ? { chords: flagString(args, 'chords') } : {}),
    ...(flagString(args, 'style') !== undefined ? { style: flagString(args, 'style') } : {}),
  })
  const output = resolveOutput(flagString(args, 'out'), ctx, {
    force: flagBool(args, 'force'),
    fresh: true,
  })
  writeOutput(output, serialize(doc))
  const s = musicSummary(doc)
  return {
    summary: `created ${basename(output)} (${s.bpm} BPM, ${s.key}, ${s.meter}, ${s.bars} bar(s), ${s.tracks} track(s))`,
    outputPath: output,
    detail: {
      ...s,
      next: 'the melody track is empty: `gladoffice guide music notes` for its ops, then `gladoffice music apply`',
    },
  }
}

/** `music create --abc`: the first tune of an ABC file as a new song (music.md, ABC). */
function createFromAbc(abc: string, args: ParsedArgs, ctx: CommandContext): CommandResult {
  const mixed = STARTER_FLAGS.filter((name) => flagString(args, name) !== undefined)
  if (mixed.length)
    throw new CliError(
      EXIT.usage,
      `--abc takes the song from the ABC notation; it does not mix with ${mixed.map((n) => `--${n}`).join(', ')}`,
      undefined,
      { reason: 'invalid_argument', suggestion: 'set key, tempo and meter in the ABC header' },
    )
  const input = resolveInput(abc, ctx)
  let result: ReturnType<typeof importAbc>
  try {
    result = importAbc(readInput(input), { title: basename(input, extname(input)) })
  } catch (err) {
    throw new CliError(
      EXIT.conversion,
      `cannot read ${basename(input)} as ABC notation: ${err instanceof Error ? err.message : String(err)}`,
      undefined,
      { reason: 'conversion_failed' },
    )
  }
  const { doc, report } = result
  const title = flagString(args, 'title')
  if (title !== undefined) doc.meta.title = title
  const output = resolveOutput(flagString(args, 'out'), ctx, {
    force: flagBool(args, 'force'),
    fresh: true,
  })
  writeOutput(output, serialize(doc))
  if (report.length)
    ctx.warn({
      code: 'music_deviations',
      message: `${report.length} thing(s) were dropped or approximated (detail.report)`,
    })
  const s = musicSummary(doc)
  return {
    summary: `created ${basename(output)} from ABC notation (${s.bpm} BPM, ${s.key}, ${s.meter}, ${s.bars} bar(s), ${s.tracks} track(s))`,
    outputPath: output,
    detail: { ...s, report: report.slice(0, 200), deviations: report.length },
  }
}

const SUPPORTED = RENDER_FORMATS.filter((format) => format !== 'ogg')

async function render(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path, doc } = load(file, ctx)
  const out = flagString(args, 'out')
  if (!out)
    throw new CliError(EXIT.usage, 'missing --out <path>', undefined, {
      reason: 'missing_argument',
    })
  const format = (flagString(args, 'format') ?? extname(out).slice(1)).toLowerCase()
  if (!(RENDER_FORMATS as readonly string[]).includes(format))
    throw new CliError(
      EXIT.usage,
      `cannot render .gladmusic to "${format}"`,
      { supported: SUPPORTED },
      {
        reason: 'unsupported',
        suggestion: `use --format ${SUPPORTED.join('|')} (or an --out with one of those extensions)`,
      },
    )
  const why = unavailableReason(format as RenderFormat)
  if (why)
    throw new CliError(
      EXIT.usage,
      why,
      { supported: SUPPORTED },
      {
        reason: 'unsupported',
        suggestion: 'use --format mp3, flac or wav',
      },
    )
  if (format === 'pdf' || format === 'svg' || format === 'png') {
    const output = resolveOutput(out, ctx, { force: flagBool(args, 'force'), fresh: true })
    const result = await renderScoreFile(doc, format, {
      accompaniment: !flagBool(args, 'no-accompaniment'),
    })
    writeOutput(output, result.bytes)
    return {
      summary: `rendered the score of ${basename(path)} → ${basename(output)}${result.detail.pages ? ` (${String(result.detail.pages)} pages)` : ''}`,
      outputPath: output,
      detail: result.detail,
    }
  }
  const bitsRaw = intFlag(args, 'bits', 16, 24)
  if (bitsRaw !== undefined && bitsRaw !== 16 && bitsRaw !== 24)
    throw new CliError(EXIT.usage, '--bits must be 16 or 24', undefined, {
      reason: 'invalid_argument',
    })
  const start = secondsFlag(args, 'start')
  const end = secondsFlag(args, 'end')
  if (start !== undefined && end !== undefined && end <= start)
    throw new CliError(EXIT.usage, '--end must be after --start', undefined, {
      reason: 'invalid_argument',
    })
  const output = resolveOutput(out, ctx, { force: flagBool(args, 'force'), fresh: true })
  const result = await renderMusic(doc, format as 'wav' | 'mp3' | 'flac', {
    ...(bitsRaw ? { bits: bitsRaw as 16 | 24 } : {}),
    ...(start !== undefined ? { start } : {}),
    ...(end !== undefined ? { end } : {}),
  })
  writeOutput(output, result.bytes)
  if (result.detail.silent)
    ctx.warn({
      code: 'silent_render',
      message: 'the render is silent: every track is muted, empty or out of the range rendered',
      suggestion: '`gladoffice music read` shows the tracks and their mix',
    })
  return {
    summary: `rendered ${basename(path)} → ${basename(output)} (${String(result.detail.seconds)} s, peak ${String(result.detail.peakDb)} dBFS)`,
    outputPath: output,
    detail: result.detail,
  }
}

function harmonize(file: string | undefined, args: ParsedArgs, ctx: CommandContext): CommandResult {
  const { path, doc } = load(file, ctx)
  const section = sectionFlag(args, doc, true)!
  const bars = doc.sections.find((s) => s.id === section)!.bars.length
  const bar = intFlag(args, 'bar', 1, bars)
  const toBar = intFlag(args, 'to-bar', bar ?? 1, bars)
  const voice = intFlag(args, 'voice', 1, 8)
  const track = flagString(args, 'track')
  let chords
  try {
    chords = suggestChords(doc, {
      section,
      ...(bar ? { bar } : {}),
      ...(toBar ? { toBar } : {}),
      ...(track ? { track } : {}),
      ...(voice ? { voice: voice as VoiceNo } : {}),
    })
  } catch (err) {
    throw new CliError(EXIT.usage, (err as Error).message, undefined, {
      reason: 'target_not_found',
      suggestion: '`gladoffice music read` lists the tracks; the melody must be a notes track',
    })
  }
  return {
    summary: chords.length
      ? `${basename(path)} section ${section}: ${chords.map((c) => `${c.symbol}@${c.bar}.${c.beat}`).join(' ')}`
      : `${basename(path)} section ${section}: no melody notes to harmonize`,
    detail: {
      section,
      chords,
      next: 'apply with the harmonize op, or set_chord per slot (`gladoffice guide music harmony`)',
    },
  }
}

const list = (args: ParsedArgs, name: string): string[] | undefined => {
  const raw = flagString(args, name)
  if (raw === undefined) return undefined
  const values = raw
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
  return values.length ? values : undefined
}

async function search(
  query: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const limit = intFlag(args, 'limit', 1, 200)
  const sort = flagString(args, 'sort')
  if (sort !== undefined && !(LIBRARY_SORTS as readonly string[]).includes(sort))
    throw new CliError(EXIT.usage, `unknown music library sort: ${sort}`, undefined, {
      reason: 'invalid_argument',
      suggestion: `choose --sort ${LIBRARY_SORTS.join(', ')}`,
    })
  const request = {
    ...(query ? { query } : {}),
    ...Object.fromEntries(
      (['style', 'mood', 'use', 'instrument', 'place', 'tempo', 'length'] as const).flatMap(
        (name) => {
          const values = list(args, name)
          return values ? [[name, values]] : []
        },
      ),
    ),
    ...(flagBool(args, 'loop') ? { loop: true } : {}),
    ...(limit ? { limit } : {}),
    ...(sort ? { sort: sort as LibrarySort } : {}),
  }
  const lang = flagString(args, 'lang') ?? 'en'
  const { total, pieces } = await searchLibrary(ctx.env, lang, request)
  const instead = total ? undefined : await otherValues(ctx, lang, request)
  return {
    summary: pieces.length
      ? [
          `${total} piece(s)${total > pieces.length ? `, the first ${pieces.length}` : ''}:`,
          ...pieces.map(
            (p) =>
              `  ${p.id}  "${p.name}" ${p.styleName}, ${p.bpm} BPM, ${p.key}, ${Math.round(p.seconds)} s${p.loop ? ', loop' : ''}: ${p.description}`,
          ),
        ].join('\n')
      : `no music matched: try fewer words or filters${
          instead && Object.keys(instead).length
            ? ` (with the rest of the search: ${Object.entries(instead)
                .map(([facet, values]) => `${facet} ${values.map((v) => v.value).join(', ')}`)
                .join('; ')})`
            : ''
        }`,
    detail: {
      total,
      pieces,
      ...(instead && Object.keys(instead).length ? { instead } : {}),
      next: 'copy one into a file with `gladoffice music open <id> --out <file.gladmusic>`',
    },
  }
}

const LIST_FACETS = {
  mood: 'moods',
  use: 'uses',
  instrument: 'instruments',
  place: 'places',
} as const

/**
 * Nothing matched: for each list filter given (mood, use, instrument, place), the values
 * the pieces matching the rest of the search have, most frequent first, so an agent
 * learns the vocabulary (docs/spec/music-library.md, Agent tools).
 */
async function otherValues(
  ctx: CommandContext,
  lang: string,
  request: Record<string, unknown>,
): Promise<Record<string, { value: string; pieces: number }[]>> {
  const instead: Record<string, { value: string; pieces: number }[]> = {}
  for (const [facet, field] of Object.entries(LIST_FACETS)) {
    if (!request[facet]) continue
    const { [facet]: _dropped, limit: _limit, ...rest } = request
    const { pieces } = await searchLibrary(ctx.env, lang, { ...rest, limit: 10_000 })
    const counts = new Map<string, number>()
    for (const piece of pieces)
      for (const value of piece[field]) counts.set(value, (counts.get(value) ?? 0) + 1)
    const values = [...counts]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 10)
      .map(([value, n]) => ({ value, pieces: n }))
    if (values.length) instead[facet] = values
  }
  return instead
}

async function open(
  id: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  if (!id)
    throw new CliError(EXIT.usage, 'missing <piece-id>', undefined, {
      reason: 'missing_argument',
      suggestion: 'run `gladoffice music search <words>` for piece ids',
    })
  const output = resolveOutput(flagString(args, 'out'), ctx, {
    force: flagBool(args, 'force'),
    fresh: true,
  })
  const { text, doc } = await libraryPiece(ctx.env, id)
  writeOutput(output, text)
  const s = musicSummary(doc)
  return {
    summary: `copied the library piece ${id} to ${basename(output)} ("${s.title}", ${s.bpm} BPM, ${s.key}, ${s.bars} bar(s))`,
    outputPath: output,
    detail: { id, ...s, next: 'run `gladoffice music read` for its sections and tracks' },
  }
}
