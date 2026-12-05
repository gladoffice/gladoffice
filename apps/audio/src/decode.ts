// SPDX-License-Identifier: Apache-2.0
/**
 * Opening a sound (docs/spec/audio.md, Formats): WAV with our own reader, everything else
 * with the browser's decoder, asked for the rate the file's header names so the document
 * keeps it.
 */
import {
  isWav,
  mp3Gapless,
  mp3Trim,
  readWav,
  sniffBits,
  sniffCodec,
  sniffRate,
  type Channels,
  type Label,
} from '@gladoffice/audio-core'
import type { SoundInfo } from '@gladoffice/audio-core/tags-file'
import { untilAborted } from '@gladoffice/platform/worker-task'

/**
 * A `.gladaudio` project (docs/format/gladaudio.md): a ZIP (no sound file starts `PK`) whose
 * stored `mimetype` says so. The ZIP reader loads only for a ZIP, never in a sound file's
 * first open (check-web-build's first-open budget).
 */
export async function isProject(bytes: Uint8Array): Promise<boolean> {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return false
  return (await import('@gladoffice/platform/zip-head')).isGladaudioPackage(bytes)
}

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
 * A sound file's Info: its own tags as the document's meta, and why Info is not edited in
 * it (docs/spec/audio.md, Tags); the tag reader loads for any file but a RIFF WAV without a
 * LIST chunk, which has no tags (an RF64 or BW64 is read, and locked)
 */
export async function fileInfo(bytes: Uint8Array): Promise<SoundInfo> {
  const riff = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
  if (riff && isWav(bytes) && wavChunk(bytes, 'LIST') === undefined) return { meta: {} }
  return (await import('@gladoffice/audio-core/tags-file')).soundInfo(bytes)
}

/**
 * Why a file did not decode, as the message's key: a whole file in a codec this browser
 * lacks (a WAV in ADPCM or µ-law, the codec an Ogg or MP4 names), else an empty or
 * damaged file.
 */
export function decodeFailure(bytes: Uint8Array): 'cannotDecode' | 'damaged' {
  if (isWav(bytes)) {
    const format = wavFormat(bytes)
    return format !== undefined && ![1, 3, 0xfffe].includes(format) ? 'cannotDecode' : 'damaged'
  }
  return sniffCodec(bytes) ? 'cannotDecode' : 'damaged'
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
  if (isWav(bytes)) {
    try {
      const wav = readWav(bytes)
      const labels = await wavLabels(bytes)
      return {
        channels: wav.channels,
        sampleRate: wav.sampleRate,
        bits: wav.bits > 16 ? 24 : 16,
        ...(labels.length ? { labels } : {}),
      }
    } catch {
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
  const codec = sniffCodec(bytes)
  return {
    channels,
    sampleRate: buffer.sampleRate,
    bits: sniffBits(bytes) ?? 16,
    ...(codec ? { codec } : {}),
  }
}
