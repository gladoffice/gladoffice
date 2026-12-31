// SPDX-License-Identifier: Apache-2.0
/**
 * Opening a sound (docs/spec/audio.md, Formats): WAV with our own reader, everything else
 * with the browser's decoder, asked for the rate the file's header names so the document
 * keeps it. A chunk of its own, out of the first open (docs/spec/audio.md, Budgets).
 */
import {
  flacSpeakers,
  isWav,
  mp3Gapless,
  mp3Trim,
  noteSpeakers,
  readWavSteps,
  sniffBits,
  sniffCodec,
  sniffRate,
  summarySteps,
  type Channels,
  type Label,
} from '@gladoffice/audio-core'
import { isGladsoundBytes, isScoreBytes } from '@gladoffice/audio-core/score-bytes'
import { inSlices } from '@gladoffice/platform/slices'
import { untilAborted } from '@gladoffice/platform/worker-task'
import { isProject } from './formats'

interface Decoded {
  channels: Channels
  sampleRate: number
  /**
   * 24 for a file of more than 16 bits (FLAC STREAMINFO, the WAV header; a float WAV),
   * else 16: the bits it saves with. The browser's decoder gives floats whatever the depth.
   */
  bits: 16 | 24
  /** the codec inside an Ogg or MP4 (`sniffCodec`) */
  codec?: string
  /** a WAV's cue points (docs/spec/audio.md, Labels) */
  labels?: Label[]
  /** the mix of a `.gladaudio` project, not a file's own samples (a render source) */
  mixed?: true
}

/** the offset of a WAV's first chunk named `id`, if it has one */
function wavChunk(bytes: Uint8Array, id: string): number | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (
    let at = 12;
    at + 10 <= bytes.length;
    at += 8 + view.getUint32(at + 4, true) + (view.getUint32(at + 4, true) & 1)
  ) {
    if (String.fromCharCode(...bytes.subarray(at, at + 4)) === id) return at
  }
  return undefined
}

/** a WAV's format tag (1 PCM, 3 float, 0xFFFE extensible, else ADPCM, µ-law…) */
function wavFormat(bytes: Uint8Array): number | undefined {
  const at = wavChunk(bytes, 'fmt ')
  return at === undefined
    ? undefined
    : new DataView(bytes.buffer, bytes.byteOffset).getUint16(at + 8, true)
}

/** a WAV's labels, their reader loaded only when it has cue points */
async function wavLabels(bytes: Uint8Array): Promise<Label[]> {
  if (wavChunk(bytes, 'cue ') === undefined) return []
  return (await import('@gladoffice/audio-core/wav-labels')).readWavLabels(bytes)
}

/**
 * an allocation that failed (V8's "Array buffer allocation failed", an array past the most a
 * typed array holds), never a damaged file's read past its end, which is a RangeError too
 */
const outOfMemory = (error: unknown) =>
  error instanceof RangeError &&
  /alloc|memory|array buffer length|typed array length/i.test(error.message)

/**
 * Why a file did not decode, as the message's key: memory that could not be allocated for
 * its sound, a whole file in a codec this browser lacks (a WAV in ADPCM or
 * µ-law, the codec an Ogg or MP4 names), else an empty or damaged file.
 */
export function decodeFailure(
  bytes: Uint8Array,
  error?: unknown,
): 'tooLongToOpen' | 'cannotDecode' | 'damaged' {
  if (outOfMemory(error) || outOfMemory((error as Error | undefined)?.cause)) return 'tooLongToOpen'
  if (isWav(bytes)) {
    const format = wavFormat(bytes)
    return format !== undefined && ![1, 3, 0xfffe].includes(format) ? 'cannotDecode' : 'damaged'
  }
  return sniffCodec(bytes) ? 'cannotDecode' : 'damaged'
}

/** makes what the waveform's first drawing needs of a sound, which else holds the page for it */
async function summarise(channels: Channels, signal: AbortSignal | undefined): Promise<void> {
  for (const channel of channels) await inSlices(summarySteps(channel), signal)
}

/**
 * The file's samples. The browser's decoder cannot be stopped: an aborted `signal` drops
 * its answer (docs/spec/audio.md, Long actions). `decoding` runs just before that decoder
 * starts, to show the step; a WAV our reader takes never calls it.
 */
export async function decodeAudio(
  bytes: Uint8Array,
  { signal, decoding }: { signal?: AbortSignal; decoding?: () => Promise<void> } = {},
): Promise<Decoded> {
  // a project imported or joined: its mix (docs/spec/audio.md, Project file); its reader
  // loads only then
  if (await isProject(bytes)) {
    await decoding?.()
    const { projectMix } = await import('./project')
    return { ...(await projectMix(bytes, signal)), mixed: true }
  }
  // a score plays as the synthesizer's samples (docs/spec/audio.md, Score tracks)
  if (isScoreBytes(bytes)) {
    await decoding?.()
    const { renderScoreSound } = await import('./score')
    return { ...(await renderScoreSound(bytes, signal)), bits: 16 }
  }
  if (isGladsoundBytes(bytes)) {
    const { decodeGladsound } = await import('@gladoffice/audio-core/gladsound')
    return { ...decodeGladsound(bytes), bits: 16 }
  }
  if (isWav(bytes)) {
    try {
      const wav = await inSlices(readWavSteps(bytes), signal)
      const labels = await wavLabels(bytes)
      await summarise(wav.channels, signal)
      return {
        channels: wav.channels,
        sampleRate: wav.sampleRate,
        bits: wav.bits > 16 ? 24 : 16,
        ...(labels.length ? { labels } : {}),
      }
    } catch (error) {
      signal?.throwIfAborted()
      // a sound too long for memory fails in the browser's decoder too
      if (outOfMemory(error)) throw error
      // an encoding our reader does not know (ADPCM, µ-law): the browser may
    }
  }
  await decoding?.()
  signal?.throwIfAborted()
  const sampleRate = sniffRate(bytes) ?? 48000
  const context = new OfflineAudioContext({ numberOfChannels: 1, length: 1, sampleRate })
  const buffer = await untilAborted(context.decodeAudioData(bytes.slice().buffer), signal)
  let channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c))
  // an MP3 decoder that keeps the encoder's delay and padding (WebKit's) gives every frame:
  // cut to the sound the LAME tag names, as Chromium's and Firefox's decoders do
  const gapless = buffer.sampleRate === sampleRate ? mp3Gapless(bytes) : undefined
  const range = gapless && mp3Trim(channels[0]?.length ?? 0, gapless)
  if (range) channels = channels.map((c) => c.subarray(...range))
  noteSpeakers(channels, flacSpeakers(bytes))
  await summarise(channels, signal)
  const codec = sniffCodec(bytes)
  return {
    channels,
    sampleRate: buffer.sampleRate,
    bits: sniffBits(bytes) ?? 16,
    ...(codec ? { codec } : {}),
  }
}

/**
 * A decoded file for a clip: at the document's rate and channel count, its bytes noted, so a project
 * keeps the file itself where its reader takes it back the same (docs/format/gladaudio.md,
 * Media), judged by the bytes, never the name; a project's mix and a video's sound are written
 * as render sources.
 */
export async function fitImported(
  decoded: Awaited<ReturnType<typeof decodeAudio>>,
  bytes: Uint8Array,
  name: string,
  doc: { channelCount: number; sampleRate: number },
  signal: AbortSignal,
): Promise<Channels> {
  signal.throwIfAborted()
  // read before the decoded buffers move to the encode Worker
  const source = {
    rate: decoded.sampleRate,
    channels: decoded.channels.length,
    frames: decoded.channels[0]?.length ?? 0,
  }
  const { prepare } = await import('./encode/save')
  const channels = await prepare(
    decoded.channels,
    decoded.sampleRate,
    doc.channelCount,
    doc.sampleRate,
    signal,
  )
  if (!decoded.mixed)
    (await import('@gladoffice/audio-core/source-keep')).keepImported(channels, {
      bytes,
      ...source,
      ...(name ? { name } : { origin: 'recording' }),
    })
  return channels
}
