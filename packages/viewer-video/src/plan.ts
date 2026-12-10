// SPDX-License-Identifier: Apache-2.0
/**
 * What a WebM or MP4 Save As writes (docs/spec/viewers.md, Video › Save As), without the
 * DOM: an MP4 holds H.264 and AAC (Opus where the browser encodes no AAC), a WebM VP9 or
 * VP8 and Opus or Vorbis. A stream already
 * in a codec of the container keeps it (the writer copies it where the cut allows); any
 * other is re-encoded. A video larger than the encoder takes is scaled down to fit
 * 1920 × 1080; sound the browser cannot encode is dropped. Both are said after saving.
 */
import { aacWritable } from '@gladoffice/audio-core/encoders/aac-choice'
import type { MediaHelp } from '@gladoffice/platform/desktop-media'

export type Container = 'mp4' | 'webm'
type TargetVideo = 'avc' | 'vp9' | 'vp8'
type TargetAudio = 'aac' | 'opus' | 'vorbis'

/** the codecs each container holds, the preferred first */
const TARGETS: Record<Container, { video: TargetVideo[]; audio: TargetAudio[] }> = {
  mp4: { video: ['avc'], audio: ['aac', 'opus'] },
  webm: { video: ['vp9', 'vp8'], audio: ['opus', 'vorbis'] },
}

const NAMES: Record<Container, string> = { mp4: 'MP4', webm: 'WebM' }

/** the largest size written when the encoder does not take the video's own */
const BOX = { width: 1920, height: 1080 }

/** what this browser encodes (Mediabunny's probes in the browser, given by the tests) */
export interface PlanEnv {
  video(codec: TargetVideo, width: number, height: number): Promise<boolean>
  audio(codec: TargetAudio, sampleRate: number, channels: number): Promise<boolean>
}

/**
 * An MP4's sound probe (docs/spec/video.md, 4 › MP4 sound is AAC): `base` is the browser's
 * answer; AAC it refuses is the bundled encoder's, whose code `load` imports only then, and
 * offline before it was ever fetched the answer is no, so the plan keeps or writes Opus.
 */
export function mp4Audio(
  base: PlanEnv['audio'],
  load: Parameters<typeof aacWritable>[1],
): PlanEnv['audio'] {
  return (codec, sampleRate, channels) =>
    codec === 'aac'
      ? aacWritable(() => base(codec, sampleRate, channels), load, { sampleRate, channels })
      : base(codec, sampleRate, channels)
}

/**
 * The writer's copy rule: a track is copied from a packet at most this far (s) before the
 * part's start. Sound copies start a packet or two early, the decoder's warm-up (an AAC
 * priming packet before zero, the Opus packet before a cut; two 1,024-sample AAC packets at
 * 8 kHz are 0.256 s), which a copy must allow, or the sound is re-encoded, and sound the
 * browser cannot decode is lost. The picture of a cut is always re-encoded
 * (`videoTrackOptions`), so this never copies frames from before the cut.
 */
export const COPY = { boundaryTolerance: 0.3 }

/**
 * The writer's copy rule for one Save As: `COPY`, except that a WebM cut whose sound the
 * browser cannot decode copies it from the first packet in the part (a WebM takes no packet
 * before it, and such sound cannot be re-encoded; its first few ms may sound rough, where it
 * would otherwise be dropped). Sound with a gap longer than `COPY` at the cut is still
 * dropped and said.
 */
export function copyOptions(
  container: Container,
  fromStart: boolean,
  soundDecodable: boolean,
): { boundaryTolerance: number; boundaryPolicy?: 'shrink' } {
  return container === 'webm' && !fromStart && !soundDecodable
    ? { ...COPY, boundaryPolicy: 'shrink' }
    : COPY
}

/** the writer's options for the video track planned as `plan`; a cut is re-encoded */
export function videoTrackOptions(
  plan: VideoPlan,
  fromStart: boolean,
): {
  codec: TargetVideo
  width?: number
  height?: number
  fit?: 'contain'
  forceTranscode?: true
} {
  return {
    codec: plan.codec,
    ...(plan.width !== undefined && plan.height !== undefined
      ? { width: plan.width, height: plan.height, fit: 'contain' as const }
      : {}),
    ...(fromStart ? {} : { forceTranscode: true as const }),
  }
}

interface VideoSource {
  /** Mediabunny's codec name; null when unknown */
  codec: string | null
  width: number
  height: number
}
interface AudioSource {
  codec: string | null
  /**
   * whether this browser decodes the track (Mediabunny's `canDecode`): a track it cannot
   * decode is never re-encoded, only copied; unknown counts as yes
   */
  decodable?: boolean
  sampleRate: number
  channels: number
}

/** the video track's codec, and a size when it must be scaled down */
interface VideoPlan {
  codec: TargetVideo
  width?: number
  height?: number
}

const yes = (probe: Promise<boolean>) => probe.catch(() => false)

/** `width` × `height` scaled down (never up) to fit 1920 × 1080, aspect kept, sides even */
export function fitWithin(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, BOX.width / Math.max(1, width), BOX.height / Math.max(1, height))
  const even = (n: number, max: number) =>
    Math.min(max, Math.max(2, Math.round((n * scale) / 2) * 2))
  return { width: even(width, BOX.width), height: even(height, BOX.height) }
}

/**
 * the video track's plan: its own codec when the container holds it and the part starts at
 * the video's start (copied from its first key frame) or that codec encodes at its size;
 * else the first codec of the container that encodes at its size; else at the size fitting
 * 1920 × 1080; null when none does
 */
export async function planVideo(
  container: Container,
  source: VideoSource,
  fromStart: boolean,
  env: PlanEnv,
): Promise<VideoPlan | null> {
  const targets = TARGETS[container].video
  const { width, height } = source
  const own = targets.find((c) => c === source.codec)
  if (own && (fromStart || (await yes(env.video(own, width, height))))) return { codec: own }
  for (const codec of targets) if (await yes(env.video(codec, width, height))) return { codec }
  const fit = fitWithin(width, height)
  if (fit.width === width && fit.height === height) return null
  // the source's own codec first, so a cut of it stays in it
  const order = own ? [own, ...targets.filter((c) => c !== own)] : targets
  for (const codec of order)
    if (await yes(env.video(codec, fit.width, fit.height))) return { codec, ...fit }
  return null
}

/**
 * the sound track's codec: its own when the container holds it (copied, or re-encoded in
 * it), else the first codec of the container this browser encodes; null drops the sound.
 * MP4 sound is AAC wherever the browser encodes it (owner decision, 2026-11-18): Opus
 * sound becomes AAC there, and stays Opus only where AAC is not encoded, or where the browser
 * cannot decode the Opus (re-encoding would drop the sound it can copy).
 */
export async function planAudio(
  container: Container,
  source: AudioSource,
  env: PlanEnv,
): Promise<{ codec: TargetAudio } | null> {
  const targets = TARGETS[container].audio
  const own = targets.find((c) => c === source.codec)
  if (own === 'aac' && container === 'mp4') {
    // kept, but the writer re-encodes what it cannot copy: ready the AAC encoder for it (the
    // bundled one where the browser has none), or such a track would be lost
    await yes(env.audio(own, source.sampleRate, source.channels))
    return { codec: own }
  }
  if (own && (container !== 'mp4' || source.decodable === false)) return { codec: own }
  for (const codec of targets)
    if (await yes(env.audio(codec, source.sampleRate, source.channels))) return { codec }
  return own ? { codec: own } : null
}

type Notice = {
  key: 'scaledDown' | 'noSound' | 'opusSound' | 'installAdvice' | 'installAdviceGeneric'
  params: Record<string, string>
}

/** an MP4 whose sound is Opus says so (docs/spec/video.md, 4, MP4 sound is AAC) */
const OPUS: Notice = { key: 'opusSound', params: {} }

/**
 * what to tell the user after saving, as string keys of the viewer's dictionary; `opus`: the
 * sound track written is Opus
 */
export function saveNotices(
  container: Container,
  outcome: {
    scaled: { width: number; height: number } | null
    soundDropped: boolean
    opus?: boolean
  },
): Notice[] {
  const format = NAMES[container]
  return [
    ...(outcome.scaled
      ? [
          {
            key: 'scaledDown' as const,
            params: {
              format,
              width: String(outcome.scaled.width),
              height: String(outcome.scaled.height),
            },
          },
        ]
      : []),
    ...(outcome.soundDropped ? [{ key: 'noSound' as const, params: { format } }] : []),
    ...(container === 'mp4' && outcome.opus && !outcome.soundDropped ? [OPUS] : []),
  ]
}

/**
 * the Linux desktop app's install advice after the Opus-sound notice, as the Export dialog
 * decides it (docs/spec/desktop.md, Linux media): only where the advice brings AAC, and
 * never in an AppImage, which loads no system plugins
 */
export function withInstallAdvice(notices: Notice[], help: MediaHelp | null): Notice[] {
  if (!help?.aac || help.appimage || !notices.some((n) => n.key === 'opusSound')) return notices
  const { command } = help
  return [
    ...notices,
    command
      ? { key: 'installAdvice', params: { command } }
      : { key: 'installAdviceGeneric', params: {} },
  ]
}

/** what to tell after MediaRecorder recorded `mime`: Opus sound in an MP4 (`sound`: it had any) */
export const recorderNotices = (mime: string, sound: boolean): Notice[] =>
  sound && mime.startsWith('video/mp4') && mime.includes('opus') ? [OPUS] : []
