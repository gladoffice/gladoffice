import type { Project } from '../model/types'
import { exportStaticSvg } from './svg-export'
import { formatSvgNumber } from './svg-serialization'

/**
 * Turns a project into the PNG frame sequence a video encoder consumes.
 *
 * The module stays pure — no DOM, no store — by taking the rasterizer as an
 * argument: the desktop app injects `browserRasterizer` (SVG → <img> → canvas),
 * tests inject a stub that only records what it was asked to draw.
 */

export interface FrameCaptureOptions {
  /** Pixel multiplier applied to the project size: 1, 2 or 3 in the export dialog. */
  scale: number
  /** Solid colour painted behind every frame, or null to keep the frames transparent. */
  background: string | null
  /** Draws one SVG document into `width` × `height` pixels and returns PNG bytes. */
  rasterize(svgText: string, width: number, height: number): Promise<Uint8Array>
  /** Lets the dialog's cancel button stop a long capture between frames. */
  signal?: AbortSignal
}

export interface FrameSize { width: number; height: number }

/** Thrown by `captureFrames` when its `signal` is aborted. */
export class FrameCaptureAbortError extends Error {
  constructor() {
    super('Frame capture was cancelled.')
    this.name = 'FrameCaptureAbortError'
  }
}

/**
 * Frame timeline in milliseconds: frame 0 is always captured and the closing
 * boundary is not, so a looping 3 s clip at 30 fps yields exactly 90 frames
 * (0 ms … 2966.67 ms) and joins back to its own start without a duplicate.
 */
export function frameTimes(project: Pick<Project, 'fps' | 'duration'>): number[] {
  const fps = project.fps > 0 ? project.fps : 1
  const duration = Math.max(0, project.duration)
  const count = Math.max(1, Math.round((duration / 1000) * fps))
  return Array.from({ length: count }, (_, index) => (index * 1000) / fps)
}

/** Pixel size of one frame at the chosen scale, never smaller than 1 × 1. */
export function frameSize(project: Pick<Project, 'width' | 'height'>, scale: number): FrameSize {
  const factor = scale > 0 ? scale : 1
  return {
    width: Math.max(1, Math.round(project.width * factor)),
    height: Math.max(1, Math.round(project.height * factor)),
  }
}

/**
 * Paints a solid rectangle behind the scene. The exported root carries no
 * background of its own, and a canvas starts transparent, so MP4 (which has no
 * alpha channel) would otherwise render its frames over black.
 */
export function withBackground(svgText: string, size: FrameSize | Pick<Project, 'width' | 'height'>, color: string): string {
  const openTagEnd = svgText.indexOf('>')
  if (openTagEnd === -1) return svgText
  const rect = `<rect x="0" y="0" width="${formatSvgNumber(size.width)}" height="${formatSvgNumber(size.height)}" fill="${color}"/>`
  return `${svgText.slice(0, openTagEnd + 1)}${rect}${svgText.slice(openTagEnd + 1)}`
}

/** The SVG document handed to the rasterizer for one frame. */
export function frameSvg(project: Project, timeMs: number, background: string | null): string {
  const svgText = exportStaticSvg(project, timeMs)
  return background === null ? svgText : withBackground(svgText, project, background)
}

/**
 * Rasterizes every frame of `project` in order. Frames are produced one at a
 * time so `onProgress` can drive a progress bar and a cancel stays responsive.
 */
export async function captureFrames(
  project: Project,
  opts: FrameCaptureOptions,
  onProgress?: (done: number, total: number) => void,
): Promise<Uint8Array[]> {
  const times = frameTimes(project)
  const { width, height } = frameSize(project, opts.scale)
  const frames: Uint8Array[] = []
  onProgress?.(0, times.length)
  for (const time of times) {
    if (opts.signal?.aborted) throw new FrameCaptureAbortError()
    frames.push(await opts.rasterize(frameSvg(project, time, opts.background), width, height))
    onProgress?.(frames.length, times.length)
  }
  if (opts.signal?.aborted) throw new FrameCaptureAbortError()
  return frames
}
