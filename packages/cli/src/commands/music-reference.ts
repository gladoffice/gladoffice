// SPDX-License-Identifier: Apache-2.0
/**
 * The reference recording on the command line (docs/spec/music/reference.md): `music render
 * --reference` and the `detectTempo` op. WAV and FLAC only, read by our own readers as
 * transcribeAudio reads them; compressed audio is never decoded here.
 */
import { readFileSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import { sha256Hex } from '@gladoffice/platform/sha256'
import {
  REFERENCE_MIXES,
  type MusicDoc,
  type ReferenceAudio,
  type ReferenceMix,
} from '@gladoffice/music-core'
import { flagString, type ParsedArgs } from '../args'
import { resolveInput } from '../fs'
import type { CommandContext } from '../registry'
import { CliError, EXIT } from '../result'

/** the longest recording read: a song with a long intro, not a whole album */
const MAX_REFERENCE_SECONDS = 20 * 60
/** 20 minutes of 48 kHz stereo in 32-bit floats */
const MAX_REFERENCE_BYTES = 512 * 2 ** 20

export async function readReference(
  path: string,
): Promise<{ audio: ReferenceAudio; hash: string; name: string }> {
  const name = basename(path)
  if (statSync(path).size > MAX_REFERENCE_BYTES)
    throw new RangeError(`${name} is larger than ${MAX_REFERENCE_BYTES / 2 ** 20} MiB.`)
  const bytes = new Uint8Array(readFileSync(path))
  const [{ isFlac }, { isWav, readWav }, { readFlac }] = await Promise.all([
    import('@gladoffice/audio-core/hum-audio'),
    import('@gladoffice/audio-core/wav'),
    import('@gladoffice/audio-core/flac-decode'),
  ])
  const tooLong = () =>
    new RangeError(`${name} is longer than ${MAX_REFERENCE_SECONDS / 60} minutes.`)
  let audio: ReferenceAudio
  if (isFlac(bytes)) {
    audio = readFlac(bytes, {
      maxSeconds: MAX_REFERENCE_SECONDS,
      maxSamples: MAX_REFERENCE_SECONDS * 192_000 * 2,
    })
  } else if (isWav(bytes)) {
    audio = readWav(bytes, ({ sampleRate, frames }) => {
      if (frames > MAX_REFERENCE_SECONDS * sampleRate) throw tooLong()
    })
  } else throw new Error(`${name} is not a WAV or FLAC file; convert it to WAV or FLAC first.`)
  return { audio: { channels: audio.channels, sampleRate: audio.sampleRate }, hash: sha256Hex(bytes), name }
}

/**
 * `--reference <file>` and `--mix`: the recording and what of it a render writes (`both`
 * by default with a file), or nothing without one.
 */
export async function referenceFlags(
  args: ParsedArgs,
  ctx: CommandContext,
  doc: MusicDoc,
): Promise<{ audio: ReferenceAudio; mix: ReferenceMix } | undefined> {
  const file = flagString(args, 'reference')
  const mix = flagString(args, 'mix') ?? (file ? 'both' : 'score')
  if (!(REFERENCE_MIXES as readonly string[]).includes(mix))
    throw new CliError(EXIT.usage, '--mix must be score, both or reference', undefined, {
      reason: 'invalid_argument',
    })
  if (!file) {
    if (mix === 'score') return undefined
    throw new CliError(EXIT.usage, `--mix ${mix} needs --reference <file>`, undefined, {
      reason: 'missing_argument',
    })
  }
  const path = resolveInput(file, ctx)
  let read: Awaited<ReturnType<typeof readReference>>
  try {
    read = await readReference(path)
  } catch (error) {
    throw new CliError(EXIT.file, error instanceof Error ? error.message : String(error), undefined, {
      reason: 'invalid_file',
    })
  }
  if (doc.reference && doc.reference.hash !== read.hash)
    ctx.warn({
      code: 'reference_mismatch',
      message: `${read.name} is not the recording the song was aligned to (${doc.reference.name}); its offset and volume apply anyway`,
    })
  return { audio: read.audio, mix: mix as ReferenceMix }
}

/** The ops a `detectTempo` op stands for: the tempo heard in its file, as `setGlobal`. */
export async function detectTempoOps(path: string): Promise<object[]> {
  const { audio, name } = await readReference(path)
  const [{ hearHum, MAX_HUM_SECONDS }, { heardTempo }] = await Promise.all([
    import('@gladoffice/music-core/hum-hear'),
    import('@gladoffice/music-core/hum'),
  ])
  const { channels, sampleRate } = audio
  const length = Math.min(channels[0]?.length ?? 0, MAX_HUM_SECONDS * sampleRate)
  const mono = new Float32Array(length)
  for (const channel of channels)
    for (let i = 0; i < length; i++) mono[i]! += channel[i]! / channels.length
  const bpm = heardTempo(hearHum(mono, sampleRate).notes)
  if (!bpm) throw new Error(`No steady beat was heard in ${name}.`)
  return [{ op: 'setGlobal', bpm }]
}
