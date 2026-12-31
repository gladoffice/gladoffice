// SPDX-License-Identifier: Apache-2.0
import type { EncodingId } from '@gladoffice/audio-core/sound-write'
import { basename, dirname, extname, join } from 'node:path'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { checkResult } from '../check'
import { DEFAULT_LOUDNESS_TARGET, describeAudio } from '@gladoffice/audio-core/inspect'
import { applyAudioOps } from '@gladoffice/audio-core/ops'
import { AAC_RATES } from '@gladoffice/audio-core/encoders/aac-choice'
import {
  AUDIO_CHECKS,
  audioIssueDrafts,
  encodeLabelParts,
  encodeMix,
  infoDroppedWarning,
  loadForDoc,
  MP3_BITRATES,
  openAudio,
  RENDER_FORMATS,
  type AudioRenderFormat,
  type OpenedAudio,
} from '../formats/audio'
import { sameLabels } from '@gladoffice/audio-core/chapters'
import type { SoundTags } from '@gladoffice/audio-core/tags'
import { AudioDoc, mp3Kbps } from '@gladoffice/audio-core'
import {
  absolutePath,
  createsFile,
  preflightWrite,
  readInput,
  resolveInput,
  resolveOutput,
  writeChecked,
} from '../fs'
import {
  isSourceFile,
  renderOverSource,
  resolveSoundOutput,
  soundFamily,
  type WrittenKind,
} from '../sound-output'
import { isPackagePath, outputForm, readOnlyPackage } from '../package-folder'
import { packageForm } from '../sniff'
import { opSuggestion, RESEND_IN_ORDER, type OpFailure } from '../op-errors'
import { rejectedBatch, runApplyBatch } from '../batch'
import { aliasedDetail, canonicalOps, parseOpsArray, readOpsInput } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult, type Warning } from '../result'

const VERBS = ['read', 'apply', 'check', 'render', 'pack', 'unpack']
/** what `audio apply` writes: the lossless formats, and MP3 (into itself at its own bitrate, channels and rate) */
const APPLY_FORMATS = ['wav', 'flac', 'mp3'] as const
/** The warning codes `audio apply` gives (docs/spec/audio.md, Length, gaps and the loudness ceiling). */
export const AUDIO_WARNING_CODES = ['info_dropped', 'lengthened'] as const

/**
 * The rejections with those that only follow from an earlier one left out: an op aimed at
 * a track the document did not start with ("no track "t3"", after a rejected addTrack)
 * once another op was rejected before it. They are counted in `dependent` instead.
 */
function withoutCascade(
  failures: readonly OpFailure[],
  tracks: readonly string[],
): { failures: OpFailure[]; dependent?: { count: number; indexes: number[]; note: string } } {
  const roots: OpFailure[] = []
  const indexes: number[] = []
  for (const f of failures) {
    const missing = /no track "([^"]+)"/.exec(f.message)?.[1]
    if (roots.length && f.code === 'target_not_found' && missing && !tracks.includes(missing))
      indexes.push(f.index)
    else roots.push(f)
  }
  if (!indexes.length) return { failures: roots }
  const note = `${indexes.length} later op(s) failed only because op ${roots[0]!.index} (${roots[0]!.op}) did (a track it would have made): fix it and resend the batch`
  return { failures: roots, dependent: { count: indexes.length, indexes, note } }
}

export const run: CommandDef['run'] = async (args, ctx) => {
  const [verb, file] = args.positionals
  switch (verb) {
    case 'read':
      return read(file, ctx)
    case 'apply':
      return apply(file, args, ctx)
    case 'check':
      return check(file, args, ctx)
    case 'render':
      return render(file, args, ctx)
    case 'pack':
      return (await import('./audio-pack')).pack(
        file,
        args.positionals[2] ?? flagString(args, 'out'),
        args,
        ctx,
      )
    case 'unpack':
      return (await import('./audio-pack')).unpack(file, args.positionals[2], ctx)
    default:
      throw new CliError(
        EXIT.usage,
        `expected "audio ${VERBS.join('|')}"`,
        { supported: VERBS },
        {
          reason: verb === undefined ? 'missing_argument' : 'invalid_argument',
          suggestion: 'run `gladoffice help audio`',
        },
      )
  }
}

/** a write the source's encoding or format cannot take (One save rule) */
const unsupported = (path: string, why: string) =>
  new CliError(EXIT.conversion, `${basename(path)}: ${why}`, undefined, {
    reason: 'unsupported',
    suggestion:
      'give --out x.gladaudio to keep the Info in a project, or --out a .wav, .flac or .mp3 file to write the sound in that format',
  })

async function load(
  file: string | undefined,
  ctx: CommandContext,
  /** looks at a sound file's bytes before its sound is decoded, and may refuse it */
  before?: (bytes: Uint8Array, path: string) => Promise<void>,
): Promise<{ path: string } & OpenedAudio> {
  const path = resolveInput(file, ctx)
  // a .gladaudio file or folder opens with its tracks (docs/format/gladaudio.md, Interop)
  const form = packageForm(path, 'gladaudio')
  if (form) {
    const { openProject } = await import('../formats/audio-project')
    const project = await openProject(path, form, ctx.env)
    return { path, doc: project.doc, format: 'gladaudio', bits: project.info.bits, project }
  }
  const bytes = readInput(path)
  await before?.(bytes, path)
  return { path, ...(await openAudio(bytes, path, ctx.env)) }
}

/**
 * An Info edit into the source WAV or FLAC itself is saved only by encoding it again in its
 * own encoding; with no writer here for it (a µ-law or 8-bit WAV) it is refused before the
 * sound is decoded, which for a WAV our reader does not know would need a local Chrome.
 */
async function infoIntoSource(bytes: Uint8Array, path: string): Promise<void> {
  const sw = await import('@gladoffice/audio-core/sound-write')
  const kind = sw.soundKind(bytes)
  const why = kind === 'wav' || kind === 'flac' ? sw.infoFault(bytes, {}) : undefined
  if (why) throw unsupported(path, why)
}

/** The app's New audio (48 kHz stereo, one empty track) for a sound file not written yet. */
function newSound(file: string | undefined, ctx: CommandContext): { path: string } & OpenedAudio {
  const path = resolveOutput(file, ctx, { fresh: 'required' })
  const format = extname(path).slice(1).toLowerCase()
  if (format === 'gladsound') return { path, doc: new AudioDoc(48000, 1), format, bits: 16 }
  if (!['wav', 'flac', 'mp3'].includes(format))
    throw new CliError(
      EXIT.usage,
      'a new sound is a .wav, .flac, .mp3 or .gladsound file',
      undefined,
      {
        reason: 'invalid_argument',
        suggestion:
          'name it .wav, .flac or .mp3 (a .gladsound starts with insertSound); --out x.gladaudio makes a project of it',
      },
    )
  return { path, doc: new AudioDoc(48000, 2, [AudioDoc.newTrack('Track 1')]), format, bits: 16 }
}

const soundFileName = (file: string) => extname(file).toLowerCase() === '.gladsound'

function bitsFlag(args: ParsedArgs): 16 | 24 | undefined {
  const raw = flagString(args, 'bits')
  if (raw === undefined) return undefined
  if (raw !== '16' && raw !== '24')
    throw new CliError(EXIT.usage, '--bits must be 16 or 24', undefined, {
      reason: 'invalid_argument',
    })
  return Number(raw) as 16 | 24
}

/** --bitrate: MP3 only, an MPEG-1 rate (docs/spec/audio.md, CLI and MCP) */
function bitrateFlag(args: ParsedArgs, format: string): number | undefined {
  const raw = flagString(args, 'bitrate')
  if (raw === undefined) return undefined
  if (format !== 'mp3')
    throw new CliError(EXIT.usage, '--bitrate is for MP3 only', undefined, {
      reason: 'invalid_argument',
      suggestion: 'use --bits for WAV or FLAC; M4A is AAC-LC at 192 kbit/s, as the app writes it',
    })
  const kbps = Number(raw)
  if (!(MP3_BITRATES as readonly number[]).includes(kbps))
    throw new CliError(
      EXIT.usage,
      `--bitrate must be one of ${MP3_BITRATES.join(', ')} kbit/s`,
      { supported: MP3_BITRATES },
      { reason: 'invalid_argument' },
    )
  return kbps
}

async function read(file: string | undefined, ctx: CommandContext): Promise<CommandResult> {
  const { path, doc, format, project } = await load(file, ctx)
  const described = describeAudio(doc)
  // a track's pan and colour, and its clips' ids, where the project file has them
  const info = {
    ...described,
    tracks: described.tracks.map((t, i) => {
      const track = doc.tracks[i]!
      return {
        ...t,
        ...(track.pan ? { pan: track.pan } : {}),
        ...(track.colour !== undefined ? { colour: track.colour } : {}),
        clips: t.clips.map((c, k) => {
          const id = track.clips[k]?.id
          return id ? { id, ...c } : c
        }),
      }
    }),
  }
  const projectDetail = project && {
    project: {
      form: project.form,
      bits: project.info.bits,
      ...(project.info.name !== undefined ? { name: project.info.name } : {}),
      ...(project.info.tags ? { tags: project.info.tags } : {}),
      ...(project.info.newer ? { newer: project.info.newer, readOnly: true } : {}),
      ...(project.warnings.length
        ? { warnings: project.warnings.map((w) => `${w.code}: ${w.message}`) }
        : {}),
    },
  }
  const tracks = info.tracks
    .map(
      (t) =>
        `${t.id} "${t.name}": ${t.seconds} s, ${t.loudness ?? '-'} LUFS, peak ${t.peakDb ?? '-'} dBFS, ${t.quiet.length} quiet stretch(es)`,
    )
    .join('\n')
  const unreadable = info.infoLocked ? `\nsetDocumentInfo is refused: ${info.infoLocked}` : ''
  return {
    summary: `${basename(path)}: ${format}, ${info.seconds} s, ${info.sampleRate} Hz, ${info.channels} channel(s), ${info.tracks.length} track(s)${info.labels ? `, ${info.labels.length} label(s)` : ''}\n${tracks}${unreadable}`,
    detail: { format, ...info, ...projectDetail },
  }
}

async function apply(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { text, source } = readOpsInput(args, ctx)
  const { ops, aliased } = await canonicalOps(parseOpsArray(text, source, ctx.warn), 'audio')
  const out = flagString(args, 'out')
  // a file that does not exist yet starts as the app's New audio when the batch's first op,
  // setLength, gives it its length (docs/spec/agent-editors.md, New files)
  // a .gladsound has its sound's length, so insertSound starts it
  const starts = file && soundFileName(file) ? 'insertSound' : 'setLength'
  const creating = createsFile(file, ctx, ops, starts)
  // an --out naming the source (any path or link to the same file) gets the early refusal
  // that no --out gets, as resolveSoundOutput later decides the same
  const intoSource = (bytes: Uint8Array, source: string) =>
    out === undefined || isSourceFile(absolutePath(out, ctx), source)
      ? infoIntoSource(bytes, source)
      : Promise.resolve()
  const { path, doc, format, bits, project, bytes } = creating
    ? newSound(file, ctx)
    : await load(
        file,
        ctx,
        ops.some((op) => (op as { op?: unknown } | null)?.op === 'setDocumentInfo')
          ? intoSource
          : undefined,
      )
  const tracks = doc.tracks.map((t) => t.id)
  // the Info as opened: unchanged, a kept file's bytes are written as they were
  const openedMeta = doc.meta
  const openedInfo = JSON.stringify(openedMeta)
  const openedLabels = doc.labels
  const quiet = flagBool(args, 'quiet')
  // the ops of the run that applied, for the counts by name
  let ran: unknown[] = []
  const suggest = (f: OpFailure) => opSuggestion(f, 'audio', RESEND_IN_ORDER)
  // a rejected batch changes nothing (the ops run on a scratch copy), so each run starts clean
  const batch = await runApplyBatch(
    args,
    ops,
    async (some) => {
      ran = some
      const r = await applyAudioOps(doc, some, {
        load: async (name) => {
          const input = resolveInput(name, ctx)
          return loadForDoc(doc, undefined, input, ctx.env)
        },
        // speech for a tts op, made on use (docs/spec/tts.md, 9)
        speak: async (request) => (await import('../formats/speech')).speak(request, ctx.env),
      })
      return 'failure' in r ? { failure: r.failure } : { ok: r }
    },
    suggest,
    true,
  ).catch((err: unknown) => {
    if (!(err instanceof CliError)) throw err
    const failures = err.detail?.failures as OpFailure[] | undefined
    if (!failures?.length) throw err
    const folded = withoutCascade(failures, tracks)
    if (!folded.dependent) throw err
    const refused = rejectedBatch(folded.failures, ops.length, suggest, {
      dependent: folded.dependent,
    })
    refused.detail!.batch = err.detail?.batch
    throw refused
  })
  const { outcome: result, applied, done } = batch
  const warnings: Warning[] = result.lengthened
    ? [
        {
          code: 'lengthened',
          message: result.lengthened.note,
          suggestion: `add {"op":"setLength","seconds":${result.lengthened.from}} at the end of the batch`,
        },
      ]
    : []
  // a project too long to mix in memory is still edited; only the mix checks are skipped
  let issues: ReturnType<typeof audioIssueDrafts> = []
  let skipped: string | undefined
  try {
    issues = audioIssueDrafts(doc)
  } catch (error) {
    if ((error as Error | null)?.name !== 'MixTooLongError') throw error
    skipped = (error as Error).message
  }
  const check = {
    ...(skipped ? { skipped } : {}),
    errors: issues.filter((i) => i.level === 'error').length,
    warnings: issues.filter((i) => i.level === 'warning').length,
    ...(issues.length ? { first: issues.slice(0, 5).map((i) => `${i.path}: ${i.message}`) } : {}),
  }
  const counts: Record<string, number> = {}
  const normalizeIndexes: number[] = []
  for (const op of ran) {
    const name = String((op as { op?: unknown }).op)
    counts[name] = (counts[name] ?? 0) + 1
    if (name === 'normalize') normalizeIndexes.push(ops.indexOf(op))
  }
  const normalization = result.normalization?.map(({ requested, measured }, i) => ({
    index: normalizeIndexes[i]!,
    requested_peak_dbfs: requested,
    measured_peak_dbfs: measured,
  }))
  const detail = {
    ops: ops.length,
    ...aliasedDetail(aliased),
    ...(quiet ? { counts } : { records: result.summary }),
    seconds: Math.round((doc.length / doc.sampleRate) * 1000) / 1000,
    check,
    ...(normalization ? { normalization } : {}),
  }
  const db = (value: number, precision: number) => value.toFixed(precision).replace('-', '−')
  const peakSummary = normalization
    ?.map(({ index, measured_peak_dbfs }) => {
      const peak =
        measured_peak_dbfs === null ? 'was silent' : `peaked at ${db(measured_peak_dbfs, 1)} dBFS`
      return `After op ${index} (normalize), the affected range ${peak}.`
    })
    .join(' ')
  if (flagBool(args, 'dry-run'))
    return done({
      summary: `dry run: ${applied} op(s) applied, nothing written`,
      detail,
      ...(warnings.length ? { warnings } : {}),
    })
  // a project stays a project in its own form; --out x.gladaudio (or --folder) makes one
  // (docs/format/gladaudio.md, Interop); a sound file's format is its --out name's as given
  const folder = flagBool(args, 'folder')
  const given = out === undefined ? undefined : absolutePath(out, ctx)
  const asProject =
    out === undefined ? project !== undefined : folder || isPackagePath(given!, '.gladaudio')
  const ext = given === undefined ? '' : extname(given).slice(1).toLowerCase()
  const sw = await import('@gladoffice/audio-core/sound-write')
  const sourceFamily = bytes ? soundFamily(sw.soundKind(bytes) ?? format) : undefined
  // the one destination of a project and a sound file alike: canonical once (a file symlink's
  // target is written), checked there, written there (resolveSoundOutput); a project's form
  // is decided on the canonical path, after the allowed-roots check (review r15)
  const dest = resolveSoundOutput(
    out,
    ctx,
    { fallback: path, force: flagBool(args, 'force'), fresh: out !== undefined },
    path,
    (canonical): WrittenKind =>
      !asProject
        ? 'file'
        : (out === undefined ? project!.form : outputForm(out, canonical, folder)) === 'folder'
          ? 'project-folder'
          : 'project-zip',
  )
  const output = dest.path
  const notWritten = (why: string) =>
    new CliError(EXIT.file, `${basename(path)}: ${why}, so nothing was written`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'give --out another file',
    })
  const summaryTail = `${issues.length ? `; ${issues.length} check finding(s), see detail.check` : ''}${peakSummary ? `. ${peakSummary} The separate loudness check compares the mix with its default ${db(DEFAULT_LOUDNESS_TARGET, 0)} LUFS target.` : ''}`
  // into the source (the file itself, or inside a folder project) only its own kind: a
  // project saved as a project at its depth, a sound file in its own format family (review
  // r13, r14)
  const toSource = out === undefined || dest.toSource
  if (toSource && project && !asProject)
    throw notWritten('the output is the project itself or inside it; it is saved only as a project')
  if (toSource && project && bitsFlag(args) !== undefined)
    throw notWritten('--bits changes how a project renders; it is given with --out another file')
  if (toSource && !project && asProject)
    throw notWritten('the output is the sound file itself; a project is written to another file')
  if (toSource && !project && out !== undefined && soundFamily(ext) !== sourceFamily)
    throw notWritten(`the output is the sound file itself; it is not written as ${ext}`)
  if (asProject) {
    if (out === undefined && project?.info.newer) throw readOnlyPackage(output)
    const form = out === undefined ? project!.form : outputForm(out, output, folder)
    const depth = bitsFlag(args)
    // a sound file's other text tags go into the project made of it; what is no text is named
    const { projectTags } = await import('@gladoffice/audio-core/text-tags')
    const { left, ...tags } = bytes ? projectTags(bytes) : { left: [] }
    if (left.length)
      warnings.push({
        code: 'info_dropped',
        message: `a project cannot hold ${left.join(', ')}, so it was written without them`,
      })
    const info = { ...(project?.info ?? { bits, ...tags }), ...(depth ? { bits: depth } : {}) }
    const { saveProject } = await import('../formats/audio-project')
    // a newer project is never written over, --force or not (writeChecked's check)
    const written = await saveProject(output, doc, info, form)
    return done({
      summary: `applied ${applied} op(s) to ${basename(output)} (project)${summaryTail}`,
      outputPath: output,
      detail: { ...detail, project: written, hint: 'run `gladoffice audio read` to confirm' },
      ...(warnings.length ? { warnings } : {}),
    })
  }
  // in place, the source's own format when the CLI writes it (an M4A or Ogg needs --out)
  const asked = out === undefined ? format : ext
  if (asked === 'gladsound') {
    const { wholeGladsound } = await import('@gladoffice/audio-core/gladsound')
    const whole = wholeGladsound(doc, openedMeta)
    if (!whole)
      throw new CliError(
        EXIT.conversion,
        `${basename(output)}: a .gladsound holds one synthesized sound from its start to its end and nothing else`,
        undefined,
        {
          reason: 'unsupported',
          suggestion:
            'change the sound with replaceSound and its document, or give --out x.wav or x.gladaudio',
        },
      )
    if (whole.dropped.length) warnings.push(infoDroppedWarning(asked, whole.dropped))
    await writeChecked(dest.path, whole.bytes)
    return done({
      summary: `applied ${applied} op(s) to ${basename(output)}${summaryTail}`,
      outputPath: output,
      detail: { ...detail, hint: 'run `gladoffice audio read` to confirm' },
      ...(warnings.length ? { warnings } : {}),
    })
  }
  // One save rule (docs/format/gladaudio.md; docs/spec/audio.md, CLI and MCP; planSave):
  // with no sound-changing op, no Info change and no --bits into the source's own encoding,
  // the source's bytes; an Info change of any file but a WAV or a FLAC refused, never
  // encoded; else an encode with that encoding's exact writer, refused when there is none.
  // A write into the source takes every field asked, checked first.
  const now = doc.state
  const explicit = bitsFlag(args)
  const encoding = bytes ? sw.soundEncoding(bytes) : undefined
  // the encoding a file at the destination is written in: --bits in the destination's
  // family (in place, the source's), else the source's own when the extension takes it,
  // else the extension's default
  const family = toSource && bytes ? sw.soundKind(bytes) : asked
  const destination: EncodingId | undefined = explicit
    ? family === 'wav'
      ? `wav-pcm${explicit}`
      : family === 'flac'
        ? `flac${explicit}`
        : undefined
    : encoding && sw.takesExtension(encoding, asked)
      ? encoding
      : asked === 'wav'
        ? `wav-pcm${bits}`
        : asked === 'flac'
          ? `flac${bits}`
          : asked === 'mp3'
            ? 'mp3'
            : undefined
  const infoChanged = JSON.stringify(now.meta) !== openedInfo
  const plan = sw.planSave({
    source: bytes,
    soundEdited: doc.soundEdited,
    infoChanged,
    // a new file is written in its extension's encoding, as any other destination
    inPlace: toSource && !creating,
    explicit: explicit !== undefined,
    destination,
  })
  const refuse = (why: string) => unsupported(path, why)
  if (plan.route === 'refuse') throw refuse(plan.why)
  const target = plan.route === 'encode' ? plan.writer.format : undefined
  if (target !== undefined && target !== 'wav' && target !== 'flac' && target !== 'mp3')
    throw new CliError(
      EXIT.usage,
      `cannot write audio as ${sw.ENCODINGS[plan.route === 'encode' ? plan.encoding : 'mp3'].name}: the CLI writes WAV, FLAC and MP3`,
      { supported: APPLY_FORMATS },
      {
        reason: 'unsupported',
        suggestion: 'use an --out ending in .wav, .flac, .mp3 or .gladaudio',
      },
    )
  // the source's bytes as they were need no check; an encode into it takes every field,
  // checked before the encode (writeSoundInfo checks it again)
  if (toSource && plan.route === 'encode') {
    const unfit = sw.unfit(now.meta, target)
    if (unfit.length)
      throw refuse(`its tags cannot hold ${unfit.join('; ')} as asked, so nothing was written`)
  }
  if (plan.route === 'keep' && bytes) {
    if (!sameLabels(now.labels, openedLabels))
      warnings.push({
        code: 'info_dropped',
        message: `a .${asked} file is not encoded again for its labels alone, so it was written without their changes`,
        suggestion: 'give --out x.wav, x.flac or x.gladaudio to keep the labels',
      })
    await writeChecked(dest.path, bytes)
    return done({
      summary: `applied ${applied} op(s) to ${basename(output)}, its bytes as they were${summaryTail}`,
      outputPath: output,
      detail: { ...detail, hint: 'run `gladoffice audio read` to confirm' },
      ...(warnings.length ? { warnings } : {}),
    })
  }
  if (plan.route !== 'encode' || !target) throw refuse('it has no sound file to keep')
  // the Info the format holds is in the file as asked, or nothing is written; what it cannot
  // hold is left out and named (encodeMix)
  const encoded = await encodeMix(
    doc,
    target,
    plan.writer.float ? { float: plan.writer.float } : (plan.writer.bits ?? bits),
    // an MP3 written back into itself keeps its own bitrate (docs/spec/audio.md, Bitrate)
    toSource && target === 'mp3' && bytes ? mp3Kbps(bytes) : undefined,
    doc.meta,
    { toSource, source: bytes, tags: project?.info.tags },
  )
  if (encoded.dropped.length) warnings.push(infoDroppedWarning(target, encoded.dropped))
  await writeChecked(dest.path, encoded.bytes)
  return done({
    summary: `applied ${applied} op(s) to ${basename(output)}${summaryTail}`,
    outputPath: output,
    detail: { ...detail, hint: 'run `gladoffice audio read` to confirm' },
    ...(warnings.length ? { warnings } : {}),
  })
}

async function check(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const raw = flagString(args, 'target')
  const target = raw === undefined ? undefined : Number(raw)
  if (target !== undefined && !(Number.isFinite(target) && target < 0))
    throw new CliError(EXIT.usage, '--target must be LUFS below 0, such as -16', undefined, {
      reason: 'invalid_argument',
    })
  const { path, doc, project } = await load(file, ctx)
  if (!project) return checkResult(path, audioIssueDrafts(doc, target), AUDIO_CHECKS)
  // a project: the strict reader already ran; its warnings beside the sound checks
  const { projectIssueDrafts, PROJECT_CHECKS } = await import('../formats/audio-project')
  return checkResult(
    path,
    [...projectIssueDrafts(project.warnings), ...audioIssueDrafts(doc, target)],
    [...PROJECT_CHECKS, ...AUDIO_CHECKS],
  )
}

async function render(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path, doc, bits, bytes, project } = await load(file, ctx)
  const tags = doc.meta
  const out = flagString(args, 'out')
  if (!out)
    throw new CliError(EXIT.usage, 'missing --out <path>', undefined, {
      reason: 'missing_argument',
    })
  const format = (flagString(args, 'format') ?? extname(out).slice(1)).toLowerCase()
  if (!(RENDER_FORMATS as readonly string[]).includes(format))
    throw new CliError(
      EXIT.usage,
      `cannot render audio to "${format}"`,
      { supported: RENDER_FORMATS },
      {
        reason: 'unsupported',
        suggestion: `use --format ${RENDER_FORMATS.join('|')} (or an --out with one of those extensions)`,
      },
    )
  const kbps = bitrateFlag(args, format)
  const depth = bitsFlag(args) ?? bits
  const carried = { source: bytes, tags: project?.info.tags }
  if (flagBool(args, 'labels'))
    return renderLabels(path, out, args, ctx, { doc, format, depth, kbps, tags, carried })
  // the one destination: canonical once, checked there, written there; a render is an
  // encode, so never over its own file or inside its project (renderOverSource; review r13)
  const dest = resolveSoundOutput(
    out,
    ctx,
    { force: flagBool(args, 'force'), fresh: true },
    path,
    'file',
  )
  const output = dest.path
  if (dest.toSource) throw renderOverSource(path)
  const rendered = await encodeMix(doc, format as AudioRenderFormat, depth, kbps, tags, {
    toSource: dest.toSource,
    ...carried,
  })
  if (rendered.dropped.length) ctx.warn(infoDroppedWarning(format, rendered.dropped))
  await writeChecked(dest.path, rendered.bytes)
  return {
    summary: `rendered the mix of ${basename(path)} → ${basename(output)}`,
    outputPath: output,
    detail: {
      format,
      // M4A: AAC-LC at 192 kbit/s, as the app writes it
      ...(format === 'mp3' || format === 'm4a' ? { bitrate: kbps ?? 192 } : { bits: depth }),
      seconds: Math.round((doc.length / doc.sampleRate) * 1000) / 1000,
      // the file's rate: M4A takes 44.1 or 48 kHz and resamples others to 48 kHz
      sampleRate: format === 'm4a' && !AAC_RATES.includes(doc.sampleRate) ? 48000 : doc.sampleRate,
    },
  }
}

/**
 * `render --labels`: one file per range label, named after --out with the label's place
 * and text ("song.flac" → "song 01 Intro.flac"), in --out's folder.
 */
async function renderLabels(
  path: string,
  out: string,
  args: ParsedArgs,
  ctx: CommandContext,
  {
    doc,
    format,
    depth,
    kbps,
    tags,
    carried,
  }: {
    doc: OpenedAudio['doc']
    format: string
    depth: 16 | 24
    kbps?: number
    tags?: SoundTags
    carried: Parameters<typeof encodeLabelParts>[5]
  },
): Promise<CommandResult> {
  const parts = await encodeLabelParts(doc, format as AudioRenderFormat, depth, kbps, tags, carried)
  if (!parts.length)
    throw new CliError(EXIT.usage, `${basename(path)} has no range labels`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'add range labels with `audio apply` (addLabel with at and to) first',
    })
  const stem = basename(out, extname(out))
  const written: string[] = []
  // each part's one destination, canonical once and checked there (resolveSoundOutput)
  const outputs = parts.map((part) =>
    resolveSoundOutput(
      join(dirname(out), `${stem} ${part.name}.${format}`),
      ctx,
      { force: flagBool(args, 'force'), fresh: true },
      path,
      'file',
    ),
  )
  // a part over the source itself (or inside its project): an encode into it, refused
  // before any part is written (review r13)
  if (outputs.some((o) => o.toSource)) throw renderOverSource(path)
  // every part's other checks too (open in the app, a newer project) before the first is
  // written (review r16)
  for (const o of outputs) await preflightWrite(o.path)
  for (const [i, part] of parts.entries()) {
    await writeChecked(outputs[i]!.path, part.bytes)
    written.push(outputs[i]!.path)
  }
  const dropped = parts.flatMap((part) => part.dropped)
  if (dropped.length) ctx.warn(infoDroppedWarning(format, dropped))
  return {
    summary: `rendered ${written.length} label range(s) of ${basename(path)} → ${written.map((p) => basename(p)).join(', ')}`,
    outputPath: written[0],
    detail: { format, files: written },
  }
}
