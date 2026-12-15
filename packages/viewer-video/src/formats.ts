// SPDX-License-Identifier: Apache-2.0
/**
 * The video viewer's Save As formats (docs/spec/viewers.md, Video): WebM and MP4 where this
 * browser encodes them, with WebCodecs (written by Mediabunny, the muxer the video export
 * already uses) or else MediaRecorder in real time; GIF always (gifenc). Probed when the
 * video opens; no encoder is loaded for it.
 */
import type { SaveFormat } from '@gladoffice/platform'

export type VideoCodec = 'avc' | 'vp9' | 'vp8'
export type FormatId = 'webm' | 'mp4' | 'gif'

/** how a format is written; a GIF with the width and rate chosen for this Save As */
export type Route =
  | { kind: 'webcodecs' }
  | { kind: 'recorder'; mime: string }
  | { kind: 'gif'; width?: number; fps?: number }

/** what the browser can do (probed by `browserEnv`, given by the tests) */
export interface EncodeEnv {
  /** WebCodecs' VideoEncoder exists */
  webcodecs: boolean
  /** VideoEncoder.isConfigSupported accepts the codec at the video's size */
  canEncode(codec: VideoCodec): Promise<boolean>
  /** MediaRecorder.isTypeSupported; absent without MediaRecorder or captureStream */
  recorder?: (mime: string) => boolean
}

interface VideoFormat extends SaveFormat {
  id: FormatId
  route: Route
}

/** WebM and MP4 with their codecs, preferred first (the 3D video export picks from these) */
export const CONTAINERS: {
  id: 'webm' | 'mp4'
  mimeType: string
  codecs: VideoCodec[]
  recorder: string[]
}[] = [
  {
    id: 'webm',
    mimeType: 'video/webm',
    codecs: ['vp9', 'vp8'],
    recorder: ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'],
  },
  {
    id: 'mp4',
    mimeType: 'video/mp4',
    codecs: ['avc'],
    // H.264 with AAC, what players expect of an MP4, else with Opus (owner decision,
    // 2026-11-18); a bare video/mp4 names no codecs, so it is not asked
    recorder: ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1,opus'],
  },
]

/** the formats this browser writes, in the spec's order: WebM, MP4, GIF */
export async function videoFormats(env: EncodeEnv): Promise<VideoFormat[]> {
  const formats: VideoFormat[] = []
  for (const c of CONTAINERS) {
    let route: Route | null = null
    if (env.webcodecs)
      for (const codec of c.codecs)
        if (await env.canEncode(codec).catch(() => false)) {
          route = { kind: 'webcodecs' }
          break
        }
    const mime = route ? undefined : c.recorder.find((m) => env.recorder?.(m))
    if (mime) route = { kind: 'recorder', mime }
    if (route)
      formats.push({ id: c.id, extensions: [c.id], mimeType: c.mimeType, route, notice: 'lossy' })
  }
  formats.push({
    id: 'gif',
    extensions: ['gif'],
    mimeType: 'image/gif',
    route: { kind: 'gif' },
    notice: 'lossy',
  })
  return formats
}

/** WebCodecs codec strings to probe with (the muxer picks its own profile when writing) */
const PROBES: Record<VideoCodec, string> = {
  avc: 'avc1.42002a',
  vp9: 'vp09.00.40.08',
  vp8: 'vp8',
}

/**
 * what this browser can encode at the video's size, capped at 1920 × 1080: Save As scales a
 * larger video down to that when the encoder does not take its own size (plan.ts), so a
 * format the encoder does not take even there is not listed
 */
export function browserEnv(width: number, height: number): EncodeEnv {
  const webcodecs = typeof VideoEncoder !== 'undefined'
  const scale = Math.min(1, 1920 / Math.max(1, width), 1080 / Math.max(1, height))
  const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2)
  const capture =
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLMediaElement !== 'undefined' &&
    'captureStream' in HTMLMediaElement.prototype
  return {
    webcodecs,
    canEncode: async (codec) => {
      if (!webcodecs) return false
      const support = await VideoEncoder.isConfigSupported({
        codec: PROBES[codec],
        width: even(width),
        height: even(height),
        bitrate: 4_000_000,
        framerate: 30,
      })
      return support.supported === true
    },
    ...(capture ? { recorder: (mime: string) => MediaRecorder.isTypeSupported(mime) } : {}),
  }
}
