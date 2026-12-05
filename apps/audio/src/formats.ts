// SPDX-License-Identifier: Apache-2.0
/**
 * What the Audio editor saves (docs/spec/audio.md, Formats): WAV and FLAC with our own
 * writers, MP3 and Ogg Opus with the encoders the music editor shares
 * (`@gladoffice/audio-core/encoders/*`), M4A with our own MP4 writer (AAC from the browser's
 * WebCodecs encoder, else the bundled one); Ogg only where the browser's WebCodecs encoder
 * makes it. Every encoder loads on its Save As.
 */
import type { SaveFormat } from '@gladoffice/platform'
import type * as Save from './encode/save'

export type FormatId =
  'wav' | 'wav24' | 'flac' | 'flac24' | 'mp3' | 'm4a' | 'ogg' | 'gladaudio' | 'gladaudio_folder'

/** the editor's own project, a file or a folder (docs/spec/audio.md, Project file) */
const PROJECT_MIME = 'application/vnd.gladoffice.audio+zip'
export const isProjectFormat = (id: FormatId): boolean =>
  id === 'gladaudio' || id === 'gladaudio_folder'

export const FORMATS: (SaveFormat & { id: FormatId })[] = [
  { id: 'wav', extensions: ['wav'], mimeType: 'audio/wav' },
  { id: 'wav24', extensions: ['wav'], mimeType: 'audio/wav' },
  { id: 'flac', extensions: ['flac'], mimeType: 'audio/flac' },
  { id: 'flac24', extensions: ['flac'], mimeType: 'audio/flac' },
  { id: 'mp3', extensions: ['mp3'], mimeType: 'audio/mpeg', notice: 'lossy' },
  { id: 'm4a', extensions: ['m4a'], mimeType: 'audio/mp4', notice: 'lossy' },
  { id: 'ogg', extensions: ['ogg', 'opus'], mimeType: 'audio/ogg', notice: 'lossy' },
  // every track, clip, label and sound (docs/spec/audio.md, Project file)
  { id: 'gladaudio', extensions: ['gladaudio'], mimeType: PROJECT_MIME, project: true },
  {
    id: 'gladaudio_folder',
    extensions: ['gladaudio'],
    mimeType: PROJECT_MIME,
    folder: true,
    project: true,
  },
]

/**
 * Save As MP3 and Ogg Opus ask their bitrate, kbit/s: the choices and the first one
 * preselected, today's fixed rate (owner decision #34, 2026-11-14)
 */
export const BITRATES: Partial<
  Record<FormatId, { choices: number[]; start: number; name: string }>
> = {
  mp3: { choices: [96, 128, 160, 192, 256, 320], start: 192, name: 'MP3' },
  ogg: { choices: [64, 96, 128, 160, 192, 256], start: 160, name: 'Ogg Opus' },
}

/** what the files pickers offer */
export const ACCEPT = '.mp3,.wav,.m4a,.aac,.flac,.ogg,.opus,.gladaudio,.mp4,.webm,audio/*'

/** the AAC encoder takes these rates; others are resampled to 48 kHz */
const aacRate = (rate: number) => (rate === 44100 || rate === 48000 ? rate : 48000)

/** `AAC_BITRATE` of `@gladoffice/audio-core/encoders/aac-choice`, kept out of the first open */
const AAC_BITRATE = 192000

export function aacConfig(rate: number, channels: number): AudioEncoderConfig {
  return {
    codec: 'mp4a.40.2',
    sampleRate: aacRate(rate),
    numberOfChannels: Math.min(2, channels),
    bitrate: AAC_BITRATE,
  }
}

/** whether the browser's own WebCodecs encoder takes `config` */
export async function encodes(config: AudioEncoderConfig): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return false
  try {
    return !!(await AudioEncoder.isConfigSupported(config)).supported
  } catch {
    return false
  }
}

/**
 * The formats this browser writes for a document of this rate, channel count and bit
 * depth; the depth's WAV and FLAC come first in their pair, so Save As preselects them.
 */
export async function availableFormats(
  rate: number,
  channels: number,
  bits: 16 | 24 = 16,
): Promise<SaveFormat[]> {
  const [aac, opus] = await Promise.all([
    // the browser's AAC encoder, else the bundled one, which needs only WebAssembly
    typeof WebAssembly !== 'undefined' || encodes(aacConfig(rate, channels)),
    // the encoder's own check, so a format offered here is one Save As can write; loaded
    // with the probe, never in the first open. Offline it may be out of reach: no Ogg then
    // (docs/spec/quality.md, Data safety)
    import('@gladoffice/audio-core/encoders/opus-config').then(
      (m) => m.supportsOpus(),
      () => false,
    ),
  ])
  const formats = FORMATS.filter(
    (f) =>
      (f.id !== 'mp3' || typeof WebAssembly !== 'undefined') &&
      (f.id !== 'm4a' || aac) &&
      (f.id !== 'ogg' || opus),
  )
  // a 24-bit variant moves ahead of its 16-bit twin
  const order = (f: SaveFormat) =>
    FORMATS.indexOf(f as (typeof FORMATS)[number]) - (bits === 24 && f.id.endsWith('24') ? 1.5 : 0)
  return formats.sort((a, b) => order(a) - order(b))
}

/** the format a file name saves in, when this browser writes it, at the file's depth */
export function formatOf(
  name: string,
  formats: readonly SaveFormat[],
  bits: 16 | 24,
  /** a project read from a folder saves back as a folder */
  form?: 'folder',
): FormatId | undefined {
  const ext = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase()
  const id = formats.find((f) => ext && f.extensions.includes(ext))?.id as FormatId | undefined
  if (id === 'gladaudio' && form === 'folder') return 'gladaudio_folder'
  if (id === 'wav' || id === 'wav24') return bits === 24 ? 'wav24' : 'wav'
  if (id === 'flac' || id === 'flac24') return bits === 24 ? 'flac24' : 'flac'
  return id
}

/** the codec each container format writes; another one in it is not saved in place */
export const WRITES: Partial<Record<FormatId, { codec: string; container: string; as: string }>> = {
  ogg: { codec: 'Opus', container: 'Ogg ', as: 'Ogg Opus' },
  m4a: { codec: 'AAC', container: '', as: 'AAC' },
}

/**
 * The file's bytes in a format; CPU-bound ones in a Worker where there is one, which takes
 * the channels' buffers (pass a mix made for the save, not the document's own). `progress`
 * hears the share encoded where the encoder counts it; aborting `signal` terminates the
 * Worker, or stops the page's encoders at their next chunk (docs/spec/audio.md, Save). The
 * writer loads with the first Save or Export (`./encode/save`), out of the first open.
 */
export async function encode(...args: Parameters<typeof Save.encode>): Promise<Uint8Array> {
  return (await import('./encode/save')).encode(...args)
}
