// SPDX-License-Identifier: Apache-2.0
import type { EncodingId } from '@gladoffice/audio-core/sound-write'
import { basename, dirname, extname, join } from 'node:path'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { checkResult } from '../check'
import { DEFAULT_LOUDNESS_TARGET, describeAudio } from '@gladoffice/audio-core/inspect'
import { applyAudioOps } from '@gladoffice/audio-core/ops'
import {
  AUDIO_CHECKS,
  audioIssueDrafts,
  encodeLabelParts,
  encodeMix,
  soundDestination,
  infoDroppedWarning,
  loadForDoc,
  MP3_BITRATES,
  openAudio,
  RENDER_FORMATS,
  type AudioRenderFormat,
  type OpenedAudio,
} from '../formats/audio'
import type { SoundTags } from '@gladoffice/audio-core/tags'
import { readInput, resolveInput, resolveOutput, writeChecked } from '../fs'
import { isPackagePath, outputForm, readOnlyPackage } from '../package-folder'
import { packageForm } from '../sniff'
import { opSuggestion, type OpFailure } from '../op-errors'
import { rejectedBatch, runApplyBatch } from '../batch'
import { aliasedDetail, canonicalOps, parseOpsArray, readOpsInput } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult, type Warning } from '../result'

const VERBS = ['read', 'apply', 'check', 'render', 'pack', 'unpack']
/** what `audio apply` writes: the lossless formats, and MP3 at 192 kbit/s */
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
      return (await import('./audio-pack')).pack(file, args.positionals[2], args, ctx)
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

async function load(
  file: string | undefined,
  ctx: CommandContext,
): Promise<{ path: string } & OpenedAudio> {
  const path = resolveInput(file, ctx)
  // a .gladaudio file or folder opens with its tracks (docs/format/gladaudio.md, Interop)
  const form = packageForm(path, 'gladaudio')
  if (form) {
    const { openProject } = await import('../formats/audio-project')
    const project = await openProject(path, form, ctx.env)
    return { path, doc: project.doc, format: 'gladaudio', bits: project.info.bits, project }
  }
  return { path, ...(await openAudio(readInput(path), path, ctx.env)) }
}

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
      suggestion: 'use --bits for WAV or FLAC',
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
  const { path, doc, format, bits, project, bytes } = await load(file, ctx)
  const { text, source } = readOpsInput(args, ctx)
  const { ops, aliased } = await canonicalOps(parseOpsArray(text, source), 'audio')
  const tracks = doc.tracks.map((t) => t.id)
  // the Info as opened: unchanged, a kept file's bytes are written as they were
  const openedInfo = JSON.stringify(doc.meta)
  const quiet = flagBool(args, 'quiet')
  // the ops of the run that applied, for the counts by name
  let ran: unknown[] = []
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
    (f) => opSuggestion(f, 'audio'),
  ).catch((err: unknown) => {
    if (!(err instanceof CliError)) throw err
    const failures = err.detail?.failures as OpFailure[] | undefined
    if (!failures?.length) throw err
    const folded = withoutCascade(failures, tracks)
    if (!folded.dependent) throw err
    const refused = rejectedBatch(folded.failures, ops.length, (f) => opSuggestion(f, 'audio'), {
      dependent: folded.dependent,
    })
    refused.detail!.batch = err.detail?.batch
    throw refused
  })
  const { outcome: result, applied } = batch
  const done = (r: CommandResult) => {
    const out = batch.done(r)
    const failures = out.detail?.failures as OpFailure[] | undefined
    if (!failures?.length) return out
    const folded = withoutCascade(failures, tracks)
    return folded.dependent
      ? {
          ...out,
          detail: { ...out.detail, failures: folded.failures, dependent: folded.dependent },
        }
      : out
  }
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
  const out = flagString(args, 'out')
  const output = resolveOutput(out, ctx, {
    fallback: path,
    force: flagBool(args, 'force'),
    fresh: out !== undefined,
  })
  const summaryTail = `${issues.length ? `; ${issues.length} check finding(s), see detail.check` : ''}${peakSummary ? `. ${peakSummary} The separate loudness check compares the mix with its default ${db(DEFAULT_LOUDNESS_TARGET, 0)} LUFS target.` : ''}`
  // a project stays a project in its own form; --out x.gladaudio (or --folder) makes one
  // (docs/format/gladaudio.md, Interop)
  const folder = flagBool(args, 'folder')
  const asProject =
    out === undefined
      ? project !== undefined
      : folder ||
        isPackagePath(output, '.gladaudio') ||
        packageForm(output, 'gladaudio') === 'folder'
  if (asProject) {
    if (out === undefined && project?.info.newer) throw readOnlyPackage(output)
    const form = out === undefined ? project!.form : outputForm(out, output, folder)
    const depth = bitsFlag(args)
    const info = { ...(project?.info ?? { bits }), ...(depth ? { bits: depth } : {}) }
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
  const ext = extname(output).slice(1).toLowerCase()
  // in place, the source's own format when the CLI writes it (an M4A or Ogg needs --out)
  const asked = out === undefined ? format : ext
  // One save rule (docs/format/gladaudio.md; docs/spec/audio.md, CLI and MCP): the source's
  // own bytes, retagged when the Info changed, only when no sound-changing op ran, no --bits
  // was given and the destination's encoding is the source's, sniffed from its bytes
  // (ENCODINGS: in place, or an --out whose extension the source's encoding takes exactly);
  // else an encode in that encoding (a float WAV stays float), refused when the CLI has no
  // writer for it. The destination is the source by its real path (soundDestination): a
  // write into it takes every field asked, checked before anything is written.
  const sw = await import('@gladoffice/audio-core/sound-write')
  const now = doc.state
  const dest = soundDestination(output, path)
  const toSource = out === undefined || dest.toSource
  const explicit = bitsFlag(args)
  const encoding = bytes ? sw.soundEncoding(bytes) : undefined
  const family = (out === undefined ? sw.writerOf(encoding)?.format : undefined) ?? asked
  const destination: EncodingId | undefined = explicit
    ? family === 'wav'
      ? `wav-pcm${explicit}`
      : family === 'flac'
        ? `flac${explicit}`
        : undefined
    : encoding && (out === undefined || sw.takesExtension(encoding, asked))
      ? encoding
      : asked === 'wav'
        ? `wav-pcm${bits}`
        : asked === 'flac'
          ? `flac${bits}`
          : asked === 'mp3'
            ? 'mp3'
            : undefined
  const route = sw.saveRoute({
    soundEdited: doc.soundEdited,
    explicit: explicit !== undefined,
    source: encoding,
    destination,
  })
  const refuse = (why: string) =>
    new CliError(EXIT.conversion, `${basename(path)}: ${why}`, undefined, {
      reason: 'unsupported',
      suggestion:
        'give --out x.gladaudio to keep the Info in a project, or --out another file to write the sound with the Info it holds',
    })
  const infoChanged = JSON.stringify(now.meta) !== openedInfo
  const writer = sw.writerOf(destination)
  // the source's bytes as they were need no check; any other write into it does
  if (toSource && (route === 'encode' || infoChanged)) {
    // the kind the file written is: the source's own when it is kept, else the encode's
    const kind =
      route === 'keep' && bytes
        ? sw.soundKind(bytes)
        : writer?.format === 'wav' || writer?.format === 'flac' || writer?.format === 'mp3'
          ? writer.format
          : undefined
    const unfit = sw.unfit(now.meta, kind)
    if (unfit.length)
      throw refuse(`its tags cannot hold ${unfit.join('; ')} as asked, so nothing was written`)
  }
  let kept: Uint8Array | undefined
  if (route === 'keep' && bytes) {
    // the Info as opened: the file's own bytes, never rewritten (a locked file's too)
    if (!infoChanged) kept = bytes
    else
      try {
        const written = sw.writeSoundInfo(bytes, now.meta, { keep: true, toSource })
        kept = written.bytes
        if (written.dropped.length) warnings.push(infoDroppedWarning(asked, written.dropped))
      } catch (err) {
        if (!(err instanceof sw.InfoNotWritten)) throw err
        // into the source: refused, never encoded over it; another file is encoded instead
        if (toSource) throw refuse(err.message)
      }
  }
  if (kept) {
    await writeChecked(dest.path, kept)
    return done({
      summary: `applied ${applied} op(s) to ${basename(output)}, ${kept === bytes ? 'its bytes as they were' : 'its tags rewritten in place'}${summaryTail}`,
      outputPath: output,
      detail: { ...detail, hint: 'run `gladoffice audio read` to confirm' },
      ...(warnings.length ? { warnings } : {}),
    })
  }
  const target = writer?.format
  if (target !== 'wav' && target !== 'flac' && target !== 'mp3')
    throw new CliError(
      EXIT.usage,
      destination && out === undefined
        ? `${basename(path)} is ${sw.ENCODINGS[destination].name}, which the CLI does not write: its sound cannot be saved in place`
        : `cannot write audio as "${asked}"`,
      { supported: APPLY_FORMATS },
      {
        reason: 'unsupported',
        suggestion: 'use an --out ending in .wav, .flac, .mp3 or .gladaudio',
      },
    )
  // the Info the format holds is in the file as asked, or nothing is written; what it cannot
  // hold is left out and named (encodeMix)
  const encoded = await encodeMix(
    doc,
    target,
    writer!.float ? { float: writer!.float } : (writer!.bits ?? bits),
    undefined,
    doc.meta,
    toSource,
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
  const { path, doc, bits } = await load(file, ctx)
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
  if (flagBool(args, 'labels'))
    return renderLabels(path, out, args, ctx, { doc, format, depth, kbps, tags })
  const output = resolveOutput(out, ctx, { force: flagBool(args, 'force'), fresh: true })
  // the one destination rule: a render over its own source takes every field or nothing
  // (review r10); a newer project is never written over (writeChecked)
  const dest = soundDestination(output, path)
  const rendered = await encodeMix(
    doc,
    format as AudioRenderFormat,
    depth,
    kbps,
    tags,
    dest.toSource,
  )
  if (rendered.dropped.length) ctx.warn(infoDroppedWarning(format, rendered.dropped))
  await writeChecked(dest.path, rendered.bytes)
  return {
    summary: `rendered the mix of ${basename(path)} → ${basename(output)}`,
    outputPath: output,
    detail: {
      format,
      ...(format === 'mp3' ? { bitrate: kbps ?? 192 } : { bits: depth }),
      seconds: Math.round((doc.length / doc.sampleRate) * 1000) / 1000,
      sampleRate: doc.sampleRate,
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
  }: {
    doc: OpenedAudio['doc']
    format: string
    depth: 16 | 24
    kbps?: number
    tags?: SoundTags
  },
): Promise<CommandResult> {
  const parts = await encodeLabelParts(doc, format as AudioRenderFormat, depth, kbps, tags)
  if (!parts.length)
    throw new CliError(EXIT.usage, `${basename(path)} has no range labels`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'add range labels with `audio apply` (addLabel with at and to) first',
    })
  const stem = basename(out, extname(out))
  const written: string[] = []
  const outputs = parts.map((part) =>
    soundDestination(
      resolveOutput(join(dirname(out), `${stem} ${part.name}.${format}`), ctx, {
        force: flagBool(args, 'force'),
        fresh: true,
      }),
      path,
    ),
  )
  // a part over the source itself takes every field or none, checked before any is written
  const unfit = (await import('@gladoffice/audio-core/sound-write')).unfit(
    tags ?? {},
    format === 'wav' || format === 'flac' || format === 'mp3' ? format : undefined,
  )
  if (unfit.length && outputs.some((o) => o.toSource))
    throw new CliError(
      EXIT.conversion,
      `${basename(path)}: its tags cannot hold ${unfit.join('; ')} as asked, so nothing was written`,
      undefined,
      { reason: 'unsupported', suggestion: 'give --out another file' },
    )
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
