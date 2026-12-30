// SPDX-License-Identifier: Apache-2.0
// `music render --stems` (docs/spec/music/cli-and-acceptance.md, Stems): every track as its own
// sound file beside --out, rendered, encoded and written one at a time.
import { basename, extname } from 'node:path'
import type { MusicDoc } from '@gladoffice/music-core'
import { writeStems } from '@gladoffice/music-core/stem-files'
import { numberedName } from '@gladoffice/platform/numbered-name'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { encodeSong, songStems } from '../formats/music'
import { infoDroppedWarning } from '../formats/audio'
import { preflightWrite, writeChecked } from '../fs'
import type { CommandContext } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'
import { stalePages } from './music-run'

/** a stem is a whole track from the first bar on, and only a track */
const NOT_WITH_STEMS = ['start', 'end', 'reference', 'mix'] as const

export async function renderStems(
  path: string,
  doc: MusicDoc,
  format: 'wav' | 'mp3' | 'm4a' | 'flac',
  bits: 16 | 24 | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
  destination: (target: string) => string,
): Promise<CommandResult> {
  const mixed = NOT_WITH_STEMS.find((name) => flagString(args, name) !== undefined)
  if (mixed)
    throw new CliError(EXIT.usage, `--${mixed} does not go with --stems`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'stems are whole tracks from the first bar; --tail keeps the sound after the end',
    })
  const lossy = format === 'mp3' || format === 'm4a'
  const { stems, render } = await songStems(doc, {
    lossy,
    muted: flagBool(args, 'include-muted'),
    tail: flagBool(args, 'tail'),
  })
  const count = stems.tracks.length
  if (!count)
    throw new CliError(EXIT.usage, `${basename(path)} has no track that sounds`, undefined, {
      reason: 'invalid_argument',
      suggestion: '--include-muted renders the muted tracks too',
    })
  const out = flagString(args, 'out')!
  const base = out.slice(0, out.length - extname(out).length)
  // every destination and its checks before the first file is written
  const files = stems.tracks.map((track, i) =>
    destination(`${base} ${numberedName(i, count, track.name, 'Track')}.${format}`),
  )
  for (const file of files) await preflightWrite(file)
  let dropped: string[] = []
  const { gainDb } = await writeStems({
    lossy,
    render,
    keep: async (stem, i) => {
      const song = await encodeSong(stem, format, doc, { bits })
      dropped = song.dropped
      await writeChecked(files[i]!, song.bytes)
    },
  })
  if (dropped.length) ctx.warn(infoDroppedWarning(format, dropped))
  const stale = stalePages(files[0]!, `${basename(base)}.${format}`, files, ' ', /^\d{2,} ./)
  if (stale.length)
    ctx.warn({
      code: 'stale_stems',
      message: `older stems this render did not write are still there: ${stale.map((file) => basename(file)).join(', ')}`,
      suggestion: 'delete them if they are from an earlier render of this song',
    })
  const lowered = Math.round(gainDb * 10) / 10
  if (gainDb)
    ctx.warn({
      code: 'stems_lowered',
      message: `a track was too loud for its file, so every stem is ${-lowered} dB quieter; their balance is kept`,
    })
  return {
    summary: `rendered ${count} stem(s) of ${basename(path)} → ${files.map((file) => basename(file)).join(', ')}`,
    outputPath: files[0]!,
    detail: {
      format,
      files,
      seconds: Math.round((stems.length / stems.sampleRate) * 1000) / 1000,
      sampleRate: stems.sampleRate,
      gainDb: lowered,
      leftOut: doc.tracks
        .filter((track) => !stems.tracks.some((stem) => stem.id === track.id))
        .map((track) => track.name),
    },
  }
}
