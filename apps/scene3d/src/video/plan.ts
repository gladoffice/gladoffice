// SPDX-License-Identifier: Apache-2.0
/**
 * What a video export offers (docs/spec/scene3d.md, Phase 2: video export): the sizes, the
 * frame rates and the formats this browser encodes, probed as the Video viewer probes them
 * (`@gladoffice/viewer-video/formats`): WebM and MP4 with WebCodecs, GIF for short parts.
 * MediaRecorder is left out: it records in real time and cannot take rendered frames.
 * No DOM beyond the probe; nothing is loaded here.
 */
import { browserEnv, videoFormats, type EncodeEnv } from '@gladoffice/viewer-video/formats'

export type VideoFormatId = 'webm' | 'mp4' | 'gif'

export interface ExportFormat {
  id: VideoFormatId
  mimeType: string
  extension: string
}

/** the size presets, as for a picture (their labels are the Render picture dialog's) */
export const VIDEO_PRESETS = [
  { id: 'hd', key: 'renderPresetHd', width: 1920, height: 1080 },
  { id: 'square', key: 'renderPresetSquare', width: 1080, height: 1080 },
  { id: 'portrait', key: 'renderPresetPortrait', width: 1080, height: 1920 },
  { id: '4k', key: 'renderPreset4k', width: 3840, height: 2160 },
] as const

/** the timeline's frame rates (`duration`'s fps) */
export const VIDEO_FRAME_RATES = [24, 25, 30, 60] as const

/** a GIF is offered for parts up to this many seconds */
export const GIF_MAX_SECONDS = 15

/** WebCodecs at this size, without MediaRecorder */
export function videoEnv(width: number, height: number): EncodeEnv {
  const { recorder: _recorder, ...env } = browserEnv(width, height)
  return env
}

/** the formats this browser writes for a part of `seconds`: WebM, MP4, GIF in that order */
export async function exportFormats(env: EncodeEnv, seconds: number): Promise<ExportFormat[]> {
  const formats = await videoFormats({ ...env, recorder: undefined })
  return formats
    .filter((f) => f.route.kind === 'webcodecs' || (f.id === 'gif' && seconds <= GIF_MAX_SECONDS))
    .map((f) => ({ id: f.id, mimeType: f.mimeType, extension: f.extensions[0]! }))
}

/** video encoders take even sides: an odd side grows by one pixel */
export function evenSize(width: number, height: number): { width: number; height: number } {
  const even = (n: number) => n + (n % 2)
  return { width: even(width), height: even(height) }
}
