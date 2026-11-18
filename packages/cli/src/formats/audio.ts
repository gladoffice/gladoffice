// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import {
  AudioDoc,
  isWav,
  mix,
  readWav,
  remap,
  resample,
  writeWav,
  type Channels,
} from '@gladoffice/audio-core'
import { encodeFlacFile } from '@gladoffice/audio-core/flac'
import { readFlac } from '@gladoffice/audio-core/flac-decode'
import { labelParts } from '@gladoffice/audio-core/label-parts'
import { readWavLabels, withWavLabels } from '@gladoffice/audio-core/wav-labels'
import { checkAudio, type AudioIssueCode } from '@gladoffice/audio-core/inspect'
import { audioOpCatalogBody } from '@gladoffice/audio-core/ops'
import { SFX_IDS } from '@gladoffice/music-core/sfx-ids'
import type { IssueDraft } from '../check'
import { renderGroups, signatureFromSchema, withFingerprint, type OpCatalog } from '../op-catalog'
import { mp3WasmPath } from '../resources'
import { CliError, EXIT } from '../result'

/**
 * Sound files for the CLI and MCP (docs/spec/audio.md, AI): the Audio editor's document,
 * op catalogue, inspection and writers (packages/audio-core, DOM-free). Node has none of
 * the browser's decoders, so WAV and FLAC open here and other formats say so.
 */

export type AudioFileFormat = 'wav' | 'flac'

export interface OpenedAudio {
  doc: AudioDoc
  format: AudioFileFormat
  /** the bits it saves back with */
  bits: 16 | 24
}

const isFlac = (bytes: Uint8Array) =>
  bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43

/** The samples of a WAV or FLAC file; other formats are refused with the reason. */
function decodeAudioFile(
  bytes: Uint8Array,
  file: string,
): { channels: Channels; sampleRate: number; bits: 16 | 24; format: AudioFileFormat } {
  const bad = (why: string) =>
    new CliError(EXIT.file, `${basename(file)}: ${why}`, undefined, {
      reason: 'unsupported',
      suggestion:
        'the command line reads WAV and FLAC; convert other sound files to one of them first, or edit them in the GladOffice app',
    })
  if (!isWav(bytes) && !isFlac(bytes))
    throw bad('not a WAV or FLAC file (MP3, M4A, Ogg and others need a browser decoder)')
  try {
    const decoded = isWav(bytes) ? readWav(bytes) : readFlac(bytes)
    return {
      channels: decoded.channels,
      sampleRate: decoded.sampleRate,
      bits: decoded.bits > 16 ? 24 : 16,
      format: isWav(bytes) ? 'wav' : 'flac',
    }
  } catch (err) {
    throw bad(`cannot be read (${err instanceof Error ? err.message : String(err)})`)
  }
}

export function openAudio(bytes: Uint8Array, file: string): OpenedAudio {
  const { channels, sampleRate, bits, format } = decodeAudioFile(bytes, file)
  const one = AudioDoc.fromChannels(channels, sampleRate, basename(file).replace(/\.[^.]+$/, ''))
  // a WAV's cue points are its labels (docs/spec/audio.md, Labels)
  const labels = format === 'wav' ? readWavLabels(bytes) : []
  const doc = labels.length ? new AudioDoc(sampleRate, channels.length, one.tracks, labels) : one
  return { doc, format, bits }
}

/** a file `join` or `addTrack` names, at the document's rate and channel count */
export function loadForDoc(doc: AudioDoc, bytes: Uint8Array, file: string): Channels {
  const decoded = decodeAudioFile(bytes, file)
  return remap(resample(decoded.channels, decoded.sampleRate, doc.sampleRate), doc.channelCount)
}

// ── ops and guide ──────────────────────────────────────────────────────

let catalogCache: OpCatalog | undefined

/** `guide audio`: one entry per op with its JSON schema (the editor's catalogue, fingerprinted). */
export function audioOpCatalog(): OpCatalog {
  catalogCache ??= withFingerprint(audioOpCatalogBody(SFX_IDS))
  return catalogCache
}

const AUDIO_GUIDE_INTRO = [
  'Audio ops (`gladoffice audio apply --ops`): a JSON array; every entry has "op". A batch is atomic: one rejected op changes nothing.',
  'Times are seconds. track is a track id from `gladoffice audio read` (a file opens as one track, t1 or the like); an op without track, from and to acts on the whole first track, or on the range a select op chose earlier in the batch.',
  'join and addTrack take a WAV or FLAC path in file, resampled to the document. The file saves as the mix of its tracks.',
  'Field notation: bare = string, n = number, bool = boolean, ? = optional, a|b = one of.',
]

/** The guide prints each op's typed fields: the MCP tools advertise the ops by name only. */
export function audioGuideText(group?: string): string {
  const catalog = audioOpCatalog()
  const typed = {
    ...catalog,
    ops: catalog.ops.map((e) =>
      e.schema ? { ...e, signature: signatureFromSchema(e.schema) } : e,
    ),
  }
  const examples = catalog.ops
    .filter((e) => (!group || e.group === group) && e.examples?.length)
    .flatMap((e) => e.examples!)
  return [
    ...AUDIO_GUIDE_INTRO,
    '',
    ...renderGroups(typed, group),
    ...(examples.length ? ['', 'Examples:', ...examples.map((x) => `  ${x}`)] : []),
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
 * The mix in a format: WAV and FLAC at 16 or 24 bits, MP3 at `kbps` (default 192 kbit/s)
 * with the editor's encoder. A WAV keeps the labels as cue points.
 */
export async function encodeMix(
  doc: AudioDoc,
  format: AudioRenderFormat,
  bits: 16 | 24,
  kbps?: number,
): Promise<Uint8Array> {
  const bytes = await encodeChannels(mix(doc), doc.sampleRate, format, bits, kbps)
  return format === 'wav' ? withWavLabels(bytes, doc.labels) : bytes
}

/** each range label's part of the mix as its own file (docs/spec/audio.md, Labels) */
export async function encodeLabelParts(
  doc: AudioDoc,
  format: AudioRenderFormat,
  bits: 16 | 24,
  kbps?: number,
): Promise<{ name: string; bytes: Uint8Array }[]> {
  const parts = []
  for (const part of labelParts(doc))
    parts.push({
      name: part.name,
      bytes: await encodeChannels(part.channels, doc.sampleRate, format, bits, kbps),
    })
  return parts
}

async function encodeChannels(
  channels: Channels,
  sampleRate: number,
  format: AudioRenderFormat,
  bits: 16 | 24,
  kbps?: number,
): Promise<Uint8Array> {
  if (format === 'wav') return writeWav(channels, sampleRate, bits)
  if (format === 'flac') return encodeFlacFile(channels, sampleRate, bits)
  const path = mp3WasmPath()
  if (!path)
    throw new CliError(EXIT.file, 'the MP3 encoder (rusty_mp3.wasm) was not found', undefined, {
      reason: 'file_not_found',
      suggestion: 'render WAV or FLAC, or reinstall gladoffice',
    })
  // the MPEG-1 layer III rates; others are resampled to 48 kHz, as the editor does
  const rate = [32000, 44100, 48000].includes(sampleRate) ? sampleRate : 48000
  const [left, right] = resample(remap(channels, 2), sampleRate, rate) as [
    Float32Array,
    Float32Array,
  ]
  const { encodeMp3 } = await import('@gladoffice/audio-core/encoders/mp3')
  return encodeMp3({ left, right, sampleRate: rate }, readFileSync(path), kbps)
}
