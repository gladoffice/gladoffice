// SPDX-License-Identifier: Apache-2.0
// The reference recording on the command line (docs/spec/music/reference.md): WAV and FLAC
// only, as transcribeAudio reads them; compressed audio is never decoded here.
import { readFileSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import { sha256Hex } from '@gladoffice/platform/sha256'
import {
  monoHead,
  REFERENCE_MIXES,
  type MusicDoc,
  type ReferenceAudio,
  type ReferenceMix,
} from '@gladoffice/music-core'
import { flagString, type ParsedArgs } from '../args'
import { resolveInput } from '../fs'
import type { CommandContext } from '../registry'
import { CliError, EXIT } from '../result'

/** a song with a long intro, not a whole album */
const MAX_REFERENCE_SECONDS = 20 * 60
/** 20 minutes of 48 kHz stereo in 32-bit floats */
const MAX_REFERENCE_BYTES = 512 * 2 ** 20

async function readReference(path: string): Promise<ReferenceAudio & { hash: string }> {
  const name = basename(path)
  if (statSync(path).size > MAX_REFERENCE_BYTES)
    throw new RangeError(`${name} is larger than ${MAX_REFERENCE_BYTES / 2 ** 20} MiB.`)
  const bytes = new Uint8Array(readFileSync(path))
  const [{ isFlac }, { isWav, readWav }, { readFlac }] = await Promise.all([
    import('@gladoffice/audio-core/hum-audio'),
    import('@gladoffice/audio-core/wav'),
    import('@gladoffice/audio-core/flac-decode'),
  ])
  if (!isFlac(bytes) && !isWav(bytes))
    throw new Error(`${name} is not a WAV or FLAC file; convert it to WAV or FLAC first.`)
  const { channels, sampleRate } = isFlac(bytes)
    ? readFlac(bytes, {
        maxSeconds: MAX_REFERENCE_SECONDS,
        maxSamples: MAX_REFERENCE_SECONDS * 192_000 * 2,
      })
    : readWav(bytes, ({ sampleRate, frames }) => {
        if (frames > MAX_REFERENCE_SECONDS * sampleRate)
          throw new RangeError(`${name} is longer than ${MAX_REFERENCE_SECONDS / 60} minutes.`)
      })
  return { channels, sampleRate, hash: sha256Hex(bytes) }
}

/** `--reference <file>` and `--mix` (`both` by default with a file); nothing without one. */
export async function referenceFlags(
  args: ParsedArgs,
  ctx: CommandContext,
  doc: MusicDoc,
): Promise<{ audio: ReferenceAudio; mix: ReferenceMix; path: string } | undefined> {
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
  const audio = await readReference(path).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    throw new CliError(EXIT.file, message, undefined, { reason: 'invalid_file' })
  })
  if (doc.reference && doc.reference.hash !== audio.hash)
    ctx.warn({
      code: 'reference_mismatch',
      message: `${basename(path)} is not the recording the song was aligned to (${doc.reference.name}); its offset and volume apply anyway`,
    })
  return { audio, mix: mix as ReferenceMix, path }
}

/** A `detectTempo` op's file heard: its tempo as `setGlobal`. */
export async function detectTempoOps(path: string): Promise<object[]> {
  const audio = await readReference(path)
  const [{ hearHum, MAX_HUM_SECONDS }, { heardTempo }] = await Promise.all([
    import('@gladoffice/music-core/hum-hear'),
    import('@gladoffice/music-core/hum'),
  ])
  const mono = monoHead(audio.channels, MAX_HUM_SECONDS * audio.sampleRate)
  const bpm = heardTempo(hearHum(mono, audio.sampleRate).notes)
  if (!bpm) throw new Error(`No steady beat was heard in ${basename(path)}.`)
  return [{ op: 'setGlobal', bpm }]
}
