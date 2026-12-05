// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { basename, extname } from 'node:path'
import {
  AudioDoc,
  fitChannels,
  isWav,
  mix,
  readWav,
  resample,
  sniffBits,
  sniffRate,
  type Channels,
} from '@gladoffice/audio-core'
import { keepImported } from '@gladoffice/audio-core/source-keep'
import { isGladaudioPackage } from '@gladoffice/platform/zip-head'
import { encodeAudio } from '@gladoffice/audio-core/encoders/encode'
import { readFlac, type FlacLimits } from '@gladoffice/audio-core/flac-decode'
import { labelParts } from '@gladoffice/audio-core/label-parts'
import { readWavLabels, withWavLabels } from '@gladoffice/audio-core/wav-labels'
import type { SoundTags } from '@gladoffice/audio-core/tags'
import { soundInfo } from '@gladoffice/audio-core/tags-file'
import {
  InfoNotWritten,
  soundKind,
  writeSoundInfo,
  type InfoWrite,
} from '@gladoffice/audio-core/sound-write'
import { checkAudio, type AudioIssueCode } from '@gladoffice/audio-core/inspect'
import { audioOpCatalogBody } from '@gladoffice/audio-core/ops'
import { SFX_IDS } from '@gladoffice/music-core/sfx-ids'
import { soundGuide } from '@gladoffice/audio-core/ops-sound-guide'
import { SFX_META } from '@gladoffice/music-core/sfx-meta'
import { synthGuideLines } from '@gladoffice/music-core/sfx-synth'
import { VOICES } from '@gladoffice/tts'
import type { IssueDraft } from '../check'
import {
  groupExamples,
  FIELD_NOTATION,
  renderGroups,
  signatureFromSchema,
  withFingerprint,
  type OpCatalog,
} from '../op-catalog'
import { mp3WasmPath } from '../resources'
import { findBrowser } from './diagrams'
import { CliError, EXIT, type Warning } from '../result'

/**
 * Sound files for the CLI and MCP (docs/spec/audio.md, AI): the Audio editor's document,
 * op catalogue, inspection and writers (packages/audio-core, DOM-free). WAV and FLAC open
 * in Node; every other sound file is decoded by the editor's decoder in the local browser
 * (formats/audio-decode.ts, loaded on first use).
 */

/** wav, flac, or the extension of a file the browser decoded (mp3, m4a, ogg…) */
export type AudioFileFormat = string

export interface OpenedAudio {
  doc: AudioDoc
  format: AudioFileFormat
  /** the bits it saves back with */
  bits: 16 | 24
  /** a `.gladaudio`: its project fields, its form and the reader's warnings */
  project?: Awaited<ReturnType<typeof import('./audio-project').openProject>>
  /** a sound file's own bytes, for a save that changes only its tags (`retagSound`) */
  bytes?: Uint8Array
  /** only the Info was read (`openTags`): the document has no sound */
  tagsOnly?: true
}

/**
 * A WAV's or FLAC's Info alone, its sound never decoded (review r13): an Info-only apply that
 * rewrites the file's tags chunk by chunk, so a WAV in a coding no reader here knows needs no
 * browser. Undefined for any other file, which is opened whole.
 */
export function openTags(bytes: Uint8Array): OpenedAudio | undefined {
  const kind = soundKind(bytes)
  if (kind !== 'wav' && kind !== 'flac') return undefined
  // a FLAC's frames are checked only when its tags are rewritten (retagSound), as the editor
  // checks them on its first Info edit: an unchanged Info decodes nothing (review r14)
  const info = soundInfo(bytes, { deep: false })
  const doc = new AudioDoc(sniffRate(bytes) || 48000, 1, [], [], info.meta)
  if (info.locked) doc.infoLocked = info.locked
  return { doc, format: kind, bits: sniffBits(bytes) ?? 16, bytes, tagsOnly: true }
}

/**
 * Note a decoded file's bytes by the channels its clips hold, so a project saved from it
 * keeps the file as it is (docs/format/gladaudio.md, Media); judged by its bytes, never its
 * name: the sound of a video is a render source, never the video
 */
function noted(
  channels: Channels,
  bytes: Uint8Array,
  file: string,
  decoded: { channels: Channels; sampleRate: number },
): Channels {
  // kept only when the project reader takes the bytes back the same, never a video's
  return keepImported(channels, {
    bytes,
    rate: decoded.sampleRate,
    channels: decoded.channels.length,
    frames: decoded.channels[0]?.length ?? 0,
    name: basename(file),
  })
}

const isFlac = (bytes: Uint8Array) =>
  bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43

/** a WAV or FLAC by its first bytes (12 are enough): what `readHumAudio` reads */
export const isLosslessAudio = (head: Uint8Array): boolean => isWav(head) || isFlac(head)

/** the refusal of a file transcribeAudio does not read: compressed audio and the rest */
export const notHumAudio = (file: string): Error =>
  new Error(
    `${basename(file)} is not a WAV or FLAC file; convert it to WAV or FLAC first (Record melody in the Music editor records directly).`,
  )

/**
 * A hummed take for transcribeAudio, as mono samples (docs/spec/music/hum.md, Agent and
 * command line): WAV and FLAC only, read here, never in a browser. A FLAC is held to
 * `limits` from its frames and mixed block by block as it decodes; a WAV to `maxSamples`
 * once read (its size bounds it; the caller checks its length). Anything else throws
 * before it is decoded.
 */
export function readHumAudio(
  bytes: Uint8Array,
  file: string,
  { maxSeconds = Infinity, maxSamples = Infinity }: FlacLimits,
): { samples: Float32Array; sampleRate: number } {
  if (isFlac(bytes)) {
    const { channels, sampleRate } = readFlac(bytes, { maxSeconds, maxSamples, mono: true })
    return { samples: channels[0] ?? new Float32Array(0), sampleRate }
  }
  if (!isWav(bytes)) throw notHumAudio(file)
  const { channels, sampleRate } = readWav(bytes)
  const length = channels[0]?.length ?? 0
  if (length * channels.length > maxSamples)
    throw new RangeError(`${basename(file)} holds more than ${maxSamples} samples`)
  const samples = new Float32Array(length)
  for (const c of channels)
    for (let i = 0; i < length; i++) samples[i] = samples[i]! + c[i]! / channels.length
  return { samples, sampleRate }
}

/** The samples of a sound file: WAV and FLAC here, the rest in the local browser. */
async function decodeAudioFile(
  bytes: Uint8Array,
  file: string,
  env?: NodeJS.ProcessEnv,
): Promise<{ channels: Channels; sampleRate: number; bits: 16 | 24; format: AudioFileFormat }> {
  if (isWav(bytes) || isFlac(bytes)) {
    try {
      const decoded = isWav(bytes) ? readWav(bytes) : readFlac(bytes)
      return {
        channels: decoded.channels,
        sampleRate: decoded.sampleRate,
        bits: decoded.bits > 16 ? 24 : 16,
        format: isWav(bytes) ? 'wav' : 'flac',
      }
    } catch (err) {
      // a WAV in an encoding our reader does not know (ADPCM, µ-law): the browser may
      if (!isWav(bytes))
        throw new CliError(
          EXIT.file,
          `${basename(file)}: cannot be read (${err instanceof Error ? err.message : String(err)})`,
          undefined,
          { reason: 'unsupported', suggestion: 'check the file, or save it again as WAV' },
        )
    }
  }
  const { decodeInBrowser } = await import('./audio-decode')
  const decoded = await decodeInBrowser(bytes, file, () => findBrowser(env))
  const ext = extname(file).slice(1).toLowerCase()
  return { ...decoded, format: isWav(bytes) ? 'wav' : ext || 'mp3' }
}

export async function openAudio(
  bytes: Uint8Array,
  file: string,
  env?: NodeJS.ProcessEnv,
): Promise<OpenedAudio> {
  const decoded = await decodeAudioFile(bytes, file, env)
  const { channels, sampleRate, bits, format } = decoded
  noted(channels, bytes, file, decoded)
  const one = AudioDoc.fromChannels(channels, sampleRate, basename(file).replace(/\.[^.]+$/, ''))
  // a WAV's cue points are its labels (docs/spec/audio.md, Labels), the file's tags its meta
  // (docs/format/gladaudio.md, The project's tags)
  const labels = isWav(bytes) ? readWavLabels(bytes) : []
  // Info is edited only in a WAV or FLAC whose tags read with certainty (docs/spec/audio.md,
  // Tags); what it writes is checked when `apply` writes the file, all of it or nothing
  const info = soundInfo(bytes)
  const doc = new AudioDoc(sampleRate, channels.length, one.tracks, labels, info.meta)
  if (info.locked) doc.infoLocked = info.locked
  return { doc, format, bits, bytes }
}

/**
 * a file `join` or `addTrack` names, at the document's rate and channel count; a project
 * is taken as its mix (a render source)
 */
export async function loadForDoc(
  doc: AudioDoc,
  bytes: Uint8Array | undefined,
  file: string,
  env?: NodeJS.ProcessEnv,
): Promise<Channels> {
  const { packageForm } = await import('../sniff')
  const form = packageForm(file, 'gladaudio')
  if (form || (bytes && isGladaudioPackage(bytes))) {
    const { openProject } = await import('./audio-project')
    const project = await openProject(file, form ?? 'zip', env)
    const rate = project.doc.sampleRate
    return fitChannels(mix(project.doc), doc.channelCount, (c) => resample(c, rate, doc.sampleRate))
  }
  const { readInput } = await import('../fs')
  const raw = bytes ?? readInput(file)
  const decoded = await decodeAudioFile(raw, file, env)
  // only the fewer channels are resampled: mixed down first, spread after
  const out = fitChannels(decoded.channels, doc.channelCount, (c) =>
    resample(c, decoded.sampleRate, doc.sampleRate),
  )
  return noted(out, raw, file, decoded)
}

// ── ops and guide ──────────────────────────────────────────────────────

let catalogCache: OpCatalog | undefined

/** `guide audio`: one entry per op with its JSON schema (the editor's catalogue, fingerprinted). */
export function audioOpCatalog(): OpCatalog {
  catalogCache ??= withFingerprint(
    audioOpCatalogBody(
      SFX_IDS,
      VOICES.map((v) => v.id),
      soundGuide(SFX_META, synthGuideLines()),
    ),
  )
  return catalogCache
}

const AUDIO_GUIDE_INTRO = [
  'Audio ops (`gladoffice audio apply --ops`): a JSON array; every entry has "op". A batch is strict by default (one rejected op changes nothing); best-effort mode applies the valid ops and reports the rest.',
  'Times are seconds. track is a track id from `gladoffice audio read` (a sound file opens as one track, t1 or the like; a .gladaudio project with its tracks); an op without track, from and to acts on the whole first track (after addTrack, the new track), or on the range a select op chose earlier in the batch; no other op changes that range, and a record says "(the selection)" or "(the whole track)" when it applied. loudnessMatch without track, from, to and a selected range acts on the mix.',
  'Files: WAV and FLAC open directly; MP3, M4A, Ogg and Opus are decoded in a local Chrome, Chromium or Edge (none: an unsupported error). join and addTrack take such a path in file, resampled to the document (a .gladaudio as its mix). A sound file saves as the mix of its tracks: in place as WAV, FLAC or MP3, other formats need --out. A .gladaudio project (file or folder; --out x.gladaudio makes one from a sound file, --folder its folder form) keeps every track, clip, label and the imported sounds as they are.',
  FIELD_NOTATION,
]

/** The guide prints each op's typed fields: the MCP tools advertise no op names. */
export function audioGuideText(group?: string): string {
  const catalog = audioOpCatalog()
  const typed = {
    ...catalog,
    ops: catalog.ops.map((e) =>
      e.schema ? { ...e, signature: signatureFromSchema(e.schema) } : e,
    ),
  }
  return [
    ...AUDIO_GUIDE_INTRO,
    '',
    ...renderGroups(typed, group),
    ...groupExamples(catalog, group),
    '',
    '`gladoffice audio check` lists clipping, loudness, silence at the ends and DC offset; `gladoffice audio render --out sound.mp3` writes the mix.',
  ].join('\n')
}

// ── check ──────────────────────────────────────────────────────────────

export const AUDIO_CHECKS: AudioIssueCode[] = [
  'silent',
  'clipping',
  'loudness',
  'leading-silence',
  'trailing-silence',
  'dc-offset',
]

export function audioIssueDrafts(doc: AudioDoc, target?: number): IssueDraft[] {
  return checkAudio(doc, target === undefined ? {} : { target }).map((issue) => ({
    code: issue.code,
    level: issue.level,
    path: issue.track ? `track ${issue.track}` : issue.at !== undefined ? `${issue.at} s` : 'mix',
    message: issue.message,
    ...(issue.track ? { track: issue.track } : {}),
  }))
}

// ── writing ────────────────────────────────────────────────────────────

export const RENDER_FORMATS = ['wav', 'flac', 'mp3'] as const
export type AudioRenderFormat = (typeof RENDER_FORMATS)[number]

/** the MPEG-1 layer III bitrates, kbit/s */
export const MP3_BITRATES = [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] as const

/**
 * The mix in a format: WAV and FLAC at 16 or 24 bits (a WAV in 32-bit float with `float`,
 * every sample as it is), MP3 at `kbps` (default 192 kbit/s) with the editor's encoder. A
 * WAV keeps the labels as cue points.
 */
export async function encodeMix(
  doc: AudioDoc,
  format: AudioRenderFormat,
  depth: 16 | 24 | { float: 32 },
  kbps?: number,
  tags?: SoundTags,
  /** the destination is the opened file itself: every field must fit (One save rule) */
  toSource = false,
): Promise<Tagged> {
  const bytes = await encodeSound(mix(doc), doc.sampleRate, format, {
    ...(typeof depth === 'number' ? { bits: depth } : { float: depth.float }),
    kbps,
  })
  return tagged(format === 'wav' ? withWavLabels(bytes, doc.labels) : bytes, format, tags, {
    keep: false,
    toSource,
  })
}

/** a sound file written with Info, and the fields its format could not hold */
interface Tagged {
  bytes: Uint8Array
  dropped: string[]
}

/** the warning that names the Info fields a file written could not hold (One save rule) */
export const infoDroppedWarning = (format: string, dropped: readonly string[]): Warning => ({
  code: 'info_dropped',
  message: `a .${format} file cannot hold ${[...new Set(dropped)].join(', ')}, so it was written without them`,
  suggestion: 'give --out x.gladaudio to keep every field in a project',
})

/**
 * a project's meta in the file's own tags (docs/format/gladaudio.md, The project), through
 * the one writer every sound file with Info goes through: what the format cannot hold is
 * left out and named in `dropped`; a field it holds that does not read back is a conversion
 * error and nothing is written (One save rule)
 */
export function tagged(
  bytes: Uint8Array,
  format: string,
  tags: SoundTags | undefined,
  how: InfoWrite = { keep: false, toSource: false },
): Tagged {
  try {
    return writeSoundInfo(bytes, tags ?? {}, how)
  } catch (err) {
    if (!(err instanceof InfoNotWritten)) throw err
    throw new CliError(EXIT.conversion, `a .${format} file: ${err.message}`, undefined, {
      reason: 'unsupported',
      suggestion: 'give --out x.gladaudio to keep the Info in a project',
    })
  }
}

/** each range label's part of the mix as its own file (docs/spec/audio.md, Labels) */
export async function encodeLabelParts(
  doc: AudioDoc,
  format: AudioRenderFormat,
  bits: 16 | 24,
  kbps?: number,
  tags?: SoundTags,
): Promise<({ name: string } & Tagged)[]> {
  const parts = []
  for (const part of labelParts(doc))
    parts.push({
      name: part.name,
      ...tagged(
        await encodeSound(part.channels, doc.sampleRate, format, { bits, kbps }),
        format,
        tags,
      ),
    })
  return parts
}

/**
 * audio-core's encodeAudio with the MP3 encoder read from disk (the editor fetches the same
 * file); an MP3 encoder failure is a conversion error
 */
export async function encodeSound(
  channels: Channels,
  rate: number,
  format: AudioRenderFormat,
  options: { bits?: 16 | 24; float?: 32; kbps?: number; wasm?: BufferSource },
): Promise<Uint8Array> {
  if (format !== 'mp3') return encodeAudio(channels, rate, format, options)
  const wasm = options.wasm ?? mp3Wasm()
  try {
    return await encodeAudio(channels, rate, format, { ...options, wasm })
  } catch (error) {
    throw new CliError(EXIT.conversion, error instanceof Error ? error.message : String(error))
  }
}

function mp3Wasm(): BufferSource {
  const path = mp3WasmPath()
  if (!path)
    throw new CliError(EXIT.file, 'the MP3 encoder (rusty_mp3.wasm) was not found', undefined, {
      reason: 'file_not_found',
      suggestion: 'render WAV or FLAC, or reinstall gladoffice',
    })
  return readFileSync(path)
}
