// SPDX-License-Identifier: Apache-2.0
/**
 * The Export dialog's export steps as plain functions (docs/spec/svg-editor.md, Export): the
 * dialog and the headless `exportAs` (docs/spec/conversions.md 10.7) both call them, so the
 * two write the same bytes. The dotLottie writer and the video encoder load on use.
 */
import type { Project } from '../model/types'
import type { SvgText } from './svg-serialization'
import type { VideoExportResult, VideoFormat } from './video-export'
import type { VideoQuality } from '@gladoffice/platform/export-settings'

/** A file name's stem without characters a file system refuses; `untitled` when empty. */
export function filenameStem(name: string, untitled: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
  return cleaned || untitled
}

/** Video, GIF and frame sequence need something that moves. */
export function isAnimated(project: Project): boolean {
  return project.tracks.some((track) => track.keyframes.length > 0)
}

/** A see-through ground is no ground: white in a video or GIF, transparent in an APNG or WebP. */
function isTransparent(color: string): boolean {
  const text = color.trim()
  return (
    /^transparent$/i.test(text) ||
    /^#(?:[\da-f]{3}0|[\da-f]{6}00)$/i.test(text) ||
    /^rgba?\(.*[,/]\s*0*(?:\.0*)?%?\s*\)$/i.test(text)
  )
}

/** The Lottie file as the dialog shows, copies and saves it. */
export function lottieText(lottie: object): string {
  return JSON.stringify(lottie, null, 2)
}

/** The dotLottie file: the writer loads on first use; the animation is named as the file. */
export async function dotLottieBytes(
  project: Project,
  lottie: object,
  stem: string,
): Promise<Uint8Array> {
  const { dotLottieId, toDotLottie } = await import('../dotlottie')
  return toDotLottie([{ id: dotLottieId(stem), json: lottie, loop: project.loop !== false }])
}

interface MediaOptions {
  format: VideoFormat
  scale: number
  fps: number
  /** the encoder quality (Batch convert's Settings); the dialog's is high */
  quality?: VideoQuality
  /** the chosen ground; null or see-through: white in a video or GIF, else transparent */
  background: string | null
  signal?: AbortSignal
  onProgress?: (frame: number, total: number, realtime: boolean) => void
  text?: SvgText
}

/**
 * A video, an animated GIF, APNG or WebP: the exporter loads on first use. Rejects with its
 * `VideoUnsupportedError` when the browser writes no video, an AbortError when cancelled.
 */
export async function exportMedia(
  project: Project,
  options: MediaOptions,
): Promise<VideoExportResult> {
  const { exportVideo } = await import('./video-export')
  const { background, ...rest } = options
  return exportVideo(project, {
    ...rest,
    background: background && !isTransparent(background) ? background : null,
  })
}
