// SPDX-License-Identifier: Apache-2.0
import { LIBRARY_SORTS, type LibrarySort } from '@gladoffice/music-library/sort'
import {
  closeSync,
  fstatSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  statSync,
} from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { flagBool, flagSeconds, flagString, type ParsedArgs } from '../args'
import { checkResult } from '../check'
import {
  applyMusicOps,
  libraryPiece,
  libraryScore,
  MUSIC_CHECKS,
  musicIssueDrafts,
  musicSound,
  musicSoundText,
  musicSummary,
  newSong,
  parseMusic,
  RENDER_FORMATS,
  renderMusic,
  renderScoreFile,
  libraryFiles,
  searchLibrary,
  unavailableReason,
  type RenderFormat,
  refuseNewerInPlace,
} from '../formats/music'
import { infoDroppedWarning } from '../formats/audio'
import {
  arrange,
  audioTranscribeOp,
  byline,
  importAbc,
  loadLateOps,
  secondsAt,
  scoreText,
  scoreImportFile,
  sentAloneFailure,
  serializeReadable,
  suggestChords,
  tempoDetectOp,
  type MusicDoc,
  type VoiceNo,
  type ImportResult,
} from '@gladoffice/music-core'
import { readInput, resolveInput, resolveOutput, writeChecked } from '../fs'
import { renderOverSource, resolveSoundOutput } from '../sound-output'
import { detectTempoOps, referenceFlags } from './music-reference'
import { opSuggestion, type OpFailure } from '../op-errors'
import { rejectedBatch, runApplyBatch } from '../batch'
import { aliasedDetail, canonicalOps, parseOpsArray, readOpsInput } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'

const VERBS = [
  'read',
  'apply',
  'check',
  'create',
  'render',
  'harmonize',
  'search',
  'open',
  'conform',
]

export const run: CommandDef['run'] = async (args, ctx) => {
  const [verb, file] = args.positionals
  switch (verb) {
    case 'read':
      return read(file, args, ctx)
    case 'apply':
      return apply(file, args, ctx)
    case 'check':
      return check(file, args, ctx)
    case 'create':
      return create(args, ctx)
    case 'render':
      return render(file, args, ctx)
    case 'harmonize':
      return harmonize(file, args, ctx)
    case 'search':
      // an unquoted query is several positionals: every word counts, not only the first
      return search(args.positionals.slice(1).join(' ') || undefined, args, ctx)
    case 'open':
      return open(file, args, ctx)
    case 'conform':
      return import('./music-film').then((m) => m.conform(file, args, ctx))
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

/** The score's length to the bar line, in seconds (3 decimals). */
function scoreSeconds(doc: MusicDoc): number {
  const arrangement = arrange(doc)
  return Math.round(secondsAt(arrangement, arrangement.totalBeats) * 1000) / 1000
}

async function read(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path, doc } = load(file, ctx)
  const section = sectionFlag(args, doc)
  const s = musicSummary(doc)
  const by = byline(doc.meta)
  const head = `${basename(path)}: "${s.title}"${by ? ` by ${by}` : ''}, ${s.bpm} BPM, ${s.key}, ${s.meter}, ${s.sections} section(s), ${s.bars} bar(s), ${s.tracks} track(s), ${scoreSeconds(doc)} s, ${s.issues} issue(s)`
  const score = scoreText(doc, section)
  const film = flagBool(args, 'timeline')
    ? (await import('./music-film')).timelineText(doc)
    : undefined
  const text = film ? `${score}\n${film.text}` : score
  const extra = film ? { timeline: film.timeline } : {}
  // the score text is the human output; --json carries it as detail.text
  if (flagBool(args, 'json')) return { summary: head, detail: { ...s, text, ...extra } }
  return { summary: `${head}\n${text}`, ...(film ? { detail: extra } : {}) }
}

async function apply(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { text, source } = readOpsInput(args, ctx)
  const { ops, aliased } = await canonicalOps(parseOpsArray(text, source, ctx.warn), 'music')
  const suggest = (f: OpFailure) => opSuggestion(f, 'music')
  // the first op sent alone in a batch of several is named, as the editor's agent names it
  const alone = sentAloneFailure(ops)
  if (alone)
    throw rejectedBatch(
      [{ index: alone.index, op: alone.op, code: 'op_rejected', message: alone.error }],
      ops.length,
      suggest,
    )
  const importFile = scoreImportFile(ops)
  // the stretchRhythm engine loads on use (music-core keeps it out of the editor's first open)
  await loadLateOps()
  const { path, doc } = load(file, ctx)
  // a transcribeAudio op stands for the ops of the melody it hears (music/hum.md), a
  // detectTempo op for the tempo it hears (music/reference.md)
  // the caller's one op stays the batch: the ops it stands for land together or not at all
  // in every mode, counted and refused as that op
  const sung = ops.findIndex((op) =>
    HEARD.includes((op as { op?: unknown } | null)?.op as (typeof HEARD)[number]),
  )
  const heard = sung >= 0 ? HEARD.find((name) => name === (ops[sung] as { op: string }).op)! : ''
  const written = sung >= 0 ? await transcribe(doc, ops, sung, ctx, suggest) : undefined
  const film = await import('./music-film')
  const batch = await runApplyBatch(
    args,
    ops,
    async (some) => {
      let imported: ImportResult | undefined
      if (importFile) {
        try {
          const input = resolveInput(importFile, ctx)
          const { checkAgentScore, importScore } = await import('@gladoffice/music/import-score')
          checkAgentScore(input, statSync(input).size)
          imported = await importScore({ name: basename(input), bytes: readInput(input) })
        } catch (error) {
          return {
            failure: {
              op: 'importScore',
              index: 0,
              reason: 'op_rejected',
              error: error instanceof Error ? error.message : String(error),
            },
          }
        }
      }
      if (written && some.length) {
        const r = applyMusicOps(doc, written)
        // one op sent is one record, whatever ops it stands for
        return 'failure' in r
          ? { failure: { ...r.failure, index: 0, op: heard } }
          : { ok: { ...r, summary: [`${heard}: ${r.summary.join('; ')}`] } }
      }
      const r = applyMusicOps(doc, some, imported)
      return 'failure' in r ? { failure: r.failure } : { ok: r }
    },
    suggest,
  ).catch((err: unknown) => {
    // a cascade from one rejected op is reported once (cli-and-acceptance.md, Film timing)
    throw film.collapsedRefusal(err, ops, suggest)
  })
  const { outcome: result, applied } = batch
  const done = (r: CommandResult): CommandResult => {
    const answer = batch.done(r)
    const failures = answer.detail?.failures as OpFailure[] | undefined
    let detail = answer.detail ?? {}
    if (failures?.length) detail = { ...detail, failures: film.collapseCascade(failures, ops) }
    if (flagBool(args, 'quiet'))
      detail = film.quietDetail(
        detail,
        ops,
        (failures ?? []).map((f) => f.index),
      )
    return { ...answer, detail }
  }
  const issues = musicIssueDrafts(result.doc)
  const errors = issues.filter((i) => i.level === 'error').length
  const check = {
    errors,
    warnings: issues.length - errors,
    ...(issues.length ? { first: issues.slice(0, 5).map((i) => `${i.path}: ${i.message}`) } : {}),
  }
  const detail = { ops: ops.length, ...aliasedDetail(aliased), records: result.summary, check }
  if (flagBool(args, 'dry-run'))
    return done({ summary: `dry run: ${applied} op(s) validated, nothing written`, detail })
  const out = flagString(args, 'out')
  const force = flagBool(args, 'force')
  const newFile = importFile && ctx.mcp
  const output = resolveOutput(out, ctx, {
    fallback: importFile && (!force || newFile) ? undefined : path,
    force,
    fresh: newFile ? 'required' : out !== undefined,
  })
  refuseNewerInPlace(doc, path, output)
  // never a file that does not open again, whatever ops made it (a best-effort retry too)
  let bytes: Uint8Array
  try {
    bytes = serializeReadable(result.doc)
  } catch (error) {
    throw new CliError(
      EXIT.usage,
      `the result would not open as a score (${error instanceof Error ? error.message : String(error)}); nothing was written`,
    )
  }
  await writeChecked(output, bytes)
  return done({
    summary: `applied ${applied} op(s) to ${basename(output)}${issues.length ? `; ${issues.length} check finding(s), see detail.check` : ''}`,
    outputPath: output,
    detail: {
      ...detail,
      hint: 'run `gladoffice music read` to confirm, `gladoffice music render` to hear it',
    },
  })
}

/** The ops a host resolves by hearing a recording, each sent alone. */
const HEARD = ['transcribeAudio', 'detectTempo'] as const

/**
 * The ops a `transcribeAudio` op stands for: its audio file (WAV or FLAC, read here; any
 * other format is refused) mixed to mono and heard (docs/spec/music/hum.md, Agent
 * and command line); or a `detectTempo` op's tempo (music/reference.md). Refused when it is
 * not alone or nothing is heard.
 */
async function transcribe(
  doc: MusicDoc,
  ops: unknown[],
  index: number,
  ctx: CommandContext,
  suggest: (f: OpFailure) => string,
): Promise<unknown[]> {
  const name = (ops[index] as { op: (typeof HEARD)[number] }).op
  const refuse = (message: string) =>
    rejectedBatch([{ index, op: name, code: 'op_rejected', message }], ops.length, suggest)
  // a file refusal (outside the allowed roots, unreadable…) keeps its code and detail
  const refuseError = (error: unknown) =>
    error instanceof CliError
      ? rejectedBatch(
          [{ index, op: name, code: error.reason, message: error.message }],
          ops.length,
          suggest,
          error.detail,
        )
      : refuse(error instanceof Error ? error.message : String(error))
  const op = name === 'detectTempo' ? tempoDetectOp(ops) : audioTranscribeOp(ops)
  if (!op) {
    // alone and valid it is resolved here; an invalid one gets the op's own refusal
    const r = ops.length === 1 ? applyMusicOps(doc, ops) : undefined
    throw refuse(r && 'failure' in r ? r.failure.error : `Send ${name} alone with an audio file.`)
  }
  if (op.op === 'detectTempo') {
    if (!op.file) throw refuse('detectTempo needs file: a WAV or FLAC recording.')
    try {
      return await detectTempoOps(resolveInput(op.file, ctx))
    } catch (error) {
      throw refuseError(error)
    }
  }
  const hum = await import('@gladoffice/music-core/hum')
  // the destination first: a mistyped section or track is said before any audio is read
  const target = hum.humTargetError(doc, hum.transcribeTarget(doc, op))
  if (target) throw refuse(target)
  const { MAX_HUM_BYTES, isLosslessAudio, notHumAudio, readHumAudio } =
    await import('@gladoffice/audio-core/hum-audio')
  // the file read once from one open handle: its first bytes tell its format (WAV and FLAC
  // only: anything else is refused before more is read, and compressed audio is never
  // decoded here), then its size, then at most a byte past the limit, decoded within the
  // length and sample limits (a FLAC mixed to mono as it decodes), then heard; any failure
  // is this op's refusal
  let written: unknown[]
  try {
    const input = resolveInput(op.file, ctx)
    const too = () => new Error(`${basename(input)} is larger than ${MAX_HUM_BYTES / 2 ** 20} MiB.`)
    const bytes = readBounded(input, MAX_HUM_BYTES, (head, size) => {
      if (!isLosslessAudio(head)) throw notHumAudio(basename(input))
      if (size > MAX_HUM_BYTES) throw too()
    })
    if (bytes.length > MAX_HUM_BYTES) throw too()
    const { samples, sampleRate } = readHumAudio(bytes, basename(input), {
      maxSeconds: hum.MAX_HUM_SECONDS,
      maxSamples: hum.MAX_HUM_SAMPLES,
    })
    if (samples.length > hum.MAX_HUM_SECONDS * sampleRate)
      throw new Error(
        `${basename(input)} is longer than ${hum.MAX_HUM_SECONDS / 60} minutes; hum to score hears one melody line at a time.`,
      )
    written = hum.transcribeOps(doc, op, samples, sampleRate).ops
    if (!written.length) throw new Error(`No melody was heard in ${basename(input)}.`)
  } catch (error) {
    throw refuseError(error)
  }
  return written
}

/**
 * A file's bytes from one open handle, at most `max + 1` of them (one more says "too
 * large"); `check` sees its first 12 bytes and its size before the rest is read, and may
 * refuse it there.
 */
function readBounded(
  path: string,
  max: number,
  check: (head: Uint8Array, size: number) => void,
): Uint8Array {
  const fd = openSync(path, 'r')
  try {
    const size = fstatSync(fd).size
    const bytes = new Uint8Array(Math.min(size, max + 1))
    let at = 0
    const fill = (to: number) => {
      while (at < to) {
        const n = readSync(fd, bytes, at, to - at, at)
        if (!n) return
        at += n
      }
    }
    fill(Math.min(12, bytes.length))
    check(bytes.subarray(0, at), size)
    fill(bytes.length)
    return bytes.subarray(0, at)
  } finally {
    closeSync(fd)
  }
}

async function check(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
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
  const result = checkResult(path, musicIssueDrafts(doc), MUSIC_CHECKS)
  if (!flagBool(args, 'sound')) return result
  const sound = await musicSound(doc)
  if (!flagBool(args, 'json')) result.summary += `\n${musicSoundText(sound)}`
  return { ...result, detail: { ...result.detail, sound } }
}

/** the starter's options, which a song from ABC notation does not take */
const STARTER_FLAGS = ['key', 'bpm', 'meter', 'chords', 'style'] as const

async function create(args: ParsedArgs, ctx: CommandContext): Promise<CommandResult> {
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
  await writeChecked(output, serializeReadable(doc))
  const s = musicSummary(doc)
  return {
    summary: `created ${basename(output)} (${s.bpm} BPM, ${s.key}, ${s.meter}, ${s.bars} bar(s), ${s.tracks} track(s))`,
    outputPath: output,
    detail: {
      ...s,
      hint: 'the melody track is empty: `gladoffice guide music notes` for its ops, then `gladoffice music apply`',
    },
  }
}

/** `music create --abc`: the first tune of an ABC file as a new song (music.md, ABC). */
async function createFromAbc(
  abc: string,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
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
  await writeChecked(output, serializeReadable(doc))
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
        suggestion: 'use --format mp3, m4a, flac or wav',
      },
    )
  // the one destination of every render: canonical once, checked there, of the kind
  // rendered, written there, and never the score itself (resolveSoundOutput)
  const destination = (target = out) => {
    const dest = resolveSoundOutput(
      target,
      ctx,
      { force: flagBool(args, 'force'), fresh: true },
      path,
      'file',
    )
    if (dest.toSource) throw renderOverSource(path)
    return dest.path
  }
  if (format !== 'png' && flagString(args, 'page') !== undefined)
    throw new CliError(EXIT.usage, '--page applies to a PNG render only', undefined, {
      reason: 'invalid_argument',
    })
  const stems = flagBool(args, 'stems')
  if (!stems && flagBool(args, 'include-muted'))
    throw new CliError(EXIT.usage, '--include-muted applies with --stems only', undefined, {
      reason: 'invalid_argument',
    })
  if (stems && (format === 'pdf' || format === 'svg' || format === 'png'))
    throw new CliError(EXIT.usage, '--stems applies to a sound file only', undefined, {
      reason: 'invalid_argument',
      suggestion: 'use --format wav, flac, mp3 or m4a',
    })
  if (format === 'pdf' || format === 'svg' || format === 'png') {
    const page = format === 'png' ? intFlag(args, 'page', 1, 10_000) : undefined
    // a PNG of several pages is written beside --out, so --out is checked once it is known
    const output = format === 'png' ? undefined : destination()
    const result = await renderScoreFile(doc, format, {
      accompaniment: !flagBool(args, 'no-accompaniment'),
      allowMissingFonts: flagBool(args, 'allow-missing-fonts'),
      ...(page ? { page } : {}),
    })
    const outputs =
      result.bytes.length === 1
        ? [output ?? destination()]
        : result.bytes.map((_, i) => destination(out.replace(/(\.[^./\\]*)?$/, `-${i + 1}$1`)))
    for (const [i, file] of outputs.entries()) await writeChecked(file, result.bytes[i]!)
    const stale = format === 'png' && !page ? stalePages(outputs[0]!, basename(out), outputs) : []
    if (stale.length)
      ctx.warn({
        code: 'stale_pages',
        message: `older page files this render did not write are still there: ${stale.map((p) => basename(p)).join(', ')}`,
        suggestion: 'delete them if they are from an earlier render of this score',
      })
    const pages = Number(result.detail.pages ?? 0)
    return {
      summary: `rendered the score of ${basename(path)} → ${outputs.map((o) => basename(o)).join(', ')}${pages ? ` (${pages} ${pages === 1 ? 'page' : 'pages'})` : ''}`,
      outputPath: outputs[0]!,
      detail: { ...result.detail, ...(format === 'png' ? { files: outputs } : {}) },
    }
  }
  const bitsRaw = intFlag(args, 'bits', 16, 24)
  if (bitsRaw !== undefined && bitsRaw !== 16 && bitsRaw !== 24)
    throw new CliError(EXIT.usage, '--bits must be 16 or 24', undefined, {
      reason: 'invalid_argument',
    })
  if (stems) {
    const { renderStems } = await import('./music-stems')
    const sound = format as 'wav' | 'mp3' | 'm4a' | 'flac'
    return renderStems(path, doc, sound, bitsRaw, args, ctx, destination)
  }
  const start = flagSeconds(args, 'start')
  const end = flagSeconds(args, 'end')
  if (start !== undefined && end !== undefined && end <= start)
    throw new CliError(EXIT.usage, '--end must be after --start', undefined, {
      reason: 'invalid_argument',
    })
  const reference = await referenceFlags(args, ctx, doc)
  const output = destination()
  // a render never writes over the recording it reads
  if (reference && realpathSync(reference.path) === output)
    throw new CliError(EXIT.usage, '--out must not be the --reference file', undefined, {
      reason: 'invalid_argument',
    })
  const result = await renderMusic(doc, format as 'wav' | 'mp3' | 'm4a' | 'flac', {
    ...(bitsRaw ? { bits: bitsRaw as 16 | 24 } : {}),
    ...(start !== undefined ? { start } : {}),
    ...(end !== undefined ? { end } : {}),
    ...(flagBool(args, 'tail') ? { tail: true } : {}),
    ...(reference ? { reference } : {}),
  })
  await writeChecked(output, result.bytes)
  if (result.dropped.length) ctx.warn(infoDroppedWarning(format, result.dropped))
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
      hint: 'apply with the harmonize op, or setChord per slot (`gladoffice guide music harmony`)',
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
      (
        ['style', 'mood', 'use', 'tag', 'instrument', 'place', 'author', 'tempo', 'length'] as const
      ).flatMap((name) => {
        const values = list(args, name)
        return values ? [[name, values]] : []
      }),
    ),
    ...(flagBool(args, 'loop') ? { loop: true } : {}),
    ...(limit ? { limit } : {}),
    ...(sort ? { sort: sort as LibrarySort } : {}),
  }
  const lang = flagString(args, 'lang') ?? 'en'
  const files = await libraryFiles(ctx.env)
  const { total, pieces } = await searchLibrary(files, lang, request)
  const instead = total ? undefined : await otherValues(files, lang, request)
  const cut = (text: string) =>
    [...text].length > 40 ? `${[...text].slice(0, 39).join('')}…` : text
  const length = (seconds: number, s = Math.round(seconds)) =>
    `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  const rows = [
    ['ID', 'TITLE', 'KEY', 'BPM', 'LENGTH'],
    ...pieces.map((p) => [
      p.id,
      cut(p.name),
      p.key,
      String(p.bpm),
      length(p.seconds) + (p.loop ? ' loop' : ''),
    ]),
  ]
  const widths = rows[0]!.map((_, c) => Math.max(...rows.map((row) => [...row[c]!].length)))
  const table = rows.map(
    (row) =>
      `  ${row
        .map((cell, c) => cell + ' '.repeat(widths[c]! - [...cell].length))
        .join('  ')
        .trimEnd()}`,
  )
  return {
    summaryOnly: true,
    summary: pieces.length
      ? [
          `${total} ${total === 1 ? 'piece' : 'pieces'}${total > pieces.length ? `, the first ${pieces.length}` : ''}:`,
          ...table,
          '  open one with `gladoffice music open <id> --out <file.gladmusic>`',
        ].join('\n')
      : `no music matched: try fewer words or filters${
          instead && Object.keys(instead).length
            ? ` (with the rest of the search: ${Object.entries(instead)
                .map(([facet, values]) => `${facet} ${values.map((v) => v.value).join(', ')}`)
                .join('; ')})`
            : ''
        }`,
    // the summary already lists the pieces for people; the list again would print it twice
    detail: {
      ...(flagBool(args, 'json')
        ? { total, pieces, ...(instead && Object.keys(instead).length ? { instead } : {}) }
        : {}),
      hint: 'copy one into a file with `gladoffice music open <id> --out <file.gladmusic>`',
    },
  }
}

const LIST_FACETS = {
  mood: 'moods',
  use: 'uses',
  tag: 'tags',
  instrument: 'instruments',
  place: 'places',
} as const

/**
 * Nothing matched: for each list filter given (mood, use, tag, instrument, place), the values
 * the pieces matching the rest of the search have, most frequent first, so an agent
 * learns the vocabulary (docs/spec/music-library.md, Agent tools).
 */
async function otherValues(
  files: Awaited<ReturnType<typeof libraryFiles>>,
  lang: string,
  request: Record<string, unknown>,
): Promise<Record<string, { value: string; pieces: number }[]>> {
  const instead: Record<string, { value: string; pieces: number }[]> = {}
  for (const [facet, field] of Object.entries(LIST_FACETS)) {
    if (!request[facet]) continue
    const { [facet]: _dropped, limit: _limit, ...rest } = request
    const { pieces } = await searchLibrary(files, lang, { ...rest, limit: 10_000 })
    const counts = new Map<string, number>()
    for (const piece of pieces)
      for (const value of piece[field]) counts.set(value, (counts.get(value) ?? 0) + 1)
    const values = [...counts]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en'))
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
  const { text, doc, entry } = await libraryPiece(ctx.env, id, flagString(args, 'lang'))
  // an .mxl path: the piece as MusicXML, the pack's score or an export (music-library.md, Download)
  const score = extname(output).toLowerCase() === '.mxl'
  await writeChecked(
    output,
    score ? await libraryScore(ctx.env, entry, flagString(args, 'lang')) : text,
  )
  const s = musicSummary(doc)
  const what = !score ? '' : entry.score ? ' (its MusicXML score)' : ' (exported as MusicXML)'
  return {
    summary: `copied the library piece ${id} to ${basename(output)}${what} ("${s.title}", ${s.bpm} BPM, ${s.key}, ${s.bars} bar(s))`,
    outputPath: output,
    detail: { id, ...s, hint: 'run `gladoffice music read` for its sections and tracks' },
  }
}

/**
 * The files beside `written[0]` named as the pages of `out` (`<stem>-<n><ext>`), or with
 * another `joint` and `part` as its stems, that this render did not write. They are only
 * named, never deleted: a name of that shape may be the user's own file
 * (cli-and-acceptance.md, Render formats).
 */
export function stalePages(
  beside: string,
  out: string,
  written: readonly string[],
  joint = '-',
  part = /^[1-9]\d*$/,
): string[] {
  // Windows and macOS compare file names without case
  const ext = extname(out).toLowerCase()
  const stem = `${out.slice(0, out.length - ext.length)}${joint}`.toLowerCase()
  const dir = dirname(beside)
  // the page number cut from the lower-case name: lower case may change a name's length (İ)
  const number = (name: string) => {
    const lower = name.toLowerCase()
    return lower.slice(stem.length, lower.length - ext.length)
  }
  const done = new Set(written.map((path) => path.toLowerCase()))
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    // a folder that may be written but not listed: the pages are there all the same
    return []
  }
  return names
    .filter((name) => {
      const lower = name.toLowerCase()
      return (
        lower.startsWith(stem) &&
        lower.endsWith(ext) &&
        part.test(number(name)) &&
        !done.has(join(dir, name).toLowerCase())
      )
    })
    .sort((a, b) => parseInt(number(a), 10) - parseInt(number(b), 10))
    .map((name) => join(dir, name))
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const MUSIC_WARNING_CODES = [
  'info_dropped',
  'music_deviations',
  'parse',
  'reference_mismatch',
  'silent_render',
  'stale_pages',
  'stale_stems',
  'stems_lowered',
] as const
